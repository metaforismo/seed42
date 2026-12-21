/**
 * The work queue in the browser. Starts from the server-rendered first page; loads /api/v2/queue.json lazily
 * (first interaction, idle time, or a URL that already has filters) and from then on filters and pages locally.
 */
import { buildIndex, emptyState, fromQuery, toQuery, run, isFiltered, fmtInt, PAGE_SIZE, type Indexed, type QueueItem, type QueueState } from './queue-engine';
import { buildItem, type RowDict } from './queue-row';

export function initQueue(root: HTMLElement) {
  const dict: RowDict & { total: number } = JSON.parse(root.querySelector('[data-q-dict]')?.textContent || '{}');
  const form = root.querySelector<HTMLFormElement>('[data-q-form]')!;
  const list = root.querySelector<HTMLElement>('[data-q-list]')!;
  const countEl = root.querySelector<HTMLElement>('[data-q-count]')!;
  const empty = root.querySelector<HTMLElement>('[data-q-empty]')!;
  const pager = root.querySelector<HTMLElement>('[data-q-pager]')!;
  const pageEl = root.querySelector<HTMLElement>('[data-q-page]')!;
  const prev = root.querySelector<HTMLButtonElement>('[data-q-prev]')!;
  const next = root.querySelector<HTMLButtonElement>('[data-q-next]')!;
  const reset = root.querySelector<HTMLButtonElement>('[data-q-reset]')!;
  const qInput = form.querySelector<HTMLInputElement>('[data-q="q"]')!;
  const sigSel = form.querySelector<HTMLSelectElement>('[data-q="signal"]')!;
  const chkSel = form.querySelector<HTMLSelectElement>('[data-q="checkable"]')!;
  const impact = form.querySelector<HTMLInputElement>('[data-q="impact"]')!;
  const impactN = form.querySelector<HTMLElement>('[data-q-impact-n]')!;

  let state: QueueState = fromQuery(location.search);
  let index: Indexed[] | null = null;
  let loading: Promise<Indexed[] | null> | null = null;
  const totalPages = Math.max(1, Math.ceil(dict.total / PAGE_SIZE));

  form.hidden = false;
  pager.hidden = totalPages < 2;

  function writeForm() {
    qInput.value = state.q;
    sigSel.value = state.signal;
    chkSel.value = state.checkable;
    impact.checked = state.impact;
  }
  function readForm() {
    state = {
      q: qInput.value,
      signal: sigSel.value,
      checkable: chkSel.value === 'yes' || chkSel.value === 'partly' ? chkSel.value : '',
      impact: impact.checked,
      page: 1,
    };
  }

  function load() {
    if (!loading) {
      loading = (async () => {
        try {
          const r = await fetch('/api/v2/queue.json');
          if (!r.ok) throw new Error(String(r.status));
          const data = (await r.json()) as { items: QueueItem[] };
          index = buildIndex(data.items);
          return index;
        } catch {
          loading = null;
          return null;
        }
      })();
    }
    return loading;
  }

  /** Before the data arrives: show only the first 25 server rows, so the page looks the same as after. */
  function trimServerRows() {
    [...list.children].forEach((c, i) => ((c as HTMLElement).hidden = i >= PAGE_SIZE));
    pageEl.textContent = `1 / ${totalPages}`;
    prev.disabled = true;
    next.disabled = totalPages < 2;
  }

  function setOptionCounts(r: ReturnType<typeof run>) {
    for (const o of sigSel.options) if (o.value) o.textContent = `${o.dataset.label} (${fmtInt(r.bySignal[o.value] ?? 0)})`;
    for (const o of chkSel.options) if (o.value) o.textContent = `${o.dataset.label} (${fmtInt(r.byCheckable[o.value] ?? 0)})`;
    impactN.textContent = `(${fmtInt(r.impact)})`;
  }

  function render(focusList = false) {
    if (!index) return;
    const r = run(index, state);
    state.page = r.page;
    list.replaceChildren(...r.rows.map((x) => buildItem(x.item, x.rank, dict)));
    empty.hidden = r.total > 0;
    const from = r.total ? (r.page - 1) * PAGE_SIZE + 1 : 0;
    const to = Math.min(r.page * PAGE_SIZE, r.total);
    countEl.textContent = r.total
      ? `Showing ${fmtInt(from)}–${fmtInt(to)} of ${fmtInt(r.total)} ${r.total === 1 ? 'paper' : 'papers'}${isFiltered(state) ? ' matching' : ', best first'}.`
      : 'No papers match.';
    if (index.length < dict.total) {
      countEl.textContent += ` Filters search the top ${fmtInt(index.length)} of ${fmtInt(dict.total)} waiting papers, as published in /api/v2/queue.json.`;
    }
    pager.hidden = r.pages < 2;
    pageEl.textContent = `${r.page} / ${r.pages}`;
    prev.disabled = r.page <= 1;
    next.disabled = r.page >= r.pages;
    reset.hidden = !isFiltered(state);
    setOptionCounts(r);
    history.replaceState(history.state, '', toQuery(state, location.href));
    if (focusList) {
      countEl.tabIndex = -1;
      countEl.focus({ preventScroll: true });
      root.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }

  async function update(focusList = false) {
    if (!index) {
      countEl.textContent = 'Loading the full queue…';
      const ok = await load();
      if (!ok) {
        countEl.textContent = 'Couldn’t load the full queue. The first page is shown; try again in a moment.';
        return;
      }
    }
    render(focusList);
  }

  let typing = 0;
  form.addEventListener('submit', (e) => e.preventDefault());
  qInput.addEventListener('input', () => {
    clearTimeout(typing);
    typing = window.setTimeout(() => {
      readForm();
      void update();
    }, 180);
  });
  for (const c of [sigSel, chkSel, impact])
    c.addEventListener('change', () => {
      readForm();
      void update();
    });
  form.addEventListener('focusin', () => void load(), { once: true });
  prev.addEventListener('click', () => {
    state.page = Math.max(1, state.page - 1);
    void update(true);
  });
  next.addEventListener('click', () => {
    state.page += 1;
    void update(true);
  });
  reset.addEventListener('click', () => {
    state = emptyState();
    writeForm();
    void update();
    qInput.focus();
  });

  writeForm();
  if (isFiltered(state) || state.page > 1) {
    void update();
  } else {
    trimServerRows();
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(() => void load(), { timeout: 4000 });
    else setTimeout(() => void load(), 2500);
  }
}
