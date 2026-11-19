/**
 * 卡片快照缓存的浏览器半边:启动时整表读一次,收到新帧后批量写回宿主。
 *
 * 它不是数据源:缓存命中只让卡片**先**有东西可画,订阅照常建立,第一帧到了就覆盖。
 * 所以这里没有轮询、没有定时重取,也没有把一次读失败变成页面失败 —— 读不到缓存
 * 只是回到「等推送」。
 *
 * 三条细节:
 *
 * 1. **整页只读一次。** 十张卡同时挂载时共用一个 in-flight promise;每张卡各发一次
 *    GET 会把「启动优化」变成十个请求。
 * 2. **写回合并。** 5s 轮询的卡会持续产帧;按 `key` 只留最后一帧,800ms 窗口后整批
 *    PUT。同一 key 的旧值不会被后到的旧请求覆盖。
 * 3. **失败只降级。** 读/写失败都静默(可选 `warn` 诊断),下一次挂载会再试;缓存是
 *    加速层,不是正确性的一部分。
 *
 * @module dsh-invest-home/client/discover/cache
 */

import {
  CARD_CACHE_MAX_AGE_MS,
  CARD_CACHE_MAX_ENTRY_BYTES,
  CARD_CACHE_WRITE_LIMIT,
  cardCacheKeyOf,
  cacheBytesOf,
  isUsableRecord,
  type CardCacheRecord,
  type CardCacheWrite,
} from '../../shared/card-cache.ts';

/** 缓存路由(与 host 半的 `HOME_ROUTE_PREFIX` 拼出来;写死一次是契约,不是巧合)。 */
export const CARD_CACHE_PATH = '/dsh-invest-home/cards/cache';

/** 写回合并窗口;一屏 10 张卡在 1s 内各自出帧时只发一次 PUT。 */
export const CARD_CACHE_FLUSH_MS = 800;

/** 一条命中。 */
export interface CachedCardFrame {
  readonly data: unknown;
  readonly asOf: number;
  readonly cachedAt: number;
}

/** 浏览器缓存面。 */
export interface CardCache {
  /** 读整表(整页只发一次请求);失败也 resolve,只是没有任何命中。 */
  load(): Promise<void>;
  /** 同步读内存里的命中;`load` 之前永远是 undefined。 */
  read(dataset: string, params: unknown): CachedCardFrame | undefined;
  /** 记下一帧并安排写回;同一 key 只留最后一帧。 */
  save(entry: CardCacheWrite): void;
  /** 立刻写回待发条目;失败时把条目留在队列里,下一次 `save` 再带上。 */
  flush(keepalive?: boolean): Promise<void>;
  /** 清定时器与监听;幂等。 */
  dispose(): void;
}

/** 造缓存的选项(测试注入)。 */
export interface CreateCardCacheOptions {
  /** 请求实现;缺省 `globalThis.fetch`。 */
  readonly fetchImpl?: typeof fetch;
  /** 路由;缺省 {@link CARD_CACHE_PATH}。 */
  readonly path?: string;
  /** 时钟;缺省 `Date.now`。 */
  readonly now?: () => number;
  /** 写回窗口;缺省 {@link CARD_CACHE_FLUSH_MS}。 */
  readonly flushMs?: number;
  /** 诊断出口;缺省静默。 */
  readonly warn?: (message: string) => void;
}

/** 一条写回信封。 */
interface CacheEnvelope {
  readonly ok?: unknown;
  readonly data?: unknown;
}

/** 从响应里取整表;形状不认就当没有缓存(不抛,缓存不是正确性的一部分)。 */
function recordsOf(payload: unknown, now: number): CardCacheRecord[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const data = (payload as CacheEnvelope).data;
  if (typeof data !== 'object' || data === null) return [];
  const entries = (data as { entries?: unknown }).entries;
  if (!Array.isArray(entries)) return [];
  const records: CardCacheRecord[] = [];
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null) continue;
    const record = entry as Partial<CardCacheRecord>;
    if (typeof record.dataset !== 'string' || record.dataset === '') continue;
    if (typeof record.asOf !== 'number' || !Number.isFinite(record.asOf)) continue;
    if (typeof record.cachedAt !== 'number' || !Number.isFinite(record.cachedAt)) continue;
    if (record.params === null || typeof record.params !== 'object' || Array.isArray(record.params)) continue;
    if (record.data === null || record.data === undefined) continue;
    const full: CardCacheRecord = {
      dataset: record.dataset,
      params: record.params as Readonly<Record<string, unknown>>,
      data: record.data,
      asOf: record.asOf,
      cachedAt: record.cachedAt,
    };
    if (!isUsableRecord(full, now, CARD_CACHE_MAX_AGE_MS)) continue;
    records.push(full);
  }
  return records;
}

/** 测试环境里默认不碰网络:真实缓存用例显式注入 `fetchImpl`。 */
function defaultFetch(): typeof fetch | undefined {
  const env = (globalThis as {
    process?: { env?: Record<string, string | undefined> };
  }).process?.env;
  if (env?.['VITEST'] === 'true') return undefined;
  return typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined;
}

/** 不读不写的替身:测试与没有 fetch 的环境共用,行为是「没有缓存」。 */
function disabledCache(): CardCache {
  return {
    async load() {},
    read: () => undefined,
    save: () => {},
    async flush() {},
    dispose() {},
  };
}

