# Operations

What to do when the pipeline misbehaves, by symptom: *Update data* runs every weekday,
*Archive* on Sundays, the *arXiv canary* on Wednesdays. Each section starts with the
**signal** as the code prints it (`tests/unit/test_operations_doc.py` checks it still does).

Before touching `data/` by hand, check that no data workflow runs (`gh run list`), and never
push `data/` while one does: a conflict on a day file stops the bot's commit. After any
change, run `make validate`.

## Where to look

The run's page (*Actions → the run*): annotations, then the job summary (each command's
report line, *Data validation*, whose warnings are those new to the run, the others in
its step log, the newest day, the counts' age, coverage). The step log:
one greppable line per event, `HH:MM:SS LEVEL name: message`. Locally: `make stats`,
`make quality-affiliations`, `make validate`, `preprint-radar summary`.

## The outside scheduler

GitHub starts scheduled runs hours late, so [cron-job.org](https://cron-job.org)
dispatches the data workflows on time (set each job's time zone to UTC); the workflows' own
schedules are fallbacks.

| Workflow | Dispatched (UTC) | Fallback schedule (UTC) |
|---|---|---|
| *Update data* | Monday to Friday, 06:17 | 10:17 |
| *Archive* | Sunday, 05:41 | 09:41, and Saturday 05:41 when no run succeeded since Sunday |

Each job sends `POST
https://api.github.com/repos/titouanlegourrierec/preprint-radar/actions/workflows/<file>/dispatches`
with the body `{"ref":"main"}` and the headers `Authorization: Bearer <token>`,
`Accept: application/vnd.github+json` and `X-GitHub-Api-Version: 2022-11-28`; GitHub
answers `204`. The token is a fine-grained personal access token for this repository only,
with the single permission *Actions: Read and write* (it can start, cancel and delete runs
and caches, never read or push code). It expires: renew it before, in both jobs.

A dispatched run always goes on. A scheduled one first runs the `guard` job
(`.github/scripts/skip-if-done.sh`), which stops it once a run of the same workflow
succeeded that day (UTC): the day it was scheduled, which a run GitHub starts after midnight
counts from (OPS-15). *Archive*'s Saturday catch-up (CI-8) looks back to Sunday, and
runs while the counts of failed Sunday runs are still cached (7 days). In a fork, every
scheduled run stops (notice `Fork`) and the *arXiv canary* skips its scheduled jobs.

*Archive* runs one job a category, `archive (cs.CV)` then the next, each within GitHub's 6
hours (OPS-18): the daily categories in order, those of `PREPRINT_RADAR_ARCHIVE_CATEGORIES`
with their archive, affiliations and trends, the others their published versions,
countries and stars only. Each validates and commits its own data, from what the one
before pushed. One that fails leaves the next to run, but the run is red, and its
fallback runs every category again: minutes for those done, their counts cached.

### A scheduled run stopped at once

**Signal.** A notice `Already done today` on a scheduled run, whose `update` or `archive`
job is skipped, or `Already done this week` on a Saturday's *Archive*.

Normal: the day's dispatched run (or Sunday's) succeeded.

### A scheduled run did the work

**Signal.** Warning annotation `Dispatch missing` on a scheduled run (OPS-5): no run with
the event `workflow_dispatch` that day, and the scheduled run after 10:17 UTC (09:41 on
Sundays) did the work.

The dispatch failed; see the job's history on cron-job.org. `401`: the token expired or was
revoked (make a new one). `403` or `404`: it lacks this repository or its permission.
`422`: a wrong `ref` or body. A warning `Run history unavailable` means the guard could not
ask GitHub and let the run go on.

Without `Dispatch missing`, the dispatched run happened and the guard missed its success
(2026-10-22): its log says what the run history gave (`Successful runs of` the workflow
`since` the day). A second run costs minutes and pushes nothing new; nothing to do unless
it repeats (OPS-8).

## Update data did not run, or started hours late

**Signal.** No *Update data* run for the day on the Actions page, or one started long
after 10:17 UTC; later, the summary's `Stale data` warning (`no new day for` more than
3 weekdays).

Nothing is lost while arXiv's listing still covers the missed days (its last five):

