import { CURVES, TENORS, type Tenor, type YieldRow } from '../../shared/yields.ts';

export const METRICS = ['yield', 'change', 'premium'] as const;
export type Metric = typeof METRICS[number];
export type Curve = typeof CURVES[number];
type Snapshot = Partial<Record<Curve, YieldRow>>;

export function basisPoints(v?: number | null, base?: number | null) {
  return v == null || base == null ? undefined : (v - base) * 100;
}

export function yieldBook(rows: readonly YieldRow[]) {
  const byDate = new Map<string, Snapshot>();
  for (const row of rows) {
    const snapshot = byDate.get(row.date) ?? {};
    snapshot[row.curve] = row;
    byDate.set(row.date, snapshot);
  }
  const dates = [...byDate.keys()].sort();
  const days = dates.map(date => byDate.get(date)!);
  // 上期按整张表对齐，不能为缺报的单条曲线向前追溯到另一天。
  function value(day: number, tenor: Tenor, curve: Curve, metric: Metric) {
    const rate = days[day]?.[curve]?.[tenor];
    if (metric === 'yield') return rate ?? undefined;
    const base = metric === 'change' ? days[day - 1]?.[curve] : days[day]?.treasury;
    return basisPoints(rate, base?.[tenor]);
  }
  return { dates, value };
}

export function plotSeries(book: ReturnType<typeof yieldBook>, day: number, tenor: Tenor, history: boolean, metric: Metric) {
  const curves = metric === 'premium' ? CURVES.slice(1) : CURVES;
  return curves.map(curve => ({
    curve,
    points: history
      ? book.dates.map((_, index) => book.value(index, tenor, curve, metric))
      : TENORS.map(key => book.value(day, key, curve, metric)),
  }));
}

export function yieldScale(lines: ReturnType<typeof plotSeries>, metric: Metric) {
  const numbers = lines.flatMap(line => line.points.filter(value => value != null));
  if (!numbers.length) return;
  if (metric !== 'yield') numbers.push(0);
  const min = Math.min(...numbers), max = Math.max(...numbers);
  const unit = metric === 'yield' ? .0001 : .01;
  const raw = Math.max(unit, (max - min || unit * 400) / 5);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(n => n * magnitude).find(n => n >= raw)!;
  const top = Math.ceil(max / step) + Number(max - min < 2 * step);
  const bottom = Math.floor(min / step) - Number(max - min < 2 * step);
  const digits = Math.max(metric === 'yield' ? 2 : 0, -Math.floor(Math.log10(step)) + Number(step === 2.5 * magnitude));
  const y = (v: number) => (top - v / step) * 100 / (top - bottom) + '%';
  const ticks = Array.from({ length: top - bottom + 1 }, (_, i) => (top - i) * step);
  return { ticks, y, digits };
}
