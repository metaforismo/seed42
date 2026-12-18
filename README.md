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

The vocabularies, six **signals** (kinds of anomaly) and six **statuses**, are defined in
[`src/lib/taxonomy.ts`](src/lib/taxonomy.ts). The content schema is in [`src/content.config.ts`](src/content.config.ts),
and the build fails if an entry doesn't match it.

## Contributing

- **Report a case:** open an issue with the [case form](../../issues/new?template=case.yml).
- **Report a lead without a DOI:** use the [lead form](../../issues/new?template=lead.yml).
- **Authors replying to a case:** use the [right of reply form](../../issues/new?template=right-of-reply.yml).
- **Add an entry directly:** see [CONTRIBUTING.md](CONTRIBUTING.md).

## Running it

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # static site in dist/
npx astro check  # type-check content and components
```

Built with [Astro](https://astro.build). It's a static site with no database and no tracking, and it deploys anywhere
that serves files (Vercel, Netlify, Cloudflare Pages, GitHub Pages).

## Brand

The design system is documented in [BRAND.md](BRAND.md) and shown live at `/brand`. The social card is rendered from
[`brand/og-template.html`](brand/og-template.html).

## Licence

Code is [MIT](LICENSE). Registry content (`src/content`, `src/data`) is [CC BY 4.0](CONTENT-LICENSE.md).
