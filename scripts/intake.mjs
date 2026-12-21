#!/usr/bin/env node
/**
 * Editor triage & scaffolder CLI: turn a validated submission issue (human form or agent JSON)
 * into a ready-to-review draft case, recheck entry, or lead entry.
 *
 * Dry-run by default: prints target path and generated content to stdout without writing files.
 *
 *   node scripts/intake.mjs --file issue.md --title "[Case] ..." [--offline] [--verify-hashes] [--write]
 *   node scripts/intake.mjs --issue 42 [--repo metaforismo/seed42] [--verify-hashes] [--write]
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  checkSubmission,
  parseSubmissionInput,
  normDoi,
  lookupDoi,
  getPaperFlags,
} from './lib/submission.mjs';

const MAX_HASH_BYTES = 25 * 1024 * 1024;
const HASH_TIMEOUT_MS = 20_000;
const CROSSREF_TIMEOUT_MS = 15_000;
const USER_AGENT = 'Seed42-Intake/1.0 (https://seed42.vercel.app)';

const { values: args } = parseArgs({
  options: {
    file: { type: 'string' },
    title: { type: 'string' },
    issue: { type: 'string' },
    repo: { type: 'string', default: 'metaforismo/seed42' },
    dist: { type: 'string', default: 'dist' },
    offline: { type: 'boolean', default: false },
    'verify-hashes': { type: 'boolean', default: false },
    write: { type: 'boolean', default: false },
    force: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
  strict: true,
});

if (args.help || (!args.file && !args.issue)) {
  console.log(`Usage:
  node scripts/intake.mjs --file issue.md --title "[Case] ..." [--offline] [--verify-hashes] [--write] [--force]
  node scripts/intake.mjs --issue 42 [--repo metaforismo/seed42] [--offline] [--verify-hashes] [--write] [--force]`);
  process.exit(args.help ? 0 : 1);
}

const today = new Date().toISOString().slice(0, 10);
const yamlStr = (s) => JSON.stringify(String(s ?? '').replace(/\r?\n/g, ' ').trim());

function nextCaseId(casesDir = 'src/content/cases') {
  if (!existsSync(casesDir)) return 's42-0001';
  let max = 0;
  for (const name of readdirSync(casesDir)) {
    const m = name.match(/^s42-(\d{4})\.md$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `s42-${String(max + 1).padStart(4, '0')}`;
}

function nextRecheckId(rechecksPath = 'src/data/rechecks.json') {
  if (!existsSync(rechecksPath)) return 'R-0001';
  const doc = JSON.parse(readFileSync(rechecksPath, 'utf8'));
  let max = 0;
  for (const r of doc.rechecks ?? []) {
    const m = String(r.id ?? '').match(/^R-(\d{4})$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `R-${String(max + 1).padStart(4, '0')}`;
}

function nextLeadId(leadsPath = 'src/data/leads.yaml') {
  if (!existsSync(leadsPath)) return 'L-0001';
  const text = readFileSync(leadsPath, 'utf8');
  let max = 0;
  for (const m of text.matchAll(/^-\s+id:\s+L-(\d{4})\b/gm)) {
    max = Math.max(max, Number(m[1]));
  }
  return `L-${String(max + 1).padStart(4, '0')}`;
}

const ISSUE_NUM_RE = /^\d+$/;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

async function fetchIssue(repo, issueNum) {
  if (!REPO_RE.test(String(repo))) {
    throw new Error(`Invalid repository name "${repo}"; expected owner/repo.`);
  }
  if (!ISSUE_NUM_RE.test(String(issueNum))) {
    throw new Error(`Invalid issue number "${issueNum}"; expected digits only.`);
  }
  const url = `https://api.github.com/repos/${repo}/issues/${issueNum}`;
  const headers = {
    'User-Agent': USER_AGENT,
    Accept: 'application/vnd.github+json',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`GitHub API returned ${res.status} for ${url}`);
  const data = await res.json();
  return { title: data.title ?? '', body: data.body ?? '', url: data.html_url ?? url };
}

async function fetchCrossref(doi) {
  const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(CROSSREF_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Crossref returned ${res.status} for ${doi}`);
  const { message } = await res.json();
  const rawTitle = Array.isArray(message.title) ? message.title[0] : (message.title ?? '');
  const title = String(rawTitle).replace(/^(RETRACTED|WITHDRAWN)\s*:\s*/i, '').trim();
  const journal = (Array.isArray(message['container-title']) ? message['container-title'][0] : message['container-title']) || '';
  const dateParts =
    message['published-print']?.['date-parts']?.[0] ??
    message['published-online']?.['date-parts']?.[0] ??
    message.issued?.['date-parts']?.[0] ??
    message.created?.['date-parts']?.[0];
  const year = dateParts?.[0] ? Number(dateParts[0]) : null;
  let authors = '';
  if (Array.isArray(message.author) && message.author.length > 0) {
    const first = message.author[0].family || message.author[0].name || '';
    authors = first ? (message.author.length > 1 ? `${first} et al.` : first) : '';
  }
  const citations = typeof message['is-referenced-by-count'] === 'number' ? message['is-referenced-by-count'] : null;
  return { title, journal, year, authors, citations };
}

