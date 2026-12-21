/**
 * The submission workbench's logic, with no DOM: parse what was typed, check it against the same rules as
 * /api/submission.schema.json and scripts/lib/submission.mjs, and build the payload, the GitHub issue URL and a
 * `gh issue create` command. Everything the submitter typed is data; nothing here evaluates or renders it.
 */

export const KINDS = ['case', 'update', 'lead', 'sweep', 'reply'] as const;
export type Kind = (typeof KINDS)[number];

export const UPDATE_TYPES = [
  { id: 'not-reproduced', label: 'I reran a flag and it did not hold' },
  { id: 'new-evidence', label: 'New evidence' },
  { id: 'status-change', label: 'The journal retracted, corrected or flagged the paper' },
  { id: 'response', label: 'The authors or the journal responded publicly' },
  { id: 'correction', label: 'The Seed42 entry contains an error' },
  { id: 'withdrawal', label: 'The anomaly no longer holds (withdrawal)' },
] as const;
export type UpdateType = (typeof UPDATE_TYPES)[number]['id'];

export const ROLES = [
  { id: 'author', label: 'Author' },
  { id: 'editor', label: 'Journal editor' },
  { id: 'institution', label: 'Institution' },
] as const;

export interface EvidenceRow {
  url: string;
  sha256: string;
}

/** Every field of every mode. Keys match the `data-field` attributes in Workbench.astro. */
export interface FormState {
  kind: Kind;
  doi: string;
  caseId: string;
  // case
  reproduces: string;
  headline: string;
  signals: string[];
  where: string;
  evidence: EvidenceRow[];
  steps: string;
  scriptUrl: string;
  result: string;
  chance: string;
  innocent: string;
  firstReported: string;
  chkDoiIndex: boolean;
  chkExistingIssues: boolean;
  chkPubpeer: boolean;
  chkCrossref: boolean;
  // update
  updateType: string;
  proposedStatus: string;
  flag: string;
  text: string;
  sources: string;
  // lead
  claim: string;
  whyNotACase: string;
  // sweep
  sweepName: string;
  sweepBy: string;
  published: string;
  scanned: string;
  flagged: string;
  method: string;
  caveat: string;
  resultsUrl: string;
  // reply
  role: string;
  roleDetail: string;
  reply: string;
  links: string;
  // credit
  foundName: string;
  foundTool: string;
  foundPrompt: string;
}

export const emptyState = (): FormState => ({
  kind: 'case',
  doi: '',
  caseId: '',
  reproduces: '',
  headline: '',
  signals: [],
  where: '',
  evidence: [{ url: '', sha256: '' }],
  steps: '',
  scriptUrl: '',
  result: '',
  chance: '',
  innocent: '',
  firstReported: '',
  chkDoiIndex: false,
  chkExistingIssues: false,
  chkPubpeer: false,
  chkCrossref: false,
  updateType: '',
  proposedStatus: '',
  flag: '',
  text: '',
  sources: '',
  claim: '',
  whyNotACase: '',
  sweepName: '',
  sweepBy: '',
  published: '',
  scanned: '',
  flagged: '',
  method: '',
  caveat: '',
  resultsUrl: '',
  role: '',
  roleDetail: '',
  reply: '',
  links: '',
  foundName: '',
  foundTool: '',
  foundPrompt: '',
});

/* ---------- Parsing ---------- */

