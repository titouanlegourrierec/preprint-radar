import { bestRanked } from "./archive-years";
import { citationShardPath } from "./citations";
import { PAPER_BUDGET } from "./period";
import {
  type AbstractsFile,
  abstractsPath,
  lightPath,
  monthsOf,
  type SearchShardFile,
  searchShardPath,
  withText,
} from "./search-shards";
import { candidateMonths, candidateYears } from "./share";
import type { TopicsFile, TrendsFile } from "./trends";
import {
  type ArchiveFile,
  type CitationsFile,
  type DayFile,
  type DaySummary,
  type Paper,
  SCHEMA_VERSION,
  type StoreIndex,
  type TopRecentFile,
} from "./types";
import type { CountriesFile } from "./world";

const DATA_URL = `${import.meta.env.BASE_URL}data/`;
const MAX_PARALLEL_REQUESTS = 6;

/**
 * The version of each data file, from the site's index (PERF-8): a file the last deploy
 * changed has a new address, so that a browser never mixes the fresh index with a file it
 * kept from before; one that did not change is still taken from its cache. The development
 * server's index has none.
 */
let versions: Readonly<Record<string, string>> = {};

/** The address of a data file, with its version when the index gives one. */
export function dataUrl(path: string, known: Readonly<Record<string, string>> = versions): string {
  const version = known[path];
  return version === undefined ? `${DATA_URL}${path}` : `${DATA_URL}${path}?v=${version}`;
}

/**
 * Day and archive files loaded (and the most cited papers of the last 12 months), kept for
 * the next periods (back to the last week after the last month, a year of the archive after
 * another): as many papers as a period loads,
 * besides those shown, which are shared. The least recently used files leave first.
 */
const loaded = new Map<string, Paper[]>();
const CACHED_PAPERS = PAPER_BUDGET;

function recall(path: string): Paper[] | undefined {
  const papers = loaded.get(path);
  if (papers !== undefined) {
    // Most recently used last.
    loaded.delete(path);
    loaded.set(path, papers);
  }
  return papers;
}

function remember(path: string, papers: Paper[]): void {
  loaded.set(path, papers);
  let total = 0;
  for (const kept of loaded.values()) total += kept.length;
  for (const [oldest, kept] of loaded) {
    if (total <= CACHED_PAPERS || oldest === path) break;
    loaded.delete(oldest);
    total -= kept.length;
  }
}

/** Forget the files loaded (tests serve other files under the same paths). */
export function forgetLoaded(): void {
  versions = {};
  loaded.clear();
  abstractFiles.clear();
  shards.clear();
  searchShards.clear();
  trendsFiles.clear();
}

/** The citation shards asked for, by path, for the page's lifetime. */
const shards = new Map<string, Promise<CitationsFile | null>>();

/**
 * A citation shard, loaded once for the page (the counts of the papers shown, and the
 * archive's ranking of its years); `null` when it does not exist or fails, which is asked
 * for again next time. Citation counts are a bonus: without them, the papers still show,
 * and a shard that fails is only reported in the console (SRCH-10).
 */
export function citationShard(category: string, shard: string): Promise<CitationsFile | null> {
  const key = `${category}/${shard}`;
  let file = shards.get(key);
  if (file === undefined) {
    file = loadCitationShard(category, shard).catch((error: unknown) => {
      console.warn(
        `Could not load the citation shard ${citationShardPath(category, shard)}`,
        error,
      );
      shards.delete(key);
      return null;
    });
    shards.set(key, file);
  }
  return file;
}

async function fetchJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(dataUrl(path), signal ? { signal } : {});
  if (!response.ok) {
    throw new Error(`Could not load ${path} (HTTP ${response.status})`);
  }
  return (await response.json()) as T;
}

/** A file of another schema version: the site and its data do not match, asking again cannot help. */
export class SchemaVersionError extends Error {}

function checkSchema(version: number, what: string): void {
  if (version !== SCHEMA_VERSION) {
    throw new SchemaVersionError(
      `Unsupported ${what} schema version ${version} (expected ${SCHEMA_VERSION})`,
    );
  }
}

