/**
 * Filtering, counting and URL state for the work queue (/queue). Pure: used by the browser script, with the item
 * shape of /api/v2/queue.json (queue() in src/lib/api-v2.ts). The order of items is the API's ranking and is kept.
 */

export const PAGE_SIZE = 25;

export interface QueueFlag {
  id: string;
  source: string;
  url: string;
  signals: string[];
  headline: string;
  headline_is_quote: boolean;
  rule: string | null;
  where: string | null;
  checkable: string | null;
}

export interface QueueItem {
  doi: string;
  slug: string;
  title: string;
  journal: string | null;
  year: number | null;
  signals: string[];
  impact: string | null;
  citations: number | null;
  checkable: string | null;
  flags: QueueFlag[];
  claim: string;
}

export interface QueueState {
  q: string;
  signal: string;
  checkable: '' | 'yes' | 'partly';
  impact: boolean;
  page: number;
}

export const emptyState = (): QueueState => ({ q: '', signal: '', checkable: '', impact: false, page: 1 });
export const isFiltered = (s: QueueState) => !!(s.q.trim() || s.signal || s.checkable || s.impact);

export function fromQuery(search: string): QueueState {
  const p = new URLSearchParams(search);
  const c = p.get('checkable');
  const page = Number(p.get('page'));
  return {
    q: p.get('q') ?? '',
    signal: p.get('signal') ?? '',
    checkable: c === 'yes' || c === 'partly' ? c : '',
    impact: p.get('impact') === '1',
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

export function toQuery(s: QueueState, base: string): string {
  const url = new URL(base);
  const p = url.searchParams;
  const set = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
  set('q', s.q.trim());
  set('signal', s.signal);
  set('checkable', s.checkable);
  set('impact', s.impact ? '1' : '');
  set('page', s.page > 1 ? String(s.page) : '');
  return url.toString();
}

/** Lowercased text an item can be found by: title, journal, DOI, flag ids, headlines, where and rule. */
export function haystack(it: QueueItem): string {
  return [it.title, it.journal ?? '', it.doi, ...it.flags.flatMap((f) => [f.id, f.headline, f.where ?? '', f.rule ?? ''])]
    .join(' \u0001 ')
    .toLowerCase();
}

export interface Indexed {
  item: QueueItem;
  rank: number;
  text: string;
}
export const buildIndex = (items: QueueItem[]): Indexed[] => items.map((item, i) => ({ item, rank: i + 1, text: haystack(item) }));

type Facet = 'q' | 'signal' | 'checkable' | 'impact';
function matches(x: Indexed, s: QueueState, skip?: Facet) {
  if (skip !== 'q') {
    const terms = s.q.toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.some((t) => !x.text.includes(t))) return false;
  }
  if (skip !== 'signal' && s.signal && !x.item.signals.includes(s.signal)) return false;
  if (skip !== 'checkable' && s.checkable && x.item.checkable !== s.checkable) return false;
  if (skip !== 'impact' && s.impact && x.item.impact !== 'changes-outcome') return false;
  return true;
}

export function run(index: Indexed[], s: QueueState) {
  const hits = index.filter((x) => matches(x, s));
  const pages = Math.max(1, Math.ceil(hits.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, s.page), pages);
  // Facet counts: each facet counted with every other filter applied, so the numbers say what choosing it would give.
  const bySignal: Record<string, number> = {};
  for (const x of index) if (matches(x, s, 'signal')) for (const id of x.item.signals) bySignal[id] = (bySignal[id] ?? 0) + 1;
  const byCheckable: Record<string, number> = { yes: 0, partly: 0 };
  for (const x of index) if (matches(x, s, 'checkable') && x.item.checkable && x.item.checkable in byCheckable) byCheckable[x.item.checkable]++;
  const impact = index.filter((x) => matches(x, s, 'impact') && x.item.impact === 'changes-outcome').length;
  return {
    total: hits.length,
    page,
    pages,
    rows: hits.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    bySignal,
    byCheckable,
    impact,
  };
}

export const fmtInt = (n: number) => n.toLocaleString('en-GB');
