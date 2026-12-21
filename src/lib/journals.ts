/**
 * Canonical journal naming and matching helpers.
 * Pure, browser-safe and Node-safe (no node:* imports).
 */

export const JOURNAL_ALIASES: Record<string, string> = {
  'nat commun': 'Nature Communications',
  'cell death dis': 'Cell Death & Disease',
  'redox biol': 'Redox Biology',
  'sci rep': 'Scientific Reports',
  'sci adv': 'Science Advances',
  'nat cell biol': 'Nature Cell Biology',
  'nat med': 'Nature Medicine',
  'nat mater': 'Nature Materials',
  'nat neurosci': 'Nature Neuroscience',
  'nat genet': 'Nature Genetics',
  'nat biotechnol': 'Nature Biotechnology',
  'nat chem': 'Nature Chemistry',
  'nat chem biol': 'Nature Chemical Biology',
  'nat struct mol biol': 'Nature Structural & Molecular Biology',
  'nat microbiol': 'Nature Microbiology',
  'nat energy': 'Nature Energy',
  'commun biol': 'Communications Biology',
  'mol cancer': 'Molecular Cancer',
  'cell rep': 'Cell Reports',
  'j exp med': 'Journal of Experimental Medicine',
  'j exp clin cancer res': 'Journal of Experimental & Clinical Cancer Research',
  'journal of experimental & clinical cancer research : cr': 'Journal of Experimental & Clinical Cancer Research',
  'proc natl acad sci u s a': 'PNAS',
  'proceedings of the national academy of sciences': 'PNAS',
  'plos one': 'PLOS ONE',
  'plos biol': 'PLOS Biology',
  'plos biology': 'PLOS Biology',
  'plos genet': 'PLOS Genetics',
  'plos genetics': 'PLOS Genetics',
  'plos pathog': 'PLOS Pathogens',
  'plos pathogens': 'PLOS Pathogens',
  elife: 'eLife',
};

/** Trim, collapse whitespace, and map known abbreviations/aliases to their canonical journal name. */
export function canonicalJournal(raw: string): string {
  const clean = raw.trim().replace(/\s+/g, ' ');
  const key = clean.toLowerCase();
  return JOURNAL_ALIASES[key] ?? clean;
}

/** Lowercase canonical journal name for exact case-insensitive matching. */
export function journalKey(raw: string): string {
  return canonicalJournal(raw).toLowerCase();
}
