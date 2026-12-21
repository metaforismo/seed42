#!/usr/bin/env node
/**
 * Check DOIs in a bibliography, reference list, BibTeX, RIS, Markdown, or stdin
 * against Seed42's sharded lookup index.
 *
 *   node scripts/check-dois.mjs refs.bib
 *   cat manuscript.md | node scripts/check-dois.mjs
 *   node scripts/check-dois.mjs --remote refs.bib
 *   node scripts/check-dois.mjs --json --exit-code refs.bib
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { extractDois, groupByShard } from '../src/lib/doi-extract.ts';

const REMOTE_BASE = 'https://seed42.vercel.app/api/v2/lookup';
const USER_AGENT = 'Seed42-CheckDOIs/1.0';
const MAX_CONCURRENCY = 6;

function printHelp() {
  console.log(`Usage: node scripts/check-dois.mjs [options] [file]

Check DOIs extracted from a file (or stdin) against Seed42's v2 lookup shards.

Options:
  --dist <dir>    Read local shards from <dir>/api/v2/lookup/{xx}.json (default: dist)
  --remote        Query ${REMOTE_BASE}/{xx}.json (concurrency <= ${MAX_CONCURRENCY})
  --json          Print machine-readable JSON { checked, listed, unlisted, hits, misses }
  --exit-code     Exit 2 if any DOI is listed in Seed42, 0 if none
  --help, -h      Show this help message`);
}

function parseArgs(argv) {
  const opts = {
    dist: 'dist',
    remote: false,
    json: false,
    exitCode: false,
    help: false,
    file: null,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--remote') opts.remote = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--exit-code') opts.exitCode = true;
    else if (arg === '--dist') {
      const next = argv[++i];
      if (!next) {
        console.error('error: --dist requires a directory path');
        process.exit(1);
      }
      opts.dist = next;
    } else if (arg.startsWith('--dist=')) {
      opts.dist = arg.slice('--dist='.length);
    } else if (arg.startsWith('-')) {
      console.error(`error: unknown option ${arg}`);
      process.exit(1);
    } else if (opts.file === null) {
      opts.file = arg;
    } else {
      console.error(`error: unexpected argument ${arg}`);
      process.exit(1);
    }
  }
  return opts;
}

const shardOf = (doi) => createHash('sha256').update(doi).digest('hex').slice(0, 2);

async function readInput(file) {
  if (file) {
    return readFileSync(resolve(file), 'utf8');
  }
  if (process.stdin.isTTY) {
    printHelp();
    process.exit(1);
  }
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function loadLocalShard(distDir, shard) {
  const path = resolve(distDir, 'api/v2/lookup', `${shard}.json`);
  if (!existsSync(path)) {
    throw new Error(`Missing local lookup shard ${path}. Run "npm run build" or pass --remote.`);
  }
  const data = JSON.parse(readFileSync(path, 'utf8'));
  return data.papers ?? {};
}

async function fetchRemoteShard(shard) {
  const url = `${REMOTE_BASE}/${shard}.json`;
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  }
  const data = await res.json();
  return data.papers ?? {};
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  const count = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: count }, worker));
  return results;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const input = await readInput(opts.file);
  const extracted = extractDois(input);
  const byShard = groupByShard(
    extracted.map((e) => e.doi),
    shardOf,
  );
  const shardKeys = [...byShard.keys()];

  const shardData = new Map();
  if (opts.remote) {
    await mapWithConcurrency(shardKeys, MAX_CONCURRENCY, async (shard) => {
      shardData.set(shard, await fetchRemoteShard(shard));
    });
  } else {
    for (const shard of shardKeys) {
      shardData.set(shard, loadLocalShard(opts.dist, shard));
    }
  }

  const hits = [];
  const misses = [];
  for (const item of extracted) {
    const shard = shardOf(item.doi);
    const papers = shardData.get(shard) ?? {};
    const entry = papers[item.doi];
    if (entry) {
      hits.push({
        doi: item.doi,
        count: item.count,
        line: item.line,
        status: entry.status,
        case: entry.case ?? null,
        title: entry.title ?? item.doi,
        journal: entry.journal ?? null,
        year: entry.year ?? null,
        signals: entry.signals ?? [],
        sources: entry.sources ?? [],
        reports: entry.reports ?? 0,
        impact: entry.impact ?? null,
        retracted: Boolean(entry.retracted),
        page: entry.page ?? null,
        json: entry.json ?? null,
      });
    } else {
      misses.push({
        doi: item.doi,
        count: item.count,
        line: item.line,
      });
    }
  }

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          checked: extracted.length,
          listed: hits.length,
          unlisted: misses.length,
          hits,
          misses,
        },
        null,
        2,
      ),
    );
  } else if (extracted.length === 0) {
    console.log('No DOIs found in input.');
  } else {
    console.log(`Checked ${extracted.length} unique DOI(s): ${hits.length} listed, ${misses.length} unlisted.\n`);
    for (const h of hits) {
      const tag = h.case ? `${h.case} (${h.status})` : h.status;
      const lineInfo = h.line ? `line ${h.line}` : '';
      const countInfo = h.count > 1 ? `x${h.count}` : '';
      const meta = [lineInfo, countInfo].filter(Boolean).join(', ');
      console.log(`  LISTED  ${h.doi}  [${tag}]${meta ? ` (${meta})` : ''}`);
      if (h.title && h.title !== h.doi) console.log(`          ${h.title}`);
      if (h.page) console.log(`          ${h.page}`);
    }
    if (!hits.length) {
      console.log('None of the checked DOIs are listed in Seed42.');
    }
  }

  if (opts.exitCode && hits.length > 0) {
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(`error: ${err.message}`);
  process.exit(1);
});
