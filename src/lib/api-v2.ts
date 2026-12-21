/**
 * API v2: the paper index (cases + external flags), built to stay static
 * and cheap at 100,000 papers.
 *
 *   /api/v2/index.json           manifest: version, counts, endpoints, how to look up a DOI
 *   /api/v2/lookup/{xx}.json     DOI → summary, sharded by the first two hex chars of sha256(doi)
 *   /api/v2/papers/{slug}.json   one paper, every report about it
 *   /api/v2/papers.jsonl         every paper, one JSON object per line (bulk download)
 *   /api/v2/search.json          compact positional rows for the /papers page
 *   /api/v2/queue.json           flags waiting for a Seed42 reproduction, best first
 *   /api/v2/sources.json         the projects we import flags from
 *
 * Contract: fields are only ever added. Removing or renaming one means /api/v3.
 * v1 (/api/registry.json and friends) covers cases only and stays as it is.
 */
import { SITE, submitUrl } from './taxonomy';
import { FLAG_SOURCES } from './flags';
import { CHECKABLE_RANK, checkableOf, getPapers, shardOf, SEARCH_FIELDS, searchRow, type Paper } from './papers';

export const API_V2 = '2.0';
export const V2 = `${SITE.url}/api/v2`;

export const SHARD_RULE = {
  normalise: 'Trim, drop any https://doi.org/ or doi: prefix, lowercase.',
  hash: 'sha256 of the normalised DOI, UTF-8, hex.',
  shard: 'The first two hex characters of the hash: 00 to ff.',
  url: `${V2}/lookup/{shard}.json`,
  miss: 'If the DOI is not a key in that shard, the registry has nothing on it. Every shard exists, even when empty.',
  examples: {
    shell: `d=$(printf %s "$DOI" | tr 'A-Z' 'a-z'); curl -s ${V2}/lookup/$(printf %s "$d" | shasum -a 256 | cut -c1-2).json | jq --arg d "$d" '.papers[$d]'`,
    python: `import hashlib, json, urllib.request; d = doi.strip().lower(); s = hashlib.sha256(d.encode()).hexdigest()[:2]; json.load(urllib.request.urlopen(f"${V2}/lookup/{s}.json"))["papers"].get(d)`,
    javascript: `const d = doi.trim().toLowerCase(); const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(d)))].map(b => b.toString(16).padStart(2, '0')).join(''); const hit = (await (await fetch(\`${V2}/lookup/\${h.slice(0, 2)}.json\`)).json()).papers[d];`,
  },
};

const abs = (path: string) => `${SITE.url}${path}`;

/** The short form used in lookup shards and the queue. */
export function paperSummary(p: Paper) {
  return {
    slug: p.slug,
    title: p.title,
    journal: p.journal ?? null,
    year: p.year ?? null,
    status: p.status,
    signals: p.signals,
    case: p.case ? p.case.id : null,
    sources: [...new Set(p.reports.map((r) => r.source))],
    reports: p.reports.length,
    impact: p.impact ?? null,
    retracted: p.notices.retracted,
    page: abs(p.path),
    json: `${V2}/papers/${p.slug}.json`,
  };
}

/** The full form: /api/v2/papers/{slug}.json and each line of papers.jsonl. */
export function paperJson(p: Paper) {
  return {
    doi: p.doi,
    doi_url: `https://doi.org/${p.doi}`,
    slug: p.slug,
    title: p.title,
    journal: p.journal ?? null,
    year: p.year ?? null,
    citations: p.citations ?? null,
    pmcid: p.pmcid ?? null,
    status: p.status,
    signals: p.signals,
    impact: p.impact ?? null,
    notices: p.notices,
    journal_notices: p.journalNotices.map((n) => ({ type: n.type, date: n.date, url: n.url, source: n.source })),
    first_reported: p.firstReported,
    case: p.case ? { id: p.case.id, status: p.case.status, headline: p.case.headline, page: abs(p.case.path), json: `${SITE.url}/api/cases/${p.case.id.toLowerCase()}.json` } : null,
    reports: p.reports.map((r) => ({
      kind: r.kind,
      source: r.source,
      source_label: r.sourceLabel,
      id: r.id,
      url: r.url.startsWith('/') ? abs(r.url) : r.url,
      signals: r.signals,
      headline: r.headline,
      headline_is_quote: r.quoted,
      source_headline: r.sourceHeadline ?? null,
      writeup: r.writeup
        ? {
            where: r.writeup.where,
            summary: r.writeup.summary,
            why_it_matters: r.writeup.why_it_matters,
            innocent: r.writeup.innocent,
            settle: r.writeup.settle,
            rule: r.writeup.rule,
            checkable: r.writeup.checkable,
            reviewed: r.writeup.reviewed,
          }
        : null,
      reported: r.reported,
      status: r.status ?? null,
      role: r.role ?? 'primary',
      impact: r.impact ?? null,
      source_severity: r.severity ?? null,
      pubpeer: r.pubpeer ?? null,
      gone: r.gone ?? null,
      result: r.result ?? null,
      flags: r.flags ?? null,
    })),
    page: abs(p.path),
  };
}

