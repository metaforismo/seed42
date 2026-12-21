/**
 * The workbench in the browser: binds the form in Workbench.astro to a FormState, keeps copies of shared fields in
 * step, runs the pre-flight lookup, and renders messages, the checklist and the output panel on every change.
 * Untrusted text (what people type, what lookups return) only ever goes in with textContent or .value.
 */
import {
  emptyState,
  extractDoi,
  validate,
  payload,
  toJson,
  issueTitle,
  issueBody,
  issueUrl,
  blankIssueUrl,
  ghCommand,
  readQuery,
  writeQuery,
  splitList,
  splitLines,
  normCase,
  URL_LIMIT,
  KINDS,
  type FormState,
  type Kind,
  type Problem,
} from './submit-engine';
import { lookup, type LookupResult, type LiveFlag } from './lookup';
import { sha256File, fmtBytes, MAX_HASH_BYTES } from './hash';

type Config = { repo: string; site: string; statuses: Record<string, string> };
type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const existingIssuesUrl = (repo: string, doi: string) => `${repo}/issues?q=${encodeURIComponent(`"${doi}" in:body`)}`;
const pubpeerSearchUrl = (doi: string) => `https://pubpeer.com/search?q=${encodeURIComponent(doi)}`;
const crossrefApiUrl = (doi: string) => `https://api.crossref.org/works/${encodeURIComponent(doi)}`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

