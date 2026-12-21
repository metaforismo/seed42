/**
 * Build-time registry statistics derived from getPapers() and the cases collection.
 * Memoised so stats.json, journals.json, feed.json and /stats share a single pass.
 */
import { getCollection } from 'astro:content';
import { FLAG_SOURCES } from './flags';
import { checkableOf, getPapers, type Paper } from './papers';
import { SIGNAL_IDS, SIGNALS, SITE, STATUS_IDS, STATUSES, type SignalId, type StatusId } from './taxonomy';

export const STATS_CAVEAT =
  'Higher counts for a journal or year reflect which papers have open machine-readable source data and which sweeps scanned them, not a higher underlying rate of anomalies.';

export interface SignalStat {
  id: SignalId;
  label: string;
  short: string;
  total: number;
  cases: number;
  flags_only: number;
  retracted: number;
  concern: number;
  changes_outcome: number;
  checkable_yes: number;
}

export interface StatusStat {
  id: StatusId;
  label: string;
  count: number;
}

export interface YearStat {
  year: number;
  total: number;
  cases: number;
  flags_only: number;
  retracted: number;
  changes_outcome: number;
}

export interface JournalStat {
  journal: string;
  total: number;
  cases: number;
  flags_only: number;
  retracted: number;
  concern: number;
  corrected: number;
  changes_outcome: number;
  citations_total: number;
  top_signal: SignalId | null;
  signals: Record<string, number>;
}

export interface SourceStat {
  id: string;
  label: string;
  papers: number;
  reports: number;
  gone: number;
  written_up: number;
}

export interface ActivityItem {
  date: string;
  kind: 'case' | 'recheck';
  id: string;
  title: string;
  status: StatusId | 'not-reproduced' | 'partly-reproduced';
  summary: string;
  url: string;
}

export interface FeedEntry {
  id: string;
  url: string;
  title: string;
  content_text: string;
  date_published: string;
  tags: string[];
  activity: ActivityItem;
}

export interface RegistryTotals {
  papers: number;
  with_case: number;
  flags_only: number;
  reports: number;
  flags: number;
  flags_written_up: number;
  rechecks: number;
  retracted: number;
  concern: number;
  corrected: number;
  changes_outcome: number;
  checkable_yes: number;
  checkable_partly: number;
  checkable_no: number;
  citations_recorded: number;
  citations_sum: number;
  journals_count: number;
  year_min: number | null;
  year_max: number | null;
}

export interface RegistryStats {
  generated: string;
  caveat: string;
  totals: RegistryTotals;
  by_signal: SignalStat[];
  by_status: StatusStat[];
  by_year: YearStat[];
  undated_papers: number;
  by_journal: JournalStat[];
  top_journals: JournalStat[];
  by_source: SourceStat[];
  recent_activity: ActivityItem[];
}

const JOURNAL_ALIASES: Record<string, string> = {
  'nat commun': 'Nature Communications',
  'cell death dis': 'Cell Death & Disease',
  'redox biol': 'Redox Biology',
  'sci rep': 'Scientific Reports',
  'sci adv': 'Science Advances',
  'nat cell biol': 'Nature Cell Biology',
  'nat med': 'Nature Medicine',
  'nat mater': 'Nature Materials',
  'nat neurosci': 'Nature Neuroscience',
  'nat genet': 'Nature Genetics',
  'nat biotechnol': 'Nature Biotechnology',
  'nat chem': 'Nature Chemistry',
  'nat chem biol': 'Nature Chemical Biology',
  'nat struct mol biol': 'Nature Structural & Molecular Biology',
  'nat microbiol': 'Nature Microbiology',
  'nat energy': 'Nature Energy',
  'commun biol': 'Communications Biology',
  'mol cancer': 'Molecular Cancer',
  'cell rep': 'Cell Reports',
  'j exp med': 'Journal of Experimental Medicine',
  'j exp clin cancer res': 'Journal of Experimental & Clinical Cancer Research',
  'journal of experimental & clinical cancer research : cr': 'Journal of Experimental & Clinical Cancer Research',
  'proc natl acad sci u s a': 'PNAS',
  'proceedings of the national academy of sciences': 'PNAS',
  'plos one': 'PLOS ONE',
  'plos biol': 'PLOS Biology',
  'plos biology': 'PLOS Biology',
  'plos genet': 'PLOS Genetics',
  'plos genetics': 'PLOS Genetics',
  'plos pathog': 'PLOS Pathogens',
  'plos pathogens': 'PLOS Pathogens',
  elife: 'eLife',
};

