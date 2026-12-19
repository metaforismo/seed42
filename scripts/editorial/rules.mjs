/**
 * The rules a Seed42 write-up of an imported flag must pass. Shared by
 * scripts/editorial/check.mjs (for reviewers) and merge.mjs (for editors).
 * The prose rules are in docs/EDITORIAL.md.
 */
export const SIGNALS = ['rng-fingerprint', 'duplicated-decimals', 'duplicated-data', 'derived-values', 'image-reuse', 'impossible-statistics', 'reporting-error', 'reagent-mismatch', 'paper-mill-text'];

export const LIMITS = { headline: 200, where: 220, summary: 600, why_it_matters: 300, innocent: 300, settle: 200, rule: 120 };

const INTENT = /\b(fraud\w*|fake[ds]?|faking|fabricat\w*|falsif\w*|manipulat\w*|doctored|forged|forger\w*|misconduct|suspicious\w*|too good to be true|dishonest\w*|cheat\w*)\b/i;
const PEOPLE = /\bet al\b|\b(Dr|Prof|Professor)\.? [A-Z]|\bthe authors? (fabricat|falsif|manipulat|invent|made up)/i;
// Only words that can't be scientific usage; "critical", "severe", "major" are left to review.
const SEVERITY = /\b(egregious|damning|shocking|alarming|blatant\w*|glaring)\b/i;
const OURS = /\b(we|our|Seed42)\b.{0,30}\b(reran|reproduced|confirmed|verified|checked)\b/i;
const NOISE = /[!?]|[\u{1F300}-\u{1FAFF}]/u;

/** Problems with one write-up, as strings. `input` is the matching input item, if known. */
export function problemsFor(e, input) {
  const out = [];
  const id = e?.id ?? '?';
  const p = (m) => out.push(`${id}: ${m}`);
  if (!e || typeof e !== 'object') return [`${id}: not an object`];
  const keys = ['id', 'headline', 'where', 'summary', 'why_it_matters', 'innocent', 'settle', 'rule', 'signals', 'checkable'];
  for (const k of Object.keys(e)) if (!keys.includes(k)) p(`unknown field "${k}"`);
  for (const k of keys) if (!(k in e)) p(`missing "${k}"`);
  if (input && e.id !== input.id) p(`id does not match the input item (${input.id})`);
  for (const [k, max] of Object.entries(LIMITS)) {
    const v = e[k];
    if (k === 'rule' && v === null) continue;
    if (typeof v !== 'string' || !v.trim()) {
      p(`"${k}" must be a non-empty string${k === 'rule' ? ' or null' : ''}`);
      continue;
    }
    if (v.length > max) p(`"${k}" is ${v.length} characters; the limit is ${max}`);
    if (INTENT.test(v)) p(`"${k}" uses "${v.match(INTENT)[0]}", which alleges intent`);
    if (PEOPLE.test(v)) p(`"${k}" names or blames people`);
    if (SEVERITY.test(v) && k !== 'rule') p(`"${k}" uses the severity word "${v.match(SEVERITY)[0]}"`);
    if (OURS.test(v)) p(`"${k}" claims Seed42 checked something`);
    if (NOISE.test(v) && k !== 'rule') p(`"${k}" contains "!", "?" or emoji`);
    if (v !== v.trim() || /\s{2,}/.test(v)) p(`"${k}" has stray whitespace`);
  }
  if (typeof e.headline === 'string' && /\.$/.test(e.headline) === false) p('"headline" should end with a full stop');
  // The page's provenance line already says who reported it; the headline states the observation.
  if (typeof e.headline === 'string' && /^(The|This) source\b|^According to\b/.test(e.headline)) p('"headline" starts with attribution; the provenance line does that, state the observation');
  if (!Array.isArray(e.signals) || e.signals.length < 1 || e.signals.length > 2) p('"signals" must list 1 or 2 ids');
  else {
    for (const s of e.signals) if (!SIGNALS.includes(s)) p(`unknown signal "${s}"`);
    if (new Set(e.signals).size !== e.signals.length) p('"signals" repeats an id');
  }
  if (!['yes', 'partly', 'no'].includes(e.checkable)) p('"checkable" must be yes, partly or no');
  return out;
}
