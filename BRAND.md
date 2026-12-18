# Seed42 brand and design system

**The world:** a photocopied spreadsheet, marked up with a highlighter and two pens. Every colour on the site is one
of those tools, and each tool means exactly one thing. The live reference is at `/brand`.

## Name

**Seed42**: one word, capital S, no space. `seed(42)` is the most common random seed in scientific code, and finding
its output inside "measured" data was the moment the first large sweep (Blacklight, December 2026) became undeniable.
The name says that the anomalies are often hiding in plain sight, in the numbers themselves.

**Tagline:** An open registry of anomalies in published science.
**Statement:** An anomaly is not an accusation.

## Wordmark

`seed` is set in Archivo at full width (125%), weight 850, tracked tight. `42` sits in a **selected spreadsheet cell**:
highlighter fill, ink outline, and the **fill handle** at its bottom-right corner, the small square you drag to copy a
value down a column. The fill handle is the signature, and it shows up again on primary buttons and selected cells.

- Built in HTML and CSS: `src/components/Wordmark.astro`. App icon: `public/favicon.svg`.
- Keep the cell yellow and the outline ink. On ink backgrounds, use the `reverse` tone.
- Clear space: the height of the cell on every side.

## Colour

| Token | Hex | Meaning |
| --- | --- | --- |
| `--paper` | `#F2F4F3` | Page. Cool photocopy white, never cream |
| `--sheet` | `#FFFFFF` | Data surfaces: tables, evidence, boxes |
| `--ink` | `#18264A` | Text and primary buttons. Ballpoint navy, not black |
| `--grid` | `#D3DCE7` | Gridlines and every rule |
| `--highlighter` | `#FFF03D` | **The anomaly.** Only for evidence and the flagged status |
| `--ballpoint` | `#2140B4` | Links, focus, selection, authors' responses |
| `--redpen` | `#CF2B1F` | Retractions and impossible values. Nothing else |
| `--pencil` | `#8B93A4` | Explained cases and quiet annotations |

The highlighter is the brand's one loud element. If it appears on something that isn't evidence or a flag, take it off.

## Type

- **Archivo** (variable, width 62 to 125%) for all prose and UI. The width axis carries hierarchy: expanded for
  headlines, normal for body, condensed (78 to 85%) for labels and table headers.
- **IBM Plex Mono** for numbers that are evidence, with tabular figures and a slashed zero so digits line up and can be
  compared.

The scale is Bringhurst's classic: 12, 14, 17 (body), 21, 24, 36, 48, 72, and a fluid display size from 48 to 96px.
Body text runs 66ch wide at most with 1.55 line height.

No all-caps labels. Sentence case everywhere.

## Status marks

Statuses are pen marks, so the registry can be scanned without reading.

| Status | Mark |
| --- | --- |
| Flagged | Highlighter swipe |
| Reproduced | Highlighter, ticked off with an ink underline |
| Authors responded | Circled in blue pen |
| Corrected | Blue pen, wavy underline |
| Retracted | Struck through in red pen |
| Explained | Dashed pencil box |

## Components

- **Evidence sheet** (`Sheet.astro`): evidence shown as the spreadsheet it came from, with row and column headers and a
  formula bar that follows the hovered or focused row. Matching digits get the highlighter. On the home page the
  highlighter swipes in once, row by row: the site's only unprompted animation.
- **Ledger** (`Ledger.astro`): the registry table, filterable by signal, status and free text, with the filters kept
  in the URL.
- **Signal specimens** (`SignalSpecimen.astro`): a tiny real example of each signal. The RNG values are genuinely
  `np.random.seed(42); np.random.rand(3)`.
- **Buttons:** square cells. The primary button carries the fill handle. One primary action per screen.

## Voice

Plain, exact, unexcited. We say *anomaly*, *match*, *flagged*, *reproduced*, *explained*. We don't say *fraud*, *fake*,
*caught* or *exposed*, unless we are quoting a journal, an institution or a court. Numbers always come with their
source. Nothing about people's motives.

## Motion

One orchestrated moment: the highlighter swipe in the hero. Everything else moves only in response to the reader.
`prefers-reduced-motion` turns the swipe into an instant mark.
