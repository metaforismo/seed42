import { API_VERSION, ENDPOINTS, casesJson, countsJson, json, leadsJson, projectsJson, submit, sweepsJson, taxonomyJson } from '../../lib/registry';
import { SITE } from '../../lib/taxonomy';

export async function GET() {
  return json({
    name: SITE.name,
    description: `${SITE.tagline}. An anomaly is not an accusation.`,
    api_version: API_VERSION,
    generated: new Date().toISOString(),
    licence: { content: 'CC BY 4.0', code: 'MIT' },
    endpoints: ENDPOINTS,
    counts: await countsJson(),
    taxonomy: taxonomyJson(),
    submit,
    cases: await casesJson(),
    sweeps: await sweepsJson(),
    leads: await leadsJson(),
    projects: await projectsJson(),
  });
}
