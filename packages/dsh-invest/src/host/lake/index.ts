/**
 * 行情湖运行时：锁、定时器、组装控制面依赖。
 *
 * v1 无守护进程、无 worker：三个定时器（同步 / 压实 / 预算）跟插件实例同生共死。
 * 抢不到写锁时进入只读模式——缓存照常可读，采集与压实不启动，状态里说得清原因。
 *
 * @module dsh-invest/host/lake
 */

import { join } from 'node:path';
import type { FetchJson } from '../feed/index.ts';
import { openLakeCache } from './cache.ts';
import { ensureLake } from './init.ts';
import { acquireWriterLock, type WriterLock } from './lock.ts';
import { lakeRoot } from './paths.ts';
import { listSeries, reconcileAll, rebuildCache as rebuildCacheDb } from './reconcile.ts';
import { readScope, writeScope } from './scope.ts';
import { createSyncer, type SyncStatus } from './sync.ts';
import { sweepCompaction } from './sweep.ts';
import { handleLakeRoute, type LakeRouteDeps } from './routes.ts';
import type { HttpRequestLike, HttpResponseLike } from './http.ts';
import { createVenueRegistry } from './venues/registry.ts';
import { createBinanceUsdmDriver } from './venues/binance-usdm.ts';
import type { BarSource } from './venues/types.ts';

const TICK_MS = 60_000;
const SWEEP_MS = 300_000;
const BUDGET_MS = 3_600_000;

/** 运行时参数。 */
export interface LakeRuntimeOptions {
  readonly root?: string;
  readonly http: FetchJson;
  readonly now?: () => number;
  readonly warn?: (message: string) => void;
  readonly drivers?: readonly BarSource[];
}

/** 运行时。 */
export interface LakeRuntime {
  start(): Promise<void>;
  stop(): Promise<void>;
  deps(): LakeRouteDeps;
  handle(req: HttpRequestLike, res: HttpResponseLike, route: string): Promise<boolean>;
  status(): SyncStatus;
}

/** 造运行时（不启动）。 */
export function createLakeRuntime(options: LakeRuntimeOptions): LakeRuntime {
  const now = options.now ?? Date.now;
  const warn = options.warn ?? ((message: string) => console.warn(message));
  const root = options.root ?? lakeRoot();
  const cachePath = join(root, '_cache', 'lake.sqlite');

  let cache = openLakeCache({ path: cachePath, lakeRoot: root, now, warn });
  const registry = createVenueRegistry();
  for (const driver of options.drivers ?? [createBinanceUsdmDriver(options.http, now)]) registry.register(driver);

  let lock: WriterLock | undefined;
  let readOnly = false;
  let starting: Promise<void> | undefined;
  let closed = false;
  const timers: NodeJS.Timeout[] = [];

  const syncer = createSyncer({
    root,
    cache,
    registry,
    warn,
    now,
    scopeReader: () => readScope(root),
  });

  const deps = (): LakeRouteDeps => ({
    root,
    cache,
    registry,
    syncer,
    readScope: () => readScope(root),
    writeScope: (scope, expected) => writeScope(root, scope, expected),
    rebuildCache: async () => {
      cache.close();
      cache = await rebuildCacheDb({ root, cachePath, lakeRoot: root, now, warn });
    },
    listSeries: (query) => listSeries(cache, query),
  });

  return {
    start(): Promise<void> {
      if (starting !== undefined) return starting;
      starting = (async (): Promise<void> => {
        await ensureLake(root);
        if (closed) return;
        lock = await acquireWriterLock(root, now);
        readOnly = lock === undefined;
        syncer.setReadOnly(readOnly);
        if (readOnly) {
          warn('[lake] 另一个实例正在写这个湖，本实例只读');
        } else {
          await reconcileAll({ root, cache, warn });
          if (closed) return;
          await sweepCompaction({ root, cache, warn, now, force: true });
        }
        if (closed) return;
        const tick = setInterval(() => { void syncer.tick(); }, TICK_MS);
        const sweep = setInterval(() => {
          if (readOnly) return;
          void sweepCompaction({ root, cache, warn, now });
        }, SWEEP_MS);
        const budget = setInterval(() => {
          cache.evict(256 * 1024 * 1024);
          cache.indicatorEvict(128 * 1024 * 1024);
        }, BUDGET_MS);
        for (const timer of [tick, sweep, budget]) {
          timer.unref();
          timers.push(timer);
        }
      })().catch((error: unknown) => {
        warn(`[lake] 启动失败: ${error instanceof Error ? error.message : String(error)}`);
      }).finally(() => { starting = undefined; });
      return starting;
    },
    async stop(): Promise<void> {
      closed = true;
      await starting?.catch(() => undefined);
      for (const timer of timers) clearInterval(timer);
      timers.length = 0;
      cache.close();
      await lock?.release();
      lock = undefined;
    },
    deps,
    handle: (req, res, route) => handleLakeRoute(req, res, route, deps()),
    status: () => syncer.status(),
  };
}
