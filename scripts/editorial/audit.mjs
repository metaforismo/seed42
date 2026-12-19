#!/usr/bin/env node
/**
 * Point reviewers at the write-ups most likely to contain an error: numbers
 * that never appear in the source text, figure or table labels the source
 * never mentions, and generic innocent explanations. A hint list, not a gate.
 *
 *   node scripts/editorial/audit.mjs .editorial/out/batch-001.json [--all]
 */
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

const file = process.argv[2];
if (!file) {
  console.error('usage: audit.mjs .editorial/out/batch-NNN.json');
  process.exit(2);
}
const out = JSON.parse(await readFile(file, 'utf8'));
const input = new Map(JSON.parse(await readFile(new URL(`../../.editorial/in/${basename(file)}`, import.meta.url), 'utf8')).map((i) => [i.id, i]));

// Numbers as written, normalised: "1,024" and "1024" are the same; leading zeros and trailing ".0" ignored.
const nums = (t) =>
  new Set(
    (String(t).match(/\d[\d,]*(?:\.\d+)?/g) ?? [])
      .map((n) => n.replace(/,/g, '').replace(/^0+(?=\d)/, '').replace(/\.0+$/, ''))
      .filter((n) => n.length > 0),
  );
const WORDS = { two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', twelve: '12', twenty: '20' };
// Figure and table numbers only ("fig 3", "table 2", "fig s4"): panel letters and "Supplementary" vs "Supp." vary too much.
const labels = (t) =>
  new Set(
    (String(t).match(/\b(?:fig(?:ure)?s?\.?|tables?)\s*s?\d+/gi) ?? []).map((l) =>
      l.toLowerCase().replace(/^fig\w*\.?\s*/, 'fig ').replace(/^tables?\s*/, 'table ').replace(/\s+/g, ' '),
    ),
  );
const GENERIC = /^(a |an )?(transcription|clerical|copy|data entry|labelling|labeling) (error|mistake)\.?$/i;

// Stock text: a field whose opening is shared word for word with another write-up in the batch
// is usually the source's boilerplate. Each finding deserves its own sentence.
const openings = new Map();
for (const e of out) for (const k of ['why_it_matters', 'innocent', 'settle']) {
  const key = `${k}:${String(e[k] ?? '').slice(0, 70)}`;
  openings.set(key, (openings.get(key) ?? 0) + 1);
}

let flagged = 0;
for (const e of out) {
  const src = input.get(e.id);
  if (!src) {
    console.log(`${e.id}: not in the input batch`);
    flagged++;
    continue;
  }
  const srcText = JSON.stringify(src.source) + ' ' + JSON.stringify(src.paper);
  const srcNums = nums(srcText);
  for (const [w, n] of Object.entries(WORDS)) if (new RegExp(`\\b${w}\\b`, 'i').test(srcText)) srcNums.add(n);
  const ours = [e.headline, e.where, e.summary, e.why_it_matters, e.innocent, e.settle, e.rule ?? ''].join(' ');
  // A number is accounted for if the source has it, or a source number rounds to it.
  const srcVals = [...srcNums].map(Number);
  const near = (n) => {
    const v = Number(n);
    const places = (n.split('.')[1] ?? '').length;
    return srcVals.some((x) => Math.abs(x - v) <= 0.5 * 10 ** -places + 1e-12);
  };
  const strayNums = [...nums(ours)].filter((n) => !srcNums.has(n) && Number(n) > 2 && !near(n));
  const srcLabels = labels(srcText);
  const strayLabels = [...labels(ours)].filter((l) => !srcLabels.has(l));
  const notes = [];
  if (strayNums.length) notes.push(`numbers not in the source: ${strayNums.join(', ')}`);
  if (strayLabels.length) notes.push(`labels not in the source: ${strayLabels.join(', ')}`);
  if (GENERIC.test(e.innocent.trim())) notes.push('innocent explanation is generic');
  // People: surnames the source puts before "et al." / "and colleagues", or after Dr/Prof, must not reach our text.
  const names = new Set(
    [...srcText.matchAll(/\b([A-Z][a-z\u00C0-\u017F'-]{2,})(?:\s+et\s+al|\s+and\s+colleagues)|\b(?:Dr|Prof)\.?\s+([A-Z][a-z\u00C0-\u017F'-]{2,})/g)].map((m) => m[1] ?? m[2]),
  );
  const leaked = [...names].filter((n) => new RegExp(`\\b${n}\\b`).test(ours));
  if (leaked.length) notes.push(`names from the source: ${leaked.join(', ')}`);
  if (/(^|\s)#\d{2,}/.test(ours)) notes.push('internal id like "#1234"');
  if (e.headline.length < 60) notes.push('headline is very short; does it say where');
  const stock = ['why_it_matters', 'innocent', 'settle'].filter((k) => openings.get(`${k}:${String(e[k] ?? '').slice(0, 70)}`) > 1);
  if (stock.length) notes.push(`stock text shared with another write-up: ${stock.join(', ')}; make it specific`);
  if (notes.length || process.argv.includes('--all')) {
    console.log(`${e.id}: ${notes.join('; ') || 'ok'}`);
    if (notes.length) flagged++;
  }
}
console.log(`${basename(file)}: ${out.length} write-ups, ${flagged} to look at first`);
