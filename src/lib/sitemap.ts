/**
 * Sitemaps, split so that no file passes the protocol's 50,000-URL limit:
 * /sitemap.xml is an index of /sitemaps/pages.xml and /sitemaps/papers-N.xml.
 */
import { getCollection } from 'astro:content';
import { getPapers } from './papers';
import { SITE } from './taxonomy';

export const PER_FILE = 40_000;

const STATIC = ['/', '/papers/', '/queue/', '/cases/', '/signals/', '/stats/', '/check/', '/principles/', '/faq/', '/sweeps/', '/submit/', '/agents/', '/brand/'];

export async function pageUrls() {
  const cases = await getCollection('cases');
  return [...STATIC, ...cases.map((c) => `/cases/${c.id}/`)].map((p) => `${SITE.url}${p}`);
}

export async function paperChunks() {
  const urls = (await getPapers()).map((p) => `${SITE.url}${p.path}`);
  const out: string[][] = [];
  for (let i = 0; i < urls.length; i += PER_FILE) out.push(urls.slice(i, i + PER_FILE));
  return out.length ? out : [[]];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export const urlset = (urls: string[]) =>
  new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `<url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  );