1. Run it by hand: *Actions → Update data → Run workflow*, or
   `gh workflow run update.yml`.
2. Older days catch up by themselves (CI-7): when the newest stored day is more than 4
   weekdays old (`CATCH_UP_WEEKDAYS`), or a day the listing dropped has papers pending,
   `update` reads every day since from the catchup pages, within 30 days (`CATCH_UP_DAYS`),
   with a warning `Catching up`. Papers without an HTML rendering (*no page* in
   `make stats`, about 5%) are never read.
3. A `Catching up` every day is one paper whose page never reads (a lasting 503): each run
   spends 7 minutes on catchup pages until that day is 30 days old. `make stats` names the
   day; `preprint-radar reextract --ids <id>` tries the page by hand.
4. Older than 30 days: fill *since* (`YYYY-MM-DD`); the run calls `backfill`, within 600
   pages (`DEFAULT_MAX_HTML`) unless *max-html* says otherwise.

## Update data is red

### arXiv is down

**Signal.** `HTML renderings in a row: stopping` (error annotation
`Reading HTML pages failed`).

Five pages failed in a row. What was read is pushed; the other papers stay pending (`null`)
for the next run. Nothing to do unless it repeats (<https://status.arxiv.org>).

### arXiv changed its page layout

**Signal.** `gave no affiliation: has arXiv's layout changed?` (error annotation
`Reading HTML pages failed`), often after a red *arXiv canary*.

90% of at least 40 pages gave no affiliation (not in `archive-affiliations`, whose
papers mostly have none, OPS-12). The run's papers go back to pending (`[]`
would be final) and their pages leave the cache, so a passing error page heals by itself.
For a real change, `make test-network` shows what no longer parses: save one or two live
pages as fixtures in `tests/fixtures/html/` (e-mails replaced by `author@example.org`),
add them to `expected.json`, adapt the extraction (`sources/arxiv_html.py`, `affiliations/`) and bump `EXTRACTOR_VERSION`
(`docs/extraction.md`). Once pushed, the next runs read the pending papers again.

### The listing's entries lost their authors or links

**Signal.** "N of the M entries of the listing have no authors" (or no HTML link, or of
the catchup page): `the arXiv layout may have changed`, in the error annotation
*preprint-radar update failed*.

More than 10% of at least 20 entries had no author, or more than half no HTML link (REL-7),
so the run stored nothing. Fix `sources/arxiv_listing.py` against a saved copy of the page.

### A backfill left days unread

**Signal.** `the day is left for the next run` (error annotation `Catchup pages failed`),
and the report line ends with `days not read:` and the days.

A run with *since* (or `make backfill`) could not read those days' catchup pages (arxiv.org
down, a page that no longer parses, fewer entries than it announces). They are not saved,
since a saved day is never fetched again; after three in a row it stops asking
(`catchup pages in a row could not be read`: arxiv.org is down). Run it again over the same
days: only the missing ones are fetched. If a day keeps failing, the catchup layout
changed, which the canary does not test: check the page's dated title and "showing N of M
entries" headings against `parse_catchup` (`sources/arxiv_listing.py`).

### Validation failed: nothing was pushed

**Signal.** `Data validation` in the job summary lists `ERROR` lines; the *Commit data*
step is skipped and *Keep the data that failed validation* ran.

The data is kept, unpushed, in the run's `data-commit` artifact (7 days): main's commit,
and the data branch's when the run changed the archive's files (SCALE-8):

```bash
gh run download <run id> -n data-commit
git fetch data-commit.bundle HEAD:recovered-data
git -C .data-branch fetch ../data-branch.bundle HEAD:recovered-data-branch
```

