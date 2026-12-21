/**
 * The paper index: one record per DOI, merging everything the registry
 * knows about a paper. Two kinds of report feed it:
 *
 *   case  a Seed42 case (src/content/cases): reproduced or curated by us;
 *   flag     an external flag (src/data/flags): reported by another project,
 *            not rerun by us. Once written up (src/data/editorial) its headline
 *            and details are ours, restating the source; the source's own
 *            headline is kept as sourceHeadline. Before that, it is the quote.
 *   recheck  an independent rerun of a flag that did not hold, or held only
 *            in part (src/data/rechecks.json). Our words.
 *
 * Pages, the API and the validator all read papers through getPapers(), so
 * the merge rules live in one place. Everything here runs at build time.
 */
import { createHash } from 'node:crypto';
import { getCollection, type CollectionEntry } from 'astro:content';
import { getFlags, getNotices, getRechecks, getWriteups, FLAG_SOURCES, NOTICE_SOURCES, type Flag, type Writeup } from './flags';
import { canonicalJournal } from './journals';
import type { SignalId, StatusId } from './taxonomy';

export const normDoi = (doi: string) =>
  doi
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:/i, '')
    .toLowerCase();

/** sha256 of the normalised DOI, as hex. The first two characters pick the lookup shard. */
export const doiHash = (doi: string) => createHash('sha256').update(normDoi(doi)).digest('hex');
export const shardOf = (doi: string) => doiHash(doi).slice(0, 2);

export type Impact = 'changes-outcome' | 'undermines-figure';

export interface Report {
  kind: 'case' | 'flag' | 'recheck';
  /** "seed42" for cases, otherwise the flag source id. */
  source: string;
  sourceLabel: string;
  /** "S42-0001" or "audit-science:9407". */
  id: string;
  /** Our case page, or the source's own page for a flag. */
  url: string;
  signals: SignalId[];
  headline: string;
  /** true when headline is the source's words (a flag not yet written up), false when it is ours. */
  quoted: boolean;
  /** For a written-up flag: the source's own headline, verbatim, shown as a quote. */
  sourceHeadline?: string;
  /** For a flag: our write-up of the source's report, in the registry's format. */
  writeup?: Omit<Writeup, 'headline' | 'signals' | 'by' | 'source_sha'>;
  /** ISO day the report was made public. */
  reported: string;
  /** For rechecks: the outcome, and the flags it reran. */
  result?: 'not-reproduced' | 'partly-reproduced';
  flags?: string[];
  /** For cases: the case's status. */
  status?: StatusId;
  /** For a case that involves this paper as a secondary DOI. */
  role?: 'earlier-source' | 'also-affected' | 'notice' | 'other';
  impact?: Impact;
  /** The source's own severity word, verbatim. */
  severity?: string;
  pubpeer?: string;
  /** The source stopped listing this report on this day. */
  gone?: string;
}

