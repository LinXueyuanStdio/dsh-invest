/**
 * 无队列调度器：每 tick 从「事实」重新派生 work，执行完立刻把结果写回事实。
 *
 * 没有队列文件，甚至没有内存队列：游标就是覆盖索引与尝试日志
 * （`coverage.ts` / `attempts.ts`）。于是重启不需要恢复任何东西，tick 之间也不存在
 * 「已排但还没做」的半状态；`sync.ts` 的持久队列在这里被刻意丢掉。
 *
 * 五处刻意的取舍：
 *
 * 1. **四份状态接受「值或读取器」**。读取器每 tick 现读：路由写入的暂停 / 重试 /
 *    完成事实下一 tick 就可见，不必重建调度器。传值仍然支持（测试与一次性调用点），
 *    但值的快照不会自己变新。
 * 2. **市场每 tick 从注册表重建**。驱动是晚注册的（`index.ts` 在 apply 期才拿到
 *    provider），构造时缓存一张市场表会让后注册的市场永远不存在。
 * 3. **执行前的逐序列围栏**。`planWork` 内部会调 `seriesIdOf` 与 `lastClosedBar`，
 *    两者对坏标的 / 装不下的 tf 都会抛；不在规划前按 series 粒度剥掉它们，
 *    一个坏序列会把整个 tick 的 work 全部取消。能力过滤（kind / tf）同理在这里做，
 *    因为规划器明确只回答「事实上的缺口在哪」。
 * 4. **退避只在内存里，按 `venue:marketType`**。429 / 瞬时错误是分钟级事实，重启后
 *    重新观测即可；落盘只是给一条会过期的信息造第四份状态文件。fatal 不同：它写进
 *    尝试日志，由 `blockedWindows` 跨越重启继续挡住那个窗口。
 * 5. **latest 完成只写一次**。`resolvedTo` 取所有 tf 的 `lastClosedBar` 最小值
 *    （`targetEnd` 对一个 Intent 的每个 tf 用同一个 `resolvedTo`，取最小值才不会
 *    把任一 tf 推出它自己的最后一根收盘 bar）；任一目标序列有 missing 或被挡住都不写，
 *    已有 completion 绝不覆盖。
 *
 * @module dsh-invest/host/lake/scheduler
 */

import { appendAttempt, blockedWindows, readAttempts, type AttemptEvent } from './attempts.ts';
import { completionOf, readCompletions, setCompletion, type CompletionsFile } from './completions.ts';
import { resolveCoverage, type CoverageSegment } from './coverage.ts';
import type { Intent, IntentsFile } from './intents.ts';
import { lastClosedBar, marketOfDriver, type Market } from './market.ts';
import { isPortableSegment, seriesIdOf } from './paths.ts';
import { recordBars } from './record.ts';
import { isSuppressed, type SuppressionsFile } from './suppressions.ts';
import { TF_MS, type LakeCache, type SeriesKey, type Timeframe } from './types.ts';
import type { VenueRegistry } from './venues/registry.ts';
import type { BarRequest, MarketDriver, MarketMeta, VenueDriver, VenueErrorKind } from './venues/types.ts';
import { marketKeyOf, planWork, type WorkItem } from './work.ts';

/** 一个状态源：值，或每 tick 现取的读取器。 */
type StoreSource<T> = T | (() => T | Promise<T>);

/** 调度器参数。 */
export interface SchedulerOptions {
  readonly root: string;
  readonly cache: LakeCache;
  readonly registry: VenueRegistry;
  readonly intents: StoreSource<IntentsFile | readonly Intent[]>;
  readonly suppressions: StoreSource<SuppressionsFile>;
  readonly completions: StoreSource<CompletionsFile>;
  readonly attempts: StoreSource<readonly AttemptEvent[]>;
  /** 测试注入；缺省是真的 `recordBars`。 */
  readonly record?: typeof recordBars;
  readonly now?: () => number;
  readonly warn?: (message: string) => void;
  /** 一轮最多执行多少次取数（失败也算）。缺省 3。 */
  readonly perTick?: number;
  /** 单个窗口的上限，原样交给 `planWork`。 */
  readonly maxWindowMs?: number;
  /** follow 的 `all` / `rank` 每轮重新解析标的；缺省用 Intent 自带的快照。 */
  readonly symbolsOf?: (intent: Intent) => Promise<readonly string[]> | readonly string[];
}

/** 调度器。 */
export interface Scheduler {
  tick(): Promise<void>;
}

