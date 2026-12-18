import { pageUrls, urlset } from '../../lib/sitemap';

export async function GET() {
  return urlset(await pageUrls());
}
