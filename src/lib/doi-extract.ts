/**
 * Universal DOI extractor and normaliser.
 *
 * Pure TypeScript with zero Node-only imports so both the browser (/check)
 * and Node CLIs (scripts/check-dois.mjs) share the exact same logic.
 */

export interface ExtractedDoi {
  doi: string;
  raw: string;
  count: number;
  line?: number;
}

const PUBLISHER_SUFFIX = /\/(?:full|pdf|epdf|abstract|fulltext|figures|references|suppinfo)$/i;
const VALID_DOI = /^10\.\d{4,9}\/\S+$/;

// Matches bare DOIs, https://(dx.)?doi.org/..., doi:..., and percent-encoded
// Springer/Nature ESM DOIs (e.g. art%3A10.1038%2Fs41467-020-18262-6/MediaObjects/...).
const DOI_PATTERN =
  /(?<![0-9.])(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}(?:%2[fF][^\s"'`{}[\],?#/<>)]+|\/[^\s"'`{}[\],?#]+)/gi;

const BRACKET_PAIRS: ReadonlyArray<[open: string, close: string]> = [
  ['(', ')'],
  ['[', ']'],
  ['{', '}'],
  ['<', '>'],
];

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function countChar(str: string, ch: string): number {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === ch) count++;
  }
  return count;
}

function hasUnbalancedTrailingBracket(value: string): boolean {
  const last = value[value.length - 1];
  for (const [open, close] of BRACKET_PAIRS) {
    if (last === close) {
      return countChar(value, close) > countChar(value, open);
    }
  }
  return false;
}

/**
 * Normalise a raw DOI token or DOI URL to lowercase canonical form,
 * or return null if it is not a valid DOI.
 */
export function normaliseDoi(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;

  let s = raw.trim();
  if (!s) return null;

  // Strip leading enclosing quotes/brackets before prefix detection.
  s = s.replace(/^["'(<[{]+/, '');

  // Decode URI-encoded prefixes/slashes safely (e.g. %2F, %3A).
  s = safeDecode(s).trim();

  // Strip resolver URL, doi: scheme, or Springer art: prefix.
  s = s
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .replace(/^art:/i, '')
    .trim();

  // Strip URL query string and hash fragment.
  const qIdx = s.indexOf('?');
  if (qIdx !== -1) s = s.slice(0, qIdx);
  const hIdx = s.indexOf('#');
  if (hIdx !== -1) s = s.slice(0, hIdx);

  // Iteratively trim trailing sentence punctuation, unbalanced closing brackets,
  // and common publisher view suffixes.
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(/[.,;:'"!\s]+$/, '');
    while (s.length > 0 && hasUnbalancedTrailingBracket(s)) {
      s = s.slice(0, -1);
    }
    s = s.replace(PUBLISHER_SUFFIX, '');
  }

  s = s.toLowerCase();
  if (!VALID_DOI.test(s)) return null;
  return s;
}

/**
 * Extract, normalise, and deduplicate all DOIs found in arbitrary text
 * (plain lists, BibTeX, RIS, Markdown links, publisher URLs, JSON, CSV).
 *
 * Preserves order of first appearance, counts occurrences, and records
 * the 1-based line number and raw matched token of the first occurrence.
 */
export function extractDois(text: string): ExtractedDoi[] {
  if (!text || typeof text !== 'string') return [];

  const byDoi = new Map<string, ExtractedDoi>();
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;
    DOI_PATTERN.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = DOI_PATTERN.exec(line)) !== null) {
      const raw = match[0];
      const doi = normaliseDoi(raw);
      if (!doi) continue;

      const existing = byDoi.get(doi);
      if (existing) {
        existing.count++;
      } else {
        byDoi.set(doi, { doi, raw, count: 1, line: lineNumber });
      }
    }
  }

  return [...byDoi.values()];
}

/**
 * Group DOIs by their lookup shard key so callers fetch each shard at most once.
 */
export function groupByShard(dois: string[], shardFn: (doi: string) => string): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const doi of dois) {
    const shard = shardFn(doi);
    let bucket = groups.get(shard);
    if (!bucket) {
      bucket = [];
      groups.set(shard, bucket);
    }
    bucket.push(doi);
  }
  return groups;
}