async function verifyEvidenceHash(url, expected) {
  if (!url || !url.startsWith('https://')) {
    return { url, expected, actual: null, status: 'error', bytes: 0, error: 'Non-https URL rejected' };
  }
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(HASH_TIMEOUT_MS),
    });
    if (!res.ok) {
      return { url, expected, actual: null, status: 'error', bytes: 0, error: `HTTP ${res.status}` };
    }
    const contentLength = Number(res.headers.get('content-length') ?? 0);
    if (contentLength > MAX_HASH_BYTES) {
      return { url, expected, actual: null, status: 'too-large', bytes: contentLength, error: `Content-Length exceeds 25 MB` };
    }
    const hash = createHash('sha256');
    let bytes = 0;
    const reader = res.body?.getReader();
    if (!reader) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength > MAX_HASH_BYTES) {
        return { url, expected, actual: null, status: 'too-large', bytes: buf.byteLength, error: 'Body exceeds 25 MB' };
      }
      hash.update(buf);
      bytes = buf.byteLength;
    } else {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > MAX_HASH_BYTES) {
          await reader.cancel().catch(() => {});
          return { url, expected, actual: null, status: 'too-large', bytes, error: 'Stream exceeded 25 MB cap' };
        }
        hash.update(value);
      }
    }
    const actual = hash.digest('hex');
    const status = expected ? (actual === expected.toLowerCase() ? 'match' : 'mismatch') : 'computed';
    return { url, expected: expected ?? null, actual, status, bytes };
  } catch (err) {
    return { url, expected, actual: null, status: 'error', bytes: 0, error: err.message };
  }
}

function labelForUrl(u) {
  if (/x\.com|twitter\.com/.test(u)) return 'Original post on X';
  if (/pubpeer\.com/.test(u)) return 'PubPeer thread';
  if (/audit\.science/.test(u)) return 'Audit Science finding';
  if (/github\.com.*issues/.test(u)) return 'Submission issue';
  if (/\.xlsx(\?|$)/i.test(u)) return 'Source Data file (Excel)';
  if (/\.csv(\?|$)/i.test(u)) return 'Source Data file (CSV)';
  if (/\.pdf(\?|$)/i.test(u)) return 'Supplementary file (PDF)';
  try {
    return `Source (${new URL(u).hostname})`;
  } catch {
    return 'Source';
  }
}