/**
 * The store's index, which `index.html` preloads: this request takes the preload's response
 * while it keeps the `<link>`'s URL and `fetch`'s default mode and credentials, which its
 * `crossorigin` asks for (PERF-14).
 */
export async function loadIndex(): Promise<StoreIndex> {
  const index = await fetchJson<StoreIndex>("index.json");
  checkSchema(index.schema_version, "index");
  versions = index.versions ?? {};
  return index;
}

/**
 * The papers of a day or archive file, from the files loaded before if there; `light`, from
 * its light version, without abstracts nor comments (WEB-5), which `withAbstracts` adds.
 */
async function loadPapers(
  path: string,
  what: string,
  signal: AbortSignal | undefined,
  light = false,
): Promise<Paper[]> {
  const asked = light ? lightPath(path) : path;
  const known = recall(asked);
  if (known !== undefined) return known;
  const file = await fetchJson<DayFile | ArchiveFile | TopRecentFile>(asked, signal);
  checkSchema(file.schema_version, what);
  remember(asked, file.papers);
  return file.papers;
}

/**
 * A day file's papers, asked for once more when it fails: a request the network or the
 * site dropped is often answered the second time. Not when the period was left, nor for a
 * file of another schema version.
 */
async function loadDay(
  path: string,
  signal: AbortSignal | undefined,
  light: boolean,
): Promise<Paper[]> {
  try {
    return await loadPapers(path, "day file", signal, light);
  } catch (error) {
    if (signal?.aborted || error instanceof SchemaVersionError) throw error;
    return loadPapers(path, "day file", signal, light);
  }
}

/**
 * Load the papers of the given days, most recent first, with bounded parallelism;
 * `signal` cancels the requests left (the period changed). A day file that fails twice is
 * left out, reported in the console, and its day returned among the `missing` ones, which
 * the period names (SRCH-10); when every one fails, the network or the site is down, and
 * the period fails, as it does for a file of another schema version, which a deploy that
 * went wrong serves. `onNewest` gets the most recent day's papers as soon as they come,
 * for the list to show them while the others load (WEB-4). `light` loads their light
 * versions (WEB-5).
 */
export async function loadDays(
  category: string,
  days: readonly DaySummary[],
  signal?: AbortSignal,
  onNewest?: (papers: Paper[]) => void,
  light = false,
): Promise<{ papers: Paper[]; missing: string[] }> {
  const results: (Paper[] | null)[] = new Array(days.length);
  let failure: unknown;
  let next = 0;

  async function worker(): Promise<void> {
    while (next < days.length) {
      const position = next++;
      const day = days[position];
      if (day === undefined) return;
      const path = `${category}/${day.date}.json`;
      results[position] = await loadDay(path, signal, light).catch((error: unknown) => {
        if (signal?.aborted || error instanceof SchemaVersionError) throw error;
        console.warn(`Could not load the day file ${path}`, error);
        failure = error;
        return null;
      });
      const papers = results[position];
      if (position === 0 && papers && days.length > 1) onNewest?.(papers);
    }
  }

  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL_REQUESTS, days.length) }, worker));
  const missing = days.filter((_, at) => results[at] === null).map(({ date }) => date);
  if (missing.length > 0 && missing.length === days.length) throw failure;
  return { papers: results.flatMap((papers) => papers ?? []), missing };
}

/** Load the archived papers of one year (highly cited older papers); `light`, without abstracts. */
export function loadArchive(
  category: string,
  year: number,
  signal?: AbortSignal,
  light = false,
): Promise<Paper[]> {
  return loadPapers(`${category}/archive/${year}.json`, "archive file", signal, light);
}

/** Load the most cited papers of the last 12 months, which the archive keeps apart (PROD-11). */
export function loadTopRecent(
  category: string,
  signal?: AbortSignal,
  light = false,
): Promise<Paper[]> {
  return loadPapers(`${category}/top-recent.json`, "top-recent file", signal, light);
}

