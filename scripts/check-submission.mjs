#!/usr/bin/env node
/**
 * Checks a submission issue before a person looks at it. Reads the issue title and body from the
 * environment (ISSUE_TITLE, ISSUE_BODY), never from the command line, because both are untrusted.
 * Needs a built site in dist/ (or DIST_DIR / --dist) for the schema, case list and v2 lookup shards.
 *
 * Prints one JSON object: { ok, kind, labels, problems, notes }. Never executes anything from the
 * issue: the body is parsed as JSON or Markdown headings and nothing else.
 *
 *   ISSUE_TITLE='[Lead] ...' ISSUE_BODY="$(cat body.md)" node scripts/check-submission.mjs
 */
import { checkSubmission } from './lib/submission.mjs';

let distDir = process.env.DIST_DIR ?? 'dist';
const distFlag = process.argv.indexOf('--dist');
if (distFlag !== -1 && process.argv[distFlag + 1]) {
  distDir = process.argv[distFlag + 1];
}

const out = checkSubmission({
  title: process.env.ISSUE_TITLE ?? '',
  body: process.env.ISSUE_BODY ?? '',
  distDir,
});

console.log(JSON.stringify(out, null, 2));
process.exit(0);