const DOI_IN_TEXT = /10\.\d{4,9}\/[^\s"<>]+/i;
export const DOI_RE = /^10\.\d{4,9}\/\S+$/;
export const CASE_ID_RE = /^S42-\d{4}$/;
export const FLAG_ID_RE = /^[a-z0-9-]+:[A-Za-z0-9._-]+$/;
export const SHA_RE = /^[a-f0-9]{64}$/;
const PLACEHOLDER_SHA_RE = /^([0-9a-f])\1{63}$/i;
const OPENERS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
const count = (s: string, c: string) => s.split(c).length - 1;

/** Pull a normalised DOI out of a DOI, a doi.org link or an article link. Same rule as lookup/DoiLookup.astro. */
export function extractDoi(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  try {
    s = decodeURIComponent(s);
  } catch {
    /* keep the text as typed */
  }
  const isUrl = /^https?:\/\//i.test(s);
  const m = s.match(DOI_IN_TEXT);
  if (!m) return null;
  let d = m[0];
  if (isUrl) {
    d = d.replace(/[?#].*$/, '');
    d = d.replace(/\/(full|pdf|epdf|abstract|fulltext|figures|references|suppinfo)$/i, '');
  }
  for (let again = true; again; ) {
    again = false;
    const t = d.replace(/[.,;:'"!]+$/, '');
    if (t !== d) {
      d = t;
      again = true;
    }
    const last = d.slice(-1);
    const open = OPENERS[last];
    if (open && count(d, last) > count(d, open)) {
      d = d.slice(0, -1);
      again = true;
    }
  }
  d = d.toLowerCase();
  return DOI_RE.test(d) ? d : null;
}

/** Split a list typed one per line (or separated by commas or spaces) into trimmed, unique items. */
export function splitList(raw: string, sep: RegExp = /[\s,]+/): string[] {
  return [...new Set(raw.split(sep).map((s) => s.trim()).filter(Boolean))];
}
export const splitLines = (raw: string) => splitList(raw, /\r?\n/);
export const normCase = (raw: string) => raw.trim().toUpperCase();

/* ---------- Wording guard ---------- */

// Words that allege intent. Assembled from parts so the stems never appear as prose in the page or bundle.
const INTENT_RE = new RegExp(['\\b(fr', 'aud\\w*|fa', 'ke[ds]?|fak', 'ing|fabr', 'icat\\w*)\\b'].join(''), 'i');
const PERSON_RE = /\bet al\b|\b(Dr|Prof)\.? [A-Z]/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const URL_IN_TEXT = /https?:\/\/[^\s<>)\]]+/gi;

/** Remove quoted passages (straight or curly quotes, and lines starting with ">"), which may contain any words. */
export function stripQuotes(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith('>'))
    .join('\n')
    .replace(/"[^"]*"|“[^”]*”/g, '');
}
export const findIntentWord = (t: string) => (t ? (stripQuotes(t).match(INTENT_RE)?.[0] ?? null) : null);
export const findPerson = (t: string) => (t ? (stripQuotes(t).match(PERSON_RE)?.[0] ?? null) : null);
export const findEmail = (t: string) => (t ? (t.replace(URL_IN_TEXT, ' ').match(EMAIL_RE)?.[0] ?? null) : null);

/* ---------- Validation ---------- */

export interface Problem {
  /** FormState key (or "evidence.N.url" / "evidence.N.sha256") the message belongs to. */
  field: string;
  message: string;
  /** error blocks submission; hint is guidance (the wording guard is an error, because the bot rejects it). */
  level: 'error' | 'hint';
}
export interface Report {
  problems: Problem[];
  /** Required items, in form order, for the checklist. */
  checklist: { label: string; ok: boolean; field?: string }[];
  ready: boolean;
}

export interface Limits {
  [field: string]: number;
}
/** Character limits from the schema, for the live counters. */
export const LIMITS: Limits = {
  headline: 200,
  where: 1000,
  steps: 4000,
  result: 1000,
  chance: 1000,
  innocent: 2000,
  claim: 300,
  whyNotACase: 500,
  text: 2000,
  caveat: 1000,
  sweepName: 120,
  sweepBy: 120,
  foundName: 80,
  foundTool: 200,
  foundPrompt: 4000,
};

const isHttps = (u: string) => {
  if (!/^https:\/\//.test(u)) return false;
  try {
    new URL(u);
    return true;
  } catch {
    return false;
  }
};

export function validate(s: FormState): Report {
  const problems: Problem[] = [];
  const checklist: { label: string; ok: boolean; field?: string }[] = [];
  const err = (field: string, message: string) => problems.push({ field, message, level: 'error' });
  const hint = (field: string, message: string) => problems.push({ field, message, level: 'hint' });
  const need = (field: keyof FormState, label: string, value: string | string[]) => {
    const ok = Array.isArray(value) ? value.length > 0 : value.trim().length > 0;
    checklist.push({ label, ok, field });
    return ok;
  };
  const max = (field: keyof FormState, value: string) => {
    const n = LIMITS[field];
    if (n && value.length > n) err(field, `${value.length} characters; the limit is ${n}.`);
  };
  const words = (field: keyof FormState, value: string) => {
    const w = findIntentWord(value);
    if (w) err(field, `“${w}” alleges intent. Avoid words that allege intent or wrongdoing — describe only what the numbers show. Quoted passages are fine.`);
    const e = findEmail(value);
    if (e) err(field, 'This looks like an email address. Issues are public: remove it.');
  };
  const person = (field: keyof FormState, value: string) => {
    const p = findPerson(value);
    if (p) err(field, `This looks like a person’s name (“${p.trim()}…”). Name the paper and the data, never people.`);
  };
  const urls = (field: keyof FormState, raw: string, required: boolean, label: string) => {
    const list = splitLines(raw);
    if (required) checklist.push({ label, ok: list.length > 0 && list.every(isHttps), field });
    const bad = list.filter((u) => !isHttps(u));
    if (bad.length) err(field, `Every link must start with https:// (check: ${bad[0].slice(0, 60)}).`);
  };
  const doi = extractDoi(s.doi);
  const doiTyped = s.doi.trim().length > 0;
  if (doiTyped && !doi) err('doi', 'That doesn’t look like a DOI. Expected something like 10.1038/s41586-020-2649-2.');

  const credit = (required: boolean) => {
    const anyCredit = s.foundName || s.foundTool || s.foundPrompt;
    if (required || anyCredit) {
      const ok = s.foundTool.trim().length > 0;
      checklist.push({ label: 'Tool or AI model used', ok, field: 'foundTool' });
      if (!ok && anyCredit && !required) err('foundTool', 'Name the tool or model, or clear the credit fields.');
    }
    max('foundName', s.foundName);
    max('foundTool', s.foundTool);
    max('foundPrompt', s.foundPrompt);
    if (findEmail(s.foundName) || findEmail(s.foundTool) || findEmail(s.foundPrompt))
      err('foundName', 'No email addresses: issues are public. Use a name or a handle, or leave it blank.');
  };

  switch (s.kind) {
    case 'case': {
      checklist.push({ label: 'DOI of the paper', ok: !!doi, field: 'doi' });
      const ids = splitList(s.reproduces);
      const badId = ids.find((id) => !FLAG_ID_RE.test(id));
      if (badId) err('reproduces', `“${badId.slice(0, 40)}” is not a flag id. Flag ids look like audit-science:9407.`);
      need('headline', 'Headline', s.headline);
      max('headline', s.headline);
      words('headline', s.headline);
      person('headline', s.headline);
      need('signals', 'At least one signal', s.signals);
      need('where', 'Where to look', s.where);
      max('where', s.where);
      words('where', s.where);

      const filled = s.evidence.filter((r) => r.url.trim() || r.sha256.trim());
      let evOk = filled.length > 0;
      s.evidence.forEach((r, i) => {
        const url = r.url.trim();
        const sha = r.sha256.trim().toLowerCase();
        if (!url && !sha) return;
        if (!url) {
          err(`evidence.${i}.url`, 'Add the public link to this file.');
          evOk = false;
        } else if (!isHttps(url)) {
          err(`evidence.${i}.url`, 'The link must start with https://.');
          evOk = false;
        }
        if (!sha) {
          err(`evidence.${i}.sha256`, 'Add the file’s SHA-256, or hash a local copy.');
          evOk = false;
        } else if (!SHA_RE.test(sha)) {
          err(`evidence.${i}.sha256`, `A SHA-256 is 64 hexadecimal characters; this has ${sha.length}.`);
          evOk = false;
        } else if (PLACEHOLDER_SHA_RE.test(sha)) {
          err(`evidence.${i}.sha256`, 'This looks like a placeholder. Hash the real file.');
          evOk = false;
        }
      });
      checklist.push({ label: 'Evidence files, each with a link and SHA-256', ok: evOk, field: 'evidence.0.url' });

      need('steps', 'Steps to reproduce', s.steps);
      max('steps', s.steps);
      words('steps', s.steps);
      if (s.scriptUrl.trim() && !isHttps(s.scriptUrl.trim())) err('scriptUrl', 'The script link must start with https://.');
      need('result', 'Result of the check', s.result);
      max('result', s.result);
      words('result', s.result);
      max('chance', s.chance);
      words('chance', s.chance);
      need('innocent', 'Innocent explanation considered', s.innocent);
      max('innocent', s.innocent);
      words('innocent', s.innocent);
      urls('firstReported', s.firstReported, false, '');
      credit(true);
      checklist.push({ label: 'Checked the registry by DOI', ok: s.chkDoiIndex, field: 'chkDoiIndex' });
      checklist.push({ label: 'Checked open issues on GitHub', ok: s.chkExistingIssues, field: 'chkExistingIssues' });
      if (!s.chkPubpeer || !s.chkCrossref) hint('chkPubpeer', 'PubPeer and Crossref checks are optional, but they save an editor time.');
      if (!s.result.match(/\d/) && s.result.trim()) hint('result', 'A result usually has a number in it, such as “78 of 80 pairs share five decimals”.');
      break;
    }
    case 'update': {
      const c = normCase(s.caseId);
      const hasCase = CASE_ID_RE.test(c);
      if (s.caseId.trim() && !hasCase) err('caseId', 'A case id looks like S42-0001.');
      checklist.push({ label: 'Case id or paper DOI', ok: hasCase || !!doi, field: s.caseId.trim() ? 'caseId' : 'doi' });
      const typeOk = need('updateType', 'What changed', s.updateType);
      if (typeOk && s.updateType === 'status-change') need('proposedStatus', 'Proposed status', s.proposedStatus);
      if (typeOk && s.updateType === 'not-reproduced') {
        const ok = FLAG_ID_RE.test(s.flag.trim());
        checklist.push({ label: 'The flag that did not hold', ok, field: 'flag' });
        if (s.flag.trim() && !ok) err('flag', 'Flag ids look like audit-science:9407.');
        if (!doi && !hasCase) hint('flag', 'Give the paper’s DOI so the flag can be matched to it.');
      }
      need('text', 'Details', s.text);
      max('text', s.text);
      words('text', s.text);
      urls('sources', s.sources, true, 'At least one source link');
      credit(true);
      break;
    }
    case 'lead': {
      need('claim', 'The claim', s.claim);
      max('claim', s.claim);
      words('claim', s.claim);
      person('claim', s.claim);
      need('signals', 'At least one signal', s.signals);
      urls('sources', s.sources, true, 'At least one public source');
      max('whyNotACase', s.whyNotACase);
      words('whyNotACase', s.whyNotACase);
      credit(true);
      if (doi) hint('claim', 'You have a DOI: if the anomaly can be checked from public files, a case is more useful than a lead.');
      break;
    }
    case 'sweep': {
      need('sweepName', 'Name of the sweep', s.sweepName);
      max('sweepName', s.sweepName);
      need('sweepBy', 'Run by', s.sweepBy);
      max('sweepBy', s.sweepBy);
      const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(s.published.trim());
      checklist.push({ label: 'Published date', ok: dateOk, field: 'published' });
      need('signals', 'At least one signal', s.signals);
      need('scanned', 'What was scanned', s.scanned);
      need('flagged', 'What was flagged', s.flagged);
      need('method', 'Method', s.method);
      words('method', s.method);
      need('caveat', 'Caveat', s.caveat);
      max('caveat', s.caveat);
      words('caveat', s.caveat);
      if (s.resultsUrl.trim() && !isHttps(s.resultsUrl.trim())) err('resultsUrl', 'The results link must start with https://.');
      urls('sources', s.sources, true, 'At least one source link');
      credit(false);
      break;
    }
    case 'reply': {
      const c = normCase(s.caseId);
      const hasCase = CASE_ID_RE.test(c);
      if (s.caseId.trim() && !hasCase) err('caseId', 'A case id looks like S42-0001.');
      checklist.push({ label: 'Case id or paper DOI', ok: hasCase || !!doi, field: s.caseId.trim() ? 'caseId' : 'doi' });
      need('role', 'Your relationship to the paper', s.role);
      need('reply', 'Your reply', s.reply);
      if (findEmail(s.reply)) hint('reply', 'Your reply contains an email address. It will be published as written; remove it if you want it private.');
      urls('links', s.links, false, '');
      break;
    }
  }

  if (s.kind !== 'reply') {
    const all = JSON.stringify(s);
    if (all.includes('```')) err('kind', 'Remove triple backticks from your text: they would break the JSON block.');
  }

  const ready = checklist.every((c) => c.ok) && !problems.some((p) => p.level === 'error');
  return { problems, checklist, ready };
}

/* ---------- Payload ---------- */

const opt = (v: string) => (v.trim() ? v.trim() : undefined);

function foundBy(s: FormState) {
  if (!s.foundTool.trim() && !s.foundName.trim() && !s.foundPrompt.trim()) return undefined;
  return { name: opt(s.foundName), tool: s.foundTool.trim(), prompt: opt(s.foundPrompt) };
}

/** The JSON object for kinds case, update, lead and sweep, shaped to /api/submission.schema.json. Undefined keys drop out. */
export function payload(s: FormState): Record<string, unknown> | null {
  const doi = extractDoi(s.doi) ?? opt(s.doi);
  switch (s.kind) {
    case 'case': {
      const reproduces = splitList(s.reproduces).map((x) => x.toLowerCase());
      const first = splitLines(s.firstReported);
      return {
        kind: 'case',
        doi,
        headline: s.headline.trim(),
        signals: s.signals,
        where: s.where.trim(),
        evidence_files: s.evidence
          .filter((r) => r.url.trim() || r.sha256.trim())
          .map((r) => ({ url: r.url.trim(), sha256: r.sha256.trim().toLowerCase() })),
        reproduce: {
          steps: s.steps.trim(),
          script_url: opt(s.scriptUrl),
          result: s.result.trim(),
          chance: opt(s.chance),
        },
        innocent_explanation: s.innocent.trim(),
        found_by: foundBy(s) ?? { tool: '' },
        reproduces: reproduces.length ? reproduces : undefined,
        first_reported: first.length ? first : undefined,
        checks: {
          doi_index: s.chkDoiIndex,
          existing_issues: s.chkExistingIssues,
          pubpeer: s.chkPubpeer,
          crossref_updates: s.chkCrossref,
        },
      };
    }
    case 'update': {
      const c = normCase(s.caseId);
      return {
        kind: 'update',
        case: CASE_ID_RE.test(c) ? c : undefined,
        doi: CASE_ID_RE.test(c) ? undefined : doi,
        type: s.updateType || undefined,
        proposed_status: s.updateType === 'status-change' ? opt(s.proposedStatus) : undefined,
        flag: s.updateType === 'not-reproduced' ? opt(s.flag.toLowerCase()) : undefined,
        text: s.text.trim(),
        sources: splitLines(s.sources),
        found_by: foundBy(s) ?? { tool: '' },
      };
    }
    case 'lead':
      return {
        kind: 'lead',
        claim: s.claim.trim(),
        signals: s.signals,
        sources: splitLines(s.sources),
        why_not_a_case: opt(s.whyNotACase),
        found_by: foundBy(s) ?? { tool: '' },
      };
    case 'sweep':
      return {
        kind: 'sweep',
        name: s.sweepName.trim(),
        by: s.sweepBy.trim(),
        published: s.published.trim(),
        signals: s.signals,
        scanned: s.scanned.trim(),
        flagged: s.flagged.trim(),
        method: s.method.trim(),
        caveat: s.caveat.trim(),
        results_url: opt(s.resultsUrl),
        sources: splitLines(s.sources),
        found_by: foundBy(s),
      };
    case 'reply':
      return null;
  }
}

/** JSON with undefined keys removed, two-space indent. */
export const toJson = (obj: unknown) => JSON.stringify(obj, null, 2);

/* ---------- Issue ---------- */

const clip = (t: string, n: number) => {
  const one = t.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1).trimEnd()}…` : one;
};

const UPDATE_SHORT: Record<string, string> = {
  'not-reproduced': 'Flag did not hold',
  'new-evidence': 'New evidence',
  'status-change': 'Journal notice',
  response: 'Public response',
  correction: 'Error in the entry',
  withdrawal: 'Withdrawal',
};

export function issueTitle(s: FormState): string {
  const doi = extractDoi(s.doi) ?? s.doi.trim();
  switch (s.kind) {
    case 'case':
      return `[Case] ${clip(s.headline || doi || 'New case', 110)}`;
    case 'update': {
      const c = normCase(s.caseId);
      const what = UPDATE_SHORT[s.updateType] ?? 'Update';
      if (CASE_ID_RE.test(c)) return `[Update ${c}] ${what}`;
      const flag = s.updateType === 'not-reproduced' && s.flag.trim() ? `: ${s.flag.trim().toLowerCase()}` : '';
      return `[Update] ${what}${flag}${doi ? ` (${doi})` : ''}`;
    }
    case 'lead':
      return `[Lead] ${clip(s.claim || 'New lead', 100)}`;
    case 'sweep':
      return `[Sweep] ${clip(s.sweepName || 'New sweep', 100)}`;
    case 'reply': {
      const c = normCase(s.caseId);
      return `[Reply] ${CASE_ID_RE.test(c) ? c : doi || ''}`.trimEnd();
    }
  }
}

function replyCaseOrDoi(s: FormState) {
  const c = normCase(s.caseId);
  return CASE_ID_RE.test(c) ? c : (extractDoi(s.doi) ?? s.doi.trim());
}
function replyRole(s: FormState) {
  const base = ROLES.find((r) => r.id === s.role)?.label ?? '';
  const detail = s.roleDetail.trim();
  return detail ? (base ? `${base}: ${detail}` : detail) : base;
}

export function issueBody(s: FormState, siteUrl: string): string {
  if (s.kind === 'reply') {
    // Matches the headings of .github/ISSUE_TEMPLATE/right-of-reply.yml, which the checker parses.
    return [
      '### Case number or paper DOI',
      '',
      replyCaseOrDoi(s) || '_No response_',
      '',
      '### Your relationship to the paper',
      '',
      replyRole(s) || '_No response_',
      '',
      '### Your reply',
      '',
      s.reply.trim() || '_No response_',
      '',
      '### Supporting links',
      '',
      splitLines(s.links).join('\n') || '_No response_',
      '',
    ].join('\n');
  }
  const p = payload(s);
  return [`Prepared with the submission workbench at ${siteUrl}/submit.`, '', '```json', toJson(p), '```', ''].join('\n');
}

/** Above this many characters GitHub may refuse or cut the prefilled URL. */
export const URL_LIMIT = 6500;

export function issueUrl(s: FormState, repo: string, siteUrl: string): string {
  const title = issueTitle(s);
  if (s.kind === 'reply') {
    const q = new URLSearchParams({
      template: 'right-of-reply.yml',
      title,
      case: replyCaseOrDoi(s),
      role: replyRole(s),
      reply: s.reply.trim(),
      links: splitLines(s.links).join('\n'),
    });
    return `${repo}/issues/new?${q.toString()}`;
  }
  const q = new URLSearchParams({ title, body: issueBody(s, siteUrl) });
  return `${repo}/issues/new?${q.toString()}`;
}
export const blankIssueUrl = (repo: string, s: FormState) =>
  s.kind === 'reply'
    ? `${repo}/issues/new?${new URLSearchParams({ template: 'right-of-reply.yml', title: issueTitle(s) }).toString()}`
    : `${repo}/issues/new?${new URLSearchParams({ title: issueTitle(s) }).toString()}`;

/** A shell command that opens the issue with the GitHub CLI. Title single-quoted, body in a quoted heredoc. */
export function ghCommand(s: FormState, repo: string, siteUrl: string): string {
  const slug = repo.replace(/^https:\/\/github\.com\//, '');
  const title = `'${issueTitle(s).replace(/'/g, `'\\''`)}'`;
  const body = issueBody(s, siteUrl);
  let tag = 'SEED42_BODY';
  while (body.includes(tag)) tag += '_';
  return [`gh issue create --repo ${slug} \\`, `  --title ${title} \\`, `  --body-file - <<'${tag}'`, body.replace(/\n$/, ''), tag].join('\n');
}

