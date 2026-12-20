import { createHash } from "node:crypto";
import {
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import preact from "@preact/preset-vite";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { abstractsPath, lightPath } from "./src/search-shards";
import type { CodeFile, Cohort, CohortsFile, ScholarFile, StoreIndex } from "./src/types";
import type { CountriesFile } from "./src/world";
import { citationShardFiles } from "./tooling/citation-shards";
import { withCohorts } from "./tooling/cohorts";
import { contentSecurityPolicy as policy } from "./tooling/content-security-policy";
import { fileVersions, withVersions } from "./tooling/data-versions";
import { describing } from "./tooling/description";
import { feedFiles } from "./tooling/feeds";
import { LANDING_BUDGET, landingAssets, landingReport } from "./tooling/landing";
import { splitPaperFile } from "./tooling/light-files";
import { type LogosManifest, logoPaths, logoProblems, withLogos } from "./tooling/logos";
import { publishedIndex, unpublishedFiles } from "./tooling/published";
import { paperFiles, withSiteFields } from "./tooling/scholar";
import { searchShardFiles } from "./tooling/search-shards";
import { shareImageTags } from "./tooling/share-card";
import { thirdPartyLoads } from "./tooling/third-party";
import { analyticsToken, beaconTag } from "./tooling/web-analytics";

// The repository's store; the smoke test (e2e/) builds the site over a small one instead.
const DATA_DIR = resolve(
  import.meta.dirname,
  process.env.PREPRINT_RADAR_DATA_DIR ?? resolve(import.meta.dirname, "..", "data"),
);

// The institutions' logos, kept by hand (PROD-23, `make logo`): the list and the files.
const LOGOS_MANIFEST = resolve(import.meta.dirname, "logos.json");
const LOGOS_DIR = resolve(import.meta.dirname, "public", "logos");

/** `logos.json`, read again each time, so that the development server sees a new logo. */
function logoManifest(): LogosManifest {
  return existsSync(LOGOS_MANIFEST)
    ? (JSON.parse(readFileSync(LOGOS_MANIFEST, "utf8")) as LogosManifest)
    : { logos: {} };
}

/**
 * Reads a JSON file of the store by its path under `data/`; `null` when there is none. Its
 * index is the site's, with the days the site publishes only (`tooling/published.ts`,
 * SCALE-9), so that all the build derives from the day files (shards, light files, feeds,
 * versions) holds those alone.
 */
function jsonReader(dataDir: string): (path: string) => unknown {
  return (path) => {
    const file = resolve(dataDir, path);
    if (!existsSync(file)) return null;
    const content = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return path === "index.json" ? publishedIndex(content as StoreIndex) : content;
  };
}

/**
 * The citation shards of the store (`src/citations.ts`), derived again in development when
 * the index, a `citations.json` or its gains change (`make citations` while the server runs).
 */
function shardsOf(dataDir: string): () => Map<string, string> {
  let cached: { stamp: string; files: Map<string, string> } | null = null;
  return () => {
    const sources = existsSync(dataDir)
      ? [
          resolve(dataDir, "index.json"),
          ...readdirSync(dataDir).flatMap((name) => [
            resolve(dataDir, name, "citations.json"),
            resolve(dataDir, name, "citation-gains.json"),
          ]),
        ].filter((path) => existsSync(path))
      : [];
    const stamp = sources.map((path) => `${path}@${statSync(path).mtimeMs}`).join("\n");
    if (cached?.stamp !== stamp) {
      // The counts of the days the site leaves out too, for the papers saved then (SCALE-9).
      const stored = resolve(dataDir, "index.json");
      cached = {
        stamp,
        files: citationShardFiles(
          jsonReader(dataDir),
          existsSync(stored) ? (JSON.parse(readFileSync(stored, "utf8")) as StoreIndex) : null,
        ),
      };
    }
    return cached.files;
  };
}

/**
 * The search shards of the store (`src/search-shards.ts`), derived again in development when
 * the index (a new day, or day files written again), a `scholar.json` or a `code.json` changes.
 */
function searchShardsOf(dataDir: string): () => Map<string, string> {
  let cached: { stamp: string; files: Map<string, string> } | null = null;
  return () => {
    const sources = existsSync(dataDir)
      ? [
          resolve(dataDir, "index.json"),
          ...readdirSync(dataDir).flatMap((name) => [
            resolve(dataDir, name, "scholar.json"),
            resolve(dataDir, name, "code.json"),
          ]),
        ].filter((path) => existsSync(path))
      : [];
    const stamp = sources.map((path) => `${path}@${statSync(path).mtimeMs}`).join("\n");
    if (cached?.stamp !== stamp) cached = { stamp, files: searchShardFiles(jsonReader(dataDir)) };
    return cached.files;
  };
}

// The site's address, which the feeds' links need; the deploy workflow sets it.
const SITE_URL = process.env.PREPRINT_RADAR_SITE_URL || null;
/** Cloudflare Web Analytics' site token (UX-47): visits are counted only when it is given. */
const ANALYTICS_TOKEN = analyticsToken(process.env.PREPRINT_RADAR_ANALYTICS_TOKEN);

/**
 * The repository the site links and where its readers send corrections and removal requests
 * (PUB-5): the deployment's own, so that a copy deployed from a fork never sends them to this
 * one's maintainer. Actions names the repository; a fork's contact is its
 * `PREPRINT_RADAR_CORRECTION_CONTACT` variable, without which the site offers none.
 */
const HOME_REPOSITORY = "titouanlegourrierec/preprint-radar";
const HOME_CONTACT = "titouanlegourrierec@kaist.ac.kr";
const REPOSITORY = process.env.GITHUB_REPOSITORY || HOME_REPOSITORY;
const REPOSITORY_URL = `${process.env.GITHUB_SERVER_URL || "https://github.com"}/${REPOSITORY}`;
const CORRECTION_CONTACT =
  process.env.PREPRINT_RADAR_CORRECTION_CONTACT ||
  (REPOSITORY === HOME_REPOSITORY ? HOME_CONTACT : "");

/**
 * The Atom feeds of the store (`tooling/feeds.ts`), derived again in development when the
 * index changes (a new day) or `scholar.json` does.
 */
function feedsOf(dataDir: string): () => Map<string, string> {
  let cached: { stamp: string; files: Map<string, string> } | null = null;
  return () => {
    const sources = existsSync(dataDir)
      ? [
          resolve(dataDir, "index.json"),
          ...readdirSync(dataDir).map((name) => resolve(dataDir, name, "scholar.json")),
        ].filter((path) => existsSync(path))
      : [];
    const stamp = sources.map((path) => `${path}@${statSync(path).mtimeMs}`).join("\n");
    if (cached?.stamp !== stamp)
      cached = { stamp, files: feedFiles(jsonReader(dataDir), SITE_URL) };
    return cached.files;
  };
}

// A day or archive file, or the most cited papers of the last 12 months, whose records the
// site gets with their DOI, published venue and the stars of their code.
const PAPER_FILE_RE = /^\/([^/]+)\/(?:\d{4}-\d{2}-\d{2}|archive\/\d{4}|top-recent)\.json$/;
// Its light version, or its abstracts, which the build derives from it (WEB-5).
const SPLIT_FILE_RE =
  /^\/([^/]+)\/(light|abstracts)\/((?:\d{4}-\d{2}-\d{2}|archive\/\d{4}|top-recent)\.json)$/;

/**
 * Serve the repository's `data/` store at `/data` during development and copy it into the
 * build output, so the Python pipeline and the web app share a single source of truth. What
 * only the site uses is derived from it here, not stored: the citation shards, the search
 * shards, the records with what `scholar.json` and `code.json` know (`tooling/scholar.ts`,
 * `tooling/code.ts`), the Atom feeds, at `/feeds`, and the version of each file in the
 * index (`tooling/data-versions.ts`, the build only).
 */
function paperData(dataDir: string): Plugin {
  const shards = shardsOf(dataDir);
  const searchShards = searchShardsOf(dataDir);
  const feeds = feedsOf(dataDir);
  const read = jsonReader(dataDir);
  const scholarOf = (category: string) => read(`${category}/scholar.json`) as ScholarFile | null;
  const codeOf = (category: string) => read(`${category}/code.json`) as CodeFile | null;
  const countriesOf = (category: string) =>
    read(`${category}/countries.json`) as CountriesFile | null;
  // Each category's cohorts, for the site's index: the badges' "Top 1% of 2017".
  const cohortsOf = (index: StoreIndex | null) => {
    const cohorts: Record<string, Record<string, Cohort>> = {};
    for (const category of Object.keys(index?.categories ?? {})) {
      const file = read(`${category}/cohorts.json`) as CohortsFile | null;
      if (file !== null) cohorts[category] = file.years;
    }
    return cohorts;
  };
  return {
    name: "preprint-radar:data",
    configureServer(server) {
      server.middlewares.use("/feeds", (req, res, next) => {
        const path = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
        const feed = feeds().get(`feeds${path}`);
        if (feed === undefined) {
          next();
          return;
        }
        res.setHeader("Content-Type", "application/atom+xml; charset=utf-8");
        res.end(feed);
      });
      server.middlewares.use("/data", (req, res, next) => {
        const path = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
        const shard = shards().get(path.slice(1)) ?? searchShards().get(path.slice(1));
        if (shard !== undefined) {
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(shard);
          return;
        }
        const split = SPLIT_FILE_RE.exec(path);
        if (split) {
          const [, category = "", kind, rest = ""] = split;
          const whole = resolve(dataDir, category, rest);
          if (!whole.startsWith(dataDir + sep) || !existsSync(whole)) {
            next();
            return;
          }
          const text = withSiteFields(
            readFileSync(whole, "utf8"),
            scholarOf(category),
            codeOf(category),
            countriesOf(category),
          );
          const parts = splitPaperFile(text, `${category}/${rest}`);
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(kind === "light" ? parts.light : parts.abstracts);
          return;
        }
        const file = resolve(dataDir, `.${path}`);
        if (!file.startsWith(dataDir + sep) || !existsSync(file) || !statSync(file).isFile()) {
          next();
          return;
        }
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        if (path === "/index.json") {
          const index = read("index.json") as StoreIndex;
          res.end(
            withLogos(
              withCohorts(JSON.stringify(index), cohortsOf(index)),
              logoPaths(logoManifest()),
            ),
          );
          return;
        }
        const category = PAPER_FILE_RE.exec(path)?.[1];
        if (category !== undefined) {
          const text = readFileSync(file, "utf8");
          res.end(
            withSiteFields(text, scholarOf(category), codeOf(category), countriesOf(category)),
          );
          return;
        }
        createReadStream(file).pipe(res);
      });
    },
    writeBundle(options) {
      if (options.dir && existsSync(dataDir)) {
        const output = resolve(options.dir, "data");
        const storeIndex = resolve(dataDir, "index.json");
        // The day files older than the site's six months, which the repository keeps (SCALE-9).
        const unpublished = existsSync(storeIndex)
          ? unpublishedFiles(JSON.parse(readFileSync(storeIndex, "utf8")) as StoreIndex)
          : new Set<string>();
        // Not the leftovers of an interrupted write, nor dotfiles (.DS_Store), nor the list of
        // papers removed on request, which the site has no use for (PUB-1), nor those days.
        cpSync(dataDir, output, {
          recursive: true,
          filter: (source) =>
            !basename(source).startsWith(".") &&
            !source.endsWith(".tmp") &&
            basename(source) !== "corrections.json" &&
            !unpublished.has(
              source
                .slice(dataDir.length + 1)
                .split(sep)
                .join("/"),
            ),
        });
        for (const [path, text] of [...shards(), ...searchShards()]) {
          const target = resolve(output, path);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, text);
        }
        for (const [path, text] of feeds()) {
          const target = resolve(options.dir, path);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, text);
        }
        const index = read("index.json") as StoreIndex | null;
        const merged = new Map<
          string,
          [ScholarFile | null, CodeFile | null, CountriesFile | null]
        >();
        for (const { category, path } of index ? paperFiles(index) : []) {
          if (!merged.has(category)) {
            merged.set(category, [scholarOf(category), codeOf(category), countriesOf(category)]);
          }
          const [scholar, code, countries] = merged.get(category) ?? [null, null, null];
          const target = resolve(output, path);
          if (!existsSync(target)) continue;
          const text = withSiteFields(readFileSync(target, "utf8"), scholar, code, countries);
          writeFileSync(target, text);
          // Its light version and its abstracts, which the lists load first and after (WEB-5).
          const parts = splitPaperFile(text, path);
          for (const [split, content] of [
            [lightPath(path), parts.light],
            [abstractsPath(path), parts.abstracts],
          ] as const) {
            const written = resolve(output, split);
            mkdirSync(dirname(written), { recursive: true });
            writeFileSync(written, content);
          }
        }
        // Last, the version of each file the site loads, as written (PERF-8).
        const loadable = [
          ...(index
            ? paperFiles(index).flatMap(({ path }) => [path, lightPath(path), abstractsPath(path)])
            : []),
          ...(index
            ? Object.keys(index.categories).flatMap((category) =>
                ["countries.json", "trends.json", "topics.json"].map(
                  (name) => `${category}/${name}`,
                ),
              )
            : []),
          ...shards().keys(),
          ...searchShards().keys(),
        ];
        const versions = fileVersions(
          loadable,
          (path) => {
            const target = resolve(output, path);
            return existsSync(target) ? readFileSync(target) : null;
          },
          (content) => createHash("sha256").update(content).digest("hex"),
        );
        const indexFile = resolve(output, "index.json");
        if (index !== null) {
          const text = withVersions(JSON.stringify(index), versions);
          writeFileSync(
            indexFile,
            withLogos(withCohorts(text, cohortsOf(index)), logoPaths(logoManifest())),
          );
        }
      }
    },
  };
}

