/**
 * One row of the paper index, as an HTML string.
 *
 * The same function renders the first page on the server (so /papers works without JavaScript and is
 * indexable) and every later page in the browser, so the two can never drift apart.
 * It only imports the taxonomy, never the flag loader, so it is safe to bundle for the browser.
 */
import { SIGNALS, STATUSES, type SignalId, type StatusId } from '../../lib/taxonomy';
import type { SearchRow } from '../../lib/papers';
import { papersJournalUrl } from '../stats/format';

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Crossref titles can carry <sub>, <sup>, <i>. Keep those, escape everything else. */
export const safeTitle = (t: string) => esc(t).replace(/&lt;(\/?)(sub|sup|i|em|b)&gt;/g, '<$1$2>');
/** The same title as plain text, for <title>, search and attributes. */
export const plainTitle = (t: string) => t.replace(/<\/?[a-z][^>]*>/gi, '');

export const fmtInt = (n: number) => n.toLocaleString('en-GB');

export const IMPACT_TIP = 'The source says this changes a reported outcome.';
export const CORRECTION_TIP = 'A correction notice is on record; status stays Flagged until verified to resolve the anomaly.';

export const statusMark = (id: StatusId, size: 'sm' | 'md' | 'lg' = 'sm') =>
  `<span class="status-mark status-mark--${id} status-mark--${size}" title="${esc(STATUSES[id]?.explain ?? '')}">${esc(STATUSES[id]?.label ?? id)}</span>`;

export const signalMark = (id: SignalId) =>
  `<span class="signal-mark" title="${esc(SIGNALS[id]?.explain ?? '')}">${esc(SIGNALS[id]?.label ?? id)}</span>`;

/** `sourceLabels` maps a source id ("audit-science") to its name. */
export function rowHtml(r: SearchRow, sourceLabels: Record<string, string>): string {
  const [slug, , title, journal, year, citations, status, signals, caseId, sources, impact, , , corrected] = r;
  // The journal name is itself the exact journal filter.
  const journalLink = journal ? `<a class="pr-journal" href="${esc(papersJournalUrl(journal))}" data-journal="${esc(journal)}">${esc(journal)}</a>` : '';
  const meta = [journalLink, year == null ? '' : String(Number(year))].filter(Boolean).join(' · ');
  // A correction on record does not clear a flag, so say both: the status mark and the notice.
  const cue = corrected && status === 'flagged';
  const src = sources.map((s) => esc(sourceLabels[s] ?? s)).join(', ');
  return (
    `<tr class="pr${caseId ? ' pr--case' : ''}">` +
    `<td class="pr-status">${statusMark(status)}</td>` +
    `<td class="pr-paper">` +
    (caseId ? `<span class="pr-case mono">Seed42 case ${esc(caseId)}</span>` : '') +
    `<a class="pr-title" href="/papers/${encodeURIComponent(slug)}/">${safeTitle(title)}</a>` +
    (meta || impact || cue
      ? `<span class="pr-meta">${meta}` +
        (impact === 'changes-outcome' ? `${meta ? ' · ' : ''}<span class="pr-impact" title="${IMPACT_TIP}">changes the outcome</span>` : '') +
        (cue ? `<span class="pr-corrected" title="${CORRECTION_TIP}">correction notice on record</span>` : '') +
        `</span>`
      : '') +
    `</td>` +
    `<td class="pr-signals">${signals.map(signalMark).join('')}</td>` +
    `<td class="pr-src" data-label="Source">${src}</td>` +
    `<td class="pr-cites mono" data-label="Cited by">${citations == null ? '<span aria-label="not recorded">–</span>' : fmtInt(citations)}</td>` +
    `</tr>`
  );
}
