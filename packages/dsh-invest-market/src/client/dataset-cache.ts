/**
 * 行情快照缓存的浏览器半边：同步镜像先画，宿主 SQLite 兜底，收到新帧后批量写回。
 *
 * 它不是数据源：缓存命中只让分区**先**有东西可画，订阅照常建立，第一帧到了就覆盖。
 * 所以这里没有轮询、没有定时重取，也没有把一次读失败变成页面失败 —— 读不到缓存
 * 只是回到「等推送」。
 *
 * 两层存储，职责不同：
 *
 * 1. **localStorage 同步镜像**：页面重开（含整页刷新）时在第一次渲染就能同步读到
 *    上次的九帧。没有它，宿主 SQLite 的整表读是异步的，页面会先闪一排骨架。
 * 2. **宿主 SQLite**：跨浏览器/跨 profile 的持久缓存，也让 localStorage 被清掉时
 *    仍有一份可读的历史。
 *
 * 三条细节：
 *
 * 1. **整页只读一次。** 九个分区同时挂载时共用一个 in-flight promise；每张卡各发
 *    一次 GET 会把「启动优化」变成九个请求。
 * 2. **写回合并。** 5s 轮询的 dataset 会持续产帧；按 `key` 只留最后一帧，800ms
 *    窗口后整批 PUT。同一 key 的旧值不会被后到的旧请求覆盖。
 * 3. **失败只降级。** 读/写失败都静默（可选 `warn` 诊断），下一次挂载会再试；缓存
 *    是加速层，不是正确性的一部分。
 *
 * @module dsh-invest-market/client/dataset-cache
 */

import {
  MARKET_CACHE_MAX_AGE_MS,
  MARKET_CACHE_MAX_ENTRIES,
  MARKET_CACHE_MAX_ENTRY_BYTES,
  MARKET_CACHE_MAX_TOTAL_BYTES,
  MARKET_CACHE_STORAGE_KEY,
  MARKET_CACHE_VERSION,
  MARKET_CACHE_WRITE_LIMIT,
  cacheBytesOf,
  isUsableRecord,
  marketCacheKeyOf,
  type MarketCacheRecord,
  type MarketCacheWrite,
} from '../shared/dataset-cache.ts';

/*
 * 终态标记（空态/失败）也走同一份契约；浏览器半是它们的唯一写者，但形状属于
 * 宿主/镜像共享的那一层。
 */
export {
  emptyCacheMarker,
  errorCacheMarker,
  isCacheMarker,
  MARKET_CACHE_MARKER_KEY,
  type MarketCacheMarker,
} from '../shared/dataset-cache.ts';

/** 缓存路由（与 host 半的 `MARKET_ROUTE_PREFIX` 拼出来；写死一次是契约，不是巧合）。 */
export const MARKET_CACHE_REQUEST_PATH = '/dsh-invest-market/cache';

/** 写回合并窗口；九条 dataset 在 1s 内各自出帧时只发一次 PUT。 */
export const MARKET_CACHE_FLUSH_MS = 800;

/** 一条命中。 */
export interface CachedMarketFrame {
  readonly data: unknown;
  readonly asOf: number;
  readonly cachedAt: number;
}

/** 浏览器缓存面。 */
export interface DatasetCache {
  /** 读整表（整页只发一次请求）；失败也 resolve，只是没有任何命中。 */
  load(): Promise<void>;
  /** 同步读内存里的命中；`load` 之前也可能有 localStorage 镜像。 */
  read(dataset: string, params: unknown): CachedMarketFrame | undefined;
  /** 记下一帧并安排写回；同一 key 只留最后一帧。 */
  save(entry: MarketCacheWrite): void;
  /** 立刻写回待发条目；失败时把条目留在队列里，下一次 `save` 再带上。 */
  flush(keepalive?: boolean): Promise<void>;
  /** 清定时器与监听；幂等。 */
  dispose(): void;
}

/** 造缓存的选项（测试注入）。 */
export interface CreateDatasetCacheOptions {
  /** 请求实现；缺省 `globalThis.fetch`（vitest 里缺省不碰网络）。 */
  readonly fetchImpl?: typeof fetch;
  /** 路由；缺省 {@link MARKET_CACHE_REQUEST_PATH}。 */
  readonly path?: string;
  /** 时钟；缺省 `Date.now`。 */
  readonly now?: () => number;
  /** 写回窗口；缺省 {@link MARKET_CACHE_FLUSH_MS}。 */
  readonly flushMs?: number;
  /** 同步镜像用的存储；缺省 `globalThis.localStorage`，`null` 表示不用。 */
  readonly storage?: Storage | null;
  /** 诊断出口；缺省静默。 */
  readonly warn?: (message: string) => void;
}

/** 内存里的一条（带身份，镜像落盘时要用）。 */
interface StoredFrame extends CachedMarketFrame {
  readonly dataset: string;
  readonly params: Readonly<Record<string, unknown>>;
}

