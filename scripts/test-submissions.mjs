#!/usr/bin/env node
/**
 * Automated tests for Seed42 submission validation (scripts/lib/submission.mjs)
 * and editor intake scaffolding (scripts/intake.mjs).
 *
 * Uses node:assert/strict and zero external test dependencies.
 * Picks a real flag-only paper from dist/api/v2/queue.json dynamically so tests never rot.
 *
 *   npm run test:submissions
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkSubmission } from './lib/submission.mjs';

const DIST = 'dist';
const queue = JSON.parse(readFileSync(resolve(DIST, 'api/v2/queue.json'), 'utf8'));
const queueItem = queue.items.find((it) => !it.case && Array.isArray(it.flags) && it.flags.length > 0);
assert.ok(queueItem, 'Expected at least one flag-only paper in dist/api/v2/queue.json');
const FLAG_DOI = queueItem.doi;
const FLAG_ID = queueItem.flags[0].id;

const GOOD_SHA = '0123456789abcdef'.repeat(4);
const NEW_DOI = '10.9999/seed42-test-new-paper-2026';

const agentBody = (obj) => `\`\`\`json\n${JSON.stringify(obj, null, 2)}\n\`\`\``;

const baseAgentCase = (overrides = {}) => ({
  kind: 'case',
  doi: NEW_DOI,
  headline: 'Source data table repeats 40 of 42 values between control and treated columns.',
  signals: ['duplicated-data'],
  where: 'Source Data workbook, sheet Fig2a, columns B and C, rows 2-43.',
  evidence_files: [{ url: 'https://example.org/source-data.xlsx', sha256: GOOD_SHA }],
  reproduce: {
    steps: 'Compare column B with column C across rows 2-43 after trimming whitespace.',
    script_url: 'https://example.org/check.py',
    result: '40 of 42 rows match identically.',
    chance: 'Probability under 1e-30 assuming independent four-decimal measurements; 1 pair tested.',
  },
  innocent_explanation: 'A column may have been copied while preparing the spreadsheet.',
  found_by: { name: 'test-agent', tool: 'TestModel 1.0' },
  first_reported: ['https://example.org/report'],
  checks: { doi_index: true, existing_issues: true, pubpeer: true, crossref_updates: true },
  ...overrides,
});

const humanCaseForm = ({ doi = NEW_DOI, headline = 'Two panels share 40 of 42 source values.', reproduces = '_No response_', sha = GOOD_SHA } = {}) => `### DOI

${doi}

### What doesn't add up

${headline}

### Signal

Duplicated data, Derived values

### Where to look

Source Data workbook, sheet Fig2a, columns B and C.

### Flag ID(s) reproduced (if any)

${reproduces}

### Evidence file URLs and SHA-256 hashes

https://example.org/source-data.xlsx sha256: ${sha}

### How to reproduce it

Compare column B and column C row by row.

### Innocent explanations you considered

A spreadsheet template column may have been left unedited.

### Where it was first reported

https://example.org/thread

### Tool or AI model used

TestScanner 1.0

### How to credit you

_No response_`;

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// 1. Valid agent case (new DOI)
test('1. Valid agent case (new DOI)', () => {
  const r = checkSubmission({ title: '[Case] Repeated values in Figure 2a', body: agentBody(baseAgentCase()), distDir: DIST });
  assert.equal(r.ok, true, `Expected ok:true, got problems: ${r.problems.join('; ')}`);
  assert.equal(r.kind, 'case');
  assert.ok(r.labels.includes('case'));
  assert.ok(r.labels.includes('agent-submission'));
  assert.ok(r.labels.includes('needs-reproduction'));
});

// 2. Valid agent case reproducing an existing flag
test('2. Valid agent case reproducing an existing flag', () => {
  const r = checkSubmission({
    title: '[Case] Reproduced flag in source workbook',
    body: agentBody(baseAgentCase({ doi: FLAG_DOI, reproduces: [FLAG_ID] })),
    distDir: DIST,
  });
  assert.equal(r.ok, true, `Expected ok:true, got problems: ${r.problems.join('; ')}`);
  assert.ok(r.labels.includes('reproduces-flag'));
  assert.ok(r.labels.includes('needs-reproduction'));
});

// 3. Agent case for duplicate existing case (S42-0001)
test('3. Agent case for duplicate existing case (S42-0001)', () => {
  const r = checkSubmission({
    title: '[Case] Duplicate of S42-0001',
    body: agentBody(baseAgentCase({ doi: '10.1038/s41467-020-18262-6' })),
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.labels.includes('duplicate'));
  assert.ok(r.labels.includes('invalid-submission'));
});

// 4. Agent case with wrong flag id in reproduces
test('4. Agent case with wrong flag id in reproduces', () => {
  const r = checkSubmission({
    title: '[Case] Wrong flag id',
    body: agentBody(baseAgentCase({ doi: FLAG_DOI, reproduces: ['audit-science:does-not-exist'] })),
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => p.includes('not a flag')));
});

// 5. Agent case with placeholder SHA-256
test('5. Agent case with placeholder SHA-256', () => {
  const r = checkSubmission({
    title: '[Case] Placeholder sha256',
    body: agentBody(baseAgentCase({ evidence_files: [{ url: 'https://example.org/data.xlsx', sha256: 'a'.repeat(64) }] })),
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /placeholder/i.test(p)));
});

// 6. Agent case with banned word in reproduce.steps
test('6. Agent case with banned word in reproduce.steps', () => {
  const r = checkSubmission({
    title: '[Case] Banned word in steps',
    body: agentBody(
      baseAgentCase({
        reproduce: {
          steps: 'Check whether the table contains fabricated entries.',
          script_url: 'https://example.org/check.py',
          result: '40 of 42 rows match.',
        },
      }),
    ),
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.problems.length > 0);
});

// 7. Agent case with email address in found_by.name
test('7. Agent case with email address in found_by.name', () => {
  const r = checkSubmission({
    title: '[Case] Email leak in found_by.name',
    body: agentBody(baseAgentCase({ found_by: { name: 'researcher@example.edu', tool: 'TestModel 1.0' } })),
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /email/i.test(p)));
});

// 8. Agent update not-reproduced (valid flag from queue)
test('8. Agent update not-reproduced (valid flag from queue)', () => {
  const r = checkSubmission({
    title: '[Update] Flag did not reproduce on current file',
    body: agentBody({
      kind: 'update',
      doi: FLAG_DOI,
      flag: FLAG_ID,
      type: 'not-reproduced',
      text: 'Reran on the current supplementary workbook; values differ across all checked rows.',
      sources: ['https://example.org/rerun-log'],
      found_by: { name: 'test-agent', tool: 'TestModel 1.0' },
    }),
    distDir: DIST,
  });
  assert.equal(r.ok, true, `Expected ok:true, got problems: ${r.problems.join('; ')}`);
  assert.ok(r.labels.includes('needs-review'));
});

// 9. Agent update not-reproduced missing flag
test('9. Agent update not-reproduced missing flag', () => {
  const r = checkSubmission({
    title: '[Update] Missing flag id',
    body: agentBody({
      kind: 'update',
      doi: FLAG_DOI,
      type: 'not-reproduced',
      text: 'Reran on the current workbook and it did not hold.',
      sources: ['https://example.org/rerun-log'],
      found_by: { tool: 'TestModel 1.0' },
    }),
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => p.includes('flag')));
});

// 10. Agent update status-change missing proposed_status
test('10. Agent update status-change missing proposed_status', () => {
  const r = checkSubmission({
    title: '[Update S42-0001] Missing proposed status',
    body: agentBody({
      kind: 'update',
      case: 'S42-0001',
      type: 'status-change',
      text: 'The journal posted a correction notice.',
      sources: ['https://doi.org/10.1038/s41467-026-00000-0'],
      found_by: { tool: 'TestModel 1.0' },
    }),
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => p.includes('proposed_status')));
});

// 11. Agent lead naming a person (Dr. Smith)
test('11. Agent lead naming a person (Dr. Smith)', () => {
  const r = checkSubmission({
    title: '[Lead] Person named in claim',
    body: agentBody({
      kind: 'lead',
      claim: 'Public post questions two tables in a paper by Dr. Smith.',
      signals: ['duplicated-data'],
      sources: ['https://example.org/post'],
      found_by: { tool: 'TestModel 1.0' },
    }),
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /person/i.test(p)));
});

// 12. Human web-form [Case] for a new DOI
test('12. Human web-form [Case] for a new DOI', () => {
  const r = checkSubmission({
    title: '[Case] Repeated values in source sheet',
    body: humanCaseForm(),
    distDir: DIST,
  });
  assert.equal(r.ok, true, `Expected ok:true, got problems: ${r.problems.join('; ')}`);
  assert.equal(r.kind, 'case');
  assert.equal(r.labels.includes('agent-submission'), false);
  assert.ok(r.labels.includes('needs-reproduction'));
});

// 13. Human web-form [Case] for S42-0001 DOI
test('13. Human web-form [Case] for S42-0001 DOI', () => {
  const r = checkSubmission({
    title: '[Case] Duplicate human form',
    body: humanCaseForm({ doi: '10.1038/s41467-020-18262-6' }),
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.labels.includes('duplicate'));
  assert.equal(r.labels.includes('agent-submission'), false);
});

// 14. Human web-form [Case] for an existing flag DOI
test('14. Human web-form [Case] for an existing flag DOI', () => {
  const r = checkSubmission({
    title: '[Case] Reproducing existing flag via web form',
    body: humanCaseForm({ doi: FLAG_DOI, reproduces: FLAG_ID }),
    distDir: DIST,
  });
  assert.equal(r.ok, true, `Expected ok:true, got problems: ${r.problems.join('; ')}`);
  assert.ok(r.labels.includes('reproduces-flag'));
  assert.equal(r.labels.includes('agent-submission'), false);
});

// 15. Human web-form [Case] using banned word "fraud"
test('15. Human web-form [Case] using banned word "fraud"', () => {
  const r = checkSubmission({
    title: '[Case] Banned word in web form',
    body: humanCaseForm({ headline: 'This table looks like fraud in two panels.' }),
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => /fraud/i.test(p)));
});

// 16. [Reply] author issue
test('16. [Reply] author issue', () => {
  const r = checkSubmission({
    title: '[Reply] S42-0001',
    body: '### Case number or paper DOI\n\nS42-0001\n\n### Your reply\n\nWe are checking our lab archive and can provide email contact@example.edu.',
    distDir: DIST,
  });
  assert.equal(r.ok, true);
  assert.equal(r.kind, 'reply');
  assert.deepEqual(r.labels, ['right-of-reply']);
  assert.equal(r.problems.length, 0);
  assert.ok(r.notes.some((n) => /verbatim/i.test(n) && /private contact/i.test(n)));
});

// 17. intake.mjs --offline dry-run on agent case JSON and human case form
test('17. intake.mjs --offline dry-run (agent + human)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'seed42-intake-test-'));
  try {
    const agentFile = join(dir, 'agent.md');
    const humanFile = join(dir, 'human.md');
    writeFileSync(agentFile, agentBody(baseAgentCase({ doi: FLAG_DOI, reproduces: [FLAG_ID] })), 'utf8');
    writeFileSync(humanFile, humanCaseForm({ doi: NEW_DOI }), 'utf8');

    const agentOut = execFileSync(
      'node',
      ['scripts/intake.mjs', '--file', agentFile, '--title', '[Case] Agent draft test', '--offline', '--dist', DIST],
      { encoding: 'utf8' },
    );
    assert.match(agentOut, /# Target: src\/content\/cases\/s42-\d{4}\.md \(S42-\d{4}\) \[dry-run\]/);
    assert.match(agentOut, /status: reproduced/);
    assert.match(agentOut, new RegExp(`reproduces: \\[${FLAG_ID}\\]`));
    assert.match(agentOut, /## What was found/);
    assert.match(agentOut, /## What might explain it innocently/);
    assert.match(agentOut, /## How to reproduce/);

    const humanOut = execFileSync(
      'node',
      ['scripts/intake.mjs', '--file', humanFile, '--title', '[Case] Human draft test', '--offline', '--dist', DIST],
      { encoding: 'utf8' },
    );
    assert.match(humanOut, /# Target: src\/content\/cases\/s42-\d{4}\.md \(S42-\d{4}\) \[dry-run\]/);
    assert.match(humanOut, /signals: \[duplicated-data, derived-values\]/);
    assert.match(humanOut, /status: reproduced/);
    assert.match(humanOut, /## What was found/);
    assert.match(humanOut, /## What might explain it innocently/);
    assert.match(humanOut, /## How to reproduce/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// 18. Human web-form [Case] with URL-encoded & punctuated duplicate DOI
test('18. Human web-form [Case] with URL-encoded & punctuated duplicate DOI', () => {
  const r = checkSubmission({
    title: '[Case] Encoded punctuated duplicate DOI',
    body: humanCaseForm({ doi: 'https://doi.org/10.1038%2Fs41467-020-18262-6.' }),
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.labels.includes('duplicate'), `Expected duplicate label, got: ${r.labels.join(', ')}`);
  assert.ok(r.labels.includes('invalid-submission'));
});

// 19. Oversized issue body (> 200 KB) fails fast cleanly
test('19. Oversized issue body (> 200 KB)', () => {
  const huge = 'x'.repeat(200_001);
  const r = checkSubmission({
    title: '[Case] Oversized body',
    body: huge,
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.labels.includes('invalid-submission'));
  assert.ok(r.problems.some((p) => /200 KB/i.test(p)));
});

// 20. Agent case with duplicate URLs in evidence_files
test('20. Agent case with duplicate URLs in evidence_files', () => {
  const dupUrl = 'https://example.org/source-data.xlsx';
  const r = checkSubmission({
    title: '[Case] Duplicate evidence file URL',
    body: agentBody(
      baseAgentCase({
        evidence_files: [
          { url: dupUrl, sha256: GOOD_SHA },
          { url: dupUrl, sha256: 'fedcba9876543210'.repeat(4) },
        ],
      }),
    ),
    distDir: DIST,
  });
  assert.equal(r.ok, false);
  assert.ok(r.labels.includes('invalid-submission'));
  assert.ok(r.problems.some((p) => /duplicate url/i.test(p)));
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

console.log(`\n${tests.length - failed}/${tests.length} submission tests passed`);
process.exit(failed ? 1 : 0);
