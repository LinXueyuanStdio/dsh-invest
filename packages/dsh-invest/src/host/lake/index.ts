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
import { createScheduler, type Scheduler } from './scheduler.ts';
import { migrateLegacyQueue, migrateSubscriptions } from './migrate.ts';
import { healthMap, type MarketHealth } from './health.ts';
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
  /** 运行时健康（旧 syncer 状态面下线后的替代：由事实重算，见 `health.ts`）。 */
  status(): { readonly state: MarketHealth['state']; readonly readOnly: boolean };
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

  /*
   * 读即订阅的内存面。旧 syncer 下线后它没有消费者了（`touch` 只由 read 路径调用，
   * 而 read 路径只把它转发给这里），保留形状是为了 `LakeRouteDeps` / venues 服务
   * 的既有接口不变；下一轮清理可以整个删掉。
   */
  const auto = createAutoSubscriptions({ root, now });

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

  /**
   * 一次读齐健康事实并折算成每个市场的快照。
   *
   * `/lake/status` 与 `/lake/markets` 会为每个市场问一次；同一个 tick 里并发问来时
   * 复用同一份读取，避免 8 个市场把四份文件读 32 遍。解析完就丢，下一次问重新读 ——
   * 健康是事实的投影，不该在内存里过期。
   */
  let healthReading: Promise<Map<string, MarketHealth>> | undefined;
  function currentHealth(): Promise<Map<string, MarketHealth>> {
    if (healthReading !== undefined) return healthReading;
    healthReading = (async () => {
      const [intents, suppressions, completions, attempts] = await Promise.all([
        readIntents(root),
        readSuppressions(root),
        readCompletions(root),
        readAttempts(root),
      ]);
      const refs = registry.list().flatMap((driver) => driver.marketTypes.map((marketType) => ({
        venue: driver.id,
        marketType,
        market: marketOf(driver.id, marketType),
      })));
      return healthMap(
        { intents, suppressions, completions, attempts, readOnly: lock === undefined, now: now() },
        refs,
      );
    })().finally(() => { healthReading = undefined; });
    return healthReading;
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
    health: async (venue, marketType) => (await currentHealth()).get(`${venue}:${marketType}`)
      ?? {
        state: 'idle',
        readOnly: lock === undefined,
        lastClosedBar: null,
        lagMs: null,
        pendingJobs: 0,
        rateLimitedUntil: null,
        lastError: null,
      },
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
        if (readOnly) {
          warn('[lake] 另一个实例正在写这个湖，本实例只读');
        }
        await reconcileAll({ root, cache: ensureCache() as LakeCache, warn });
        if (closed) return;
        /*
         * 迁移必须在写锁里、且在定时器启动前完成：先让旧订阅变成 follow Intent，
         * 调度器第一轮就能接着采；只读实例不迁（它没有写权限，迁了也写不进去）。
         * 迁移失败不阻断启动 —— 旧的订阅文件仍在盘上，下一次启动会再试。
         */
        if (!readOnly) {
          await migrateSubscriptions(root, now(), warn).catch((error: unknown) => {
            warn(`[lake] 订阅迁移失败: ${error instanceof Error ? error.message : String(error)}`);
          });
          await migrateLegacyQueue(root, warn).catch((error: unknown) => {
            warn(`[lake] 旧回填队列清理失败: ${error instanceof Error ? error.message : String(error)}`);
          });
        }
        if (!readOnly) {
          await sweepCompaction({ root, cache: ensureCache() as LakeCache, warn, now, force: true });
        }
        if (closed) return;
        const tick = setInterval(() => {
          // 只读实例不能写：调度器会写 tail/attempt/completion。
          if (lock === undefined) return;
          void schedulerOf()?.tick()
            .catch((error: unknown) => warn(`[lake] Intent 调度失败: ${String(error)}`));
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
    /*
     * 全局状态没有独立真源了：真正的健康按市场给（`/lake/status` 的 venues、
     * `/lake/markets` 的 health）。这里只回答「本实例能不能写」。
     */
    status: () => ({ state: 'idle' as const, readOnly: lock === undefined }),
    // 只读实例（或 start 之前）不 tick：调度器会写 tail / 尝试日志 / 完成事实。
    tick: async () => {
      if (lock === undefined) return;
      await schedulerOf()?.tick();
    },
  };
}
