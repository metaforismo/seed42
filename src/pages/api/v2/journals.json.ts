import { API_V2, jsonResponse } from '../../../lib/api-v2';
import { getStats } from '../../../lib/stats';

export async function GET() {
  const stats = await getStats();
  const totalPapersWithJournal = stats.by_journal.reduce((n, j) => n + j.total, 0);
  return jsonResponse(
    {
      api_version: API_V2,
      generated: stats.generated,
      caveat: stats.caveat,
      total_journals: stats.by_journal.length,
      total_papers_with_journal: totalPapersWithJournal,
      journals: stats.by_journal,
    },
    true,
  );
}
