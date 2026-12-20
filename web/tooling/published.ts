/**
 * The day files the site publishes (SCALE-9): the last six months of each category, counted
 * back from its newest day, as the feeds count theirs. The repository keeps a year, which the
 * archive needs (a paper enters it at 12 months with the record its day file holds); two
 * categories a year each would take the site past what GitHub Pages serves (about 1.2 GB),
 * six months about 760 MB. The site searches about seven months of cs.CV anyway
 * (`PAPER_BUDGET` and `LIGHT_BUDGET`), five of cs.LG; the most cited papers of the last 12
 * months stay, in `top-recent.json`.
 */
export const SITE_DAYS = 183;

const DAY_MS = 86_400_000;

interface Indexed {
  categories: Record<string, { date: string }[]>;
}

/** Each category's days within `days` calendar days of its newest one, in their order. */
function publishedDays<T extends { date: string }>(days: readonly T[], window: number): T[] {
  const newest = days
    .map(({ date }) => date)
    .sort()
    .at(-1);
  if (newest === undefined) return [...days];
  const since = new Date(Date.parse(newest) - (window - 1) * DAY_MS).toISOString().slice(0, 10);
  return days.filter(({ date }) => date >= since);
}

/** The store's index as the site has it: each category's published days only. */
export function publishedIndex<T extends Indexed>(index: T, window = SITE_DAYS): T {
  return {
    ...index,
    categories: Object.fromEntries(
      Object.entries(index.categories).map(([category, days]) => [
        category,
        publishedDays(days, window),
      ]),
    ),
  };
}

/** The day files of the store the site leaves out, by path under `data/` ("cs.CV/2026-03-02.json"). */
export function unpublishedFiles(index: Indexed, window = SITE_DAYS): Set<string> {
  const kept = publishedIndex(index, window).categories;
  return new Set(
    Object.entries(index.categories).flatMap(([category, days]) => {
      const published = new Set((kept[category] ?? []).map(({ date }) => date));
      return days
        .filter(({ date }) => !published.has(date))
        .map(({ date }) => `${category}/${date}.json`);
    }),
  );
}
