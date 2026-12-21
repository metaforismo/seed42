import { V2 } from '../../../lib/api-v2';
import { getFeedEntries } from '../../../lib/stats';
import { SITE } from '../../../lib/taxonomy';

/** JSON Feed 1.1: latest 100 case history entries and rechecks, newest first. */
export async function GET() {
  const entries = await getFeedEntries(100);
  const feed = {
    version: 'https://jsonfeed.org/version/1.1',
    title: `${SITE.name}: registry updates`,
    home_page_url: SITE.url,
    feed_url: `${V2}/feed.json`,
    description: `${SITE.tagline}. Every case status change and flag recheck, newest first.`,
    language: 'en',
    items: entries.map((e) => ({
      id: e.id,
      url: e.url,
      title: e.title,
      content_text: e.content_text,
      date_published: e.date_published,
      tags: e.tags,
    })),
  };
  return new Response(JSON.stringify(feed, null, 2), {
    headers: { 'Content-Type': 'application/feed+json; charset=utf-8' },
  });
}
