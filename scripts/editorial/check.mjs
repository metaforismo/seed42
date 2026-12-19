#!/usr/bin/env node
/**
 * Check one output batch against its input batch and the rules.
 *   node scripts/editorial/check.mjs .editorial/out/batch-001.json
 * Prints every problem and exits 1 if there are any.
 */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { problemsFor } from './rules.mjs';

const file = process.argv[2];
if (!file) {
  console.error('usage: check.mjs .editorial/out/batch-NNN.json');
  process.exit(2);
}
const out = JSON.parse(await readFile(file, 'utf8'));
const input = JSON.parse(await readFile(new URL(`../../.editorial/in/${basename(file)}`, import.meta.url), 'utf8'));
const problems = [];
if (!Array.isArray(out)) problems.push('the file must hold a JSON array');
else {
  if (out.length !== input.length) problems.push(`${out.length} write-ups for ${input.length} input items`);
  out.forEach((e, i) => problems.push(...problemsFor(e, input[i])));
}
for (const p of problems) console.log(p);
console.log(`${basename(file)}: ${Array.isArray(out) ? out.length : 0} write-ups, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
