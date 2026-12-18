import type { SignalId, StatusId } from '../../lib/taxonomy';

/**
 * "What would settle it": one plain line per kind of anomaly, written about the method and never about
 * a person. It is the generic way each signal is resolved, so it makes no claim about a specific paper.
 * A case can later override this with its own `settle` field (see the report to the architect).
 */
export const SETTLE_BY_SIGNAL: Record<SignalId, string> = {
  'rng-fingerprint': 'The original measurements or lab records, compared with the published values.',
  'duplicated-decimals': 'The raw files behind both columns, showing whether the values were measured or derived.',
  'duplicated-data': 'The original files for each figure, showing whether the two series come from the same measurements.',
  'derived-values': 'The raw measurement files, showing whether the values were measured separately or computed from each other.',
  'image-reuse': 'The original, uncropped acquisitions for each panel.',
  'reporting-error': 'A recalculation from the source data, or a correction that states the right numbers and whether the conclusion changes.',
  'reagent-mismatch': 'The reagent’s catalogue record or a sequence check, and whether experiments using it need repeating.',
  'paper-mill-text': 'A manual read of the paper by an editor or the journal, since a text match alone is not a finding.',
  'impossible-statistics': 'The underlying data, or a corrected set of summary statistics from the authors.',
};

/** Statuses where the question has already been answered, in one way or another. */
export const SETTLED: Partial<Record<StatusId, string>> = {
  retracted: 'The journal has retracted the paper. Its notice is the final word; read it under History.',
  corrected: 'The journal has published a correction. Check whether it addresses the anomaly shown here.',
  explained: 'An innocent explanation has been given. The entry stays up so the record is complete.',
  withdrawn: 'The flag was withdrawn. The entry stays up so the record is complete.',
  concern: 'The journal’s investigation. Its outcome will be added to History.',
};

export function settleLine(signals: SignalId[], status: StatusId): { text: string; settled: boolean } {
  const done = SETTLED[status];
  if (done) return { text: done, settled: status !== 'concern' };
  const first = signals[0];
  return { text: SETTLE_BY_SIGNAL[first], settled: false };
}
