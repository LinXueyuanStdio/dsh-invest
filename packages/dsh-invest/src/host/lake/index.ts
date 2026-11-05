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
import { createScheduler, type Scheduler } from './scheduler.ts';
import {
  INTENT_MAX_SERIES,
  INTENT_MAX_SYMBOLS,
  capSymbols,
  createIntent,
  type Intent,
  readIntents,
  removeIntent,
} from './intents.ts';
import {
  readSuppressions,
  removeIntentSuppressions,
  setSuppression,
} from './suppressions.ts';
import { readCompletions, removeCompletion } from './completions.ts';
import { appendRetry, readAttempts } from './attempts.ts';
import { marketOfDriver, type Market } from './market.ts';
import { createAutoSubscriptions } from './auto-subscribe.ts';
import { sweepCompaction } from './sweep.ts';
import { handleLakeRoute, type LakeRouteDeps, type SelectorInput } from './routes.ts';
import { seriesForIntent, symbolsOfIntent, type SeriesResolverDeps } from './series.ts';
import type { HttpRequestLike, HttpResponseLike } from './http.ts';
import { createVenueRegistry, type VenueRegistry } from './venues/registry.ts';
import type { MarketMeta, VenueDriver } from './venues/types.ts';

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

  /**
   * `venue:marketType` → 市场。
   *
   * 与调度器内部的折叠同口径：驱动级元数据（日历/周期/文案）挂在 `driver` 上，把
   * `driver.bars` 当市场驱动会丢掉日历，让有休市的市场在投影里被当成 24x7。
   */
  function marketOf(venue: string, marketType: string): Market | undefined {
    const driver = registry.get(venue, marketType);
    if (driver === undefined) return undefined;
    const meta = driver as VenueDriver & Partial<MarketMeta>;
    return marketOfDriver({
      ...driver.bars,
      ...(meta.label === undefined ? {} : { label: meta.label }),
      ...(meta.timeframes === undefined ? {} : { timeframes: meta.timeframes }),
      ...(meta.calendar === undefined ? {} : { calendar: meta.calendar }),
      ...(meta.volumeOf === undefined ? {} : { volumeOf: meta.volumeOf }),
    }, marketType);
  }

  /**
   * 解析 selector：`list` 直接返回清单，`all` / `rank` 走驱动目录。
   *
   * `rank` 的排序依据是市场层的 `volumeOf`；provider 目前都没提供它，此时按目录顺序取
   * 前 N —— 不在这里编一个假成交量。`/lake/markets/:venue/:marketType/symbols?order=volume`
   * 用同一份 `volumeOf`，没有它时也如实退回 symbol 顺序（响应里的 `order` 说清实际口径）。
   */
  async function resolveSelection(
    venue: string,
    marketType: string,
    selector: SelectorInput,
  ): Promise<readonly string[]> {
    if (selector.kind === 'list') return selector.symbols;
    const driver = registry.get(venue, marketType);
    if (driver === undefined) throw new TypeError(`行情湖没有注册市场 ${venue}:${marketType}`);
    const symbols = (await driver.bars.listInstruments()).map((instrument) => instrument.symbol);
    if (selector.kind === 'all') return symbols;
    if (selector.rank > INTENT_MAX_SYMBOLS) {
      throw new TypeError(`selector.rank 超过上限 ${INTENT_MAX_SYMBOLS}（收到 ${selector.rank}）`);
    }
    const volumeOf = marketOf(venue, marketType)?.volumeOf;
    if (volumeOf !== undefined) {
      const scored = await Promise.all(symbols.map(async (symbol) => ({
        symbol,
        volume: await volumeOf(symbol).catch(() => undefined),
      })));
      scored.sort((a, b) => (b.volume ?? -Infinity) - (a.volume ?? -Infinity));
      return scored.slice(0, selector.rank).map((entry) => entry.symbol);
    }
    return symbols.slice(0, selector.rank);
  }

  /**
   * follow 的 all/rank 每轮重解后按 Intent 的 kind × tf 再裁一次。
   *
   * 创建时的上限只保证「那一刻」不超；目录会变大，`rank` 也会被改。调度器没有
   * 「跳过这条 Intent」的显式信号，所以这里**裁剪到上限并告警**（同一 Intent 只报
   * 一次）—— 裁掉的总比把 20k 标的展开成一轮规划、把配额和磁盘打满要好。
   */
  const cappedWarned = new Set<string>();
  function capForSchedule(intent: Intent, symbols: readonly string[]): readonly string[] {
    const capped = capSymbols(symbols, intent.kinds.length, intent.tfs.length);
    if (capped === undefined) return symbols;
    const key = `${intent.id}:${symbols.length}`;
    if (!cappedWarned.has(key)) {
      cappedWarned.add(key);
      warn(`[lake] ${intent.id}: 标的 ${symbols.length} 个超过上限（${INTENT_MAX_SYMBOLS} 个标的 / ${INTENT_MAX_SERIES} 条序列），已裁剪到 ${capped.length} 个`);
    }
    return capped;
  }

  /**
   * 调度器懒建：缓存可能还没打开（`deps()` 也能在 `start()` 前被调用），而
   * `rebuildCache` 会换掉缓存对象 —— 那时必须重建，否则调度器手里是已 close 的旧库。
   * 代价是内存里的权重桶/退避清零；缓存重建本身就是一次全量重扫，可以接受。
   */
  let scheduler: Scheduler | undefined;
  function schedulerOf(): Scheduler | undefined {
    if (scheduler !== undefined) return scheduler;
    const current = ensureCache();
    if (current === undefined) return undefined;
    scheduler = createScheduler({
      root,
      cache: current,
      registry,
      intents: () => readIntents(root),
      suppressions: () => readSuppressions(root),
      completions: () => readCompletions(root),
      attempts: () => readAttempts(root),
      now,
      warn,
      symbolsOf: async (intent) => {
        if (intent.selector.kind === 'list') return intent.selector.symbols;
        if (intent.selector.kind === 'rank') {
          return capForSchedule(intent, await resolveSelection(intent.venue, intent.marketType, {
            kind: 'rank',
            rank: intent.selector.rank ?? 1,
          }));
        }
        return capForSchedule(intent, await resolveSelection(intent.venue, intent.marketType, { kind: 'all' }));
      },
    });
    return scheduler;
  }

  const deps = (): LakeRouteDeps | undefined => {
    const current = ensureCache();
    if (current === undefined) return undefined;
    // 序列解析器与路由共用同一份事实读取器；`deps()` 每次现建，所以缓存重建后自动拿到新库。
    const resolver: SeriesResolverDeps = {
      root,
      cache: current,
      warn,
      market: (venue, marketType) => marketOf(venue, marketType),
      resolveSeries: (request) => resolveSelection(request.venue, request.marketType, request.selector),
      completions: { read: () => readCompletions(root) },
      now,
    };
    return {
    root,
    cache: current,
    registry,
    syncer,
    // 只有**持有写锁**的实例才能写：`start()` 之前 lock 也是 undefined，
    // 所以启动前的请求同样回 409（而不是先写盘再被锁真相打脸）。
    readOnly: () => lock === undefined,
    writerPid: () => lock?.pid,
    now,
    warn,
    market: (venue, marketType) => marketOf(venue, marketType),
    resolveSeries: (request) => resolveSelection(request.venue, request.marketType, request.selector),
    seriesForIntent: (intent, options) => seriesForIntent(resolver, intent, options),
    intentSymbols: (intent) => symbolsOfIntent(resolver, intent),
    intents: {
      read: () => readIntents(root),
      create: (input, at) => createIntent(root, input, at),
      remove: (id) => removeIntent(root, id),
    },
    suppressions: {
      read: () => readSuppressions(root),
      set: (scope, paused, at) => setSuppression(root, scope, paused, at),
      removeIntent: (id) => removeIntentSuppressions(root, id),
    },
    completions: {
      read: () => readCompletions(root),
      remove: (id) => removeCompletion(root, id),
    },
    attempts: {
      read: () => readAttempts(root),
      retry: (id, at) => appendRetry(root, id, at),
    },
    // 与 timer 同一道门：没有写锁就绝不跑调度器（`tick()` 会写 tail/attempt）。
    scheduler: { tick: async () => { if (lock === undefined) return; await schedulerOf()?.tick(); } },
    touch: (key, sinceMs) => auto.touch(key, sinceMs),
    sweep: () => auto.sweep(),
    autoKeys: () => auto.list(),
    readScope: () => readScope(root),
    writeScope: (scope, expected) => writeScope(root, scope, expected),
    rebuildCache: async () => {
      const previous = cache;
      previous?.close();
      // 换库之后调度器手里那份引用已经 close，下一次用必须重建。
      scheduler = undefined;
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
          // 只读实例不能写：调度器会写 tail/attempt/completion，旧 syncer 会写 tail。
          if (lock === undefined) return;
          // 先退订再同步:十分钟没人读的序列这一轮就不用再拉了。
          void auto.sweep()
            .catch((error: unknown) => warn(`[lake] 自动退订失败: ${String(error)}`))
            .then(() => schedulerOf()?.tick())
            .catch((error: unknown) => warn(`[lake] Intent 调度失败: ${String(error)}`))
            // Task 15 之前旧 syncer 仍在跑（旧订阅文件与持久队列是它的事）。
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
    // 两条路径并跑：Intent 调度 + 旧 syncer（Task 15 才下线旧路径）。
    // 只读实例（或 start 之前）不 tick：两条路径都会写 tail / 尝试日志。
    tick: async () => {
      if (lock === undefined) return;
      await schedulerOf()?.tick();
      await syncer.tick();
    },
  };
}