/** 写回信封。 */
interface CacheEnvelope {
  readonly ok?: unknown;
  readonly data?: unknown;
}

/** 测试环境里默认不碰网络：真实缓存用例显式注入 `fetchImpl`。 */
function defaultFetch(): typeof fetch | undefined {
  const env = (globalThis as {
    process?: { env?: Record<string, string | undefined> };
  }).process?.env;
  if (env?.['VITEST'] === 'true') return undefined;
  return typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined;
}

/** 浏览器 localStorage；被禁用或不存在时给 null。 */
function defaultStorage(): Storage | null {
  try {
    const storage = (globalThis as { localStorage?: Storage | null }).localStorage;
    return storage ?? null;
  } catch {
    return null;
  }
}

/** 从响应里取整表；形状不认就当没有缓存（不抛，缓存不是正确性的一部分）。 */
function recordsOf(payload: unknown, now: number): MarketCacheRecord[] {
  if (typeof payload !== 'object' || payload === null) return [];
  const data = (payload as CacheEnvelope).data;
  if (typeof data !== 'object' || data === null) return [];
  const entries = (data as { entries?: unknown }).entries;
  if (!Array.isArray(entries)) return [];
  const records: MarketCacheRecord[] = [];
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null) continue;
    const record = entry as Partial<MarketCacheRecord>;
    if (typeof record.dataset !== 'string' || record.dataset === '') continue;
    if (typeof record.asOf !== 'number' || !Number.isFinite(record.asOf)) continue;
    if (typeof record.cachedAt !== 'number' || !Number.isFinite(record.cachedAt)) continue;
    if (record.params === null || typeof record.params !== 'object' || Array.isArray(record.params)) continue;
    if (record.data === null || record.data === undefined) continue;
    const full: MarketCacheRecord = {
      dataset: record.dataset,
      params: record.params as Readonly<Record<string, unknown>>,
      data: record.data,
      asOf: record.asOf,
      cachedAt: record.cachedAt,
    };
    if (!isUsableRecord(full, now, MARKET_CACHE_MAX_AGE_MS)) continue;
    records.push(full);
  }
  return records;
}

/**
 * 造一份行情缓存。
 * @param options - 请求实现、路由、时钟、窗口与存储；缺省走真实 fetch 与 localStorage。
 * @returns 缓存面。
 */
