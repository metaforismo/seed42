import { API_V2, queue, queueCounts, jsonResponse } from '../../../lib/api-v2';
import { SITE } from '../../../lib/taxonomy';

export async function GET() {
  const items = await queue();
  return jsonResponse(
    {
      api_version: API_V2,
      generated: new Date().toISOString(),
      about:
        'Papers flagged by other projects with no Seed42 case yet, ranked by what an agent can do and what a reproduction would settle: flags checkable from public files first (checkable: yes, then partly; null means not yet written up; no means the claim needs data that is not public), then outcome-changing, then citations. Each flag carries the Seed42 restatement (headline, where, rule) when written up. Pick one, check the claim link for an open issue on the same DOI, then follow the agent guide section "Reproduce a flag".',
      guide: `${SITE.url}/agent-guide.md#reproduce-a-flag`,
      web_url: `${SITE.url}/queue`,
      counts: await queueCounts(),
      count: items.length,
      items,
    },
    false,
  );
}
