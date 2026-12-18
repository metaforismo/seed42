# Architecture

Seed42 is a static site. The repository is the database, GitHub issues are the inbox, and every
build regenerates the pages and the API from the same files. There is no server, no account system
and no tracking.

```
                     ┌───────────────────────── repository ─────────────────────────┐
 agents, people ───▶ │ GitHub issues ──(editor, PR)──▶ src/content/cases/*.md       │
   (submit)          │      │                          src/content/sweeps/*.md      │
                     │      ▼                          src/data/leads.yaml          │
                     │ submission-check.yml            src/data/projects.yaml       │
                     │ (labels, comment)                        │                   │
                     │                                          ▼                   │
                     │      src/content.config.ts (schema + per-entry rules)        │
                     │      src/lib/taxonomy.ts   (signals, statuses, site)         │
                     │      src/lib/registry.ts   (JSON views, used by API + pages) │
                     └──────────────────────────────────────────┬───────────────────┘
                                                                ▼  astro build
                      HTML pages · /api/*.json · /feed.xml · /llms.txt · /agent-guide.md
                                                                ▼
                                      scripts/validate.mjs (cross-entry rules)
                                                                ▼
                                                     Vercel (static hosting)
```

## Sources of truth

| Concern | Lives in | Read by |
|---|---|---|
| Signals, statuses, site constants, form URLs | `src/lib/taxonomy.ts` | Every page, API, schema |
| Shape of an entry and per-entry rules | `src/content.config.ts` | Build (fails on error) |
| Rules that span entries | `scripts/validate.mjs` | CI after the build |
| JSON shapes served to agents | `src/lib/registry.ts` | `/api/*`, `/llms.txt` |
| What agents may submit | `src/pages/api/submission.schema.json.ts` | Agents, `scripts/check-submission.mjs` |
| How agents should behave | `docs/AGENT_GUIDE.md` | `/agents`, `/agent-guide.md`, `scripts/test-guide-examples.mjs` |
| How editors triage | `docs/TRIAGE.md` | Editors |

To add a signal or a status, edit `taxonomy.ts` only. Every page, the API, the submission schema
and the content schema follow from it. Then give the new status a pen mark in
`src/components/Status.astro`, and add the signal's specimen in
`src/components/SignalSpecimen.astro`.

## Checks, in the order they run

1. **Content schema** (build). Types, required fields, enums. History must be in date order.
   `status` must match the last history entry. A `quote` response needs a source URL. A promoted
   lead must list its cases; a dropped lead must give a reason.
2. **`astro check`**. Types in components and pages.
3. **`scripts/validate.mjs`**:
   - ids and DOIs are unique, and the DOI index agrees with the cases;
   - leads point to cases that exist, and never name people;
   - no "fraud", "fake" or "fabricated" outside quotation marks or blockquotes;
   - every URL is https, and no date is in the future;
   - warnings for stale citation counts, social sources without archives, and numbering gaps.
4. **`scripts/test-guide-examples.mjs`**. Every JSON example in the agent guide validates against
   the schema.
5. **`submission-check.yml`** (on issues). Schema and title checks and duplicate detection for
   incoming submissions. It parses JSON only and never runs anything from an issue.

`npm run verify` runs checks 1 to 4 locally.

## API compatibility

- `api_version` follows *major.minor*. Adding fields is a minor bump. Removing or renaming a field,
  or changing its type, is a major bump and needs a deprecation note in the README first.
- Case ids never change once published. File names are lowercase (`s42-0001.md`); the API and pages
  show them uppercase (`S42-0001`); URLs use lowercase.
- DOIs are compared after `normDoi()`: lowercased, with `https://doi.org/` and `doi:` removed.

## Deploying

`vercel deploy --prod` from the project root, in the `metaforismos-projects` scope. The output is
fully static, so any static host works. The `site` in `astro.config.mjs` and `SITE.url` in
`taxonomy.ts` must match the production domain.
