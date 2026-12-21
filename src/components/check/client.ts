/**
 * The page behaviour for /check. Everything that came from the reader or from a lookup shard is written with
 * textContent or append(), never as HTML.
 */
import { extractDois } from '../../lib/doi-extract';
import { canReproduce, check, entriesWithoutDoi, isRetracted, sortListed, toCsv, toMarkdown, type Dict, type Row, type Summary } from './engine';

type View = 'listed' | 'all' | 'unlisted';
type Listed = Row & { hit: Summary };

const MAX_BYTES = 5 * 1024 * 1024;
const nf = (n: number) => n.toLocaleString('en-GB');
const plural = (n: number, one: string, many = `${one}s`) => `${nf(n)} ${n === 1 ? one : many}`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function link(href: string, text: string, cls?: string) {
  const a = el('a', cls, text);
  a.href = href;
  return a;
}
const hidden = (text: string) => el('span', 'visually-hidden', text);

export function init(root: HTMLElement) {
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const form = $<HTMLFormElement>('[data-form]');
  const area = $<HTMLTextAreaElement>('[data-input]');
  const file = $<HTMLInputElement>('[data-file]');
  const drop = $('[data-drop]');
  const detected = $('[data-detected]');
  const message = $('[data-message]');
  const progress = $('[data-progress]');
  const bar = $<HTMLProgressElement>('[data-bar]');
  const progressText = $('[data-progress-text]');
  const status = $('[data-status]');
  const results = $('[data-results]');
  const data = JSON.parse($('[data-json]').textContent || '{}') as Dict & { sample: string };

  let run = 0;
  let rows: Row[] = [];
  let noDoi: string[] = [];
  let view: View = 'listed';
  let timer = 0;

  const say = (text: string) => {
    message.textContent = text;
    message.hidden = !text;
  };

  const count = () => {
    const found = extractDois(area.value).length;
    detected.textContent = area.value.trim() ? `${plural(found, 'DOI')} in the text` : 'Nothing pasted yet';
  };
  area.addEventListener('input', () => {
    say('');
    clearTimeout(timer);
    timer = window.setTimeout(count, 200);
  });
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  async function start(moveFocus: boolean) {
    const mine = ++run;
    say('');
    count();
    const found = extractDois(area.value);
    results.hidden = true;
    progress.hidden = true;
    if (!found.length) {
      say(
        area.value.trim()
          ? 'No DOIs found in that text. References without a DOI can’t be checked. A DOI looks like 10.1038/s41586-020-2649-2.'
          : 'Paste a reference list or choose a file first.',
      );
      area.focus();
      return;
    }
    if (!globalThis.crypto?.subtle) {
      say('This browser can’t hash DOIs on this connection. Open the page over https and try again.');
      return;
    }
    progress.hidden = false;
    status.textContent = `Checking ${plural(found.length, 'DOI')}.`;
    const checked = await check(found, (done, total) => {
      if (mine !== run) return;
      bar.max = total || 1;
      bar.value = done;
      progressText.textContent = `Checking ${plural(found.length, 'DOI')} across ${plural(total, 'shard')}… ${done} of ${total}`;
    });
    if (mine !== run) return;
    rows = checked;
    noDoi = entriesWithoutDoi(area.value);
    progress.hidden = true;
    const listed = rows.filter((r) => r.hit).length;
    const unchecked = rows.filter((r) => r.hit === undefined).length;
    view = listed ? 'listed' : 'all';
    render();
    results.hidden = false;
    status.textContent = `Done. ${listed} of ${plural(rows.length, 'DOI')} listed in Seed42.${unchecked ? ` ${unchecked} could not be checked.` : ''}`;
    if (moveFocus) {
      const h = results.querySelector<HTMLElement>('h2');
      h?.focus({ preventScroll: true });
      h?.scrollIntoView({ block: 'start' });
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void start(true);
  });

  $('[data-sample]').addEventListener('click', () => {
    area.value = data.sample;
    area.scrollTop = 0;
    void start(true);
  });
  $('[data-clear]').addEventListener('click', () => {
    run++;
    area.value = '';
    file.value = '';
    rows = [];
    results.hidden = true;
    progress.hidden = true;
    status.textContent = 'Cleared.';
    say('');
    count();
    area.focus();
  });

  /* Files are read here, in the page. Nothing is uploaded. */
  async function read(list: FileList) {
    const files = [...list];
    if (!files.length) return;
    const bad = files.find((f) => !/\.(bib|ris|txt|md|markdown|csv|tsv|json|nbib|enw)$/i.test(f.name) && !f.type.startsWith('text/'));
    if (bad) return say(`“${bad.name}” isn’t a text file this page can read. Export your references as .bib, .ris or .txt, or paste the list.`);
    if (files.reduce((n, f) => n + f.size, 0) > MAX_BYTES) return say('That is more than 5 MB of text. Split the list and check it in parts.');
    try {
      area.value = (await Promise.all(files.map((f) => f.text()))).join('\n');
    } catch {
      return say('The file couldn’t be read. Paste the list instead.');
    }
    await start(true);
  }
  $('[data-pick]').addEventListener('click', () => file.click());
  file.addEventListener('change', () => {
    if (file.files) void read(file.files).then(() => (file.value = ''));
  });

  const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
  // A file dropped beside the box must not navigate away from the page and lose the list.
  for (const type of ['dragover', 'drop'] as const)
    window.addEventListener(type, (e) => {
      if (hasFiles(e)) e.preventDefault();
    });
  drop.addEventListener('dragover', (e) => {
    if (hasFiles(e)) drop.dataset.over = '';
  });
  drop.addEventListener('dragleave', (e) => {
    if (!drop.contains(e.relatedTarget as Node | null)) delete drop.dataset.over;
  });
  drop.addEventListener('drop', (e) => {
    delete drop.dataset.over;
    if (hasFiles(e) && e.dataTransfer) {
      e.preventDefault();
      void read(e.dataTransfer.files);
    }
  });

  /* ---------- Results ---------- */

  const where = (r: Row) =>
    [r.line ? `line ${nf(r.line)}` : '', r.count > 1 ? `appears ${r.count}×` : ''].filter(Boolean).join(' · ');

  /** Lets the map jump to a row. */
  const anchor = (node: HTMLElement, r: Row) => {
    node.id = `bib-ref-${rows.indexOf(r) + 1}`;
    node.tabIndex = -1;
  };

  /** The reference list as a row of cells, in the order the DOIs appear, so the marked ones can be found in the text. */
  function map(jump: (r: Row) => void) {
    const box = el('div', 'bib-map');
    box.append(el('p', 'bib-map-h', 'Your list, in order. Choose a cell to go to that reference.'));
    const ol = el('ol');
    rows.forEach((r, i) => {
      const h = r.hit;
      const id = h ? (isRetracted(h) ? 'retracted' : h.status) : '';
      const label = h ? (data.statuses[id]?.label ?? id) : h === null ? 'Not listed' : 'Not checked';
      const b = el('button', h === undefined ? 'bib-k bib-k--unknown' : 'bib-k');
      b.type = 'button';
      b.title = `${label}: ${r.doi}`;
      const n = el('span', h ? `status-mark status-mark--${id}` : 'status-mark', h === undefined ? '?' : String(i + 1));
      n.setAttribute('aria-hidden', 'true');
      b.append(n, hidden(`Reference ${i + 1}, ${label}, ${r.doi}`));
      b.addEventListener('click', () => jump(r));
      const li = el('li');
      li.append(b);
      ol.append(li);
    });
    box.append(ol);
    const present = new Set(rows.flatMap((r) => (r.hit ? [isRetracted(r.hit) ? 'retracted' : r.hit.status] : [])));
    if (present.size) {
      const key = el('p', 'bib-key');
      for (const id of Object.keys(data.statuses).filter((s) => present.has(s)))
        key.append(el('span', `status-mark status-mark--sm status-mark--${id}`, data.statuses[id].label));
      box.append(key);
    }
    return box;
  }

  function item(r: Listed) {
    const h = r.hit;
    const li = el('li', 'bib-item');
    anchor(li, r);

    const mark = el('div', 'bib-mark');
    const st = data.statuses[h.status];
    const m = el('span', `status-mark status-mark--${h.status}`, st?.label ?? h.status);
    if (st) m.title = st.explain;
    mark.append(m);
    if (isRetracted(h) && h.status !== 'retracted') mark.append(el('span', 'status-mark status-mark--retracted', 'Retracted'));

    const body = el('div', 'bib-body');
    const title = el('h3', 'bib-title');
    title.append(link(`/papers/${h.slug}/`, h.title));
    const meta = el('p', 'bib-meta');
    const journal = [h.journal, h.year].filter(Boolean).join(', ');
    if (journal) meta.append(el('span', undefined, journal));
    meta.append(el('span', 'mono bib-doi', r.doi), el('span', 'bib-where', where(r)));
    const tags = el('p', 'bib-tags');
    if (h.case) tags.append(link(`/cases/${h.case.toLowerCase()}/`, h.case, 'mono bib-case'));
    for (const s of h.signals) tags.append(el('span', 'signal-mark', data.signals[s] ?? s));
    body.append(title, meta, tags);

    const actions = el('div', 'bib-actions');
    const open = link(`/papers/${h.slug}/`, 'Open record');
    open.append(hidden(`: ${h.title}`));
    actions.append(open);
    if (canReproduce(h)) {
      const re = link(`/submit?kind=case&doi=${encodeURIComponent(r.doi)}`, 'Reproduce flag');
      re.append(hidden(` for ${r.doi}`));
      actions.append(re);
    }
    li.append(mark, body, actions);
    return li;
  }

  function plainTable(list: Row[], checked: boolean) {
    const table = el('table', 'bib-table');
    table.append(el('caption', 'visually-hidden', checked ? 'DOIs not listed in Seed42' : 'DOIs that could not be checked'));
    const head = el('tr');
    for (const t of ['DOI', 'In your text', checked ? 'Report' : '']) {
      const th = el('th', undefined, t);
      th.scope = 'col';
      if (t) head.append(th);
    }
    const thead = el('thead');
    thead.append(head);
    const body = el('tbody');
    for (const r of list) {
      const tr = el('tr');
      anchor(tr, r);
      const doi = el('td', 'mono bib-doi');
      doi.append(link(`https://doi.org/${encodeURI(r.doi).replace(/#/g, '%23').replace(/\?/g, '%3F')}`, r.doi));
      tr.append(doi, el('td', 'bib-where', where(r)));
      if (checked) {
        const td = el('td', 'bib-report');
        const a = link(`/submit?kind=case&doi=${encodeURIComponent(r.doi)}`, 'Report a finding');
        a.append(hidden(` for ${r.doi}`));
        td.append(a);
        tr.append(td);
      }
      body.append(tr);
    }
    table.append(thead, body);
    return table;
  }

  function summary(listed: Listed[], unlisted: Row[], unchecked: Row[]) {
    const cases = listed.filter((r) => r.hit.case).length;
    const retracted = listed.filter((r) => isRetracted(r.hit)).length;
    const dl = el('dl', 'bib-sum');
    const cell = (col: string, label: string, n: number, extra?: (Node | string)[]) => {
      const d = el('div', 'bib-cell');
      const c = el('span', 'bib-col', col);
      c.setAttribute('aria-hidden', 'true');
      const dt = el('dt', undefined, label);
      const dd = el('dd');
      dd.append(el('span', 'bib-n mono', nf(n)));
      if (extra) {
        const x = el('span', 'bib-break');
        x.append(...extra);
        dd.append(x);
      }
      d.append(c, dt, dd);
      return d;
    };
    const breakdown: (Node | string)[] = [];
    if (listed.length) {
      breakdown.push(`${nf(cases)} with a Seed42 case · ${nf(listed.length - cases)} without`);
      if (retracted) breakdown.push(' · ', el('strong', 'bib-red', `${nf(retracted)} retracted`));
    }
    dl.append(
      cell('A', 'DOIs found', rows.length),
      cell('B', 'Listed in Seed42', listed.length, breakdown),
      cell('C', 'Not listed', unlisted.length, unchecked.length ? [`${nf(unchecked.length)} not checked`] : undefined),
    );
    return dl;
  }

  function render() {
    const listed = sortListed(rows.filter((r): r is Listed => !!r.hit));
    const unlisted = rows.filter((r) => r.hit === null);
    const unchecked = rows.filter((r) => r.hit === undefined);

    const h2 = el('h2', 'bib-h', 'Results');
    h2.tabIndex = -1;

    const tools = el('div', 'bib-tools');
    const tabs = el('div', 'bib-tabs');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Show');
    const options: [View, string, number][] = [
      ['listed', 'Listed', listed.length],
      ['all', 'All', rows.length],
      ['unlisted', 'Not listed', unlisted.length],
    ];
    const list = el('div', 'bib-list-wrap');
    const paint = () => {
      list.replaceChildren();
      if (view !== 'unlisted') {
        if (listed.length) {
          const ol = el('ol', 'bib-list');
          ol.append(...listed.map(item));
          list.append(ol);
        } else if (view === 'listed') {
          list.append(el('p', 'bib-empty', 'None of these DOIs are listed in Seed42.'));
        }
      }
      if (view !== 'listed') {
        if (unlisted.length) {
          const d = el('details', 'bib-unlisted');
          d.open = true;
          d.append(el('summary', undefined, `Not listed (${nf(unlisted.length)})`));
          d.append(
            el('p', 'pencil-box bib-caveat', 'Not listed only means nobody we follow has reported these DOIs. It is not a clean bill of health.'),
            plainTable(unlisted, true),
          );
          list.append(d);
        } else if (view === 'unlisted') {
          list.append(el('p', 'bib-empty', unchecked.length ? 'No DOI is confirmed as not listed.' : 'Every DOI found is listed in Seed42.'));
        }
      }
      tabs.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
    };
    for (const [v, label, n] of options) {
      const b = el('button', 'bib-tab', label);
      b.type = 'button';
      b.dataset.view = v;
      b.append(' ', el('span', 'mono', `(${nf(n)})`));
      b.addEventListener('click', () => {
        view = v;
        paint();
      });
      tabs.append(b);
    }

    const exports = el('div', 'bib-export');
    const copy = el('button', 'btn', 'Copy Markdown report');
    copy.type = 'button';
    const csv = el('button', 'btn', 'Download CSV');
    csv.type = 'button';
    const note = el('p', 'bib-copied');
    note.setAttribute('role', 'status');
    copy.addEventListener('click', async () => {
      const text = toMarkdown(rows, data, noDoi);
      exports.querySelector('textarea')?.remove();
      try {
        await navigator.clipboard.writeText(text);
        note.textContent = 'Report copied.';
      } catch {
        const t = el('textarea', 'bib-fallback mono');
        t.value = text;
        t.readOnly = true;
        t.rows = 8;
        t.setAttribute('aria-label', 'Markdown report');
        exports.append(t);
        t.select();
        note.textContent = 'Copying was blocked. The report is selected below: copy it from there.';
      }
    });
    csv.addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([toCsv(rows, data)], { type: 'text/csv;charset=utf-8' }));
      const a = link(url, '');
      a.download = `seed42-check-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      note.textContent = 'CSV downloaded.';
    });
    exports.append(copy, csv, note);
    tools.append(tabs, exports);

    const jump = (r: Row) => {
      const shown = r.hit ? view !== 'unlisted' : r.hit === null ? view !== 'listed' : true;
      if (!shown) {
        view = 'all';
        paint();
      }
      const target = results.querySelector<HTMLElement>(`#bib-ref-${rows.indexOf(r) + 1}`);
      const fold = target?.closest('details');
      if (fold) fold.open = true;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'center' });
    };
    const nodes: Node[] = [h2, summary(listed, unlisted, unchecked), map(jump)];
    if (noDoi.length) {
      const box = el('div', 'pencil-box bib-nodoi');
      const more = noDoi.length > 12 ? ` and ${nf(noDoi.length - 12)} more` : '';
      box.append(
        el('p', undefined, `${plural(noDoi.length, 'entry', 'entries')} without a DOI ${noDoi.length === 1 ? 'was' : 'were'} not checked. Look them up by title in the papers list.`),
        el('p', 'mono', noDoi.slice(0, 12).join(', ') + more),
      );
      nodes.push(box);
    }
    if (unchecked.length) {
      const box = el('div', 'pencil-box bib-failed');
      box.append(
        el('p', undefined, `${plural(unchecked.length, 'DOI')} could not be checked because the registry couldn’t be reached. Nothing was found or ruled out for them.`),
      );
      const again = el('button', 'btn', 'Try again');
      again.type = 'button';
      again.addEventListener('click', () => void start(true));
      box.append(again, plainTable(unchecked, false));
      nodes.push(box);
    }
    if (listed.length) nodes.push(el('p', 'bib-note', 'Listed means someone has reported something about the paper. An anomaly is not an accusation: open the record to see what was reported and what happened next.'));
    nodes.push(tools, list, el('p', 'bib-note', 'References without a DOI were not checked.'));
    results.replaceChildren(...nodes);
    paint();
  }

  // The browser may restore a pasted list on back navigation.
  count();
}
