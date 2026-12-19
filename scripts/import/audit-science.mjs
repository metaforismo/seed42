#!/usr/bin/env node
/**
 * Import the public findings of Audit Science (https://audit.science) as
 * external flags: papers another project has reported and Seed42 has not
 * rerun. Writes src/data/flags/audit-science.json.
 *
 *   node scripts/import/audit-science.mjs            # fetch and write
 *   node scripts/import/audit-science.mjs --dry-run  # fetch, print a diff summary
 *
 * What we keep is the minimum needed to find the paper and the report:
 * DOI, paper metadata, the category mapped to our signals, the source's own
 * headline (shown as a quote, attributed), notices, and a link back. The
 * source's prose summaries stay on the source's site.
 *
 * Safety rails:
 *  - aborts without writing if the source returns under half of what we
 *    already hold (a broken or rate-limited API must not wipe the index);
 *  - a flag that disappears from the source is kept and marked `gone`
 *    with the date, never deleted: the record stays complete;
 *  - `first_seen` survives re-imports.
 */
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapFlag, writeFlags, readFlags, mergeFlags, sleep, conformHeadline, fillTitles } from './lib.mjs';

const OUT = fileURLToPath(new URL('../../src/data/flags/audit-science.json', import.meta.url));
const API = 'https://audit.science/rpc/findings.list';
const PAGE_SIZE = 100; // the API's maximum
const DELAY_MS = 1200; // be polite: well under the API's rate limit
const DRY = process.argv.includes('--dry-run');

/** Audit Science issue types → Seed42 signals. null = not imported. */
const SIGNAL_MAP = {
  unexplained_image_duplication: 'image-reuse',
  cross_paper_image_reuse: 'image-reuse',
  vector_or_data_duplication: 'duplicated-data',
  synthetic_or_prng_data: 'derived-values', // refined below when the report names an RNG
  miscalculation_or_reporting: 'reporting-error',
  impossible_statistics: 'impossible-statistics',
  wrong_target_reagent: 'reagent-mismatch',
  // A paper that cites a retracted source has no anomaly of its own.
  retracted_source_dependency: null,
};
const RNG = /\b(seed|prng|rng|random[- ]number|numpy|mt19937|mersenne|rand\(|randn)\b/i;

const IMPACT = {
  changes_or_invalidates_outcome: 'changes-outcome',
  undermines_key_figure: 'undermines-figure',
};

async function fetchPage(page) {
  const url = `${API}?page=${page}&page_size=${PAGE_SIZE}&sort=newest`;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'seed42-registry-importer (+https://github.com/metaforismo/seed42)', Accept: 'application/json' } });
    if (res.ok) return res.json();
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get('retry-after')) * 1000 || attempt * 5000;
      console.warn(`page ${page}: HTTP ${res.status}, retrying in ${wait / 1000}s`);
      await sleep(wait);
      continue;
    }
    throw new Error(`page ${page}: HTTP ${res.status}`);
  }
  throw new Error(`page ${page}: gave up after 4 attempts`);
}

function toFlag(it, today) {
  let signal = SIGNAL_MAP[it.issue_type ?? it.category_canonical];
  if (signal === undefined) {
    console.warn(`unknown issue type "${it.issue_type}" on finding ${it.id}; skipped`);
    return null;
  }
  if (signal === null) return null;
  if (signal === 'derived-values' && RNG.test(`${it.title} ${it.summary} ${it.lay_title}`)) signal = 'rng-fingerprint';
  if (!it.paper_doi) return null; // the index is keyed by DOI
  const h = conformHeadline(it.lay_title || it.title, signal);
  if (h.problem) console.warn(`finding ${it.id}: headline replaced (${h.problem})`);
  return mapFlag({
    source: 'audit-science',
    source_id: String(it.id),
    url: `https://audit.science/finding/${it.id}`,
    doi: it.paper_doi,
    paper: {
      title: it.paper_title,
      journal: it.journal_canonical,
      year: it.year,
      citations: it.citations ?? undefined,
      pmcid: it.paper_id?.startsWith('PMC') ? it.paper_id : undefined,
    },
    signal,
    source_category: it.issue_type,
    severity: it.effective_severity,
    impact: IMPACT[it.conclusion_impact] ?? null,
    headline: h.headline,
    headline_generated: h.headline_generated,
    notices: {
      retracted: !!it.is_retracted,
      corrected: !!it.has_correction,
      concern: !!it.has_expression_of_concern,
    },
    pubpeer: it.pubpeer_url || null,
    reported: (it.created_at || today).slice(0, 10),
    checked: today,
  });
}

const today = new Date().toISOString().slice(0, 10);
const first = await fetchPage(1);
const pages = first.total_pages;
const items = [...first.items];
for (let p = 2; p <= pages; p++) {
  await sleep(DELAY_MS);
  const page = await fetchPage(p);
  items.push(...page.items);
  process.stderr.write(`\rfetched ${p}/${pages}`);
}
process.stderr.write('\n');

const seen = new Set();
const fresh = [];
let skipped = 0;
for (const it of items) {
  if (seen.has(it.id)) continue; // pages can shift while we read them
  seen.add(it.id);
  const f = toFlag(it, today);
  if (f) fresh.push(f);
  else skipped++;
}

const existing = await readFlags(OUT);
if (existing.length && fresh.length < existing.filter((f) => !f.gone).length / 2) {
  console.error(`Refusing to write: source returned ${fresh.length} flags, we hold ${existing.length}. Check the API by hand.`);
  process.exit(1);
}
const { flags, added, updated, gone } = mergeFlags(existing, fresh, today);
console.log(`audit-science: ${items.length} findings read, ${fresh.length} imported, ${skipped} skipped; ${added} new, ${updated} changed, ${gone} no longer listed.`);
if (DRY) process.exit(0);
await fillTitles(flags);
await mkdir(dirname(OUT), { recursive: true });
await writeFlags(OUT, flags);
console.log(`wrote ${OUT}`);
