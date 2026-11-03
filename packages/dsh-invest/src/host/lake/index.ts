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
import type { LakeCache } from './types.ts';
import { ensureLake } from './init.ts';
import { acquireWriterLock, type WriterLock } from './lock.ts';
import { lakeRoot } from './paths.ts';
import { listSeries, reconcileAll, rebuildCache as rebuildCacheDb } from './reconcile.ts';
import { readScope, writeScope } from './scope.ts';
import { createSyncer, type SyncStatus } from './sync.ts';
import { createAutoSubscriptions } from './auto-subscribe.ts';
import { sweepCompaction } from './sweep.ts';
import { handleLakeRoute, type LakeRouteDeps } from './routes.ts';
import type { HttpRequestLike, HttpResponseLike } from './http.ts';
import { createVenueRegistry, type VenueRegistry } from './venues/registry.ts';
import type { VenueDriver } from './venues/types.ts';

const TICK_MS = 60_000;
const SWEEP_MS = 300_000;
const BUDGET_MS = 3_600_000;

/** 运行时参数。 */
export interface LakeRuntimeOptions {
  readonly root?: string;
  readonly http: FetchJson;
  readonly now?: () => number;
  readonly warn?: (message: string) => void;
  /**
   * 驱动表。插件注册的驱动写进同一张表,所以湖运行时读得到**晚到**的驱动。
   * 给了它就把 `drivers` 注册进同一张表;没有 registry 时新建一张。
   */
  readonly registry?: VenueRegistry;
  readonly drivers?: readonly VenueDriver[];
  /** 工作区根（存在 `.dsh/invest/lake` 时优先用它）。 */
  readonly workspace?: () => string | undefined;
}

/** 运行时。 */
export interface LakeRuntime {
  start(): Promise<void>;
  stop(): Promise<void>;
  deps(): LakeRouteDeps | undefined;
  handle(req: HttpRequestLike, res: HttpResponseLike, route: string): Promise<boolean>;
  status(): SyncStatus;
  tick(): Promise<void>;
}

/** 造运行时（不启动）。 */
export function createLakeRuntime(options: LakeRuntimeOptions): LakeRuntime {
  const now = options.now ?? Date.now;
  const warn = options.warn ?? ((message: string) => console.warn(message));
  const root = options.root ?? lakeRoot(options.workspace?.());
  const cachePath = join(root, '_cache', 'lake.sqlite');

  let cache: LakeCache | undefined;
  const registry = options.registry ?? createVenueRegistry();
  for (const driver of options.drivers ?? []) registry.register(driver);

  let lock: WriterLock | undefined;
  let readOnly = false;
  let starting: Promise<void> | undefined;
  let closed = false;
  const timers: NodeJS.Timeout[] = [];

  /** 读即订阅:谁被读过谁才进订阅文件,十分钟不读就退。 */
  const auto = createAutoSubscriptions({ root, now });
  const syncer = createSyncer({
    root,
    cache: () => {
      if (cache === undefined) throw new Error('lake: 缓存未打开');
      return cache;
    },
    registry,
    warn,
    now,
    scopeReader: () => readScope(root),
  });

  const ensureCache = (): LakeCache | undefined => {
    if (cache !== undefined) return cache;
    try {
      cache = openLakeCache({ path: cachePath, lakeRoot: root, now, warn });
      return cache;
    } catch (error) {
      warn(`[lake] 缓存不可用: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  };

  const deps = (): LakeRouteDeps | undefined => {
    const current = ensureCache();
    if (current === undefined) return undefined;
    return {
    root,
    cache: current,
    registry,
    syncer,
    touch: (key, sinceMs) => auto.touch(key, sinceMs),
    sweep: () => auto.sweep(),
    autoKeys: () => auto.list(),
    readScope: () => readScope(root),
    writeScope: (scope, expected) => writeScope(root, scope, expected),
    rebuildCache: async () => {
      const previous = cache;
      previous?.close();
      try {
        cache = await rebuildCacheDb({ root, cachePath, lakeRoot: root, now, warn });
      } catch (error) {
        cache = openLakeCache({ path: cachePath, lakeRoot: root, now, warn });
        throw error;
      }
    },
    listSeries: (query) => listSeries(ensureCache() as LakeCache, query),
    };
  };

  return {
    start(): Promise<void> {
      if (starting !== undefined) return starting;
      starting = (async (): Promise<void> => {
        await ensureLake(root);
        if (closed) return;
        if (ensureCache() === undefined) { readOnly = true; return; }
        lock = await acquireWriterLock(root, now);
        readOnly = lock === undefined;
        syncer.setReadOnly(readOnly);
        if (readOnly) {
          warn('[lake] 另一个实例正在写这个湖，本实例只读');
        }
        await reconcileAll({ root, cache: ensureCache() as LakeCache, warn });
        if (closed) return;
        if (!readOnly) {
          await sweepCompaction({ root, cache: ensureCache() as LakeCache, warn, now, force: true });
        }
        if (closed) return;
        const tick = setInterval(() => {
          // 先退订再同步:十分钟没人读的序列这一轮就不用再拉了。
          void auto.sweep()
            .catch((error: unknown) => warn(`[lake] 自动退订失败: ${String(error)}`))
            .then(() => syncer.tick())
            .catch((error: unknown) => warn(`[lake] 同步失败: ${String(error)}`));
        }, TICK_MS);
        const sweep = setInterval(() => {
          if (readOnly) return;
          void sweepCompaction({ root, cache: ensureCache() as LakeCache, warn, now }).catch((error: unknown) => warn(`[lake] 压实失败: ${String(error)}`));
        }, SWEEP_MS);
        const budget = setInterval(() => {
          const current = ensureCache();
          current?.evict(256 * 1024 * 1024);
          current?.indicatorEvict(128 * 1024 * 1024);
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
      try { cache?.close(); } catch { /* 已关闭 */ }
      await lock?.release();
      lock = undefined;
    },
    deps,
    handle: async (req, res, route) => {
      const current = deps();
      if (current === undefined) return false;
      return handleLakeRoute(req, res, route, current);
    },
    status: () => syncer.status(),
    tick: () => syncer.tick(),
  };
}
