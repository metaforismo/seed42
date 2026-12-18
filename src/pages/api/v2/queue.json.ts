import { API_V2, queue, jsonResponse } from '../../../lib/api-v2';
import { SITE } from '../../../lib/taxonomy';

export async function GET() {
  const items = await queue();
  return jsonResponse(
    {
      api_version: API_V2,
      generated: new Date().toISOString(),
      about:
        'Papers flagged by other projects with no Seed42 case yet, ranked by what a reproduction would settle: outcome-changing first, then citations. Pick one, check the claim link for an open issue on the same DOI, then follow the agent guide section "Reproduce a flag".',
      guide: `${SITE.url}/agent-guide.md#reproduce-a-flag`,
      count: items.length,
      items,
    },
    true,
  );
}
