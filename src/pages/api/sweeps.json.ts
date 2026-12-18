import { sweepsJson, json } from '../../lib/registry';
export async function GET() {
  return json(await sweepsJson());
}
