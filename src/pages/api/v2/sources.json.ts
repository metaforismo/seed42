import { API_V2, sourcesJson, jsonResponse } from '../../../lib/api-v2';

export function GET() {
  return jsonResponse({ api_version: API_V2, sources: sourcesJson() }, true);
}
