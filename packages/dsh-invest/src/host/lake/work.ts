/**
 * Work 规划器：从 Intent × 覆盖 × 尝试 × 暂停派生本轮要下载的窗口。
 *
 * 纯派生，不落盘、不取任何序列锁。`coverage` 是注入的回调而不是这里直接调
 * `resolveCoverage`：后者会取**不可重入**的序列锁，调用方必须自己保证它在锁外解析
 * （见 `coverage.ts` 的 NEVER CALL WHILE HOLDING THE SERIES LOCK）。
 *
 * 四处刻意的取舍：
 *
 * 1. **市场按标的代码查**。spec §3 的 `Intent` 没有 `venue` / `marketType` 字段，
 *    序列的市场只能由标的决定，所以 `deps.markets` 的键是**标的代码**（不是
 *    `venue:marketType`）。同名代码跨市场（binance spot 与 usdm 都有 BTCUSDT）时，
 *    调用方必须先按 Intent 所属市场把这张表过滤好，否则会拿错日历算 `lastClosedBar`。
 *    Intent 补上市场字段之前，这是本模块无法自行消除的歧义。
 * 2. **`targetEnd` 多一个 `tf`**。latest/follow 的终点是「该 tf 的最后一根已收盘
 *    bar」，一个 Intent 可以带多个 tf，它们不可能共用一个终点。计划里的四参签名
 *    少了这个参数，补成第五参 —— 四参调用无法对混合 tf 给出正确答案。
 * 3. **fatal 的开放上界只裁不减**。`blockedWindows` 对致命错误返回
 *    `[from, MAX_SAFE_INTEGER]`，这里先 `clipSegments` 到 `[from, targetEnd]` 再做
 *    区间减法；全程不做 `to + 1` / `to + tfMs`，MAX_SAFE_INTEGER 上不会溢出。
 * 4. **输出 newest first**。同一个 `to` 再按 `from`、`seriesId`、`intentId` 排，保证
 *    同一份事实每次得到同一顺序（调度器的权重桶依赖它做稳定排序）。
 *
 * @module dsh-invest/host/lake/work
 */

import { blockedWindows, type AttemptEvent } from './attempts.ts';
import { completionOf, type Completion, type CompletionsFile } from './completions.ts';
import type { CoverageSegment } from './coverage.ts';
import type { Intent, IntentsFile } from './intents.ts';
import { lastClosedBar, type Market } from './market.ts';
import { seriesIdOf } from './paths.ts';
import { clipSegments, subtractSegments, type Segment } from './segments.ts';
import { isSuppressed, type SuppressionsFile } from './suppressions.ts';
import type { SeriesKey, Timeframe } from './types.ts';

/** 一段待下载的窗口（两端闭，`[from, to]` 就是请求区间）。 */
export interface WorkItem {
  readonly intentId: string;
  readonly key: SeriesKey;
  readonly from: number;
  readonly to: number;
}

/**
 * Intent 来源：既接受条目数组，也接受 IntentsFile 形状。
 *
 * 调用点手里拿到的常常是 `readIntents()` 的文件；规划器不需要强制它们先摊开。
 */
export type IntentsInput = readonly Intent[] | Pick<IntentsFile, 'intents'>;

/** 规划一轮所需的全部事实与端口。 */
export interface PlanWorkDeps {
  readonly intents: IntentsInput;
  readonly suppressions: SuppressionsFile;
  readonly completions: CompletionsFile;
  readonly attempts: readonly AttemptEvent[];
  /** 标的代码 → 市场（键的口径见模块注释第 1 条）。 */
  readonly markets: ReadonlyMap<string, Market>;
  readonly now: number;
  /** 覆盖解析；必须在锁外调用（见模块注释）。区间两端闭。 */
  readonly coverage: (
    key: SeriesKey,
    range: { from: number; to: number },
  ) => Promise<readonly CoverageSegment[]>;
  /**
   * follow 的 `all` / `rank` 每轮重新解析 selector。
   *
   * once（range/latest）与 follow 的 `list` 不调用它：前者用创建时的冻结快照，
   * 后者本来就是显式清单。
   */
  readonly symbolsOf: (intent: Intent) => Promise<readonly string[]> | readonly string[];
  /** 单个窗口的上限；缺省 90 天。 */
  readonly maxWindowMs?: number;
}

const DAY = 86_400_000;
const DEFAULT_MAX_WINDOW_MS = 90 * DAY;

/**
 * 一个 Intent 的目标终点（两端闭区间的 `to`）。
 *
 * range 用 `target.to`；latest 优先用冻结的 `completion.resolvedTo`，没有才追到
 * 现在；follow 永远追到现在。latest/follow 的终点按 **tf** 各算一次。
 */
export function targetEnd(
  intent: Intent,
  market: Market,
  completion: Completion | undefined,
  now: number,
  tf: Timeframe,
): number {
  const target = intent.target;
  if (target.kind === 'range') return target.to;
  if (target.kind === 'latest' && completion !== undefined) return completion.resolvedTo;
  return lastClosedBar(market, tf, now);
}

