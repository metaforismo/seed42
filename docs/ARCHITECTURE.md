# Architecture

Seed42 is a static site. The repository is the database, GitHub issues are the inbox, importers
pull other projects' reports in, and every build regenerates the pages and the API from the same
files. There is no server, no account system and no tracking.

```
 agents, people ──▶ GitHub issues ──▶ submission-check.yml (labels, one comment; parses JSON only)
   (submit)              │
                         ▼ editor reruns, opens a PR
 ┌──────────────────────────── repository ────────────────────────────┐
 │ src/content/cases/*.md      Seed42 cases (our words)               │
 │ src/data/rechecks.json      reruns of flags that did not hold      │
 │ src/data/flags/<src>.json   imported flags (sources' words)  ◀─────┼── scripts/import/<src>.mjs
 │ src/data/editorial/<src>.json  our write-ups of those flags ◀──────┼── scripts/editorial/* (reviewed)
 │ src/data/notices/*.json     journal notices on listed papers ◀─────┼── scripts/import/retraction-watch.mjs
 │ src/content/sweeps, src/data/leads.yaml, projects.yaml             │    (weekly, import.yml → PR)
 └──────────────────────────────┬─────────────────────────────────────┘
                                ▼ astro build
   content.config.ts (case schema) · lib/flags.ts (flag schema) · lib/taxonomy.ts (vocabularies)
                                ▼
   lib/papers.ts: one record per DOI, merging cases, rechecks and flags
                                ▼
   HTML pages · /api/v2/* (every paper) · /api/*.json (v1, cases) · feed · llms.txt · sitemaps
                                ▼
   scripts/validate.mjs (cross-entry rules) · scripts/test-guide-examples.mjs
                                ▼
                      Vercel (static hosting, headers in vercel.json)
```

## Data model

- A **paper** is one normalised DOI. It is never stored; `getPapers()` derives it at build time.
- A **report** is one thing someone said about a paper:
  - **case**: curated or reproduced by Seed42. Its status is the last history entry.
  - **flag**: imported from another project, not rerun. Link back to the source's report.
    Each flag gets a Seed42 **write-up** (`src/data/editorial/<src>.json`): the source's report
    restated in our format and voice, with the exact location, a one-line rule, why it matters,
    the specific innocent explanation, what would settle it, and whether it can be rerun from
    public files (`checkable`). The source's own headline is kept verbatim beside it. A flag
    without a current write-up shows the source's headline as a quote.
  - **recheck**: our rerun of a flag that did not hold, or held only in part.
- A **journal notice** (retraction, expression of concern, correction, reinstatement) comes from
  the Retraction Watch database, imported only for DOIs the registry already holds. Notices are
  facts: they set `notices` and can make a flag-only paper `retracted` or `concern`. For a paper
  with a case, the case's status stays authoritative and the validator warns when it lags a notice.
- A paper's **status** is its case's status if it has a case; otherwise `retracted` or `concern`
  from journal notices; otherwise `flagged`; `withdrawn` if every flag is gone from its source.
- **Slugs** are the DOI with every character outside `[a-z0-9._-]` replaced by `-`; on a collision
  the second gets the first six hex characters of the DOI's SHA-256 appended. Agents never need to
  compute a slug: the lookup returns it.

## Sources of truth

| Concern | Lives in | Read by |
|---|---|---|
| Signals, statuses, site constants, form URLs | `src/lib/taxonomy.ts` | Every page, API, schema |
| Case shape and per-case rules | `src/content.config.ts` | Build (fails on error) |
| Flag, write-up, notice and recheck shapes; flag and notice sources | `src/lib/flags.ts` | Build (fails on error), importers follow it |
| Write-up voice and fields | `docs/EDITORIAL.md`, enforced by `scripts/editorial/rules.mjs` | Editors, reviewer agents, validator |
| How reports merge into papers | `src/lib/papers.ts` | Pages, API v2, sitemaps |
| JSON served to agents | `src/lib/api-v2.ts` (v2), `src/lib/registry.ts` (v1) | `/api/**`, `/llms.txt` |
| Registry statistics & JSON feed | `src/lib/stats.ts` | `/stats`, `/api/v2/stats.json`, `/api/v2/journals.json`, `/api/v2/feed.json` |
| Universal DOI extraction & batch check | `src/lib/doi-extract.ts` | `/check` browser bibliography checker, `scripts/check-dois.mjs` CLI |
| What agents may submit | `src/pages/api/submission.schema.json.ts`, `scripts/lib/submission.mjs` | Agents, `/submit` workbench, `scripts/check-submission.mjs`, `scripts/intake.mjs` |
| How agents should behave | `docs/AGENT_GUIDE.md` | `/agents`, `/agent-guide.md`, guide test |
| How editors triage | `docs/TRIAGE.md` | Editors |
| HTTP headers (CORS, caching, security) | `vercel.json` | Vercel |

To add a signal or a status, edit `taxonomy.ts`; then give a status its pen mark in
`src/components/Status.astro`, and a signal its specimen in `src/components/SignalSpecimen.astro`
and its settle line in `src/components/case/settle.ts`. TypeScript will list every place that needs
an entry.

## Adding a flag source

1. Write `scripts/import/<id>.mjs`. Use `scripts/import/lib.mjs`: `mapFlag` for the record shape,
   `readFlags`/`mergeFlags`/`writeFlags` for safe re-imports. Map the source's categories to our
   signals, and skip what does not fit rather than forcing it.
2. Add `<id>` to `FLAG_SOURCES` in `src/lib/flags.ts`, with a one-sentence method in our words.
3. Run it, then `npm run verify`. The weekly workflow picks it up automatically.

