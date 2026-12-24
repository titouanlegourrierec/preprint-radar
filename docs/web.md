# The web app: how it works

The design of `web/` module by module. Read the part you touch before changing it; the tests
pin most of it (`web/tests/`, the smoke test in `web/e2e/`).

## Search (`search.ts`, `highlight.ts`)

- MiniSearch over title, authors, affiliations and their institutions, venue, abstract and
  comments, weighed by `FIELD_BOOSTS` (title 3, authors 2, affiliations and venue 1.5,
  abstract 1, comments 0.5). Only the last word typed is a prefix, from 4 letters, so that
  acronyms stay words ("gan" is not "Gandhi"); one typo is allowed from 7 letters.
  Highlights follow the same rules (`wholeWord`); a filtered name is marked in its own line
  only (`nameHighlights`, `wordStarts`, `affiliationNeedles`, SRCH-8). In a card a mark
  draws itself once, a highlighter's stroke of 320 ms, the title's first (UX-56):
  `Highlighted` keys each by where it starts, so that a word found later strokes alone,
  and nothing moves under reduced motion; high-contrast modes get the system's `Mark`.
- Text is compared folded (`text.ts`): `fold` drops accents and case and spells ß, ł, ø, ı,
  đ, æ plainly, so "Nießner" and "Niessner" are one author (AFF-24); `searchKey`, the key of
  names, graph nodes and feeds, also collapses punctuation. Python's
  `institutions.search_key` must agree: both test suites read
  `tests/fixtures/fold-cases.json`. They still differ on spacing accents, modifier letters,
  the middle dot and combining marks outside `\p{Diacritic}`, which nothing compares.
- `"phrases"` match whole words and `-exclusions` word starts, over one `searchKey` text per
  paper, so punctuation and hyphens do not count. An uppercase `OR` joins the word or phrase
  on each side (SRCH-6: `video nerf OR gan`); a lowercase "or" is a stop word. `parseQuery`
  groups the alternatives (`either`), `queryTree` asks MiniSearch for every free word and
  one alternative per group, `holdsEither` checks a phrase's word order. A pasted arXiv id
  or link means that paper; stop words alone keep every paper. No field prefixes (`title:`).
- Relevance favors papers holding consecutive query words side by side (SRCH-18,
  `adjacentPatterns`, stop words allowed between them): holding every pair triples the score
  (`ADJACENCY_BOOST`), enough to beat the words apart in an abstract, not in a title. It
  took the top 20 results holding the words as typed from 84% to 95%.
- `PaperIndex` builds its full-text index in slices of 10 ms once the list shows (`warm`,
  `WARM_SLICE_MS`: a tap waits no longer, WEB-7), so
  the list never waits (`usePapers().searchable`); a search with words waits for it, the
  count line saying `Indexing N papers for the search…` (WEB-1), rather than build the rest
  at once, which froze the page for seconds.
- Name filters (`NameFilter`): a name clicked on a card, a Rankings row or a graph node
  (`by`, `at`) matches exactly, an author by `searchKey`, an institution by the name
  `institutionsOf` gives it, as the graph and Rankings count, so a row shows as many papers
  as it says. The site names no institution itself: it reads the record's `institutions`
  (`src/preprint_radar/institutions.py`, AFF-13). Typed text (`author`, `aff`) matches word
  prefixes (`startsWords`), but a known acronym (`acronymOf`, `ACRONYMS` in
  `institutions.ts`) means its institution ("HKU" is not "HKUST").
- Several names or venues (SRCH-21): the authors, affiliations and venues are lists, of which
  a paper needs one, and it passes every other filter ("by Hao Li or Kaiming He, at CVPR").
  A name or venue clicked on a card joins those set (`withName`, `withVenue`, once each; any
  venue replaces the others), replacing the text typed it starts with ("gra", then Grace
  Hopper clicked, is her alone); a Rankings row or a graph node shows its own papers, that name
  alone. In the sidebar the text typed is the last name, applied as it is typed; Enter, a
  suggestion chosen (`insertReplacementText`, spelling corrections off) or leaving the field
  keeps it as a chip under the field, which empties for another (`NamesInput`). The venue
  select adds the one chosen, naming how many are set; each chip, there and above the
  papers, removes its value alone. With two of the three set, Match all / Match any
  (`matchAny`, `choiceCount`) chooses between one of each and one of them all ("by Hao Li,
  or at KAIST"); the other filters still narrow either. A feed follows one institution or
  one venue only, never a match of any.
- Typed text applies, and enters the URL, after a 150 ms pause, the field showing it at once
  (`hooks/use-url-state.ts`, `isTypedChange`, PERF-4); a click, a chip kept or removed apply
  at once.
- Authors are keyed by name, since Semantic Scholar splits prolific authors into several
  profiles (AFF-H, decision 13). `graph.countPeople` groups a name's profiles (`author_ids`,
  added by the build) that share an institution or a co-author; more than one group of
  `PERSON_PAPERS` papers or more (one-paper profiles are often orphan duplicates) shows
  "2 people?" (`severalPeople`), the papers still counted together.
- `byCitations` and `byGains` (`?sort=citations`, `?sort=rising`) are stable sorts over the
  relevance order: ties keep the best match first with search words, the newest without
  (CIT-6).
- "With code" (`?code=1`, PROD-12, `code.ts`): a linked GitHub or GitLab repository, else
  Hugging Face models or data; a project page (`*.github.io`) or a user's page is not code.
- Venues (`venues.ts`, `components/VenueSelect.tsx`): one, any (`*`), or a family, every
  edition (`CVPR*`, SRCH-15; a workshop's family is its own), which `venueFacets` lists
  before its editions when more than one is loaded. Subjects (SRCH-9, `subjectsOf`): primary
  or cross-listed (`subjectFacets`). Both facets count every loaded paper, not the results;
  the subject select shows the code (`cs.RO`), the URL the name.

## The list views (`app.tsx`, `view-model.ts`)

- `App` holds the state; `viewModel` works out once what a view shows and offers (DEBT-2):
  archive years or days (`showsArchive`), its order and sorts, its toggles. "Hide seen" is
  the Papers view's; "Show abstracts" that of Papers and Highly cited (PROD-14; the reading
  list always shows them); Export that of those two and the reading list (SRCH-16).
- Star sorts (PROD-18): Most starred (`?sort=stars`, `byStars`) once the loaded papers have
  stars, a repository shared by several papers (`shared`) ranking with the unstarred; Rising
  stars (`?sort=rising-stars`, `byStarGains`) once some gained stars in the week
  (`code.gained`). Before, they fall back to the view's own order and to Most starred, as
  Rising does to Most cited. `codeBadge` shows the stars, their weekly gain, "shared" or the
  Hub's likes, explained in a tooltip and to screen readers.