/**
 * The Content-Security-Policy as a meta (GitHub Pages sends no headers), right after the
 * charset, since it applies to what follows only, and with a token, Cloudflare Web
 * Analytics' script before the body's end, as its snippet goes (UX-47). The development
 * server goes without either, its module reloading being inline.
 */
function contentSecurityPolicy(): Plugin {
  const charset = '<meta charset="UTF-8" />';
  return {
    name: "preprint-radar:content-security-policy",
    apply: "build",
    transformIndexHtml(html) {
      if (!html.includes(charset)) throw new Error(`index.html has no ${charset} to follow`);
      const meta = `<meta http-equiv="Content-Security-Policy" content="${policy(ANALYTICS_TOKEN !== null)}" />`;
      const page = html.replace(charset, `${charset}\n    ${meta}`);
      if (ANALYTICS_TOKEN === null) return page;
      if (!page.includes("</body>")) throw new Error("index.html has no </body> to end");
      return page.replace("</body>", `  ${beaconTag(ANALYTICS_TOKEN)}\n  </body>`);
    },
  };
}

/**
 * Fail the build, or the development server's start, on a logo of `logos.json` missing,
 * unsafe or not named after its content, or a file of `public/logos/` it does not list
 * (PROD-23): served from the site's origin, a script in an SVG would run there.
 */
