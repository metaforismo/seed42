import { casesJson, json } from '../../lib/registry';
export async function GET() {
  return json(await casesJson());
}
