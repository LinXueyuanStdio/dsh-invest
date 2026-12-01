/**
 * 自选浏览器半的进程内缓存:文档、行情帧、字段目录,以及同 key 在途请求去重。
 *
 * 模块加载时创建单例,自选 tab、`watchlist:table` 窗口与详情内嵌共用一份。
 * 命中缓存只影响首帧画什么:调用方仍要发真实请求,读到即覆盖。
 *
 * @module dsh-invest-watchlist/client/cache
 */

import type { WatchlistDocument, WatchlistFieldDecl, WatchlistQuote } from 'dsh-invest/client/service';
import type { WatchlistRowKey } from './store.ts';

/** 缓存作用域:工作区自选与全局自选互不串用。 */
export type CacheScope = 'workspace' | 'global';

/** 一份缓存下来的文档。 */
export interface CachedDocument {
  readonly document: WatchlistDocument;
  readonly revision: number;
  readonly source: 'file' | 'backup' | 'default';
}

/** 一帧缓存下来的行情,连同它覆盖的窗口。 */
export interface CachedQuotesFrame {
  readonly quotes: readonly WatchlistQuote[];
  readonly rows: readonly WatchlistRowKey[];
  readonly fields: readonly string[];
  readonly at: number;
}

/** 缓存面。 */
export interface WatchlistCache {
  document(scope: CacheScope): CachedDocument | undefined;
  rememberDocument(scope: CacheScope, value: CachedDocument): void;
  quotes(scope: CacheScope): CachedQuotesFrame | undefined;
  rememberQuotes(scope: CacheScope, frame: Omit<CachedQuotesFrame, 'at'>): void;
  fields(): readonly WatchlistFieldDecl[] | undefined;
  rememberFields(value: readonly WatchlistFieldDecl[]): void;
  /**
   * 同一 key 的在途请求只跑一次;settle 即移除,失败不落缓存。
   * @param key - 请求身份。
   * @param run - 真正的请求。
   * @returns 该次请求的结果。
   */
  once<T>(key: string, run: () => Promise<T>): Promise<T>;
  clear(): void;
}

/** 构造参数。 */
export interface WatchlistCacheOptions {
  readonly now?: () => number;
  /** 文档寿命;缺省 5 分钟。 */
  readonly documentTtlMs?: number;
  /** 行情帧寿命;缺省 30 秒。 */
  readonly quotesTtlMs?: number;
  /** 字段目录寿命;缺省 10 分钟。 */
  readonly catalogTtlMs?: number;
}

const DOCUMENT_TTL_MS = 300_000;
const QUOTES_TTL_MS = 30_000;
const CATALOG_TTL_MS = 600_000;

interface Stamped<T> {
  readonly value: T;
  readonly at: number;
}

/**
 * 造一份缓存。
 * @param options - 时钟与各条目寿命。
 * @returns 缓存面。
 */
export function createWatchlistCache(options: WatchlistCacheOptions = {}): WatchlistCache {
  const now = options.now ?? Date.now;
  const documentTtlMs = options.documentTtlMs ?? DOCUMENT_TTL_MS;
  const quotesTtlMs = options.quotesTtlMs ?? QUOTES_TTL_MS;
  const catalogTtlMs = options.catalogTtlMs ?? CATALOG_TTL_MS;
  const documents = new Map<CacheScope, Stamped<CachedDocument>>();
  const quotes = new Map<CacheScope, CachedQuotesFrame>();
  let fields: Stamped<readonly WatchlistFieldDecl[]> | undefined;
  const inflight = new Map<string, Promise<unknown>>();

  const fresh = <T>(entry: Stamped<T> | undefined, ttlMs: number): T | undefined =>
    entry !== undefined && now() - entry.at <= ttlMs ? entry.value : undefined;

  function once<T>(key: string, run: () => Promise<T>): Promise<T> {
    const existing = inflight.get(key);
    if (existing !== undefined) return existing as Promise<T>;
    const promise = Promise.resolve().then(run);
    inflight.set(key, promise);
    promise.finally(() => {
      if (inflight.get(key) === promise) inflight.delete(key);
    }).catch(() => { /* 失败由调用方处理 */ });
    return promise;
  }

  return {
    document(scope) {
      return fresh(documents.get(scope), documentTtlMs);
    },
    rememberDocument(scope, value) {
      documents.set(scope, { value, at: now() });
    },
    quotes(scope) {
      const frame = quotes.get(scope);
      return frame !== undefined && now() - frame.at <= quotesTtlMs ? frame : undefined;
    },
    rememberQuotes(scope, frame) {
      quotes.set(scope, { ...frame, at: now() });
    },
    fields() {
      return fresh(fields, catalogTtlMs);
    },
    rememberFields(value) {
      fields = { value, at: now() };
    },
    once,
    clear() {
      documents.clear();
      quotes.clear();
      fields = undefined;
      inflight.clear();
    },
  };
}

/** 本页共用的缓存。 */
export const watchlistCache: WatchlistCache = createWatchlistCache();
