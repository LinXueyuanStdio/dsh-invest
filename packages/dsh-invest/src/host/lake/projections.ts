/**
 * 下载任务的纯投影：`SeriesView` / `IntentView` / `TaskView` 的 wire 形状与状态规则。
 *
 * 三类事实分开：Intent 是**命令**（只创建/删除，见 `intents.ts`），覆盖与尝试是**事实**，
 * 而 `state` 只是从这些事实算出来的**投影**。这里没有 IO、不写盘、不取锁；`now` 由调用方
 * 给，市场由调用方查，所以同一份事实永远得到同一个视图 —— 路由（Task 12/13）与测试都
 * 依赖这一点。
 *
 * ### 状态优先级（一处定义，{@link projectIntent}）
 *
 * ```
 * paused > blocked(venue-unavailable) > blocked(indexing) > blocked(unsupported)
 *        > failed > running > queued > live/done
 * ```
 *
 * 排序理由：
 * - **paused 最先**：用户明确按了暂停，它压过「市场没了」「索引坏了」这些诊断。
 * - **venue-unavailable 第二**：没有市场就连目标终点都算不出来，其余判断都不可靠。
 * - **indexing 第三**：`unknown` 段是「不知道」，越过它宣布 unsupported/done 都是编造的；
 *   索引补齐后 unsupported 才会浮现（顺序与计划里列出的一致）。
 * - **unsupported 第四**：市场的能力不支持所请求的 kind/tf（或时钟算不出该 tf），
 *   调度器会裁掉它（`scheduler.ts` 的 `prepare`），被裁过的 Intent 永远不写完成。
 * - **failed 第五**：所有目标序列都被 fatal / empty×3 挡死，没有可重取的窗口。
 * - **queued 在 running 之后**：一条序列事实都没有时说「在跑」是假的；但它也不该盖住
 *   上面的诊断。
 * - **live/done 最后**：覆盖已经追平（follow 是 live，once 是 done）。
 *
 * ### 两处为投影补的事实
 *
 * - `projectIntent` 的入参**没有 attempts**（保持纯函数的形状：事实由调用方解析）。
 *   但「全部序列 unavailable → failed」与 `degraded` 需要每序列的可用性，所以
 *   {@link SeriesView.unavailable} 由读接口从 attempts 判定后填进来（fatal 或 empty×3
 *   挡住整个目标窗口），投影只读它、不重算。
 * - `market` 是**可选**的：注册表里没有该市场就是「未注册 / 未启用」，两者在数据上
 *   是同一件事（被禁用的驱动不会出现在注册表里），所以一个检查同时覆盖。
 *
 * ### 计数口径
 *
 * - `seriesTotal` 是**请求全集**（symbol × kind × tf），包含市场不支持的组合 —— 用户请求
 *   了它们，进度就不该因为裁剪而虚高到 100%。
 * - `coveragePct` 是各序列进度的**算术平均**（0..100 取整），与前端任务卡的口径一致。
 * - `degraded` 是 `unavailable` 的序列数，**任何状态都带上**，不允许被 done/running 盖掉。
 * - 这里**不含**任何 rate / ETA / backoff：那些是 `/lake/markets` 的 health 事实，
 *   投影只回答「现在是什么状态」。
 *
 * @module dsh-invest/host/lake/projections
 */

import type { Completion } from './completions.ts';
import type { CoverageSegment } from './coverage.ts';
import type { Intent, Selector, Target } from './intents.ts';
import { lastClosedBar, type Market } from './market.ts';
import { seriesIdOf } from './paths.ts';
import { isSuppressed, type SuppressionsFile } from './suppressions.ts';
import { DATA_KINDS, TIMEFRAMES, type DataKind, type Timeframe } from './types.ts';

/** Intent 的投影状态。 */
export type IntentState = 'queued' | 'running' | 'paused' | 'blocked' | 'failed' | 'done' | 'live';

/** `blocked` 的原因（只有订单/范围类问题才用 `blocked`，失败用 `failed`）。 */
export type BlockedReason = 'venue-unavailable' | 'indexing' | 'unsupported';

/**
 * 一条「谁要这条序列」的引用。
 *
 * `to` 为 `null` 表示开放终点（`latest` / `follow` 追到最新），与 spec §7.3 一致。
 */