/* ---------- URL query (prefill and sharing) ---------- */

export interface Prefill {
  kind?: Kind;
  doi?: string;
  caseId?: string;
  reproduces?: string[];
  flag?: string;
  type?: string;
}

export function readQuery(search: string): Prefill {
  const q = new URLSearchParams(search);
  const kind = q.get('kind');
  const type = q.get('type');
  return {
    kind: (KINDS as readonly string[]).includes(kind ?? '') ? (kind as Kind) : undefined,
    doi: q.get('doi') ?? undefined,
    caseId: q.get('case') ?? undefined,
    reproduces: q.get('reproduces') ? splitList(q.get('reproduces')!).filter((x) => FLAG_ID_RE.test(x)) : undefined,
    flag: q.get('flag') && FLAG_ID_RE.test(q.get('flag')!) ? q.get('flag')! : undefined,
    type: UPDATE_TYPES.some((t) => t.id === type) ? type! : undefined,
  };
}

/** Keep only the routing fields in the URL: never the free text a person is writing. */
export function writeQuery(s: FormState, base: string): string {
  const url = new URL(base);
  const q = url.searchParams;
  const set = (k: string, v: string | undefined) => (v ? q.set(k, v) : q.delete(k));
  set('kind', s.kind === 'case' ? undefined : s.kind);
  set('doi', extractDoi(s.doi) ?? undefined);
  set('case', CASE_ID_RE.test(normCase(s.caseId)) && (s.kind === 'update' || s.kind === 'reply') ? normCase(s.caseId) : undefined);
  const rep = splitList(s.reproduces).filter((x) => FLAG_ID_RE.test(x));
  set('reproduces', s.kind === 'case' && rep.length ? rep.join(',') : undefined);
  set('type', s.kind === 'update' ? s.updateType || undefined : undefined);
  set('flag', s.kind === 'update' && s.updateType === 'not-reproduced' && FLAG_ID_RE.test(s.flag.trim()) ? s.flag.trim() : undefined);
  return url.toString();
}
