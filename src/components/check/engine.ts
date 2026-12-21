/**
 * The bibliography check without the page: hash, fetch lookup shards, sort, and write the two exports.
 * Only the two-character shard names ever leave the browser.
 */
import { extractDois, groupByShard, type ExtractedDoi } from '../../lib/doi-extract';

/** The fields of a lookup-shard entry this page reads (paperSummary in src/lib/api-v2.ts). */
export interface Summary {
  slug: string;
  title: string;
  journal: string | null;
  year: number | null;
  status: string;
  signals: string[];
  case: string | null;
  sources: string[];
  reports: number;
  retracted: boolean;
}

export interface Row extends ExtractedDoi {
  /** undefined: its shard could not be loaded, so nothing is known either way. */
  hit: Summary | null | undefined;
}

const CONCURRENCY = 6;
const cache = new Map<string, Promise<Record<string, Summary>>>();

export async function shardOf(doi: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(doi));
  return new Uint8Array(digest)[0].toString(16).padStart(2, '0');
}

function loadShard(xx: string) {
  let p = cache.get(xx);
  if (!p) {
    p = (async () => {
      const r = await fetch(`/api/v2/lookup/${xx}.json`, { signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Error(`lookup ${r.status}`);
      return ((await r.json()) as { papers: Record<string, Summary> }).papers;
    })();
    cache.set(xx, p);
    p.catch(() => cache.delete(xx));
  }
  return p;
}

export async function check(
  found: ExtractedDoi[],
  onProgress: (done: number, total: number) => void,
): Promise<Row[]> {
  const keys = new Map(await Promise.all(found.map(async (f) => [f.doi, await shardOf(f.doi)] as const)));
  const groups = groupByShard(
    found.map((f) => f.doi),
    (doi) => keys.get(doi)!,
  );
  const queue = [...groups.keys()];
  const total = queue.length;
  const tables = new Map<string, Record<string, Summary>>();
  let next = 0;
  let done = 0;
  onProgress(0, total);
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, total) }, async () => {
      while (next < total) {
        const xx = queue[next++];
        try {
          tables.set(xx, await loadShard(xx));
        } catch {
          /* its DOIs are reported as not checked */
        }
        onProgress(++done, total);
      }
    }),
  );
  return found.map((f) => {
    const table = tables.get(keys.get(f.doi)!);
    const hit = table && (Object.prototype.hasOwnProperty.call(table, f.doi) ? table[f.doi] : null);
    return { ...f, hit };
  });
}

export const isRetracted = (s: Summary) => s.retracted || s.status === 'retracted';

/** Retracted first, then papers with a Seed42 case, then the rest. Order of appearance breaks ties. */
export function sortListed(rows: (Row & { hit: Summary })[]) {
  const rank = (s: Summary) => (isRetracted(s) ? 0 : s.case ? 1 : 2);
  return [...rows].sort((a, b) => rank(a.hit) - rank(b.hit));
}

/** A flag nobody at Seed42 has rerun, and that still stands. */
export const canReproduce = (s: Summary) =>
  !s.case && !isRetracted(s) && s.status !== 'withdrawn' && s.sources.some((x) => x !== 'seed42');

/**
 * BibTeX and RIS entries that carry no DOI, named by key or title. They cannot be looked up, and a reader must not
 * mistake them for checked. Free text has no entry boundaries, so nothing is reported for it.
 */
export function entriesWithoutDoi(text: string): string[] {
  const out: string[] = [];
  const entry = /^[ \t]*@(\w+)[ \t]*\{\s*([^,\s{}]*)/gm;
  for (let m = entry.exec(text); m; m = entry.exec(text)) {
    if (/^(comment|string|preamble)$/i.test(m[1])) continue;
    let end = text.indexOf('{', m.index) + 1;
    for (let depth = 1; end < text.length && depth; end++) {
      if (text[end] === '{') depth++;
      else if (text[end] === '}') depth--;
    }
    if (!extractDois(text.slice(m.index, end)).length) out.push(m[2] || 'entry without a key');
  }
  for (const chunk of text.split(/^ER {2}-.*$/m)) {
    // A record starts at its TY line; anything above it belongs to something else.
    const start = chunk.search(/^TY {2}-/m);
    const record = start < 0 ? '' : chunk.slice(start);
    if (record && !extractDois(record).length)
      out.push(record.match(/^(?:TI|T1) {2}- *(.+)$/m)?.[1].trim() ?? 'record without a title');
  }
  return out;
}

export interface Dict {
  statuses: Record<string, { label: string; explain: string }>;
  signals: Record<string, string>;
  site: string;
}

/* A leading =, +, - or @ would run as a formula in a spreadsheet. Titles come from outside sources. */
function csvCell(v: string) {
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Row[], dict: Dict): string {
  const head = ['doi', 'listed', 'status', 'case', 'signals', 'title', 'journal', 'year', 'url'];
  const lines = rows.map((r) => {
    const h = r.hit;
    return [
      r.doi,
      h ? 'yes' : h === null ? 'no' : 'not checked',
      h?.status ?? '',
      h?.case ?? '',
      h?.signals.join(' ') ?? '',
      h?.title ?? '',
      h?.journal ?? '',
      h?.year ? String(h.year) : '',
      h ? `${dict.site}/papers/${h.slug}/` : '',
    ]
      .map(csvCell)
      .join(',');
  });
  return [head.join(','), ...lines].join('\r\n') + '\r\n';
}

const md = (s: string) => s.replace(/\s+/g, ' ').replace(/[\\`*_[\]<>|]/g, '\\$&');

export function toMarkdown(rows: Row[], dict: Dict, noDoi: string[] = []): string {
  const listed = sortListed(rows.filter((r): r is Row & { hit: Summary } => !!r.hit));
  const unlisted = rows.filter((r) => r.hit === null);
  const unchecked = rows.filter((r) => r.hit === undefined);
  const out = [
    '## Seed42 bibliography check',
    '',
    `Checked ${new Date().toISOString().slice(0, 10)}. ${rows.length} DOIs found: ${listed.length} listed, ${unlisted.length} not listed${unchecked.length ? `, ${unchecked.length} not checked` : ''}.`,
    '',
  ];
  if (listed.length) {
    out.push('### Listed in Seed42', '');
    for (const { doi, hit: h } of listed) {
      const bits = [
        dict.statuses[h.status]?.label ?? h.status,
        isRetracted(h) && h.status !== 'retracted' ? 'retraction on record' : '',
        h.case ? `case ${h.case}` : '',
        h.signals.map((s) => dict.signals[s] ?? s).join(', '),
      ].filter(Boolean);
      out.push(`- **${md(bits.join(' · '))}**: [${md(h.title)}](${dict.site}/papers/${h.slug}/) (${md(doi)})`);
    }
    out.push('');
  }
  if (unlisted.length) {
    out.push('### Not listed', '', ...unlisted.map((r) => `- ${md(r.doi)}`), '');
    out.push('Not listed only means nobody Seed42 follows has reported these DOIs. It is not a clean bill of health.', '');
  }
  if (unchecked.length) out.push('### Not checked (the lookup could not be reached)', '', ...unchecked.map((r) => `- ${md(r.doi)}`), '');
  if (noDoi.length) out.push(`### No DOI, so not checked (${noDoi.length})`, '', ...noDoi.map((n) => `- ${md(n)}`), '');
  out.push('An anomaly is not an accusation. References without a DOI were not checked.');
  return out.join('\n') + '\n';
}
