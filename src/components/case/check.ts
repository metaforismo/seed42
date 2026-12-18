/**
 * Everything the case page's "The check" section needs that is not already in the case file.
 *
 * Nothing here is a claim about a specific paper:
 *  - RULES says, per signal, what rule a check of that kind tests (the same way settle.ts says what would settle it);
 *  - fullDataFor() reads the real data file behind S42-0001 and counts the rows that obey the rule;
 *  - a case can later carry its own `check` block (see the report to the architect), which wins over both.
 */
import type { SignalId } from '../../lib/taxonomy';
import { pairs, total, same, identical, dec } from '../home/evidence';

/** An optional, structured check on a case. Every field is optional; what is missing falls back to RULES. */
export interface CheckBlock {
  /** One plain sentence: the rule that was tested. */
  rule?: string;
  /** The rule as a formula, set in the data font. */
  formula?: string;
  /** What chance would produce, in one sentence, and the two numbers to set side by side. */
  chance?: { text: string; expected: string; observed: string };
}

export const RULES: Record<SignalId, { rule: string; formula?: string }> = {
  'rng-fingerprint': {
    rule: 'Every reported value equals the next number a common random-number generator prints after it is started with a common seed, allowing for simple rescaling.',
    formula: 'value[i] = np.random.rand()[i]  after  np.random.seed(42)',
  },
  'duplicated-decimals': {
    rule: 'Values from groups that should be independent share every digit after the decimal point, so each pair differs by a whole number.',
    formula: 'A − B is a whole number',
  },
  'duplicated-data': {
    rule: 'A series that is labelled as a different experiment is identical, value for value, to another one.',
    formula: 'series 1 = series 2',
  },
  'derived-values': {
    rule: 'A value presented as a separate measurement is exact arithmetic of other values in the paper.',
    formula: 'replicate 3 = (replicate 1 + replicate 2) ÷ 2',
  },
  'image-reuse': {
    rule: 'A region of one figure image matches a region of another, after allowing for crop, rotation, mirroring and recolouring.',
  },
  'impossible-statistics': {
    rule: 'The reported statistics cannot all be true together for the stated sample.',
    formula: 'mean × n is a whole number',
  },
  'reporting-error': {
    rule: 'A number in the paper is recomputed from the counts or data the paper gives, and compared with the printed one.',
    formula: 'printed value = recomputed value',
  },
  'reagent-mismatch': {
    rule: 'The reagent’s sequence or catalogue record is checked against the target the paper names.',
  },
  'paper-mill-text': {
    rule: 'The text is scored against papers already retracted as paper-mill products. A score is a prompt for a person to read, not a finding.',
  },
};

export const isCommand = (s: string) => /^(python3?|node|npm|npx|bash|sh|Rscript|julia|make|\.\/)\b/.test(s.trim());

/**
 * The full data behind S42-0001: one cell per (day, mouse) pair, so the page can show how many of the
 * rows obey the rule, not only the eight that fit on screen. Returns undefined for every other case.
 */
export function fullDataFor(caseId: string) {
  if (caseId.toLowerCase() !== 's42-0001') return undefined;
  const places = dec(pairs[0].a).length;
  const days = [...new Set(pairs.map((p) => p.day))];
  const mice = [...new Set(pairs.map((p) => p.mouse))];
  const offsets = pairs.filter((p) => p.match && !p.identical).map((p) => Math.abs(p.gap));
  return {
    total,
    same,
    identical,
    differByWhole: same - identical,
    places,
    days,
    mice,
    pairs,
    misses: pairs.filter((p) => !p.match),
    lowestGap: Math.min(...offsets),
    highestGap: Math.max(...offsets),
    /** Probability that one pair shares its decimals if the two values are independent. */
    perPair: 1 / 10 ** places,
    expected: total / 10 ** places,
  };
}

const nf = (n: number) => n.toLocaleString('en-GB');
export const fmtChance = (n: number) => (n < 0.001 ? n.toPrecision(1) : String(+n.toFixed(4)));
export { nf };