export function initWorkbench(root: HTMLElement) {
  const cfg: Config = JSON.parse(root.querySelector('[data-wb-config]')?.textContent || '{}');
  const form = root.querySelector<HTMLFormElement>('[data-wb-form]')!;
  const s: FormState = emptyState();
  const touched = new Set<string>();
  let route: LookupResult | null = null;
  /** Values the lookup filled in, so they can be taken back out when the DOI changes. */
  let autoReproduces = new Set<string>();
  let autoFirst = new Set<string>();
  let wanted = new Set<string>(); // flags named in ?reproduces=

  const controls = () => [...root.querySelectorAll<Control>('[data-field]')];
  const byKey = (key: string) => controls().filter((c) => c.dataset.field === key);

  /* ---------- State ⇄ DOM ---------- */

  function readControl(c: Control) {
    const key = c.dataset.field as keyof FormState;
    if (key === 'signals') {
      const v = (c as HTMLInputElement).value;
      const on = (c as HTMLInputElement).checked;
      s.signals = on ? [...new Set([...s.signals, v])] : s.signals.filter((x) => x !== v);
    } else if (key.startsWith('chk')) {
      (s as unknown as Record<string, boolean>)[key] = (c as HTMLInputElement).checked;
    } else if (c instanceof HTMLInputElement && c.type === 'radio') {
      if (c.checked) (s as unknown as Record<string, string>)[key] = c.value;
    } else {
      (s as unknown as Record<string, string>)[key] = c.value;
    }
  }

  /** Write state into every control for these keys (all keys when none given), except the one being typed in. */
  function writeControls(keys?: string[], except?: Element) {
    for (const c of controls()) {
      const key = c.dataset.field as keyof FormState;
      if (keys && !keys.includes(key)) continue;
      if (c === except) continue;
      const v = s[key];
      if (c instanceof HTMLInputElement && c.type === 'checkbox') {
        c.checked = key === 'signals' ? s.signals.includes(c.value) : !!v;
      } else if (c instanceof HTMLInputElement && c.type === 'radio') {
        c.checked = c.value === v;
      } else if (c.value !== String(v ?? '')) {
        c.value = String(v ?? '');
      }
    }
  }

  /* ---------- Evidence rows ---------- */

  const evList = root.querySelector<HTMLOListElement>('[data-evidence]')!;
  const evTpl = root.querySelector<HTMLTemplateElement>('[data-ev-tpl]')!;

  function buildEvidence() {
    evList.replaceChildren();
    s.evidence.forEach((row, i) => {
      const li = (evTpl.content.firstElementChild as HTMLElement).cloneNode(true) as HTMLElement;
      li.dataset.index = String(i);
      li.querySelector('[data-ev-n]')!.textContent = String(i + 1);
      for (const part of ['url', 'sha256'] as const) {
        const input = li.querySelector<HTMLInputElement>(`[data-ev="${part}"]`)!;
        const id = `ev-${i}-${part}`;
        input.id = id;
        input.value = row[part];
        li.querySelector<HTMLLabelElement>(`[data-ev-lab="${part}"]`)!.htmlFor = id;
        const msg = li.querySelector<HTMLElement>(`[data-ev-msg="${part}"]`)!;
        msg.id = `${id}-msg`;
        input.setAttribute('aria-describedby', `${id}-msg`);
      }
      const file = li.querySelector<HTMLInputElement>('[data-ev-file]')!;
      file.id = `ev-${i}-file`;
      li.querySelector<HTMLLabelElement>('[data-ev-file-lab]')!.htmlFor = file.id;
      li.querySelector<HTMLElement>('[data-ev-file-lab]')!.setAttribute('aria-label', `Hash a local copy of file ${i + 1}`);
      li.querySelector('[data-ev-del-label]')!.textContent = `Remove file ${i + 1}`;
      evList.append(li);
    });
  }

  async function hashInto(i: number, file: File) {
    const li = evList.querySelector<HTMLElement>(`[data-index="${i}"]`);
    const note = li?.querySelector<HTMLElement>('[data-ev-note]');
    if (!li || !note) return;
    if (file.size > MAX_HASH_BYTES) {
      note.textContent = `${file.name} is ${fmtBytes(file.size)}: too large to hash in the browser. Use shasum -a 256 instead.`;
      return;
    }
    note.textContent = `Hashing ${file.name}…`;
    try {
      const hex = await sha256File(file);
      s.evidence[i].sha256 = hex;
      li.querySelector<HTMLInputElement>('[data-ev="sha256"]')!.value = hex;
      touched.add(`evidence.${i}.sha256`);
      note.textContent = `${file.name} · ${fmtBytes(file.size)} · hashed locally. Make sure the public link serves these same bytes.`;
      render();
    } catch {
      note.textContent = `Couldn’t read ${file.name}. Nothing was uploaded.`;
    }
  }

  evList.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    const li = t.closest<HTMLElement>('[data-ev-row]');
    const part = t.dataset.ev as 'url' | 'sha256' | undefined;
    if (!li || !part) return;
    const i = Number(li.dataset.index);
    s.evidence[i][part] = part === 'sha256' ? t.value.trim() : t.value;
    touched.add(`evidence.${i}.${part}`);
    render();
  });
  evList.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (!t.matches('[data-ev-file]') || !t.files?.[0]) return;
    const li = t.closest<HTMLElement>('[data-ev-row]')!;
    void hashInto(Number(li.dataset.index), t.files[0]);
    t.value = '';
  });
  evList.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-ev-del]');
    if (!btn) return;
    const i = Number(btn.closest<HTMLElement>('[data-ev-row]')!.dataset.index);
    if (s.evidence.length === 1) s.evidence = [{ url: '', sha256: '' }];
    else s.evidence.splice(i, 1);
    buildEvidence();
    const next = evList.querySelector<HTMLInputElement>(`[data-index="${Math.min(i, s.evidence.length - 1)}"] [data-ev="url"]`);
    next?.focus();
    render();
  });
  evList.addEventListener('dragover', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('[data-ev-row]');
    if (!li || !e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    li.classList.add('is-drop');
  });
  evList.addEventListener('dragleave', (e) => {
    (e.target as HTMLElement).closest<HTMLElement>('[data-ev-row]')?.classList.remove('is-drop');
  });
  evList.addEventListener('drop', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('[data-ev-row]');
    const file = e.dataTransfer?.files?.[0];
    if (!li || !file) return;
    e.preventDefault();
    li.classList.remove('is-drop');
    void hashInto(Number(li.dataset.index), file);
  });
  root.querySelector('[data-ev-add]')!.addEventListener('click', () => {
    s.evidence.push({ url: '', sha256: '' });
    buildEvidence();
    evList.querySelector<HTMLInputElement>(`[data-index="${s.evidence.length - 1}"] [data-ev="url"]`)?.focus();
    render();
  });

  /* ---------- Tabs ---------- */

  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[data-tab]')];
  function setKind(k: Kind, focusTab = false) {
    s.kind = k;
    for (const t of tabs) {
      const on = t.dataset.tab === k;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      if (on && focusTab) t.focus();
    }
    root.querySelectorAll<HTMLElement>('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== k));
    root.querySelector<HTMLElement>('[data-credit]')!.hidden = k === 'reply';
    root.querySelector<HTMLElement>('[data-checks]')!.hidden = k !== 'case';
    if (route) applyRoute(route, false);
    render();
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => setKind(t.dataset.tab as Kind));
    t.addEventListener('keydown', (e) => {
      const n = tabs.length;
      const j = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
      if (j < 0) return;
      e.preventDefault();
      setKind(tabs[j].dataset.tab as Kind, true);
    });
  });

  const otabs = [...root.querySelectorAll<HTMLButtonElement>('[data-otab]')];
  function setOut(which: string, focus = false) {
    for (const t of otabs) {
      const on = t.dataset.otab === which;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      if (on && focus) t.focus();
    }
    root.querySelectorAll<HTMLElement>('[data-opanel]').forEach((p) => (p.hidden = p.dataset.opanel !== which));
  }
  otabs.forEach((t, i) => {
    t.addEventListener('click', () => setOut(t.dataset.otab!));
    t.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      setOut(otabs[(i + 1) % otabs.length].dataset.otab!, true);
    });
  });

  /* ---------- Pre-flight lookup ---------- */

  const routeBox = root.querySelector<HTMLElement>('[data-route]')!;
  const prelinks = root.querySelector<HTMLElement>('[data-prelinks]')!;
  const flagList = root.querySelector<HTMLDataListElement>('[data-flag-list]')!;
  let lookupRun = 0;
  let lookupTimer = 0;

  function clearAuto() {
    if (autoReproduces.size) s.reproduces = splitList(s.reproduces).filter((x) => !autoReproduces.has(x)).join(', ');
    if (autoFirst.size) s.firstReported = splitLines(s.firstReported).filter((x) => !autoFirst.has(x)).join('\n');
    autoReproduces = new Set();
    autoFirst = new Set();
  }

  function toggleFlag(f: LiveFlag, on: boolean) {
    const ids = splitList(s.reproduces);
    const first = splitLines(s.firstReported);
    if (on) {
      if (!ids.includes(f.id)) {
        ids.push(f.id);
        autoReproduces.add(f.id);
      }
      if (/^https:\/\//.test(f.url) && !first.includes(f.url)) {
        first.push(f.url);
        autoFirst.add(f.url);
      }
    } else {
      const i = ids.indexOf(f.id);
      if (i >= 0) ids.splice(i, 1);
      if (autoFirst.has(f.url)) {
        const j = first.indexOf(f.url);
        if (j >= 0) first.splice(j, 1);
        autoFirst.delete(f.url);
      }
    }
    s.reproduces = ids.join(', ');
    s.firstReported = first.join('\n');
    writeControls(['reproduces', 'firstReported']);
    render();
  }

  function paperLine(r: Extract<LookupResult, { paper: unknown }>) {
    const wrap = el('div', 'wb-route-paper');
    const t = el('p', 'wb-route-ptitle', r.paper.title);
    const meta = el('p', 'wb-route-meta');
    const st = cfg.statuses?.[r.paper.status];
    if (st && /^[a-z]+$/.test(r.paper.status)) meta.append(el('span', `status-mark status-mark--sm status-mark--${r.paper.status}`, st));
    const bits = [r.paper.journal, r.paper.year ? String(r.paper.year) : null].filter(Boolean) as string[];
    meta.append(bits.join(' · '));
    if (bits.length) meta.append(' · ');
    const a = el('a', 'mono', 'Paper page');
    a.href = `/papers/${r.paper.slug}/`;
    meta.append(a);
    wrap.append(t, meta);
    return wrap;
  }

  function flagItem(f: LiveFlag) {
    const li = el('li', 'wb-flag');
    const box = el('input');
    box.type = 'checkbox';
    box.id = `wb-flag-${f.id.replace(/[^A-Za-z0-9_-]/g, '-')}`;
    box.dataset.flagId = f.id;
    box.checked = splitList(s.reproduces).includes(f.id);
    box.addEventListener('change', () => toggleFlag(f, box.checked));
    const lab = el('label');
    lab.htmlFor = box.id;
    const top = el('span', 'wb-flag-top');
    top.append(el('span', 'mono wb-flag-id', f.id), el('span', 'wb-flag-src', `Reported by ${f.sourceLabel}`));
    lab.append(top);
    const body = el('span', 'wb-flag-body');
    if (f.quoted) {
      const q = el('q', 'wb-flag-quote', f.headline);
      body.append(q);
    } else {
      body.append(el('span', 'wb-flag-head', f.headline));
    }
    lab.append(body);
    li.append(box, lab);
    if (f.rule) {
      const rule = el('p', 'wb-flag-rule');
      rule.append(el('span', 'wb-flag-rule-k', 'The check '));
      const code = el('code', 'mono');
      code.append(el('span', 'hl', f.rule));
      rule.append(code);
      li.append(rule);
    }
    const src = el('a', 'wb-flag-link', 'Source report ↗');
    src.href = f.url;
    src.target = '_blank';
    src.rel = 'noopener';
    li.append(src);
    return li;
  }

  function actionBtn(label: string, onClick: () => void, primary = false) {
    const b = el('button', primary ? 'btn wb-btn-sm wb-btn-ink' : 'btn wb-btn-sm', label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }

  /** Fill in what the lookup tells us, then draw the routing card. `fresh` is true right after a new lookup. */
  function applyRoute(r: LookupResult, fresh: boolean) {
    const card = el('div', 'wb-route-card');
    const heading = el('p', 'wb-route-h');
    card.append(heading);

    if (r.state !== 'error' && fresh) {
      s.chkDoiIndex = true;
      root.querySelector<HTMLElement>('[data-auto-doi]')!.hidden = false;
      writeControls(['chkDoiIndex']);
    }

    flagList.replaceChildren(
      ...(r.state === 'case' || r.state === 'flagged' ? r.flags : []).map((f) => {
        const o = el('option');
        o.value = f.id;
        o.label = f.headline.slice(0, 80);
        return o;
      }),
    );

    if (r.state === 'case') {
      card.classList.add('wb-route-card--case');
      heading.append('This paper already has Seed42 case ');
      const a = el('a', 'mono', r.caseId);
      a.href = `/cases/${r.caseId.toLowerCase()}/`;
      heading.append(a, '.');
      card.append(paperLine(r));
      if (fresh && !s.caseId.trim()) {
        s.caseId = r.caseId;
        writeControls(['caseId']);
      }
      if (s.kind === 'case') {
        card.append(el('p', 'wb-route-note', 'A new case on this DOI would be closed as a duplicate. Send news or new evidence as an update instead.'));
      }
      const acts = el('div', 'wb-route-acts');
      acts.append(
        actionBtn(`Update ${r.caseId}`, () => {
          s.caseId = r.caseId;
          writeControls(['caseId']);
          setKind('update');
        }, s.kind === 'case'),
        actionBtn('Author reply', () => {
          s.caseId = r.caseId;
          writeControls(['caseId']);
          setKind('reply');
        }),
      );
      card.append(acts);
    } else if (r.state === 'flagged') {
      card.classList.add('wb-route-card--flagged');
      const n = r.flags.length;
      if (fresh) {
        const pick = n === 1 ? r.flags : r.flags.filter((f) => wanted.has(f.id));
        if (s.kind === 'case') pick.forEach((f) => toggleFlag(f, true));
        if (!s.flag.trim()) {
          s.flag = (pick[0] ?? r.flags[0])?.id ?? '';
          writeControls(['flag']);
        }
      }
      heading.textContent =
        n > 0
          ? `This paper has ${plural(n, 'imported flag', 'imported flags')} waiting for an independent reproduction.`
          : 'This paper is in the registry, but none of its flags is still listed by its source.';
      card.append(paperLine(r));
      if (n > 0) {
        if (s.kind === 'case') {
          card.append(el('p', 'wb-route-note', 'Tick the flags your own rerun reproduces. Their ids and source links go into your submission.'));
          const ul = el('ul', 'wb-flags');
          r.flags.forEach((f) => ul.append(flagItem(f)));
          card.append(ul);
        }
        const acts = el('div', 'wb-route-acts');
        if (s.kind !== 'case') acts.append(actionBtn('Reproduce it in a case', () => setKind('case'), true));
        if (!(s.kind === 'update' && s.updateType === 'not-reproduced'))
          acts.append(
            actionBtn('Report a flag did not hold', () => {
              s.updateType = 'not-reproduced';
              const chosen = splitList(s.reproduces).find((id) => r.flags.some((f) => f.id === id));
              s.flag = chosen ?? (s.flag.trim() || r.flags[0].id);
              writeControls(['updateType', 'flag']);
              setKind('update');
            }),
          );
        if (acts.childElementCount) card.append(acts);
      }
    } else if (r.state === 'new') {
      card.classList.add('pencil-box');
      heading.textContent = 'Not yet in the registry — ready for a new case.';
      if (s.kind === 'update') card.append(el('p', 'wb-route-note', 'An update needs a paper that is already listed. A new finding is a case.'));
      if (s.kind === 'reply') card.append(el('p', 'wb-route-note', 'Replies are for papers already in the registry. Check the DOI, or give the case id.'));
    } else {
      card.classList.add('pencil-box');
      heading.textContent = 'Couldn’t reach the registry.';
      card.append(el('p', 'wb-route-note', 'Check your connection and try again. Nothing was found or ruled out.'));
      const again = actionBtn('Try again', () => void runLookup(true));
      card.append(again);
    }
    routeBox.replaceChildren(card);
  }

  async function runLookup(force = false) {
    const doi = extractDoi(s.doi);
    const mine = ++lookupRun;
    if (!doi) {
      if (route) {
        clearAuto();
        writeControls(['reproduces', 'firstReported']);
      }
      route = null;
      routeBox.replaceChildren();
      prelinks.hidden = true;
      flagList.replaceChildren();
      render();
      return;
    }
    if (!force && route && route.doi === doi) return;
    prelinks.hidden = false;
    prelinks.querySelector<HTMLAnchorElement>('[data-prelink="issues"]')!.href = existingIssuesUrl(cfg.repo, doi);
    prelinks.querySelector<HTMLAnchorElement>('[data-prelink="pubpeer"]')!.href = pubpeerSearchUrl(doi);
    prelinks.querySelector<HTMLAnchorElement>('[data-prelink="crossref"]')!.href = crossrefApiUrl(doi);
    const wait = el('p', 'wb-route-wait');
    wait.append('Checking ', el('span', 'mono', doi), ' in the registry…');
    routeBox.replaceChildren(wait);
    const r = await lookup(doi);
    if (mine !== lookupRun) return;
    clearAuto();
    route = r;
    applyRoute(r, true);
    writeControls(['reproduces', 'firstReported']);
    render();
  }

  /* ---------- Render ---------- */

  const readyCell = root.querySelector<HTMLElement>('[data-ready-cell]')!;
  const readyText = root.querySelector<HTMLElement>('[data-ready-text]')!;
  const checklistEl = root.querySelector<HTMLUListElement>('[data-checklist]')!;
  const titlePreview = root.querySelector<HTMLElement>('[data-title-preview]')!;
  const openBtn = root.querySelector<HTMLAnchorElement>('[data-open]')!;
  const copyOpen = root.querySelector<HTMLButtonElement>('[data-copy-open]')!;
  const goNote = root.querySelector<HTMLElement>('[data-go-note]')!;
  const jsonOut = root.querySelector<HTMLElement>('[data-json-out]')!;
  const jsonLabel = root.querySelector<HTMLElement>('[data-json-label]')!;
  const jsonBtn = root.querySelector<HTMLButtonElement>('[data-copy="json"]')!;
  let firstMissing: string | undefined;
  let urlTimer = 0;
  const GO_NOTE = goNote.textContent ?? '';

  function messageNode(p: Problem) {
    const box = el('p', `wb-note${p.level === 'error' ? ' wb-note--fix' : ''}`, p.message);
    return box;
  }

  function render() {
    const rep = validate(s);
    const shown = new Map<string, Problem[]>();
    for (const p of rep.problems) {
      const isFormat = p.level === 'error';
      // Format and wording errors show once a field has been typed in; hints once it has content.
      if (!touched.has(p.field) && !(p.field === 'kind' || p.field.startsWith('chk')) && isFormat) continue;
      const list = shown.get(p.field) ?? [];
      list.push(p);
      shown.set(p.field, list);
    }
    root.querySelectorAll<HTMLElement>('[data-msg-for]').forEach((box) => {
      const list = shown.get(box.dataset.msgFor!) ?? [];
      box.replaceChildren(...list.map(messageNode));
    });
    evList.querySelectorAll<HTMLElement>('[data-ev-row]').forEach((li) => {
      const i = li.dataset.index;
      for (const part of ['url', 'sha256']) {
        const list = shown.get(`evidence.${i}.${part}`) ?? [];
        li.querySelector<HTMLElement>(`[data-ev-msg="${part}"]`)!.replaceChildren(...list.map(messageNode));
        const input = li.querySelector<HTMLInputElement>(`[data-ev="${part}"]`)!;
        if (list.some((p) => p.level === 'error')) input.setAttribute('aria-invalid', 'true');
        else input.removeAttribute('aria-invalid');
      }
    });
    for (const c of controls()) {
      const bad = (shown.get(c.dataset.field!) ?? []).some((p) => p.level === 'error');
      if (bad && !(c instanceof HTMLInputElement && (c.type === 'checkbox' || c.type === 'radio'))) c.setAttribute('aria-invalid', 'true');
      else c.removeAttribute('aria-invalid');
    }

    // Counters
    root.querySelectorAll<HTMLElement>('[data-count-for]').forEach((n) => {
      const key = n.dataset.countFor as keyof FormState;
      const len = String(s[key] ?? '').length;
      const lim = Number(n.dataset.limit);
      n.textContent = `${len} / ${lim}`;
      n.classList.toggle('is-over', len > lim);
    });

    // Conditional fields
    root.querySelectorAll<HTMLElement>('[data-when]').forEach((w) => {
      const [k, v] = w.dataset.when!.split('=');
      w.hidden = String(s[k as keyof FormState]) !== v;
    });

    // Checklist and readiness
    const items = rep.checklist.filter((c) => c.label);
    checklistEl.replaceChildren(
      ...items.map((c) => {
        const li = el('li', c.ok ? 'is-ok' : 'is-todo');
        li.append(el('span', 'cell', ''), el('span', 'visually-hidden', c.ok ? 'Done: ' : 'To do: '), el('span', undefined, c.label));
        li.firstElementChild!.setAttribute('aria-hidden', 'true');
        return li;
      }),
    );
    const todo = items.filter((c) => !c.ok);
    const fixes = rep.problems.filter((p) => p.level === 'error').length;
    firstMissing = todo[0]?.field ?? rep.problems.find((p) => p.level === 'error')?.field;
    readyCell.className = `cell ${rep.ready ? 'cell--yes' : todo.length < items.length ? 'cell--partly' : ''}`;
    readyText.textContent = rep.ready
      ? 'Ready to open on GitHub.'
      : [todo.length ? `${plural(todo.length, 'item', 'items')} to complete` : '', fixes ? `${plural(fixes, 'thing', 'things')} to fix` : '']
          .filter(Boolean)
          .join(', ') + '.';

    // Output
    const title = issueTitle(s);
    titlePreview.textContent = title;
    const url = issueUrl(s, cfg.repo, cfg.site);
    const tooLong = url.length > URL_LIMIT;
    openBtn.hidden = rep.ready && tooLong;
    copyOpen.hidden = !(rep.ready && tooLong);
    if (rep.ready) {
      openBtn.href = url;
      openBtn.removeAttribute('aria-disabled');
      goNote.textContent = tooLong
        ? 'This submission is too long for a prefilled link. The button copies the body; paste it into the issue that opens.'
        : GO_NOTE;
    } else {
      openBtn.href = `${cfg.repo}/issues/new`;
      openBtn.setAttribute('aria-disabled', 'true');
      goNote.textContent = 'Complete the checklist first. The button then opens GitHub with the issue filled in.';
    }

    if (s.kind === 'reply') {
      jsonLabel.textContent = 'Issue body (Markdown, the right-of-reply form)';
      jsonOut.textContent = issueBody(s, cfg.site);
      jsonBtn.textContent = 'Copy body';
    } else {
      jsonLabel.textContent = 'JSON for the issue body';
      jsonOut.textContent = toJson(payload(s));
      jsonBtn.textContent = 'Copy JSON';
    }

    clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => history.replaceState(history.state, '', writeQuery(s, location.href)), 250);
  }

  function focusField(field?: string) {
    if (!field) return;
    let target: HTMLElement | null = null;
    const ev = field.match(/^evidence\.(\d+)\.(url|sha256)$/);
    if (ev) target = evList.querySelector(`[data-index="${ev[1]}"] [data-ev="${ev[2]}"]`);
    else target = byKey(field).find((c) => !c.closest('[hidden]')) ?? null;
    target?.focus();
  }

  /* ---------- Events ---------- */

  form.addEventListener('submit', (e) => e.preventDefault());
  root.addEventListener('input', onEdit);
  root.addEventListener('change', onEdit);
  function onEdit(e: Event) {
    const c = e.target as Control;
    if (!c.dataset?.field) return;
    readControl(c);
    const key = c.dataset.field;
    touched.add(key);
    if (key === 'signals') writeControls(['signals'], c);
    else writeControls([key], c);
    if (key === 'doi') {
      clearTimeout(lookupTimer);
      lookupTimer = window.setTimeout(() => void runLookup(), e.type === 'change' ? 0 : 400);
    }
    if (key === 'reproduces') {
      const ids = splitList(s.reproduces);
      routeBox.querySelectorAll<HTMLInputElement>('[data-flag-id]').forEach((b) => (b.checked = ids.includes(b.dataset.flagId!)));
    }
    if (key === 'updateType' && route) applyRoute(route, false);
    render();
  }

  openBtn.addEventListener('click', (e) => {
    if (openBtn.getAttribute('aria-disabled') === 'true') {
      e.preventDefault();
      focusField(firstMissing);
    }
  });
  copyOpen.addEventListener('click', async () => {
    const ok = await copyText(issueBody(s, cfg.site));
    goNote.textContent = ok
      ? 'Body copied. Paste it into the issue that just opened, then press Submit there.'
      : 'Couldn’t copy. Switch to “Agent JSON and CLI” and copy the body by hand.';
    window.open(blankIssueUrl(cfg.repo, s), '_blank', 'noopener');
  });
  const copied = root.querySelector<HTMLElement>('[data-copied]')!;
  let copiedTimer = 0;
  root.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((b) =>
    b.addEventListener('click', async () => {
      const text =
        b.dataset.copy === 'gh'
          ? ghCommand(s, cfg.repo, cfg.site)
          : s.kind === 'reply'
            ? issueBody(s, cfg.site)
            : toJson(payload(s));
      const ok = await copyText(text);
      copied.textContent = ok ? 'Copied' : 'Couldn’t copy: select the text instead';
      clearTimeout(copiedTimer);
      copiedTimer = window.setTimeout(() => (copied.textContent = ''), 2400);
    }),
  );

  /* ---------- Start ---------- */

  const pre = readQuery(location.search);
  if (pre.doi) s.doi = pre.doi;
  if (pre.caseId) s.caseId = normCase(pre.caseId);
  if (pre.reproduces?.length) {
    wanted = new Set(pre.reproduces);
    s.reproduces = pre.reproduces.join(', ');
    autoReproduces = new Set(pre.reproduces);
  }
  if (pre.type) s.updateType = pre.type;
  if (pre.flag) s.flag = pre.flag;
  for (const k of ['doi', 'caseId', 'reproduces', 'updateType', 'flag'] as const) if (s[k]) touched.add(k);
  buildEvidence();
  writeControls();
  setKind(pre.kind && (KINDS as readonly string[]).includes(pre.kind) ? pre.kind : 'case');
  root.dataset.ready = '';
  if (s.doi) void runLookup();
}