function buildCaseMarkdown({ id, parsed, title, crossref, existingFlags, issueUrl, hashResults }) {
  const isAgent = parsed.mode === 'agent';
  const d = parsed.data ?? {};
  const titleText = title.replace(/^\[Case\]\s*/i, '').trim();

  const doi = isAgent ? normDoi(d.doi) : normDoi(d.doi ?? '');
  const headline = (isAgent ? d.headline : d.headline) || titleText || 'TODO: headline';
  const signals = Array.isArray(d.signals) && d.signals.length > 0 ? d.signals : ['reporting-error'];
  const whereText = d.where || 'TODO: exact location';
  const innocentText = isAgent ? (d.innocent_explanation || 'TODO: innocent explanation') : (d.innocent || 'TODO: innocent explanation');
  const reproduceSteps = isAgent ? (d.reproduce?.steps || '') : (d.reproduceSteps || '');
  const reproduceResult = isAgent ? (d.reproduce?.result || 'TODO: observed result') : 'TODO: observed result';
  const reproduceChance = isAgent ? (d.reproduce?.chance || '') : '';
  const scriptUrl = isAgent ? d.reproduce?.script_url : null;
  const foundByName = (isAgent ? d.found_by?.name : d.credit) || 'Anonymous';
  const foundByTool = isAgent ? d.found_by?.tool : d.tool;
  const reproducesList = Array.isArray(d.reproduces) ? d.reproduces : [];
  const evidenceFiles = isAgent
    ? (Array.isArray(d.evidence_files) ? d.evidence_files : [])
    : (Array.isArray(d.evidenceFiles) ? d.evidenceFiles.filter((f) => f.url) : []);

  const sourcesList = [];
  const seenUrls = new Set();
  const pushSource = (u, lbl) => {
    if (!u || !u.startsWith('https://') || seenUrls.has(u)) return;
    seenUrls.add(u);
    sourcesList.push({ label: lbl || labelForUrl(u), url: u });
  };
  if (isAgent) {
    for (const u of d.first_reported ?? []) pushSource(u);
  } else {
    for (const u of d.sources ?? []) pushSource(u);
  }
  if (issueUrl) pushSource(issueUrl, 'Submission issue on GitHub');
  for (const ef of evidenceFiles) pushSource(ef.url);
  if (doi) pushSource(`https://doi.org/${doi}`, 'The paper (DOI)');

  const paperTitle = crossref?.title || `TODO: paper title for ${doi}`;
  const paperJournal = crossref?.journal || 'TODO: journal';
  const paperYear = crossref?.year || new Date().getUTCFullYear();
  const paperAuthors = crossref?.authors || null;
  const citations = crossref?.citations;

  const fm = [
    '---',
    `headline: ${yamlStr(headline)}`,
    'paper:',
    `  title: ${yamlStr(paperTitle)}`,
  ];
  if (paperAuthors) fm.push(`  authors: ${yamlStr(paperAuthors)}`);
  fm.push(`  journal: ${yamlStr(paperJournal)}`);
  fm.push(`  year: ${paperYear}`);
  fm.push(`  doi: ${doi}`);
  if (typeof citations === 'number') {
    fm.push('  citations:');
    fm.push(`    count: ${citations}`);
    fm.push('    source: Crossref');
    fm.push(`    asOf: ${today}`);
  }
  fm.push('field: TODO');
  fm.push(`signals: [${signals.join(', ')}]`);
  fm.push('status: reproduced');
  fm.push('foundBy:');
  fm.push(`  name: ${yamlStr(foundByName)}`);
  if (foundByTool) fm.push(`  tool: ${yamlStr(foundByTool)}`);
  if (issueUrl) fm.push(`  url: ${issueUrl}`);
  fm.push(`reported: ${today}`);
  if (reproducesList.length > 0) {
    fm.push(`reproduces: [${reproducesList.join(', ')}]`);
  } else if (existingFlags.length > 0) {
    fm.push(`# Existing flags on this DOI in the registry (uncomment if reproduced):`);
    fm.push(`# reproduces: [${existingFlags.join(', ')}]`);
  }
  fm.push('history:');
  fm.push(`  - date: ${today}`);
  fm.push('    status: reproduced');
  fm.push(`    note: ${yamlStr('Draft scaffolded from submission issue. Editor must rerun on pinned public files before merging.')}`);
  if (issueUrl) fm.push(`    url: ${issueUrl}`);
  if (scriptUrl) {
    fm.push('reproduce:');
    fm.push(`  script: ${scriptUrl}`);
    fm.push(`  command: ${yamlStr(`# TODO: command to run ${id}`)}`);
    fm.push(`  result: ${yamlStr(reproduceResult)}`);
    fm.push(`  date: ${today}`);
  } else {
    fm.push('# TODO: add reproduce block once a public reproduction script URL exists.');
  }
  fm.push(`settle: ${yamlStr('TODO: what raw data or record would settle this case.')}`);
  fm.push('sources:');
  for (const s of sourcesList) {
    fm.push(`  - label: ${yamlStr(s.label)}`);
    fm.push(`    url: ${s.url}`);
  }
  fm.push('---');

  const bodyLines = [
    '',
    '## What was found',
    '',
    headline,
    '',
    `Location: ${whereText}`,
  ];

  if (existingFlags.length > 0) {
    bodyLines.push('', `Existing registry flag(s) on this DOI: ${existingFlags.join(', ')}.`);
  }

  bodyLines.push('', '## What might explain it innocently', '', innocentText, '', '## How to reproduce', '');
  if (reproduceSteps) bodyLines.push(reproduceSteps, '');
  if (reproduceResult && reproduceResult !== 'TODO: observed result') bodyLines.push(`Observed result: ${reproduceResult}`, '');
  if (reproduceChance) bodyLines.push(`Chance estimate: ${reproduceChance}`, '');
  if (evidenceFiles.length > 0) {
    bodyLines.push('Evidence files:');
    for (const ef of evidenceFiles) {
      const hr = hashResults.find((h) => h.url === ef.url);
      const shaNote = ef.sha256 ? ` (submitted sha256: \`${ef.sha256}\`)` : '';
      const verifyNote = hr
        ? hr.status === 'match'
          ? ' [hash VERIFIED]'
          : hr.status === 'mismatch'
            ? ` [hash MISMATCH — got \`${hr.actual}\`]`
            : hr.status === 'computed'
              ? ` [computed sha256: \`${hr.actual}\`]`
              : ` [hash check failed: ${hr.error}]`
        : '';
      bodyLines.push(`- ${ef.url}${shaNote}${verifyNote}`);
    }
    bodyLines.push('');
  }

  return `${fm.join('\n')}\n${bodyLines.join('\n')}`;
}

async function main() {
  let title = args.title ?? process.env.ISSUE_TITLE ?? '';
  let body = '';
  let issueUrl = null;

  if (args.issue) {
    const issue = await fetchIssue(args.repo, args.issue);
    title = issue.title;
    body = issue.body;
    issueUrl = issue.url;
  } else {
    body = readFileSync(resolve(args.file), 'utf8');
    if (!title) {
      console.error('Error: --title is required when using --file (or set ISSUE_TITLE).');
      process.exit(1);
    }
  }

  const check = checkSubmission({ title, body, distDir: args.dist });
  if (!check.ok) {
    console.error(`Submission check failed (${check.problems.length} problem(s)):`);
    for (const p of check.problems) console.error(`  - ${p}`);
    if (!args.force) process.exit(1);
    console.error('Continuing because --force was passed.');
  }

  const parsed = parseSubmissionInput({ title, body });
  const kind = parsed.data?.kind ?? parsed.titleKind;

  if (kind === 'case') {
    const id = nextCaseId();
    const targetPath = join('src/content/cases', `${id}.md`);
    const doi = normDoi(parsed.data?.doi ?? '');
    let crossref = null;
    if (!args.offline && doi) {
      try {
        crossref = await fetchCrossref(doi);
      } catch (err) {
        console.error(`Warning: Crossref lookup failed (${err.message}); using placeholders.`);
      }
    }
    const paper = doi ? lookupDoi(doi, args.dist) : null;
    const existingFlags = paper ? getPaperFlags(paper.slug, args.dist) : [];

    const hashResults = [];
    if (args['verify-hashes']) {
      const efs = parsed.mode === 'agent' ? (parsed.data?.evidence_files ?? []) : (parsed.data?.evidenceFiles ?? []);
      for (const ef of efs) {
        if (ef?.url) hashResults.push(await verifyEvidenceHash(ef.url, ef.sha256));
      }
    }

    const md = buildCaseMarkdown({ id, parsed, title, crossref, existingFlags, issueUrl, hashResults });
    if (args.write) {
      if (existsSync(targetPath)) throw new Error(`Refusing to overwrite existing file: ${targetPath}`);
      writeFileSync(targetPath, md, 'utf8');
      console.log(`Wrote ${targetPath} (${id.toUpperCase()})`);
    } else {
      console.log(`# Target: ${targetPath} (${id.toUpperCase()}) [dry-run]`);
      console.log(md);
    }
    return;
  }

  if (kind === 'update') {
    const isAgent = parsed.mode === 'agent';
    const d = parsed.data ?? {};
    const updateType = isAgent ? d.type : d.updateType;
    const doi = normDoi(isAgent ? d.doi : d.updateDoi);
    const flag = isAgent ? d.flag : d.flag;

    if (updateType === 'not-reproduced' && doi && flag) {
      const rechecksPath = 'src/data/rechecks.json';
      const id = nextRecheckId(rechecksPath);
      const by = isAgent
        ? [d.found_by?.name, d.found_by?.tool].filter(Boolean).join(' (') + (d.found_by?.name && d.found_by?.tool ? ')' : '')
        : [d.credit, d.tool].filter(Boolean).join(' (') + (d.credit && d.tool ? ')' : '');
      const srcUrl = issueUrl || (isAgent ? d.sources?.[0] : d.sources?.[0]) || `https://doi.org/${doi}`;
      const entry = {
        id,
        doi,
        flags: [flag],
        result: 'not-reproduced',
        date: today,
        note: (d.text || 'TODO: note what was rerun and what came out.').replace(/\r?\n/g, ' ').trim(),
        by: by || 'Anonymous',
        url: srcUrl,
      };
      if (args.write) {
        const doc = JSON.parse(readFileSync(rechecksPath, 'utf8'));
        doc.rechecks.push(entry);
        writeFileSync(rechecksPath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
        console.log(`Appended ${id} to ${rechecksPath}`);
      } else {
        console.log(`# Target: ${rechecksPath} (${id}) [dry-run]`);
        console.log(JSON.stringify(entry, null, 2));
      }
      return;
    }

    console.log(`# Update type "${updateType ?? 'unknown'}" requires manual editor triage.`);
    console.log(JSON.stringify(parsed.data, null, 2));
    return;
  }

  if (kind === 'lead') {
    const leadsPath = 'src/data/leads.yaml';
    const id = nextLeadId(leadsPath);
    const d = parsed.data ?? {};
    const claim = d.claim || title.replace(/^\[Lead\]\s*/i, '').trim() || 'TODO: claim';
    const signals = Array.isArray(d.signals) && d.signals.length > 0 ? d.signals : ['reporting-error'];
    const sources = Array.isArray(d.sources) ? d.sources : [];
    const lines = [
      `- id: ${id}`,
      `  claim: ${yamlStr(claim)}`,
      `  signals: [${signals.join(', ')}]`,
      `  seen: ${today}`,
      '  status: open',
      '  sources:',
    ];
    for (const u of sources) {
      lines.push(`    - label: ${yamlStr(labelForUrl(u))}`);
      lines.push(`      url: ${u}`);
    }
    if (sources.length === 0 && issueUrl) {
      lines.push(`    - label: ${yamlStr('Submission issue on GitHub')}`);
      lines.push(`      url: ${issueUrl}`);
    }
    const block = `${lines.join('\n')}\n`;
    if (args.write) {
      const existing = existsSync(leadsPath) ? readFileSync(leadsPath, 'utf8') : '';
      const sep = existing && !existing.endsWith('\n') ? '\n' : '';
      writeFileSync(leadsPath, `${existing}${sep}${block}`, 'utf8');
      console.log(`Appended ${id} to ${leadsPath}`);
    } else {
      console.log(`# Target: ${leadsPath} (${id}) [dry-run]`);
      console.log(block);
    }
    return;
  }

  console.error(`Unsupported submission kind for intake: ${kind ?? 'none'}`);
  process.exit(1);
}

main().catch((err) => {
  console.error(`Intake error: ${err.message}`);
  process.exit(1);
});
