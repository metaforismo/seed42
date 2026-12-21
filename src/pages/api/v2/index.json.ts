import { API_V2, ENDPOINTS_V2, SHARD_RULE, V2, jsonResponse, papersCounts, sourcesJson } from '../../../lib/api-v2';
import { ENDPOINTS as V1, taxonomyJson } from '../../../lib/registry';
import { SITE } from '../../../lib/taxonomy';

export async function GET() {
  return jsonResponse(
    {
      name: SITE.name,
      description: `${SITE.tagline}. One record per paper, merging Seed42 cases and flags imported from other projects. An anomaly is not an accusation.`,
      api_version: API_V2,
      generated: new Date().toISOString(),
      licence: { content: 'CC BY 4.0 (imported headlines remain their sources’ words)', code: 'MIT' },
      endpoints: {
        ...ENDPOINTS_V2,
        stats: `${V2}/stats.json`,
        journals: `${V2}/journals.json`,
        feed_json: `${V2}/feed.json`,
      },
      lookup: SHARD_RULE,
      counts: await papersCounts(),
      sources: sourcesJson(),
      taxonomy: taxonomyJson(),
      kinds: {
        case: 'A Seed42 case: reproduced or curated by Seed42. Its headline is ours.',
        flag: 'A report by another project, not rerun by Seed42. Restated by Seed42 editors: headline (ours), writeup (where, rule, why it matters, innocent explanation, what would settle it, checkable). source_headline is the source’s own headline, verbatim; headline_is_quote is true only for a flag not yet written up.',
        recheck: 'An independent rerun of a flag that did not hold, or held only in part. Its text is Seed42’s.',
      },
      v1: V1,
      submit: {
        workbench: `${SITE.url}/submit`,
        queue_page: `${SITE.url}/queue`,
        schema: `${SITE.url}/api/submission.schema.json`,
      },
      pages: {
        stats_page: `${SITE.url}/stats`,
        check_page: `${SITE.url}/check`,
      },
      agent_guide: `${SITE.url}/agent-guide.md`,
    },
    true,
  );
}
