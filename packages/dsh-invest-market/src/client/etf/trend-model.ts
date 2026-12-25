import type { FlowSeries } from '../../shared/etf-flow.ts';
import type { Translate } from '../i18n.ts';

const palette: Record<string, string> = {
  sh000001: '#00877f', sz399006: '#e64874',
  total: 'var(--market-text)', sh: '#3178d4', sz: '#e58322', broad: '#875cf0', style: '#d89212',
  tech: '#009cc0', industry: '#d64846', energy: '#18a572', resources: '#af7241', consumer: '#d843a0',
  health: '#6271d8', finance: '#68954a', bonds: '#129990', other: '#8694aa',
};
export const benchmarks = ['sh000001', 'sz399006'];
type Points = (number | null)[];
export interface Curve {
  id: string;
  label: string;
  price: boolean;
  color: string;
  points: Points;
  changes?: Points;
  sum: number;
}

function sumAt(lines: Points[], i: number) {
  let value: number | null = null;
  for (const line of lines) {
    const n = line[i];
    if (n != null) value = (value ?? 0) + n;
  }
  return value;
}

export function windowOf(source: FlowSeries, cutoff: number, strict: boolean, cumulative: boolean, t: Translate) {
  const cats = strict ? source.reported ?? {} : source.cats;
  const known = Object.values(cats);
  const total = strict ? source.total.map((_, i) => sumAt(known, i)) : source.total;
  const first = total.findIndex((v, i) => v !== null && Date.parse(source.dates[i]!) >= cutoff);
  const start = first < 0 ? total.length : first;
  const dates = source.dates.slice(start);
  function curve(id: string, values: Points, price: boolean): Curve {
    const raw = values.slice(start);
    const base = raw.find((v) => v !== null) ?? 1;
    let sum = 0;
    const points = raw.map((value) => {
      if (value === null) return null;
      if (price) return value / base * 100;
      sum += value;
      return cumulative ? sum : value;
    });
    const label = t((['total', 'sh', 'sz', ...benchmarks].includes(id) ? 'etf.flow.' : 'etf.theme.') + id);
    return { id: price ? 'px-' + id : id, color: palette[id]!, price, points, changes: price ? undefined : raw, sum, label };
  }
  const groups: Record<string, Points> = { total, sh: source.sh, sz: source.sz, ...cats };
  if (strict) groups.sz = total.map((v, i) =>
    v === null || source.szCount[i] === source.estimatedCount[i] ? null : v - (source.sh[i] ?? 0));
  const lines = (data: Record<string, Points>, price: boolean) => Object.keys(palette)
    .filter((id) => data[id]?.slice(start).some((n) => n !== null))
    .map((id) => curve(id, data[id]!, price));
  const coverage = dates.map((_, i) => {
    const j = start + i;
    const n = source.coverage[j] ?? 0, sz = source.szCount?.[j] ?? 0, est = source.estimatedCount?.[j] ?? 0;
    return { sh: n - sz, sz: sz - (strict ? est : 0), eligible: source.szEligible?.[j] ?? sz, est: strict ? 0 : est };
  });
  return { dates, coverage, flows: lines(groups, false), overlays: lines(source.prices ?? {}, true) };
}

export function scale(lines: Curve[], price: boolean) {
  const values = lines.filter((l) => l.price === price).flatMap((l) => l.points.filter((n): n is number => n !== null));
  const anchor = price ? 100 : 0;
  const lo = Math.min(...values, anchor), hi = Math.max(...values, anchor);
  const raw = (hi - lo || 1) / 5;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = magnitude * [1, 2, 2.5, 5, 10].find((n) => n * magnitude >= raw)!;
  const upper = Math.ceil(hi / step) + (hi === lo ? 1 : 0);
  const lower = Math.floor(lo / step) - (hi === lo ? 1 : 0);
  const count = Math.max(1, upper - lower);
  const span = (count + 0.2) * step;
  const y = (n: number) => ((upper + 0.1) * step - n) / span * 100;
  const digits = Math.min(5, Math.max(0, -Math.floor(Math.log10(step)) + (step === 2.5 * magnitude ? 1 : 0)));
  const ticks = Array.from({ length: count + 1 }, (_, i) => {
    const value = (upper - i) * step;
    return { top: y(value), label: value.toFixed(digits) };
  });
  return { y, ticks };
}

/** 末端值排序后分两次排布，保持引线顺序，并把标签压回绘图区。 */
export function ends(lines: Curve[], height: number, y: (line: Curve, n: number) => number) {
  const labels = lines.flatMap((line) => {
    const value = line.points.at(-1);
    if (value == null) return [];
    const pos = y(line, value) * height / 100;
    return [{ line, value, pos, top: pos }];
  }).sort((a, b) => a.pos - b.pos);
  let top = 0;
  for (const label of labels) {
    label.top = Math.max(top, label.top);
    top = label.top + 18;
  }
  top = height;
  for (let i = labels.length - 1; i >= 0; i--) {
    const label = labels[i]!;
    label.top = Math.min(top, label.top);
    top = label.top - 18;
  }
  return labels;
}
