/**
 * External flags: papers that another project has reported publicly and
 * Seed42 has not rerun. Imported in bulk by scripts/import/<source>.mjs into
 * src/data/flags/<source>.json and validated here, at build time.
 *
 * A flag is the source's claim, not ours: pages show its headline as a
 * quote, attributed, with a link back. Promote a flag to a case by
 * reproducing it (docs/AGENT_GUIDE.md, "Reproduce a flag").
 */
import { z } from 'astro/zod';
import { SIGNAL_IDS } from './taxonomy';

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const flagSchema = z.strictObject({
  /** "<source>:<the source's own id>", stable across imports. */
  id: z.string().regex(/^[a-z0-9-]+:[A-Za-z0-9._-]+$/),
  source: z.string(),
  /** The source's page for this report. */
  url: z.url(),
  /** Normalised: lowercase, no resolver prefix. */
  doi: z.string().regex(/^10\.\d{4,9}\/\S+$/),
  paper: z.strictObject({
    /** Missing for a few records; pages fall back to the DOI. */
    title: z.string().min(1).optional(),
    journal: z.string().optional(),
    year: z.number().int().optional(),
    citations: z.number().int().nonnegative().optional(),
    pmcid: z.string().optional(),
  }),
  signal: z.enum(SIGNAL_IDS),
  /** The source's own category name, kept so the mapping can be audited. */
  source_category: z.string().optional(),
  /** The source's severity scale, as published by the source. */
  severity: z.string().optional(),
  impact: z.enum(['changes-outcome', 'undermines-figure']).optional(),
  /** The source's headline, verbatim. Shown as a quote. */
  headline: z.string().min(1),
  notices: z.strictObject({ retracted: z.boolean(), corrected: z.boolean(), concern: z.boolean() }),
  pubpeer: z.url().optional(),
  /** When the source published the report. */
  reported: isoDay,
  /** When Seed42 first imported it. */
  first_seen: isoDay,
  /** When Seed42 last saw it listed by the source. */
  checked: isoDay,
  /** Set when the source stopped listing the report. The flag is kept. */
  gone: isoDay.optional(),
});
export type Flag = z.infer<typeof flagSchema>;

export interface FlagSource {
  id: string;
  label: string;
  url: string;
  /** One sentence, our words: how the source finds what it reports. */
  method: string;
  /** Where its machine-readable data comes from. */
  feed: string;
  importer: string;
}

/** Every source with an importer. Add one here when you add scripts/import/<id>.mjs. */
export const FLAG_SOURCES: Record<string, FlagSource> = {
  'audit-science': {
    id: 'audit-science',
    label: 'Audit Science',
    url: 'https://audit.science/',
    method:
      'Automated scanners compare images and plotted data, recompute statistics and check reagents against their targets; a separate review step confirms each finding before it is published.',
    feed: 'https://audit.science/rpc/findings.list',
    importer: 'scripts/import/audit-science.mjs',
  },
};

const files = import.meta.glob<{ default: unknown }>('../data/flags/*.json', { eager: true });

let cache: Flag[] | undefined;

/** All flags from all sources, validated. Throws with the file and record on a bad entry. */
export function getFlags(): Flag[] {
  if (cache) return cache;
  const out: Flag[] = [];
  for (const [path, mod] of Object.entries(files)) {
    const source = path.split('/').pop()!.replace(/\.json$/, '');
    if (!FLAG_SOURCES[source]) throw new Error(`${path}: no entry for "${source}" in FLAG_SOURCES`);
    const rows = mod.default;
    if (!Array.isArray(rows)) throw new Error(`${path}: expected a JSON array`);
    rows.forEach((row, i) => {
      const r = flagSchema.safeParse(row);
      if (!r.success) {
        throw new Error(`${path} record ${i} (${(row as { id?: string })?.id ?? '?'}): ${r.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}`);
      }
      if (r.data.source !== source) throw new Error(`${path} record ${i}: source "${r.data.source}" does not match the file name`);
      out.push(r.data);
    });
  }
  cache = out;
  return out;
}