/**
 * Load the archived papers of several years, within `budget`: past it, the best ranked by
 * citations per year of age (`bestRanked`), from the citation shards of those years, how
 * many there were in all, and how many years could not be ranked. `light`, without their
 * abstracts: several years' are most of the archive's bytes (WEB-2).
 */
export async function loadArchiveYears(
  category: string,
  years: readonly number[],
  budget: number,
  signal?: AbortSignal,
  light = false,
): Promise<{ papers: Paper[]; total: number; unranked: number }> {
  const files = await Promise.all(years.map((year) => loadArchive(category, year, signal, light)));
  const papers = files.flat();
  if (papers.length <= budget) return { papers, total: papers.length, unranked: 0 };
  const rankings = await Promise.all(years.map((year) => citationShard(category, String(year))));
  const counts = new Map<string, number>();
  let asOf: string | undefined;
  for (const file of rankings) {
    if (file === null) continue;
    asOf ??= file.generated_at;
    for (const [arxivId, count] of Object.entries(file.counts)) counts.set(arxivId, count);
  }
  const date = asOf === undefined ? new Date() : new Date(asOf);
  return {
    papers: bestRanked(papers, counts, date, budget),
    total: papers.length,
    // Years whose counts did not load: their papers rank last, which the page says.
    unranked: rankings.filter((file) => file === null).length,
  };
}

/**
 * The search shards asked for, by path, for the page's lifetime: apart from the day files
 * loaded, which a month of papers would push out.
 */
const searchShards = new Map<string, Promise<Paper[] | null>>();

/**
 * The papers of a month's search shard (`search-shards.ts`), loaded once for the page and
 * never cancelled, as another period may ask for it while it loads; `null` when it fails
 * (SRCH-10), which is asked for again next time.
 */
function searchShard(category: string, month: string): Promise<Paper[] | null> {
  const path = searchShardPath(category, month);
  let papers = searchShards.get(path);
  if (papers === undefined) {
    papers = fetchJson<SearchShardFile>(path)
      .then((file) => {
        checkSchema(file.schema_version, "search shard");
        return file.papers;
      })
      .catch((error: unknown) => {
        searchShards.delete(path);
        console.warn(`Could not load the search shard ${path}`, error);
        return null;
      });
    searchShards.set(path, papers);
  }
  return papers;
}

/**
 * The papers of the given days from the search shards of their months, without abstracts
 * (PERF-1), and the days of the months whose shard could not be loaded: they are left out,
 * and the period names them.
 */
export async function loadLightDays(
  category: string,
  days: readonly DaySummary[],
): Promise<{ papers: Paper[]; missing: string[] }> {
  const wanted = new Set(days.map(({ date }) => date));
  const months = monthsOf(days);
  const shards = await Promise.all(months.map((month) => searchShard(category, month)));
  const failed = new Set(months.filter((_, at) => shards[at] === null));
  return {
    papers: shards.flatMap((papers) =>
      (papers ?? []).filter((paper) => wanted.has(paper.announced)),
    ),
    missing: days.filter(({ date }) => failed.has(date.slice(0, 7))).map(({ date }) => date),
  };
}

/** What the store holds of a category, where the papers of a shared folder are looked for. */
export interface StoreHolding {
  days: readonly DaySummary[];
  archiveYears: readonly number[];
  /** Whether it keeps the most cited papers of the last 12 months apart. */
  topRecent: boolean;
}

/**
 * The papers of a shared folder (UX-46), by their arXiv ids: from the search shards of the
 * months their ids say they were announced in (without abstracts, which a card loads when
 * opened), then the archive's years, then the most cited papers of the last 12 months,
 * each asked for only for the papers still not found. The papers in the order of the ids,
 * and the ids the site's data does not hold (older than a year and not highly cited, or of
 * a file that failed to load).
 */
