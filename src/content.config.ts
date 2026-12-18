import { defineCollection } from 'astro:content';
import { glob, file } from 'astro/loaders';
import { z } from 'astro/zod';
import { SIGNAL_IDS, STATUS_IDS } from './lib/taxonomy';

const source = z.object({
  label: z.string(),
  url: z.url(),
  /** A snapshot (web.archive.org, archive.today) for sources that may disappear, such as social posts. */
  archived: z.url().optional(),
});

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * A case is one published paper with a specific, checkable anomaly.
 * File name = case id, e.g. src/content/cases/s42-0001.md
 */
const cases = defineCollection({
  loader: glob({ base: './src/content/cases', pattern: '**/*.md' }),
  schema: z.object({
    headline: z.string().describe('One plain sentence: what does not add up.'),
    paper: z.object({
      title: z.string(),
      authors: z.string().optional().describe('As in a citation: "Lesné S. et al."'),
      journal: z.string(),
      year: z.number().int(),
      doi: z.string(),
      citations: z
        .object({ count: z.number().int(), source: z.string(), asOf: z.coerce.date() })
        .optional(),
      /** Other papers involved in the same anomaly, e.g. the earlier paper an image first appeared in. */
      related: z
        .array(
          z.object({
            doi: z.string(),
            title: z.string().optional(),
            relation: z.enum(['earlier-source', 'also-affected', 'notice', 'other']),
          }),
        )
        .optional(),
    }),
    field: z.string(),
    signals: z.array(z.enum(SIGNAL_IDS)).min(1),
    status: z.enum(STATUS_IDS),
    foundBy: z.object({
      name: z.string(),
      tool: z.string().optional(),
      url: z.url().optional(),
    }),
    reported: z.coerce.date(),
    history: z
      .array(
        z.object({
          date: z.coerce.date(),
          status: z.enum(STATUS_IDS),
          note: z.string(),
          url: z.url().optional(),
        }),
      )
      .min(1),
    evidence: z
      .object({
        caption: z.string(),
        columns: z.array(z.string()),
        rows: z.array(z.array(z.string())),
      })
      .optional(),
    response: z
      .object({
        date: z.coerce.date(),
        by: z.string().describe('Who responded, by role: "Senior author", "The journal"'),
        kind: z.enum(['quote', 'summary']).describe('quote = verbatim; summary = our paraphrase of a linked source'),
        text: z.string(),
        url: z.url().optional(),
      })
      .optional(),
    /** A deterministic check anyone can rerun on the public files. */
    reproduce: z
      .object({
        script: z.url(),
        command: z.string(),
        result: z.string(),
        date: z.coerce.date(),
      })
      .optional(),
    sources: z.array(source).min(1),
    /** Optional structure for "The check" on the case page, when evidence and reproduce do not say it. */
    check: z
      .object({
        /** One sentence: the rule that was tested. */
        rule: z.string().optional(),
        /** e.g. "replicate 3 = (replicate 1 + replicate 2) ÷ 2" */
        formula: z.string().optional(),
        chance: z.object({ text: z.string(), expected: z.string(), observed: z.string() }).optional(),
      })
      .optional(),
    /** Ids of imported flags this case reproduces, e.g. "audit-science:9407". */
    reproduces: z.array(z.string().regex(/^[a-z0-9-]+:[A-Za-z0-9._-]+$/)).optional(),
    /** What specific evidence would resolve this case. Falls back to a generic line per signal. */
    settle: z.string().optional(),
    /** Corrections to this entry itself (not to the paper). Never rewrite history silently. */
    changelog: z.array(z.object({ date: z.coerce.date(), note: z.string() })).optional(),
  })
  .superRefine((d, ctx) => {
    for (let i = 1; i < d.history.length; i++) {
      if (d.history[i].date < d.history[i - 1].date)
        ctx.addIssue({ code: 'custom', path: ['history', i, 'date'], message: 'history must be in date order, oldest first' });
    }
    const last = d.history.at(-1)!;
    if (last.status !== d.status)
      ctx.addIssue({
        code: 'custom',
        path: ['status'],
        message: `status "${d.status}" must match the last history entry ("${last.status}" on ${day(last.date)})`,
      });
    if (d.response?.kind === 'quote' && !d.response.url)
      ctx.addIssue({ code: 'custom', path: ['response', 'url'], message: 'a verbatim quote needs a url to the source' });
    if (d.reproduce && !d.history.some((h) => h.status === 'reproduced') && d.status === 'flagged')
      ctx.addIssue({ code: 'custom', path: ['status'], message: 'a case with a reproduce block should not still be "flagged"' });
  }),
});

/**
 * A sweep is a large automated scan that flags many papers at once.
 */
const sweeps = defineCollection({
  loader: glob({ base: './src/content/sweeps', pattern: '**/*.md' }),
  schema: z.object({
    name: z.string(),
    by: z.string(),
    published: z.coerce.date(),
    signals: z.array(z.enum(SIGNAL_IDS)).min(1),
    scanned: z.string().describe('Human-readable, e.g. "about 1 million papers"'),
    flagged: z.string(),
    method: z.string(),
    caveat: z.string(),
    sources: z.array(source).min(1),
  }),
});

/**
 * A lead is a public claim that is not yet tied to a specific paper.
 * Leads never name authors.
 */
const leads = defineCollection({
  loader: file('./src/data/leads.yaml'),
  schema: z
    .object({
      claim: z.string(),
      signals: z.array(z.enum(SIGNAL_IDS)).min(1),
      seen: z.coerce.date(),
      status: z.enum(['open', 'promoted', 'dropped']).default('open'),
      /** Case ids (lowercase, e.g. s42-0007) this lead became. */
      cases: z.array(z.string().regex(/^s42-\d{4}$/)).optional(),
      /** Why a lead was dropped. */
      reason: z.string().optional(),
      sources: z.array(source).min(1),
    })
    .superRefine((l, ctx) => {
      if (l.status === 'promoted' && !l.cases?.length)
        ctx.addIssue({ code: 'custom', path: ['cases'], message: 'a promoted lead must list the case ids it became' });
      if (l.status === 'dropped' && !l.reason)
        ctx.addIssue({ code: 'custom', path: ['reason'], message: 'a dropped lead must say why' });
    }),
});

/**
 * Other projects doing this work. Seed42 links to them; it does not replace them.
 */
const projects = defineCollection({
  loader: file('./src/data/projects.yaml'),
  schema: z.object({
    name: z.string(),
    url: z.url(),
    what: z.string(),
  }),
});

export const collections = { cases, sweeps, leads, projects };
