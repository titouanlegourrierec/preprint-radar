import { describe, expect, it } from "vitest";
import { publishedIndex, SITE_DAYS, unpublishedFiles } from "../tooling/published";

const days = (...dates: string[]) => dates.map((date) => ({ date, count: 1 }));

describe("the days the site publishes (SCALE-9)", () => {
  const index = {
    schema_version: 1,
    categories: {
      // Six months and a day back from its newest day, 2027-03-20, is 2026-09-18.
      "cs.CV": days("2027-03-20", "2027-01-04", "2026-09-19", "2026-09-18", "2026-03-02"),
      // Counted from its own newest day, not the other category's.
      "cs.LG": days("2026-12-18", "2026-11-19"),
    },
    archives: { "cs.CV": [{ year: 2017, count: 1 }] },
  };

  it("are each category's days within six months of its newest one", () => {
    expect(SITE_DAYS).toBe(183);
    const published = publishedIndex(index);

    expect(published.categories["cs.CV"]?.map(({ date }) => date)).toEqual([
      "2027-03-20",
      "2027-01-04",
      "2026-09-19",
    ]);
    expect(published.categories["cs.LG"]).toEqual(index.categories["cs.LG"]);
    // The rest of the index as it was, the store's left alone.
    expect(published.archives).toBe(index.archives);
    expect(published.schema_version).toBe(1);
    expect(index.categories["cs.CV"]).toHaveLength(5);
  });

  it("names the day files it leaves out, by their path in the store", () => {
    expect(unpublishedFiles(index)).toEqual(
      new Set(["cs.CV/2026-09-18.json", "cs.CV/2026-03-02.json"]),
    );
    expect(unpublishedFiles(index, 1)).toEqual(
      new Set([
        "cs.CV/2027-01-04.json",
        "cs.CV/2026-09-19.json",
        "cs.CV/2026-09-18.json",
        "cs.CV/2026-03-02.json",
        "cs.LG/2026-11-19.json",
      ]),
    );
  });

  it("keeps a category without days as it is", () => {
    const empty = { categories: { "cs.CV": [] } };
    expect(publishedIndex(empty)).toEqual(empty);
    expect(unpublishedFiles(empty).size).toBe(0);
  });
});
