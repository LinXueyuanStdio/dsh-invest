/**
 * 自选页要读的两份目录:源清单与字段目录。
 *
 * 首帧用上次缓存画出来(源清单来自 `localStorage`),同时发一次真实请求覆盖;
 * 请求失败时退回缓存,连缓存都没有才 resolve undefined。
 *
 * @module dsh-invest-watchlist/client/resources
 */

import type { WatchlistFieldDecl } from 'dsh-invest/client/service';
import type { WatchlistApi, WatchlistSourceInfo } from './api.ts';
import { watchlistCache, type WatchlistCache } from './cache.ts';
import { readStoredSources, writeStoredSources } from './sources-storage.ts';

/** 一次源清单读取。 */
export interface SourcesResult {
  readonly sources: readonly WatchlistSourceInfo[];
  /** 这次请求失败,列表来自缓存。 */
  readonly fromCache: boolean;
}

/** 读取面。 */
export interface WatchlistResources {
  peekSources(): readonly WatchlistSourceInfo[] | undefined;
  peekFields(): readonly WatchlistFieldDecl[] | undefined;
  /** 失败且无缓存时 resolve undefined,不抛。 */
  sources(): Promise<SourcesResult | undefined>;
  fields(): Promise<readonly WatchlistFieldDecl[] | undefined>;
}

/**
 * 造一份读取面。多个表面各自一份,共享 `cache` 与 `localStorage`。
 * @param api - 核心 `/watchlist` 客户端。
 * @param cache - 在途去重与字段目录缓存。
 * @param storage - 源清单存储(缺省 `localStorage`)。
 * @returns 读取面。
 */
export function createWatchlistResources(
  api: WatchlistApi,
  cache: WatchlistCache = watchlistCache,
  storage?: Storage | null,
): WatchlistResources {
  const peekSources = (): readonly WatchlistSourceInfo[] | undefined =>
    readStoredSources(undefined, storage);
  return {
    peekSources,
    peekFields: () => cache.fields(),
    async sources() {
      try {
        const list = await cache.once('sources', () => api.sources());
        writeStoredSources(list, undefined, storage);
        return { sources: list, fromCache: false };
      } catch {
        const cached = peekSources();
        return cached === undefined ? undefined : { sources: cached, fromCache: true };
      }
    },
    async fields() {
      try {
        const list = await cache.once('fields', () => api.fields());
        cache.rememberFields(list);
        return list;
      } catch {
        return cache.fields();
      }
    },
  };
}
