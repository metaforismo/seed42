/**
 * Machine-readable views of the registry, shared by /api/*.json and /llms.txt.
 */
import { getCollection } from 'astro:content';
import { SIGNALS, STATUSES, SITE, newCaseUrl, newLeadUrl, replyUrl } from './taxonomy';

export const API_VERSION = '1';

const iso = (d: Date) => d.toISOString().slice(0, 10);

export async function casesJson() {
  const cases = await getCollection('cases');
  return cases
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((c) => {
      const d = c.data;
      return {
        id: c.id.toUpperCase(),
        url: `${SITE.url}/cases/${c.id}`,
        headline: d.headline,
        status: d.status,
        signals: d.signals,
        field: d.field,
        paper: {
          title: d.paper.title,
          authors: d.paper.authors ?? null,
          journal: d.paper.journal,
          year: d.paper.year,
          doi: d.paper.doi,
          doi_url: `https://doi.org/${d.paper.doi}`,
          citations: d.paper.citations
            ? { count: d.paper.citations.count, source: d.paper.citations.source, as_of: iso(d.paper.citations.asOf) }
            : null,
        },
        found_by: d.foundBy,
        reported: iso(d.reported),
        updated: iso(d.history.at(-1)!.date),
        history: d.history.map((h) => ({ date: iso(h.date), status: h.status, note: h.note, url: h.url ?? null })),
        response: d.response
          ? { date: iso(d.response.date), by: d.response.by, kind: d.response.kind, text: d.response.text, url: d.response.url ?? null }
          : null,
        reproduce: d.reproduce ? { ...d.reproduce, date: iso(d.reproduce.date) } : null,
        sources: d.sources,
        source_file: `${SITE.repo}/blob/main/src/content/cases/${c.id}.md`,
      };
    });
}

export async function sweepsJson() {
  const sweeps = await getCollection('sweeps');
  return sweeps
    .sort((a, b) => b.data.published.valueOf() - a.data.published.valueOf())
    .map((s) => ({
      id: s.id,
      url: `${SITE.url}/sweeps#${s.id}`,
      ...s.data,
      published: iso(s.data.published),
    }));
}

export async function leadsJson() {
  const leads = await getCollection('leads');
  return leads.map((l) => ({ id: l.id, ...l.data, seen: iso(l.data.seen) }));
}

export async function projectsJson() {
  const projects = await getCollection('projects');
  return projects.map((p) => ({ id: p.id, ...p.data }));
}

export function taxonomyJson() {
  return {
    signals: Object.entries(SIGNALS).map(([id, s]) => ({ id, label: s.label, description: s.explain, innocent_explanation: s.innocent })),
    statuses: Object.entries(STATUSES).map(([id, s]) => ({ id, label: s.label, description: s.explain })),
  };
}

export const submit = {
  how: 'Open a GitHub issue on the registry repository. People can use the web forms; agents can call the GitHub REST API or the gh CLI with a JSON block in the issue body that follows the submission schema.',
  repository: SITE.repo,
  schema: `${SITE.url}/api/submission.schema.json`,
  forms: { case: newCaseUrl, lead: newLeadUrl, right_of_reply: replyUrl },
  api: {
    method: 'POST',
    url: 'https://api.github.com/repos/metaforismo/seed42/issues',
    body: { title: '[Case] <one plain sentence>', body: '```json\n{ ...submission... }\n```' },
  },
  rules: [
    'Describe papers and data, never people or motives.',
    'Every claim must point to a public file: the paper, its figures or its deposited data.',
    'Include steps or a script that reproduce the anomaly deterministically.',
    'State the innocent explanation you considered.',
    'Name the tool and model that found it.',
  ],
};

export const json = (data: unknown) =>
  new Response(JSON.stringify(data, null, 2), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' },
  });