export async function loadPapersById(
  category: string,
  ids: readonly string[],
  holding: StoreHolding,
): Promise<{ papers: Paper[]; missing: string[] }> {
  const asked = new Set(ids);
  const found = new Map<string, Paper>();
  const wanted = (papers: readonly Paper[] | null) => {
    for (const paper of papers ?? []) {
      if (asked.has(paper.arxiv_id) && !found.has(paper.arxiv_id)) {
        found.set(paper.arxiv_id, paper);
      }
    }
  };
  const left = () => ids.filter((id) => !found.has(id));
  // A file that fails leaves its papers missing, which the page says.
  const orNone = (what: string) => (error: unknown) => {
    console.warn(`Could not load ${what}`, error);
    return null;
  };

  const held = new Set(monthsOf(holding.days));
  const months = [...new Set(ids.flatMap(candidateMonths))].filter((month) => held.has(month));
  for (const papers of await Promise.all(months.map((month) => searchShard(category, month)))) {
    wanted(papers);
  }
  const archived = new Set(holding.archiveYears);
  const years = [...new Set(left().flatMap(candidateYears))].filter((year) => archived.has(year));
  const files = await Promise.all(
    years.map((year) => loadArchive(category, year).catch(orNone(`the archive of ${year}`))),
  );
  for (const papers of files) wanted(papers);
  if (holding.topRecent && left().length > 0) {
    wanted(await loadTopRecent(category).catch(orNone("the most cited recent papers")));
  }
  return {
    papers: ids.flatMap((id) => found.get(id) ?? []),
    missing: left(),
  };
}

/**
 * The papers of a stored file (a day, a month's search shard, the most cited of the last
 * 12 months, a year of the archive), from the files loaded if there, but not kept among
 * them: a search of every stored paper (PROD-21) reads them all, and keeps only those it
 * finds.
 */
export async function readStoreFile(path: string, signal?: AbortSignal): Promise<Paper[]> {
  const known = recall(path);
  if (known !== undefined) return known;
  const file = await fetchJson<DayFile | SearchShardFile | ArchiveFile | TopRecentFile>(
    path,
    signal,
  );
  checkSchema(file.schema_version, "data file");
  return file.papers;
}

/**
 * The abstracts files asked for, by the paper file they complete: the cards and the lists of
 * the page share them. The oldest leave past {@link ABSTRACT_FILES}.
 */
const abstractFiles = new Map<string, Promise<AbstractsFile["abstracts"]>>();
const ABSTRACT_FILES = 40;

/**
 * The abstracts and comments of a paper file's records (`abstractsPath`, WEB-5), loaded once
 * for the page; asked for again after a failure.
 */
function abstractsOf(path: string): Promise<AbstractsFile["abstracts"]> {
  // Not asked for: the site no longer has it (SCALE-9).
  if (!onSite(path)) return Promise.reject(new Error(`${path} is no longer on the site`));
  let file = abstractFiles.get(path);
  if (file === undefined) {
    // Never cancelled: a card may wait for the file a list left.
    file = fetchJson<AbstractsFile>(abstractsPath(path)).then((loaded) => {
      checkSchema(loaded.schema_version, "abstracts file");
      return loaded.abstracts;
    });
    file.catch(() => abstractFiles.delete(path));
    abstractFiles.set(path, file);
    for (const oldest of abstractFiles.keys()) {
      if (abstractFiles.size <= ABSTRACT_FILES) break;
      abstractFiles.delete(oldest);
    }
  }
  return file;
}

/**
 * A paper whole, with the abstract and comments its light record leaves out, from the
 * abstracts of the paper file it names (`light`); the record itself for a paper loaded
 * whole.
 */
export async function loadWholePaper(paper: Paper): Promise<Paper> {
  if (paper.light === undefined) return paper;
  const abstracts = await abstractsOf(paper.light);
  return withText(paper, abstracts[paper.arxiv_id]);
}

/**
 * Whether the site still has a paper file: a day older than the six months it publishes
 * (SCALE-9), which a saved paper's light record may name, is not in its index's versions.
 * The development server versions none: every file is there.
 */
export function onSite(path: string): boolean {
  return Object.keys(versions).length === 0 || abstractsPath(path) in versions;
}

/**
 * The papers with the abstracts and comments their light records leave out (WEB-5), each
 * paper file's asked for once, a few at a time: the list shows them light first. Only those
 * of `files` when given: a period's older days stay as their search shards hold them
 * (PERF-1). Those of a file that fails stay light, their cards loading it when opened.
 */
