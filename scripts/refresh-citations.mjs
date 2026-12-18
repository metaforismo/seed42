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

for (const f of readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
  const path = `${dir}/${f}`;
  const src = readFileSync(path, 'utf8');
  const doi = src.match(/^ {2}doi: "?([^"\n]+)"?$/m)?.[1];
  const block = src.match(/^ {2}citations:\n {4}count: (\d+)\n {4}source: Crossref\n {4}asOf: [\d-]+$/m);
  if (!doi || !block) {
    console.log(`skip  ${f}: no DOI or no Crossref citations block`);
    continue;
  }
  const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) {
    console.log(`fail  ${f}: Crossref ${res.status}`);
    continue;
  }
  const count = (await res.json()).message['is-referenced-by-count'];
  if (typeof count !== 'number') {
    console.log(`fail  ${f}: no count in Crossref record`);
    continue;
  }
  const old = +block[1];
  const next = block[0].replace(/count: \d+/, `count: ${count}`).replace(/asOf: [\d-]+/, `asOf: ${today}`);
  console.log(`${count === old ? 'same ' : 'diff '} ${f}: ${old} -> ${count}`);
  if (!dry) writeFileSync(path, src.replace(block[0], next));
  await new Promise((r) => setTimeout(r, 250)); // be polite to Crossref
}
