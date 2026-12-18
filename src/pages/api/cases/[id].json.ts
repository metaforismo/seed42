import type { GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { casesJson, json } from '../../../lib/registry';

export const getStaticPaths = (async () => {
  const cases = await getCollection('cases');
  return cases.map((c) => ({ params: { id: c.id } }));
}) satisfies GetStaticPaths;

export async function GET({ params }: { params: { id: string } }) {
  const all = await casesJson();
  return json(all.find((c) => c.id === params.id.toUpperCase()));
}
