/** Number formatting shared by the home page and /stats. No imports, so it is safe to bundle for the browser. */
export const fmtInt = (n: number) => n.toLocaleString('en-GB');
export const plural = (n: number, one: string, many = `${one}s`) => `${fmtInt(n)} ${n === 1 ? one : many}`;

/** A share of the whole. Small shares keep a decimal, and a non-zero share never rounds down to 0%. */
export function fmtShare(n: number, of: number): string {
  if (!of || !n) return '0%';
  const p = (n / of) * 100;
  if (p < 0.1) return '<0.1%';
  if (n < of && p > 99.9) return '>99.9%';
  return `${p.toFixed(1)}%`;
}

/** The facts about one publication year, as shown in the chart's readout and in each bar's accessible name. */
export const yearFacts = (y: { total: number; retracted: number; cases: number; changes_outcome: number }) =>
  [
    plural(y.total, 'paper'),
    `${fmtInt(y.retracted)} retracted`,
    plural(y.cases, 'Seed42 case'),
    `${fmtInt(y.changes_outcome)} outcome-changing`,
  ];

export const papersSearchUrl = (q: string) => `/papers?q=${encodeURIComponent(q)}`;
/** The papers of exactly one journal (canonical name), not a text search. */
export const papersJournalUrl = (journal: string) => `/papers?journal=${encodeURIComponent(journal)}`;
