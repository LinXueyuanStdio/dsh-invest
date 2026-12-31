import type { DailyLine } from '../shared/a-share-signals.ts';
import type { Sample } from './components/signal-chart.tsx';

type Prices = DailyLine['points'];

// Simple rolling gains / absolute moves, not Wilder smoothing. A flat window is neutral.
export function momentum(points: Prices): Sample[] {
  return points.slice(14).map(({ date, close }, start) => {
    let gain = 0, movement = 0;
    for (let j = start; j < start + 14; j++) {
      const change = points[j + 1]!.close - points[j]!.close;
      gain += Math.max(change, 0);
      movement += Math.abs(change);
    }
    return { date, value: movement ? 100 * gain / movement : 50, compare: close };
  });
}

export function relativePrices(points: Prices, benchmark: Prices): Sample[] {
  const byDate = new Map(benchmark.map(p => [p.date, p.close]));
  const base = points.find(p => byDate.has(p.date));
  if (!base) return [];
  const reference = byDate.get(base.date)!;
  return points.filter(p => p.date >= base.date).map(({ date, close }) => {
    const index = byDate.get(date);
    return { date, value: 100 * (close / base.close - 1), compare: index == null ? null : 100 * (index / reference - 1) };
  });
}
