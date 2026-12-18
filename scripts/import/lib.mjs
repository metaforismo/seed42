/**
 * Shared helpers for importers. Every importer writes one file,
 * src/data/flags/<source>.json: a JSON array, one flag per line, sorted by
 * id, so a re-import produces a small, readable git diff.
 *
 * The flag shape is defined once, in src/lib/flags.ts (Zod). Keep the two
 * in step: the build rejects a file that does not parse.
 */
import { readFile, writeFile } from 'node:fs/promises';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const normDoi = (doi) =>
  String(doi)
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:/i, '')
    .toLowerCase();

/** Drop undefined and empty values so records stay small and diffs stay quiet. */
function prune(v) {
  if (Array.isArray(v)) return v.map(prune);
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (x === undefined || x === '') continue;
      out[k] = prune(x);
    }
    return out;
  }
  return v;
}

/** Normalise one flag. Field order here is the order in the file. */
export function mapFlag(f) {
  const clean = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : s);
  return prune({
    id: `${f.source}:${f.source_id}`,
    source: f.source,
    url: f.url,
    doi: normDoi(f.doi),
    paper: {
      title: clean(f.paper.title),
      journal: clean(f.paper.journal),
      year: f.paper.year ? Number(f.paper.year) : undefined,
      citations: f.paper.citations != null ? Number(f.paper.citations) : undefined,
      pmcid: f.paper.pmcid,
    },
    signal: f.signal,
    source_category: f.source_category,
    severity: f.severity,
    impact: f.impact ?? undefined,
    headline: clean(f.headline),
    notices: f.notices,
    pubpeer: f.pubpeer ?? undefined,
    reported: f.reported,
    first_seen: f.first_seen,
    checked: f.checked,
    gone: f.gone,
  });
}

export async function readFlags(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

export async function writeFlags(path, flags) {
  const sorted = [...flags].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  const body = sorted.map((f) => '  ' + JSON.stringify(f)).join(',\n');
  await writeFile(path, `[\n${body}\n]\n`);
}

/**
 * Merge a fresh import into what we hold.
 * - new ids are added with first_seen = today;
 * - known ids are replaced, keeping first_seen (and clearing `gone` if back);
 * - ids missing from the fresh import are kept and marked gone: today.
 */
export function mergeFlags(existing, fresh, today) {
  const old = new Map(existing.map((f) => [f.id, f]));
  const byId = new Map();
  let added = 0,
    updated = 0,
    gone = 0;
  for (const f of fresh) {
    const prev = old.get(f.id);
    const next = { ...f, first_seen: prev?.first_seen ?? today };
    delete next.gone;
    if (!prev) added++;
    else {
      const strip = ({ checked, ...rest }) => rest;
      if (JSON.stringify(strip(prev)) !== JSON.stringify(strip(next))) updated++;
    }
    byId.set(f.id, mapFlag({ ...next, source_id: f.id.split(':').slice(1).join(':') }));
  }
  for (const [id, prev] of old) {
    if (byId.has(id)) continue;
    if (!prev.gone) gone++;
    byId.set(id, { ...prev, gone: prev.gone ?? today });
  }
  return { flags: [...byId.values()], added, updated, gone };
}
