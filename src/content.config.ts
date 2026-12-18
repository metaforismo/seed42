import { defineCollection } from 'astro:content';
import { glob, file } from 'astro/loaders';
import { z } from 'astro/zod';
import { SIGNAL_IDS, STATUS_IDS } from './lib/taxonomy';

const source = z.object({
  label: z.string(),
  url: z.url(),
});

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
  schema: z.object({
    claim: z.string(),
    signals: z.array(z.enum(SIGNAL_IDS)).min(1),
    seen: z.coerce.date(),
    sources: z.array(source).min(1),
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
