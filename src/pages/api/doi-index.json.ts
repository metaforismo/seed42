import { doiIndexJson, json } from '../../lib/registry';

/** Normalised DOI → case. Check here before submitting, so the same paper is not filed twice. */
export async function GET() {
  return json(await doiIndexJson());
}
