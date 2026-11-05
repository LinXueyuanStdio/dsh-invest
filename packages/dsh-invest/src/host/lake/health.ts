/**
 * 市场运行时健康：只从**已落盘的事实**算，不持有内存状态。
 *
 * 旧 syncer（`sync.ts`）下线后，`/lake/markets` 与 `/lake/status` 的 health 不能再读
 * 一份内存里的同步器状态。这里用调度器**写下的事实**重算同一组字段：
 *
 * - `state` 来自「这个市场还有没有活、最近一次取数是成功还是错误」；
 *   旧口径的 `readOnly` 仍然由写锁决定（调用方传进来）。
 * - `pendingJobs` 的单位随之下线而变：旧 syncer 的队列里是 work item，现在没有队列，
 *   改成「这个市场还有几条 Intent 没暂停、没完成」。界面文案是「待处理 N」，
 *   两种口径都读得通。
 * - `rateLimitedUntil` 恒 `null`：调度器的退避只在自己的进程内存里，没有落盘真源。
 *   编一个数比承认「不知道」更糟 —— 那条退避到点后自己就消失了。
 *
 * @module dsh-invest/host/lake/health
 */

import type { AttemptEvent } from './attempts.ts';
import type { CompletionsFile } from './completions.ts';
import type { IntentsFile } from './intents.ts';
import { lastClosedBar, type Market } from './market.ts';
import { parseSeriesId } from './paths.ts';
import type { SuppressionsFile } from './suppressions.ts';

/** 与旧 `SyncStatus['state']` 同一取值集合（客户端只认这几个）。 */
export type MarketState = 'idle' | 'backfilling' | 'live' | 'paused' | 'error';

/** 一个市场的运行时健康。 */
export interface MarketHealth {
  readonly state: MarketState;
  readonly readOnly: boolean;
  readonly lastClosedBar: number | null;
  readonly lagMs: number | null;
  readonly pendingJobs: number;
  readonly rateLimitedUntil: number | null;
  readonly lastError: string | null;
}

/** 算健康所需的事实（一次读齐，避免每个市场各读一遍大文件）。 */
export interface HealthFacts {
  readonly intents: IntentsFile;
  readonly suppressions: SuppressionsFile;
  readonly completions: CompletionsFile;
  readonly attempts: readonly AttemptEvent[];
  readonly readOnly: boolean;
  readonly now: number;
}

/** 最近一次错误在多久内仍然算「错误」（之后按新一轮取数的结果重新判）。 */
const ERROR_WINDOW_MS = 10 * 60_000;

interface MarketRef {
  readonly venue: string;
  readonly marketType: string;
  readonly market?: Market;
}

/**
 * 一个市场的健康快照。
 * @param facts - 已读齐的事实。
 * @param ref - 市场身份与能力（没有能力也算，只是 `lastClosedBar` 为 `null`）。
 * @returns health 各字段。
 */
export function healthOfMarket(facts: HealthFacts, ref: MarketRef): MarketHealth {
  const intents = facts.intents.intents.filter(
    (intent) => intent.venue === ref.venue && intent.marketType === ref.marketType,
  );
  const paused = new Set(
    facts.suppressions.items
      .filter((item) => item.scope.kind === 'intent')
      .map((item) => (item.scope as { readonly intentId: string }).intentId),
  );
  const active = intents.filter((intent) => !paused.has(intent.id));
  const pendingJobs = active.filter((intent) => facts.completions.items[intent.id] === undefined).length;
  const lastError = latestErrorOf(facts.attempts, ref);
  const recentlyFailed = lastError !== undefined && lastError.at >= facts.now - ERROR_WINDOW_MS;

  let state: MarketState;
  if (recentlyFailed) state = 'error';
  else if (intents.length > 0 && active.length === 0) state = 'paused';
  else if (active.some((intent) => intent.target.kind === 'follow')) state = 'live';
  else if (pendingJobs > 0) state = 'backfilling';
  else state = 'idle';

  const lastClosed = lastClosedBarOf(ref.market, facts.now);
  return {
    state,
    readOnly: facts.readOnly,
    lastClosedBar: lastClosed,
    lagMs: lastClosed === null ? null : facts.now - lastClosed,
    pendingJobs,
    rateLimitedUntil: null,
    lastError: lastError?.code ?? null,
  };
}

/** 一次算完一组市场；键是 `venue:marketType`（与调度器的 marketKey 同口径）。 */
export function healthMap(
  facts: HealthFacts,
  refs: readonly MarketRef[],
): Map<string, MarketHealth> {
  const map = new Map<string, MarketHealth>();
  for (const ref of refs) map.set(`${ref.venue}:${ref.marketType}`, healthOfMarket(facts, ref));
  return map;
}

interface ErrorEvent {
  readonly at: number;
  readonly code?: string;
}

/**
 * 这个市场最近一次取数是不是错误。
 *
 * 按**序列**取最后一条事件再判：同一市场里 A 序列失败、B 序列成功，不能让 A 的旧错误
 * 一直挂在这个市场头上。只有「最后一条就是 error」的序列才算。
 */
function latestErrorOf(attempts: readonly AttemptEvent[], ref: MarketRef): ErrorEvent | undefined {
  const latest = new Map<string, { at: number; outcome: string; code?: string }>();
  for (const event of attempts) {
    if (event.type !== 'attempt') continue;
    let venue: string;
    let marketType: string;
    try {
      const key = parseSeriesId(event.seriesId);
      venue = key.venue;
      marketType = key.marketType;
    } catch {
      continue;
    }
    if (venue !== ref.venue || marketType !== ref.marketType) continue;
    const previous = latest.get(event.seriesId);
    if (previous === undefined || event.at >= previous.at) {
      latest.set(event.seriesId, {
        at: event.at,
        outcome: event.outcome,
        ...(event.code === undefined ? {} : { code: event.code }),
      });
    }
  }
  let worst: ErrorEvent | undefined;
  for (const event of latest.values()) {
    if (event.outcome !== 'error') continue;
    if (worst === undefined || event.at > worst.at) {
      worst = { at: event.at, ...(event.code === undefined ? {} : { code: event.code }) };
    }
  }
  return worst;
}

/**
 * 市场所有周期里**最早**的那根已收盘 bar（与调度器「latest 完成从严」同口径）。
 *
 * `lastClosedBar` 对「session 装不下这个 tf」会抛；这里逐个 try，全不行就如实 `null`。
 */
function lastClosedBarOf(market: Market | undefined, now: number): number | null {
  if (market === undefined) return null;
  let earliest: number | undefined;
  for (const tf of market.timeframes) {
    try {
      const at = lastClosedBar(market, tf, now);
      if (earliest === undefined || at < earliest) earliest = at;
    } catch {
      // 这个周期算不出来：跳过，不让一个周期把整行打成 null。
    }
  }
  return earliest ?? null;
}
