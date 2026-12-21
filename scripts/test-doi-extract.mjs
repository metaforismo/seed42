#!/usr/bin/env node
/**
 * Unit tests for src/lib/doi-extract.ts and CLI smoke tests for scripts/check-dois.mjs.
 *
 * Uses node:assert/strict and zero external test dependencies.
 *
 *   npm run test:doi
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractDois, groupByShard, normaliseDoi } from '../src/lib/doi-extract.ts';

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// 1. Bare DOIs, uppercase DOIs, resolver URLs, doi: prefix
test('1. normaliseDoi handles bare, uppercase, https://doi.org/, http://dx.doi.org/, and doi: prefix', () => {
  assert.equal(normaliseDoi('10.1038/s41467-020-18262-6'), '10.1038/s41467-020-18262-6');
  assert.equal(normaliseDoi('  10.1038/S41467-020-18262-6  '), '10.1038/s41467-020-18262-6');
  assert.equal(normaliseDoi('https://doi.org/10.1038/s41467-020-18262-6'), '10.1038/s41467-020-18262-6');
  assert.equal(normaliseDoi('http://dx.doi.org/10.1126/SCIENCE.ABC1234'), '10.1126/science.abc1234');
  assert.equal(normaliseDoi('doi:10.1038/s41586-020-2649-2'), '10.1038/s41586-020-2649-2');
  assert.equal(normaliseDoi('DOI: 10.1038/s41586-020-2649-2'), '10.1038/s41586-020-2649-2');
  assert.equal(normaliseDoi('not-a-doi'), null);
  assert.equal(normaliseDoi(''), null);
});

// 2. URL-encoded DOIs
test('2. normaliseDoi and extractDois handle URL-encoded slashes inside Springer ESM URLs', () => {
  assert.equal(normaliseDoi('10.1038%2Fs41467-020-18262-6'), '10.1038/s41467-020-18262-6');
  assert.equal(normaliseDoi('https://doi.org/10.1038%2Fs41467-020-18262-6'), '10.1038/s41467-020-18262-6');

  const esmUrl =
    'https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-020-18262-6/MediaObjects/41467_2020_18262_MOESM1_ESM.xlsx';
  const extracted = extractDois(esmUrl);
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].doi, '10.1038/s41467-020-18262-6');
  assert.equal(extracted[0].count, 1);
  assert.equal(extracted[0].line, 1);
});

// 3. Publisher URLs with trailing suffixes, query strings, and hash fragments
test('3. normaliseDoi strips publisher suffixes, query params, and hash fragments', () => {
  assert.equal(normaliseDoi('https://doi.org/10.1038/s41586-020-2649-2/full?utm_source=x#fig1'), '10.1038/s41586-020-2649-2');
  assert.equal(normaliseDoi('10.1002/advs.202001234/pdf'), '10.1002/advs.202001234');
  assert.equal(normaliseDoi('10.1002/advs.202001234/epdf?download=1'), '10.1002/advs.202001234');
  assert.equal(normaliseDoi('10.1371/journal.pone.0123456/abstract#sec2'), '10.1371/journal.pone.0123456');
  assert.equal(normaliseDoi('10.1371/journal.pone.0123456/fulltext'), '10.1371/journal.pone.0123456');
  assert.equal(normaliseDoi('10.1371/journal.pone.0123456/figures'), '10.1371/journal.pone.0123456');
  assert.equal(normaliseDoi('10.1371/journal.pone.0123456/references'), '10.1371/journal.pone.0123456');
  assert.equal(normaliseDoi('10.1371/journal.pone.0123456/suppinfo'), '10.1371/journal.pone.0123456');
});

// 4. Sentence punctuation and outer parentheses
test('4. normaliseDoi and extractDois trim sentence punctuation and unbalanced outer brackets', () => {
  assert.equal(normaliseDoi('10.1038/s41586-020-2649-2.'), '10.1038/s41586-020-2649-2');
  assert.equal(normaliseDoi('10.1038/s41586-020-2649-2;'), '10.1038/s41586-020-2649-2');
  assert.equal(normaliseDoi('10.1038/s41586-020-2649-2)'), '10.1038/s41586-020-2649-2');
  assert.equal(normaliseDoi('10.1038/s41586-020-2649-2>'), '10.1038/s41586-020-2649-2');

  const extracted = extractDois(
    'See 10.1038/s41586-020-2649-2. Also (see 10.1126/science.abc1234) and [paper](https://doi.org/10.1038/s41467-020-18262-6).',
  );
  assert.deepEqual(
    extracted.map((e) => e.doi),
    ['10.1038/s41586-020-2649-2', '10.1126/science.abc1234', '10.1038/s41467-020-18262-6'],
  );
});

// 5. DOIs with balanced internal parentheses and angle brackets
test('5. normaliseDoi and extractDois preserve balanced internal brackets in DOIs', () => {
  const cell = '10.1016/S0092-8674(00)81683-9';
  const sici = '10.1002/(SICI)1097-0215(19990719)82:2<210::AID-IJC10>3.0.CO;2-M';
  const trailingBalanced = '10.1007/BF01234(1)';

  assert.equal(normaliseDoi(cell), cell.toLowerCase());
  assert.equal(normaliseDoi(sici), sici.toLowerCase());
  assert.equal(normaliseDoi(trailingBalanced), trailingBalanced.toLowerCase());

  const extracted = extractDois(`(see ${cell}) and ${sici}. Also (${trailingBalanced})`);
  assert.deepEqual(
    extracted.map((e) => e.doi),
    [cell.toLowerCase(), sici.toLowerCase(), trailingBalanced.toLowerCase()],
  );
});

// 6. BibTeX entries
test('6. extractDois parses BibTeX brace and quote doi fields', () => {
  const bib = `@article{foo2020,
  title = {Example Paper},
  doi = {10.1038/s41467-020-18262-6},
}
@article{bar2021,
  doi = "10.1126/science.abc1234"
}`;
  const extracted = extractDois(bib);
  assert.deepEqual(extracted, [
    { doi: '10.1038/s41467-020-18262-6', raw: '10.1038/s41467-020-18262-6', count: 1, line: 3 },
    { doi: '10.1126/science.abc1234', raw: '10.1126/science.abc1234', count: 1, line: 6 },
  ]);
});

// 7. RIS entries
test('7. extractDois parses RIS DO tag', () => {
  const ris = `TY  - JOUR
TI  - Example
DO  - 10.1038/s41467-020-18262-6
ER  - `;
  const extracted = extractDois(ris);
  assert.deepEqual(extracted, [
    { doi: '10.1038/s41467-020-18262-6', raw: '10.1038/s41467-020-18262-6', count: 1, line: 3 },
  ]);
});

// 8. Deduplication, counting, line numbers, order preservation, groupByShard
test('8. extractDois deduplicates, counts, preserves first-seen order, and groupByShard batches', () => {
  const text = [
    'First: https://doi.org/10.1038/S41467-020-18262-6',
    'Second: 10.1126/science.abc1234',
    'Repeat: doi:10.1038/s41467-020-18262-6',
    'Third: 10.1016/S0092-8674(00)81683-9',
    'Repeat again: 10.1038/s41467-020-18262-6',
  ].join('\n');
  const extracted = extractDois(text);
  assert.equal(extracted.length, 3);
  assert.deepEqual(extracted[0], {
    doi: '10.1038/s41467-020-18262-6',
    raw: 'https://doi.org/10.1038/S41467-020-18262-6',
    count: 3,
    line: 1,
  });
  assert.deepEqual(extracted[1], {
    doi: '10.1126/science.abc1234',
    raw: '10.1126/science.abc1234',
    count: 1,
    line: 2,
  });
  assert.deepEqual(extracted[2], {
    doi: '10.1016/s0092-8674(00)81683-9',
    raw: '10.1016/S0092-8674(00)81683-9',
    count: 1,
    line: 4,
  });

  const grouped = groupByShard(
    extracted.map((e) => e.doi),
    (d) => d.slice(0, 7),
  );
  assert.deepEqual(grouped.get('10.1038'), ['10.1038/s41467-020-18262-6']);
  assert.deepEqual(grouped.get('10.1126'), ['10.1126/science.abc1234']);
  assert.deepEqual(grouped.get('10.1016'), ['10.1016/s0092-8674(00)81683-9']);
});

// 9. CLI smoke test of scripts/check-dois.mjs against dist/
test('9. scripts/check-dois.mjs checks listed and unlisted DOIs with --json and --exit-code', () => {
  const dir = mkdtempSync(join(tmpdir(), 'seed42-check-dois-'));
  try {
    const refsFile = join(dir, 'refs.bib');
    writeFileSync(
      refsFile,
      [
        '@article{listed,',
        '  doi = {10.1038/s41467-020-18262-6},',
        '}',
        '@article{missing,',
        '  doi = {10.9999/nonexistent-test},',
        '}',
      ].join('\n'),
      'utf8',
    );

    const out = execFileSync('node', ['scripts/check-dois.mjs', '--json', refsFile], {
      encoding: 'utf8',
    });
    const parsed = JSON.parse(out);
    assert.equal(parsed.checked, 2);
    assert.equal(parsed.listed, 1);
    assert.equal(parsed.unlisted, 1);
    assert.equal(parsed.hits[0].doi, '10.1038/s41467-020-18262-6');
    assert.equal(parsed.misses[0].doi, '10.9999/nonexistent-test');

    const withHit = spawnSync('node', ['scripts/check-dois.mjs', '--exit-code', '--json', refsFile], {
      encoding: 'utf8',
    });
    assert.equal(withHit.status, 2);

    const cleanFile = join(dir, 'clean.txt');
    writeFileSync(cleanFile, '10.9999/nonexistent-test\n', 'utf8');
    const clean = spawnSync('node', ['scripts/check-dois.mjs', '--exit-code', '--json', cleanFile], {
      encoding: 'utf8',
    });
    assert.equal(clean.status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`PASS  ${t.name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL  ${t.name}`);
    console.error(`      ${err.message}`);
  }
}

console.log(`\n${tests.length - failed}/${tests.length} doi-extract tests passed`);
process.exit(failed ? 1 : 0);
