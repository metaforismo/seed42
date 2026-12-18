import type { GetStaticPaths } from 'astro';
import { API_V2, shards, jsonResponse } from '../../../../lib/api-v2';

export const getStaticPaths = (async () => {
  const all = await shards();
  return [...all].map(([shard, papers]) => ({ params: { shard }, props: { papers } }));
}) satisfies GetStaticPaths;

export function GET({ params, props }: { params: { shard: string }; props: { papers: unknown } }) {
  return jsonResponse({ api_version: API_V2, shard: params.shard, papers: props.papers });
}