/**
 * 造一份卡片缓存客户端。
 * @param options - 请求实现、路由、时钟与窗口;缺省走真实 fetch。
 * @returns 缓存面。
 */
export function createCardCacheClient(options: CreateCardCacheOptions = {}): CardCache {
  const fetchImpl = options.fetchImpl ?? defaultFetch();
  if (fetchImpl === undefined) return disabledCache();
  const request: typeof fetch = fetchImpl;
  const path = options.path ?? CARD_CACHE_PATH;
  const now = options.now ?? (() => Date.now());
  const flushMs = Math.max(0, options.flushMs ?? CARD_CACHE_FLUSH_MS);
  const warn = options.warn ?? (() => {});

  /** 已经读到的条目;`null` = 还没读。 */
  const loaded = new Map<string, CachedCardFrame>();
  /** 本次会话自己写过的 key:即使整表读后到,也不回退到更旧的版本。 */
  const local = new Set<string>();
  /** 待写回的条目;同 key 后写覆盖先写。 */
  const pending = new Map<string, CardCacheWrite>();
  let loadPromise: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let onVisibility: (() => void) | undefined;
  let onPageHide: (() => void) | undefined;

  const schedule = (): void => {
    if (disposed || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      void flush(false);
    }, flushMs);
  };

  const removeListeners = (): void => {
    if (typeof document !== 'undefined' && onVisibility !== undefined) {
      document.removeEventListener('visibilitychange', onVisibility);
      onVisibility = undefined;
    }
    if (typeof window !== 'undefined' && onPageHide !== undefined) {
      window.removeEventListener('pagehide', onPageHide);
      onPageHide = undefined;
    }
  };

  async function flush(keepalive = false): Promise<void> {
    if (disposed && pending.size === 0) return;
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (pending.size === 0) return;
    const batch = [...pending.entries()].slice(0, CARD_CACHE_WRITE_LIMIT);
    for (const [key] of batch) pending.delete(key);
    const entries = batch.map(([, entry]) => entry);
    const body = JSON.stringify({ entries });
    /*
     * keepalive 的请求体有浏览器级上限(约 64 KiB);超了会被直接拒绝,最后几帧
     * 反而丢得更彻底。小批才用 keepalive,大批按普通请求发。
     */
    const useKeepalive = keepalive && body.length < 60 * 1024;
    try {
      const response = await request(path, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body,
        cache: 'no-store',
        ...(useKeepalive ? { keepalive: true } : {}),
      });
      if (!response.ok && !disposed) {
        // 失败不重排无限重试:把这一批放回队尾,下一次 save/挂载再带上。
        for (const [key, entry] of batch) {
          if (!pending.has(key)) pending.set(key, entry);
        }
        warn(`home card cache: 写回失败(HTTP ${response.status})`);
      }
    } catch (error) {
      if (!disposed) {
        for (const [key, entry] of batch) {
          if (!pending.has(key)) pending.set(key, entry);
        }
      }
      warn(`home card cache: 写回失败(${error instanceof Error ? error.message : String(error)})`);
    }
  }

  if (typeof document !== 'undefined') {
    onVisibility = () => {
      if (document.visibilityState === 'hidden') void flush(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
  }
  if (typeof window !== 'undefined') {
    onPageHide = () => { void flush(true); };
    window.addEventListener('pagehide', onPageHide);
  }

  return {
    load() {
      if (disposed) return Promise.resolve();
      if (loadPromise !== undefined) return loadPromise;
      loadPromise = (async () => {
        try {
          const response = await request(path, {
            method: 'GET',
            headers: { accept: 'application/json' },
            cache: 'no-store',
          });
          if (!response.ok || disposed) return;
          const payload: unknown = await response.json();
          for (const record of recordsOf(payload, now())) {
            const key = cardCacheKeyOf(record.dataset, record.params);
            // 本次会话已经写过更新的帧:不用磁盘上的旧值覆盖它。
            if (local.has(key) || loaded.has(key)) continue;
            loaded.set(key, { data: record.data, asOf: record.asOf, cachedAt: record.cachedAt });
          }
        } catch (error) {
          warn(`home card cache: 读缓存失败(${error instanceof Error ? error.message : String(error)})`);
        }
      })();
      return loadPromise;
    },

    read(dataset, params) {
      if (disposed) return undefined;
      return loaded.get(cardCacheKeyOf(dataset, params));
    },

    save(entry) {
      if (disposed) return;
      if (entry.data === null || entry.data === undefined) return;
      const bytes = cacheBytesOf(entry.data);
      if (bytes === undefined || bytes > CARD_CACHE_MAX_ENTRY_BYTES) return;
      const key = cardCacheKeyOf(entry.dataset, entry.params);
      const at = now();
      loaded.set(key, { data: entry.data, asOf: entry.asOf, cachedAt: at });
      local.add(key);
      pending.set(key, entry);
      // 超过一批就先写,避免一个长会话把大载荷攒在内存里。
      if (pending.size >= CARD_CACHE_WRITE_LIMIT) void flush(false);
      else schedule();
    },

    flush,

    dispose() {
      if (disposed) return;
      disposed = true;
      removeListeners();
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
      pending.clear();
    },
  };
}

/** 页面级默认实例:所有卡片共用同一份整表读与写回队列。 */
export const defaultCardCache: CardCache = createCardCacheClient();
