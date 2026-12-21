/**
 * The two vocabularies of the registry: what kind of anomaly (signal)
 * and where the case stands (status). Keep labels in sentence case.
 */

export const SIGNAL_IDS = [
  'rng-fingerprint',
  'duplicated-decimals',
  'duplicated-data',
  'derived-values',
  'image-reuse',
  'impossible-statistics',
  'reporting-error',
  'reagent-mismatch',
  'paper-mill-text',
] as const;
export type SignalId = (typeof SIGNAL_IDS)[number];

export const SIGNALS: Record<SignalId, { label: string; short: string; explain: string; innocent: string }> = {
  'rng-fingerprint': {
    label: 'Random-number fingerprint',
    short: 'RNG',
    explain:
      'Reported measurements match, digit for digit, the output of a common random-number generator run with a common seed (NumPy with seed 42, MATLAB defaults and so on), sometimes after simple rescaling.',
    innocent:
      'Placeholder values that were never replaced, or a simulation that was not labelled as one.',
  },
  'duplicated-decimals': {
    label: 'Duplicated decimals',
    short: 'Decimals',
    explain:
      'Values from groups that should be independent share the same digits after the decimal point, so their differences come out as whole numbers far more often than chance allows.',
    innocent: 'A spreadsheet formula that derived one column from another and was mislabelled.',
  },
  'duplicated-data': {
    label: 'Duplicated data',
    short: 'Data',
    explain:
      'A column, series or plot appears more than once under different labels: a different experiment, cohort, treatment or time point.',
    innocent: 'A shared control group that was not disclosed, or a copy-paste error when assembling figures.',
  },
  'derived-values': {
    label: 'Derived values',
    short: 'Derived',
    explain:
      'Numbers presented as independent measurements are exact arithmetic of other numbers in the paper: a third replicate that is the average of the first two, a control curve that is the treated curve shifted by a constant.',
    innocent: 'A computed column (a mean, a normalised series) labelled as raw data, or a template that was never filled with real values.',
  },
  'image-reuse': {
    label: 'Image reuse',
    short: 'Images',
    explain:
      'The same micrograph, blot or gel region appears in more than one place, sometimes cropped, rotated, mirrored or recoloured, standing for different conditions.',
    innocent: 'A representative image reused with a citation that was dropped, or a figure assembly mistake.',
  },
  'paper-mill-text': {
    label: 'Paper-mill text',
    short: 'Text',
    explain:
      'Language, structure or template features that match papers already retracted as products of commercial paper mills.',
    innocent: 'Text classifiers have false positives: a flag here is a prompt for review, never a finding on its own.',
  },
  'impossible-statistics': {
    label: 'Impossible statistics',
    short: 'Stats',
    explain:
      'Reported means, standard deviations, p-values or sample sizes that cannot all be true at once (GRIM, SPRITE, statcheck-style checks).',
    innocent: 'Rounding, typos, or an unreported exclusion of participants.',
  },
  'reporting-error': {
    label: 'Reporting error',
    short: 'Reporting',
    explain:
      'Numbers in the paper disagree with each other or with its own data: a percentage that does not match its counts, a statistic that comes out differently when recomputed from the source data.',
    innocent: 'Arithmetic or transcription mistakes. Most reporting errors are honest; what matters is whether a conclusion depends on the number.',
  },
  'reagent-mismatch': {
    label: 'Reagent mismatch',
    short: 'Reagent',
    explain:
      'A primer, antibody or cell line does not match what the paper says it targets, for example a primer sequence that does not bind the named gene.',
    innocent: 'A typo in a sequence table, or a reagent renamed by its supplier.',
  },
};

export const STATUS_IDS = [
  'flagged',
  'reproduced',
  'responded',
  'concern',
  'corrected',
  'retracted',
  'explained',
  'withdrawn',
] as const;
export type StatusId = (typeof STATUS_IDS)[number];

export const STATUSES: Record<StatusId, { label: string; explain: string }> = {
  flagged: {
    label: 'Flagged',
    explain: 'Someone has reported the anomaly publicly. Seed42 has not yet reproduced it.',
  },
  reproduced: {
    label: 'Reproduced',
    explain: 'A Seed42 editor has reproduced the anomaly from the public data or figures.',
  },
  responded: {
    label: 'Authors responded',
    explain: 'The authors have replied. Their response is quoted on the case page.',
  },
  concern: {
    label: 'Expression of concern',
    explain: 'The journal has published an expression of concern, warning readers while it investigates.',
  },
  corrected: {
    label: 'Corrected',
    explain: 'The journal has published a correction.',
  },
  retracted: {
    label: 'Retracted',
    explain: 'The journal has retracted the paper.',
  },
  explained: {
    label: 'Explained',
    explain: 'There is a credible innocent explanation. The entry stays up so the record is complete.',
  },
  withdrawn: {
    label: 'Withdrawn',
    explain: 'The finder or Seed42 withdrew the flag, for example because the match did not hold up. The entry stays up, struck through, so the record is complete.',
  },
};

export const SITE = {
  name: 'Seed42',
  tagline: 'An open registry of anomalies in published science',
  repo: 'https://github.com/metaforismo/seed42',
  url: 'https://seed42.vercel.app',
};

export const newCaseUrl = `${SITE.repo}/issues/new?template=case.yml`;
export const newLeadUrl = `${SITE.repo}/issues/new?template=lead.yml`;
export const replyUrl = `${SITE.repo}/issues/new?template=right-of-reply.yml`;
/** The update form, for news about a case or an error in its entry. */
export const newUpdateUrl = `${SITE.repo}/issues/new?template=update.yml`;
export const newSweepUrl = `${SITE.repo}/issues/new?template=sweep.yml`;
/** Update form prefilled for one case: news about the paper, or an error in the entry. id like "S42-0001". */
export const updateUrl = (id: string) =>
  `${SITE.repo}/issues/new?template=update.yml&case=${encodeURIComponent(id)}&title=${encodeURIComponent(`[Update ${id}] `)}`;
/** Right-of-reply form prefilled for one case. */
export const replyUrlFor = (id: string) =>
  `${replyUrl}&case=${encodeURIComponent(id)}&title=${encodeURIComponent(`[Reply] ${id}`)}`;

export interface SubmitLinkOpts {
  kind?: 'case' | 'update' | 'lead' | 'sweep' | 'reply';
  doi?: string;
  caseId?: string;
  reproduces?: string[];
  flag?: string;
  type?: 'status-change' | 'new-evidence' | 'response' | 'correction' | 'withdrawal' | 'not-reproduced';
}

/** Relative URL for the interactive submission workbench, with optional prefill query params. */
export function submitUrl(opts: SubmitLinkOpts = {}): string {
  const p = new URLSearchParams();
  if (opts.kind) p.set('kind', opts.kind);
  if (opts.doi) p.set('doi', opts.doi);
  if (opts.caseId) p.set('case', opts.caseId);
  if (opts.reproduces?.length) p.set('reproduces', opts.reproduces.join(','));
  if (opts.flag) p.set('flag', opts.flag);
  if (opts.type) p.set('type', opts.type);
  const qs = p.toString();
  return qs ? `/submit?${qs}` : '/submit';
}

export const pubpeerSearchUrl = (doi: string) => `https://pubpeer.com/search?q=${encodeURIComponent(doi)}`;
export const crossrefApiUrl = (doi: string) => `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
export const existingIssuesUrl = (doi: string) => `${SITE.repo}/issues?q=${encodeURIComponent(`"${doi}" in:body`)}`;

export const fmtDate = (d: Date) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