export interface Paper {
  doi: string;
  slug: string;
  /** Site path, with trailing slash. */
  path: string;
  title: string;
  journal?: string;
  year?: number;
  citations?: number;
  pmcid?: string;
  /** Where the paper stands: the case status if there is a case, else derived from notices. */
  status: StatusId;
  signals: SignalId[];
  /** The Seed42 case whose primary paper this is. */
  case?: { id: string; status: StatusId; headline: string; path: string };
  /** Cases first, then rechecks, then flags; newest first within each kind. */
  reports: Report[];
  notices: { retracted: boolean; corrected: boolean; concern: boolean };
  /** Dated journal notices from notice sources (Retraction Watch), oldest first. */
  journalNotices: { type: 'retraction' | 'concern' | 'correction' | 'reinstatement'; date: string; url: string | null; source: string; sourceLabel: string }[];
  /** The strongest impact any source assigns. */
  impact?: Impact;
  firstReported: string;
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const caseId = (c: CollectionEntry<'cases'>) => c.id.toUpperCase();

function slugFor(doi: string, taken: Set<string>): string {
  let s = doi.replace(/[^a-z0-9._-]/g, '-');
  if (taken.has(s)) s = `${s}-${doiHash(doi).slice(0, 6)}`;
  taken.add(s);
  return s;
}

let cache: Promise<Paper[]> | undefined;

/** Must match scripts/editorial/merge.mjs. */
const sourceSha = (headline: string) => createHash('sha256').update(headline).digest('hex').slice(0, 12);
/** Flag ids whose write-up predates the source's current report; filled by getPapers(). */
export const staleWriteups: string[] = [];

/** Every paper in the registry, sorted: papers with a case first, then by impact and citations. */
export function getPapers(): Promise<Paper[]> {
  return (cache ??= build());
}

async function build(): Promise<Paper[]> {
  const cases = await getCollection('cases');
  const rechecks = getRechecks();
  const flags = getFlags();
  type Draft = Omit<Paper, 'slug' | 'path' | 'status' | 'signals' | 'firstReported'>;
  const byDoi = new Map<string, Draft>();
  const draft = (doi: string, meta: Partial<Draft>): Draft => {
    let p = byDoi.get(doi);
    if (!p) {
      p = { doi, title: meta.title ?? doi, reports: [], notices: { retracted: false, corrected: false, concern: false }, journalNotices: [] };
      byDoi.set(doi, p);
    }
    // Case metadata wins over imported metadata; fill gaps from either.
    for (const k of ['title', 'journal', 'year', 'pmcid'] as const) {
      if (meta[k] !== undefined && (p[k] === undefined || p[k] === doi)) (p as any)[k] = meta[k];
    }
    if (meta.citations !== undefined) p.citations = Math.max(p.citations ?? 0, meta.citations);
    return p;
  };

  for (const c of cases) {
    const d = c.data;
    const id = caseId(c);
    const path = `/cases/${c.id}/`;
    const base = {
      kind: 'case' as const,
      source: 'seed42',
      sourceLabel: 'Seed42',
      id,
      url: path,
      signals: d.signals,
      headline: d.headline,
      quoted: false,
      reported: day(d.reported),
      status: d.status,
    };
    const doi = normDoi(d.paper.doi);
    const p = draft(doi, { title: d.paper.title, journal: d.paper.journal, year: d.paper.year, citations: d.paper.citations?.count });
    p.case = { id, status: d.status, headline: d.headline, path };
    p.reports.push(base);
    if (d.status === 'retracted') p.notices.retracted = true;
    if (d.status === 'corrected') p.notices.corrected = true;
    if (d.status === 'concern') p.notices.concern = true;
    for (const r of d.paper.related ?? []) {
      const rp = draft(normDoi(r.doi), { title: r.title });
      rp.reports.push({ ...base, role: r.relation });
    }
  }

  const writeups = getWriteups();
  for (const f of flags) {
    const p = draft(f.doi, { ...f.paper });
    // A write-up made from an earlier version of the source's report is not shown: the source's
    // current words are, until an editor redoes it (scripts/editorial/prepare.mjs queues it).
    const w = writeups.get(f.id);
    p.reports.push(flagReport(f, w && w.source_sha === sourceSha(f.headline) ? w : undefined));
    if (w && w.source_sha !== sourceSha(f.headline)) staleWriteups.push(f.id);
    p.notices.retracted ||= f.notices.retracted;
    p.notices.corrected ||= f.notices.corrected;
    p.notices.concern ||= f.notices.concern;
  }

  // Journal notices are facts about the paper: they can only add to what cases and flags say.
  for (const n of [...getNotices()].sort((a, b) => a.date.localeCompare(b.date))) {
    const p = byDoi.get(n.doi);
    if (!p) continue; // the importer filters to registry DOIs; a paper may have left since
    p.journalNotices.push({
      type: n.type,
      date: n.date,
      url: n.notice_doi ? `https://doi.org/${n.notice_doi}` : null,
      source: n.source,
      sourceLabel: NOTICE_SOURCES[n.source].label,
    });
    if (n.type === 'retraction') p.notices.retracted = true;
    if (n.type === 'reinstatement') p.notices.retracted = false;
    if (n.type === 'concern') p.notices.concern = true;
    if (n.type === 'correction') p.notices.corrected = true;
  }

  const flagIds = new Set(flags.map((f) => f.id));
  for (const r of rechecks) {
    const doi = normDoi(r.doi);
    const p = byDoi.get(doi);
    if (!p) throw new Error(`rechecks ${r.id}: ${doi} is not in the paper index`);
    for (const f of r.flags) if (!flagIds.has(f)) throw new Error(`rechecks ${r.id}: unknown flag ${f}`);
    p.reports.push({
      kind: 'recheck',
      source: 'seed42',
      sourceLabel: 'Seed42',
      id: r.id,
      url: r.url,
      signals: [...new Set(p.reports.filter((x) => x.kind === 'flag' && r.flags.includes(x.id)).flatMap((x) => x.signals))],
      headline: r.note,
      quoted: false,
      reported: r.date,
      result: r.result,
      flags: r.flags,
    });
  }

  const taken = new Set<string>();
  const papers: Paper[] = [...byDoi.values()]
    .sort((a, b) => a.doi.localeCompare(b.doi))
    .map((p) => {
      const order = { case: 0, recheck: 1, flag: 2 };
      p.reports.sort((a, b) => order[a.kind] - order[b.kind] || b.reported.localeCompare(a.reported));
      const live = p.reports.filter((r) => !r.gone);
      const signals = [...new Set((live.length ? live : p.reports).flatMap((r) => r.signals))];
      const impact = p.reports.some((r) => r.impact === 'changes-outcome')
        ? 'changes-outcome'
        : p.reports.some((r) => r.impact === 'undermines-figure')
          ? 'undermines-figure'
          : undefined;
      const status: StatusId =
        p.case?.status ?? (p.notices.retracted ? 'retracted' : p.notices.concern ? 'concern' : live.length ? 'flagged' : 'withdrawn');
      const slug = slugFor(p.doi, taken);
      return {
        ...p,
        slug,
        path: `/papers/${slug}/`,
        status,
        signals,
        impact,
        firstReported: p.reports.map((r) => r.reported).sort()[0],
      };
    });

  const rank = (p: Paper) => (p.case ? 0 : 1) * 10 + (p.impact === 'changes-outcome' ? 0 : p.impact ? 1 : 2);
  return papers.sort((a, b) => rank(a) - rank(b) || (b.citations ?? 0) - (a.citations ?? 0) || a.doi.localeCompare(b.doi));
}

function flagReport(f: Flag, w?: Writeup): Report {
  const { headline, signals, by: _by, source_sha: _sha, ...writeup } = w ?? ({} as Partial<Writeup>);
  return {
    kind: 'flag',
    source: f.source,
    sourceLabel: FLAG_SOURCES[f.source]?.label ?? f.source,
    id: f.id,
    url: f.url,
    signals: signals ?? [f.signal],
    headline: headline ?? f.headline,
    quoted: w ? false : !f.headline_generated,
    ...(w && { sourceHeadline: f.headline_generated ? undefined : f.headline, writeup: writeup as Report['writeup'] }),
    reported: f.reported,
    impact: f.impact,
    severity: f.severity,
    pubpeer: f.pubpeer,
    gone: f.gone,
  };
}

let byDoiCache: Promise<Map<string, Paper>> | undefined;
let byCaseIdCache: Promise<Map<string, Paper>> | undefined;

function getByDoiMap(): Promise<Map<string, Paper>> {
  return (byDoiCache ??= getPapers().then((papers) => new Map(papers.map((p) => [p.doi, p]))));
}

function getByCaseIdMap(): Promise<Map<string, Paper>> {
  return (byCaseIdCache ??= getPapers().then((papers) => {
    const map = new Map<string, Paper>();
    for (const p of papers) {
      if (p.case?.id) map.set(p.case.id.toUpperCase(), p);
    }
    return map;
  }));
}

/** Look up one paper by DOI (any form: bare, doi:, https://doi.org/…). */
export async function getPaper(doi: string): Promise<Paper | undefined> {
  return (await getByDoiMap()).get(normDoi(doi));
}

/** Look up one paper by Seed42 case ID (e.g. "S42-0001" or "s42-0001"). */
export async function getPaperByCaseId(caseId: string): Promise<Paper | undefined> {
  return (await getByCaseIdMap()).get(caseId.trim().toUpperCase());
}

export type Checkable = 'yes' | 'partly' | 'no' | null;
export const CHECKABLE_RANK = { yes: 0, partly: 1, null: 2, no: 3 } as const;

/** The most reproducible live flag on a paper: yes, partly, no, or null when none is written up. */
export function checkableOf(p: Paper): Checkable {
  const vals = p.reports.filter((r) => r.kind === 'flag' && !r.gone).map((r) => r.writeup?.checkable ?? null);
  return (
    vals.sort(
      (a, b) =>
        CHECKABLE_RANK[String(a) as keyof typeof CHECKABLE_RANK] -
        CHECKABLE_RANK[String(b) as keyof typeof CHECKABLE_RANK],
    )[0] ?? null
  );
}

/** Canonical journal name for a paper, or empty string when missing. */
export function canonicalJournalOf(p: Paper): string {
  return p.journal ? canonicalJournal(p.journal) : '';
}

/**
 * The compact search index the /papers page loads in the browser.
 * Positional rows keep it small: 2,000 papers ≈ 90 KB gzipped.
 * Field order is part of the contract; append new fields at the end.
 */
export const SEARCH_FIELDS = ['slug', 'doi', 'title', 'journal', 'year', 'citations', 'status', 'signals', 'case', 'sources', 'impact', 'reported', 'checkable', 'corrected'] as const;
export type SearchRow = [
  slug: string,
  doi: string,
  title: string,
  journal: string,
  year: number | null,
  citations: number | null,
  status: StatusId,
  signals: SignalId[],
  caseId: string | null,
  sources: string[],
  impact: Impact | null,
  reported: string,
  checkable: Checkable,
  corrected: boolean,
];

export function searchRow(p: Paper): SearchRow {
  return [
    p.slug,
    p.doi,
    p.title,
    canonicalJournalOf(p),
    p.year ?? null,
    p.citations ?? null,
    p.status,
    p.signals,
    p.case?.id ?? null,
    [...new Set(p.reports.map((r) => r.source))],
    p.impact ?? null,
    p.firstReported,
    checkableOf(p),
    p.notices.corrected,
  ];
}
