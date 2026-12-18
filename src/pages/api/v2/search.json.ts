import { API_V2, searchJson, jsonResponse } from '../../../lib/api-v2';
import { getPapers } from '../../../lib/papers';

export async function GET() {
  return jsonResponse({ api_version: API_V2, generated: new Date().toISOString(), ...searchJson(await getPapers()) });
}
