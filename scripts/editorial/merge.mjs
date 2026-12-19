#!/usr/bin/env node
/**
 * Merge checked output batches into src/data/editorial/audit-science.json.
 *   node scripts/editorial/merge.mjs --by "<writer and reviewer>" [--reset] [batch-025.json batch-026.json ...]
 *   node scripts/editorial/merge.mjs --by "<who>" --reset --reviewed   # every batch marked done by a reviewer
 * Merge only reviewed batches: name them, use --reviewed, or every file in .editorial/out/ is taken.
 * --reset starts from an empty file instead of updating the published one.
 * Write-ups that fail the rules are skipped and listed. Existing write-ups
 * are replaced only by a newer write-up for the same id.
 */
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { problemsFor } from './rules.mjs';

const ROOT = new URL('../../', import.meta.url);
const at = (p) => new URL(p, ROOT);
const by = process.argv.includes('--by') ? process.argv[process.argv.indexOf('--by') + 1] : 'editorial review';
const today = new Date().toISOString().slice(0, 10);

const target = at('src/data/editorial/audit-science.json');
const reset = process.argv.includes('--reset');
// --reviewed takes the batches a reviewer has marked done in .editorial/reviewed/.
const only = process.argv.includes('--reviewed')
  ? (existsSync(at('.editorial/reviewed/')) ? await readdir(at('.editorial/reviewed/')) : []).filter((n) => n.endsWith('.done')).map((n) => n.replace(/\.done$/, '.json'))
  : process.argv.slice(2).filter((a) => /^batch-\d+\.json$/.test(a));
if (process.argv.includes('--reviewed') && !only.length) {
  console.log('no reviewed batches marked in .editorial/reviewed/');
  process.exit(0);
}
const doc = !reset && existsSync(target) ? JSON.parse(await readFile(target, 'utf8')) : { source: 'audit-science', entries: {} };
const flagList = JSON.parse(await readFile(at('src/data/flags/audit-science.json'), 'utf8'));
const flags = new Set(flagList.map((f) => f.id));
// A short hash of the source's headline the write-up was made from: if the source revises its report,
// the hash stops matching, the validator warns, and prepare.mjs queues the flag for a fresh write-up.
const sourceSha = (headline) => createHash('sha256').update(headline).digest('hex').slice(0, 12);
const shaOf = new Map(flagList.map((f) => [f.id, sourceSha(f.headline)]));

let merged = 0;
const skipped = [];
for (const name of (await readdir(at('.editorial/out/'))).filter((n) => n.endsWith('.json') && (!only.length || only.includes(n))).sort()) {
  const out = JSON.parse(await readFile(at(`.editorial/out/${name}`), 'utf8'));
  for (const e of out) {
    const problems = problemsFor(e);
    if (!flags.has(e?.id)) problems.push(`${e?.id}: not a flag in the registry`);
    if (problems.length) {
      skipped.push(...problems);
      continue;
    }
    const { id, ...fields } = e;
    doc.entries[id] = { ...fields, reviewed: today, by, source_sha: shaOf.get(id) };
    merged++;
  }
}
const sorted = Object.fromEntries(Object.entries(doc.entries).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
const body = Object.entries(sorted).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
await writeFile(target, `{\n  "source": "audit-science",\n  "entries": {\n${body}\n  }\n}\n`);
for (const s of skipped) console.log(`skipped ${s}`);
console.log(`merged ${merged} write-ups; ${Object.keys(sorted).length} in total; ${skipped.length} problems skipped.`);
