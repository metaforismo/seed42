import { getCollection } from 'astro:content';
import { SIGNALS, SITE, STATUSES } from '../lib/taxonomy';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** RSS 2.0: one item per status change across all cases, newest first. */
export async function GET() {
  const cases = await getCollection('cases');
  const items = cases
    .flatMap((c) =>
      c.data.history.map((h, i) => ({
        id: c.id.toUpperCase(),
        link: `${SITE.url}/cases/${c.id}/`,
        guid: `${SITE.url}/cases/${c.id}#h${i}`,
        date: h.date,
        title: `${c.id.toUpperCase()} ${STATUSES[h.status].label}: ${c.data.paper.journal} ${c.data.paper.year}`,
        text: `${h.note} Case: ${c.data.headline}`,
        categories: [STATUSES[h.status].label, ...c.data.signals.map((s) => SIGNALS[s].label)],
      })),
    )
    .sort((a, b) => b.date.valueOf() - a.date.valueOf())
    .slice(0, 100);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${esc(SITE.name)}: registry updates</title>
<link>${SITE.url}</link>
<atom:link href="${SITE.url}/feed.xml" rel="self" type="application/rss+xml"/>
<description>${esc(SITE.tagline)}. Every status change, newest first.</description>
<language>en</language>
${items
  .map(
    (i) => `<item>
<title>${esc(i.title)}</title>
<link>${i.link}</link>
<guid isPermaLink="false">${i.guid}</guid>
<pubDate>${i.date.toUTCString()}</pubDate>
${i.categories.map((cat) => `<category>${esc(cat)}</category>`).join('\n')}
<description>${esc(i.text)}</description>
</item>`,
  )
  .join('\n')}
</channel>
</rss>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } });
}
