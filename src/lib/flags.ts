/**
 * External flags: papers that another project has reported publicly and
 * Seed42 has not rerun. Imported in bulk by scripts/import/<source>.mjs into
 * src/data/flags/<source>.json and validated here, at build time.
 *
 * A flag is the source's claim, not ours. Editors restate it in our format
 * (getWriteups, below); until then pages show the source's headline as a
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
  /** The source's headline, verbatim, shown as a quote; or, when it broke our wording rules, a neutral line of ours. */
  headline: z.string().min(1).max(220),
  /** true when the importer replaced the source's headline (see conformHeadline in scripts/import/lib.mjs). */
  headline_generated: z.boolean().optional(),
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

/**
 * Journal notices on papers the registry holds (retractions, expressions of
 * concern, corrections, reinstatements), imported by scripts/import/retraction-watch.mjs
 * into src/data/notices/<source>.json. Facts, not claims: they set a paper's status.
 */
export const noticeSchema = z.strictObject({
  doi: z.string().regex(/^10\.\d{4,9}\/\S+$/),
  type: z.enum(['retraction', 'concern', 'correction', 'reinstatement']),
  date: isoDay,
  /** The notice's own DOI, when it has one. */
  notice_doi: z.string().optional(),
  source: z.string(),
  source_id: z.string(),
});
export type Notice = z.infer<typeof noticeSchema>;

export const NOTICE_SOURCES: Record<string, { label: string; url: string }> = {
  'retraction-watch': { label: 'Retraction Watch Database', url: 'https://retractiondatabase.org/' },
};

const noticeFiles = import.meta.glob<{ default: unknown }>('../data/notices/*.json', { eager: true });
let noticeCache: Notice[] | undefined;

export function getNotices(): Notice[] {
  if (noticeCache) return noticeCache;
  const out: Notice[] = [];
  for (const [path, mod] of Object.entries(noticeFiles)) {
    const rows = mod.default;
    if (!Array.isArray(rows)) throw new Error(`${path}: expected a JSON array`);
    rows.forEach((row, i) => {
      const r = noticeSchema.safeParse(row);
      if (!r.success) throw new Error(`${path} record ${i}: ${r.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}`);
      if (!NOTICE_SOURCES[r.data.source]) throw new Error(`${path} record ${i}: unknown notice source "${r.data.source}"`);
      out.push(r.data);
    });
  }
  return (noticeCache = out);
}

/**
 * Rechecks: independent reruns of imported flags that did not become a case because they did
 * not hold, or held only in part. Written by editors in src/data/rechecks.json; see docs/TRIAGE.md.
 */
export const recheckSchema = z.strictObject({
  id: z.string().regex(/^R-\d{4}$/),
  doi: z.string().regex(/^10\.\d{4,9}\/\S+$/),
  flags: z.array(z.string().regex(/^[a-z0-9-]+:[A-Za-z0-9._-]+$/)).min(1),
  result: z.enum(['not-reproduced', 'partly-reproduced']),
  date: isoDay,
  /** What was rerun, on which files, and what came out. Our words, no names. */
  note: z.string().min(1),
  /** The agent or person, with the tool and model. */
  by: z.string(),
  /** The issue where the rerun was submitted and reviewed. */
  url: z.url(),
  script: z.url().optional(),
});
export type Recheck = z.infer<typeof recheckSchema>;

import rechecksFile from '../data/rechecks.json';

export function getRechecks(): Recheck[] {
  const rows = (rechecksFile as { rechecks: unknown[] }).rechecks;
  return rows.map((row, i) => {
    const r = recheckSchema.safeParse(row);
    if (!r.success) throw new Error(`src/data/rechecks.json record ${i}: ${r.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}`);
    return r.data;
  });
}

/**
 * Seed42 write-ups of imported flags: the source's report restated in our format and voice
 * (what was reported, where, why it matters, the innocent explanation, what would settle it).
 * Written and reviewed under docs/EDITORIAL.md, merged by scripts/editorial/merge.mjs into
 * src/data/editorial/<source>.json. A write-up restates; it never claims we reran anything.
 */
export const writeupSchema = z.strictObject({
  headline: z.string().min(1).max(200),
  where: z.string().min(1).max(220),
  summary: z.string().min(1).max(600),
  why_it_matters: z.string().min(1).max(300),
  innocent: z.string().min(1).max(300),
  settle: z.string().min(1).max(200),
  /** The check as a one-line rule, when there is one ("col O = col P, 1,024 of 1,024 values"). */
  rule: z.string().min(1).max(120).nullable(),
  signals: z.array(z.enum(SIGNAL_IDS)).min(1).max(2),
  /** Can the claim be rerun from public files: yes, partly, or no (needs the authors' raw data). */
  checkable: z.enum(['yes', 'partly', 'no']),
  reviewed: isoDay,
  by: z.string(),
  /** First 12 hex of sha256 of the source headline it was written from; see scripts/editorial/merge.mjs. */
  source_sha: z.string().regex(/^[0-9a-f]{12}$/),
});
export type Writeup = z.infer<typeof writeupSchema>;

const editorialFiles = import.meta.glob<{ default: unknown }>('../data/editorial/*.json', { eager: true });
let writeupCache: Map<string, Writeup> | undefined;

/** Write-ups keyed by flag id ("audit-science:9407"). */
export function getWriteups(): Map<string, Writeup> {
  if (writeupCache) return writeupCache;
  const out = new Map<string, Writeup>();
  for (const [path, mod] of Object.entries(editorialFiles)) {
    const doc = mod.default as { source?: string; entries?: Record<string, unknown> };
    if (!doc?.entries || typeof doc.entries !== 'object') throw new Error(`${path}: expected { source, entries }`);
    for (const [id, row] of Object.entries(doc.entries)) {
      if (!id.startsWith(`${doc.source}:`)) throw new Error(`${path}: ${id} does not belong to source "${doc.source}"`);
      const r = writeupSchema.safeParse(row);
      if (!r.success) throw new Error(`${path} ${id}: ${r.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; ')}`);
      out.set(id, r.data);
    }
  }
  return (writeupCache = out);
}
