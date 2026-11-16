/**
 * 目录预热:把可枚举源的目录按并发上限写进 SQLite 索引。
 *
 * 它不是一个后台常驻任务,而是**按需启动**:自选弹窗打开时预热常用源,用户开始
 * 搜索长尾时再补全其余源。同一 venue 同时只跑一份;24h 内已经成功写过的跳过。
 *
 * 失败只记在状态里(供界面显示「还有 n 个源没索引」),不抛给调用方 —— 预热是
 * 搜索的加速器,不是搜索的前置条件。
 *
 * @module dsh-invest/host/catalog/warm
 */

import type { CatalogIndex } from './index.ts';
import type { HostFeed } from '../feed/index.ts';

/** 默认并发:4 个上游足够把首屏填满,又不会同时打爆几十个交易所。 */
export const CATALOG_WARM_CONCURRENCY = 4;

/** 目录索引多久算新鲜;与磁盘目录缓存同一天。 */
export const CATALOG_WARM_TTL_MS = 24 * 60 * 60 * 1000;

/** 一个失败过的 venue(最近一次原因)。 */
export interface CatalogWarmFailure {
  readonly venue: string;
  readonly message: string;
}

/** 预热状态。 */
export interface CatalogWarmStatus {
  /** 是否还有任务在跑。 */
  readonly running: boolean;
  /** 本轮接受的任务数(跳过的已新鲜 venue 不计)。 */
  readonly total: number;
  readonly done: number;
  readonly failed: number;
  /** 排队等待的 venue 数。 */
  readonly pending: number;
  /** 正在上游读取的 venue 数。 */
  readonly active: number;
  readonly startedAt?: number;
  readonly finishedAt?: number;
  readonly lastError?: string;
  /**
   * 记录过失败的 venue 与最近一次原因;同一个 venue 成功一次就移出。
   *
   * 只有计数时,界面只能报「3 个源失败」而说不出是哪 3 个,用户也就没法重试。
   * 可选是为了兼容旧调用方构造的状态对象。
   */
  readonly failures?: readonly CatalogWarmFailure[];
}

/** 预热面。 */
export interface CatalogWarmer {
  /** 把一批 venue 排进队列;立即返回当前状态。 */
  warm(venues: readonly string[], feed: HostFeed, options?: { readonly force?: boolean }): CatalogWarmStatus;
  /** 当前状态。 */
  status(): CatalogWarmStatus;
  /** 等本轮跑完(没有任务时立即 resolve)。 */
  waitForIdle(): Promise<void>;
}

/** 构造参数。 */
export interface CatalogWarmerOptions {
  readonly index: CatalogIndex;
  readonly concurrency?: number;
  readonly ttlMs?: number;
  readonly now?: () => number;
  readonly warn?: (message: string) => void;
}

/** 把一个未知错误折成一行可读原因。 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 造一个目录预热器。
 * @param options - 索引、并发与 TTL。
 * @returns 预热面。
 */
export function createCatalogWarmer(options: CatalogWarmerOptions): CatalogWarmer {
  const index = options.index;
  const concurrency = Math.max(1, Math.trunc(options.concurrency ?? CATALOG_WARM_CONCURRENCY));
  const ttlMs = Math.max(0, options.ttlMs ?? CATALOG_WARM_TTL_MS);
  const now = options.now ?? (() => Date.now());
  const warn = options.warn ?? (() => { /* 没有诊断出口时静默 */ });

  const queue: string[] = [];
  const queued = new Set<string>();
  const inflight = new Set<string>();
  const waiters: Array<() => void> = [];
  let total = 0;
  let done = 0;
  let failed = 0;
  let running = false;
  let startedAt: number | undefined;
  let finishedAt: number | undefined;
  let lastError: string | undefined;
  /** venue → 最近一次失败原因;成功一次就删掉。 */
  const failures = new Map<string, string>();

  /** 当前状态。 */
  const status = (): CatalogWarmStatus => ({
    running,
    total,
    done,
    failed,
    pending: queue.length,
    active: inflight.size,
    ...(startedAt === undefined ? {} : { startedAt }),
    ...(finishedAt === undefined ? {} : { finishedAt }),
    ...(lastError === undefined ? {} : { lastError }),
    failures: [...failures.entries()]
      .map(([venue, message]) => ({ venue, message }))
      .sort((a, b) => a.venue.localeCompare(b.venue)),
  });

  /** 没有剩余工作时收尾。 */
  const settleIfIdle = (): void => {
    if (queue.length > 0 || inflight.size > 0) return;
    running = false;
    finishedAt = now();
    for (const resolve of waiters.splice(0)) resolve();
  };

  /** 跑一个 venue。 */
  const run = async (venue: string, feed: HostFeed): Promise<void> => {
    try {
      const result = await feed.symbols(venue);
      const at = now();
      if (!index.replaceVenue(venue, result.symbols, at)) {
        throw new Error('目录索引不可写');
      }
      done += 1;
      failures.delete(venue);
    } catch (error) {
      failed += 1;
      lastError = `${venue}: ${messageOf(error)}`;
      failures.set(venue, messageOf(error));
      warn(`[dsh-invest] 目录预热失败 ${venue}:${messageOf(error)}`);
    } finally {
      inflight.delete(venue);
      kick(feed);
      settleIfIdle();
    }
  };

  /** 补满并发。 */
  const kick = (feed: HostFeed): void => {
    while (inflight.size < concurrency && queue.length > 0) {
      const venue = queue.shift()!;
      queued.delete(venue);
      if (inflight.has(venue)) continue;
      inflight.add(venue);
      void run(venue, feed);
    }
  };

  return {
    warm(venues, feed, warmOptions) {
      const force = warmOptions?.force === true;
      const at = now();
      for (const raw of venues) {
        const venue = raw.trim();
        if (venue === '' || queued.has(venue) || inflight.has(venue)) continue;
        if (!force) {
          const fetchedAt = index.venueFetchedAt(venue);
          if (fetchedAt !== undefined && fetchedAt >= at - ttlMs) continue;
        }
        queued.add(venue);
        queue.push(venue);
        total += 1;
      }
      if (queue.length > 0 && !running) {
        running = true;
        startedAt = at;
        finishedAt = undefined;
      }
      kick(feed);
      settleIfIdle();
      return status();
    },

    status,

    waitForIdle() {
      if (!running && queue.length === 0 && inflight.size === 0) return Promise.resolve();
      return new Promise((resolve) => { waiters.push(resolve); });
    },
  };
}
