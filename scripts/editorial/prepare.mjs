#!/usr/bin/env node
/**
 * Prepare editorial review batches for flags that have no Seed42 write-up yet.
 *
 *   node scripts/editorial/prepare.mjs [--size 75]
 *
 * Fetches the source's own text for each flag (kept in .editorial/, which is
 * gitignored: it is the source's prose, used only as input), and writes
 * .editorial/in/batch-NNN.json. Reviewers write .editorial/out/batch-NNN.json
 * following docs/EDITORIAL.md, check it with scripts/editorial/check.mjs, and
 * an editor merges with scripts/editorial/merge.mjs.
 */
import { mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { sleep } from '../import/lib.mjs';

const ROOT = new URL('../../', import.meta.url);
const at = (p) => new URL(p, ROOT);
const size = Number(process.argv[process.argv.indexOf('--size') + 1]) || 75;

const flags = JSON.parse(await readFile(at('src/data/flags/audit-science.json'), 'utf8'));
const editorialPath = at('src/data/editorial/audit-science.json');
const entries = existsSync(editorialPath) ? JSON.parse(await readFile(editorialPath, 'utf8')).entries : {};
const sha = (h) => createHash('sha256').update(h).digest('hex').slice(0, 12);
// Current means written up from the headline the source shows today; a revised report is redone.
const current = (f) => entries[f.id] && entries[f.id].source_sha === sha(f.headline);
const todo = flags.filter((f) => !f.gone && !current(f));
const stale = todo.filter((f) => entries[f.id]).length;
console.log(`${flags.length} flags, ${flags.length - todo.length} with a current write-up, ${todo.length} to prepare (${stale} revised by the source since their write-up).`);
if (!todo.length) process.exit(0);

// The source's text, fetched once and cached.
const cachePath = at('.editorial/source/audit-science.json');
let source = existsSync(cachePath) ? JSON.parse(await readFile(cachePath, 'utf8')) : {};
if (todo.some((f) => !source[f.id])) {
  source = {};
  const api = 'https://audit.science/rpc/findings.list';
  const headers = { 'User-Agent': 'seed42-registry-importer (+https://github.com/metaforismo/seed42)' };
  let page = 1;
  let pages = 1;
  do {
    const res = await fetch(`${api}?page=${page}&page_size=100&sort=newest`, { headers });
    if (!res.ok) throw new Error(`page ${page}: HTTP ${res.status}`);
    const d = await res.json();
    pages = d.total_pages;
    for (const it of d.items) {
      source[`audit-science:${it.id}`] = {
        category: it.issue_type,
        impact: it.conclusion_impact,
        title: it.title,
        summary: it.summary,
        lay_title: it.lay_title,
        lay_summary: it.lay_summary,
        lay_what_happened: it.lay_what_happened,
        lay_why_it_matters: it.lay_why_it_matters,
      };
    }
    process.stderr.write(`\rsource text ${page}/${pages}`);
    page++;
    if (page <= pages) await sleep(1200);
  } while (page <= pages);
  process.stderr.write('\n');
  await mkdir(at('.editorial/source/'), { recursive: true });
  await writeFile(cachePath, JSON.stringify(source));
}

await rm(at('.editorial/in/'), { recursive: true, force: true });
await mkdir(at('.editorial/in/'), { recursive: true });
await mkdir(at('.editorial/out/'), { recursive: true });
const items = todo
  .filter((f) => source[f.id])
  .map((f) => ({
    id: f.id,
    doi: f.doi,
    paper: f.paper,
    signal_from_import: f.signal,
    impact_from_source: f.impact ?? null,
    source: source[f.id],
  }));
let n = 0;
for (let i = 0; i < items.length; i += size) {
  n++;
  await writeFile(at(`.editorial/in/batch-${String(n).padStart(3, '0')}.json`), JSON.stringify(items.slice(i, i + size), null, 1));
}
console.log(`wrote ${n} batches of up to ${size} to .editorial/in/ (${items.length} items; ${todo.length - items.length} without source text).`);