- A folded card rises under the pointer (`--shadow-raised` and a darker border, the only
  sign in the dark theme) and a click opens it (`openOnClick`, UX-34), except on its links
  and controls or after selecting text; an open card ignores clicks so its text can be
  selected (Less, `o` or Enter fold it). More is last in every row of actions
  (`.paper__more`, UX-50), in the same place on every card. A venue's badge is a button:
  pressed, the list keeps that venue's papers alone (`?venue=NeurIPS+2026`, as a name does
  its author's), a ring of its text's color under the pointer (UX-64). Where the browser animates to
  `auto` (`interpolate-size`, Chromium; others open it at once), a card opens smoothly
  (UX-52): its abstract unfolds in 0.24 s from its three lines (`calc-size`), or from
  nothing with the abstracts hidden (`@starting-style`), the error link and the comments
  fade in, and the cards below slide. It folds at once; a shared link's paper is open from
  the start, centered as it stays; nothing moves under `prefers-reduced-motion`.
- In Highly cited a card shows its rank (`viewModel().ranked`, `.paper__rank`), the first
  three in `--medal-gold`, `--medal-silver`, `--medal-bronze`; "Rank 1" for screen readers.
  A card in its year's top 1%, 5% or 10% by citations says so ("Top 1% of 2017",
  `cohortBadge`, decision 22), from `cohorts.json`, which the build puts into the site's
  `index.json` (`withCohorts`: a kilobyte rather than a request); never for the current year
  or without a count.
- Saving from a card (a change of `saved`, not a card drawn saved) bursts (UX-37), and
  `flyToReadingList` flies a star to the Reading list tab with the Web Animations API,
  styled from code as the CSP allows, while the tab is in sight. `prefers-reduced-motion`
  removes the burst, the flight and the rising card.
