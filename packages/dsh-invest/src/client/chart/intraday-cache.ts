/**
 * 分时的前端缓存：最近一场的**后端 bar 副本**，供休市/重开秒开。
 *
 * 不是计算结果：points 来自 `/router/history` 或服务端 bars；写失败静默。
 *
 * @module dsh-invest/client/chart/intraday-cache
 */

import type { IntradayPoint } from '../../shared/invest/intraday.ts';

/** 缓存值。 */
export interface IntradayCachedSeries {
  readonly date: string;
  readonly previousClose?: number;
  readonly points: readonly IntradayPoint[];
  readonly savedAt: number;
}

const PREFIX = 'dsh-invest:intraday:v1:';
const LIMIT = 20;

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function validPoint(value: unknown): value is IntradayPoint {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return typeof row['time'] === 'number' && Number.isFinite(row['time'])
    && typeof row['price'] === 'number' && Number.isFinite(row['price']);
}

/**
 * 读一场缓存。
 * @param key - `intradayCacheKey` 的结果。
 * @returns 校验过的缓存；没有/坏数据/存储不可用时 undefined。
 */
export function readIntradayCache(key: string): IntradayCachedSeries | undefined {
  const store = storage();
  if (store === undefined) return undefined;
  try {
    const raw = store.getItem(key);
    if (raw === null) return undefined;
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== 'object' || value === null) return undefined;
    const row = value as Record<string, unknown>;
    if (typeof row['date'] !== 'string' || typeof row['savedAt'] !== 'number') return undefined;
    if (!Array.isArray(row['points']) || !row['points'].every(validPoint)) return undefined;
    const previousClose = row['previousClose'];
    return {
      date: row['date'],
      ...(typeof previousClose === 'number' && Number.isFinite(previousClose) ? { previousClose } : {}),
      points: row['points'] as IntradayPoint[],
      savedAt: row['savedAt'],
    };
  } catch {
    return undefined;
  }
}

/** 把旧键裁到 `LIMIT` 条（按 savedAt 从新到旧）。 */
function trim(store: Storage, keep: string): void {
  const keys: { key: string; savedAt: number }[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (key === null || !key.startsWith(PREFIX) || key === keep) continue;
    try {
      const value = JSON.parse(store.getItem(key) ?? '{}') as { savedAt?: unknown };
      keys.push({ key, savedAt: typeof value.savedAt === 'number' ? value.savedAt : 0 });
    } catch {
      keys.push({ key, savedAt: 0 });
    }
  }
  keys.sort((left, right) => right.savedAt - left.savedAt);
  for (const entry of keys.slice(LIMIT - 1)) store.removeItem(entry.key);
}

/**
 * 写一场缓存。
 * @param key - `intradayCacheKey` 的结果。
 * @param value - 后端 bar 的副本。
 */
export function writeIntradayCache(key: string, value: IntradayCachedSeries): void {
  const store = storage();
  if (store === undefined) return;
  try {
    store.setItem(key, JSON.stringify(value));
    trim(store, key);
  } catch {
    // 配额/隐私模式：缓存是加速，不是数据源。
  }
}
