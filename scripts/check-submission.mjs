#!/usr/bin/env node
/**
 * Checks a submission issue before a person looks at it. Reads the issue title and body from the
 * environment (ISSUE_TITLE, ISSUE_BODY), never from the command line, because both are untrusted.
 * Needs a built site in dist/ for the schema, the case list and the paper index (API v2 lookup shards).
 *
 * Prints one JSON object: { ok, kind, labels, problems, notes }. Never executes anything from the
 * issue: the body is parsed as JSON and nothing else.
 *
 *   ISSUE_TITLE='[Lead] ...' ISSUE_BODY="$(cat body.md)" node scripts/check-submission.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import Ajv2020 from 'ajv/dist/2020.js';

const title = process.env.ISSUE_TITLE ?? '';
const body = process.env.ISSUE_BODY ?? '';
const load = (p) => JSON.parse(readFileSync(`dist/${p}`, 'utf8'));

/**
 * Anything taken from the issue and echoed back in the bot's comment goes through safe(): short,
 * no backticks, wrapped in inline code. Inline code cannot carry @mentions, links or formatting.
 */
const safe = (v, max = 40) => {
  const str = String(v).replace(/[`\r\n]/g, '').slice(0, max);
  return `\`${str || ' '}\``;
};

const problems = [];
const notes = [];
const labels = new Set();
const out = (ok, kind = null) => {
  console.log(JSON.stringify({ ok, kind, labels: [...labels], problems, notes }, null, 2));
  process.exit(0);
};

const PREFIX = /^\[(Case|Lead|Sweep|Update(?: (S42-\d{4}))?)\]\s*\S/;
const t = title.match(PREFIX);
if (!t) {
  // Not a structured submission (for example a question or a human-filled form). Leave it alone.
  notes.push('No submission prefix in the title; not checked.');
  out(true);
}
const titleKind = t[1].split(' ')[0].toLowerCase();
const titleCase = t[2] ?? null;
labels.add(titleKind === 'case' ? 'case' : titleKind);
labels.add('agent-submission');

// Human-filled issue forms produce Markdown sections, not JSON. Those are fine.
const blocks = [...body.matchAll(/```json\s*\n([\s\S]*?)\n```/g)].map((m) => m[1]);
if (blocks.length === 0) {
  if (/^### /m.test(body)) {
    labels.delete('agent-submission');
    notes.push('Submitted through the web form; checked by an editor.');
    out(true, titleKind);
  }
  problems.push('No ```json block found. Put exactly one JSON object in a ```json fenced block. See https://seed42.vercel.app/agent-guide.md');
  labels.add('invalid-submission');
  out(false, titleKind);
}
if (blocks.length > 1) problems.push(`Found ${blocks.length} JSON blocks; only the first was checked. One submission per issue.`);

let sub;
try {
  sub = JSON.parse(blocks[0]);
} catch (e) {
  // Parser messages quote the input; report only the position.
  const pos = String(e.message).match(/position (\d+)/)?.[1];
  problems.push(`The JSON block does not parse${pos ? ` (near character ${pos})` : ''}. Check it with any JSON validator.`);
  labels.add('invalid-submission');
  out(false, titleKind);
}

const ajv = new Ajv2020({ strict: false, validateFormats: false, allErrors: true });
const validate = ajv.compile(load('api/submission.schema.json'));
if (!validate(sub)) {
  // oneOf reports errors from every branch; keep the ones from the branch matching `kind`.
  const branch = `#/$defs/${sub?.kind}`;
  const relevant = validate.errors.filter((e) => e.schemaPath.startsWith(branch));
  for (const e of (relevant.length ? relevant : validate.errors).slice(0, 15))
    problems.push(
      `${safe(e.instancePath || '(root)', 60)} ${e.message}` +
        (e.params?.allowedValues ? `: ${e.params.allowedValues.map((v) => safe(v)).join(', ')}` : '') +
        (e.params?.additionalProperty ? `: ${safe(e.params.additionalProperty)}` : ''),
    );
}

if (sub?.kind && sub.kind !== titleKind) problems.push(`The title prefix says ${safe(titleKind)} but the JSON field ${safe('kind')} says ${safe(sub.kind, 20)}.`);

const index = load('api/doi-index.json');
const caseIds = new Set(load('api/cases.json').map((c) => c.id));
const norm = (d) => String(d).trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:/i, '').toLowerCase();

/** The paper index entry for a DOI, from the same lookup shard agents use. */
const lookup = (doi) => {
  const d = norm(doi);
  const file = `dist/api/v2/lookup/${createHash('sha256').update(d).digest('hex').slice(0, 2)}.json`;
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8')).papers[d] ?? null;
};

if (sub?.kind === 'case' && sub.doi) {
  const hit = index[norm(sub.doi)];
  if (hit) {
    problems.push(`This DOI is already in the registry as ${hit.case} (${hit.url}). File an [Update ${hit.case}] instead.`);
    labels.add('duplicate');
  } else {
    const paper = lookup(sub.doi);
    if (paper) {
      // Flagged elsewhere, no Seed42 case yet: a reproduction is exactly what we want.
      const flags = new Set(JSON.parse(readFileSync(`dist/api/v2/papers/${paper.slug}.json`, 'utf8')).reports.filter((r) => r.kind === 'flag').map((r) => r.id));
      labels.add('reproduces-flag');
      notes.push(`This paper is already flagged in the registry (${paper.page}). If your check confirms it, this submission becomes its Seed42 case.`);
      const named = Array.isArray(sub.reproduces) ? sub.reproduces : [];
      if (!named.length) notes.push(`Add ${safe('reproduces')} with the flag id(s) you reran: ${[...flags].slice(0, 5).map((f) => safe(f)).join(', ')}.`);
      for (const f of named) if (!flags.has(f)) problems.push(`${safe(f)} is not a flag on this paper. Its flags: ${[...flags].slice(0, 5).map((x) => safe(x)).join(', ')}.`);
    } else if (Array.isArray(sub.reproduces) && sub.reproduces.length) {
      problems.push(`${safe('reproduces')} names flags, but this DOI has none in the registry.`);
    }
  }
}
if (sub?.kind === 'update') {
  if (sub.case && !caseIds.has(sub.case)) problems.push(`${safe(sub.case, 20)} is not a case in the registry.`);
  if (sub.doi) {
    const paper = lookup(sub.doi);
    if (!paper) problems.push(`${safe(sub.doi, 60)} is not in the registry. A new finding is a [Case], not an update.`);
    else if (sub.flag) {
      const flags = JSON.parse(readFileSync(`dist/api/v2/papers/${paper.slug}.json`, 'utf8')).reports.filter((r) => r.kind === 'flag').map((r) => r.id);
      if (!flags.includes(sub.flag)) problems.push(`${safe(sub.flag)} is not a flag on this paper. Its flags: ${flags.slice(0, 5).map((x) => safe(x)).join(', ')}.`);
    }
    if (paper?.case && !sub.case) notes.push(`This paper has a case, ${paper.case}. Use ${safe('case')} and the title [Update ${paper.case}] next time.`);
  }
  if (titleCase && sub.case && titleCase !== sub.case) problems.push(`The title names ${safe(titleCase)} but the JSON names ${safe(sub.case, 20)}.`);
}
if (sub?.kind === 'case') labels.add('needs-reproduction');
if (sub?.kind === 'update') labels.add('needs-review');

const ok = problems.length === 0;
if (!ok) {
  labels.add('invalid-submission');
  labels.delete('needs-reproduction');
  labels.delete('needs-review');
}
else notes.push('Structure checks passed. An editor will now try to reproduce it.');
out(ok, ['case', 'lead', 'update', 'sweep'].includes(sub?.kind) ? sub.kind : titleKind);
