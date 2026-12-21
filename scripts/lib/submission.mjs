/**
 * Shared submission parser and validator for Seed42 GitHub issues.
 * Handles agent JSON submissions, human web-form submissions, and [Reply] author replies.
 *
 * Security rule: issue titles and bodies are untrusted input. This module never executes
 * anything from them, and every untrusted value echoed back goes through safe().
 */
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import { normaliseDoi } from '../../src/lib/doi-extract.ts';

export const SIGNAL_LABEL_TO_ID = {
  'random-number fingerprint': 'rng-fingerprint',
  'duplicated decimals': 'duplicated-decimals',
  'duplicated data': 'duplicated-data',
  'derived values': 'derived-values',
  'image reuse': 'image-reuse',
  'impossible statistics': 'impossible-statistics',
  'reporting error': 'reporting-error',
  'reagent mismatch': 'reagent-mismatch',
  'paper-mill text': 'paper-mill-text',
};

export const SIGNAL_IDS = Object.values(SIGNAL_LABEL_TO_ID);

const UPDATE_LABEL_TO_TYPE = {
  'the journal retracted, corrected or flagged the paper': 'status-change',
  'the authors or the journal responded publicly': 'response',
  'new evidence': 'new-evidence',
  'the seed42 entry contains an error': 'correction',
  'the anomaly no longer holds (withdrawal)': 'withdrawal',
  'i reran a flag and it did not hold': 'not-reproduced',
};

export const PREFIX = /^\[(Case|Lead|Sweep|Reply|Update(?: (S42-\d{4}))?)\]\s*\S/;
export const DOI_RE = /^10\.\d{4,9}\/\S+$/;
export const CASE_ID_RE = /^S42-\d{4}$/;
export const FLAG_ID_RE = /^[a-z0-9-]+:[A-Za-z0-9._-]+$/;

const BANNED_RE = /\b(fraud\w*|fake[ds]?|faking|fabricat\w*)\b/i;
const PERSON_NAME_RE = /\bet al\b|\b(Dr|Prof)\.? [A-Z]/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PLACEHOLDER_SHA_RE = /^([0-9a-f])\1{63}$/i;
const URL_RE = /https:\/\/[^\s<>)\]]+/gi;
const SHA256_RE = /\b[a-f0-9]{64}\b/gi;

const MAX_BODY_CHARS = 200_000;

/** Normalise a DOI using the shared extractor, keeping a lowercase fallback for non-DOI strings. */
export function normDoi(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  return (
    normaliseDoi(s) ??
    s
      .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
      .replace(/^doi:\s*/i, '')
      .toLowerCase()
  );
}

/**
 * Anything taken from the issue and echoed back in a bot comment goes through safe():
 * short, no backticks or newlines, wrapped in inline code so it cannot carry @mentions or links.
 */
