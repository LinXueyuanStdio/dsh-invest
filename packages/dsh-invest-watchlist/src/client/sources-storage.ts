/**
 * 源清单的 `localStorage` 持久化。
 *
 * 只存自选真正用到的投影(id / label / 资产与市场类别 / 顺序 / 别名 / 能否列标的),
 * 不存宿主返回的完整 venue manifest。键带版本:投影形状变了就换键。
 *
 * @module dsh-invest-watchlist/client/sources-storage
 */

import type { WatchlistSourceInfo } from './api.ts';

/** 存储键。 */
export const SOURCES_STORAGE_KEY = 'dsh-invest-watchlist:sources:v1';

/** 源清单最多用一天:provider 的注册集合会变,过期后重新读。 */
const SOURCES_TTL_MS = 24 * 60 * 60 * 1000;

/** 取存储;访问 `globalThis.localStorage` 本身可能抛(SecurityError)。 */
function storageOrNull(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage;
  try {
    const found = globalThis.localStorage;
    return typeof found?.getItem === 'function' ? found : null;
  } catch {
    return null;
  }
}

/** 一行投影;形状不认时 undefined(调用方丢弃这一行)。 */
function sourceOf(value: unknown): WatchlistSourceInfo | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const id = typeof record['id'] === 'string' ? record['id'].trim() : '';
  if (id === '') return undefined;
  const rawLabel = typeof record['label'] === 'object' && record['label'] !== null
    ? record['label'] as Record<string, unknown>
    : {};
  const zh = typeof rawLabel['zh'] === 'string' && rawLabel['zh'] !== '' ? rawLabel['zh'] : id;
  const en = typeof rawLabel['en'] === 'string' && rawLabel['en'] !== '' ? rawLabel['en'] : id;
  const aliases = Array.isArray(record['aliases'])
    ? record['aliases'].filter((one): one is string => typeof one === 'string' && one.trim() !== '')
    : [];
  const rawVenue = typeof record['venue'] === 'object' && record['venue'] !== null
    ? record['venue'] as Record<string, unknown>
    : undefined;
  const rawCaps = typeof rawVenue?.['capabilities'] === 'object' && rawVenue['capabilities'] !== null
    ? rawVenue['capabilities'] as Record<string, unknown>
    : undefined;
  return {
    id,
    label: { zh, en },
    ...(typeof record['assetClass'] === 'string' ? { assetClass: record['assetClass'] } : {}),
    ...(typeof record['marketType'] === 'string' ? { marketType: record['marketType'] } : {}),
    ...(typeof record['order'] === 'number' && Number.isFinite(record['order']) ? { order: record['order'] } : {}),
    ...(aliases.length === 0 ? {} : { aliases }),
    ...(rawVenue === undefined ? {} : { venue: { capabilities: { enumerate: rawCaps?.['enumerate'] === true } } }),
  };
}

/**
 * 读上次存下的源清单。
 * @param now - 当前时刻(测试可注入)。
 * @param storage - 存储(缺省 `localStorage`);不可用时 undefined。
 * @returns 未过期时是投影列表;没有、过期或值坏掉时 undefined。
 */
export function readStoredSources(
  now: number = Date.now(),
  storage?: Storage | null,
): readonly WatchlistSourceInfo[] | undefined {
  const target = storageOrNull(storage);
  if (target === null) return undefined;
  try {
    const raw = target.getItem(SOURCES_STORAGE_KEY);
    if (raw === null || raw === '') return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return undefined;
    const record = parsed as { at?: unknown; sources?: unknown };
    if (typeof record.at !== 'number' || !Number.isFinite(record.at)) return undefined;
    if (now - record.at > SOURCES_TTL_MS) return undefined;
    if (!Array.isArray(record.sources)) return undefined;
    return record.sources.flatMap((row): WatchlistSourceInfo[] => {
      const source = sourceOf(row);
      return source === undefined ? [] : [source];
    });
  } catch {
    return undefined;
  }
}

/**
 * 存下这次读到的源清单。写失败(配额满/隐私模式)不影响当前页面。
 * @param sources - 投影列表。
 * @param now - 当前时刻(测试可注入)。
 * @param storage - 存储(缺省 `localStorage`)。
 */
export function writeStoredSources(
  sources: readonly WatchlistSourceInfo[],
  now: number = Date.now(),
  storage?: Storage | null,
): void {
  const target = storageOrNull(storage);
  if (target === null) return;
  try {
    target.setItem(SOURCES_STORAGE_KEY, JSON.stringify({ at: now, sources }));
  } catch {
    /* 配额满或隐私模式:下次进页面重读即可 */
  }
}
