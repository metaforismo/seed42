import type { GetStaticPaths } from 'astro';
import { API_V2, paperJson, jsonResponse } from '../../../../lib/api-v2';
import { getPapers, type Paper } from '../../../../lib/papers';

export const getStaticPaths = (async () => (await getPapers()).map((p) => ({ params: { slug: p.slug }, props: { p } }))) satisfies GetStaticPaths;

export function GET({ props }: { props: { p: Paper } }) {
  return jsonResponse({ api_version: API_V2, ...paperJson(props.p) }, true);
}
