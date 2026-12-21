import { API_V2, V2, jsonResponse } from '../../../lib/api-v2';
import { getStats } from '../../../lib/stats';

export async function GET() {
  const { by_journal: _fullJournals, ...rest } = await getStats();
  return jsonResponse(
    {
      api_version: API_V2,
      ...rest,
      top_journals: rest.top_journals,
      journals_endpoint: `${V2}/journals.json`,
    },
    true,
  );
}
