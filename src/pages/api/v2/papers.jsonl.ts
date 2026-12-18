import { paperJson } from '../../../lib/api-v2';
import { getPapers } from '../../../lib/papers';

/** Every paper, one JSON object per line. The bulk download for mirrors and agents. */
export async function GET() {
  const lines = (await getPapers()).map((p) => JSON.stringify(paperJson(p))).join('\n');
  return new Response(lines + '\n', { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' } });
}