const DEFAULT_PER_TICK = 3;
/** 429 没给 `retryAfterMs` 时的退避。 */
const RATE_LIMIT_BACKOFF_MS = 60_000;
/** 瞬时错误的退避：只求别在一个坏窗口上打转。 */
const TRANSIENT_BACKOFF_MS = 30_000;
/** 单次请求的条数上限（与 `sync.ts` 同口径）。 */
const MAX_LIMIT = 1500;

/** 造调度器（不启动定时器；tick 由运行时调用）。 */
export function createScheduler(options: SchedulerOptions): Scheduler {
  const { root, cache, registry } = options;
  const warn = options.warn ?? ((message: string) => console.warn(message));
  const now = options.now ?? Date.now;
  const record = options.record ?? recordBars;
  const perTick = Math.max(1, Math.trunc(options.perTick ?? DEFAULT_PER_TICK));
  const symbolsOf = options.symbolsOf ?? ((intent: Intent) => intent.selector.symbols);
  /** `venue:marketType` → 退避终点。 */
  const backoff = new Map<string, number>();

  const coverage = async (
    key: SeriesKey,
    range: { from: number; to: number },
  ): Promise<readonly CoverageSegment[]> => {
    try {
      return await resolveCoverage({ root, cache, warn }, key, range);
    } catch (error) {
      // 一条序列的索引/IO 失败不该让整个 tick 没有 work；未知就当本轮没有缺口。
      warn(`[lake] ${nameOf(key)} 覆盖解析失败：${messageOf(error)}`);
      return [];
    }
  };

  /** 规划前的逐序列围栏：能力过滤、坏标的、算不出的时钟。 */
  async function prepare(
    intents: readonly Intent[],
    suppressions: SuppressionsFile,
    completions: CompletionsFile,
    markets: ReadonlyMap<string, Market>,
    at: number,
  ): Promise<{ intents: Intent[]; symbols: Map<string, readonly string[]> }> {
    const prepared: Intent[] = [];
    const symbols = new Map<string, readonly string[]>();
    const reported = new Set<string>();

    for (const intent of intents) {
      const marketKey = marketKeyOf(intent.venue, intent.marketType);
      const market = markets.get(marketKey);
      if (market === undefined) {
        // 规划器对缺失市场是静默 continue；这里补一次可诊断的告警（每个市场每 tick 一条）。
        if (!reported.has(marketKey)) {
          reported.add(marketKey);
          warn(`[lake] ${marketKey}: 没有注册驱动，跳过该市场的 Intent`);
        }
        continue;
      }
      if (isSuppressed(suppressions, { intentId: intent.id })) continue;

      let resolved: readonly string[];
      try {
        resolved = await resolveSymbols(symbolsOf, intent);
      } catch (error) {
        // selector 解析失败只该丢这一条 Intent；否则一个坏 selector 会取消整轮。
        warn(`[lake] ${intent.id}: 标的解析失败（${messageOf(error)}），跳过该 Intent`);
        continue;
      }
      const usable = resolved.filter((symbol) => isPortableSegment(symbol));
      const rejected = resolved.filter((symbol) => !isPortableSegment(symbol));
      if (rejected.length > 0) {
        warn(`[lake] ${intent.id}: 标的 ${rejected.join(', ')} 不是可移植路径段，已跳过`);
      }
      if (usable.length === 0) continue;

      const kinds = intent.kinds.filter((kind) => market.kinds.includes(kind));
      const clocked = needsClock(intent, completions);
      const tfs: Timeframe[] = [];
      for (const tf of intent.tfs) {
        if (!market.timeframes.includes(tf)) continue;
        if (clocked) {
          try {
            lastClosedBar(market, tf, at);
          } catch (error) {
            warn(`[lake] ${intent.id}: 跳过 ${tf}（${messageOf(error)}）`);
            continue;
          }
        }
        tfs.push(tf);
      }
      if (kinds.length !== intent.kinds.length || tfs.length !== intent.tfs.length) {
        warn(`[lake] ${intent.id}: 市场 ${marketKey} 不支持部分 kind/tf，已跳过`);
      }
      if (kinds.length === 0 || tfs.length === 0) continue;

      prepared.push({ ...intent, kinds, tfs, selector: { ...intent.selector, symbols: usable } });
      symbols.set(intent.id, usable);
    }
    return { intents: prepared, symbols };
  }

  async function runItem(
    item: WorkItem,
    driver: VenueDriver,
    at: number,
    marketKey: string,
    stopped: Set<string>,
  ): Promise<void> {
    const request: BarRequest = {
      venue: item.key.venue,
      marketType: item.key.marketType,
      symbol: item.key.symbol,
      kind: item.key.kind,
      tf: item.key.tf,
      from: item.from,
      to: item.to,
      limit: limitOf(item.from, item.to, item.key.tf),
    };
    const seriesId = seriesIdOf(item.key);
    try {
      const page = await driver.bars.fetchBars(request);
      await record({ root, cache, warn, now }, item.key, page.records);
      await appendAttempt(root, {
        intentId: item.intentId,
        seriesId,
        from: item.from,
        to: item.to,
        at: Math.trunc(now()),
        outcome: page.records.length > 0 ? 'bars' : 'empty',
      });
    } catch (error) {
      const classified = classify(driver, error);
      if (classified.kind === 'fatal') {
        const code = codeOf(error);
        await appendAttempt(root, {
          intentId: item.intentId,
          seriesId,
          from: item.from,
          to: item.to,
          at: Math.trunc(now()),
          outcome: 'error',
          ...(code === undefined ? {} : { code }),
        });
        warn(`[lake] ${nameOf(item.key)} 致命错误，已挡住该窗口：${messageOf(error)}`);
        return;
      }
      if (classified.kind === 'rate-limit') {
        backoff.set(marketKey, at + (classified.retryAfterMs ?? RATE_LIMIT_BACKOFF_MS));
        // 同市场剩下的窗口这一轮不再试：429 是市场级配额，换序列也一样撞。
        stopped.add(marketKey);
        warn(`[lake] ${marketKey} 触发限流，本轮停止该市场`);
        return;
      }
      // 可重试错误不写 attempt（attempt 是「这个窗口已经试过了」的事实，不是错误日志）。
      backoff.set(marketKey, at + TRANSIENT_BACKOFF_MS);
      warn(`[lake] ${nameOf(item.key)} 取数失败：${messageOf(error)}`);
    }
  }

  /** `latest` 追平：所有目标序列都没有 missing、也没有被挡住的窗口时冻结终点。 */
  async function completeLatest(
    prepared: readonly Intent[],
    markets: ReadonlyMap<string, Market>,
    suppressions: SuppressionsFile,
    at: number,
  ): Promise<void> {
    const [completions, attempts] = await Promise.all([
      readStore(options.completions),
      readStore(options.attempts),
    ]);
    for (const intent of prepared) {
      if (intent.target.kind !== 'latest') continue;
      if (isSuppressed(suppressions, { intentId: intent.id })) continue;
      if (completionOf(completions, intent.id) !== undefined) continue;
      const market = markets.get(marketKeyOf(intent.venue, intent.marketType));
      if (market === undefined) continue;

      const sinceRetry = latestRetryOf(attempts, intent.id);
      let resolvedTo = Number.POSITIVE_INFINITY;
      let ready = true;
      for (const symbol of intent.selector.symbols) {
        for (const kind of intent.kinds) {
          for (const tf of intent.tfs) {
            const key: SeriesKey = { venue: intent.venue, marketType: intent.marketType, symbol, kind, tf };
            let endpoint: number;
            try {
              endpoint = lastClosedBar(market, tf, at);
            } catch (error) {
              warn(`[lake] ${intent.id}: ${tf} 的终点算不出来（${messageOf(error)}）`);
              ready = false;
              continue;
            }
            resolvedTo = Math.min(resolvedTo, endpoint);
            if (endpoint < intent.target.from) {
              ready = false;
              continue;
            }
            if (blockedWindows(attempts, seriesIdOf(key), sinceRetry).length > 0) {
              ready = false;
              continue;
            }
            const segments = await coverage(key, { from: intent.target.from, to: endpoint });
            if (segments.some((segment) => segment.status === 'missing')) ready = false;
          }
        }
      }
      if (!ready || !Number.isFinite(resolvedTo) || resolvedTo < intent.target.from) continue;
      await setCompletion(root, intent.id, resolvedTo, at);
    }
  }

  return {
    async tick(): Promise<void> {
      const at = Math.trunc(now());
      const [intentsInput, suppressions, completions, attempts] = await Promise.all([
        readStore(options.intents),
        readStore(options.suppressions),
        readStore(options.completions),
        readStore(options.attempts),
      ]);
      for (const [marketKey, until] of backoff) {
        if (at >= until) backoff.delete(marketKey);
      }

      const markets = marketsOf(registry);
      if (markets.size === 0) return;
      const prepared = await prepare(
        intentsOf(intentsInput),
        suppressions,
        completions,
        markets,
        at,
      );
      if (prepared.intents.length === 0) return;

      const work = await planWork({
        intents: [...prepared.intents],
        suppressions,
        completions,
        attempts,
        markets,
        now: at,
        coverage,
        symbolsOf: (intent) => prepared.symbols.get(intent.id) ?? intent.selector.symbols,
        ...(options.maxWindowMs === undefined ? {} : { maxWindowMs: options.maxWindowMs }),
      });

      const stopped = new Set<string>();
      let processed = 0;
      for (const item of work) {
        if (processed >= perTick) break;
        const marketKey = marketKeyOf(item.key.venue, item.key.marketType);
        if (stopped.has(marketKey)) continue;
        const until = backoff.get(marketKey);
        if (until !== undefined && at < until) continue;
        const driver = registry.get(item.key.venue, item.key.marketType);
        if (driver === undefined) {
          stopped.add(marketKey);
          continue;
        }
        // 先计数再执行：连续失败的窗口也必须吃掉配额，否则一个坏标的会把整轮卡住。
        processed += 1;
        await runItem(item, driver, at, marketKey, stopped);
      }

      await completeLatest(prepared.intents, markets, suppressions, at);
    },
  };
}

