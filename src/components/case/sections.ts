/**
 * The case body is Markdown written section by section ("What was found", "What would explain it innocently",
 * "Notes"…). The page wants them in its own order, under its own headings, so the rendered HTML is split at
 * each h2 and sorted into three piles:
 *
 *   found     what was seen and why it matters; the first heading becomes the page's own "What was found"
 *   innocent  the case-specific innocent explanation, shown in the pencil box
 *   notes     everything else (what happened, notes, next steps), shown under "Where it stands"
 *
 * Headings of the second and later sections drop to h3, since the page owns the h2s.
 */
export interface BodySections {
  found: string;
  innocent: string;
  notes: string;
}

const FOUND = /^(what was found|why it matters|which paper|why it.s here)\b/i;
const INNOCENT = /explain/i;

export function splitBody(html: string | undefined): BodySections {
  const out: BodySections = { found: '', innocent: '', notes: '' };
  if (!html) return out;
  let seenFound = false;
  for (const part of html.split(/(?=<h2[\s>])/)) {
    const m = part.match(/^<h2[^>]*>([\s\S]*?)<\/h2>/);
    if (!m) {
      out.found += part;
      continue;
    }
    const title = m[1].replace(/<[^>]+>/g, '').trim();
    const rest = part.slice(m[0].length);
    if (INNOCENT.test(title)) {
      out.innocent += rest;
    } else if (FOUND.test(title)) {
      // The first "found" heading is replaced by the page's own h2; later ones become h3.
      out.found += seenFound ? part.replace(/<h2/, '<h3').replace(/<\/h2>/, '</h3>') : rest;
      seenFound = true;
    } else {
      out.notes += part.replace(/<h2/, '<h3').replace(/<\/h2>/, '</h3>');
    }
  }
  return out;
}