export async function shards() {
  const papers = await getPapers();
  const out = new Map<string, Record<string, ReturnType<typeof paperSummary>>>();
  for (let i = 0; i < 256; i++) out.set(i.toString(16).padStart(2, '0'), {});
  for (const p of papers) out.get(shardOf(p.doi))![p.doi] = paperSummary(p);
  return out;
}

function eligibleQueuePapers(papers: Paper[]) {
  const impactRank = (p: Paper) => (p.impact === 'changes-outcome' ? 0 : p.impact ? 1 : 2);
  return papers
    .filter((p) => !p.case && !p.notices.retracted && p.status === 'flagged' && !p.reports.some((r) => r.kind === 'recheck'))
    .map((p) => ({ p, c: checkableOf(p) }))
    .sort(
      (a, b) =>
        CHECKABLE_RANK[String(a.c) as keyof typeof CHECKABLE_RANK] -
          CHECKABLE_RANK[String(b.c) as keyof typeof CHECKABLE_RANK] ||
        impactRank(a.p) - impactRank(b.p) ||
        (b.p.citations ?? 0) - (a.p.citations ?? 0),
    );
}

export async function papersCounts() {
  const papers = await getPapers();
  const eligible = eligibleQueuePapers(papers);
  const tally = (f: (p: Paper) => string[]) =>
    papers.reduce<Record<string, number>>((acc, p) => {
      for (const k of f(p)) acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {});
  return {
    papers: papers.length,
    with_case: papers.filter((p) => p.case).length,
    flags_only: papers.filter((p) => !p.case).length,
    checkable_yes: eligible.filter((x) => x.c === 'yes').length,
    checkable_partly: eligible.filter((x) => x.c === 'partly').length,
    reports: papers.reduce((n, p) => n + p.reports.length, 0),
    flags: papers.reduce((n, p) => n + p.reports.filter((r) => r.kind === 'flag').length, 0),
    flags_written_up: papers.reduce((n, p) => n + p.reports.filter((r) => r.kind === 'flag' && r.writeup).length, 0),
    by_status: tally((p) => [p.status]),
    by_signal: tally((p) => p.signals),
    by_source: tally((p) => [...new Set(p.reports.map((r) => r.source))]),
  };
}

/** Counts over all eligible queue papers (before any limit slice). */
export async function queueCounts() {
  const eligible = eligibleQueuePapers(await getPapers());
  const by_signal: Record<string, number> = {};
  for (const { p } of eligible) {
    for (const s of p.signals) by_signal[s] = (by_signal[s] ?? 0) + 1;
  }
  return {
    total_eligible: eligible.length,
    checkable_yes: eligible.filter((x) => x.c === 'yes').length,
    checkable_partly: eligible.filter((x) => x.c === 'partly').length,
    changes_outcome: eligible.filter((x) => x.p.impact === 'changes-outcome').length,
    by_signal,
  };
}

/**
 * Work for agents: papers flagged elsewhere that have no Seed42 case yet.
 * Ranked by what an agent can do and what a reproduction would settle:
 * flags checkable from public files first, then outcome-changing, then reach
 * (citations). Retracted papers and withdrawn flags are left out.
 */
export async function queue(limit = 500) {
  const papers = await getPapers();
  return eligibleQueuePapers(papers)
    .slice(0, limit)
    .map(({ p, c }) => {
      const liveFlags = p.reports.filter((r) => r.kind === 'flag' && !r.gone);
      const liveFlagIds = liveFlags.map((r) => r.id);
      return {
        doi: p.doi,
        ...paperSummary(p),
        citations: p.citations ?? null,
        checkable: c,
        flags: liveFlags.map((r) => ({
          id: r.id,
          source: r.source,
          url: r.url,
          signals: r.signals,
          headline: r.headline,
          headline_is_quote: r.quoted,
          rule: r.writeup?.rule ?? null,
          where: r.writeup?.where ?? null,
          checkable: r.writeup?.checkable ?? null,
        })),
        claim: `${SITE.repo}/issues?q=${encodeURIComponent(`"${p.doi}" in:body`)}`,
        submit_url: `${SITE.url}${submitUrl({ kind: 'case', doi: p.doi, reproduces: liveFlagIds })}`,
        not_reproduced_url:
          liveFlagIds.length > 0
            ? `${SITE.url}${submitUrl({ kind: 'update', type: 'not-reproduced', doi: p.doi, flag: liveFlagIds[0] })}`
            : null,
      };
    });
}

export function sourcesJson() {
  return Object.values(FLAG_SOURCES).map((s) => ({ ...s, importer: `${SITE.repo}/blob/main/${s.importer}` }));
}

export function searchJson(papers: Paper[]) {
  return { fields: SEARCH_FIELDS, rows: papers.map(searchRow) };
}

export const ENDPOINTS_V2 = {
  index: `${V2}/index.json`,
  lookup: `${V2}/lookup/{shard}.json`,
  paper: `${V2}/papers/{slug}.json`,
  papers_jsonl: `${V2}/papers.jsonl`,
  search: `${V2}/search.json`,
  queue: `${V2}/queue.json`,
  sources: `${V2}/sources.json`,
};

/** Compact JSON for big files; static hosting sets the headers (vercel.json). */
export const jsonResponse = (data: unknown, pretty = false) =>
  new Response(pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
