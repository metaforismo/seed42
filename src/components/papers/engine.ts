/**
 * The search and filter engine for /papers. Pure functions over the positional rows of
 * /api/v2/search.json, so it runs the same for 2,000 papers and for 100,000.
 *
 * One pass over the rows does everything: it decides which rows match, and, for the facet counts,
 * which rows would match if one filter at a time were lifted. That is how each facet shows the
 * count you would get by choosing it, with every other filter still applied.
 */
import type { SearchRow } from '../../lib/papers';
import { journalKey } from '../../lib/journals';
import { plainTitle } from './row';

export const PAGE_SIZE = 50;

export type SortId = 'ranked' | 'relevance' | 'newest' | 'cited';
export interface State {
  q: string;
  signal: string;
  status: string;
  source: string;
  decade: string;
  /** One journal, matched exactly on its canonical name. Not a fixed list: any name a link passes works. */
  journal: string;
  /** Only papers with a Seed42 case. */
  kase: boolean;
  /** Only papers where a source says the anomaly changes a reported outcome. */
  impact: boolean;
  /** Only papers with no case yet whose best live flag can be rerun from public files: ready to reproduce. */
  checkable: boolean;
  /** '' means the default for the situation: relevance while searching, otherwise ranked. */
  sort: SortId | '';
  page: number;
}
export const emptyState = (): State => ({ q: '', signal: '', status: '', source: '', decade: '', journal: '', kase: false, impact: false, checkable: false, sort: '', page: 1 });

export const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Same rule as normDoi in src/lib/papers.ts. */
export const normDoi = (s: string) =>
  s
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:/i, '')
    .toLowerCase();
export const looksLikeDoi = (s: string) => /^10\.\d{4,9}\/\S+$/.test(normDoi(s));

export const decadeOf = (year: number | null) => (year == null ? '' : year < 2000 ? 'pre-2000' : String(Math.floor(year / 10) * 10));

export interface Entry {
  row: SearchRow;
  /** Position in the file: the registry's own ranking. */
  i: number;
  title: string;
  hay: string;
  decade: string;
}

export function buildIndex(rows: SearchRow[]): Entry[] {
  return rows.map((row, i) => {
    const title = norm(plainTitle(row[2]));
    return { row, i, title, hay: `${title} ${norm(row[3])} ${row[1]} ${norm(row[8] ?? '')}`, decade: decadeOf(row[4]) };
  });
}

export const effectiveSort = (s: State): SortId => (s.sort && (s.sort !== 'relevance' || s.q.trim()) ? s.sort : s.q.trim() ? 'relevance' : 'ranked');

export type Facets = {
  signal: Record<string, number>;
  status: Record<string, number>;
  source: Record<string, number>;
  decade: Record<string, number>;
  kase: number;
  impact: number;
  checkable: number;
};

export interface Result {
  hits: Entry[];
  facets: Facets;
}

const TEXT = 1,
  SIGNAL = 2,
  STATUS = 4,
  SOURCE = 8,
  DECADE = 16,
  CASE = 32,
  IMPACT = 64,
  CHECKABLE = 128,
  JOURNAL = 256;

/** Ready to reproduce: no Seed42 case yet, and a live flag that can be rerun from public files. */
const readyToReproduce = (r: SearchRow) => r[12] === 'yes' && !r[8];

