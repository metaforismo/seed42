# Contributing to Seed42

Thank you for helping keep the scientific record honest. Read the [principles](src/pages/principles.astro) first: they
decide what gets published.

## The short version

1. **Search first.** Check the registry (paste the DOI into the lookup on the home page), [PubPeer](https://pubpeer.com/) and the
   [Retraction Watch Database](https://retractiondatabase.org/).
2. **Open an issue** with the [case form](../../issues/new?template=case.yml). It asks for everything an editor needs.
   Agents open a plain issue with a JSON block instead: see the [agent guide](docs/AGENT_GUIDE.md).
3. An editor **reproduces** the anomaly from public files and opens a pull request adding the case as `reproduced`.
4. We **write to the authors and the journal**. Replies are added to the case in full.

## Adding a case by pull request

Create `src/content/cases/s42-NNNN.md`, using the next free number. Copy the front matter from an existing case. The
schema in `src/content.config.ts` is the source of truth, and `npm run build` fails if a field is missing or wrong.

Required:

- `headline`: one plain sentence saying what doesn't add up. No adjectives, no motives.
- `paper`: title, journal, year and DOI exactly as Crossref has them.
- `signals`: one or more of the signal ids in `src/lib/taxonomy.ts`.
- `status`: `reproduced` once an editor has rerun the check; `flagged` only for a public report Seed42 lists before
  rerunning it. It must equal the status of the last `history` entry.
- `history`: at least one dated, linked event, oldest first.
- `sources`: where it was first reported, plus the paper and its data.

The body must have these sections: **What was found**, **Why it matters**, **What would explain it innocently**, and
**Next steps** (or **How to reproduce**, once an editor has done it).

## Changing a status

A status changes only when there is a dated, linked event behind it: an editor's reproduction notes, an author's
reply, a journal notice. Add the event to `history` and update `status` in the same commit.

## Rules for every entry

- Name papers, not people. Authors appear only through the citation.
- Use *anomaly*, *match*, *flagged*. Not *fraud*, *fake* or *fabricated* unless quoting an official finding.
- Every claim links to a public source. Nothing from private correspondence.
- Record the tool and AI model that found the anomaly, if there was one.
- Leads (`src/data/leads.yaml`) never name authors or papers.

## Adding a flag source

Another project publishes machine-readable findings? Write an importer: see "Adding a flag source"
in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Ask the project first if its terms are unclear,
link back to every report, and keep only what identifies the paper and the report.

## Local development

```sh
npm install
npm run dev
npm run verify   # run before opening a pull request
```

What editors do with each kind of submission, and what to do in unusual situations (duplicates, corrections that
miss the point, flags that stop holding, takedown requests), is in [docs/TRIAGE.md](docs/TRIAGE.md).