export interface SeriesWant {
  readonly intentId: string;
  readonly from: number;
  readonly to: number | null;
  readonly target: Target['kind'];
}

/**
 * 一条序列的 wire 视图：每个 `(symbol, kind, tf)` 一行。
 *
 * `segments` 来自 `resolveCoverage`（已裁到该行的可见区间），`wantedBy` 来自 Intent
 * （once 用冻结快照，follow 用实时 selector）。`firstTs` / `lastTs` 缺席表示还没有任何数据。
 */
export interface SeriesView {
  readonly seriesId: string;
  readonly venue: string;
  readonly marketType: string;
  readonly symbol: string;
  readonly kind: DataKind;
  readonly tf: Timeframe;
  readonly firstTs?: number;
  readonly lastTs?: number;
  readonly parts: number;
  readonly tailRows: number;
  readonly bytes: number;
  readonly segments: readonly CoverageSegment[];
  readonly wantedBy: readonly SeriesWant[];
  /**
   * 该序列的目标窗口已被挡死（fatal，或 empty 连续 3 次）。
   *
   * 由读接口从 attempts（`blockedWindows`）判定；投影据此判 `failed` 与 `degraded`。
   * 没有这一位，纯投影就只能靠 attempts 才能回答「全部序列都下不动了吗」。
   */
  readonly unavailable?: boolean;
}

/** 一条 Intent 的 wire 视图。 */
export interface IntentView {
  readonly id: string;
  readonly venue: string;
  readonly marketType: string;
  readonly target: Target;
  readonly selector: Selector;
  readonly kinds: readonly DataKind[];
  readonly tfs: readonly Timeframe[];
  readonly createdAt: number;
  readonly state: IntentState;
  readonly reason?: BlockedReason;
  readonly degraded: number;
  readonly seriesTotal: number;
  readonly seriesDone: number;
  readonly coveragePct: number;
  /** 只有 `latest` 追平并冻结过终点时才有。 */
  readonly resolvedTo?: number;
}

/**
 * 一个标的的任务卡（wire 视图）：由同一 `(venue, marketType, symbol)` 下的 Intent 聚合。
 *
 * `to` 是**已知终点**的上界：`range` 取 `target.to`，`latest` 优先取冻结的 `resolvedTo`，
 * 开放终点（`latest` 未完成 / `follow`）用该组已知的最新数据时间兜底 —— 它不是调度目标，
 * 只是一个能画出来的事实。
 */
export interface TaskView {
  readonly taskId: string;
  readonly venue: string;
  readonly marketType: string;
  readonly symbol: string;
  readonly state: IntentState;
  readonly reason?: BlockedReason;
  readonly intentIds: readonly string[];
  readonly kinds: readonly DataKind[];
  readonly tfs: readonly Timeframe[];
  readonly from: number;
  readonly to: number;
  readonly seriesTotal: number;
  readonly seriesDone: number;
  readonly coveragePct: number;
}

/** {@link projectIntent} 的入参：全是事实，没有任何端口。 */
export interface ProjectIntentArgs {
  readonly intent: Intent;
  /** 该 Intent 目标集合里的序列行（多给的行会被忽略）。 */
  readonly series: readonly SeriesView[];
  /** 缺失 / 未启用时传 `undefined`。 */
  readonly market?: Market;
  readonly suppressions: SuppressionsFile;
  readonly completion?: Completion;
  readonly now: number;
}

/** {@link projectTasks} 的入参。 */
export interface ProjectTasksArgs {
  readonly intents: readonly IntentView[];
  readonly series: readonly SeriesView[];
}

/** 任务聚合的状态优先级（小的先赢）。`queued` 夹在 running 与 live 之间：有事实才算追平。 */
const STATE_RANK: Readonly<Record<IntentState, number>> = {
  paused: 0,
  blocked: 1,
  failed: 2,
  running: 3,
  queued: 4,
  live: 5,
  done: 6,
};

/** `blocked` 内部的原因优先级（小的先赢）。 */
const BLOCKED_REASON_RANK: Readonly<Record<BlockedReason, number>> = {
  'venue-unavailable': 0,
  indexing: 1,
  unsupported: 2,
};

/**
 * 投影一条 Intent。
 *
 * @throws TypeError `now` 不是有限数（调用方的 bug，不能折成 `unsupported`）。
 */