const normJournal = (journal: string) => {
  const clean = journal.trim().replace(/\s+/g, ' ');
  const key = clean.toLowerCase();
  return JOURNAL_ALIASES[key] ?? clean;
};

let statsCache: Promise<RegistryStats> | undefined;
let feedCache: Promise<FeedEntry[]> | undefined;

const RECHECK_LABEL: Record<'not-reproduced' | 'partly-reproduced', string> = {
  'not-reproduced': 'Not reproduced',
  'partly-reproduced': 'Partly reproduced',
};

const SIGNAL_ORDER = new Map<SignalId, number>(SIGNAL_IDS.map((id, i) => [id, i]));

/** Case history entries and rechecks, newest first, for stats.recent_activity and feed.json. */
export function getFeedEntries(limit?: number): Promise<FeedEntry[]> {
  feedCache ??= buildFeedEntries();
  return limit === undefined ? feedCache : feedCache.then((items) => items.slice(0, limit));
}

async function buildFeedEntries(): Promise<FeedEntry[]> {
  const [cases, papers] = await Promise.all([getCollection('cases'), getPapers()]);
  const out: { sortTs: number; entry: FeedEntry }[] = [];

  for (const c of cases) {
    const id = c.id.toUpperCase();
    const url = `${SITE.url}/cases/${c.id}/`;
    const journalYear = [c.data.paper.journal, c.data.paper.year].filter(Boolean).join(' ');
    c.data.history.forEach((h, i) => {
      const isoDay = h.date.toISOString().slice(0, 10);
      const statusLabel = STATUSES[h.status].label;
      const title = `${id} ${statusLabel}: ${journalYear || c.data.paper.title}`;
      const summary = `${h.note} Case: ${c.data.headline}`;
      out.push({
        sortTs: h.date.valueOf(),
        entry: {
          id: `${url}#h${i}`,
          url,
          title,
          content_text: summary,
          date_published: h.date.toISOString(),
          tags: [h.status, ...c.data.signals],
          activity: {
            date: isoDay,
            kind: 'case',
            id,
            title,
            status: h.status,
            summary: h.note,
            url,
          },
        },
      });
    });
  }

  for (const p of papers) {
    for (const r of p.reports) {
      if (r.kind !== 'recheck') continue;
      const result = r.result ?? 'not-reproduced';
      const label = RECHECK_LABEL[result];
      const title = `${r.id} ${label}: ${p.title}`;
      const dt = new Date(`${r.reported}T00:00:00.000Z`);
      const url = r.url.startsWith('/') ? `${SITE.url}${r.url}` : r.url;
      out.push({
        sortTs: dt.valueOf(),
        entry: {
          id: `${SITE.url}${p.path}#${r.id.toLowerCase()}`,
          url,
          title,
          content_text: r.headline,
          date_published: dt.toISOString(),
          tags: [result, ...r.signals],
          activity: {
            date: r.reported,
            kind: 'recheck',
            id: r.id,
            title,
            status: result,
            summary: r.headline,
            url,
          },
        },
      });
    }
  }

  out.sort((a, b) => b.sortTs - a.sortTs || a.entry.id.localeCompare(b.entry.id));
  return out.map((x) => x.entry);
}