Imported headlines follow our format: `conformHeadline()` in `scripts/import/lib.mjs` replaces
any that allege intent, name a person or run past 220 characters with a neutral line in our voice,
marked `headline_generated` so pages don't present it as a quote. The validator enforces the same
rule on the built output.

## Write-ups of flags

Imported flags are restated in our format before they read as part of the registry:

1. `node scripts/editorial/prepare.mjs` lists flags with no current write-up, fetches the source's
   own text for them into `.editorial/` (gitignored: the source's prose is input, never published)
   and writes batches to `.editorial/in/`.
2. Writers (people or agents) follow `docs/EDITORIAL.md` and write `.editorial/out/batch-NNN.json`;
   `node scripts/editorial/check.mjs <file>` must report 0 problems.
3. A reviewer rereads each write-up against the source text; then
   `node scripts/editorial/merge.mjs --by "<who>"` merges what passes the rules into
   `src/data/editorial/<src>.json`, with the review date and a hash of the source headline.
4. If the source later revises its report, the hash stops matching: the page falls back to the
   source's current words, the validator warns, and step 1 picks the flag up again.

A write-up restates. It never says Seed42 reran anything; only a case or a recheck can.

Importer rules: fetch politely (sequential, a delay between pages, a named User-Agent with no
personal contact); keep only what identifies the paper and the report plus the source's headline;
never delete a flag (mark it `gone`); refuse to write when a source returns under half of what we
hold; key everything by normalised DOI and skip records without one.

## Checks, in the order they run

1. **Schemas** (build). Cases: types, enums, history in date order, status equal to the last
   history entry, a quoted response needs a URL. Flags: every record of every file parses, and its
   `source` matches the file name. Rechecks: the DOI and every flag id exist.
2. **`astro check`**. Types in components and pages.
3. **`scripts/validate.mjs`** on the built output:
   - case ids and DOIs unique; the v1 DOI index agrees with the cases; leads point to real cases
     and never name people; no banned words outside quotes; https everywhere; no future dates;
   - API v2: row counts agree across `index.json`, `search.json`, `papers.jsonl` and the 256
     lookup shards; every DOI sits in the right shard; slugs are unique and safe; every paper has
     its page and JSON; no flag sits on two papers; flag headlines never allege intent or name
     people; every write-up passes the editorial rules and belongs to a flag we hold;
   - warnings: stale citation counts, social sources without an archive, untitled papers, flags
     gone from their source, flags without a write-up, write-ups older than the source's report.
4. **`scripts/test-guide-examples.mjs`**, **`scripts/test-submissions.mjs`**, and
   **`scripts/test-doi-extract.mjs`**. Every JSON example in the guide validates against the
   submission schema; the submission checker + `intake.mjs` pass regression tests; and the
   universal DOI extractor + `check-dois.mjs` CLI pass BibTeX/RIS/URL extraction and lookup tests.
5. **`submission-check.yml`** (on issues). Runs `scripts/check-submission.mjs` on agent JSON,
   human issue forms, and `[Reply]` issues: schema, title, duplicates against the v2 lookup, flag
   ids in `reproduces` and `flag`, placeholder hashes, email leaks, and banned words. It parses
   text/JSON only and never runs anything from an issue; text it echoes back is truncated and
   wrapped in inline code.
6. **`import.yml`** (weekly). Importers, then checks 1–4, then a pull request.

`npm run verify` runs checks 1 to 4 locally.

## Performance and scale

Today: about 2,100 papers; the full build takes a few seconds.

| Piece | Cost | Holds until | Then |
|---|---|---|---|
| DOI lookup | 256 shards, ~8 entries each now | ~2M papers (shards of ~8k entries, ~2 MB) | 4,096 shards (three hex characters); keep the two-character files as a redirect table for one major version |
| `search.json` (browser search) | ~600 KB raw, ~120 KB gzipped | ~20k papers (~1 MB gzipped) | Shard by first letter of normalised title, or build a Pagefind index at build time |
| One static page + JSON per paper | ~2 files per paper | ~20k papers (build minutes, deploy size) | Switch `/papers/[slug]` and its JSON to on-demand rendering with ISR (Astro server output on Vercel), keep shards, queue and JSONL static |
| `papers.jsonl` | ~1 KB per paper | ~200k papers (~200 MB) | Split by year or by shard, list the parts in `index.json` |
| Sitemaps | 40k URLs per file, indexed by `/sitemap.xml` | unlimited | — |
| `getPapers()` | built once per build, memoised | ~500k papers in memory | Precompute in a script, read the result |

Pages never embed the paper list. The `/papers` page renders the first page on the server and loads
`search.json` lazily; paper pages ship almost no JavaScript. Fonts and `_astro/` assets are
immutable-cached; `/api/*` is cached at the edge for an hour and revalidated in the background.

## API compatibility

- `api_version` is *major.minor*. Adding fields is a minor change; removing or renaming one, or
  changing its type, is a new major version at a new path (`/api/v3`). v1 (`/api/registry.json`
  and friends) stays as it is for cases.
- Case ids never change once published. File names are lowercase (`s42-0001.md`); the API and pages
  show them uppercase (`S42-0001`); URLs use lowercase.
- Flag ids are `<source>:<the source's id>` and never change. Recheck ids are `R-0001`.
- DOIs are compared after normalisation: trimmed, `https://doi.org/` and `doi:` removed, lowercased.

## Deploying

`vercel deploy --prod --scope metaforismos-projects` from the project root. The output is fully
static, so any static host works, but the headers in `vercel.json` (CORS on `/api/*`, caching) must
be recreated elsewhere. `site` in `astro.config.mjs` and `SITE.url` in `taxonomy.ts` must match the
production domain.