export function projectIntent(args: ProjectIntentArgs): IntentView {
  const { intent, series, market, suppressions, completion, now } = args;
  if (!Number.isFinite(now)) throw new TypeError('lake: now 必须是有限数');

  const symbols = targetSymbolsOf(intent, series);
  const rows = indexRows(intent, series);
  const { specs, unsupported } = targetSpecs(intent, symbols, rows, market, completion, now);

  // 三种暂停粒度取逻辑或（`suppressions.ts` 的口径）：一次把 query 的字段给全，
  // 同一条序列上命中的是 intent / symbol / series 哪一级都不影响「暂停了」这个结论。
  const paused = isSuppressed(suppressions, { intentId: intent.id })
    || specs.some((spec) => isSuppressed(suppressions, {
      intentId: intent.id,
      venue: intent.venue,
      marketType: intent.marketType,
      symbol: spec.symbol,
      ...(spec.seriesId === undefined ? {} : { seriesId: spec.seriesId }),
    }));

  const seriesTotal = specs.length;
  const seriesDone = specs.filter((spec) => spec.done).length;
  const degraded = specs.filter((spec) => spec.unavailable).length;
  const coveragePct = seriesTotal === 0
    ? 0
    : Math.round((specs.reduce((sum, spec) => sum + spec.progress, 0) / seriesTotal) * 100);

  const hasUnknown = specs.some((spec) => spec.unknown);
  const unindexed = specs.some((spec) => spec.unindexed);
  const allUnavailable = seriesTotal > 0 && specs.every((spec) => spec.unavailable);
  const anyFacts = specs.some((spec) => spec.hasFacts);
  const allDone = seriesTotal > 0 && seriesDone === seriesTotal;

  let state: IntentState;
  let reason: BlockedReason | undefined;
  if (paused) {
    state = 'paused';
  } else if (market === undefined) {
    state = 'blocked';
    reason = 'venue-unavailable';
  } else if (hasUnknown || unindexed) {
    state = 'blocked';
    reason = 'indexing';
  } else if (unsupported) {
    state = 'blocked';
    reason = 'unsupported';
  } else if (allUnavailable) {
    state = 'failed';
  } else if (!anyFacts) {
    state = 'queued';
  } else if (allDone) {
    state = intent.target.kind === 'follow' ? 'live' : 'done';
  } else {
    state = 'running';
  }

  return {
    id: intent.id,
    venue: intent.venue,
    marketType: intent.marketType,
    target: copyTarget(intent.target),
    selector: copySelector(intent.selector),
    kinds: [...intent.kinds],
    tfs: [...intent.tfs],
    createdAt: intent.createdAt,
    state,
    ...(reason === undefined ? {} : { reason }),
    degraded,
    seriesTotal,
    seriesDone,
    coveragePct,
    ...(completion === undefined ? {} : { resolvedTo: completion.resolvedTo }),
  };
}

/**
 * 把 Intent 聚合成「一标的一张卡」。
 *
 * 成员来源有两处，缺一不可：
 * - Intent 自带的 selector 快照（`list` 的清单、once 的冻结快照）；
 * - 序列行的 `wantedBy`（follow 的 `all` / `rank` 每轮重解，快照可能已经过期甚至为空）。
 *
 * 输出按 `(venue, marketType, symbol)` 排序，`intentIds` 按 `createdAt` 升序 —— 同一份
 * 事实每次得到同一张列表，组件不必再做二次排序。没有 Intent 认领的孤儿序列不产生卡片。
 */