Check out `recovered-data` (and `recovered-data-branch` in `.data-branch/`, then `make
data-pull FORCE=1` would undo it: copy its files with `bash .github/scripts/data-branch.sh
assemble`), fix what `make validate` reports (usually a code bug first,
with a test), and push. Doing nothing only helps a passing cause (a file `main` broke,
fixed since): the next run collects the same papers again, and a misread record fails the
same way until the code is fixed.
Errors on `top-recent.json` ("archived too", "the papers of the last 12 months differ from
top-recent.json") mean the archive wrote one file and not the other: dispatch *Archive*
again (not on a Thursday or Friday: the week's gains need counts six days old).

### A paper set aside

**Signal.** Warning annotation `Paper set aside` (`affiliations set aside, to read again:
contact details in` ...) in *Update data* or *Archive* (OPS-2): a page gave a paper an
affiliation holding a contact detail, which validation refuses.

The data workflows validate with `--set-aside`, which drops that paper's affiliations, as
if never read, and pushes the rest; the next run reads the page again, and sets the paper
aside again until the extraction is fixed. Reproduce it from the page cache (`make
reextract` with `--ids`), fix the extraction with a fixture, and bump `EXTRACTOR_VERSION`.
Affiliations corrected by hand (`make pin`) are never set aside: validation fails on them.

### The data commit could not be pushed

**Signal.** `changed both in this run and on` (main, or the data branch), `The data
commit replayed on main does not validate; nothing was pushed.` or `The data commit could
not be pushed; nothing was pushed.`

`main` or the data branch moved during the run on a file that `commit-data.sh` does not
settle (any but `index.json`, `citations.json`, `citation-gains.json`), the commits
replayed on them failed `validate` (which then lists why, OPS-4), or three pushes were
refused. Recover the `data-commit` artifact as above, rebase each commit on its branch,
settle the conflict (keep both sides' papers; `preprint-radar index` rewrites the index),
validate and push, the data branch first (`make data-push`).
The data branch is pushed before main: when main alone was refused, the data branch holds
the run's archive and only `data-commit.bundle` is in the artifact; `validate` then fails
on an `index.json` that does not list it, until main's commit is pushed.

### Semantic Scholar rejected the API key

**Signal.** Error annotation *preprint-radar citations failed* (or *archive*):
`Semantic Scholar rejected` the API key (HTTP 403 or 401).

The key is invalid or revoked (a valid one only ever gets 429s). Get a new one, run
`gh secret set SEMANTIC_SCHOLAR_API_KEY`, and update `.env` locally. Without a key,
requests still work, much more slowly.

### GitHub rejected the token

**Signal.** Error annotation *preprint-radar code failed* in the weekly *Archive* run, or
in *Update data* (`code --new`, the new papers' stars):
`GitHub rejected the token` (HTTP 401), or locally `No GitHub token: set` (`GITHUB_TOKEN`).

In CI it is the workflow's own token, refused for a while: a later run tries again, and the
stars stay as they were. Locally, put any token in `.env` (`GITHUB_TOKEN=`, no permission
needed), or run `GITHUB_TOKEN=$(gh auth token) make code`.

**Signal.** `GitHub refused the query` (a warning): a rate limit, or a query it would not
run. Those papers keep last week's stars; nothing to do unless it comes back every week.

**Signal.** `GitHub limits the queries` (info), then perhaps `GitHub kept limiting the
queries` (a warning): its secondary limits refused a query three times despite the waits
(`Retry-After`, else one minute, then two); the repositories left keep last week's stars.
If it comes back every week, raise `GITHUB_DELAY_SECONDS` (3 s) in the GitHub source.

### OpenAlex placed no institution

**Signal.** "OpenAlex lookup of 50 `institutions failed`" (a warning) in *Update data* or
*Archive* (`countries`, UX-40): OpenAlex refused or broke a request. The next run asks
again; meanwhile the map counts those papers in no country.

**Signal.** `more than %.0fs: giving up` (a warning, after an HTTP 429 of `api.openalex.org`)
in *Ask OpenAlex for the affiliations* or *for the countries*: OpenAlex refused and asked to
wait longer than those steps' 30 s (OPS-14). The request gives up, the papers or institutions
are asked again at the next run, and the run stays green. Every day: OpenAlex limits the
runners' address, see whether it asks for a key.

**Signal.** `The former countries.json does not load` (a warning): the file was broken,
so every institution is asked for again (about 90 requests).

## Update data is green, but something is off

### Out of time

**Signal.** Warning annotation `Out of time` (`HTML renderings left for the next run`, or
for a backfill `days left for the next run`).

The 175 minutes of *Fetch papers* ran out: the next runs read the rest. If it shows every
day, reading cannot keep up (more than 600 papers a day at 15 s a page): drop categories.

### The listing lacked today's announcement

**Signal.** Warning annotation `Listing out of date` (`the listing lacks` a day, whose
`papers come from its catchup page`), or `whose catchup page could not be read`.

arXiv's cache served the listing hours old, without a day announced late at night: the run
read that day's catchup page instead, which arXiv may still have been filling (26 of
2026-10-30's 233 papers). The scheduled fallback then reads the day again (notice `Day read
again`, OPS-3), from a listing that has it. If the page could not be read, the next run's
listing has the day, or dispatch *Update data* with the day as *since*.

**Signal.** Notice annotation `No announcement yet` (`nothing announced on` the day `yet`):
the listing lacked today and its catchup page was empty. A holiday, or an announcement
arXiv made after the run: on 2026-11-13, 06:17 UTC found nothing and its 196 papers came
hours later (OPS-13). The scheduled fallback looks again (notice `Day read again`); on a
holiday it finds nothing either, a second run for nothing. A day still missing after it:
the next weekday's listing has it, or dispatch *Update data* now.

### The listing announces more than it shows

**Signal.** Warning `Parsed` N papers `but the` cs.CV `listing announces` N + 1, in the
update's log, or a red *arXiv canary* on the count. arXiv's own page can count an entry it
does not show: on 2026-12-23, "showing 203 of 204 entries" for a day whose cross-list it
showed days later, another cross-list gone from the category. The canary checks only that
every entry shown is parsed (OPS-20); the update stores what the page shows. Nothing to do
unless the shown entries themselves go missing.

### Semantic Scholar keeps refusing

**Signal.** `Semantic Scholar keeps refusing; stopping after` in the citations step, or in
the weekly *Fetch the published versions* step.

It answered 429 until the step's budget ran out (10 minutes, 20 for the published
versions, shared by the categories in turn, OPS-15): the papers left get their counts, DOI and venue on a later run. Harmless and
green; if counts stop arriving, the summary warns `Stale citation counts` after 14 days.

**Signal.** `cannot answer for` (a warning, with what Semantic Scholar answered), or
`Semantic Scholar keeps answering batches that do not match; stopping after`. Such papers
are left out of the week's counts. A few are harmless; the same paper every week is an
arXiv id Semantic Scholar refuses: look it up by hand.

### A paper's count is another paper's

A paper ranks far above what its age and field allow (2203.00667, a survey of 2022, second
of Highly cited with 30,000 citations): Semantic Scholar merged it with another work. Look
it up (`https://api.semanticscholar.org/graph/v1/paper/arXiv:<id>?fields=title,year,
citationCount,authors,externalIds`): a `CorpusId` far older than the paper, or another
title, year or authors, confirms it. Add its id to `MISATTRIBUTED` in
`sources/semantic_scholar.py`; the next weekly archive drops it, its count and its
published version.

### A traceback that ends in KeyboardInterrupt

**Signal.** A traceback ending in `KeyboardInterrupt`, after `Interrupted: saving the`.

A cancelled run, a step timeout or Ctrl-C: the clean stop, after saving what was read.

## Archive did not change

**Signal.** Error annotation `Archive not updated` (`Too few citation counts`), and in
the log `of citation counts: the archive and day files stay as they are`.

Fewer than 95% of the candidates got a count: those fetched go into `citations.json`, the
archive stays as it was, and the run is red. Run *Archive* again by hand: the counts are
cached for 7 days in `.cache/catalog/`, so it resumes. Otherwise the fallback retries.

## Catalog not refreshed

**Signal.** Warning annotation `Catalog not refreshed`, and in the log `going on with the
catalog harvested on` a date.

OAI-PMH failed (a timeout, a server error), and the archive ran on the catalog of the last
harvest, a week old: the run is green, its counts and gains those of the week. Nothing to
do: next week's harvest asks for what changed since that date. A second failure in a row is
red (`Request to https://oaipmh.arxiv.org/oai failed`); run *Archive* again by hand once
OAI-PMH answers (REL-13).

## Catalog cache evicted

**Signal.** The *Archive* log says `Harvesting` the set `(everything)` instead of
since a date, and the run takes about 45 minutes more, sooner than 90 days after the last
whole harvest (that run's log says the records that left the set `since its last whole
harvest`), which is due then (META-6).

GitHub evicts cache entries unused for 7 days, and *Update data* restores the catalog on
weekdays to keep it (CI-10): that step failed all week, or the entry was deleted. The
catalog is rebuilt from scratch; nothing else is lost.

## A whole harvest kept the catalog

**Signal.** The *Archive* log says `The whole set of` the category lists so many of the
catalog's records: `kept them all`.

The whole harvest, every 90 days, replaces the catalog so that removed records leave it;
this one listed under 99% of it (an OAI outage, or a renamed set), so it was merged
instead. If arXiv renamed its sets (`ListSets`), fix `Catalog.set_spec`; to harvest the
whole set sooner, delete `full` from `.cache/catalog/<category>.state.json` (in CI, the
cached catalog's).

## The trends kept last week's

**Signal.** Error annotation *preprint-radar trends failed* in the *Archive* run: the
catalog `holds no paper since 2010`, `archive harvests it`; or the warning
`No citation counts of the week in` the catalog's directory: `the topics' impact and key
papers are left out`.

`trends` reads the catalog the archive step harvested in the same run
([trends.md](trends.md)). Without it, `trends.json` and `topics.json` keep last week's:
run *Archive* again. Without the week's counts, the topics lack their impact and key
papers until the next archive. Locally, `make trends` reads your last `make archive`'s.

## A correction or removal request

The site's About page invites authors to write about a wrong affiliation, or to have a
paper removed, and promises that it stays (PUB-1). On your machine, after `git pull`, with
no data workflow running (`gh run list`):

- **A removal:** `make remove ID=2610.00001`. The paper leaves every file (its day, the
  archive, the last 12 months, its count, gains, published version, code, and the topics'
  key papers), the index is written again, and `corrections.json` records the day of the
  request, nothing of who asked. No run stores it again, and `validate` fails if one does.
  Readers who saved it keep it in their reading list (REL-11).
- **Corrected affiliations:** edit the paper's `affiliations` and `author_affiliations` by
  hand in its files (its day file, and `archive/<year>.json` or `top-recent.json` when it
  is there too), then `make pin ID=2610.00001`. They take the `manual` provenance, which no
  step reads again (no page, no OpenAlex, no `reclean`); then `make institutions` names
  their institutions again (the weekly archive in the archive). To correct them again,
  edit and pin again. A wrong author or title comes from arXiv: the author fixes it there.

Both run `validate` last. Commit `data/` (`chore(data): remove 2610.00001 on request
(PUB-1)`) and push; the deploy that follows updates the site.

## Re-extract after a heuristic fix

- **Cleaning only** (`clean_affiliation`, `names_only_authors`): `make reclean`, then
  `make institutions` (changed strings lost their names; the archive's papers read from a
  page, which `reclean` cleans too, get theirs from `make archive-affiliations` or the
  next *Archive*), then `make validate`.
- **What a page gives** (affiliations, mapping): bump `EXTRACTOR_VERSION`; the daily
  *Extract stored papers again* step re-reads older versions, from the page cache and up to
  50 downloads a day. To repair papers at once: `preprint-radar reextract --ids <ids>` or
  `--match <regex>`. The highly cited papers read from a page (archive and
  `top-recent.json`) are read again by `archive-affiliations` from the page cache: the
  weekly *Archive* does it from its own cache, and the machine that read the others from
  its ([below](#read-their-html-pages-a-night-on-a-machine-of-yours)).
- Before and after, run `make quality-affiliations` and `make extraction-diff` (with the
  page cache: what today's extraction changes, nothing written). A local cache holds a few
  hundred pages; the daily runs' holds thousands: push the change to a branch and dispatch
  *Extraction diff* on it (`gh workflow run extraction-diff.yml --ref <branch>`), which
  extracts the stored papers with the branch's code and with `main`'s over that cache, and
  writes the papers that differ in its summary.
- **Signal** `cached pages gave no affiliation to papers that have some`: cached pages
  that lost or may have lost their author block (`PageCache.doubtful`: kept before their
  tables, empty, or without an author block before figures holding one were kept). Those
  papers keep what they had; the next run downloads their pages again. Nothing to do.

## Affiliations of the highly cited papers

The weekly *Archive* run calls `archive-affiliations`: OpenAlex's record of the published
version of each highly cited paper without affiliations (`docs/archive.md`), then the HTML
pages of 40 of those no published version places, the most cited first (10 minutes, OPS-6),
kept in its own Actions cache (`archive-pages-`), from which the papers an older
extraction read are read again after a bump. The papers entering the list are a few a
week: nothing to do. To fill its cache faster, dispatch *Archive* with `max_html` (800 at
most, about 3.5 hours; on a Sunday or a Monday, as any run of the archive):
`gh workflow run archive.yml -f max_html=800`. The job stops at 360 minutes: 800 assumes
the archive step's usual 40 minutes (a warm catalog, the Semantic Scholar key); after a
harvest, 400.

**Signal.** `published versions: %s place the authors, %s name others` in the log: those
naming others are papers Semantic Scholar linked to a wrong DOI (24 of 7,027 in October
2026), which keep what they had. Nothing to do unless that count grows.

### Read their HTML pages (a night, on a machine of yours)

The papers no published version places have HTML pages: arXiv's since December 2023,
ar5iv's before (AFF-37): 2,335 read on 2026-10-28, a night at 15 s a page, too long for one
workflow run; *Archive* reads 40 a week since OPS-6. Until its cache holds them, the
papers that night read are read again after a bump only where its pages are cached. On a
machine with `git`, `make`, `uv`, a clone and a `.env` holding `PREPRINT_RADAR_CONTACT`,
in `tmux` or under `nohup`, after Sunday's *Archive* has pushed (it rewrites the same
files: the archive and `top-recent.json`) and before the next:

```bash
git pull
make archive-affiliations MAX_HTML=2500
make validate
git add data
git commit -m "chore(data): affiliations of highly cited papers from their HTML pages (AFF-28, AFF-37)"
git pull --rebase && git push
```

Running it again resumes: progress is saved every 20 pages and on Ctrl-C, and pages read
or answering 404 are never asked again. To stop before a time limit:
`uv run preprint-radar -v --contact <e-mail> archive-affiliations --max-html 3000
--deadline-minutes 480` (only the Makefile reads `.env`). If `git pull --rebase` conflicts:
`git rebase --abort`, `git reset --hard origin/main` (only the data commit is lost), and
run it again (minutes, from the cache). It stops red like the daily update
([arXiv is down](#arxiv-is-down), [layout changed](#arxiv-changed-its-page-layout)).

After an `EXTRACTOR_VERSION` bump, the same commands without `MAX_HTML` (seconds) read
again, from that machine's cache, the papers an older extraction read (AFF-39); its report
ends `read again from cached pages`. A page that failed (ar5iv times out often) was not
cached: `MAX_HTML=N` reads it next time.

## Page cache not restored

**Signal.** Warning annotation `Page cache not restored` in *Update data*: `restored from
its weekly copy` of a day, or `No cache entry nor weekly copy`.

The Actions cache had no entry of the page cache (evicted after 7 idle days, or a failing
cache service). *Update data* uploads a copy on Mondays (the `front-matter` artifact, kept
90 days) and restored it: the pages read since that Monday are downloaded again, 50 a day.
Without a copy, every page is: run `make reextract` where the pages are cached (OPS-1).

## Dependabot's pull requests

*Merge Dependabot* (`dependabot-merge.yml`, OPS-16) runs when CI completes on a Dependabot
pull request and squash-merges it when every update is minor or patch: the weekly groups of
`.github/dependabot.yml`, which CI tests end to end (the e2e included). A major version waits
for a review. It deletes the merged branch. Its token merges without triggering other workflows, so an update of `web/`
dispatches *Deploy site* itself.

**Signal.** A notice `Merged` on its run: nothing to do. A change CI does not exercise (an
action only the data workflows use) shows at their next run; revert the merge if it breaks.

**Signal.** A notice `Not merged`, with the reason: a major version (`review it`), a pull
request moved on since CI passed (its next CI run merges it), or anything GitHub does not
vouch for. Review it by hand.

**Signal.** The run is red after `gh pr merge`: GitHub refused the merge (a conflict, the
branch moved). A comment "@dependabot rebase" on the pull request runs CI again, then the merge.

**Signal.** A red *Dependabot Updates* run whose errors read "security_update_not_possible"
(Dependabot's, not ours): the fixed version of a dependency of a dependency is a major its
parent does not accept.

When that code never runs on the site (the prerender plugin's, SEC-11, SEC-12), pin the
fixed version in `web/package.json`'s `overrides` and check the build, the tests and the e2e
(`docs/web.md`).

## Repository settings

Not in git, set on 2026-11-02 (PUB-3); check them after any change to the workflows:

- Rulesets: `main` (the default branch) refuses force-pushes and deletion; the `v*` tags
  refuse being moved or deleted. Pushes that only add commits, the bot's included, go
  through: no pull request or check is required, which would stop `commit-data.sh`. To
  rewrite `main`'s history once (dropping the archive's old versions, [below](#the-site-or-the-repository-grows-too-large)),
  disable its ruleset for that push and enable it again. The data branch has none: the
  archive force-pushes it when it squashes it ([The data branch](#the-data-branch)).
- Actions: the default `GITHUB_TOKEN` reads only (every job declares what it needs), and
  every action must be pinned by a full commit SHA, nested ones included.
- Security: private vulnerability reporting is on, as `SECURITY.md` says; secret scanning,
  push protection and Dependabot security updates too.

`gh api repos/titouanlegourrierec/preprint-radar/rulesets`, `.../actions/permissions`,
`.../actions/permissions/workflow` and `.../private-vulnerability-reporting` show them.

## Add a category

1. Set the repository variable `PREPRINT_RADAR_CATEGORIES` (space-separated, e.g.
   `cs.CV cs.LG`); both data workflows read it. To start the category's citation archive
   later (ARCH-4), set `PREPRINT_RADAR_ARCHIVE_CATEGORIES` to the categories already
   archived first (`cs.CV`): *Archive*'s archive, highly cited affiliations and trends
   steps read it, its published versions, countries and stars every category.
2. *Update data* reads the new listing's five days (about 1,250 pages for cs.LG) over a
   few runs, 600 pages a category and run at most (`DEFAULT_MAX_HTML`), each category
   within an even share of the step's deadline, the time one leaves going to the next
   (ARCH-5). Use *since* for older days. A paper of both categories is stored in each;
   its page is read once, the second from the page cache.
3. The archive harvests the category's OAI set (`cs.LG` is `cs:cs:LG`, `astro-ph.CO`
   `physics:astro-ph:CO`) into its own archive, of the same budget (22,000 by default,
   `PREPRINT_RADAR_ARCHIVE_BUDGET`): its first run takes about 45 minutes more, its
   weekly counts as many requests again; check the step's 270 minutes.
4. The site names the store's categories (About, the page's description and the
   manifest's, `tooling/description.ts`); the README and `pyproject.toml` name cs.CV:
   update them.
5. To back out: drop the category from the variables; its files stay published until
   `data/<category>/` is deleted on both branches (`make data-commit`, `make data-push`).

## The site or the repository grows too large

**Signal.** `Site too large` (the deploy fails) or `Site growing` in *Deploy site*;
`Repository growing` or `Storage bloat` in the weekly *arXiv canary*.

Both sizes are on every run's page (`Site size`, `Repository size`), and the canary adds
the size of a fresh mirror clone repacked (`Repacked size`, SCALE-1). Pages refuses a site
over 1 GB: the deploy fails at 800 MB and warns at 600 MB. The site holds each paper file
three ways, whole, light and its abstracts (WEB-5): a day of cs.CV is 1.4 MB of it, of cs.LG
1.8 MB, and cs.CV's archive about 130 MB (measured on 2026-12-20, the site 333 MB; cs.LG's,
from 2026-12-27, assumed as large). So it
publishes six months of day files (SCALE-9, `tooling/published.ts`), about 760 MB for both
categories once each has six months (from May 2027), and the repository keeps a year
(pruning, decision 2); a third category would need another host, or the site to drop its
whole copy of each file (about 30% of it).

The repository is another matter. The weekly archive rewrites all its year files, and
GitHub stores each new version as a delta against a base of its own choosing, often
another year's file: 2024.json as a 2.4 MB delta on 2025.json, where its previous version
gives a few KB. Our pushes send good deltas (0.4 MB for a week's archive); GitHub's own
packing does this, and a gc by GitHub Support (2026-11-04) kept it. On 2026-11-08,
`archive/` was 119 of the 144 MB GitHub stored, against 19 MB for its whole history
repacked, and grew about 9 MB a week. So the files only the archive rewrites live on the
data branch, squashed monthly ([The data branch](#the-data-branch), SCALE-8): GitHub keeps
a month of their history. The versions `main`'s history holds stay, about 114 MB more
than repacked; the day files, rewritten rarely, are stored well (13 MB).

1. `Storage bloat` (GitHub's size above the repacked one by more than 150 MB): the
   squashes free nothing, GitHub keeping the history they drop. Ask GitHub Support to run
   a garbage collection, which deletes what no branch reaches; check the next canary.
2. A site warning: check that pruning is on (the repository variable
   `PREPRINT_RADAR_ARCHIVE_PRUNE` is `true`; decision 2: older day files leave the site
   and the working tree, not the git history; the archive keeps their cited papers).
3. `Repository growing` (500 MB, years away at a few MB of day files a month): rewrite
   `main`'s history without the archive's files (`git filter-repo`), with its ruleset off,
   every clone cloned again and the tags `v0.1.0` onward moved, their releases with them.

## The data branch

The files only the weekly archive rewrites (`archive/`, `top-recent.json`, `scholar.json`,
`citation-gains.json`, `topics.json`, `trends.json`, `cohorts.json`) live on the orphan
`data` branch at their paths under `data/`, git-ignored on `main` (SCALE-8). The pipeline
still reads one `data/`: every workflow job that reads it checks the branch out in
`.data-branch/` and copies its files in (`.github/scripts/data-branch.sh assemble`), and
`commit-data.sh` commits them there, pushing the data branch before `main`, whose
`index.json` lists the archive years. *Archive* squashes the branch into one commit of
its tree on its first run of a month (`The data branch is one commit again`), so that it
holds a month of history. The branch holds no workflow, so a push to it runs none: the
data workflows call *Deploy site* themselves, and `make data-push` validates first and
dispatches *Deploy site* when `main`'s push does not deploy.

On a clone of yours, after `git pull`:

```bash
make data-pull
```

which checks the branch out in `.data-branch/` (a worktree) the first time, follows it
(reset to GitHub's, a squash having replaced its history), and copies its files into
`data/`; every `make` command that reads `data/` refuses to run without them. After a
change to the data, `make data-commit MSG="fix(data): …"` commits `data/` on both branches
and `make data-push` validates it, pushes the data branch, then `main`, and deploys. `make data-pull` refuses while
`data/` holds changes to the branch's files not committed (`FORCE=1` drops them) or the
branch holds commits not pushed.

**Signal.** `holds no checkout of the data branch`: a job lost its second checkout, or a
clone of yours was never given one (`make data-pull`).

**Signal.** `The data branch could not be squashed; the next archive tries again.` (a
warning): the branch moved between the archive's push and its squash, a push of yours;
next Sunday's run squashes it.

## How long things take

| Task | Duration |
|---|---|
| One HTML page | 15 s (arxiv.org's crawl delay) |
| Daily update | 40 minutes to 2 hours (200 to 400 papers) |
| Backfill of a month of cs.CV | about 11 hours (2,900 pages): five runs, or one with `MAX_HTML=3000` |
| Weekly archive of cs.CV | about 40 minutes with a key and a warm catalog; hours without |
| Catalog harvest, the first time and every 90 days | about 45 minutes |
| `institutions` (ROR), `code` (GitHub, the Hub) | minutes |
| `reextract` from the cache, `reclean`, `validate`, `stats`, `trends`, OpenAlex steps | seconds to a minute |
