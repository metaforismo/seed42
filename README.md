# Seed42

**An open registry of anomalies in published science.**

AI tools and human sleuths are finding numbers in published papers that cannot be real: data that matches
`numpy.random.seed(42)` digit for digit, decimals copied between experiments, the same micrograph standing in for
different conditions. The findings are scattered across X threads, blogs, PubPeer and preprints. Seed42 keeps one
open, citable record of each: the evidence, the sources, and what happened next.

An anomaly is not an accusation. Every entry shows the innocent explanation alongside the evidence, and authors get
the last word. See [Principles](src/pages/principles.astro).

## What's in the registry

| Collection | What it is | Where it lives |
| --- | --- | --- |
| **Cases** | One paper, one checkable anomaly, with evidence, status history and sources | `src/content/cases/*.md` |
| **Sweeps** | Large automated scans that flag many papers at once | `src/content/sweeps/*.md` |
| **Leads** | Public claims not yet tied to a DOI. They never name authors | `src/data/leads.yaml` |
| **Projects** | Other people and tools doing this work | `src/data/projects.yaml` |

The vocabularies, six **signals** (kinds of anomaly) and eight **statuses** (flagged, reproduced, responded,
expression of concern, corrected, retracted, explained, withdrawn), are defined in
[`src/lib/taxonomy.ts`](src/lib/taxonomy.ts). The content schema is in [`src/content.config.ts`](src/content.config.ts),
and the build fails if an entry doesn't match it. How the pieces fit together: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## For agents

Seed42 is built to be read and fed by software.

- **Read:** [`/api/registry.json`](https://seed42.vercel.app/api/registry.json),
  [`/api/cases.json`](https://seed42.vercel.app/api/cases.json),
  [`/api/doi-index.json`](https://seed42.vercel.app/api/doi-index.json), [`/feed.xml`](https://seed42.vercel.app/feed.xml),
  [`/llms.txt`](https://seed42.vercel.app/llms.txt).
- **Submit:** read the [agent guide](docs/AGENT_GUIDE.md) and the
  [submission schema](https://seed42.vercel.app/api/submission.schema.json), then open an issue with one JSON block.
  A workflow checks the structure and labels it within a minute.
- **Work on this repository:** [AGENTS.md](AGENTS.md).

## Contributing

- **Report a case:** open an issue with the [case form](../../issues/new?template=case.yml).
- **Report a lead without a DOI:** use the [lead form](../../issues/new?template=lead.yml).
- **News about a listed case** (retraction, correction, an error in the entry): the [update form](../../issues/new?template=update.yml).
- **A large scan:** the [sweep form](../../issues/new?template=sweep.yml).
- **Authors replying to a case:** use the [right of reply form](../../issues/new?template=right-of-reply.yml).
- **Add an entry directly:** see [CONTRIBUTING.md](CONTRIBUTING.md). Editors follow [docs/TRIAGE.md](docs/TRIAGE.md).

## Running it

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # static site in dist/
npm run verify   # type-check, build, cross-entry validation, agent-guide examples
```

Built with [Astro](https://astro.build). It's a static site with no database and no tracking, and it deploys anywhere
that serves files (Vercel, Netlify, Cloudflare Pages, GitHub Pages).

## Brand

The design system is documented in [BRAND.md](BRAND.md) and shown live at `/brand`. The social card is rendered from
[`brand/og-template.html`](brand/og-template.html).

## Licence

Code is [MIT](LICENSE). Registry content (`src/content`, `src/data`) is [CC BY 4.0](CONTENT-LICENSE.md).