/** 产出一轮 work：只含 `missing`，减掉暂停与不可用窗口，切窗后 newest first。 */
export async function planWork(deps: PlanWorkDeps): Promise<WorkItem[]> {
  const maxWindowMs = deps.maxWindowMs ?? DEFAULT_MAX_WINDOW_MS;
  if (!Number.isFinite(maxWindowMs) || maxWindowMs <= 0) {
    throw new TypeError('lake: maxWindowMs 必须是正有限数');
  }
  const intents = isIntentsFile(deps.intents) ? deps.intents.intents : deps.intents;
  const planned: { readonly item: WorkItem; readonly seriesId: string }[] = [];
  const seen = new Set<string>();

  for (const current of intents) {
    // Intent 级暂停最先判：既不必解析 selector，也不必为它的序列查覆盖。
    if (isSuppressed(deps.suppressions, { intentId: current.id })) continue;
    const completion = completionOf(deps.completions, current.id);
    const sinceRetry = latestRetryOf(deps.attempts, current.id);
    const symbols = await resolveSymbols(current, deps.symbolsOf);

    for (const symbol of symbols) {
      const market = deps.markets.get(symbol);
      if (market === undefined) continue;
      for (const kind of current.kinds) {
        for (const tf of current.tfs) {
          const key: SeriesKey = { venue: market.venue, marketType: market.marketType, symbol, kind, tf };
          const seriesId = seriesIdOf(key);
          // symbol 作用域要求把 venue/marketType/symbol 一起传进来，只给 seriesId 不命中。
          if (isSuppressed(deps.suppressions, {
            intentId: current.id,
            seriesId,
            venue: key.venue,
            marketType: key.marketType,
            symbol,
          })) continue;

          const from = current.target.from;
          const to = targetEnd(current, market, completion, deps.now, tf);
          if (to < from) continue;

          const missing = missingSegments(await deps.coverage(key, { from, to }), { from, to });
          if (missing.length === 0) continue;

          const blocked = clipSegments(
            blockedWindows(deps.attempts, seriesId, sinceRetry),
            { from, to },
          );
          for (const segment of subtractSegments(missing, blocked)) {
            for (const [windowFrom, windowTo] of splitWindows(segment, maxWindowMs)) {
              const item: WorkItem = { intentId: current.id, key, from: windowFrom, to: windowTo };
              const dedupeKey = JSON.stringify([current.id, seriesId, item.from, item.to]);
              if (seen.has(dedupeKey)) continue;
              seen.add(dedupeKey);
              planned.push({ item, seriesId });
            }
          }
        }
      }
    }
  }

  planned.sort((left, right) =>
    right.item.to - left.item.to
    || right.item.from - left.item.from
    || compareText(left.seriesId, right.seriesId)
    || compareText(left.item.intentId, right.item.intentId));
  return planned.map(({ item }) => item);
}

/**
 * 解析要排的标的：once 用冻结快照，follow 的 all/rank 重新解析，follow 的 list 用清单。
 *
 * 重复代码在这里就去掉：同一条标的不该让覆盖被查两遍（去重键还会再兜一次底）。
 */
async function resolveSymbols(
  intent: Intent,
  symbolsOf: PlanWorkDeps['symbolsOf'],
): Promise<readonly string[]> {
  const fresh = intent.target.kind === 'follow' && intent.selector.kind !== 'list';
  const symbols = fresh ? await symbolsOf(intent) : intent.selector.symbols;
  return [...new Set(symbols)];
}

/** 只取 `missing` 段并裁到查询区间；覆盖回调越界或给出反向段都不该变成 work。 */
function missingSegments(
  segments: readonly CoverageSegment[],
  range: { from: number; to: number },
): Segment[] {
  return clipSegments(
    segments
      .filter((segment) => segment.status === 'missing')
      .map((segment): Segment => [segment.from, segment.to]),
    range,
  );
}

/** 从旧到新给定的一段，从 `to` 往 `from` 方向切成 ≤ `maxWindowMs` 的窗口。 */
function* splitWindows(segment: Segment, maxWindowMs: number): Generator<Segment> {
  const [from, to] = segment;
  let cursor = to;
  while (cursor >= from) {
    const start = Math.max(from, cursor - maxWindowMs);
    yield [start, cursor];
    if (start === from) return;
    cursor = start - 1;
  }
}

/** 该 Intent 最近一次 retry 的时刻；没有 retry 返回 0（所有尝试都算数）。 */
function latestRetryOf(attempts: readonly AttemptEvent[], intentId: string): number {
  let latest = 0;
  for (const event of attempts) {
    if (event.type === 'retry' && event.intentId === intentId && event.at > latest) latest = event.at;
  }
  return latest;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** `Array.isArray` 对 `readonly Intent[]` 不收敛，用显式谓词把文件形状分出来。 */
function isIntentsFile(intents: IntentsInput): intents is Pick<IntentsFile, 'intents'> {
  return !Array.isArray(intents);
}