/** Memoised build-time registry statistics. */
export function getStats(): Promise<RegistryStats> {
  return (statsCache ??= buildStats());
}

function emptySourceStat(id: string, label: string): SourceStat {
  return { id, label, papers: 0, reports: 0, gone: 0, written_up: 0 };
}

function accumulateJournal(map: Map<string, JournalStat>, journal: string, p: Paper): void {
  let row = map.get(journal);
  if (!row) {
    row = {
      journal,
      total: 0,
      cases: 0,
      flags_only: 0,
      retracted: 0,
      concern: 0,
      corrected: 0,
      changes_outcome: 0,
      citations_total: 0,
      top_signal: null,
      signals: {},
    };
    map.set(journal, row);
  }
  row.total++;
  if (p.case) row.cases++;
  else row.flags_only++;
  if (p.notices.retracted) row.retracted++;
  if (p.notices.concern) row.concern++;
  if (p.notices.corrected) row.corrected++;
  if (p.impact === 'changes-outcome') row.changes_outcome++;
  if (p.citations !== undefined) row.citations_total += p.citations;
  for (const s of p.signals) {
    row.signals[s] = (row.signals[s] ?? 0) + 1;
  }
}

async function buildStats(): Promise<RegistryStats> {
  const [papers, feedEntries] = await Promise.all([getPapers(), getFeedEntries(15)]);

  const signalMap = new Map<SignalId, SignalStat>(
    SIGNAL_IDS.map((id) => [
      id,
      {
        id,
        label: SIGNALS[id].label,
        short: SIGNALS[id].short,
        total: 0,
        cases: 0,
        flags_only: 0,
        retracted: 0,
        concern: 0,
        changes_outcome: 0,
        checkable_yes: 0,
      },
    ]),
  );

  const statusCounts = new Map<StatusId, number>(STATUS_IDS.map((id) => [id, 0]));
  const yearMap = new Map<number, YearStat>();
  const journalMap = new Map<string, JournalStat>();
  const journalSpellings = new Map<string, Map<string, number>>();
  const sourceMap = new Map<string, SourceStat>([
    ['seed42', emptySourceStat('seed42', 'Seed42')],
    ...Object.values(FLAG_SOURCES).map((s): [string, SourceStat] => [s.id, emptySourceStat(s.id, s.label)]),
  ]);

  let withCase = 0;
  let reportsTotal = 0;
  let flagsTotal = 0;
  let flagsWrittenUp = 0;
  let rechecksTotal = 0;
  let retracted = 0;
  let concern = 0;
  let corrected = 0;
  let changesOutcome = 0;
  let checkableYes = 0;
  let checkablePartly = 0;
  let checkableNo = 0;
  let citationsRecorded = 0;
  let citationsSum = 0;
  let undatedPapers = 0;

  for (const p of papers) {
    const hasCase = Boolean(p.case);
    if (hasCase) withCase++;
    if (p.notices.retracted) retracted++;
    if (p.notices.concern) concern++;
    if (p.notices.corrected) corrected++;
    const isOutcome = p.impact === 'changes-outcome';
    if (isOutcome) changesOutcome++;

    const checkable = checkableOf(p);
    if (checkable === 'yes') checkableYes++;
    else if (checkable === 'partly') checkablePartly++;
    else if (checkable === 'no') checkableNo++;

    if (p.citations !== undefined) {
      citationsRecorded++;
      citationsSum += p.citations;
    }

    statusCounts.set(p.status, (statusCounts.get(p.status) ?? 0) + 1);

    for (const s of p.signals) {
      const st = signalMap.get(s);
      if (!st) continue;
      st.total++;
      if (hasCase) st.cases++;
      else st.flags_only++;
      if (p.notices.retracted) st.retracted++;
      if (p.notices.concern) st.concern++;
      if (isOutcome) st.changes_outcome++;
      if (checkable === 'yes') st.checkable_yes++;
    }

    if (typeof p.year === 'number' && Number.isFinite(p.year)) {
      let y = yearMap.get(p.year);
      if (!y) {
        y = { year: p.year, total: 0, cases: 0, flags_only: 0, retracted: 0, changes_outcome: 0 };
        yearMap.set(p.year, y);
      }
      y.total++;
      if (hasCase) y.cases++;
      else y.flags_only++;
      if (p.notices.retracted) y.retracted++;
      if (isOutcome) y.changes_outcome++;
    } else {
      undatedPapers++;
    }

    if (p.journal) {
      const j = normJournal(p.journal);
      if (j !== '') {
        const key = j.toLowerCase();
        let spellings = journalSpellings.get(key);
        if (!spellings) {
          spellings = new Map<string, number>();
          journalSpellings.set(key, spellings);
        }
        spellings.set(j, (spellings.get(j) ?? 0) + 1);
        accumulateJournal(journalMap, key, p);
      }
    }

    const seenSources = new Set<string>();
    for (const r of p.reports) {
      reportsTotal++;
      if (r.kind === 'flag') {
        flagsTotal++;
        if (r.writeup) flagsWrittenUp++;
      } else if (r.kind === 'recheck') {
        rechecksTotal++;
      }

      let src = sourceMap.get(r.source);
      if (!src) {
        src = emptySourceStat(r.source, r.sourceLabel);
        sourceMap.set(r.source, src);
      }
      src.reports++;
      if (r.gone) src.gone++;
      if (r.kind === 'flag' && r.writeup) src.written_up++;
      if (!seenSources.has(r.source)) {
        seenSources.add(r.source);
        src.papers++;
      }
    }
  }

  const by_signal = [...signalMap.values()].sort(
    (a, b) => b.total - a.total || (SIGNAL_ORDER.get(a.id) ?? 0) - (SIGNAL_ORDER.get(b.id) ?? 0),
  );

  const by_status: StatusStat[] = STATUS_IDS.map((id) => ({
    id,
    label: STATUSES[id].label,
    count: statusCounts.get(id) ?? 0,
  }));

  const by_year = [...yearMap.values()].sort((a, b) => a.year - b.year);

  const by_journal = [...journalMap.entries()]
    .map(([key, j]) => {
      const spellings = journalSpellings.get(key);
      if (spellings && spellings.size > 0) {
        j.journal = [...spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
      }
      const top = Object.entries(j.signals).sort(
        (a, b) => b[1] - a[1] || (SIGNAL_ORDER.get(a[0] as SignalId) ?? 0) - (SIGNAL_ORDER.get(b[0] as SignalId) ?? 0),
      )[0];
      j.top_signal = top ? (top[0] as SignalId) : null;
      return j;
    })
    .sort((a, b) => b.total - a.total || b.citations_total - a.citations_total || a.journal.localeCompare(b.journal));

  return {
    generated: new Date().toISOString(),
    caveat: STATS_CAVEAT,
    totals: {
      papers: papers.length,
      with_case: withCase,
      flags_only: papers.length - withCase,
      reports: reportsTotal,
      flags: flagsTotal,
      flags_written_up: flagsWrittenUp,
      rechecks: rechecksTotal,
      retracted,
      concern,
      corrected,
      changes_outcome: changesOutcome,
      checkable_yes: checkableYes,
      checkable_partly: checkablePartly,
      checkable_no: checkableNo,
      citations_recorded: citationsRecorded,
      citations_sum: citationsSum,
      journals_count: by_journal.length,
      year_min: by_year.length ? by_year[0].year : null,
      year_max: by_year.length ? by_year[by_year.length - 1].year : null,
    },
    by_signal,
    by_status,
    by_year,
    undated_papers: undatedPapers,
    by_journal,
    top_journals: by_journal.slice(0, 30),
    by_source: [...sourceMap.values()],
    recent_activity: feedEntries.map((e) => e.activity),
  };
}