export function run(entries: Entry[], s: State): Result {
  const q = norm(s.q).trim();
  const words = q.split(/\s+/).filter(Boolean);
  const doi = looksLikeDoi(s.q) ? normDoi(s.q) : '';
  const facets: Facets = { signal: {}, status: {}, source: {}, decade: {}, kase: 0, impact: 0, checkable: 0 };
  const hits: Entry[] = [];
  const wantJournal = s.journal ? journalKey(s.journal) : '';
  const bump = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1);

  for (const e of entries) {
    const r = e.row;
    let fail = 0;
    if (words.length && !(doi ? e.row[1].startsWith(doi) : words.every((w) => e.hay.includes(w)))) fail |= TEXT;
    if (s.signal && !r[7].includes(s.signal as never)) fail |= SIGNAL;
    if (s.status && r[6] !== s.status) fail |= STATUS;
    if (s.source && !r[9].includes(s.source)) fail |= SOURCE;
    if (s.decade && e.decade !== s.decade) fail |= DECADE;
    if (s.kase && !r[8]) fail |= CASE;
    if (s.impact && r[10] !== 'changes-outcome') fail |= IMPACT;
    if (s.checkable && !readyToReproduce(r)) fail |= CHECKABLE;
    if (wantJournal && journalKey(r[3]) !== wantJournal) fail |= JOURNAL;

    // A row counts towards a facet when nothing fails except possibly that facet's own filter.
    if (fail & TEXT) continue;
    const only = fail & (fail - 1) ? -1 : fail; // 0: nothing fails, -1: more than one fails
    if (only === -1) continue;
    if (only === 0 || only === SIGNAL) for (const x of r[7]) bump(facets.signal, x);
    if (only === 0 || only === STATUS) bump(facets.status, r[6]);
    if (only === 0 || only === SOURCE) for (const x of r[9]) bump(facets.source, x);
    if (only === 0 || only === DECADE) if (e.decade) bump(facets.decade, e.decade);
    if ((only === 0 || only === CASE) && r[8]) facets.kase++;
    if ((only === 0 || only === IMPACT) && r[10] === 'changes-outcome') facets.impact++;
    if ((only === 0 || only === CHECKABLE) && readyToReproduce(r)) facets.checkable++;
    if (only === 0) hits.push(e);
  }

  const sort = effectiveSort(s);
  if (sort === 'relevance') {
    const score = new Map<Entry, number>();
    for (const e of hits) {
      let n = 0;
      if (doi && e.row[1] === doi) n += 100;
      if (e.title.includes(q)) n += 10;
      for (const w of words) n += e.title.startsWith(w) || e.title.includes(` ${w}`) ? 3 : e.title.includes(w) ? 2 : 1;
      if (e.row[8]) n += 2;
      score.set(e, n);
    }
    hits.sort((a, b) => score.get(b)! - score.get(a)! || a.i - b.i);
  } else if (sort === 'newest') {
    hits.sort((a, b) => (a.row[11] < b.row[11] ? 1 : a.row[11] > b.row[11] ? -1 : a.i - b.i));
  } else if (sort === 'cited') {
    hits.sort((a, b) => (b.row[5] ?? -1) - (a.row[5] ?? -1) || a.i - b.i);
  }
  return { hits, facets };
}

export const isFiltered = (s: State) => !!(s.q.trim() || s.signal || s.status || s.source || s.decade || s.journal || s.kase || s.impact || s.checkable);

/** The URL query for a state; defaults are left out so shared links stay short. */
export function toQuery(s: State): string {
  const p = new URLSearchParams();
  if (s.q.trim()) p.set('q', s.q.trim());
  if (s.signal) p.set('signal', s.signal);
  if (s.status) p.set('status', s.status);
  if (s.source) p.set('source', s.source);
  if (s.decade) p.set('decade', s.decade);
  if (s.journal) p.set('journal', s.journal);
  if (s.kase) p.set('case', '1');
  if (s.impact) p.set('impact', '1');
  if (s.checkable) p.set('checkable', '1');
  if (s.sort) p.set('sort', s.sort);
  if (s.page > 1) p.set('page', String(s.page));
  const out = p.toString();
  return out ? `?${out}` : '';
}

/** Read a state from a URL query. Values the page does not offer are ignored (`allowed` lists them per key). */
export function fromQuery(search: string, allowed: Partial<Record<'signal' | 'status' | 'source' | 'decade' | 'sort', string[]>>): State {
  const p = new URLSearchParams(search);
  const s = emptyState();
  const pick = (k: 'signal' | 'status' | 'source' | 'decade' | 'sort') => {
    const v = p.get(k) ?? '';
    return allowed[k]?.includes(v) ? v : '';
  };
  s.q = (p.get('q') ?? '').slice(0, 200);
  s.signal = pick('signal');
  s.status = pick('status');
  s.source = pick('source');
  s.decade = pick('decade');
  s.sort = pick('sort') as State['sort'];
  s.journal = (p.get('journal') ?? '').trim().slice(0, 160);
  s.kase = p.get('case') === '1';
  s.impact = p.get('impact') === '1';
  s.checkable = p.get('checkable') === '1';
  s.page = Math.max(1, Math.floor(Number(p.get('page'))) || 1);
  return s;
}