export function safe(v, max = 40) {
  const str = String(v ?? '')
    .replace(/[`\r\n]/g, '')
    .slice(0, max);
  return `\`${str || ' '}\``;
}

function stripQuotes(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('>'))
    .join('\n')
    .replace(/"[^"]*"|“[^”]*”/g, '');
}

function findBannedWord(text) {
  if (!text) return null;
  const m = stripQuotes(text).match(BANNED_RE);
  return m ? m[0] : null;
}

function findEmail(text) {
  if (!text) return null;
  const withoutUrls = String(text).replace(URL_RE, ' ');
  const m = withoutUrls.match(EMAIL_RE);
  return m ? m[0] : null;
}

function findPersonName(text) {
  if (!text) return null;
  const m = stripQuotes(text).match(PERSON_NAME_RE);
  return m ? m[0] : null;
}

function cleanUrl(u) {
  return u.replace(/[.,;:!?'"\])>]+$/, '');
}

function extractUrls(text) {
  if (!text) return [];
  const seen = new Set();
  for (const m of String(text).matchAll(URL_RE)) {
    const u = cleanUrl(m[0]);
    if (u.startsWith('https://')) seen.add(u);
  }
  return [...seen];
}

function extractFlagIds(text) {
  if (!text) return [];
  const withoutUrls = String(text).replace(URL_RE, ' ');
  const seen = new Set();
  for (const m of withoutUrls.matchAll(/\b([a-z0-9][a-z0-9-]*:[A-Za-z0-9._-]+)\b/gi)) {
    const candidate = m[1];
    if (/^doi:/i.test(candidate)) continue;
    if (FLAG_ID_RE.test(candidate.toLowerCase())) {
      seen.add(candidate.toLowerCase());
    }
  }
  return [...seen];
}

function extractEvidenceFiles(text) {
  if (!text) return [];
  const lines = String(text).split(/\r?\n/);
  const files = [];
  const seenShas = new Set();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const urls = extractUrls(line);
    const shas = [...line.matchAll(SHA256_RE)].map((m) => m[0].toLowerCase());

    if (urls.length > 0) {
      let sha = shas[0] ?? null;
      if (!sha && i + 1 < lines.length && extractUrls(lines[i + 1]).length === 0) {
        const nextShas = [...lines[i + 1].matchAll(SHA256_RE)].map((m) => m[0].toLowerCase());
        if (nextShas.length === 1) {
          sha = nextShas[0];
          i++;
        }
      }
      if (sha) seenShas.add(sha);
      files.push({ url: urls[0], sha256: sha });
      for (const extraUrl of urls.slice(1)) {
        files.push({ url: extraUrl, sha256: null });
      }
    } else {
      for (const sha of shas) {
        if (!seenShas.has(sha)) {
          seenShas.add(sha);
          files.push({ url: null, sha256: sha });
        }
      }
    }
  }
  return files;
}

/**
 * Parse GitHub issue form Markdown (`### <Heading>\n\n<value>`) into a structured object.
 * Ignores `_No response_` placeholders.
 */
export function parseHumanForm(body) {
  const normalized = String(body ?? '').replace(/\r\n/g, '\n');
  const rawSections = {};
  const headingRe = /^###\s+(.+?)\s*$/gm;
  const matches = [...normalized.matchAll(headingRe)];

  for (let i = 0; i < matches.length; i++) {
    const heading = matches[i][1].trim();
    const start = matches[i].index + matches[i][0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : normalized.length;
    const value = normalized.slice(start, end).trim();
    if (!value || /^_no response_$/i.test(value)) continue;
    rawSections[heading] = value;
  }

  const get = (...headings) => {
    for (const h of headings) {
      if (rawSections[h]) return rawSections[h];
      const lower = h.toLowerCase();
      for (const [k, v] of Object.entries(rawSections)) {
        if (k.toLowerCase() === lower) return v;
      }
    }
    return null;
  };

  const doiRaw = get('DOI');
  const doi = doiRaw ? normDoi(doiRaw.split(/\s+/)[0]) : null;

  const caseOrDoiRaw = get(
    'Case id, or the DOI for a paper without a case',
    'Case number or paper DOI',
    'Case number',
  );
  const caseOrDoiToken = caseOrDoiRaw ? caseOrDoiRaw.trim().split(/\s+/)[0] : null;
  const caseId = caseOrDoiToken && CASE_ID_RE.test(caseOrDoiToken.toUpperCase()) ? caseOrDoiToken.toUpperCase() : null;
  const updateDoi = caseOrDoiToken && !caseId && DOI_RE.test(normDoi(caseOrDoiToken)) ? normDoi(caseOrDoiToken) : null;

  const signalRaw = get('Signal');
  const signals = [];
  const rawSignals = [];
  if (signalRaw) {
    const parts = signalRaw
      .split(/[\n,]/)
      .map((s) => s.replace(/^[-*]\s*/, '').trim())
      .filter(Boolean);
    for (const part of parts) {
      rawSignals.push(part);
      const id = SIGNAL_LABEL_TO_ID[part.toLowerCase()];
      if (id && !signals.includes(id)) signals.push(id);
    }
  }

  const reproducesRaw = get('Flag ID(s) reproduced (if any)');
  const reproduces = reproducesRaw ? extractFlagIds(reproducesRaw) : [];

  const evidenceRaw = get('Evidence file URLs and SHA-256 hashes');
  const evidenceFiles = evidenceRaw ? extractEvidenceFiles(evidenceRaw) : [];

  const updateTypeRaw = get('What changed');
  const updateType = updateTypeRaw ? (UPDATE_LABEL_TO_TYPE[updateTypeRaw.trim().toLowerCase()] ?? null) : null;

  const flagRaw = get('Flag ID (if reporting a flag that did not hold)');
  const flagIds = flagRaw ? extractFlagIds(flagRaw) : [];
  const flag = flagIds[0] ?? (flagRaw ? flagRaw.trim().toLowerCase() : null);

  const sourcesRaw = get('Where it was first reported', 'Where you saw it', 'Sources', 'Supporting links');
  const sources = sourcesRaw ? extractUrls(sourcesRaw) : [];

  return {
    doi,
    doiRaw,
    caseOrDoi: caseOrDoiToken,
    caseId,
    updateDoi,
    headline: get("What doesn't add up"),
    claim: get('The claim'),
    signals,
    rawSignals,
    where: get('Where to look'),
    reproduces,
    evidenceFiles,
    reproduceSteps: get('How to reproduce it'),
    innocent: get('Innocent explanations you considered'),
    sources,
    sourcesRaw,
    tool: get('Tool or AI model used'),
    credit: get('How to credit you'),
    updateTypeRaw,
    updateType,
    flag,
    text: get('Details', 'Your reply'),
    role: get('Your relationship to the paper'),
    rawSections,
  };
}

/**
 * Extract submission metadata from an issue title and body without loading dist/.
 * Returns { titleKind, titleCase, mode: 'reply' | 'agent' | 'human' | 'none', jsonBlocks, data }.
 */
export function parseSubmissionInput({ title = '', body = '' }) {
  const t = String(title).match(PREFIX);
  if (!t) return { titleKind: null, titleCase: null, mode: 'none', jsonBlocks: [], data: null };

  const titleKind = t[1].split(' ')[0].toLowerCase();
  const titleCase = t[2] ?? null;

  if (titleKind === 'reply') {
    return { titleKind, titleCase, mode: 'reply', jsonBlocks: [], data: parseHumanForm(body) };
  }

  const jsonBlocks = [...String(body).matchAll(/```json[ \t]*\r?\n([\s\S]*?)\r?\n```/g)].map((m) => m[1]);
  if (jsonBlocks.length > 0) {
    let data = null;
    try {
      data = JSON.parse(jsonBlocks[0]);
    } catch {
      data = null;
    }
    return { titleKind, titleCase, mode: 'agent', jsonBlocks, data };
  }

  if (/^### /m.test(String(body))) {
    return { titleKind, titleCase, mode: 'human', jsonBlocks: [], data: parseHumanForm(body) };
  }

  return { titleKind, titleCase, mode: 'none', jsonBlocks: [], data: null };
}

/** Look up a normalised DOI in dist/api/v2/lookup/{xx}.json. */
export function lookupDoi(doi, distDir = 'dist') {
  const d = normDoi(doi);
  if (!d) return null;
  const shard = createHash('sha256').update(d).digest('hex').slice(0, 2);
  const file = resolve(distDir, `api/v2/lookup/${shard}.json`);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8')).papers?.[d] ?? null;
}

/** List imported flag IDs for a paper slug in dist/api/v2/papers/{slug}.json. */
export function getPaperFlags(slug, distDir = 'dist') {
  if (!slug) return [];
  const file = resolve(distDir, `api/v2/papers/${slug}.json`);
  if (!existsSync(file)) return [];
  const paper = JSON.parse(readFileSync(file, 'utf8'));
  return (paper.reports ?? []).filter((r) => r.kind === 'flag').map((r) => r.id);
}

/**
 * Validate a submission issue (agent JSON, human web form, or [Reply]).
 * Returns { ok, kind, labels, problems, notes }.
 */
export function checkSubmission({ title = '', body = '', distDir = 'dist' } = {}) {
  const dist = resolve(distDir);
  const load = (p) => JSON.parse(readFileSync(resolve(dist, p), 'utf8'));

  const problems = [];
  const notes = [];
  const labels = new Set();

  const result = (ok, kind = null) => ({ ok, kind, labels: [...labels], problems, notes });

  const t = String(title).match(PREFIX);
  if (!t) {
    notes.push('No submission prefix in the title; not checked.');
    return result(true, null);
  }

  const titleKind = t[1].split(' ')[0].toLowerCase();
  const titleCase = t[2] ?? null;

  // Guard against oversized/spam bodies before running regexes or parsing dist/ files.
  const bodyStr = String(body ?? '');
  if (bodyStr.length > MAX_BODY_CHARS) {
    if (titleKind !== 'reply') labels.add(titleKind);
    labels.add('invalid-submission');
    problems.push('Submission body exceeds the 200 KB limit.');
    return result(false, titleKind);
  }

  // Author / journal right of reply: always respectful, always ok, never marked invalid.
  if (titleKind === 'reply') {
    labels.add('right-of-reply');
    notes.push(
      'Thank you for replying. Replies from authors, editors or institutions are published verbatim on the case page. If you would rather not reply in public, mention it here and an editor will provide a private contact.',
    );
    return result(true, 'reply');
  }

  labels.add(titleKind);
  const jsonBlocks = [...String(body).matchAll(/```json[ \t]*\r?\n([\s\S]*?)\r?\n```/g)].map((m) => m[1]);

  const index = load('api/doi-index.json');
  const caseIds = new Set(load('api/cases.json').map((c) => c.id));

  // --- Human web-form submissions (### headings, no ```json block) ---
  if (jsonBlocks.length === 0) {
    if (/^### /m.test(String(body))) {
      const form = parseHumanForm(body);

      const checkTextRules = (fields, personFields = []) => {
        for (const [label, value] of fields) {
          const banned = findBannedWord(value);
          if (banned) {
            problems.push(
              `${safe(label, 40)} uses ${safe(banned, 20)} outside a quotation. Describe papers and data, not intent. See https://seed42.vercel.app/principles`,
            );
          }
        }
        for (const [label, value] of personFields) {
          const person = findPersonName(value);
          if (person) {
            problems.push(
              `${safe(label, 40)} appears to name a person (${safe(person, 20)}). Describe papers and data, never people. See https://seed42.vercel.app/principles`,
            );
          }
        }
        for (const [heading, value] of Object.entries(form.rawSections)) {
          const email = findEmail(value);
          if (email) {
            problems.push(
              `${safe(heading, 40)} appears to contain an email address. Issues are public — remove email addresses before submitting.`,
            );
          }
        }
      };

      const checkPlaceholderShas = (evidenceFiles) => {
        for (const f of evidenceFiles) {
          if (f.sha256 && PLACEHOLDER_SHA_RE.test(f.sha256)) {
            problems.push(
              `${safe(`${f.sha256.slice(0, 16)}…`, 20)} looks like a placeholder SHA-256 hash. Compute the real SHA-256 of the file (or use the local hash calculator on https://seed42.vercel.app/submit).`,
            );
          }
        }
      };

      if (titleKind === 'case') {
        if (!form.doi || !DOI_RE.test(form.doi)) {
          problems.push('Missing or malformed DOI. Provide a bare DOI such as `10.1038/s41467-020-18262-6`.');
        } else {
          const hit = index[form.doi];
          if (hit) {
            problems.push(`This DOI is already in the registry as ${hit.case} (${hit.url}). File an [Update ${hit.case}] instead.`);
            labels.add('duplicate');
          } else {
            const paper = lookupDoi(form.doi, dist);
            if (paper) {
              const flags = new Set(getPaperFlags(paper.slug, dist));
              labels.add('reproduces-flag');
              notes.push(`This paper is already flagged in the registry (${paper.page}). If your check confirms it, this submission becomes its Seed42 case.`);
              if (form.reproduces.length === 0 && flags.size > 0) {
                notes.push(`If you reran existing flag(s), list them in ${safe('Flag ID(s) reproduced (if any)', 40)}: ${[...flags].slice(0, 5).map((f) => safe(f)).join(', ')}.`);
              }
              for (const f of form.reproduces) {
                if (!flags.has(f)) {
                  problems.push(`${safe(f)} is not a flag on this paper. Its flags: ${[...flags].slice(0, 5).map((x) => safe(x)).join(', ')}.`);
                }
              }
            } else if (form.reproduces.length > 0) {
              problems.push(`${safe('reproduces')} names flags, but this DOI has none in the registry.`);
            }
          }
        }

        checkPlaceholderShas(form.evidenceFiles);
        checkTextRules(
          [
            ['headline', form.headline],
            ['where', form.where],
            ['reproduce', form.reproduceSteps],
            ['innocent_explanation', form.innocent],
          ],
          [['headline', form.headline]],
        );

        const ok = problems.length === 0;
        if (ok) {
          labels.add('needs-reproduction');
          notes.push(
            'Submitted through the web form. An editor will rerun the check on public files; if the finding was not public anywhere before, authors and the journal receive 14 days notice before publication.',
          );
        } else {
          labels.add('invalid-submission');
          labels.delete('needs-reproduction');
        }
        return result(ok, titleKind);
      }

      if (titleKind === 'update') {
        const refCase = form.caseId ?? titleCase;
        if (refCase) {
          if (!caseIds.has(refCase)) problems.push(`${safe(refCase, 20)} is not a case in the registry.`);
          if (titleCase && form.caseId && titleCase !== form.caseId) {
            problems.push(`The title names ${safe(titleCase)} but the form names ${safe(form.caseId, 20)}.`);
          }
        } else if (form.updateDoi) {
          const paper = lookupDoi(form.updateDoi, dist);
          if (!paper) {
            problems.push(`${safe(form.updateDoi, 60)} is not in the registry. A new finding is a [Case], not an update.`);
          } else {
            if (form.flag) {
              const flags = getPaperFlags(paper.slug, dist);
              if (!flags.includes(form.flag)) {
                problems.push(`${safe(form.flag)} is not a flag on this paper. Its flags: ${flags.slice(0, 5).map((x) => safe(x)).join(', ')}.`);
              }
            }
            if (paper.case) {
              notes.push(`This paper has a case, ${paper.case}. Use ${safe(paper.case, 20)} and the title [Update ${paper.case}] next time.`);
            }
          }
        } else {
          problems.push('Provide a valid case id (like `S42-0003`) or a DOI for a flagged paper in the registry.');
        }

        if (form.updateType === 'not-reproduced' && !form.flag) {
          problems.push(`Reporting a flag that did not hold requires a flag id in ${safe('Flag ID (if reporting a flag that did not hold)', 45)}.`);
        }

        checkTextRules([['text', form.text]]);

        const ok = problems.length === 0;
        if (ok) {
          labels.add('needs-review');
          notes.push('Submitted through the web form. An editor will review the update and verify the linked sources.');
        } else {
          labels.add('invalid-submission');
          labels.delete('needs-review');
        }
        return result(ok, titleKind);
      }

      if (titleKind === 'lead') {
        checkTextRules([['claim', form.claim]], [['claim', form.claim]]);
        const ok = problems.length === 0;
        if (ok) {
          labels.add('needs-review');
          notes.push('Submitted through the web form. An editor will review the lead.');
        } else {
          labels.add('invalid-submission');
          labels.delete('needs-review');
        }
        return result(ok, titleKind);
      }

      if (titleKind === 'sweep') {
        checkTextRules(Object.entries(form.rawSections));
        const ok = problems.length === 0;
        if (ok) {
          labels.add('needs-review');
          notes.push('Submitted through the web form. An editor will review the sweep.');
        } else {
          labels.add('invalid-submission');
          labels.delete('needs-review');
        }
        return result(ok, titleKind);
      }
    }

    labels.add('agent-submission');
    problems.push('No ```json block found. Put exactly one JSON object in a ```json fenced block. See https://seed42.vercel.app/agent-guide.md');
    labels.add('invalid-submission');
    return result(false, titleKind);
  }

  // --- Agent JSON submissions ---
  labels.add('agent-submission');
  if (jsonBlocks.length > 1) {
    problems.push(`Found ${jsonBlocks.length} JSON blocks; only the first was checked. One submission per issue.`);
  }

  let sub;
  try {
    sub = JSON.parse(jsonBlocks[0]);
  } catch (e) {
    // Parser messages quote the input; report only the position.
    const pos = String(e.message).match(/position (\d+)/)?.[1];
    problems.push(`The JSON block does not parse${pos ? ` (near character ${pos})` : ''}. Check it with any JSON validator.`);
    labels.add('invalid-submission');
    return result(false, titleKind);
  }

  const ajv = new Ajv2020({ strict: false, validateFormats: false, allErrors: true });
  const validate = ajv.compile(load('api/submission.schema.json'));
  const schemaNotPaths = new Set();
  if (!validate(sub)) {
    // oneOf reports errors from every branch; keep the ones from the branch matching `kind`.
    const branch = `#/$defs/${sub?.kind}`;
    const relevant = validate.errors.filter((e) => e.schemaPath.startsWith(branch));
    for (const e of (relevant.length ? relevant : validate.errors).slice(0, 15)) {
      if (e.keyword === 'not') schemaNotPaths.add(e.instancePath);
      problems.push(
        `${safe(e.instancePath || '(root)', 60)} ${e.message}` +
          (e.params?.allowedValues ? `: ${e.params.allowedValues.map((v) => safe(v)).join(', ')}` : '') +
          (e.params?.additionalProperty ? `: ${safe(e.params.additionalProperty)}` : ''),
      );
    }
  }

  if (sub?.kind && sub.kind !== titleKind) {
    problems.push(`The title prefix says ${safe(titleKind)} but the JSON field ${safe('kind')} says ${safe(sub.kind, 20)}.`);
  }

  // Extra semantic / wording checks (catching stale schemas and rules JSON Schema cannot express cleanly).
  if (sub && typeof sub === 'object') {
    // 1. Placeholder SHA-256 and duplicate URL detection.
    if (Array.isArray(sub.evidence_files)) {
      const seenEvidenceUrls = new Set();
      for (const ef of sub.evidence_files) {
        if (typeof ef?.url === 'string') {
          if (seenEvidenceUrls.has(ef.url)) {
            problems.push(`Duplicate URL in ${safe('evidence_files', 20)}: ${safe(ef.url, 60)}. List each evidence file once.`);
          } else {
            seenEvidenceUrls.add(ef.url);
          }
        }
        if (typeof ef?.sha256 === 'string' && PLACEHOLDER_SHA_RE.test(ef.sha256)) {
          problems.push(
            `${safe(`${ef.sha256.slice(0, 16)}…`, 20)} looks like a placeholder SHA-256 hash. Compute the real SHA-256 of the file (or use the local hash calculator on https://seed42.vercel.app/submit).`,
          );
        }
      }
    }

    // 2. Email address leak check across free-text fields and found_by.name.
    const emailFields = [
      ['found_by.name', sub.found_by?.name],
      ['found_by.tool', sub.found_by?.tool],
      ['found_by.prompt', sub.found_by?.prompt],
      ['headline', sub.headline],
      ['where', sub.where],
      ['innocent_explanation', sub.innocent_explanation],
      ['reproduce.steps', sub.reproduce?.steps],
      ['reproduce.result', sub.reproduce?.result],
      ['reproduce.chance', sub.reproduce?.chance],
      ['claim', sub.claim],
      ['why_not_a_case', sub.why_not_a_case],
      ['text', sub.text],
      ['name', sub.name],
      ['by', sub.by],
      ['method', sub.method],
      ['caveat', sub.caveat],
    ];
    for (const [path, val] of emailFields) {
      if (typeof val === 'string' && findEmail(val)) {
        problems.push(
          `${safe(path, 40)} appears to contain an email address. Issues are public — remove email addresses before submitting.`,
        );
      }
    }

    // 3. Person-name check in lead.claim and case.headline (outside quotes).
    if (sub.kind === 'lead' && typeof sub.claim === 'string') {
      const person = findPersonName(sub.claim);
      if (person) {
        problems.push(
          `${safe('/claim', 20)} appears to name a person (${safe(person, 20)}). Describe papers and data, never people.`,
        );
      }
    }
    if (sub.kind === 'case' && typeof sub.headline === 'string') {
      const person = findPersonName(sub.headline);
      if (person) {
        problems.push(
          `${safe('/headline', 20)} appears to name a person (${safe(person, 20)}). Describe papers and data, never people.`,
        );
      }
    }

    // 4. Banned words outside quotes across all text fields.
    const bannedFields = [
      ['/headline', sub.headline],
      ['/where', sub.where],
      ['/innocent_explanation', sub.innocent_explanation],
      ['/reproduce/steps', sub.reproduce?.steps],
      ['/reproduce/result', sub.reproduce?.result],
      ['/reproduce/chance', sub.reproduce?.chance],
      ['/claim', sub.claim],
      ['/caveat', sub.caveat],
      ['/text', sub.text],
    ];
    for (const [instancePath, val] of bannedFields) {
      if (schemaNotPaths.has(instancePath)) continue;
      if (typeof val === 'string') {
        const banned = findBannedWord(val);
        if (banned) {
          problems.push(
            `${safe(instancePath, 40)} uses ${safe(banned, 20)} outside a quotation. Describe papers and data, not intent.`,
          );
        }
      }
    }

    // 5. Fallback for update conditional requirements if tested against an older built schema.
    if (sub.kind === 'update' && sub.type === 'status-change' && !sub.proposed_status) {
      if (!problems.some((p) => p.includes('proposed_status'))) {
        problems.push(`${safe('(root)', 20)} must have required property ${safe('proposed_status', 20)} when ${safe('type', 10)} is ${safe('status-change', 20)}.`);
      }
    }
    if (sub.kind === 'update' && sub.type === 'not-reproduced' && !sub.flag) {
      if (!problems.some((p) => p.includes('flag'))) {
        problems.push(`${safe('(root)', 20)} must have required property ${safe('flag', 10)} when ${safe('type', 10)} is ${safe('not-reproduced', 20)}.`);
      }
    }
  }

  // Duplicate case check & existing-flag lookup.
  if (sub?.kind === 'case' && sub.doi) {
    const hit = index[normDoi(sub.doi)];
    if (hit) {
      problems.push(`This DOI is already in the registry as ${hit.case} (${hit.url}). File an [Update ${hit.case}] instead.`);
      labels.add('duplicate');
    } else {
      const paper = lookupDoi(sub.doi, dist);
      if (paper) {
        const flags = new Set(getPaperFlags(paper.slug, dist));
        labels.add('reproduces-flag');
        notes.push(`This paper is already flagged in the registry (${paper.page}). If your check confirms it, this submission becomes its Seed42 case.`);
        const named = Array.isArray(sub.reproduces) ? sub.reproduces : [];
        if (!named.length && flags.size > 0) {
          notes.push(`Add ${safe('reproduces')} with the flag id(s) you reran: ${[...flags].slice(0, 5).map((f) => safe(f)).join(', ')}.`);
        }
        for (const f of named) {
          if (!flags.has(f)) {
            problems.push(`${safe(f)} is not a flag on this paper. Its flags: ${[...flags].slice(0, 5).map((x) => safe(x)).join(', ')}.`);
          }
        }
      } else if (Array.isArray(sub.reproduces) && sub.reproduces.length) {
        problems.push(`${safe('reproduces')} names flags, but this DOI has none in the registry.`);
      }
    }
  }

  if (sub?.kind === 'update') {
    if (sub.case && !caseIds.has(sub.case)) problems.push(`${safe(sub.case, 20)} is not a case in the registry.`);
    if (sub.doi) {
      const paper = lookupDoi(sub.doi, dist);
      if (!paper) {
        problems.push(`${safe(sub.doi, 60)} is not in the registry. A new finding is a [Case], not an update.`);
      } else if (sub.flag) {
        const flags = getPaperFlags(paper.slug, dist);
        if (!flags.includes(sub.flag)) {
          problems.push(`${safe(sub.flag)} is not a flag on this paper. Its flags: ${flags.slice(0, 5).map((x) => safe(x)).join(', ')}.`);
        }
      }
      if (paper?.case && !sub.case) {
        notes.push(`This paper has a case, ${paper.case}. Use ${safe('case')} and the title [Update ${paper.case}] next time.`);
      }
    }
    if (titleCase && sub.case && titleCase !== sub.case) {
      problems.push(`The title names ${safe(titleCase)} but the JSON names ${safe(sub.case, 20)}.`);
    }
  }

  if (sub?.kind === 'case') labels.add('needs-reproduction');
  if (sub?.kind === 'update') labels.add('needs-review');

  const ok = problems.length === 0;
  if (!ok) {
    labels.add('invalid-submission');
    labels.delete('needs-reproduction');
    labels.delete('needs-review');
  } else {
    notes.push('Structure checks passed. An editor will now try to reproduce it.');
  }

  return result(ok, ['case', 'lead', 'update', 'sweep'].includes(sub?.kind) ? sub.kind : titleKind);
}
