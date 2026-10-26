/**
 * 读服务：热表优先 → part + tail。
 *
 * 三条约束：`last` 上限 10001（界面深历史一块的量级）、候选 part ≤ 64、耗时 30 s；
 * 超限抛 {@link LakeRangeError}，由路由折成 400。热表命中时不读盘，miss 时读盘并回填。
 *
 * @module dsh-invest/host/lake/read
 */

import { parquetReadObjects, asyncBufferFromFile } from 'hyparquet';
import type { Bar, RangeSpec } from '../../shared/market/series.ts';
import { coverageOf } from './coverage.ts';
import { listParts, seriesDir, seriesIdOf, tailPath } from './paths.ts';
import { readTail, tailFacts } from './tail.ts';
import { bar, TF_MS, type LakeCache, type SeriesKey } from './types.ts';

/** 查询范围过大。 */
export class LakeRangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LakeRangeError';
  }
}

/** 读服务依赖。 */
export interface ReadDeps {
  readonly root: string;
  readonly cache?: LakeCache;
}

const MAX_LAST = 10_001;
const MAX_PARTS = 64;
const MAX_ROWS = 50_000_000;
const BUDGET_MS = 30_000;

/** 读一段序列。 */
export async function readSeries(deps: ReadDeps, key: SeriesKey, range: RangeSpec): Promise<readonly Bar[]> {
  const last = range.last;
  if (last !== undefined && last > MAX_LAST) throw new LakeRangeError(`lake: last 超过上限 ${MAX_LAST}`);

  const seriesId = seriesIdOf(key);
  if (deps.cache !== undefined && last !== undefined) {
    const hot = deps.cache.readBars(seriesId, { last });
    const state = deps.cache.seriesState(seriesId);
    const hotLast = hot.at(-1)?.eventTime;
    if (hot.length >= last && state !== undefined && hotLast === state.lastTs) {
      return hot.slice(-last);
    }
  }

  const started = Date.now();
  const parts = await listParts(seriesDir(deps.root, key));
  const selected = selectParts(parts, range, TF_MS[key.tf]);
  if (selected.length > MAX_PARTS) throw new LakeRangeError(`lake: 候选文件超过 ${MAX_PARTS}`);

  const collected: Bar[] = [];
  for (const part of selected) {
    if (Date.now() - started > BUDGET_MS) throw new LakeRangeError('lake: 查询超过 30s 预算');
    const rows = await parquetReadObjects({ file: await asyncBufferFromFile(part.path), columns: ['eventTime', 'open', 'high', 'low', 'close', 'volume', 'amount', 'openInterest'] });
    for (const row of rows) collected.push(rowOf(row));
    if (collected.length > MAX_ROWS) throw new LakeRangeError('lake: 行数超过上限');
  }
  collected.push(...(await readTail(tailPath(deps.root, key))));

  const merged = mergeBars(collected);
  const sliced = sliceRange(merged, range);
  if (deps.cache !== undefined && last !== undefined && sliced.length > 0) {
    const coverage = await coverageOf(deps.root, key);
    const info = await tailFacts(tailPath(deps.root, key));
    if (coverage !== undefined) {
      deps.cache.recordBarsTx(seriesId, sliced, {
        firstTs: coverage.firstTs,
        lastTs: coverage.lastTs,
        parts: coverage.parts,
        tailRows: coverage.tailRows,
        tailBytes: info?.bytes ?? 0,
        tailMtime: info?.mtimeMs ?? 0,
      });
    }
  }
  return sliced;
}

function rowOf(row: Record<string, unknown>): Bar {
  const num = (name: string): number | undefined => {
    const value = row[name];
    if (typeof value === 'bigint') return Number(value);
    if (typeof value === 'number') return Number.isNaN(value) ? undefined : value;
    return undefined;
  };
  return bar(
    num('eventTime') ?? 0,
    num('open') ?? 0,
    num('high') ?? 0,
    num('low') ?? 0,
    num('close') ?? 0,
    num('volume'),
    num('amount'),
    num('openInterest'),
  );
}

function selectParts(parts: Awaited<ReturnType<typeof listParts>>, range: RangeSpec, tfMs: number): typeof parts {
  if (range.from === undefined && range.to === undefined) {
    if (range.last === undefined) return parts;
    const picked: typeof parts = [];
    let estimate = 0;
    for (let index = parts.length - 1; index >= 0; index -= 1) {
      const part = parts[index]!;
      picked.unshift(part);
      estimate += Math.max(1, Math.floor((part.lastTs - part.firstTs) / tfMs) + 1);
      if (estimate >= range.last) break;
    }
    return picked;
  }
  return parts.filter((part) => (range.to === undefined || part.firstTs <= range.to)
    && (range.from === undefined || part.lastTs >= range.from));
}

function mergeBars(bars: readonly Bar[]): Bar[] {
  const byTime = new Map<number, Bar>();
  for (const value of bars) byTime.set(value.eventTime, value);
  return [...byTime.values()].sort((a, b) => a.eventTime - b.eventTime);
}

function sliceRange(bars: readonly Bar[], range: RangeSpec): readonly Bar[] {
  let out = bars.filter((value) => (range.from === undefined || value.eventTime >= range.from)
    && (range.to === undefined || value.eventTime <= range.to));
  if (range.last !== undefined) out = out.slice(-range.last);
  return out;
}