function institutionLogos(): Plugin {
  return {
    name: "preprint-radar:institution-logos",
    buildStart() {
      const files = existsSync(LOGOS_DIR) ? readdirSync(LOGOS_DIR) : [];
      const problems = logoProblems(
        logoManifest(),
        files.filter((file) => !file.startsWith(".")),
        (file) => {
          const path = resolve(LOGOS_DIR, file);
          return existsSync(path) ? readFileSync(path) : null;
        },
        (content) => createHash("sha256").update(content).digest("hex"),
      );
      if (problems.length > 0) this.error(`logos.json: ${problems.join("; ")}`);
    },
  };
}

/**
 * The categories the store holds, named in the page's description and the manifest's
 * (ARCH-4), which say cs.CV in their source.
 */
function siteDescription(dataDir: string): Plugin {
  const categories = () => {
    const path = resolve(dataDir, "index.json");
    if (!existsSync(path)) return [];
    const index = JSON.parse(readFileSync(path, "utf8")) as StoreIndex;
    return Object.keys(index.categories).sort();
  };
  let outDir = "";
  return {
    name: "preprint-radar:site-description",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    transformIndexHtml(html) {
      return describing(html, categories());
    },
    // After the public files are copied.
    closeBundle() {
      const manifest = resolve(outDir, "manifest.webmanifest");
      writeFileSync(manifest, describing(readFileSync(manifest, "utf8"), categories()));
    },
  };
}