export function projectTasks(args: ProjectTasksArgs): TaskView[] {
  const { intents, series } = args;
  const byId = new Map<string, IntentView>();
  for (const intent of intents) {
    if (!byId.has(intent.id)) byId.set(intent.id, intent);
  }

  const groups = new Map<string, TaskGroup>();
  const groupOf = (venue: string, marketType: string, symbol: string): TaskGroup => {
    const taskId = taskIdOf(venue, marketType, symbol);
    const existing = groups.get(taskId);
    if (existing !== undefined) return existing;
    const created: TaskGroup = { venue, marketType, symbol, intents: [], rows: new Map() };
    groups.set(taskId, created);
    return created;
  };

  for (const intent of intents) {
    for (const symbol of new Set(intent.selector.symbols)) {
      addIntent(groupOf(intent.venue, intent.marketType, symbol), intent);
    }
  }

  for (const row of series) {
    const group = groupOf(row.venue, row.marketType, row.symbol);
    const key = kindTfKey(row.kind, row.tf);
    // 同一条序列给了两次是调用方的 bug；视图取第一条，仍然确定。
    if (!group.rows.has(key)) group.rows.set(key, row);
    for (const want of row.wantedBy) {
      const intent = byId.get(want.intentId);
      if (intent === undefined) continue;
      // 同名标的在别的市场不是同一条序列：wantedBy 只在同市场成立；kind/tf 同理。
      if (intent.venue !== row.venue || intent.marketType !== row.marketType) continue;
      if (!intent.kinds.includes(row.kind) || !intent.tfs.includes(row.tf)) continue;
      addIntent(group, intent);
    }
  }

  const tasks: TaskView[] = [];
  for (const group of groups.values()) {
    if (group.intents.length === 0) continue;
    tasks.push(taskOf(group));
  }
  return tasks.sort((left, right) =>
    compareText(left.venue, right.venue)
    || compareText(left.marketType, right.marketType)
    || compareText(left.symbol, right.symbol));
}

/** 一个任务组：同一 `(venue, marketType, symbol)` 下的 Intent 与序列行。 */
interface TaskGroup {
  readonly venue: string;
  readonly marketType: string;
  readonly symbol: string;
  readonly intents: IntentView[];
  /** `kind:tf` 的规范键 → 该序列行。 */
  readonly rows: Map<string, SeriesView>;
}

/** 一条目标序列的判定结果；`supported === false` 表示市场裁掉了它。 */
interface TargetSpec {
  readonly symbol: string;
  readonly kind: DataKind;
  readonly tf: Timeframe;
  /** 可移植路径段才能构出 id；构不出时 series 级暂停匹配不到它（它也下不了）。 */
  readonly seriesId?: string;
  readonly hasFacts: boolean;
  readonly supported: boolean;
  /** 0..1。 */
  readonly progress: number;
  readonly done: boolean;
  readonly unknown: boolean;
  readonly unindexed: boolean;
  readonly unavailable: boolean;
}

interface TargetSpecs {
  readonly specs: readonly TargetSpec[];
  /** 市场存在、但裁掉了请求的一部分（capability 或时钟）。 */
  readonly unsupported: boolean;
}

/**
 * 展开目标序列并逐条判定。
 *
 * 先看市场：没有市场时只展开（`seriesTotal` 仍报请求全集），不做任何覆盖判断。
 * 能力过滤与时钟过滤必须与 `scheduler.ts` 的 `prepare` 同口径 —— 那边裁掉的，
 * 这里就要说 `unsupported`，否则用户会看到一条永远追不平却一直 `running` 的 Intent。
 */
function targetSpecs(
  intent: Intent,
  symbols: readonly string[],
  rows: ReadonlyMap<string, SeriesView>,
  market: Market | undefined,
  completion: Completion | undefined,
  now: number,
): TargetSpecs {
  const specs: TargetSpec[] = [];
  let unsupported = false;

  for (const symbol of symbols) {
    for (const kind of intent.kinds) {
      for (const tf of intent.tfs) {
        const row = rows.get(seriesKeyOf(symbol, kind, tf));
        const hasFacts = row !== undefined && seriesHasFacts(row);
        const unavailable = row?.unavailable === true;
        const seriesId = seriesIdIfPortable(intent, symbol, kind, tf);
        const base = {
          symbol,
          kind,
          tf,
          hasFacts,
          unavailable,
          ...(seriesId === undefined ? {} : { seriesId }),
        };
        const unsupportedSpec: TargetSpec = {
          ...base,
          supported: false,
          progress: 0,
          done: false,
          unknown: false,
          unindexed: false,
        };

        if (market === undefined) {
          specs.push(unsupportedSpec);
          continue;
        }
        if (!market.kinds.includes(kind) || !market.timeframes.includes(tf)) {
          unsupported = true;
          specs.push(unsupportedSpec);
          continue;
        }
        const to = targetEndOf(intent, market, completion, now, tf);
        if (to === undefined) {
          unsupported = true;
          specs.push(unsupportedSpec);
          continue;
        }

        const from = intent.target.from;
        if (to < from) {
          // 空 / 反向区间：没有可下的窗口，覆盖按完成算；一条事实都没有时上层仍报 queued。
          specs.push({
            ...base,
            supported: true,
            progress: 1,
            done: !unavailable,
            unknown: false,
            unindexed: false,
          });
          continue;
        }
        if (row === undefined || !hasFacts) {
          // 还没有任何数据事实：不是「索引缺失」，只是还没下过。
          specs.push({ ...base, supported: true, progress: 0, done: false, unknown: false, unindexed: false });
          continue;
        }
        if (row.segments.length === 0) {
          // 有数据但没有覆盖索引：任何 missing / done 的判断都是编的。
          specs.push({ ...base, supported: true, progress: 0, done: false, unknown: false, unindexed: true });
          continue;
        }

        const summary = summarizeCoverage(row.segments, { from, to });
        specs.push({
          ...base,
          supported: true,
          progress: summary.progress,
          done: !summary.unknown && !summary.missing && !unavailable && summary.progress >= 1,
          unknown: summary.unknown,
          unindexed: false,
        });
      }
    }
  }

  return { specs, unsupported };
}

