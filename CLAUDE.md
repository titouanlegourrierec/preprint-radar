# CLAUDE.md

Preprint Radar: a Python pipeline collects the papers announced daily on arXiv (listing,
abstracts, affiliations) into `data/`, and a static Preact app in `web/` lets people search
them. It is deployed on GitHub Pages; there is no server.

## Read before changing

- `sources/arxiv_html.py`, `affiliations/`, `venue.py`, `latex.py`, the cleaning or the author mapping:
  `docs/extraction.md`.
  Every rule there came from a real page; never "simplify" one away.
- `archive/`, `sources/semantic_scholar.py`, `sources/openalex.py`, `sources/arxiv_oai.py`:
  `docs/archive.md`.
- `trends.py`, `trends.json` or `topics.json`: `docs/trends.md`.
- `web/`: `docs/web.md`, for the part you touch.
- A file of `data/`, a field of a record, `SCHEMA_VERSION`: `docs/data-format.md`, the
  public format; `tests/unit/test_data_format_doc.py` fails when a field the store writes
  is not in it.
- A workflow, a failure or a log line: `docs/operations.md`, the runbook by symptom. Its
  signals are quoted from the code, and `tests/unit/test_operations_doc.py` fails when one
  no longer exists.
- `docs/roadmap.md` tracks the audit's items (`docs/audit/2026-09-30.md` and
  `docs/audit/2026-11-02.md` are frozen snapshots: never edit them); the first audit closed on 2026-11-02; the second's items have their
  section, and items found outside an audit go to *After the audit*.

## Commands

Use the Makefile; `make help` lists every target (`install`, `build`, `clean`, `pre-commit`…).

- `make check`: what CI runs, `make quality` (ruff format and lint, ty, Biome, tsc,
  actionlint, zizmor with `.github/zizmor.yml`) then `make test` (pytest and Vitest, offline). Run it before saying a change
  is done. Single checks: `uv run pytest tests/unit/test_paper_store.py -k merge`,
  `cd web && npx vitest run tests/search.test.ts`.
- `make coverage`: Python line and branch coverage; CI fails below 95% (`fail_under`). Keep
  it at 100%: test new code, or exclude a line that cannot run with a `# pragma: no cover`
  / `no branch` that says why. Vitest fails a pure web module (`src/**/*.ts` but hooks and
  what needs a DOM) below 90% of lines or 70% of branches (`vite.config.ts`): test a new
  module there.
- `make test-e2e`: the smoke test of the built site (`web/e2e/smoke.spec.ts`, Playwright,
  Chromium), over the small store of `web/e2e/data` (`PREPRINT_RADAR_DATA_DIR`): the list,
  a search in the URL, paper links (archived ones included, with their merged venue and
  DOI), the graph, no page error. CI runs it after the build; keep `e2e/data` valid when
  the format changes. `make test-network`: the parsers against the live arXiv (slow).
- `make format`: auto-fix formatting and lint. `make dev` / `make preview`: the site locally.
- `make data-pull` after every `git pull`: the files only the weekly archive rewrites live
  on the orphan `data` branch (SCALE-8), checked out in `.data-branch/` (a worktree) and
  copied into `data/`; every `make` command that reads `data/` refuses without them. A
  change to `data/`: `make data-commit MSG="…"` (both branches) then `make data-push`
  (validates, pushes the data branch first, deploys). `docs/operations.md`, *The data branch*.
- `make logo NAME="…" URL=<file page> [VIEW_BOX="x y w h"] [PNG=128]`: add or replace an
  institution's logo, chosen by hand on Commons or a Wikipedia (PROD-23, `docs/web.md`);
  `make logos-review` draws them all as the site does, light and dark: look before keeping
  one.
- Long runs, **never without asking**; interrupting loses nothing, re-running resumes:
  - `make update` (reads at most 600 HTML pages per category, `DEFAULT_MAX_HTML`, at one
    every 15 s: up to 2.5 hours; `MAX_HTML=N` changes it). `make update-quick` skips the
    pages. After an outage longer than the listing's five days, or with papers pending on
    a day it dropped, it reads every day since from the catchup pages instead, within 30
    days (`collect.catch_up_since`, CI-7).
  - `make backfill SINCE=YYYY-MM-DD [UNTIL=...]`: past days from the catchup pages, then
    their pages, 600 a run like `update` (a month of cs.CV: about 11 hours, over five runs
    or one with `MAX_HTML=3000`).
  - `make archive [DRY_RUN=1] [BUDGET=N] [PRUNE=1]`: the weekly citation archive; about
    207,000 counts in 415 Semantic Scholar requests, hours without a key, and 45 minutes of
    catalog harvest the first time.
