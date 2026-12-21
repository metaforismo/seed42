/**
 * One queue item, built in the browser. Mirrors QueueItem.astro (the server-rendered first page) class for class;
 * change both together. Every value from the API is written with textContent or as an attribute, never as HTML.
 */
import { submitUrl } from '../../lib/taxonomy';
import { fmtInt, type QueueItem, type QueueFlag } from './queue-engine';

export const CHECKABLE_TEXT: Record<string, string> = {
  yes: 'Can be rerun from public files',
  partly: 'Partly rerunnable from public files',
  no: 'Needs data that is not public',
};
export const NOT_WRITTEN_UP = 'Not yet written up';
export const IMPACT_TEXT = 'The source says this changes a reported outcome';

export interface RowDict {
  signals: Record<string, string>;
  sources: Record<string, string>;
}

/** The three action links, shared with the server component. */
export function actions(it: Pick<QueueItem, 'doi' | 'slug' | 'flags' | 'claim'>) {
  const ids = it.flags.map((f) => f.id);
  return {
    reproduce: submitUrl({ kind: 'case', doi: it.doi, reproduces: ids }),
    notHeld: ids.length ? submitUrl({ kind: 'update', type: 'not-reproduced', doi: it.doi, flag: ids[0] }) : null,
    issues: it.claim,
    paper: `/papers/${it.slug}/`,
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function link(href: string, cls: string, text: string, external = false) {
  const a = el('a', cls, text);
  a.href = href;
  if (external) {
    a.target = '_blank';
    a.rel = 'noopener';
  }
  return a;
}

function flagNode(f: QueueFlag, dict: RowDict) {
  const box = el('div', 'q-flag');
  const by = el('p', 'q-flag-by');
  by.append(`Reported by ${dict.sources[f.source] ?? f.source} · `, el('span', 'mono', f.id), ' · ');
  by.append(link(f.url, 'q-flag-src', 'source report', true));
  box.append(by);
  if (f.headline_is_quote) {
    const q = el('blockquote', 'src-quote q-flag-quote');
    q.cite = f.url;
    q.append(el('p', undefined, f.headline));
    box.append(q);
  } else {
    box.append(el('p', 'q-flag-head', f.headline));
  }
  if (f.where || f.rule) {
    const dl = el('dl', 'q-check');
    if (f.where) {
      const row = el('div', 'q-check-row');
      row.append(el('dt', undefined, 'Where'), el('dd', undefined, f.where));
      dl.append(row);
    }
    if (f.rule) {
      const row = el('div', 'q-check-row');
      const dd = el('dd');
      const code = el('code', 'q-rule');
      code.append(el('span', 'hl', f.rule));
      dd.append(code);
      row.append(el('dt', undefined, 'Rule'), dd);
      dl.append(row);
    }
    box.append(dl);
  }
  return box;
}

export function buildItem(it: QueueItem, rank: number, dict: RowDict): HTMLElement {
  const art = el('article', 'q-item');
  art.append(el('span', 'q-rank mono', String(rank)));
  const main = el('div', 'q-main');

  const tags = el('p', 'q-tags');
  it.signals.forEach((id) => tags.append(el('span', 'signal-mark', dict.signals[id] ?? id)));
  const cue = el('span', 'q-cue');
  cue.append(el('span', `q-cell q-cell--${it.checkable ?? 'none'}`), el('span', undefined, it.checkable ? CHECKABLE_TEXT[it.checkable] : NOT_WRITTEN_UP));
  cue.firstElementChild!.setAttribute('aria-hidden', 'true');
  tags.append(cue);
  if (it.impact === 'changes-outcome') tags.append(el('span', 'q-impact', IMPACT_TEXT));
  main.append(tags);

  const h = el('h3', 'q-title');
  h.append(link(`/papers/${it.slug}/`, '', it.title));
  main.append(h);

  const meta = el('p', 'q-meta');
  const bits = [it.journal, it.year ? String(it.year) : null, it.citations != null ? `${fmtInt(it.citations)} citations` : null].filter(Boolean) as string[];
  bits.forEach((b) => meta.append(el('span', 'q-meta-bit', b)));
  meta.append(el('span', 'mono q-doi', it.doi));
  main.append(meta);

  if (it.flags.length) {
    const flags = el('div', 'q-flags');
    it.flags.forEach((f) => flags.append(flagNode(f, dict)));
    main.append(flags);
  }

  const a = actions(it);
  const acts = el('div', 'q-acts');
  acts.append(link(a.reproduce, 'btn q-go', 'Submit reproduction'));
  if (a.notHeld) acts.append(link(a.notHeld, 'q-act', 'Did not hold'));
  acts.append(link(a.issues, 'q-act', 'Check open issues ↗', true), link(a.paper, 'q-act', 'Open paper'));
  main.append(acts);

  art.append(main);
  return art;
}
