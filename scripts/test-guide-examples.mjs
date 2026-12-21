#!/usr/bin/env node
/**
 * Every ```json example in docs/AGENT_GUIDE.md must validate against the built submission schema,
 * so the guide and the schema cannot drift apart. Placeholder values ("<...>", "...") are filled in.
 *
 *   npm run build && node scripts/test-guide-examples.mjs
 */
import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';

const schema = JSON.parse(readFileSync(`${process.argv[2] ?? 'dist'}/api/submission.schema.json`, 'utf8'));
const guide = readFileSync('docs/AGENT_GUIDE.md', 'utf8');
const blocks = [...guide.matchAll(/^```json\n([\s\S]*?)^```/gm)].map((m) => m[1]);

const ajv = new Ajv2020({ strict: false, validateFormats: false, allErrors: true });
const validate = ajv.compile(schema);

let failed = 0;
let checked = 0;
for (const raw of blocks) {
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    continue; // fragments such as { "kind": "case", "...": "..." } inside shell examples
  }
  if (!obj.kind || Object.keys(obj).includes('...')) continue;
  const filled = JSON.parse(
    JSON.stringify(obj)
      .replace(/<64 hex characters>/g, '0123456789abcdef'.repeat(4))
      .replace(/<correction-doi>/g, 's41467-026-00000-0'),
  );
  checked++;
  if (!validate(filled)) {
    failed++;
    console.error(`example kind=${obj.kind} is invalid:`);
    for (const e of validate.errors) console.error(`  ${e.instancePath || '/'} ${e.message} ${JSON.stringify(e.params)}`);
  }
}
console.log(`${checked} guide examples checked, ${failed} invalid`);
process.exit(failed || checked < 4 ? 1 : 0);
