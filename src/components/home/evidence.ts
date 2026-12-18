/**
 * Numbers for the home page's evidence (case S42-0001), derived from the paper's own
 * Source Data file in src/data/s42-0001-weights.json. Nothing here is typed in by hand.
 */
import data from '../../data/s42-0001-weights.json';

export const dec = (v: string) => (v.includes('.') ? v.split('.')[1] : '');
export const intPart = (v: string) => (v.includes('.') ? v.split('.')[0] + '.' : v);
export const fmtGap = (g: number) => (Number.isInteger(g) ? String(g) : g.toFixed(5));

export const pairs = data.days.flatMap((d) =>
  d.fig7a.map((a, i) => {
    const b = d.supp14a[i];
    const match = dec(a) === dec(b);
    return { day: d.day, mouse: data.mice[i], a, b, match, identical: a === b, gap: +(+a - +b).toFixed(5) };
  }),
);

export const total = pairs.length;
export const same = pairs.filter((p) => p.match).length;
export const identical = pairs.filter((p) => p.identical).length;
export const offset = same - identical;
export const day10 = pairs.filter((p) => p.day === 10);
export const day10Match = day10.filter((p) => p.match).length;
export { data };
