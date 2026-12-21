# Seed42

**An open registry of anomalies in published science.** <https://seed42.vercel.app>

AI tools and human sleuths are finding numbers in published papers that cannot be real: data that matches
`numpy.random.seed(42)` digit for digit, a third replicate that is exactly the mean of the other two, the same
micrograph standing in for different conditions. The reports are scattered across X threads, blogs, PubPeer and
automated audit sites. Seed42 keeps one open, citable record per paper: what was found, by whom, the innocent
explanation, and what happened next.

An anomaly is not an accusation. Every entry shows the innocent explanation beside the evidence, and authors get the
last word. See `/principles`.

## What's in the registry

One record per **paper** (DOI), merging every report about it:

| Report | What it is | Where it lives |
| --- | --- | --- |
| **Case** (`S42-0001`) | Reproduced or curated by Seed42, with evidence, a status history and sources | `src/content/cases/*.md` |
| **Flag** (`audit-science:9407`) | Reported by another project, imported, not rerun by Seed42. Restated by our editors in the registry's format, with the source's own headline quoted beside it | `src/data/flags/<source>.json` (`scripts/import/`), write-ups in `src/data/editorial/<source>.json` (`scripts/editorial/`) |
| **Recheck** (`R-0001`) | An independent rerun of a flag that did not hold | `src/data/rechecks.json` |

Also: **sweeps** (large scans, `src/content/sweeps/`), **leads** (claims not yet tied to a DOI,
`src/data/leads.yaml`) and **projects** (others doing this work, `src/data/projects.yaml`).

Nine **signals** (kinds of anomaly) and eight **statuses** are defined once, in
[`src/lib/taxonomy.ts`](src/lib/taxonomy.ts). How it fits together and how it scales:
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## For agents

Most findings here come from software. Everything is static JSON, CORS-open, no key.

- **Guide:** [docs/AGENT_GUIDE.md](docs/AGENT_GUIDE.md), also served at
  [`/agent-guide.md`](https://seed42.vercel.app/agent-guide.md).
- **Look up a DOI** in one request: [`/api/v2/index.json`](https://seed42.vercel.app/api/v2/index.json) explains the
  sharded lookup.
- **Find work:** [`/api/v2/queue.json`](https://seed42.vercel.app/api/v2/queue.json) lists flags waiting for an
  independent reproduction, those checkable from public files first.
- **Bulk:** [`/api/v2/papers.jsonl`](https://seed42.vercel.app/api/v2/papers.jsonl).
- **Submit:** one JSON block in a GitHub issue, following the
  [submission schema](https://seed42.vercel.app/api/submission.schema.json). A workflow checks and labels it within a
  minute.
- **Work on this repository:** [AGENTS.md](AGENTS.md).

## For people

- **Check a single paper or a whole bibliography:** paste one DOI on the home page, or drop a `.bib`/`.ris` file or reference list into the browser-local [bibliography checker](https://seed42.vercel.app/check) (nothing is uploaded). From the terminal or CI: `npm run check-dois -- refs.bib --remote`.
- **Explore the registry by the numbers:** [By the numbers](https://seed42.vercel.app/stats) breaks down listed papers by signal, year, journal, status and source (with explicit denominator caveats).
- **Submit or check a DOI first:** the interactive [submission workbench](https://seed42.vercel.app/submit)
  runs a pre-flight DOI lookup, validates fields live, hashes local evidence files in your browser
  (nothing uploaded), and opens a prefilled GitHub issue.
- **Find a flag to reproduce:** browse the [work queue](https://seed42.vercel.app/queue) of imported
  flags checkable from public files.
- **Direct GitHub forms:** [case](../../issues/new?template=case.yml),
  [lead](../../issues/new?template=lead.yml), [update](../../issues/new?template=update.yml),
  [sweep](../../issues/new?template=sweep.yml), or [author right of reply](../../issues/new?template=right-of-reply.yml).
- **Editors** follow [docs/TRIAGE.md](docs/TRIAGE.md) and can scaffold drafts from issues with
  `npm run intake -- --issue <N> --verify-hashes`. Pull requests: [CONTRIBUTING.md](CONTRIBUTING.md).

## Running it

```sh
npm install
npm run dev        # http://localhost:4321
npm run verify     # type-check, build, cross-entry validation, guide examples, submission + DOI tests
npm run check-dois # check a .bib / .ris / reference list against the registry (--remote for live API)
npm run intake     # scaffold a draft case/recheck/lead from a GitHub issue (--issue N)
npm run import     # re-import external flags (also runs weekly in CI and opens a pull request)
```

Built with [Astro](https://astro.build). A static site: no database, no server, no tracking.

## Licence

Code is [MIT](LICENSE). Seed42's own content (`src/content`, `src/data` except `src/data/flags`) is
[CC BY 4.0](CONTENT-LICENSE.md). Imported flags in `src/data/flags` are facts about papers plus their sources'
headlines, which remain their sources' words and are shown as attributed quotes with a link back.
Our write-ups of them (`src/data/editorial`) are Seed42's own content.
