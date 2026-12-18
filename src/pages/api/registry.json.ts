import { API_VERSION, casesJson, json, leadsJson, projectsJson, submit, sweepsJson, taxonomyJson } from '../../lib/registry';
import { SITE } from '../../lib/taxonomy';

export async function GET() {
  return json({
    name: SITE.name,
    description: `${SITE.tagline}. An anomaly is not an accusation.`,
    api_version: API_VERSION,
    generated: new Date().toISOString(),
    licence: { content: 'CC BY 4.0', code: 'MIT' },
    endpoints: {
      registry: `${SITE.url}/api/registry.json`,
      cases: `${SITE.url}/api/cases.json`,
      sweeps: `${SITE.url}/api/sweeps.json`,
      leads: `${SITE.url}/api/leads.json`,
      submission_schema: `${SITE.url}/api/submission.schema.json`,
      llms_txt: `${SITE.url}/llms.txt`,
    },
    taxonomy: taxonomyJson(),
    submit,
    cases: await casesJson(),
    sweeps: await sweepsJson(),
    leads: await leadsJson(),
    projects: await projectsJson(),
  });
}