export async function withAbstracts(
  papers: readonly Paper[],
  signal?: AbortSignal,
  only?: ReadonlySet<string>,
): Promise<Paper[]> {
  const files = [
    ...new Set(
      papers.flatMap(({ light }) =>
        light === undefined || (only !== undefined && !only.has(light)) ? [] : [light],
      ),
    ),
  ];
  const texts = new Map<string, AbstractsFile["abstracts"]>();
  let next = 0;
  async function worker(): Promise<void> {
    while (next < files.length && !signal?.aborted) {
      const path = files[next++];
      if (path === undefined) return;
      const abstracts = await abstractsOf(path).catch((error: unknown) => {
        console.warn(`Could not load the abstracts of ${path}`, error);
        return null;
      });
      if (abstracts !== null) texts.set(path, abstracts);
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL_REQUESTS, files.length) }, worker));
  if (signal?.aborted) throw new DOMException("The period was left", "AbortError");
  return papers.map((paper) => {
    const abstracts = paper.light === undefined ? undefined : texts.get(paper.light);
    return abstracts === undefined ? paper : withText(paper, abstracts[paper.arxiv_id]);
  });
}

/** A file the pipeline writes for the site, `null` before it first does (HTTP 404). */
async function loadWritten<T extends { schema_version: number }>(
  path: string,
  what: string,
): Promise<T | null> {
  const response = await fetch(dataUrl(path));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Could not load ${path} (HTTP ${response.status})`);
  const file = (await response.json()) as T;
  checkSchema(file.schema_version, what);
  return file;
}

/**
 * The country of each institution of a category's papers (`countries.json`, UX-40), for
 * Rankings' world map; `null` before the pipeline first writes it.
 */
export function loadCountries(category: string): Promise<CountriesFile | null> {
  return loadWritten(`${category}/countries.json`, "countries");
}

/**
 * The topics of a category's titles, rising, cooling and new (`trends.json`, PROD-20), for
 * the Trends view; `null` before the weekly archive first writes it.
 */
export function loadTrends(category: string): Promise<TrendsFile | null> {
  return loadWritten(`${category}/trends.json`, "trends");
}

/** Each category's `trends.json`, asked for once for the page (`trendsOf`). */
const trendsFiles = new Map<string, Promise<TrendsFile | null>>();

/**
 * A category's `trends.json`, asked for once for the page: the note on a topic a search names
 * (PROD-20). `null` when it is not there or fails, which is asked for again next time: the
 * note is a bonus, a failure only said in the console.
 */
export function trendsOf(category: string): Promise<TrendsFile | null> {
  let file = trendsFiles.get(category);
  if (file === undefined) {
    file = loadTrends(category).catch((error: unknown) => {
      console.warn(`Could not load the trends of ${category}`, error);
      trendsFiles.delete(category);
      return null;
    });
    trendsFiles.set(category, file);
  }
  return file;
}

/**
 * Every topic of a category's titles, its papers a month since 2010 (`topics.json`), for the
 * Trends view's explorer, which alone loads it (400 kB); `null` before it is written.
 */
export function loadTopics(category: string): Promise<TopicsFile | null> {
  return loadWritten(`${category}/topics.json`, "topics");
}

/**
 * Load a shard of the citation counts of a category (see `citations.ts`), or `null` if it
 * does not exist: no counts were published yet, or none of its papers has one.
 */
export async function loadCitationShard(
  category: string,
  shard: string,
): Promise<CitationsFile | null> {
  const path = citationShardPath(category, shard);
  // The build versions every shard it writes: one the index does not list does not exist,
  // a month whose papers have no count yet (WEB-9). The development server lists none.
  if (Object.keys(versions).length > 0 && !(path in versions)) return null;
  const response = await fetch(dataUrl(path));
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Could not load citation counts (HTTP ${response.status})`);
  }
  const file = (await response.json()) as CitationsFile;
  checkSchema(file.schema_version, "citations file");
  return file;
}
