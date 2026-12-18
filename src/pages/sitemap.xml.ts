import { paperChunks } from '../lib/sitemap';
import { SITE } from '../lib/taxonomy';

export async function GET() {
  const files = ['/sitemaps/pages.xml', ...(await paperChunks()).map((_, i) => `/sitemaps/papers-${i + 1}.xml`)];
  const body = files.map((f) => `<sitemap><loc>${SITE.url}${f}</loc></sitemap>`).join('\n');
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  );
}