/** 一次覆盖判定的摘要。 */
interface CoverageSummary {
  /** 0..1，已覆盖（含 verified-empty / closed）的时长占比。 */
  readonly progress: number;
  readonly unknown: boolean;
  readonly missing: boolean;
}

/**
 * 把 `resolveCoverage` 的段裁到目标区间再摘要。
 *
 * 段是闭区间，两条相接的段会共享端点；按时长求和不会重复计这一段（`to - from` 会
 *  telescopes 成区间长度）。单点区间（`from === to`）长度为 0，只看该点有没有 missing /
 * unknown。
 */
function summarizeCoverage(
  segments: readonly CoverageSegment[],
  range: { readonly from: number; readonly to: number },
): CoverageSummary {
  const span = range.to - range.from;
  let progressMs = 0;
  let unknown = false;
  let missing = false;
  for (const segment of segments) {
    const from = Math.max(segment.from, range.from);
    const to = Math.min(segment.to, range.to);
    if (from > to) continue;
    if (segment.status === 'unknown') unknown = true;
    else if (segment.status === 'missing') missing = true;
    else if (isCoveredStatus(segment.status)) progressMs += to - from;
  }
  const progress = span <= 0
    ? (unknown || missing ? 0 : 1)
    : Math.min(1, Math.max(0, progressMs / span));
  return { progress, unknown, missing };
}

/**
 * 目标终点，与 `work.ts` 的 `targetEnd` / `scheduler.ts` 的 `needsClock` 同口径：
 * `range` 用 `target.to`；`latest` 优先用冻结的 `resolvedTo`；其余（`follow` 与未完成的
 * `latest`）按 tf 各算一次 `lastClosedBar`。
 *
 * @returns `undefined` 表示市场时钟算不出该 tf（调度器会裁掉它）。
 */
function targetEndOf(
  intent: Intent,
  market: Market,
  completion: Completion | undefined,
  now: number,
  tf: Timeframe,
): number | undefined {
  const target = intent.target;
  if (target.kind === 'range') return target.to;
  if (target.kind === 'latest' && completion !== undefined) return completion.resolvedTo;
  try {
    return lastClosedBar(market, tf, now);
  } catch {
    // `lastClosedBar` 对「session 装不下这个 tf」「一年内没有已收盘 bar」都会抛；
    // `prepare` 把它们裁掉，这里只能给出同一个答案（见模块注释）。
    return undefined;
  }
}

/**
 * 目标标的：Intent 自带的 selector 快照 + 序列行 `wantedBy` 里的补充。
 *
 * follow 的 `all` / `rank` 每轮重新解析 selector，Intent 里那份快照可能还是创建时的空集
 * （或已过期）；读接口按实时 selector 展开的行带着 `wantedBy`，是更鲜的事实。
 */