export function createDatasetCacheClient(options: CreateDatasetCacheOptions = {}): DatasetCache {
  const fetchImpl = options.fetchImpl ?? defaultFetch();
  const request: typeof fetch | undefined = fetchImpl;
  const path = options.path ?? MARKET_CACHE_REQUEST_PATH;
  const now = options.now ?? (() => Date.now());
  const flushMs = Math.max(0, options.flushMs ?? MARKET_CACHE_FLUSH_MS);
  const storage = options.storage === undefined ? defaultStorage() : options.storage;
  const warn = options.warn ?? (() => {});

  /** 已经读到的条目；构造时先灌 localStorage 镜像。 */
  const loaded = new Map<string, StoredFrame>();
  /** 本次会话自己写过的 key：即使整表读后到，也不回退到更旧的版本。 */
  const local = new Set<string>();
  /** 待写回的条目；同 key 后写覆盖先写。 */
  const pending = new Map<string, MarketCacheWrite>();
  let loadPromise: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  let onVisibility: (() => void) | undefined;
  let onPageHide: (() => void) | undefined;

  /** 把一条读到的记录塞进内存；同 key 只留 `cachedAt` 更大的那份。 */
  const keep = (record: MarketCacheRecord): void => {
    const key = marketCacheKeyOf(record.dataset, record.params);
    const existing = loaded.get(key);
    if (existing !== undefined && existing.cachedAt >= record.cachedAt) return;
    loaded.set(key, {
      dataset: record.dataset,
      params: record.params,
      data: record.data,
      asOf: record.asOf,
      cachedAt: record.cachedAt,
    });
  };

  /*
   * 同步镜像在构造时就灌进内存，而不是等 `load()`：页面重开的第一帧必须是数据，
   * 不能是骨架。镜像坏掉只当没有 —— 绝不因为一份缓存把页面拖垮。
   */
  if (storage !== null) {
    try {
      const raw = storage.getItem(MARKET_CACHE_STORAGE_KEY);
      if (raw !== null && raw !== '') {
        const parsed: unknown = JSON.parse(raw);
        const version = (parsed as { version?: unknown } | null)?.version;
        const entries = (parsed as { entries?: unknown } | null)?.entries;
        if (version === MARKET_CACHE_VERSION && Array.isArray(entries)) {
          for (const record of recordsOf({ ok: true, data: { entries } }, now())) keep(record);
        }
      }
    } catch {
      // 坏 JSON / 存储被禁用：没有镜像而已。
    }
  }

  /** 把内存里的条目写成同步镜像；有界（条目数 + 总字节），失败只 warn 一次。 */
  let mirrorWarned = false;
  const persistMirror = (): void => {
    if (storage === null) return;
    const at = now();
    const records: MarketCacheRecord[] = [];
    for (const frame of loaded.values()) {
      if (!isUsableRecord(frame, at, MARKET_CACHE_MAX_AGE_MS)) continue;
      records.push({
        dataset: frame.dataset,
        params: frame.params,
        data: frame.data,
        asOf: frame.asOf,
        cachedAt: frame.cachedAt,
      });
    }
    records.sort((left, right) => right.cachedAt - left.cachedAt);
    const bounded: MarketCacheRecord[] = [];
    let bytes = 0;
    for (const record of records) {
      if (bounded.length >= MARKET_CACHE_MAX_ENTRIES) break;
      const size = cacheBytesOf(record.data) ?? Number.POSITIVE_INFINITY;
      if (size > MARKET_CACHE_MAX_ENTRY_BYTES) continue;
      if (bytes + size > MARKET_CACHE_MAX_TOTAL_BYTES) continue;
      bytes += size;
      bounded.push(record);
    }
    try {
      storage.setItem(
        MARKET_CACHE_STORAGE_KEY,
        JSON.stringify({ version: MARKET_CACHE_VERSION, entries: bounded }),
      );
    } catch (error) {
      if (mirrorWarned) return;
      mirrorWarned = true;
      warn(`market dataset cache: 同步镜像写入失败(${error instanceof Error ? error.message : String(error)})`);
    }
  };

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
    // 同步镜像先落：即使这次 PUT 失败，刷新页面也还能看到这一帧。
    persistMirror();
    if (pending.size === 0) return;
    if (request === undefined) {
      // 没有 HTTP 面（测试/旧宿主）：镜像就是这一层能给的持久化。
      pending.clear();
      return;
    }
    const batch = [...pending.entries()].slice(0, MARKET_CACHE_WRITE_LIMIT);
    for (const [key] of batch) pending.delete(key);
    const entries = batch.map(([, entry]) => entry);
    const body = JSON.stringify({ entries });
    /*
     * keepalive 的请求体有浏览器级上限（约 64 KiB）；超了会被直接拒绝，最后几帧
     * 反而丢得更彻底。小批才用 keepalive，大批按普通请求发。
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
        // 失败不重排无限重试：把这一批放回队尾，下一次 save/挂载再带上。
        for (const [key, entry] of batch) {
          if (!pending.has(key)) pending.set(key, entry);
        }
        warn(`market dataset cache: 写回失败(HTTP ${response.status})`);
      }
    } catch (error) {
      if (!disposed) {
        for (const [key, entry] of batch) {
          if (!pending.has(key)) pending.set(key, entry);
        }
      }
      warn(`market dataset cache: 写回失败(${error instanceof Error ? error.message : String(error)})`);
    }
    // 一批装不下就接着发下一批，而不是等下一次帧到达。
    if (pending.size > 0 && !disposed) schedule();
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
        if (request === undefined) return;
        try {
          const response = await request(path, {
            method: 'GET',
            headers: { accept: 'application/json' },
            cache: 'no-store',
          });
          if (!response.ok || disposed) return;
          const payload: unknown = await response.json();
          for (const record of recordsOf(payload, now())) {
            const key = marketCacheKeyOf(record.dataset, record.params);
            // 本次会话已经写过更新的帧：不用磁盘上的旧值覆盖它。
            if (local.has(key)) continue;
            keep(record);
          }
          // 磁盘上有镜像没有的条目：补进镜像，下一次重开仍然同步可得。
          persistMirror();
        } catch (error) {
          warn(`market dataset cache: 读缓存失败(${error instanceof Error ? error.message : String(error)})`);
        }
      })();
      return loadPromise;
    },

    read(dataset, params) {
      if (disposed) return undefined;
      const frame = loaded.get(marketCacheKeyOf(dataset, params));
      if (frame === undefined) return undefined;
      if (now() - frame.cachedAt > MARKET_CACHE_MAX_AGE_MS) return undefined;
      return { data: frame.data, asOf: frame.asOf, cachedAt: frame.cachedAt };
    },

    save(entry) {
      if (disposed) return;
      if (entry.data === null || entry.data === undefined) return;
      const bytes = cacheBytesOf(entry.data);
      if (bytes === undefined || bytes > MARKET_CACHE_MAX_ENTRY_BYTES) return;
      const params = entry.params ?? {};
      const key = marketCacheKeyOf(entry.dataset, params);
      const at = now();
      loaded.set(key, {
        dataset: entry.dataset,
        params,
        data: entry.data,
        asOf: entry.asOf,
        cachedAt: at,
      });
      local.add(key);
      pending.set(key, entry);
      // 超过一批就先写，避免一个长会话把大载荷攒在内存里。
      if (pending.size >= MARKET_CACHE_WRITE_LIMIT) void flush(false);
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

/** 页面级默认实例：九个分区共用同一份整表读与写回队列。 */
export const defaultDatasetCache: DatasetCache = createDatasetCacheClient();
