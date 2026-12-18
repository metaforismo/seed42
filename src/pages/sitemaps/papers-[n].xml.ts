import type { GetStaticPaths } from 'astro';
import { paperChunks, urlset } from '../../lib/sitemap';

export const getStaticPaths = (async () => (await paperChunks()).map((urls, i) => ({ params: { n: String(i + 1) }, props: { urls } }))) satisfies GetStaticPaths;

export function GET({ props }: { props: { urls: string[] } }) {
  return urlset(props.urls);
}