function targetSymbolsOf(intent: Intent, series: readonly SeriesView[]): string[] {
  const symbols: string[] = [];
  const seen = new Set<string>();
  const add = (symbol: string): void => {
    if (seen.has(symbol)) return;
    seen.add(symbol);
    symbols.push(symbol);
  };
  for (const symbol of intent.selector.symbols) add(symbol);
  for (const row of series) {
    if (row.venue !== intent.venue || row.marketType !== intent.marketType) continue;
    // 只认该 Intent 真请求过的 kind/tf：另一条序列顺手带上的 wantedBy 不该扩张目标集合。
    if (!intent.kinds.includes(row.kind) || !intent.tfs.includes(row.tf)) continue;
    if (!row.wantedBy.some((want) => want.intentId === intent.id)) continue;
    add(row.symbol);
  }
  return symbols;
}

/** 只收该 Intent 目标集合里、且属于它自己市场的行；`(symbol, kind, tf)` 重复时取第一条。 */
function indexRows(intent: Intent, series: readonly SeriesView[]): Map<string, SeriesView> {
  const rows = new Map<string, SeriesView>();
  for (const row of series) {
    if (row.venue !== intent.venue || row.marketType !== intent.marketType) continue;
    if (!intent.kinds.includes(row.kind) || !intent.tfs.includes(row.tf)) continue;
    const key = seriesKeyOf(row.symbol, row.kind, row.tf);
    if (!rows.has(key)) rows.set(key, row);
  }
  return rows;
}

/** 序列键：`JSON.stringify` 而不是分隔符拼接（标的可能含分隔符，见 suppressions 的 scopeKey）。 */
function seriesKeyOf(symbol: string, kind: DataKind, tf: Timeframe): string {
  return JSON.stringify([symbol, kind, tf]);
}

/** 任务组的序列键：组已经限定 symbol，只剩 `(kind, tf)`。 */
function kindTfKey(kind: DataKind, tf: Timeframe): string {
  return JSON.stringify([kind, tf]);
}

/** 可移植路径段才能构出 `seriesId`；构不出时返回 `undefined`（而不是让整个投影抛）。 */
function seriesIdIfPortable(
  intent: Intent,
  symbol: string,
  kind: DataKind,
  tf: Timeframe,
): string | undefined {
  try {
    return seriesIdOf({
      venue: intent.venue,
      marketType: intent.marketType,
      symbol,
      kind,
      tf,
    });
  } catch {
    return undefined;
  }
}

/**
 * 一条序列有没有（可判定的）覆盖事实。
 *
 * 三条来源：part / tail / 首末时间戳是数据事实；非 `missing` 的段是覆盖事实 ——
 * 一条核对行可以把整段标成 `verified-empty` / `closed`（Task 14），那说明「确认这里
 * 没有数据」，不是「还没下过」。反过来，空目录的 `resolveCoverage` 只返回全 missing，
 * 那仍然是「没下过」，不是「索引坏了」。
 */
function seriesHasFacts(row: SeriesView): boolean {
  return row.parts > 0
    || row.tailRows > 0
    || row.firstTs !== undefined
    || row.lastTs !== undefined
    || row.segments.some((segment) => segment.status !== 'missing');
}

/** `verified-empty` / `closed` 是核对过的空档，不是缺口。 */
function isCoveredStatus(status: CoverageSegment['status']): boolean {
  return status === 'covered' || status === 'verified-empty' || status === 'closed';
}

/** 任务卡的一条序列进度：没有目标区间可用，只能按该行 segments 自己的可见区间算。 */
interface RowCoverage {
  readonly done: boolean;
  readonly progress: number;
}

function rowCoverage(row: SeriesView | undefined): RowCoverage {
  if (row === undefined || !seriesHasFacts(row)) return { done: false, progress: 0 };
  if (row.unavailable === true) return { done: false, progress: 0 };
  if (row.segments.length === 0) return { done: false, progress: 0 };

  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  let progressMs = 0;
  let incomplete = false;
  for (const segment of row.segments) {
    from = Math.min(from, segment.from);
    to = Math.max(to, segment.to);
    if (segment.status === 'missing' || segment.status === 'unknown') incomplete = true;
    else if (isCoveredStatus(segment.status)) progressMs += segment.to - segment.from;
  }
  const span = to - from;
  const progress = span <= 0
    ? (incomplete ? 0 : 1)
    : Math.min(1, Math.max(0, progressMs / span));
  return { done: !incomplete && progress >= 1, progress };
}