/** The image of the card a shared link shows, after the card's tags (UX-49). */
function shareCard(): Plugin {
  const anchor = '<meta name="twitter:card" content="summary_large_image" />';
  return {
    name: "preprint-radar:share-card",
    apply: "build",
    transformIndexHtml(html) {
      if (!html.includes(anchor)) throw new Error(`index.html has no ${anchor} to follow`);
      const tags = shareImageTags(SITE_URL);
      return html.replace(anchor, [anchor, ...tags].join("\n    "));
    },
  };
}

/** Print what the landing page loads, gzipped, and fail the build past its budget (PERF-15). */
function landingBudget(): Plugin {
  return {
    name: "preprint-radar:landing-budget",
    apply: "build",
    // After Vite has emitted index.html.
    enforce: "post",
    generateBundle(_, bundle) {
      const text = (name: string): string | null => {
        const output = bundle[name];
        if (output === undefined) return null;
        return output.type === "chunk" ? output.code : String(output.source);
      };
      const html = text("index.html");
      if (html === null) return;
      const files = new Map([["index.html", html]]);
      for (const asset of landingAssets(html)) files.set(asset, text(asset) ?? "");
      const { bytes, line } = landingReport(files, (code) => gzipSync(code, { level: 9 }).length);
      this.info(line);
      if (bytes > LANDING_BUDGET) this.error(`${line}: past the budget`);
    },
  };
}

