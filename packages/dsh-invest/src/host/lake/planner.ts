/**
 * 订阅展开与回填计划。
 *
 * 两类窗口：**forward**（`lastTs+1 → now`，每轮都跑）与 **backward**（从
 * `firstTs-1` 往 `since` 方向，一次一个窗口）。先 forward 再 backward，保证「先能看盘，
 * 再补历史」。`order: quoteVolume` 由调用方在传入 `keys` 前排好序（planner 不重复做
 * 交易量排序，避免与 driver 的标的列表耦合）。
 *
 * @module dsh-invest/host/lake/planner
 */

import type { SeriesCoverage } from './coverage.ts';
import type { ScopeFile } from './scope.ts';
import type { SeriesKey } from './types.ts';

/** 一个 venue 的可选标的。 */
export interface Universe {
  readonly venue: string;
  readonly marketType: string;
  readonly symbols: readonly string[];
}

/** 一条回填计划。 */
export interface PlannedSeries {
  readonly key: SeriesKey;
  readonly from: number;
  readonly to: number;
  readonly direction: 'forward' | 'backward';
}

const DAY = 86_400_000;

/** 把订阅展开成序列（`*` 用 universe，未知代码只 warning）。 */
export function expandScope(
  scope: ScopeFile,
  universeOf: (venue: string, marketType: string) => Universe | undefined,
): { series: SeriesKey[]; warnings: string[] } {
  const series: SeriesKey[] = [];
  const warnings: string[] = [];
  for (const entry of scope.subscriptions) {
    const universe = universeOf(entry.venue, entry.marketType);
    if (universe === undefined) {
      warnings.push(`${entry.venue}/${entry.marketType}: 没有对应的 driver`);
      continue;
    }
    const symbols = entry.symbols === '*'
      ? universe.symbols
      : entry.symbols.filter((symbol) => {
        if (universe.symbols.includes(symbol)) return true;
        warnings.push(`${entry.venue}/${entry.marketType}/${symbol}: 不在标的目录里`);
        return false;
      });
    for (const symbol of symbols) {
      for (const kind of entry.kinds) {
        for (const tf of entry.tf) {
          series.push({ venue: entry.venue, marketType: entry.marketType, symbol, kind, tf });
        }
      }
    }
  }
  return { series, warnings };
}

/** 产出一轮回填计划（异步：先取每个序列的覆盖）。 */
export async function planBackfill(args: {
  readonly keys: readonly SeriesKey[];
  readonly coverage: (key: SeriesKey) => Promise<SeriesCoverage | undefined>;
  readonly sinceMs: number;
  readonly now: number;
  readonly windowMs?: number;
}): Promise<PlannedSeries[]> {
  const windowMs = args.windowMs ?? 90 * DAY;
  const forwards: PlannedSeries[] = [];
  const backwards: PlannedSeries[] = [];
  for (const key of args.keys) {
    const coverage = await args.coverage(key);
    if (coverage !== undefined) {
      const from = coverage.lastTs + 1;
      if (from < args.now) forwards.push({ key, from, to: args.now, direction: 'forward' });
      const to = coverage.firstTs - 1;
      if (to > args.sinceMs) {
        backwards.push({ key, from: Math.max(args.sinceMs, to - windowMs + 1), to, direction: 'backward' });
      }
    } else {
      const from = Math.max(args.sinceMs, args.now - windowMs);
      if (from < args.now) forwards.push({ key, from, to: args.now, direction: 'forward' });
      const to = from - 1;
      if (to > args.sinceMs) {
        backwards.push({ key, from: Math.max(args.sinceMs, to - windowMs + 1), to, direction: 'backward' });
      }
    }
  }
  return [...forwards, ...backwards];
}