function taskOf(group: TaskGroup): TaskView {
  const intents = [...group.intents].sort(compareIntents);
  const state = highestState(intents);
  const reason = state === 'blocked' ? highestReason(intents) : undefined;

  const kinds = DATA_KINDS.filter((kind) => intents.some((intent) => intent.kinds.includes(kind)));
  const tfs = TIMEFRAMES.filter((tf) => intents.some((intent) => intent.tfs.includes(tf)));

  // 该标的被请求过的序列集合取并集：两条 Intent 要同一条序列时只算一条。
  const combos = new Map<string, { readonly kind: DataKind; readonly tf: Timeframe }>();
  for (const intent of intents) {
    for (const kind of intent.kinds) {
      for (const tf of intent.tfs) {
        const key = kindTfKey(kind, tf);
        if (!combos.has(key)) combos.set(key, { kind, tf });
      }
    }
  }

  let seriesDone = 0;
  let progress = 0;
  for (const [key] of combos) {
    const coverage = rowCoverage(group.rows.get(key));
    if (coverage.done) seriesDone += 1;
    progress += coverage.progress;
  }

  const from = intents.reduce(
    (min, intent) => Math.min(min, intent.target.from),
    Number.POSITIVE_INFINITY,
  );
  let to = from;
  for (const intent of intents) {
    if (intent.target.kind === 'range') to = Math.max(to, intent.target.to);
    if (intent.resolvedTo !== undefined) to = Math.max(to, intent.resolvedTo);
  }
  for (const key of combos.keys()) {
    const lastTs = group.rows.get(key)?.lastTs;
    if (lastTs !== undefined) to = Math.max(to, lastTs);
  }

  const seriesTotal = combos.size;
  return {
    taskId: taskIdOf(group.venue, group.marketType, group.symbol),
    venue: group.venue,
    marketType: group.marketType,
    symbol: group.symbol,
    state,
    ...(reason === undefined ? {} : { reason }),
    intentIds: intents.map((intent) => intent.id),
    kinds: [...kinds],
    tfs: [...tfs],
    from,
    to,
    seriesTotal,
    seriesDone,
    coveragePct: seriesTotal === 0 ? 0 : Math.round((progress / seriesTotal) * 100),
  };
}

function addIntent(group: TaskGroup, intent: IntentView): void {
  // 同 id 的 Intent 只算一条（重复入参是调用方的 bug，视图仍须确定）。
  if (group.intents.some((member) => member.id === intent.id)) return;
  group.intents.push(intent);
}

function highestState(intents: readonly IntentView[]): IntentState {
  let best: IntentState = 'done';
  let bestRank = STATE_RANK.done;
  for (const intent of intents) {
    const rank = STATE_RANK[intent.state];
    if (rank < bestRank) {
      best = intent.state;
      bestRank = rank;
    }
  }
  return best;
}

/** `blocked` 里哪条原因先报：与 `projectIntent` 的优先级同一顺序。 */
function highestReason(intents: readonly IntentView[]): BlockedReason | undefined {
  let best: BlockedReason | undefined;
  let bestRank = Number.POSITIVE_INFINITY;
  for (const intent of intents) {
    if (intent.state !== 'blocked' || intent.reason === undefined) continue;
    const rank = BLOCKED_REASON_RANK[intent.reason];
    if (rank < bestRank) {
      best = intent.reason;
      bestRank = rank;
    }
  }
  return best;
}

function compareIntents(left: IntentView, right: IntentView): number {
  return left.createdAt - right.createdAt || compareText(left.id, right.id);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function taskIdOf(venue: string, marketType: string, symbol: string): string {
  return `task:${venue}:${marketType}:${symbol}`;
}

/** 视图不能把内部可变引用交给调用方：target / selector 各复制一份。 */
function copyTarget(target: Target): Target {
  return target.kind === 'range'
    ? { kind: 'range', from: target.from, to: target.to }
    : { kind: target.kind, from: target.from };
}

function copySelector(selector: Selector): Selector {
  return {
    kind: selector.kind,
    symbols: [...selector.symbols],
    ...(selector.rank === undefined ? {} : { rank: selector.rank }),
    frozen: selector.frozen,
    ...(selector.resolvedAt === undefined ? {} : { resolvedAt: selector.resolvedAt }),
  };
}