/** 注册表 → `venue:marketType` 的市场表。每 tick 重建，晚注册的驱动下一轮就在。 */
function marketsOf(registry: VenueRegistry): Map<string, Market> {
  const markets = new Map<string, Market>();
  for (const driver of registry.list()) {
    for (const marketType of driver.marketTypes) {
      markets.set(marketKeyOf(driver.id, marketType), marketOfDriver(marketDriverOf(driver), marketType));
    }
  }
  return markets;
}

/**
 * 把驱动折成市场层的入参。
 *
 * `VenueDriver` 还没声明 `MarketMeta`（Task 6 的遗留），但日历挂在驱动上时必须传进
 * 市场层：少了日历，`lastClosedBar` 会把有休市的市场当成 24x7。
 */
function marketDriverOf(driver: VenueDriver): MarketDriver {
  const meta = driver as VenueDriver & Partial<MarketMeta>;
  return {
    ...driver.bars,
    ...(meta.label === undefined ? {} : { label: meta.label }),
    ...(meta.timeframes === undefined ? {} : { timeframes: meta.timeframes }),
    ...(meta.calendar === undefined ? {} : { calendar: meta.calendar }),
  };
}

/** 该 Intent 的目标终点要不要市场时钟（range 用 `target.to`；已有 completion 的 latest 用冻结终点）。 */
function needsClock(intent: Intent, completions: CompletionsFile): boolean {
  if (intent.target.kind === 'follow') return true;
  if (intent.target.kind === 'latest') return completionOf(completions, intent.id) === undefined;
  return false;
}

