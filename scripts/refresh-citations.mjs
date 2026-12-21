#!/usr/bin/env node
/**
 * Refreshes citation counts from Crossref (is-referenced-by-count) in every case file, and sets
 * asOf to today. Only the two lines under `citations:` change; everything else stays byte for byte.
 *
 *   node scripts/refresh-citations.mjs            # write changes
 *   node scripts/refresh-citations.mjs --dry-run  # show what would change
 *
 * Commit the result on its own ("Refresh citation counts"), never mixed with content edits.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const dir = 'src/content/cases';
const dry = process.argv.includes('--dry-run');
const today = new Date().toISOString().slice(0, 10);
const UA = 'seed42-registry/1.0 (https://github.com/metaforismo/seed42)';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchCrossrefCount(doi) {
  const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 429 || res.status >= 500) {
        if (attempt === 1) {
          const raw = Number(res.headers.get('retry-after'));
          const wait = Number.isFinite(raw) && raw > 0 ? Math.min(30_000, Math.max(1000, raw * 1000)) : 2000;
          res.body?.cancel?.().catch(() => {});
          await sleep(wait);
          continue;
        }
        return { error: `Crossref ${res.status}` };
      }
      if (!res.ok) return { error: `Crossref ${res.status}` };
      const data = await res.json();
      const count = data?.message?.['is-referenced-by-count'];
      if (typeof count !== 'number') return { error: 'no count in Crossref record' };
      return { count };
    } catch (err) {
      if (attempt === 1) {
        await sleep(2000);
        continue;
      }
      return { error: err.message || String(err) };
    }
  }
  return { error: 'exhausted retries' };
}

for (const f of readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
  const path = `${dir}/${f}`;
  const src = readFileSync(path, 'utf8');
  const doi = src.match(/^ {2}doi: "?([^"\n]+)"?$/m)?.[1];
  const block = src.match(/^ {2}citations:\n {4}count: (\d+)\n {4}source: Crossref\n {4}asOf: [\d-]+$/m);
  if (!doi || !block) {
    console.log(`skip  ${f}: no DOI or no Crossref citations block`);
    continue;
  }
  const { count, error } = await fetchCrossrefCount(doi);
  if (error) {
    console.log(`fail  ${f}: ${error}`);
    continue;
  }
  const old = +block[1];
  const next = block[0].replace(/count: \d+/, `count: ${count}`).replace(/asOf: [\d-]+/, `asOf: ${today}`);
  console.log(`${count === old ? 'same ' : 'diff '} ${f}: ${old} -> ${count}`);
  if (!dry) writeFileSync(path, src.replace(block[0], next));
  await sleep(250); // be polite to Crossref
}