- A card's footer (UX-28): facts (venue, day, citations, subject), then actions as neutral
  badges, so that the facts keep the accent, each with an icon (`components/icons.tsx`). A
  link that names a site has its logo (DOI; Code by `codeHost`, pinned for both languages by
  `code-cases.json`): Simple Icons' (CC0) in `currentColor`, a theme's color where UX-65
  gives one (DOI's amber), since a brand's own would vanish in one theme. Every icon is `aria-hidden`: a control's name stays its text.
- Components: `Topbar`, `ResultsHeader`, `ListNotices` (news since the last visit, warnings,
  filters, feed), `NoResults` (why empty, remedies), `SiteFooter` (sources, `Attribution`,
  also in the graph's ⓘ: REL-10). When nothing matches, `NoResults` offers more papers: in
  Papers the longest preset, in Highly cited all its years and its last 12 months when it
  shows fewer ("No highly cited paper of 2017 matches", UX-55); then, from either, the
  search of every stored paper with the same words, as the period picker's iridescent chip.
- The lists look as the graph (UX-33). The sidebar stacks its chips: the papers' source
  (`PeriodPicker`, `ArchivePicker`), then the filters, each named by its placeholder, its
  `title` and for screen readers, selects with `SelectChevron`, fields bordered with
  `--border-strong` (WCAG 1.4.11). A view's notes (what it shows, affiliation coverage, the
  counts' date) are behind the ⓘ by its count (`ViewNotes`, `InfoButton`); stale counts are
  also said above the papers. The search field's ⓘ holds its syntax and keys
  (`#search-hint`, its description). One `Segmented` draws the orders, Rankings' controls
  and the graph's Size by.
- The sidebar folds on a wide screen (UX-35, `SidebarToggle`, `aria-controls="sidebar"`):
  the grid column narrows (`.content--folded`, children clipped, not squeezed), then hides
  (`visibility`, out of the tab order); a badge counts the filters set
  (`activeFilterCount`); the choice is remembered (`loadSidebarFolded`). Under 821 px the
  sidebar stacks above the papers, its filters in `<details>`.
- `components/ErrorBoundary.tsx` (TEST-10): a view that fails to draw says so (Reload, start
  over, the correction contact), the tabs and sidebar still usable, and draws again when the
  state or the papers change (`resetKeys`); a last one wraps the app.
- Print (`@media print`, UX-18): cards in black on white, none split by a page break, each
  with its arXiv address and its open abstract whole; no controls, sidebar or graph; a
  folded card keeps its "+N". Only the cards loaded print.
- Text sizes are in `rem` (UX-16) so the reader's font size scales the page, none under
  11 px at the default 16 (`tests/styles.test.ts`). Standalone controls have a pointer
  target of 24 px at least (WCAG 2.5.8; ⓘ through a pseudo-element); names in a card's lines
  are text, exempt, and checkboxes have labels.
- Dates and numbers are British English whatever the locale (`LOCALE`, `locale.ts`, UX-17:
  "25 Sept 2026", "10,000"); counts go through `countOf` (UX-25).

## URLs and history (`url-state.ts`)

- Every view is a shareable URL. A navigation step (`isNavigation`: another view, paper,
  period, year, category, or a filter set by a click) adds a history entry; typing and
  sorting replace it.
- The top bar (UX-32) spans the window, the tabs outside the views' column so they stay put;
  it keeps one line down to about 950 px. Under 640 px the tabs other than the current one
  show their icon alone (UX-31), labelled for screen readers.
- The repository (`REPOSITORY_URL`, UX-67) is a GitHub icon beside the theme button, on
  every view ("GitHub repository" for screen readers), a link of the footer, and About's
  Source code, which sends a bug or an idea to its issues and a paper's correction to the
  e-mail.
- Tabs are links, `?paper=` included. `paperLink` sends an archived paper (no day file) to
  its Highly cited year, and a last-12-months paper older than the oldest day file to that
  range (`archiveRangeOf`). Share copies the link and changes nothing else.
- Parameters, all optional (`readState`, `writeState`): defaults are left out; an unknown
  `view`, `sort`, `range`, `year`, `cat`, `xl` or `code` reads as the default, an unknown
  `subject` or `venue` is kept and matches nothing. `tests/url-state.test.ts` fails when a
  parameter the code reads is missing here.

  | Parameter | Holds | Default | Read by |
  | --- | --- | --- | --- |
  | `q` | The search words | none | every list, Rankings, the graph |
  | `cat` | The category; another keeps the period, but explicit days it holds none of (`periodIn`, ARCH-4), which a link's URL then corrects to its recent week | the store's first | every view |
  | `from`, `to` | A period of days (`from` alone: one day) | `range` | Papers, the graph and Rankings without `year` |
  | `since` | The days since a day, to the latest (PROD-13) | `range` | the same |
  | `range` | `day`, `week`, `month` (old links' `1`, `5`, `20`, `40`, `all` open the one holding as many days) | `week` | the same |
  | `scope` | `all`: every stored paper, the period aside (PROD-21); a period, archive years or another view leave it | the period | Papers, Rankings |
  | `sort` | `relevance`, `newest`, `citations`, `rising`, `stars`, `rising-stars`, `custom` (UX-39) | `relevance` (`custom` in the reading list without search words) | the lists |
  | `view` | `papers`, `cited`, `graph`, `trends`, `rankings`, `reading-list`, `about` | `papers` | every view |
  | `paper` | An arXiv id: the paper opened (a list) or selected (the graph) | none | the lists, the graph |
  | `year` | `2017`, `2019-2021`, `all`, `last-12-months`; years the archive lacks are corrected in place (`correct`, SRCH-20) | latest year in Highly cited, recent days elsewhere | Highly cited, the graph, Rankings |
  | `focus` | A graph node id (`institution:mit`): its papers alone | none | the graph (other views drop it) |
  | `rank` | `author` (SRCH-13) or `country`, on a world map (UX-41) | institutions | Rankings |
  | `metric` | `papers`, `citations`; for countries also `per-million`, `impact` (highly cited only) | citations for highly cited papers, else papers | Rankings |
  | `folder` | A reading list folder (UX-38), in its links only; a name this browser lacks shows every saved paper | every saved paper | the reading list |
  | `#folder=…&papers=…` | A shared folder's fragment (UX-46): its name and arXiv ids | none | the reading list |
  | `window` | `year`: the last 12 months against the 12 before (PROD-20); a change replaces the entry | `quarter` (90 days against a year before) | Trends |
  | `topic` | A topic key (`world model`, `vla`): the one opened; a history step | none | Trends |
  | `compare` | Topic keys drawn by the explorer, comma-separated, five at most; a change replaces the entry | none | Trends |
  | `by`, `at` | An author or an institution, as clicked: that name only; repeated for several, in their order with `author` and `aff` (SRCH-21) | none | the lists, Rankings |
  | `author`, `aff` | Typed author or affiliation text: word starts; repeated as well | none | the same |
  | `venue` | A venue (`ECCV 2026`), a family (`ECCV*`) or any (`*`, which holds the others); repeated for several | none | the lists, Rankings, the graph |
  | `match` | `any`: a paper of one of the authors, affiliations and venues set, not one of each; written with two of them set only (SRCH-21) | all | the lists, Rankings |
  | `country` | A country of the papers' institutions, its ISO code (`FR`, PROD-22) | none | the lists, Rankings |
  | `subject` | A subject, primary or cross-listed (`Machine Learning (cs.LG)`) | none | the lists, Rankings |
  | `xl` | `0`: cross-lists hidden; no control sets it, old links and saved searches do (its chip clears it) | shown | the lists, Rankings |
  | `code` | `1`: papers that link their code | all | the lists, Rankings |

## Periods and loading (`period.ts`, `data.ts`, `hooks/use-papers.ts`)

- Periods (`components/PeriodPicker.tsx`): a preset (`?range=`: `day`, `week`, `month`, in
  calendar days back from the latest announcement day, so a week holds five announcement
  days, fewer after a holiday; SRCH-14), dates (`?from=&to=`), or the days since a day
  (`?since=`, PROD-13: a bookmark that new days join). Old presets open the one holding as
  many days (`rangeOf`).
- The calendar works from the keyboard (UX-14): Tab reaches one day, arrows move a day or a
  week past the days without papers (`stepDay`), Enter picks, a focused day previews the
  range. Its button ("Period: …", "Papers: …" in the graph, `compact`) is muted when highly
  cited papers show instead (`source`).
- Papers are downloaded and indexed in the browser: a period's latest days whole, within
  `PAPER_BUDGET` (10,000; a year of cs.CV, 46,000, takes about 480 MB to index, which
  crashes phones), its older days from the search shards within `LIGHT_BUDGET` (20,000 more,
  `lightDays`, PERF-1), without abstracts, so about seven months are searchable. The picker
  says which days have their abstracts searched and what both budgets leave out.
- Lists load light first (WEB-5, WEB-2): the build writes beside each paper file (a day, a
  year of the archive, `top-recent.json`) its light version, `<category>/light/<file>`, the
  search shards' records, and its abstracts and comments by id, `<category>/abstracts/<file>`
  (`tooling/light-files.ts`). A period, a year or the last 12 months show from the light
  files, then `withAbstracts` fills them in the background, and the full-text index, which a
  search with words waits for (WEB-1), is built once they came. Several years of the archive
  never fill theirs (5.1 MB compressed for every year instead of 16.1; the picker says
  abstracts are not searched there), nor a period's older days (PERF-1): a card loads its
  own on "Load the abstract" (`loadWholePaper`, from the abstracts file). A week: 0.20 MB
  before the first card instead of 0.72, its abstracts 0.49 MB after. The site holds the
  paper files three ways (207 MB instead of 130 on 2026-11-02); the store's files are the
  whole ones, the format's.
- The list shows the newest day's papers as soon as its file comes (`loadDays`' `onNewest`,
  `usePapers().newest`), the count still loading, while the older days come (WEB-4): the
  default week's first card in half the time. Not in an order of counts, which waits for
  them (UX-58).
- A failed day file is asked for once more, then left out, as are the days of a failed month
  shard, named in a notice with Retry (`missingDays`, `formatMissingDays`, SRCH-10); only a
  period whose every day file fails is an error. A light record loads its abstract from its
  file's abstracts when its card opens or on "Load the abstract" (`hooks/use-whole-paper.ts`,
  `loadWholePaper`); the reading list keeps its `light` (a day, a year, the last 12 months)
  and `code_url`, checked as the build writes them (SEC-2).
  The smoke test builds with `VITE_PAPER_BUDGET=3` so that a day comes from a shard.
- All stored papers (`?scope=all`, PROD-21, `store-search.ts`): "All papers", a choice of
  the Papers view's period picker, the four alike two a row; its button then names it, and a
  preset or a day leaves it; also a remedy when nothing matches. Its icon and an iridescent
  border set it apart (`--shimmer-1` to `4`, a conic gradient turned by `@property`), as
  Claude's ultracode button: chosen, the border turns, and every six seconds a light crosses
  the button under its text while its name shines, eased; it glows once when chosen; out of
  sight it rests (`IntersectionObserver`); nothing moves under `prefers-reduced-motion`.
  Every day file, `top-recent.json`, then each archive year, newest first, four read ahead
  (`searchStore`), each file's papers kept only while `candidateTest` reads them: memory
  holds what passes, not the store. The test lets through every paper the index would find
  (a test checks it): the filters, and each word in the folded text, or, for a word a typo
  may match (7 letters or more), a half of it and then a word of the paper one edit from it.
  5 µs a paper against 175 µs to index it. What passes, `PAPER_BUDGET` at most (newest
  first; the others counted, said above the list), is indexed and searched as a period; the
  count is of the distinct papers read. A word or a filter is needed: without, a notice asks
  for one. While it reads, the count line says how far, and how many papers passed the test
  ("Searching… 42% · 1,204 papers may match", a phone's line), twice a second at most, files
  coming twenty a second; screen readers hear "Searching every stored paper…" once, not each
  step (UX-51). Its code loads with the first such search (1 kB; the button and notices,
  2.4 kB on the landing page, which PERF-17 made room for). On 2026-10-27 (30,842 papers,
  21.6 MB compressed the first time, then the browser's cache, which asks after ten minutes
  whether each file changed), the built site served locally, in Chromium: 1.2 to 1.7 s for a
  narrow search ("nerf", "kaiming he"), 2.8 s for "detection" (5,171 found), 3.2 s for
  "image" (past the budget); 3.5 to 12 s with the processor four times slower. Pages adds
  the reader's bandwidth and a round trip a file (55 files, about 270 in a year). In a
  background tab, the browser's timers slow it to a crawl. Rankings rank them too, chosen
  from their period picker as in Papers (`every`): without a word nor a filter, every stored
  paper, without its abstract and comments (`keep`), beyond the budget, and without a
  full-text index, which only words need; "Reading every stored paper… 42%". The day files'
  papers come from their months' search shards (`light`, SCALE-3), which hold all that
  Rankings read: on 2026-11-02, 3 requests and 1.8 MB compressed instead of 42 and 6.4 MB,
  the archive's 16 MB unchanged (the next to cut, WEB-2). On 2026-10-27,
  31,072 papers ranked 1.4 s after the click (4 s with the processor four times slower), the
  page from 31 to 181 MB; their citations re-ranked them in 0.6 s. A rolling year of day
  files would make 50,000 and more, and a citation shard request a day file: the numbers to
  watch.
- `index.html` preloads `data/index.json` (`<link rel="preload" as="fetch" crossorigin>`);
  `loadIndex` reuses that response only because it fetches it in the same mode and
  credentials: keep the two in step (PERF-14; the smoke test checks the single request).
- Other data files are fetched as `<path>?v=<version>` (`dataUrl`, PERF-8): the build writes
  the first ten hex digits of each loaded file's SHA-256 into the site's `index.json`
  (`versions`, `tooling/data-versions.ts`), since Pages lets browsers cache a file ten
  minutes and a deploy could otherwise mix a fresh index with stale shards. Paths stay the
  store's; the index is never versioned, nor the development server's files.
- `usePapers` cancels the requests of a period left; `data.ts` keeps loaded files (as many
  papers as a period loads, least recently used out first) and loads again only for another
  period (`periodKey`), so Back to the same period keeps the index.
- Highly cited (`?view=cited&year=`) loads archive years ranked by citations (one, a range,
  `all`; by default the latest), chosen in `ArchivePicker` (`components/ArchiveYears.tsx`,
  UX-33). Past `PAPER_BUDGET` papers it keeps the best by citations per year of age, the
  archive's score (`archive-years.ts`, `bestRanked`), and says how many it leaves out
  (PROD-17). The graph and Rankings show archive years when the URL has a `year`; the tabs
  carry it from Highly cited, the Papers tab clears it. The papers of a graph or Rankings of
  archive years open in Highly cited over the same years.
- `year=last-12-months` (PROD-11): the 1,000 most cited papers of the last 12 months, kept
  by the weekly archive in `top-recent.json` ([archive.md](archive.md)), since the store
  holds nothing else older than the day files. `ArchiveRange` is a `YearRange` or
  `LAST_12_MONTHS`, offered once the index has `top_recent` (`shownYears`). Their counts are
  in the year shards, and the build merges `scholar.json` into the file (`paperFiles`,
  `PAPER_FILE_RE`).
- While loading, the header and the graph say what loads, from the index's counts
  (`loadingLine`, over the days `selectDays` keeps). A failed load is an alert with Retry,
  which loads again what failed (UX-6); `loadErrorMessage` reads "Failed to fetch" as "the
  network or the site did not answer".

## What the build derives from `data/` (`vite.config.ts`, `tooling/`)

`vite.config.ts` serves `../data` at `/data` in development and copies it into `dist/` on
build (without dotfiles and `.tmp` files), deriving in both what only the site uses. The
pipeline and `validate` never see these. `base: "./"` keeps the site working under
`user.github.io/<repo>/`.

- **Six months of day files** (`tooling/published.ts`, SCALE-9): the site's index lists each
  category's days within `SITE_DAYS` (183) of its newest one, and everything below derives
  from that index alone; the older day files stay in the repository, which the archive
  needs (a paper enters it at 12 months with its day file's record). Two categories a year
  each would take the site past the 1 GB GitHub Pages serves. The most cited of the last 12
  months stay (`top-recent.json`), their counts in the year shards as the archive's; a link
  to another paper of those months says it may be older than the papers kept, and a saved
  one's card that its day is no longer on the site, linking its abstract on arXiv
  (`onSite`, from the index's versions, never asked for); its count stays, the citation
  shards filing those days' counts by year (`citationShardFiles`' `stored` index). The smoke test's store holds a day outside them.

- **Citation shards** (`tooling/citation-shards.ts`, `src/citations.ts`): `citations.json`
  by month for the day files and by year for the archive
  (`<category>/citations/2026-09.json`). `hooks/use-citations.ts` loads those of the papers
  shown and of the reading list, once a page (`citationShard`), in every category for the
  reading list, whose records do not say theirs (ARCH-4): 11 KB gzipped for the recent
  days instead of 125 KB. A failed one shows no counts and is asked for again when next
  needed (SRCH-10). A paper of a day file and of the archive is in both shards. Shards carry
  the gains of `citation-gains.json` (`gains`): "+12 this week" (`gainLabel`) and Rising
  (`byGains`, CIT-9), offered once gains exist.
- **Search shards** (`tooling/search-shards.ts`, `src/search-shards.ts`, PERF-1): the
  day-file papers by month (`<category>/search/2026-09.json`), as the site gets them but
  without `abstract` and `comments` (about 6 MB gzipped a year), plus `code_url` and `light`
  (the day file holding the whole record); each loaded once a page, never cancelled, and
  kept apart from the cached day files, which a month would push out.
- `tooling/scholar.ts` adds `doi`, and the published `venue` where the comments name none,
  from `scholar.json`; `tooling/code.ts` (PROD-18) adds `code` from `code.json` only where
  the record's link is still its card's (`codeUrl`); `withSiteFields` merges both, in
  development too.
- **Atom feeds** (`tooling/feeds.ts`, `src/feeds.ts`):
  `feeds/<category>/institutions/<slug>.xml` for every institution of the day files and
  `feeds/<category>/venues/<venue>.xml` for `MAJOR_VENUES` (no workshops): the papers of the
  last 60 days (`FEED_DAYS`), at most 30 and 100. The slug is the `searchKey`, hyphenated,
  so `feedOf` finds the feed of a filter. An institution keeps its feed while the site's
  day files (six months, SCALE-9) hold one of its papers, empty after 60 quiet days. `PREPRINT_RADAR_SITE_URL` gives ids
  and `self` links (a local build: `urn:` ids). The window keeps the feeds near 20 MB.
- `noThirdPartyLoads` (`tooling/third-party.ts`) fails the build if the site would load
  anything from another origin (links are fine), as About promises; the one exception is
  Cloudflare Web Analytics, given its token.
- `landingBudget` (`tooling/landing.ts`) fails the build past `LANDING_BUDGET` (100 kB
  gzipped, PERF-15; 75 until PERF-18). What the list never shows loads through `lazyView`
  (`components/lazy-view.tsx`: one request, a notice meanwhile, Reload on failure): the
  graph (PERF-13), the world map, Trends, About, Rankings' tables with their graph model
  (`rankings.ts`, `graph.ts`; `RankingsControls.tsx` stays eager), the folders and the
  shared-folder notice, Highly cited's years (`ArchivePicker`, PERF-17); the CSV, RIS and
  Markdown exports come with the first (`export.ts`), the search of every stored paper with
  its first (`store-search.ts`). Their styles too: each lazy view imports its stylesheet
  (`src/styles/<view>.css`, SCALE-6), which Vite emits with its chunk; `styles.css` keeps
  the palettes, the list's styles and what several views share (a rule moves only when
  every class it names is one lazy chunk's, which a comparison of screenshots of every
  view found unchanged to the pixel). 75.9 kB on 2026-11-03, the stylesheet 9.7 kB of it
  instead of 13.3. The deploy measures a little more than a local build (its
  analytics tag, absolute links): build with `PREPRINT_RADAR_SITE_URL` and
  `PREPRINT_RADAR_ANALYTICS_TOKEN` set to know its figure.
- Biome's `noDescendingSpecificity` holds (WEB-10): no rule follows one of higher
  specificity that ends on the same element, which it would silently lose to, source order
  deciding only between equal ones. A base rule goes before its states; a state written for
  one component whose element (`button`, `svg`, `select`, `a`) other components style later
  is wrapped in `:where()` (`.period-picker__month button:where(:disabled)`), keeping the
  specificity of its base rule, which it follows; never where a rule of the old specificity
  on the same element would then win: a dragged list's `.paper:hover` keeps its specificity
  to undo the card's lift, the folder menu's `.paper:has()` moved before it instead.
- `contentSecurityPolicy` (`tooling/content-security-policy.ts`, SEC-1) adds a CSP meta
  (Pages sends no headers): the site's own scripts, styles, data, images and worker only, so
  third-party text can never run a script. No inline script (`public/theme.js` sets the
  theme); styles are set from code through the CSSOM, never as `style` attributes in HTML.
  The smoke test checks nothing is refused; the development server has no policy.
- **Visits** (UX-47, `tooling/web-analytics.ts`): Cloudflare Web Analytics, only when the
  build gets `PREPRINT_RADAR_ANALYTICS_TOKEN` (a repository variable, public anyway, passed
  by `deploy.yml`). The build appends `beaconTag`, and the policy allows its script and
  report address only (`contentSecurityPolicy(true)`). No cookie, nothing stored; it reports
  the page's address without query or fragment, the referrer and the browser, Cloudflare
  adding the country. About says so when the page holds `script[data-cf-beacon]`. A
  malformed token fails the build; deleting the variable stops counting.
- **The logo** (UX-48, `logo.ts`, `components/Logo.tsx`): the designer's files in `public/`.
  The top bar inlines the lockup, 32 px high, to take the text color and the accent in both
  themes, named once by its `aria-label`. Its paths are never redrawn or optimized:
  `tests/logo.test.ts` compares them with the files, which Biome skips (`!public/*.svg`).
  Never under 24 px high; below, the mark alone.
- **Institutions' logos** (PROD-23, `tooling/logos.ts`, `components/InstitutionLogo.tsx`):
  chosen one by one by hand, never fetched by a rule (the institutions' own icons were 48
  px at best, or blocked). `make logo NAME="…" URL=<file page>` (`tooling/add-logo.ts`)
  takes a file's page on Commons or on a Wikipedia in any language ("Datei:…"), or an
  article's media viewer ("#/media/File:…"): it asks Commons first, which holds nearly all
  of them and answers when the Wikipedias' API refuses a burst, then the page's wiki, and
  refuses a file the wiki shows under fair use, which covers its articles only. It
  downloads the file, lists it in `web/logos.json` with its own page and license, and
  writes it to `public/logos/<name>-<hash>.svg`, named after its content so that no cache
  serves an old one (the git hooks leave these files alone). It tidies an SVG (an editor's
  default DOCTYPE goes; a root sized without a `viewBox` gets one; the root's size follows
  its `viewBox`, the larger side 256 px: Firefox draws an SVG without a size of its own on
  no canvas, the graph's nodes, and an image never grows past it), crops it to `VIEW_BOX`
  (Adobe's mark out of its wordmark, NVIDIA's eye), draws one too detailed to serve as an
  SVG as a PNG `PNG=128` pixels high (`rsvg-convert`; Tsinghua's seal, 423 kB of paths, 26
  kB so), makes a JPEG a PNG (ImageMagick; the site serves SVG and PNG only), and counts
  the stored papers that name the institution, the name being the site's (`institutions`).
  `make logos-review` (`tooling/review-logos.ts`) draws every logo as the site does, light
  and dark: look before keeping one. The build (`institutionLogos`) fails on a file
  missing, misnamed or not listed, an SVG without a `viewBox` or a size in pixels, or one
  holding anything that runs, loads or links (a script, a handler, a `foreignObject`, an
  outside reference, an entity), since opened from the site's origin it would run there;
  SVG preferred, else a PNG of 64 px a side or more. The site's `index.json` gets `logos`
  (name → path). Cards, Rankings' rows and the graph's details show it on a white tile,
  which keeps dark marks readable in the dark theme, hidden from screen readers since the
  name follows. About says they are trademarks, removed on request.
- **A shared link's card** (UX-49, `tooling/share-card.ts`): Open Graph tags and
  `public/share.jpg` (the designer's light card, 1200 by 630, made a JPEG of quality 90 with
  ImageMagick: WhatsApp shows no preview past about 300 kB, a new name makes the apps' caches
  fetch it again), absolute when the build knows `PREPRINT_RADAR_SITE_URL`. Previews run no
  script and the site is one page, so every link shows that card. On a coarse pointer, Share
  opens the system share sheet (`native-share.ts`, Web Share API); elsewhere, or when it
  fails, the link is copied.
- **Pinned dependencies** (SEC-11, SEC-12): `package.json`'s `overrides` pins `css-what` at
  8.1.0 (GHSA-4x64-245j-54h4) and `domutils` at 4.1.0 (quadratic `find` on deeply nested
  documents): the preset's prerender plugin brings `css-select` 5, which asks for `css-what` 6
  and `domutils` 3, and Dependabot cannot cross those majors. The site does not prerender, and
  `css-select` 5 loads the ESM-only versions on Node 22.12 and later (CI's 24). Drop them once
  `@preact/preset-vite` brings `css-select` 7.

## In this browser only

- **Reading list** (`reading-list.ts`, `hooks/use-reading-list.ts`): stored and exported as
  `{version: 1, papers}`, older bare arrays still read. Every entry goes through `toPaper`:
  a bad one is skipped, its arXiv and PDF links rebuilt from its id, an HTML link kept only
  on arxiv.org (SEC-2). Import merges by id; other tabs follow through `storage` events; a
  loaded day's fresher record replaces the saved one; a refused save is said, not swallowed.
- **Folders** (`folders.ts`, `hooks/use-folders.ts`, `components/Folders.tsx`, UX-38):
  stored apart (`preprint-radar:reading-folders`, `[{name, papers: [arXiv ids]}]`) and
  exported in the same file; a paper can be in several (UX-45, `addPaper`, `removePaper`).
  Names are trimmed, cut to 60 characters and unique whatever their case; imported folders
  (`readFolders`, arXiv ids only) merge by name. A folder exports alone (UX-44,
  `folderFile`). The sidebar lists them with counts (`?folder=`), renamed in place or
  deleted after an inline confirmation (the papers stay saved); a card's `FolderMenu` files
  its paper, and unsaving it removes it from every folder (`forgetPaper`).
- **A folder shared by a link** (UX-46, `share.ts`, `hooks/use-shared-folder.ts`,
  `components/SharedNotice.tsx`): Share copies a link with its name and arXiv ids in the
  fragment (at most `MAX_SHARED`, 1,000), which browsers never send, so the list never
  reaches GitHub's servers; a refused clipboard shows the link. The fragment is untrusted
  (`readShare`: the name cleaned, arXiv ids only). The papers are found by id
  (`data.loadPapersById`): in the search shards of the id's month and the next
  (`candidateMonths`), the archive's years (`candidateYears`), then the last 12 months; one
  not held is named with its arXiv link, as is a paper cross-listed months after its
  submission (rare; loading every month's shard would cost about 0.9 MB each). "Add to my
  reading list" copies them into a folder of that name: a folder kept in common would need a
  server.
- **The reading list's own order** (UX-39, `?sort=custom`, `viewModel().custom`): its
  default without search words. A card is dragged by its handle (`.paper__grip`, `draggable`
  only while pressed, so a drag on its text still selects; shown with `hover: hover`) before
  or after the card under the pointer (`movePaper`); Alt+↑ and Alt+↓ move the focused card,
  which keeps the focus; with a search or a folder, a move places it by the neighbours
  shown. Dropped on a folder (`PAPER_DRAG_TYPE`), a paper joins it; on All saved, it leaves
  the folder shown.
- **Saved searches** (`saved-searches.ts`): the query string of their words and filters, so
  that they run on any period, with their papers new since the last visit counted. Save is a
  toggle (UX-59): saved, it reads "✓ Saved", muted and pressed, and keeps the focus; pressed
  again, it forgets the search. The saved search shown is pressed in the list, as the
  reading list's folder shown; the row just saved arrives with a bump (not those there when
  the list first draws), and each count of new papers pops as it arrives. Beside Save,
  Copy link (SRCH-22) gives the search shown to someone else: the address bar's link, its
  period, view and sort too, through a phone's share sheet or copied ("Link copied"); a
  refused clipboard says to copy it from the address bar. A saved search stays in this
  browser: its link is what one shares.
- **The list** (`components/PaperList.tsx`, `paging.ts`) adds `PAGE_SIZE` (40) cards as its
  end comes into view and starts over only for a new list (`listKey`). A card that leaves
  (seen while seen papers are hidden, unsaved from the reading list) does not collapse the
  list: the next card takes the focus; the paper a link opened (`?paper=`) stays until
  folded. It leaves at once, but a copy slides out to the right as it fades and what
  followed in sight glides up once it has (`card-exit.ts`, UX-63: x, s, Seen and the star);
  one that stays, seen but shown, dims in 0.2 s; nothing moves under reduced motion. A "+N" opens its card and focuses the first name it shows. Late counts re-rank the
  list only when its order uses them (UX-23).
- **Triage** (`triage.ts`, `hooks/use-triage.ts`), never in the URL: seen papers per
  category, pruned to the last `SEEN_MONTHS` (3) of identifiers, for "Hide seen" (counted in
  the header, and an empty list's reason, UX-26); the previous visit's newest day, fixed for
  the session, for the "new papers since your last visit" banner, and in Papers' days for a
  "New" by the headings of the days after it and a rule where they end, "Already here at
  your last visit" (UX-54), only where both kinds of day are shown. Every list says its
  end ("End of the list · 31 papers") once its last page is drawn, folded days aside. The
  keys j/k/o/s/x and `/` pass `keyboard.ts`'s typing guard, so the search box has no
  autofocus; Escape leaves it.
- **Preferences** (`preferences.ts`) live in `localStorage`. The theme
  (`hooks/use-theme.ts`) also colors the browser's bar (the `theme-color` metas,
  `theme-color.ts`, `public/theme.js` before first paint), which `tests/styles.test.ts`
  checks (UX-18). The dark palette is a night's, blue-tinted (`--bg` #0f1219, UX-65), the
  favicon's and the browser's bar with it.
- **Color** (UX-65): each view has its own (`--view-papers` … `--view-reading`), which
  its tab's icon wears while it is shown; the actions' icons have theirs, discreetly (PDF
  red, HTML orange, DOI amber, BibTeX green, Share as the links, Graph as its view, Code in
  the text's color); countries wear their flag before their name (`countryFlag`, an emoji
  Windows draws as letters, hidden from screen readers). Marks only, at 3:1 at least: the
  text keeps its colors.

## Withdrawn papers, old ones announced lately, and dates by month

- A paper whose comments say it was withdrawn carries `withdrawn`: its card shows a
  Withdrawn badge, and the pipeline keeps it out of Highly cited (decision 18).
- A paper announced 12 months or more after its identifier's month (an old paper
  cross-listed lately) says "first version 2019" (`firstVersionYear` in `format.ts`,
  PROD-14); old-style identifiers ("cs/0601001") are not read.
- A paper announced before the index's oldest day shows its month alone, "Mar 2021", with a
  tooltip saying why (`formatAnnounced`, META-5): arXiv's catalog dates it by its first
  version or its identifier's month, not its announcement. Once pruning deletes day files,
  their archived papers are dated by month too. Sorting and exports keep the stored date.

## Formulas (`math.ts`, `components/MathText.tsx`, `hooks/use-math.ts`)

- arXiv writes the formulas of titles and abstracts between dollars; the pipeline makes the
  rest of the LaTeX plain and keeps a formula still holding markup as written
  (`latex.plain_text`, decision 17). `MathText` draws each as MathML with Temml, in cards'
  titles and abstracts, the graph's details, Rankings and Trends (UX-69): of 1,602 formulas
  in 834 stored papers, all but 24 that use their authors' own macros (`\Spix`), which
  stay between their dollars, as all do while Temml loads or if it cannot.
- A formula is what Pandoc reads as one (`textPieces`): single dollars around text that
  neither starts nor ends with a space, the closing one before no digit, so that `$20,000
  and $30,000` stay words; or double dollars; never an escaped `\$`.
- Temml is a chunk of its own (60 kB gzipped), loaded once a text shown holds a formula: the
  landing page never waits for it. MathML is the browser's, with no font to load, and no
  inline style once `withoutStyles` drops the few Temml sets (accents, colors, negative
  spaces), which the Content-Security-Policy would refuse. Its output is inserted as HTML:
  Temml escapes the text, and `trust` stays off, refusing `\href` and `\html…`. A bare `%`
  is escaped first (`drawableTex`), which TeX would read as a comment.
- Search, highlighting and exports read the stored text, dollars included; the words of a
  formula are not highlighted.

## Exports and corrections

- `export.ts` writes the results shown as CSV, RIS or Markdown, `bibtex.ts` as BibTeX (a/b/c
  on colliding keys, LaTeX escaping, case-protected words), citing the published DOI when
  known, else arXiv's. The reading list's Import library and Export library carry the whole
  list, its folders and saved searches to another browser (a JSON file).
- A card's BibTeX copies its entry, Share its link (a phone's share sheet, UX-49). A copy
  keeps the badge's name and width, so that its neighbours stay (UX-53): its icon turns to a
  check and a tip rises above it for 1.5 s, the key to cite (`\cite{chen2026r4dgs}`,
  `citationKey`) or "Link copied", which screen readers hear from the card's status line.
  A refused clipboard downloads the entry and says "Downloaded".
- `components/About.tsx` (`?view=about`): the data sources, the correction contact and the
  privacy note; keep it true when the pipeline or the app changes. Its link and each card's
  "Report an error" open a mail with a template (`report.ts`).

## Trends (`components/Trends.tsx`, `trends.ts`, `LineChart.tsx`, `chart.ts`)

- The topics of the titles that rise, cool and are new (PROD-20), from `trends.json`
  (`docs/trends.md`; `loadTrends`, `null` until written, which the view says).
- Two windows (`?window=year`): the last 90 days against the same days a year before
  (`quarter`), or the last 12 months against the 12 before. Rising and Cooling follow the
  pipeline's order, each row with its lift (`lift`: both shares smoothed by the window's
  `added` share, so the figure follows the order), its papers then and now and a sparkline;
  New by papers. Ten rows, then Show all; side by side from 981 px. The other window moves
  the rows as Rankings' metrics do theirs (UX-62).
- A row opens its topic (`?topic=`, a history step) above the lists, focused when opened
  from them: its papers and share, its impact (the share of its papers among the most cited
  tenth of their month: 10% for an average topic), its share chart, its most cited papers,
  and links to its papers in Papers and Highly cited. These search each phrase singular and
  plural, synonyms included (`topicQuery`), since a quoted phrase matches whole words.
- The explorer draws any topic of `topics.json`, single words too, loaded (`loadTopics`,
  400 kB gzipped) only when its field is focused or the link names topics (the smoke test
  checks it); found by word starts (`findTopics`), drawn as quarterly shares (`quarterly`),
  up to `COMPARED` (5). Lines take `--series-1` to `--series-5` and keep their color while
  others come and go (`assignSlots`); the topics drawn are the legend.
- A search naming a listed topic gets a note above Papers and Highly cited (`useTopicNote`,
  `topicNote`: the 90 days' lists, then the 12 months'). `topicsOfQuery` takes the first
  quoted phrase, else the words, the last keyed as the pipeline does (`lastWordKey`: an
  acronym loses only a plural "s", other words are made `singular`;
  `tests/fixtures/singular-cases.json`, read by both test suites); `topicEntry` maps
  synonyms. `trends.json` is fetched once a search is typed (`trendsOf`).
- `--trend-rising` and `--trend-cooling` mark rows and lines, never text. `LineChart` shows
  a crosshair and a tooltip at the point nearest the pointer or the arrow keys (`xScale`,
  `niceTicks`), styled from code, and "Show as a table" for screen readers.

## The graph

- `graph.ts` (pure, tested) builds three layers: papers, institutions, authors. With papers
  on, a paper links to its authors, an institution to the authors the paper places there,
  else to the paper (never to an unplaced author); a name listed twice is one author
  (AFF-21). With papers off, it is the co-occurrence projection, but a paper of more than
  `MAX_CLIQUE_AUTHORS` (50) authors links them only to its institutions (PERF-3, decision
  15): one 561-author paper made 39% of a year's author links. Nodes are keyed by the
  `searchKey` of the pipeline's canonical name, so a company is one node across its ROR
  entries (`rorId`), and two institutions of one name are two only because the pipeline
  names the lesser-known with its place ("Northeastern University (China)", AQ-7). Default: papers and institutions, no isolated nodes.
- `components/GraphView.tsx` holds the state and drives the renderer, with `GraphDetails`
  (the node selected, `nodeConnections`), `GraphLegend`, `GraphFilters`,
  `GraphSettingsPanel` (DEBT-3), `GraphFind`, `GraphInfo` and `GraphTimeline`.
  `graph-layout.ts` gives start positions (each component together, on a spiral);
  `graph-renderer.ts` draws on a canvas and handles the pointer. The view is full screen,
  and a chunk of its own (`components/LazyGraphView.tsx`, PERF-13). A row of the details
  hovered or focused, a connection or a paper, points at its node (UX-61, `setPeek`): a
  ring, its label first, and in bold its link to the node selected or the paths through
  the nodes both link to (`peekLinks`: the papers two institutions share). A connection's
  name and count sit side by side over a bar of its share of the strongest's.
- An institution with a logo (PROD-23) shows it in its node once the node is 10 px across
  on screen (`LOGO_RADIUS_PX`), as labels appear with zoom: on a white disc inside a ring of
  the institution's color, at most 3 px wide, so that the legend still reads, the mark as
  large as the disc holds at its own proportions (`logoBox`), faint with its node under a
  focus. An image is asked for when its node first shows it; `toPng` keeps them (same
  origin). Fewer than 10 px, a logo is a speck: the overview keeps its dots.
- The controls float on the canvas (UX-29), which papers (the URL's) apart from how to draw
  them (this browser's). Top left, chips choose the papers (period, highly cited years,
  venue, words); the Find field (`/`) and the selected node's details below (a bottom sheet
  on a phone); Find's last row filters the papers instead of highlighting. Find matches a
  part of a node's name, and a known acronym its institution and the names holding it as a
  word ("KAIST"; "MIT" is no part of "RMIT"; `nodeMatcher`, by the affiliation filter's
  `acronymOf`, UX-68). Top right,
  `GraphSettingsPanel`: Nodes (layers, thresholds, isolated nodes, Limit), Appearance (Size
  by, node size, Labels, `labelThreshold` reversed), Layout (forces, Reheat), Reset, and the
  exports: PNG (`GraphRenderer.toPng`) and GraphML for Gephi, Cytoscape or NetworkX
  (`graph-export.ts`). `GraphInfo` gives the affiliation coverage, with a caveat below half
  (`affiliationCoverage`, PROD-16), the attribution and the counts' date (REL-10). The
  time-lapse player is absent for a single day; the mouse hint shows from 1,280 px wide,
  where it leaves the player room.
- The layout runs in a module worker (PERF-2): `graph-simulation.ts` is d3-force without a
  DOM (tested in Node); `graph-worker.ts` posts positions as a transferred `Float32Array` at
  most once a frame, numbered by graph so a former graph's late positions are dropped. A
  dragged node is pinned in the worker. Under reduced motion the layout runs to rest at
  once. The canvas's `data-layout` (`moving`, `settled`) is what the smoke test waits for.
- Citations arrive later and are added apart (`withCitations`, PERF-7): a graph with the
  same layout (`sameLayout`) is new counts, not a new graph; nodes sized by citations grow
  (alpha 0.3), sized by papers nothing moves.
- Equilibrium without Reheat (UX-30; `COOLING` in `graph-simulation.ts` holds the
  measurements): a new graph cools without collisions and with little friction
  (`velocityDecay` 0.1) in 530 ticks up to 2,500 nodes, fewer above in proportion
  (`coolingDecay`, at least 80), then a short pass with collisions (alpha 0.1). A layout at
  rest that moves again (Reheat from 0.5, new forces, a mostly laid-out graph at 0.4)
  settles with d3's decay and friction (`SETTLING`). The cooling is hidden above alpha 0.3
  (`Layout.hidden`), while the start spiral bursts open: the canvas keeps its former frame,
  then fades the graph in (`graph__canvas--reveal`).
- Over `LARGE_GRAPH` (2,000) nodes: `theta` 1.2, no collisions, a shorter cooling. Never set
  `distanceMax` nor raise `theta` much: nodes pile up in rings. Small components get extra
  gravity once the largest is big, else its repulsion rings them far off.
- Drawing (PERF-5): a few `Path2D` per frame; the scene in sight is kept while nothing moves
  (`sceneFor`, keyed by `geometry`), so a hover builds only what it lights. A month
  (3,500 papers) is about 5,700 nodes by default, 23,000 with all layers.
- Touch and keyboards (UX-2, decision 14): pinch to zoom (`pinchView`), +, − and Fit
  buttons. Find is a combobox: its first 10 matches listed (arrows and Enter choose one,
  whose details take the focus), Enter and Shift+Enter go through all, counted in a status
  line. The canvas's label counts nodes and links; its description points to Rankings, the
  same data as a table.
- Limit (`maxNodes`) keeps the most frequent institutions and authors, never papers; the
  legend says how many it leaves out (`Graph.eligible`, UX-20). Turning authors on hides the
  authors of a single paper (`authorLayer`), most of the nodes. The time-lapse steps by day,
  or by week or month past 60 steps (`replaySteps`).
- Size by papers (`nodeRadius`) or by citations summed over a node's papers
  (`GraphNode.citations`, `citationRadius`), out of the graph's biggest node (`sizeScale`),
  which gets the largest size: 64, 25 times the smallest, and more past 2,000 nodes with the
  square root of their number (`largestRadius`), as the graph's extent grows, so that the
  biggest node keeps its size on screen in an overview. A fixed scale capped at 28 (54
  papers, 361 citations) made 505 of 2017's 699 institutions and 649 of its papers alike,
  and a month's biggest institution a dot of 5 px (UX-66). Below 21 papers, or 100
  citations, a graph is sized as if its biggest node had these, so that 3 citations make no
  hub. A time-lapse sizes each day by the whole period (`GraphView`). Contrast
  (`sizeContrast`, -1 to 1, `scaledRadius`) raises a node's share of the biggest to the
  power 4^contrast: in proportion at 0, as Rankings' bars, since the eye compares diameters;
  areas in proportion at -0.5, where Google's lead over Carnegie Mellon looked twice, not
  four times; drawn together further left (as a logarithm would: 1, 5 and 30 citations
  apart on recent papers); exaggerated to the right. A paper's square has its circle's area,
  so that equal counts look alike. The always-labelled biggest nodes follow the sizing.
- Rankings (`rankings.ts`, `components/Rankings.tsx`): the institutions or authors of the
  papers shown, by papers or citations, named through `buildGraph` to match the graph.
  Institutions rank on the papers with known affiliations: the ⓘ gives their share
  (`format.affiliationCoverage`), and below half the table says the others count for none
  (PROD-16). A column header sorts by it (`SortHeader`, UX-42), with `aria-sort`. Both
  tables, institutions or authors and countries, show the first three ranks in Highly
  cited's medals and, under the number ranked by, a bar of its share of the first row's
  (`RankCell`, `shareOf`, UX-60); still, the value written. Another metric, chosen by the
  reader, glides each row in sight from its former place to its new one (UX-62,
  `hooks/use-reorder.ts`: FLIP in WAAPI, 420 ms, newcomers fading in; another period or
  search only redraws) and marks by its rank how far it moved, "▲12", "▼3" or "new"
  (`moves.ts`), until another list; Trends says it to screen readers too ("up 5 places from
  the 90 days"). The map's tints shift in 0.4 s. Nothing moves under reduced motion, the
  marks staying.
- **The world map** (UX-41, `world.ts`, `components/WorldMap.tsx`, `?rank=country`), loaded
  when chosen (`LazyWorldMap`, 49 kB gzipped). A paper counts fractionally in the countries
  of its institutions with a ROR id (`countries.json`, UX-40), its citations shared alike,
  so a collaboration counts once. Metrics: papers, citations, papers per million people
  (from `MIN_POPULATION`, a million), and impact, citations per paper over every placed
  paper's (from `MIN_IMPACT_PAPERS`, 10; highly cited papers only). A country pinned, on
  the map or in the table, offers its papers below the map: Papers, or Highly cited over
  archive years, filtered on it (`?country=FR`, PROD-22).
- **The country filter** (PROD-22): `Paper.countries`, the ISO codes of its institutions'
  countries, which the build merges from `countries.json` by their ROR ids, as the map
  counts them (`tooling/countries.ts`, in the day and archive files and the search shards
  alike), or an affiliation that ends with the country's name (`inCountry`: those the rules
  named without an id, 29 French papers more than the ids' 728 on 2026-10-28). A chip
  says it ("in France", `countryName`, the browser's `Intl.DisplayNames`). A search that
  names a country among the papers' ("France", "USA": `countryNamed`) offers it, "Show the
  312 papers with an institution in France", rather than changing what the words find:
  "Paris, France" in an affiliation still matches the word.
- The shapes are Natural Earth's 1:110m countries in the Equal Earth projection, which keeps
  areas (`src/geo/world.json`, written by `tooling/world-map.ts`); countries too small are
  dots at their 1:50m label points. Classes (`--map-s0`…`--map-s5`; `--map-d0`…`--map-d4`
  for impact, on fixed `IMPACT_THRESHOLDS`; hatching without a value), the volume metrics'
  classes on a log scale (`logThresholds`), as a few countries hold most papers. The table
  under the map holds its values for the keyboard and screen readers, and pins a country by
  name.
- Flat or a globe (UX-43, `components/MapFrame.tsx`, `map-view.ts`, `loadMapGlobe`). The
  flat map zooms up to `MAX_ZOOM` (8×); the globe (`geoOrthographic`) turns by a drag and to
  a country pinned (at once under reduced motion), projected again at most once a frame.
  Both zoom by the buttons, a pinch or the wheel with Ctrl or ⌘ (`wheelFactor`): the wheel
  alone scrolls the page, as does a finger (`touch-action: pan-y`) but on a zoomed map. A
  tooltip points at a country's largest part (`anchorOf`).
- A connection in the details lists, on a click, the papers its link stands for
  (`linkPapers`: in the projection, those that link the two). "Focus on this"
  (`papersOfNode`, `?focus=institution:<key>`) shows the graph of a node's papers alone; the
  id matches as nodes are keyed, a node not drawn is named by `nodeLabel`, a focus without
  papers among those shown says so, and other views drop it.