/** 与 `planWork` 同一口径：follow 的 all/rank 每轮重解，其余用 Intent 自带的快照。 */
async function resolveSymbols(
  symbolsOf: (intent: Intent) => Promise<readonly string[]> | readonly string[],
  intent: Intent,
): Promise<readonly string[]> {
  const fresh = intent.target.kind === 'follow' && intent.selector.kind !== 'list';
  const symbols = fresh ? await symbolsOf(intent) : intent.selector.symbols;
  return [...new Set(symbols)];
}

/** 要取的条数（两端闭）。 */
function limitOf(from: number, to: number, tf: Timeframe): number {
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor((to - from) / TF_MS[tf]) + 1));
}

/** `classifyError` 自己抛错时按可重试处理：分类失败不该变成 tick 失败。 */
function classify(driver: VenueDriver, error: unknown): VenueErrorKind {
  try {
    return driver.bars.classifyError(error);
  } catch {
    return { kind: 'transient' };
  }
}

/** 该 Intent 最近一次 retry 的时刻；与 `work.ts` 同口径（没有 retry 时所有尝试都算数）。 */
function latestRetryOf(attempts: readonly AttemptEvent[], intentId: string): number {
  let latest = 0;
  for (const event of attempts) {
    if (event.type === 'retry' && event.intentId === intentId && event.at > latest) latest = event.at;
  }
  return latest;
}

async function readStore<T>(source: StoreSource<T>): Promise<T> {
  return typeof source === 'function' ? (source as () => T | Promise<T>)() : source;
}

function intentsOf(input: IntentsFile | readonly Intent[]): readonly Intent[] {
  return Array.isArray(input) ? input : (input as IntentsFile).intents;
}

/** 只用于告警文本：`seriesIdOf` 对坏路径段会抛，日志里不能再抛一次。 */
function nameOf(key: SeriesKey): string {
  return [key.venue, key.marketType, key.symbol, key.kind, key.tf].join(':');
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function codeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code !== '' ? code : undefined;
}
