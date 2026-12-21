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

function parseRetryAfter(value) {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return Math.min(60_000, Math.max(1000, Number(trimmed) * 1000));
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.min(60_000, Math.max(1000, dateMs - Date.now()));
  }
  return null;
}

/**
 * Fetch a URL with a per-request timeout and retries on network errors, HTTP 429, and 5xx.
 * Returns the Response on success or non-retryable HTTP status (e.g. 404).
 */
export async function fetchWithRetry(url, { headers = {}, timeoutMs = 20_000, attempts = 4, label = url } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const backoff = Math.min(60_000, 1000 * 2 ** (attempt - 1) * 2.5);
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 429 || res.status >= 500) {
        const wait = parseRetryAfter(res.headers.get('retry-after')) ?? backoff;
        res.body?.cancel?.().catch(() => {});
        lastError = new Error(`${label}: HTTP ${res.status}`);
        if (attempt < attempts) {
          console.warn(`${label}: HTTP ${res.status}, retrying in ${(wait / 1000).toFixed(1)}s (attempt ${attempt}/${attempts})`);
          await sleep(wait);
          continue;
        }
        throw lastError;
      }
      return res;
    } catch (err) {
      if (err === lastError) throw err;
      lastError = err;
      if (attempt < attempts) {
        console.warn(`${label}: ${err.name || 'Error'}: ${err.message}, retrying in ${(backoff / 1000).toFixed(1)}s (attempt ${attempt}/${attempts})`);
        await sleep(backoff);
        continue;
      }
      throw new Error(`${label}: failed after ${attempts} attempts (${err.message})`, { cause: err });
    }
  }
  throw lastError ?? new Error(`${label}: gave up after ${attempts} attempts`);
}

export const normDoi = (doi) =>
  String(doi)
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:/i, '')
    .toLowerCase();

/**
 * Our format, applied to imported headlines. A source's headline is shown as an attributed
 * quote, but it must still pass the registry's rules: no words that allege intent, no
 * people's names, one sentence of at most 220 characters. One that fails is replaced by a
 * neutral line in our voice, and the flag is marked `headline_generated` so pages do not
 * present it as a quote.
 */
const INTENT = /\b(fraud\w*|fake[ds]?|faking|fabricat\w*|falsif\w*|misconduct|manipulat\w*|doctored|forged|forger\w*)\b/i;
const PERSON = /\bet al\b|\b(Dr|Prof|Professor)\.? [A-Z]/;
const SIGNAL_LABEL = {
  'rng-fingerprint': 'Values match a random-number generator',
  'duplicated-decimals': 'Independent groups share decimals',
  'duplicated-data': 'The same data appears under different labels',
  'derived-values': 'Values reported as measured are exact arithmetic of other values',
  'image-reuse': 'The same image appears for different conditions',
  'impossible-statistics': 'Reported statistics cannot all be true',
  'reporting-error': 'Reported numbers disagree with each other or with the data',
  'reagent-mismatch': 'A reagent does not match its stated target',
  'paper-mill-text': 'Text resembles paper-mill products',
};
export function conformHeadline(headline, signal) {
  const h = String(headline ?? '').trim();
  const problem = !h ? 'empty' : INTENT.test(h) ? 'intent word' : PERSON.test(h) ? 'names a person' : h.length > 220 ? 'too long' : null;
  if (!problem) return { headline: h };
  return { headline: `${SIGNAL_LABEL[signal] ?? 'An anomaly was reported'}.`, headline_generated: true, problem };
}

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
  // Crossref titles carry <sub>, <sup>, <i>. Keep the text, drop the tags and decode the
  // common entities: the API serves plain text, pages style it.
  const clean = (s) =>
    typeof s === 'string'
      ? s
          .replace(/<[^>]+>/g, '')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&amp;/g, '&')
          .replace(/\s+/g, ' ')
          .trim()
          // A source may serialise a missing value as text; treat it as missing so pages fall back to the DOI.
          .replace(/^(undefined|null|none|n\/a)$/i, '') || undefined
      : s;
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
    headline_generated: f.headline_generated || undefined,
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

/**
 * Minimal RFC 4180 CSV parser: quoted fields, doubled quotes, newlines inside
 * quotes. Returns an array of objects keyed by the header row.
 */
export function parseCsv(text) {
  text = String(text ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [head, ...body] = rows;
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

/** Every DOI the registry holds: case DOIs (primary and related) and flag DOIs. */
export async function registryDois(root) {
  const { readdir } = await import('node:fs/promises');
  const dois = new Set();
  const casesDir = new URL('src/content/cases/', root);
  for (const f of await readdir(casesDir)) {
    if (!f.endsWith('.md')) continue;
    const text = await readFile(new URL(f, casesDir), 'utf8');
    for (const m of text.matchAll(/^\s*-?\s*doi:\s*"?([^"\n]+?)"?\s*$/gm)) dois.add(normDoi(m[1]));
  }
  const flagsDir = new URL('src/data/flags/', root);
  for (const f of await readdir(flagsDir)) {
    if (!f.endsWith('.json')) continue;
    for (const x of JSON.parse(await readFile(new URL(f, flagsDir), 'utf8'))) dois.add(x.doi);
  }
  return dois;
}

/**
 * Fill missing paper titles from Crossref, politely (sequential, one request a second, named
 * User-Agent, no personal contact). Mutates and returns the flags; a failed lookup leaves the gap.
 */
export async function fillTitles(flags, { log = console.log } = {}) {
  const missing = flags.filter((f) => !f.paper?.title);
  for (const f of missing) {
    try {
      const res = await fetchWithRetry(`https://api.crossref.org/works/${encodeURIComponent(f.doi)}`, {
        headers: { 'User-Agent': 'seed42-registry-importer (+https://github.com/metaforismo/seed42)' },
        timeoutMs: 15_000,
        attempts: 2,
        label: `Crossref title ${f.doi}`,
      });
      if (res.ok) {
        const m = (await res.json()).message ?? {};
        const title = mapFlag({ ...f, source_id: '0', paper: { title: m.title?.[0] } }).paper?.title;
        if (title) {
          f.paper = { ...f.paper, title };
          if (!f.paper.journal && m['container-title']?.[0]) f.paper.journal = m['container-title'][0];
          log(`title for ${f.doi} filled from Crossref`);
        }
      }
    } catch {
      /* leave the gap; pages fall back to the DOI */
    }
    await sleep(1000);
  }
  return flags;
}