- Network steps of the workflows, minutes each:
  - `make institutions`: ROR names, and their ids, for stored affiliations that have none,
    the rules naming the rest (one request per distinct string every 0.5 s, within a
    budget; strings ROR answered in an earlier run are not asked again, AFF-17). `make institutions-again`, offline: today's naming rules on the stored
    institutions, archive included.
  - `make affiliations`: OpenAlex's affiliations and institutions for the papers of the day
    files without an HTML page (5%, which no page can give; two in five a month old), and
    for those whose page gave none, a month after it was read (AFF-31), each one it knows
    nothing of asked again every 30 days (AFF-27); seconds. The daily workflow runs it.
  - `make archive-affiliations [MAX_HTML=N]`: affiliations for the highly cited papers
    without any (archive and last 12 months): OpenAlex's record of their published version,
    by the DOI of `scholar.json` (AFF-20; 96% of those with one, 2 minutes the first time);
    `archive.yml` runs it weekly. With `MAX_HTML=N`, also the HTML pages of those arXiv
    renders (since December 2023, AFF-28) and of the older ones ar5iv renders (arXiv Labs,
    the same LaTeXML, AFF-37), the most cited first, at 15 s a page, **never without
    asking** (a night for the 2,335 read on 2026-10-28); resumable, its 404s remembered in
    the page cache (`docs/operations.md`). `archive.yml` reads 40 a week (OPS-6). Every run reads again, from the page cache only,
    the papers an older extraction read (AFF-39): after an extraction fix, run it where
    the pages are cached (the maintainer's machine).
  - `make citations`: Semantic Scholar counts of the stored papers without one; `ALL=1` asks
    for every paper again. The daily workflow runs it.
  - `make scholar`: the DOI, published venue and author ids (checked against the names)
    of every stored paper into `scholar.json` (52 requests). `archive.yml` runs it weekly.
  - `make code`: the GitHub stars of the repository each stored paper links (the card's
    link), or the Hugging Face likes of its page, into `code.json` (PROD-18): GraphQL, 100
    repositories a query, one every 3 s, about 5 minutes; it needs `GITHUB_TOKEN` (any token, public data only:
    `.env` locally, the workflow's own in CI). `archive.yml` runs it weekly; `NEW=1`
    (`--new`) asks only for the papers without a record, keeping the file's date and the
    week's gains, which the daily workflow runs.
  - `make countries`: the country of the institutions of every stored paper, by their ROR
    ids, into `countries.json` (UX-40, the site's map): OpenAlex, 50 a request, seconds;
    only those without one yet (`ALL=1`: all again). Both data workflows run it.
  - `make trends`, offline, under a minute: the topics of the catalog's titles, rising,
    cooling and new, into `trends.json` and `topics.json` (PROD-20), with their impact and
    key papers when the archive cached the week's counts. `archive.yml` runs it.
  - `make reextract [MAX_HTML=N]`: read again the pages of stored papers extracted by an
    older `EXTRACTOR_VERSION`, from the page cache when it holds them (offline), else at
    15 s a page within `MAX_HTML`; `--ids` or `--match REGEX` pick papers instead. A page
    that cannot be read leaves the paper as it was. The daily workflow runs it (50
    downloads at most). Papers read before versions were kept have none: only `--ids`
    or `--match` reach them.
- Offline, seconds, after a change to the rules (then commit the data):
  - `make reclean`: today's affiliation cleaning on the stored day files (strings cleaned
    and split, author names dropped, the mapping follows, changed papers lose their
    institutions: run `make institutions` after), and on the papers of the archive and
    top-recent read from a page (`archive-affiliations` names theirs again). Never
    OpenAlex's affiliations (registry names, not strings of a page).
  - `make venues`: today's venue and withdrawal detection, and the abstracts' LaTeX made
    plain text (`latex.plain_text`), on every stored paper, archive included.
  - `make remove ID=…` and `make pin ID=…`: a request of a paper's authors (PUB-1,
    `store/corrections.py`, `docs/operations.md`): the paper out of every file for good,
    or its affiliations, corrected by hand in its files, kept as they are.
- Reports:
  - `make validate`: `data/` against its contract (`store/validate.py`, 2 s). Errors fail
    it: a record that does not load, a paper stored twice, a file named after another day
    or year, an index or `citations.json` that disagrees with the files, a `scholar.json`
    or `citation-gains.json` that does not load, a contact detail in an affiliation.
    Warnings: an affiliation that only names authors, the last author alone holding every
    affiliation, a paper `reclean` would change, an author arXiv lists that holds an
    address or 100 characters (PUB-8), stale `scholar.json` records or gains, an
    acronym's institution (`ACRONYMS`) that no institution with an id is called.
    Run it after touching `data/` by hand. The data workflows pass `--set-aside`: a paper
    holding a contact detail loses its affiliations, to be read again, with a warning,
    instead of stopping the push (OPS-2).
  - `make stats`: enrichment per day and per archive year (abstracts, affiliations,
    mappings, institutions, venues detected or published, citation counts).
  - `make quality-affiliations` (`stats --affiliations`, `store/quality.py`): signs of wrong
    affiliations (author names, strings today's cleaning would change, "is with" sentences,
    glued or cut-off strings, units without their institution, a place alone, TeX or
    invisible residues, notes and labels, lists split by semicolons, the last author
    holding all, an author placed at units only), 5 examples each, for the day files and
    for the archive's papers read from pages (AQ-1). With `--page-cache-dir`, the cached
    pages as stored and as extracted today, nothing written: run it before and after a
    heuristic change. Approximate (a few false positives each).
  - `make gold-affiliations` (`tests/gold_affiliations.py`, seconds): today's extraction of
    60 papers read by hand (`tests/fixtures/gold-affiliations.json`, AQ-1), from the page
    cache, scored by exact match: strings, who is where, and the stored institutions. Its
    misses are known defects; run it before and after a bump.
  - `make knockout [REGEX=_NAME]` (`tests/knockout.py`, minutes): each rule of
    the extraction (a regular expression, then each of its alternatives) knocked out in
    turn; those no test notices, and the `LIVE` ones among them that change cached pages:
    give those a fixture or a named test before a bump (EXT-2).
  - `make extraction-diff` (`--changes`): each paper whose affiliations or mapping today's
    extraction changes on the cached pages, with the words it would lose first. Run it
    before any `EXTRACTOR_VERSION` bump: versions 4 to 7 each fixed a loss of the one
    before that only the daily re-read showed.
  - `preprint-radar summary`: the newest day of each category and its age, the date of the
    counts, the `stats` tables and quality counts. The data workflows run it last; in
    Actions, `console.github_summary` and `console.github_annotation` put it and each
    command's report line on the run's page, with warnings for stale data (no new day for
    more than 3 weekdays) or stale counts (14 days), and errors for red failures.

## Layout

- `src/preprint_radar/`:
  - `sources/`: one module per service, each fetching and parsing: `arxiv_listing.py`
    (recent listing and catchup pages, which share the entry markup), `arxiv_rss.py`,
    `arxiv_api.py`, `arxiv_html.py` (the page, `PageCache`, the abstract, and
    `parse_front_matter` over `affiliations/`), `arxiv_oai.py`, `semantic_scholar.py` (counts and published versions),
    `openalex.py` (institutions of archived papers, and of published versions), `ror.py`
    (institution of a string), `github.py` (stars) and `huggingface.py` (likes).
  - `affiliations/`: the affiliations of a page, split along its call graph (EXT-6):
    `vocabulary.py` (the patterns), `cleaning.py` (one string, whatever its source:
    `reclean`, the API and `validate` import it, not the page), `lines.py`, `sources.py`
    (the page's sources in turn), `mapping.py` (who is where), `folding.py` (`name_key`),
    `dom.py`. `letters.py`: the letters names fold plainly, shared with `institutions.py`.
  - `collect.py`: listing → abstracts → HTML front matter → institutions → store
    (`update_category`, `backfill_category`, `reextract_category`; `HtmlReading` bundles
    how pages are read), the Semantic Scholar steps (`update_citation_counts`,
    `update_scholar_records`) and the OpenAlex ones (`update_openalex_affiliations`,
    `update_archive_affiliations`), and the stars of the code (`update_code_records`).
    The enrichments of papers are steps (`steps.py`, ARCH-2): each says which papers need
    it (`needs`) and gives it within its budget (`run`); `enrich` runs them in turn, saving
    after each, and counts what each did (`StepCount`, the job summary's **Steps.** line).
    `collect.py`'s are `Abstracts`, `Pages`, `Institutions` and `OpenAlexAffiliations`,
    over the functions above; a new enrichment of the day files' papers is one more.
    `venue.py`: venues from comments, and Semantic Scholar's named the same way.
    `names.py`: whether another service's name for an author is arXiv's. `code.py`: the
    code a paper links, as the site's card finds it. `trends.py`: the topics of the
    catalog's titles, month by month (`docs/trends.md`).
  - `archive/`: the weekly citation archive (`update.py`, `catalog.py`, `selection.py`).
  - `store/`: `paper_store.py` (the `data/` layout), `validate.py`, `stats.py`,
    `quality.py`, `reclean.py`, `venues.py`, `naming.py`, `provenance.py`.
  - `config.py`: tunable defaults (category, directories, environment variable names,
    archive budget and policy, HTML pages and ROR lookups per run). Limits a service
    imposes (crawl delays, batch sizes, URLs, timeouts, retries) are not settings: they
    stay in that service's module, next to the reason for their value.
  - HTTP goes through `http.HttpClient` only (rate limiting, retries on throttling, server
    errors and timeouts, error mapping).
  - Output goes through `console.py`: `console.print` (never `print`) and
    `configure_logging`; a long step takes a `progress: Advance` (`console.no_progress` by
    default) and its caller wraps it in `console.progress(description, total)`, a rich bar
    in a terminal only. rich styles the output only in a terminal; CI, pipes and tests get plain,
    unwrapped lines (`09:52:13 INFO name: message`), so logs stay greppable and tests
    assert on text. `stats` draws rich tables in a terminal, the plain `format_*` text
    elsewhere.
- `data/` (generated, committed and deployed; written by `store/paper_store.py`). `archive/`,
  `top-recent.json`, `scholar.json`, `citation-gains.json`, `topics.json`, `trends.json`
  and `cohorts.json` are committed on the `data` branch, git-ignored on `main`
  (`.github/scripts/data-branch.sh` holds the list, `.gitignore` the same): GitHub stored
  their weekly versions as deltas on other years' files, 119 of its 144 MB on 2026-11-08.
  - `index.json`: categories, days, archive years (optional `archives`) and counts.
  - `<category>/<YYYY-MM-DD>.json`: the papers announced that day.
  - `<category>/archive/<YYYY>.json`: papers kept for their citations, by year of first
    appearance, rewritten as a whole each week.
  - `<category>/top-recent.json`: the 1,000 most cited papers of the last 12 months by
    citations per month of age, rewritten whole each week by the archive (PROD-11); those
    of the day files are their records there, the others built from the catalog.
  - `<category>/citations.json` and `<category>/scholar.json`: Semantic Scholar's counts
    and published versions of every stored paper, kept out of the records since they are
    rewritten weekly; `<category>/citation-gains.json`, what each gained between the last
    two weekly refreshes (`docs/archive.md`); `<category>/code.json`, the stars of the code
    each links, and those gained in the week; `<category>/countries.json`, the country of
    each institution of the stored papers, by ROR id (`null`: OpenAlex places it nowhere);
    `<category>/cohorts.json`, each complete year's papers as their citations rank them:
    how many, and the citations of the last of the top 1%, 5% and 10% (the site's "Top 1%
    of 2017", decision 22), which the weekly archive writes; `<category>/trends.json`, the
    topics rising, cooling and new, and `<category>/topics.json`, every topic's papers a
    month since 2010, for the site's Trends view (PROD-20).
- `web/`: `src/` (the app; `docs/web.md`), `tooling/` (build plugins: what the site derives
  from `data/`, the third-party guard; the logo tools), `tests/` (Vitest), `e2e/`
  (Playwright and its store), `logos.json` and `public/logos/` (the institutions' logos,
  each file named after its content's hash, which the build checks).
- `.cache/` (git-ignored; the Actions cache in CI): `front-matter/<yymm>/<id>v<n>.html.gz`,
  the front matter of every HTML page read (1 or 2 KB, extracts exactly as the whole page,
  which a network test checks; pages kept before 2026-10-06 lost the tables of their
  author block, and those setting a list of acronyms before their title kept nothing
  until 2026-10-15, `PageCache.stale`; those setting their author block in a figure lost
  it until 2026-10-29, `PageCache.doubtful`, which never empties a paper; a page that
  answered 404 leaves an empty
  `<id>v<n>.html.missing`, which `archive-affiliations` never asks for again), and
  `catalog/` (the OAI catalog and the counts cache).
- `tests/fixtures/`: trimmed copies of real arXiv pages; `html/expected.json` pins what each
  HTML fixture gives, and `html/versions.json` the `EXTRACTOR_VERSION` it last changed under,
  which the golden test holds to (EXT-8, `docs/extraction.md`). Real e-mails in them are replaced by
  `author@example.org`; a page quoted in code, tests or docs keeps its domain, the mailbox
  becoming `author` (`tests/unit/test_no_emails.py` fails on any other address, PUB-4).
  `fold-cases.json`: names and the key both languages give them (`searchKey`,
  `institutions.search_key`), read by pytest and Vitest, and so is `code-cases.json` (the
  code link both find, `code.py` and `code.ts`). `institution-names.json` pins what the
  naming rules give 3,704 stored strings (`UPDATE_GOLDEN=1` writes it again, EXT-5). Git
  hooks never rewrite `tests/fixtures/`, `data/` or `web/public/logos/`.

## Conventions

- Everything in the repo is in English: code, comments, docs, CLI help, commit messages.
- Python 3.13+, fully typed, Google-style docstrings on public functions. Ruff runs with
  `select = ["ALL"]`: fix the code rather than adding `noqa`; keep any `noqa` or
  `ty: ignore` rare, and justify it inline.
- Errors subclass `exceptions.PreprintRadarError`; the CLI turns them into a log line, an
  error annotation in Actions (`preprint-radar <command> failed`) and exit code 1, never a
  traceback.
- Tests are offline: mock HTTP with `httpx.MockTransport` injected into `HttpClient`, or
  monkeypatch `HttpClient.get_text` for CLI tests. `tests/conftest.py` makes the real
  transport raise `OfflineError` (not an httpx error, which the pipeline would retry and
  skip) in every test not marked `network`. Live tests live in `tests/integration/`
  with the `network` marker, deselected by default. Data made up for a test is synthetic:
  no real author ids or e-mails (the fixtures' real pages have theirs replaced).
- `tests/conftest.py` runs every test in its own temporary directory, since default paths
  are relative (`data/`, `.cache/`): a CLI test once wrote fake pages into the
  real page cache. It also hides `PREPRINT_RADAR_CONTACT`, `SEMANTIC_SCHOLAR_API_KEY`,
  `GITHUB_TOKEN` (the Makefile exports the contact of `.env` to every target, its key to
  `archive`, `citations` and `scholar` only, its token to `code` only; the shell may hold
  any), `GITHUB_ACTIONS` and `GITHUB_STEP_SUMMARY`: set them with `monkeypatch.setenv`
  where a test needs them.
- Web: TypeScript strict (TS 7), Biome (no ESLint/Prettier), Preact hooks, no CSS
  framework. A lazy view's styles are its own file, `src/styles/<view>.css`, imported by its
  component (SCALE-6). Theme colors are the CSS variables of `styles.css`: automatic light/dark plus
  a manual `data-theme` override. The dark palette is declared twice: keep both blocks
  identical, give every new color (like `--graph-paper`) a value in all three blocks, with
  plain values only (the graph canvas reads them through `getComputedStyle`);
  `tests/styles.test.ts` checks it. Text and links pass WCAG AA in both themes: form
  fields use `--border-strong`, links inside text are underlined, `mark` keeps `--text`.
- `web/tsconfig.node.json` type-checks `vite.config.ts`, `playwright.config.ts`,
  `tooling/` and `e2e/` with Node types; the app only gets DOM types.

## Data contract (keep both sides in sync)

- The paper record is `Paper.to_record()` / `Paper.from_record()` in `models.py`, mirrored
  in `web/src/types.ts` (`tests/unit/test_record_contract.py` compares the fields). A breaking change bumps `SCHEMA_VERSION` in both
  `store/paper_store.py` and `types.ts`, and ships with its one-off migration of `data/` in
  the same commit: `PaperStore` refuses any file of another `schema_version` (`StoreError`,
  an error in `validate`; DATA-9). An optional field needs no bump: backfill `data/`
  with a one-off script, and give it `?:` on the web side, since reading lists saved in
  browsers predate it (`venue` is optional for that reason).
- `null` means "not retrieved yet" (`abstract`, `affiliations`, `institutions`): the
  pipeline retries. An empty list means "tried, nothing found": it does not, but for an
  archived paper, or a day file's paper without an HTML page (AFF-27) or whose page gave
  none (AFF-31), under two years old, which OpenAlex is asked again every 30 days after the
  day of its last lookup (`provenance`, AFF-3): it learns recent papers over months. A
  page's paper OpenAlex knows nothing of keeps its `html` provenance and `extractor`, the
  day the lookup's, so that `reextract` still reads it at the next version. A day file's affiliations are
  OpenAlex's only for a paper without a page (`Paper.affiliations_from_openalex`), which
  `reclean`, `validate`'s heuristics and `quality-affiliations` leave alone.
- A paper is stored once, on the first day it was announced: a cross-list is sometimes
  announced again days later (2609.10714), and `PaperStore.save` keeps it on its earlier
  day, or moves it there.
- `abstract` is plain text: arXiv's LaTeX is made plain where it is read (`latex.plain_text`,
  SRCH-19, decision 17): text macros give their argument, links their address, math
  symbols their character; a formula still holding markup keeps its dollars.
- `affiliations` are per paper, deduplicated, and never contain e-mails or URLs.
- `author_affiliations` (optional) maps each author to indices into `affiliations`; `null`
  per author or altogether means "the page does not say". It is positional: `Paper`
  refuses one without one entry per author or with an index outside `affiliations`. When
  a new version changes the author list (beyond a respelling, `name_key`), `update` resets
  the affiliations so that the HTML is read again; without an HTML rendering, it keeps the
  affiliations and drops the mapping. The graph links a placed author only to their own
  institutions.
- `institutions` (optional) is parallel to `affiliations`: each one's institution, as
  `institutions.name_institutions` names it (AFF-13, decision 12): ROR's name (OpenAlex's
  in the archive), a company's subsidiaries as the company ("Google (Switzerland)" is
  Google), the rules' name where the registry has none, `null` where the affiliation names
  no institution. An institution the registry names as a better-known one gets its own
  name, by its id or the words of its affiliation ("Northeastern University (China)",
  `institutions.HOMONYMS`, AQ-7): the site counts institutions by name. Anything that changes `affiliations` resets it to `null`
  (`Paper.with_affiliations`, which every source of affiliations goes through). The site only
  displays it (`web/src/institutions.ts` keeps the acronyms for its search, equal to
  Python's), and the affiliation filter matches both.
- `institution_ids` (optional, written only when known) is parallel to `institutions`: the
  ROR id of each ("03vek6s52"), `null` without one. In day files, an institution without an
  id is the rules' (`make institutions-again` names those again), which takes the id its
  name has elsewhere when it has a single one (AQ-6). `Paper` refuses ids
  without institutions or not one per affiliation, so wherever `institutions` is set or
  reset, the ids go with it (a forgotten reset fails the tests); the archive asks OpenAlex
  again for papers archived before ids were kept (`docs/archive.md`).
- `extractor` (optional, written only when known): the version of the HTML extraction that
  gave the affiliations; absent when they came from the API or OpenAlex, or were read
  before versions were kept. `reextract` selects on it, so a paper read from the API is
  never overwritten by its HTML. `Paper` refuses one with affiliations from another
  source than `html`: OpenAlex's lookup of a day file's paper drops it (META-9).
- `withdrawn` (optional, written only when true): the comments say its authors or arXiv
  withdrew it (`withdrawal.is_withdrawn`, decision 18), set wherever `venue` is and
  refreshed with the comments; such a paper never enters the archive, and the site marks
  it.
- `provenance` (optional, written only when known): where `affiliations` came from
  (`html`, `api`, `openalex`) and who named `institutions` (`ror`, `openalex`), each with
  the day (`at`) it was read (`models.Provenance`, META-3). `Paper` refuses a provenance
  without its field, so it is reset with it, like the ids. Records stored before it got
  one inferred once, without a day (`store/provenance.py`); affiliations read before
  versions were kept, without a mapping, have none: the API or an unmapped page.
- `corrections.json` (optional, PUB-1): the papers removed and pinned on request, with the
  day of each request only. The store writes a removed paper nowhere (its writers filter
  it, the listing and the archive leave it out), and a pinned paper's affiliations have the
  `manual` provenance, which every step that reads affiliations skips (`Paper.affiliations_by_hand`):
  a new step that writes affiliations must skip it too. `validate` fails on either undone;
  the site does not publish the file.
- Archived papers have the same record: `announced` is their first appearance, and,
  built from the catalog, `html_url` is `null` and affiliations, `institutions` and
  `institution_ids` come from OpenAlex, by their arXiv DOI or their published version's
  (AFF-20, each author placed by name); a paper that enters from a day file keeps that
  record (its HTML link and affiliations), which OpenAlex fills only when it has none, and
  so does one that leaves the last 12 months. `archive-affiliations` with pages gives a
  catalog-built paper still without any its page's affiliations, with that page as
  `html_url` (`v1`) and the `html` provenance (AFF-28). `reextract` never reads the
  archive: `archive-affiliations` reads again, from the page cache only, its papers an
  older extraction read (AFF-39).
- The site's records are not quite the store's: the build adds `doi`, the authors'
  `author_ids` and, where the comments name no venue, the published `venue` from
  `scholar.json`, `code` (stars, gains, likes, `shared`) from `code.json` where its
  link is still the card's, and `countries` (its institutions', by their ROR ids) from
  `countries.json`; a light record (a search shard's, or a paper file's light version)
  has no abstract nor comments, but `code_url` and `light` (its paper file, PERF-1,
  WEB-5). The pipeline never writes them into a
  record; it keeps an author's id only where Semantic Scholar's name for it is the paper's
  author at that place.

## arXiv and service rules (hard-won, do not "simplify" away)

- **arxiv.org:** `robots.txt` asks for a 15 s crawl delay, used for the listing, RSS and
  HTML pages (`ARXIV_CRAWL_DELAY_SECONDS`). `robots.txt` disallows `/e-print` and `/src`:
  raw LaTeX is not an option.
- **The listing's cache:** arXiv's cache served the recent listing hours old on
  2026-10-15, without the day announced late that night: the request carries a `fresh`
  parameter new at each run, and a weekday the listing lacks comes from its catchup page
  (`collect._missing_day`).
- **export.arxiv.org (the API):** its firewall returns an empty `406` to httpx's default
  header order and to `%2C`-encoded commas, so `HttpClient` sends a curl-like header set
  and `sources/arxiv_api.py` builds the query with literal commas: keep both. It throttles
  after about 2 batches; the pipeline stops at the first failed batch, so the API is only
  a fallback.
- **Abstracts:** RSS first (one request for the latest day), then catchup pages
  (`/catchup/<category>/<YYYY-MM-DD>?abs=True`, allowed by `robots.txt`, one request a
  day), then the API, then the paper's HTML page. A catchup page's new submissions and
  cross-lists are exactly the recent listing's entries for that day (replacements are
  skipped); a day without announcement returns 200 with "Total of 0 entries".
- **Affiliations:** a fixture under `tests/fixtures/html/` for every new heuristic, and an
  `EXTRACTOR_VERSION` bump for any change to what a page gives (`docs/extraction.md`).
- **ROR:** only `chosen` matches whose name of at least two words appears in the string,
  or a longer candidate holding the chosen name, written whole in it (AFF-30); a failing
  ROR never fails a run.
- **Semantic Scholar:** refusals (429) are routine even with a key and are retried; a 401
  or 403 means a bad key and fails the run (`docs/archive.md`).
- **GitHub:** GraphQL only (100 repositories a query; REST allows 60 anonymous requests an
  hour), with a token, one query every 3 s: GitHub's secondary limits cap the CPU time of
  its queries, about 2 s each, which one a second passed after 30. A 401 fails the run; a
  limit (403, 429) waits for its `Retry-After`, else a minute, doubled, and tries twice
  more, then stops asking; any other refusal leaves last week's stars.
- **Contact:** `PREPRINT_RADAR_CONTACT` goes into the User-Agent of arXiv requests only
  (arxiv.org, the API, OAI-PMH); other services (Semantic Scholar, OpenAlex, ROR, GitHub,
  the Hub) get the bare `DEFAULT_USER_AGENT`, never the maintainer's e-mail. It
  comes from `.env` locally (git-ignored, loaded by the Makefile) and from a repository
  variable in CI, given to the workflow steps that reach arXiv only, since Actions prints a
  step's environment in its public log (`tests/unit/test_workflow_contact.py`, PUB-6).

## Gotchas

- The Makefile must run on macOS's GNU Make 3.81: no `--eval`, `.ONESHELL`, or `$(file ...)`.
- `web/vite.config.ts` derives files that only the site has (citation shards, search
  shards, each paper file's light version and abstracts, which lists load first and after,
  WEB-5, the merged DOIs and venues, the Atom feeds, the version of each data file in the
  site's `index.json`, which `data.ts` asks for as `?v=`, PERF-8, and each year's cohort
  there, for the cards' "Top 1% of 2017"): they never exist in `data/`
  (`docs/web.md`). It publishes six months of each category's day files, from the site's
  index (`tooling/published.ts`, SCALE-9): `data/` keeps the year the archive needs, and
  anything new the build derives from day files must read the index through `jsonReader`
  (the published one) too, or the client's shards disagree with the build's. The build fails if the site would load anything from another origin
  (but Cloudflare Web Analytics' script, given `PREPRINT_RADAR_ANALYTICS_TOKEN`, UX-47),
  and adds a Content-Security-Policy that refuses inline scripts and `style` attributes
  written as HTML: keep scripts in files (`public/theme.js`) and set styles from code. It
  fails past 100 kB gzipped for the landing page (`tooling/landing.ts`): the graph loads on
  demand (`LazyGraphView`), and so should anything else the list does not need.
- GitHub Actions:
  - Pushes made with `GITHUB_TOKEN` trigger no other workflow, so `update.yml` and
    `archive.yml` call `deploy.yml` (`workflow_call`) when the bot pushed, also after a
    later failure, since the partial data was pushed. Bot pushes skip `ci.yml`, whose
    `data` job validates the other pushes.
  - A failure that touches data makes the run red (decision 16); a refusing Semantic
    Scholar does not, nor an OAI-PMH failing one week (the archive goes on with last week's
    catalog, REL-13).
  - Actions are pinned by commit SHA with the version in a comment; bump them together
    (`git ls-remote --tags` gives the SHAs). The repository refuses an action that is not,
    gives a job only the permissions it declares (the default token reads only), and a
    ruleset refuses force-pushes and deletion on `main` and the `v*` tags (PUB-3,
    `docs/operations.md`): rewriting `main` means disabling it for that push.
  - `update.yml` and `archive.yml` share a concurrency group, check out `main` (not the
    triggering commit, else a queued run starts from stale data), run
    `.github/scripts/validate-data.sh` (a structural error pushes nothing), and commit
    through `.github/scripts/commit-data.sh`, the only step given a token that can push (no
    checkout keeps its credentials, PUB-2). It commits the data branch's files there and
    the rest on `main`, pushes the data branch first, and rebases each commit onto a branch
    that moved during the run: on a conflict it writes `index.json` again and keeps the
    run's `citations.json` and `citation-gains.json`, and validates the replayed tree again
    (OPS-4); on any other conflict, a tree that does not validate, or after three
    refused pushes, it uploads the commits as `data-commit.bundle` and
    `data-branch.bundle` (`tests/unit/test_commit_data.py`). `archive.yml` passes
    `--squash-monthly`: on its first run of a month the data branch becomes one commit of
    its tree, force-pushed (no ruleset on it), so that GitHub keeps a month of its history.
  - Every job that reads `data/` checks out the data branch in `.data-branch/` and runs
    `data-branch.sh assemble` before (`tests/unit/test_data_branch.py` checks the
    workflows): without it the archive reads as empty, and would be pushed so. The data
    branch holds no workflow, so its pushes run none: `make data-push` validates first and
    dispatches *Deploy site*.
  - Reading HTML pages stops early three ways (`collect.Stop`): the deadline (CI passes 175
    of the step's 195 minutes: green, the rest waits), 5 failed pages in a row (arxiv.org
    down: red), or 90% of at least 40 pages without affiliation (a layout change: red, the
    run's papers set back to pending and their pages dropped from the cache).
    `archive-affiliations` skips the last one (OPS-12): its papers' pages mostly have none.
    `tests/unit/test_exit_criteria.py` runs these end to end. SIGTERM and Ctrl-C save the
    progress first.
  - GitHub starts schedules hours late, so cron-job.org dispatches both data workflows on
    time (`docs/operations.md`, with a token only the maintainer holds). Their schedules
    are fallbacks four hours later, whose `guard` job (`.github/scripts/skip-if-done.sh`)
    stops them once a run of the day succeeded; a dispatched or manual run always goes on.
  - `update.yml` (dispatched 06:17 UTC on weekdays): the update, then `reextract`
    (50 downloads, 13 minutes, within 17), `affiliations` (OpenAlex, seconds), `citations` (10
    minutes), `code --new` (the new papers' stars, seconds), `countries` (the new
    institutions', seconds), commit; 265 minutes in all. It restores the page cache from
    the Actions cache (`front-matter-<run id>`, saved even after a failure), else from its
    Monday copy, a 90-day artifact (OPS-1, SCALE-4), and the archive's catalog only to keep
    it from eviction (CI-10). Its manual *since* input runs `backfill` instead.
  - `archive.yml` (dispatched Sundays 05:41 UTC; on Saturdays a catch-up when no run
    succeeded since Sunday, CI-8), one job a category, one after the other (OPS-18), the
    archive steps for those of `PREPRINT_RADAR_ARCHIVE_CATEGORIES` only (else the daily
    categories: a category's archive can start later, ARCH-4): the archive,
    then `scholar` (20 minutes),
    then `archive-affiliations` (OpenAlex, then 40 HTML pages, 10 minutes, with its own
    page cache `archive-pages-`, OPS-6; its `max_html` input reads up to 800), `countries` (seconds), `trends`
    (offline, under a minute) and `code` (about 5 minutes, with the workflow's
    `GITHUB_TOKEN`).
  - `canary.yml` (Wednesdays): the network tests against the live arXiv (a red canary is a
    layout change to look at before it reaches the data), and the repository size.
  - `dependabot-merge.yml` (after CI on a Dependabot pull request): squash-merges minor and
    patch updates, a major left for a review (OPS-16, `docs/operations.md`).
  - `extraction-diff.yml` (by hand, on a branch): what its extraction changes against
    `main`'s over the daily runs' page cache, before a heuristic is merged.
  - Sizes (ARCH-1): `deploy.yml` fails a site above 800 MB (Pages refuses 1 GB) and warns
    above 600 MB; `canary.yml` warns above 500 MB of repository, and of `Storage bloat`
    past 150 MB more than the repository repacked: the squashes freeing nothing
    (`docs/operations.md`). Pruning, a rolling year of day files (decision 2), is on since
    2026-10-06 (`PREPRINT_RADAR_ARCHIVE_PRUNE`).

## Working agreements

- The maintainer writes in French: answer in French; everything in the repo stays English.
- Documentation lives in `docs/`, indexed by `docs/README.md`, and stays concise: the rules
  and their reasons, not the history (the roadmap and git keep it). The README is the
  public landing page (features, screenshots in `docs/assets/`, links), never a manual.
- Commit freely, in small commits that name the roadmap item they change (`fix(collect): …
  (DATA-2)`), with its status updated in `docs/roadmap.md` in the same commit. The scope
  is the part changed, one of: `web`, `extract` (`sources/arxiv_html.py`, `affiliations/`),
  `collect`, `cli`, `archive`, `citations`, `openalex`, `ror`, `store`, `stats`, `trends`,
  `data` (`data/` alone), `roadmap`, `release`; none for docs or CI across parts (`docs:`, `ci:`). Never push,
  create the GitHub repo, or start `make update`, `make backfill` or `make archive`
  unless asked.
- Do not push changes under `data/` while *Update data* or *Archive* runs (`gh run list`):
  a conflict on a day file stops the bot's commit.
- Versions follow semantic versioning since 1.0.0, the data format (`docs/data-format.md`)
  being the public interface: a minor release for each set of features (a `vX.Y.0` tag,
  `version` bumped in `pyproject.toml` and `web/package.json` together, with their
  lockfiles, the `CHANGELOG.md` section under an empty "Unreleased", the roadmap's result
  of the day), a patch for a fix in between, a major release for a change that breaks the
  format's readers. Pushing the tag creates the GitHub release with that section as notes
  (`release.yml`, `.github/scripts/release-notes.sh`, which fails without one).
