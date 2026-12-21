#!/usr/bin/env node
/**
 * Registry checks that the content schema cannot express, because they span entries or
 * collections. Runs on the built API, so it checks exactly what the public sees.
 *
 *   npm run build && npm run validate
 *
 * Errors fail the run (exit 1). Warnings are printed and do not.
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { problemsFor } from './editorial/rules.mjs';

const dist = resolve(process.argv[2] ?? 'dist');
const read = (p) => JSON.parse(readFileSync(resolve(dist, p), 'utf8'));

const errors = [];
const warnings = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const warn = (where, msg) => warnings.push(`${where}: ${msg}`);

const registry = read('api/registry.json');
const { cases, leads, sweeps } = registry;

const today = new Date();
const tomorrow = new Date(today.valueOf() + 864e5).toISOString().slice(0, 10);
const normDoi = (d) => d.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:/i, '').toLowerCase();

// Words the registry never uses in its own voice. Allowed inside quotation marks or a blockquote.
const BANNED = /\b(fraud\w*|fake[ds]?|faking|fabricat\w*)\b/i;
function checkWords(where, text) {
  if (!text) return;
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith('>')) continue; // blockquote = quotation
    const unquoted = line.replace(/"[^"]*"|“[^”]*”/g, '');
    const m = unquoted.match(BANNED);
    if (m) err(where, `uses "${m[0]}" outside a quotation: "${line.trim().slice(0, 100)}"`);
  }
}
const urls = (where, list) => {
  for (const u of list) if (u && !/^https:\/\//.test(u)) err(where, `non-https url ${u}`);
};

// --- Cases -----------------------------------------------------------------
const ids = new Set();
const dois = new Map();
for (const c of cases) {
  const w = c.id;
  if (!/^S42-\d{4}$/.test(c.id)) err(w, 'id must look like S42-0001');
  if (ids.has(c.id)) err(w, 'duplicate id');
  ids.add(c.id);

  if (!/^10\.\d{4,9}\/\S+$/.test(c.paper.doi)) err(w, `malformed DOI ${c.paper.doi}`);
  const d = normDoi(c.paper.doi);
  if (dois.has(d)) err(w, `same DOI as ${dois.get(d)} (${d}); one paper, one case`);
  dois.set(d, c.id);

  if (c.headline.length > 220) err(w, `headline is ${c.headline.length} characters; keep it under 220`);
  if (c.reported > tomorrow) err(w, `reported date ${c.reported} is in the future`);
  for (const h of c.history) if (h.date > tomorrow) err(w, `history date ${h.date} is in the future`);
  if (c.history[0].date < c.reported && c.history[0].status !== 'concern')
    warn(w, `first history entry (${c.history[0].date}) is before the reported date (${c.reported})`);

  if (c.paper.citations) {
    const age = (today - new Date(c.paper.citations.as_of)) / 864e5;
    if (age > 365) warn(w, `citation count is ${Math.round(age)} days old`);
  }

  checkWords(`${w} headline`, c.headline);
  c.history.forEach((h, i) => checkWords(`${w} history[${i}]`, h.note));
  checkWords(`${w} body`, c.body_markdown);
  if (c.response?.kind === 'summary') checkWords(`${w} response`, c.response.text);

  urls(w, [c.found_by?.url, c.response?.url, c.reproduce?.script, ...c.history.map((h) => h.url), ...c.sources.flatMap((s) => [s.url, s.archived])]);

  const social = c.sources.filter((s) => /\/\/(x|twitter)\.com\//.test(s.url) && !s.archived);
  if (social.length) warn(w, `${social.length} social media source(s) without an archived copy`);
}

// Gaps in numbering usually mean a merge went wrong.
const nums = [...ids].map((i) => +i.slice(4)).sort((a, b) => a - b);
nums.forEach((n, i) => {
  if (n !== i + 1) warn('cases', `numbering gap or offset at ${nums[i - 1] ?? 0} -> ${n}`);
});

// --- Leads -----------------------------------------------------------------
for (const l of leads) {
  const w = l.id;
  if (!/^L-\d{4}$/.test(l.id)) err(w, 'id must look like L-0001');
  for (const c of l.cases) if (!ids.has(c)) err(w, `points to ${c}, which is not a case`);
  if (/\bet al\b|\bDr\.? [A-Z]|\bProf\.? [A-Z]/.test(l.claim)) err(w, 'leads never name people');
  checkWords(w, l.claim);
  urls(w, l.sources.map((s) => s.url));
}

// --- Sweeps ----------------------------------------------------------------
for (const s of sweeps) {
  checkWords(s.id, [s.name, s.method, s.caveat, s.flagged].join('\n'));
  urls(s.id, s.sources.map((x) => x.url));
}

// --- Index -----------------------------------------------------------------
const index = read('api/doi-index.json');
for (const [doi, c] of dois) if (index[doi]?.case !== c) err('doi-index', `${doi} should map to ${c}`);

// --- Paper index (API v2) ---------------------------------------------------
// The v2 files are derived from the same sources; these checks catch a broken
// merge, a missing shard or a slug collision before the public sees it.
const v2 = read('api/v2/index.json');
const search = read('api/v2/search.json');
const lines = readFileSync(resolve(dist, 'api/v2/papers.jsonl'), 'utf8').trim().split('\n');
const papers = lines.map((l, i) => {
  try {
    return JSON.parse(l);
  } catch {
    err('papers.jsonl', `line ${i + 1} is not JSON`);
    return null;
  }
}).filter(Boolean);

const n = v2.counts.papers;
if (search.rows.length !== n) err('v2', `search.json has ${search.rows.length} rows, index says ${n} papers`);
if (papers.length !== n) err('v2', `papers.jsonl has ${papers.length} lines, index says ${n} papers`);

let inShards = 0;
const shardOf = (d) => createHash('sha256').update(d).digest('hex').slice(0, 2);
for (let i = 0; i < 256; i++) {
  const shard = i.toString(16).padStart(2, '0');
  const file = `api/v2/lookup/${shard}.json`;
  if (!existsSync(resolve(dist, file))) {
    err('v2', `missing ${file}`);
    continue;
  }
  for (const doi of Object.keys(read(file).papers)) {
    inShards++;
    if (shardOf(doi) !== shard) err(file, `${doi} belongs in shard ${shardOf(doi)}`);
  }
}
if (inShards !== n) err('v2', `lookup shards hold ${inShards} DOIs, index says ${n}`);

const slugs = new Set();
const flagIds = new Set();
let untitled = 0;
let gone = 0;
let writtenUp = 0;
for (const p of papers) {
  const w = `paper ${p.doi}`;
  if (!/^10\.\d{4,9}\/\S+$/.test(p.doi)) err(w, 'malformed DOI');
  if (p.doi !== normDoi(p.doi)) err(w, 'DOI is not normalised');
  if (slugs.has(p.slug)) err(w, `duplicate slug ${p.slug}`);
  slugs.add(p.slug);
  if (!/^[a-z0-9._-]+$/.test(p.slug)) err(w, `unsafe slug ${p.slug}`);
  if (!existsSync(resolve(dist, `api/v2/papers/${p.slug}.json`))) err(w, 'per-paper JSON missing');
  if (!existsSync(resolve(dist, `papers/${p.slug}/index.html`)) && existsSync(resolve(dist, 'papers'))) err(w, 'paper page missing');
  if (p.title === p.doi) untitled++;
  if (!p.reports.length) err(w, 'no reports');
  for (const r of p.reports) {
    if (r.kind === 'flag') {
      // Imported headlines follow our format too: the importer replaces any that allege intent or name people.
      if (/\b(fraud\w*|fake[ds]?|faking|fabricat\w*|falsif\w*|misconduct|manipulat\w*|doctored|forged)\b/i.test(r.headline))
        err(w, `flag ${r.id} headline alleges intent; the importer should have replaced it`);
      if (/\bet al\b|\b(Dr|Prof)\.? [A-Z]/.test(r.headline)) err(w, `flag ${r.id} headline names a person`);
      if (!r.headline_is_quote) checkWords(`${w} ${r.id}`, r.headline);
      if (flagIds.has(r.id)) err(w, `flag ${r.id} appears on two papers`);
      flagIds.add(r.id);
      if (r.gone) gone++;
      if (r.writeup) {
        // A write-up is our voice: the editorial rules apply to every field.
        writtenUp++;
        if (r.headline_is_quote) err(w, `flag ${r.id} has a write-up but its headline is marked as a quote`);
        const e = { id: r.id, headline: r.headline, signals: r.signals, ...r.writeup };
        delete e.reviewed;
        for (const m of problemsFor(e)) err(w, `write-up ${m}`);
        checkWords(`${w} ${r.id}`, [r.headline, r.writeup.where, r.writeup.summary, r.writeup.why_it_matters, r.writeup.innocent, r.writeup.settle].join('\n'));
      }
    } else {
      checkWords(`${w} ${r.id}`, r.headline);
    }
    urls(w, [r.url, r.pubpeer]);
  }
  if (p.case && dois.get(p.doi) !== p.case.id) err(w, `case ${p.case.id} does not match the v1 index`);
  const last = (t) => p.journal_notices?.filter((x) => x.type === t).at(-1);
  if (p.case && p.notices.retracted && p.case.status !== 'retracted')
    warn(w, `${p.case.id} is "${p.case.status}" but a retraction notice is on record (${last('retraction')?.date}); file an update`);
}
for (const [doi, c] of dois) if (!papers.some((p) => p.doi === doi && p.case?.id === c)) err('v2', `${c} (${doi}) missing from the paper index`);
if (untitled) warn('v2', `${untitled} paper(s) have no title from any source; pages show the DOI`);
if (gone) warn('v2', `${gone} flag(s) are no longer listed by their source`);

// Every write-up must belong to a flag the registry holds; flags without one show the source's quote.
const editorialDir = resolve('src/data/editorial');
if (existsSync(editorialDir)) {
  for (const name of readdirSync(editorialDir).filter((n) => n.endsWith('.json'))) {
    const doc = JSON.parse(readFileSync(resolve(editorialDir, name), 'utf8'));
    const flagFile = resolve('src/data/flags', name);
    const headlines = existsSync(flagFile) ? new Map(JSON.parse(readFileSync(flagFile, 'utf8')).map((f) => [f.id, f.headline])) : new Map();
    let stale = 0;
    for (const [id, e] of Object.entries(doc.entries ?? {})) {
      if (!flagIds.has(id)) err(`editorial/${name}`, `${id} is not a flag in the registry`);
      else if (headlines.has(id) && e.source_sha !== createHash('sha256').update(headlines.get(id)).digest('hex').slice(0, 12)) stale++;
    }
    if (stale) warn(`editorial/${name}`, `${stale} write-up(s) predate the source's current report and are not shown; run scripts/editorial/prepare.mjs`);
  }
}
if (flagIds.size && writtenUp < flagIds.size) warn('v2', `${flagIds.size - writtenUp} of ${flagIds.size} flags have no Seed42 write-up yet; they show the source's headline as a quote`);

if (existsSync(resolve(dist, 'api/v2/stats.json'))) {
  const stats = read('api/v2/stats.json');
  if (stats.totals?.papers !== n) err('v2/stats.json', `totals.papers is ${stats.totals?.papers}, index says ${n}`);
  if (stats.totals?.with_case !== v2.counts.with_case)
    err('v2/stats.json', `totals.with_case is ${stats.totals?.with_case}, index says ${v2.counts.with_case}`);
  if (stats.totals?.flags !== flagIds.size)
    err('v2/stats.json', `totals.flags is ${stats.totals?.flags}, counted ${flagIds.size}`);
  if (typeof stats.caveat !== 'string' || !stats.caveat.trim()) err('v2/stats.json', 'missing non-empty caveat');
  else checkWords('v2/stats.json caveat', stats.caveat);
}

if (existsSync(resolve(dist, 'api/v2/journals.json'))) {
  const journals = read('api/v2/journals.json');
  if (!Array.isArray(journals.journals) || journals.total_journals !== journals.journals.length)
    err('v2/journals.json', `total_journals (${journals.total_journals}) does not match journals.length (${journals.journals?.length})`);
  if (typeof journals.caveat !== 'string' || !journals.caveat.trim()) err('v2/journals.json', 'missing non-empty caveat');
  else checkWords('v2/journals.json caveat', journals.caveat);
}

if (existsSync(resolve(dist, 'api/v2/feed.json'))) {
  const feed = read('api/v2/feed.json');
  if (feed.version !== 'https://jsonfeed.org/version/1.1')
    err('v2/feed.json', `version must be https://jsonfeed.org/version/1.1, got ${feed.version}`);
  if (!Array.isArray(feed.items)) err('v2/feed.json', 'items must be an array');
}

if (existsSync(resolve(dist, 'api/v2/queue.json'))) {
  const queue = read('api/v2/queue.json');
  const paperByDoi = new Map(papers.map((p) => [p.doi, p]));
  if (!Array.isArray(queue.items)) {
    err('v2/queue.json', 'items must be an array');
  } else {
    if (queue.count !== queue.items.length)
      err('v2/queue.json', `count (${queue.count}) does not match items.length (${queue.items.length})`);
    if (typeof queue.counts?.total_eligible !== 'number' || queue.counts.total_eligible < queue.count)
      err('v2/queue.json', `counts.total_eligible (${queue.counts?.total_eligible}) must be >= count (${queue.count})`);
    for (const item of queue.items) {
      const p = paperByDoi.get(item.doi);
      if (!p) {
        err('v2/queue.json', `queued DOI ${item.doi} is not in papers.jsonl`);
        continue;
      }
      if (p.case) err('v2/queue.json', `queued DOI ${item.doi} already has case ${p.case.id}`);
      if (p.notices?.retracted) err('v2/queue.json', `queued DOI ${item.doi} is retracted`);
    }
  }
}

const pagesSitemapPath = resolve(dist, 'sitemaps/pages.xml');
if (!existsSync(pagesSitemapPath)) {
  warn('sitemaps/pages.xml', 'missing from dist');
} else {
  const xml = readFileSync(pagesSitemapPath, 'utf8');
  for (const path of ['/queue/', '/stats/', '/check/', '/submit/']) {
    if (!xml.includes(`${path}</loc>`)) err('sitemaps/pages.xml', `missing ${path}`);
  }
}

for (const w of warnings) console.warn(`warn  ${w}`);
for (const e of errors) console.error(`error ${e}`);
console.log(`\n${cases.length} cases, ${leads.length} leads, ${sweeps.length} sweeps, ${papers.length} papers, ${flagIds.size} flags: ${errors.length} errors, ${warnings.length} warnings`);
process.exit(errors.length ? 1 : 0);
