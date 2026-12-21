/**
 * Pre-flight lookup for the workbench: is this DOI already in the registry, and with which live flags?
 * Same shard rule as lookup/DoiLookup.astro and SHARD_RULE in src/lib/api-v2.ts:
 * sha256(normalised DOI) → first two hex chars → /api/v2/lookup/{xx}.json → papers[doi].
 * When the DOI is a hit, /api/v2/papers/{slug}.json gives the flag ids and headlines.
 * Everything fetched is data: callers write it with textContent.
 */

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
}

export interface LiveFlag {
  id: string;
  source: string;
  sourceLabel: string;
  url: string;
  headline: string;
  quoted: boolean;
  rule: string | null;
  signals: string[];
}

export type LookupResult =
  | { state: 'case'; doi: string; paper: Summary; caseId: string; flags: LiveFlag[] }
  | { state: 'flagged'; doi: string; paper: Summary; flags: LiveFlag[] }
  | { state: 'new'; doi: string }
  | { state: 'error'; doi: string };

type PaperJson = {
  reports?: {
    kind: string;
    id: string;
    source: string;
    source_label: string;
    url: string;
    headline: string;
    headline_is_quote?: boolean;
    signals?: string[];
    gone?: string | null;
    writeup?: { rule?: string | null } | null;
  }[];
};

export async function shardOf(doi: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(doi));
  return new Uint8Array(digest)[0].toString(16).padStart(2, '0');
}

const shards = new Map<string, Promise<Record<string, Summary>>>();
function loadShard(xx: string) {
  let p = shards.get(xx);
  if (!p) {
    p = (async () => {
      const r = await fetch(`/api/v2/lookup/${xx}.json`);
      if (!r.ok) throw new Error(`lookup ${r.status}`);
      return ((await r.json()) as { papers: Record<string, Summary> }).papers;
    })();
    shards.set(xx, p);
    p.catch(() => shards.delete(xx));
  }
  return p;
}

async function liveFlags(slug: string): Promise<LiveFlag[]> {
  const r = await fetch(`/api/v2/papers/${encodeURIComponent(slug)}.json`);
  if (!r.ok) throw new Error(`paper ${r.status}`);
  const paper = (await r.json()) as PaperJson;
  return (paper.reports ?? [])
    .filter((x) => x.kind === 'flag' && !x.gone)
    .map((x) => ({
      id: String(x.id),
      source: String(x.source),
      sourceLabel: String(x.source_label ?? x.source),
      url: String(x.url),
      headline: String(x.headline ?? ''),
      quoted: !!x.headline_is_quote,
      rule: x.writeup?.rule ? String(x.writeup.rule) : null,
      signals: Array.isArray(x.signals) ? x.signals.map(String) : [],
    }));
}

const results = new Map<string, Promise<LookupResult>>();

/** Look up a normalised DOI. Results are cached for the session; a failed lookup is retried next time. */
export function lookup(doi: string): Promise<LookupResult> {
  let p = results.get(doi);
  if (!p) {
    p = (async (): Promise<LookupResult> => {
      try {
        const table = await loadShard(await shardOf(doi));
        const paper = Object.prototype.hasOwnProperty.call(table, doi) ? table[doi] : undefined;
        if (!paper) return { state: 'new', doi };
        const flags = paper.reports > 0 ? await liveFlags(paper.slug).catch(() => []) : [];
        if (paper.case) return { state: 'case', doi, paper, caseId: paper.case, flags };
        return { state: 'flagged', doi, paper, flags };
      } catch {
        return { state: 'error', doi };
      }
    })();
    results.set(doi, p);
    p.then((r) => r.state === 'error' && results.delete(doi));
  }
  return p;
}
