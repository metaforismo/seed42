#!/usr/bin/env node
/**
 * Journal notices (retractions, expressions of concern, corrections) for
 * papers already in the registry, from the Retraction Watch database as
 * published openly by Crossref. Writes src/data/notices/retraction-watch.json.
 *
 *   node scripts/import/retraction-watch.mjs [--dry-run]
 *
 * Only DOIs the registry already holds are kept, so the file stays small and
 * the import answers one question: has the journal acted on a listed paper?
 * Run after the flag importers, so new flags are covered.
 */
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, registryDois, normDoi, fetchWithRetry } from './lib.mjs';

const ROOT = new URL('../../', import.meta.url);
const OUT = fileURLToPath(new URL('src/data/notices/retraction-watch.json', ROOT));
// The Crossref Labs endpoint, then the GitLab mirror Crossref maintains.
const CSV = ['https://api.labs.crossref.org/data/retractionwatch', 'https://gitlab.com/crossref/retraction-watch-data/-/raw/main/retraction_watch.csv'];
const DRY = process.argv.includes('--dry-run');

const NATURE = {
  Retraction: 'retraction',
  'Expression of concern': 'concern',
  Correction: 'correction',
  Reinstatement: 'reinstatement',
};

/** "6/24/2024 0:00" or "2024-06-24" → "2024-06-24" */
const isoDate = (s) => {
  const str = String(s ?? '').trim();
  const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const m = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null;
};

async function download() {
  for (const url of CSV) {
    try {
      const res = await fetchWithRetry(url, {
        headers: { 'User-Agent': 'seed42-registry-importer (+https://github.com/metaforismo/seed42)' },
        timeoutMs: 60_000,
        attempts: 3,
        label: url,
      });
      if (res.ok) return res.text();
      console.warn(`${url}: HTTP ${res.status}, trying next mirror`);
    } catch (err) {
      console.warn(`${url}: ${err.message}, trying next mirror`);
    }
  }
  throw new Error('Retraction Watch CSV: every source failed');
}
const rows = parseCsv(await download());
if (rows.length < 10_000) throw new Error(`Retraction Watch CSV has only ${rows.length} rows; refusing to write.`);

const held = await registryDois(ROOT);
const notices = [];
for (const r of rows) {
  const doi = normDoi(r.OriginalPaperDOI || '');
  if (!held.has(doi)) continue;
  const type = NATURE[r.RetractionNature?.trim()];
  const date = isoDate(r.RetractionDate);
  if (!type || !date) continue;
  const notice = normDoi(r.RetractionDOI || '');
  notices.push({
    doi,
    type,
    date,
    notice_doi: /^10\.\d{4,9}\/\S+$/.test(notice) && notice !== doi ? notice : undefined,
    source: 'retraction-watch',
    source_id: String(r['Record ID']).trim(),
  });
}
notices.sort((a, b) => a.doi.localeCompare(b.doi) || a.date.localeCompare(b.date) || a.source_id.localeCompare(b.source_id));

let before = [];
try {
  before = JSON.parse(await readFile(OUT, 'utf8'));
} catch {}
console.log(`retraction-watch: ${rows.length} records read; ${notices.length} notices on ${new Set(notices.map((n) => n.doi)).size} of ${held.size} registry papers (was ${before.length}).`);
if (DRY) process.exit(0);
await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, `[\n${notices.map((n) => '  ' + JSON.stringify(n)).join(',\n')}\n]\n`);
console.log(`wrote ${OUT}`);