/**
 * Fail the build if the site would load anything from another origin (see About, privacy),
 * but the analytics script given a token, which the policy allows alone (UX-47).
 */
function noThirdPartyLoads(): Plugin {
  const allowed = ANALYTICS_TOKEN === null ? null : beaconTag(ANALYTICS_TOKEN);
  return {
    name: "preprint-radar:no-third-party-loads",
    apply: "build",
    // After Vite has emitted index.html.
    enforce: "post",
    generateBundle(_, bundle) {
      for (const [fileName, output] of Object.entries(bundle)) {
        const emitted = output.type === "chunk" ? output.code : String(output.source);
        const code =
          allowed !== null && fileName === "index.html" ? emitted.replace(allowed, "") : emitted;
        const found = thirdPartyLoads(fileName, code);
        if (found.length > 0) {
          this.error(`${fileName} loads from another origin: ${found.join(", ")}`);
        }
      }
    },
  };
}

export default defineConfig({
  // Relative base: the site works under any GitHub Pages path (user.github.io/<repo>/).
  base: "./",
  define: {
    __CORRECTION_CONTACT__: JSON.stringify(CORRECTION_CONTACT),
    __REPOSITORY_URL__: JSON.stringify(REPOSITORY_URL),
  },
  plugins: [
    preact(),
    paperData(DATA_DIR),
    institutionLogos(),
    contentSecurityPolicy(),
    shareCard(),
    siteDescription(DATA_DIR),
    noThirdPartyLoads(),
    landingBudget(),
  ],
  // The graph layout runs in a module worker (graph-worker.ts), split like the app.
  worker: { format: "es" },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // tests/styles.test.ts reads the stylesheet's text; other CSS stays empty in tests.
    css: { include: [/styles\.css/] },
    // `npm test` measures the pure modules, every one above these floors. Components,
    // hooks and what needs a DOM (canvas, downloads, keys) run in the browser only.
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [
        "src/hooks/**",
        "src/graph-renderer.ts",
        "src/graph-worker.ts",
        "src/download.ts",
        "src/card-exit.ts",
        "src/keyboard.ts",
        "src/main.tsx",
      ],
      reporter: ["text-summary"],
      thresholds: { perFile: true, lines: 90, statements: 90, functions: 85, branches: 70 },
    },
  },
});
