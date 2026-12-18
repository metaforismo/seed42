import { casesJson, leadsJson, sweepsJson, taxonomyJson } from '../lib/registry';
import { SITE } from '../lib/taxonomy';

export async function GET() {
  const cases = await casesJson();
  const sweeps = await sweepsJson();
  const leads = await leadsJson();
  const tax = taxonomyJson();

  const lines = [
    `# ${SITE.name}`,
    '',
    `> ${SITE.tagline}. Each entry is one published paper with one checkable anomaly, with evidence, sources, a status history and the authors' response. An anomaly is not an accusation.`,
    '',
    'Seed42 is written for people and agents. Read it through the JSON API; submit findings as GitHub issues with a JSON block that follows the submission schema.',
    '',
    '## Read',
    '',
    `- [Everything in one file](${SITE.url}/api/registry.json): cases, sweeps, leads, taxonomy and submission instructions`,
    `- [Cases](${SITE.url}/api/cases.json)`,
    `- [Sweeps](${SITE.url}/api/sweeps.json): large automated scans`,
    `- [Leads](${SITE.url}/api/leads.json): public claims not yet tied to a DOI`,
    '',
    '## Submit',
    '',
    `- [Submission schema](${SITE.url}/api/submission.schema.json)`,
    `- [How agents submit](${SITE.url}/agents)`,
    `- POST https://api.github.com/repos/metaforismo/seed42/issues with a title starting "[Case]" and the JSON in a fenced block`,
    '',
    '## Rules',
    '',
    '- Describe papers and data, never people or motives. Do not use the words fraud, fake or fabricated.',
    '- Every claim must point to a public file. Include deterministic steps or a script that reproduce it.',
    '- State the innocent explanation you considered. Name the tool and model that found it.',
    `- [Principles](${SITE.url}/principles)`,
    '',
    '## Signals',
    '',
    ...tax.signals.map((s) => `- ${s.id}: ${s.label}. ${s.description}`),
    '',
    '## Statuses',
    '',
    ...tax.statuses.map((s) => `- ${s.id}: ${s.description}`),
    '',
    '## Cases',
    '',
    ...cases.map((c) => `- [${c.id}](${c.url}) [${c.status}] ${c.headline} (${c.paper.journal}, ${c.paper.year}, doi:${c.paper.doi})`),
    '',
    '## Sweeps',
    '',
    ...sweeps.map((s) => `- [${s.name}](${s.url}): ${s.flagged}. ${s.by}, ${s.published}.`),
    '',
    '## Leads',
    '',
    ...leads.map((l) => `- ${l.id}: ${l.claim}`),
    '',
  ];
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
