/**
 * 行情湖下载页的任务投影与展示格式化。
 *
 * ### 为什么客户端还要投影一次
 *
 * 宿主已经把一条 Intent 投影成 `state`；但「一标的一张卡」是**按标的**的，而 wire 上的
 * `IntentView` 是按 Intent 的（一条 Intent 可能带 533 个标的）。卡片的序列计数与百分比
 * 只能从该标的的序列行算，拿 Intent 的数字冒充会让两张卡说两个进度。
 *
 * 规则本身不在这里发明：状态优先级、`blocked` 原因优先级、进度与「完成」的判定，逐条照
 * `host/lake/projections.ts` 的 `STATE_RANK` / `BLOCKED_REASON_RANK` / `rowCoverage`。
 * 两处必须同一个答案，否则同一个标的在 Intent 卡与任务卡上会显示不同状态。
 *
 * ### 暂停是独立的一份事实
 *
 * `/lake/suppressions` 与 `/lake/intents` 是两次读，页面手里的 Intent 快照可能更旧（刚点完
 * 暂停、刷新还没回来）。任意一条作用域命中本卡标的就压成 `paused` —— 与 `projectIntent`
 * 把暂停放在所有判断之前是同一条规则，不是新规则。
 *
 * ### 不重算 done / live
 *
 * 「once 追平才算 done、follow 追平才是 live」需要市场时钟与目标终点（`lastClosedBar` /
 * `resolvedTo`），客户端没有这些事实；序列行还可能只是分页中的一页。用不完整的事实重算
 * 只会把宿主已经算对的 `done` 误降成 `running`。所以这里把 `IntentView.state` 当作宿主的
 * 结论透传，只在本地暂停事实能推翻它时改成 `paused`。brief 里的
 * 「once 全部 done 且无 follow → done；有 follow → live」由这条优先级自然得到：
 * 追平中的 follow 在宿主侧是 `running`（rank 3，赢过 `done` 的 6），追平后是 `live`。
 *
 * ### 进度口径
 *
 * 与宿主一致：`coveragePct` 是各 `(kind,tf)` 序列进度的算术平均（0..100 取整），
 * `seriesDone` 是其中完成态的条数。`blockedBy` 只关完成、**不**清零进度 —— 否则任务卡与
 * 同一条序列的 Intent 卡会显示两个百分比。`blockedBy` 是**按 Intent** 的清单，所以只有
 * 成员 Intent 的 id 命中时才影响这张卡。
 *
 * ### 生命周期字段
 *
 * 卡片的 `startedAt` 取成员最小值；`finishedAt` **只在每个成员都 done 且都有完成时间**
 * 时取最大值 —— 只要还有成员在跑，这张卡就没有完成。它不来自覆盖率：覆盖追平之后仍可能
 * 有新请求要下，用百分比推完成会随索引抖动改来改去。`lastAttempt` 取成员里最晚那条，
 * `detail` 用第一条带 detail 的已结算成员，没有结算 detail 时退回最晚那次尝试的 message。
 *
 * ### 格式化
 *
 * `formatBytes` 按 1024 进位（存储分解来自 parquet 文件大小，宿主的上限也按 KiB/MiB 写）；
 * `formatDuration` 亚秒保留毫秒（市场健康面板的 `lagMs` 需要），0 写 `0s` 而不是 `0ms`。
 *
 * @module dsh-invest/client/downloads-workspace
 */

import {
  DATA_KINDS,
  TIMEFRAMES,
  type AttemptSummary,
  type BlockedReason,
  type CoverageSegmentView,
  type DataKind,
  type IntentState,
  type IntentView,
  type SeriesView,
  type SuppressionView,
  type Timeframe,
} from './downloads-api.ts';

/**
 * 一个标的的任务卡（下载页视图）：同一 `(venue, marketType, symbol)` 下的 Intent 聚合。
 *
 * 与宿主 `TaskView` 同形；客户端**不**带宿主内部概念（`degraded` 之类），界面只读这里。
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
  /** 成员里最小的 `startedAt`。 */
  readonly startedAt: number;
  /** 只在每个成员都 done 且都有 `finishedAt` 时取最大值；不从覆盖率推算。 */
  readonly finishedAt?: number;
  /** 第一条带 detail 的已结算成员；没有结算 detail 时退回最近一次 attempt 的 message。 */
  readonly detail?: string;
  /** 成员里 `at` 最大的那条 attempt。 */
  readonly lastAttempt?: AttemptSummary;
}

/** 同一 venue 的聚合卡（列表层）：一个 venue 一张，成员是任务卡。 */
export interface VenueTaskView {
  readonly groupId: string;
  readonly venue: string;
  readonly marketTypes: readonly string[];
  readonly tasks: readonly TaskView[];
  readonly activeTasks: readonly TaskView[];
  readonly state: IntentState;
  readonly reason?: BlockedReason;
  readonly intentIds: readonly string[];
  readonly symbolCount: number;
  readonly seriesTotal: number;
  readonly seriesDone: number;
  readonly coveragePct: number;
  readonly startedAt: number;
  readonly lastAttempt?: AttemptSummary;
  readonly detail?: string;
  readonly attemptsPerMinute: number;
}

/**
 * 把一个 venue 的任务卡聚合成一张卡。
 *
 * 一个 all 市场 Intent 可能有 5224 个标的；列表层再按标的一张张画就是 5224 张卡。
 * 分组只改展示，不改任务事实：成员卡仍是 `TaskView`，详情、暂停、重试都还作用在
 * 具体 Intent 上。已完成任务不进 `activeTasks`，由列表的「已完成」折叠区单独提供入口。
 */
export function groupTasksByVenue(
  tasks: readonly TaskView[],
  intents: readonly IntentView[] = [],
): VenueTaskView[] {
  const groups = new Map<string, { tasks: TaskView[]; intents: IntentView[] }>();
  const of = (venue: string, marketType: string): { tasks: TaskView[]; intents: IntentView[] } => {
    const key = `${venue}\u0000${marketType}`;
    const existing = groups.get(key);
    if (existing !== undefined) return existing;
    const created = { tasks: [] as TaskView[], intents: [] as IntentView[] };
    groups.set(key, created);
    return created;
  };
  for (const intent of intents) of(intent.venue, intent.marketType).intents.push(intent);
  for (const task of tasks) of(task.venue, task.marketType).tasks.push(task);

  const out: VenueTaskView[] = [];
  for (const group of groups.values()) {
    const list = group.tasks;
    const members = group.intents;
    const first = list[0];
    const firstIntent = members[0];
    const venue = first?.venue ?? firstIntent?.venue;
    const marketType = first?.marketType ?? firstIntent?.marketType;
    if (venue === undefined || marketType === undefined) continue;
    const active = list.filter((task) => task.state !== 'done');
    /*
     * 进度与状态以 Intent 投影为准。首屏只加载了前 200 个标的时，用这 200 个算
     * 5224 个标的的百分比会得到“99% 但其实还在跑”；IntentView 的 seriesDone/Total
     * 是全量的，成员卡只负责展开后的明细。
     */
    let state: IntentState = 'done';
    let rank = STATE_RANK.done;
    for (const intent of members) {
      const next = STATE_RANK[intent.state];
      if (next < rank) { rank = next; state = intent.state; }
    }
    if (members.length === 0) {
      for (const task of active) {
        const next = STATE_RANK[task.state];
        if (next < rank) { rank = next; state = task.state; }
      }
    }
    const reason = state === 'blocked'
      ? (members.filter((intent) => intent.state === 'blocked').map((intent) => intent.reason)
        .filter((one): one is BlockedReason => one !== undefined)
        .sort((a, b) => BLOCKED_REASON_RANK[a] - BLOCKED_REASON_RANK[b])[0]
        ?? active.map((task) => task.reason).filter((one): one is BlockedReason => one !== undefined)
          .sort((a, b) => BLOCKED_REASON_RANK[a] - BLOCKED_REASON_RANK[b])[0])
      : undefined;
    const intentIds = members.length === 0
      ? [...new Set(list.flatMap((task) => task.intentIds))].sort()
      : members.map((intent) => intent.id).sort();
    const marketTypes = [...new Set([
      ...list.map((task) => task.marketType),
      ...members.map((intent) => intent.marketType),
    ])].sort();
    const seriesTotal = members.length === 0
      ? list.reduce((sum, task) => sum + task.seriesTotal, 0)
      : members.reduce((sum, intent) => sum + intent.seriesTotal, 0);
    const seriesDone = members.length === 0
      ? list.reduce((sum, task) => sum + task.seriesDone, 0)
      : members.reduce((sum, intent) => sum + intent.seriesDone, 0);
    const symbolCount = members.length === 0
      ? list.length
      : new Set(members.flatMap((intent) => intent.selector.symbols)).size;
    /*
     * 宿主投影可能比刚写完的覆盖慢一拍（例如 cache 里还是 queued）；当这个组需要
     * 的标的已经全部加载且每张成员卡都 done 时，按完成显示，避免“1/1、100%、Queued”
     * 这种自相矛盾的卡。大组只加载了 200/5224 时不会命中这个条件。
     */
    const expectedSymbols = members.length === 0
      ? list.length
      : new Set(members.flatMap((intent) => intent.selector.symbols)).size;
    if (state === 'queued' && expectedSymbols > 0 && list.length >= expectedSymbols
      && list.every((task) => task.state === 'done')) {
      state = 'done';
    }
    const attemptsPerMinute = members.reduce((sum, intent) => sum + (intent.attemptsPerMinute ?? 0), 0);
    const lastAttempt = [...members.map((intent) => intent.lastAttempt), ...list.map((task) => task.lastAttempt)]
      .filter((attempt): attempt is AttemptSummary => attempt !== undefined)
      .sort((a, b) => b.at - a.at)[0];
    const detail = active.find((task) => task.detail !== undefined)?.detail;
    const startedAt = members.length === 0
      ? list.reduce((min, task) => Math.min(min, task.startedAt), Number.POSITIVE_INFINITY)
      : members.reduce((min, intent) => Math.min(min, intent.startedAt), Number.POSITIVE_INFINITY);
    out.push({
      groupId: `venue:${venue}:${marketTypes.join(',')}`,
      venue,
      marketTypes,
      tasks: list,
      activeTasks: active,
      state,
      ...(reason === undefined ? {} : { reason }),
      intentIds,
      symbolCount,
      seriesTotal,
      seriesDone,
      coveragePct: seriesTotal === 0 ? 0 : Math.floor((seriesDone / seriesTotal) * 100),
      startedAt,
      ...(lastAttempt === undefined ? {} : { lastAttempt }),
      ...(detail === undefined ? {} : { detail }),
      attemptsPerMinute,
    });
  }
  return out.sort((a, b) => compareText(a.venue, b.venue) || compareText(a.marketTypes.join(','), b.marketTypes.join(',')));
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

/** 展示用标的：ccxt 的 symbol 在路径里是 URL 编码的（`ACH%2FUSDT`），UI 显示解码值。 */
export function displaySymbol(symbol: string): string {
  try {
    return decodeURIComponent(symbol);
  } catch {
    return symbol;
  }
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

/** 归一化后的暂停作用域：三种粒度各自一个集合，查询是三次 `has`。 */
interface SuppressionIndex {
  readonly intentIds: ReadonlySet<string>;
  readonly symbols: ReadonlySet<string>;
  readonly seriesIds: ReadonlySet<string>;
}

/**
 * 把 Intent 聚合成「一标的一张卡」。
 *
 * 成员来源有两处，缺一不可：Intent 自带的 selector 快照（`list` 的清单、once 的冻结
 * 快照），以及序列行的 `wantedBy`（follow 的 `all` / `rank` 每轮重解，快照可能已空）。
 * 没有 Intent 认领的序列行不产生卡片。
 *
 * 输出按 `(venue, marketType, symbol)` 排序，`intentIds` 按 `createdAt` 升序（同一毫秒用 id
 * 打破平局）—— 同一份事实每次得到同一张列表，组件不必再做二次排序。
 *
 * @param intents - `/lake/intents` 的视图（宿主已投影过 `state`）。
 * @param series - 这些 Intent 的序列行；可以是分页中的一部分。
 * @param suppressions - `/lake/suppressions` 的原始事实。
 * @returns 按上面顺序排好的任务卡。
 */
export function projectTasks(
  intents: readonly IntentView[],
  series: readonly SeriesView[],
  suppressions: readonly SuppressionView[],
): TaskView[] {
  const byId = new Map<string, IntentView>();
  for (const intent of intents) {
    // 同 id 的 Intent 只认第一条：重复入参是调用方的 bug，视图仍须确定。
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

  const index = indexSuppressions(suppressions);
  const tasks: TaskView[] = [];
  for (const group of groups.values()) {
    if (group.intents.length === 0) continue;
    tasks.push(taskOf(group, index));
  }
  return tasks.sort((left, right) =>
    compareText(left.venue, right.venue)
    || compareText(left.marketType, right.marketType)
    || compareText(left.symbol, right.symbol));
}

function taskOf(group: TaskGroup, index: SuppressionIndex): TaskView {
  const intents = [...group.intents].sort(compareIntents);
  const { state: intentState, reason } = stateOf(intents, group, index);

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

  // `blockedBy` 里只有成员 Intent 命中时才关掉 done：别的 Intent 的 fatal 与这张卡无关。
  const memberIds = new Set(intents.map((intent) => intent.id));
  const perCard = intents.some((intent) => intent.selector.kind === 'all' || intent.selector.kind === 'rank');
  let seriesDone = 0;
  let progress = 0;
  for (const key of combos.keys()) {
    const row = group.rows.get(key);
    const coverage = rowCoverage(row, memberIds);
    const blockedForCard = perCard && row?.blockedBy?.some((intentId) => memberIds.has(intentId)) === true;
    if (coverage.done || blockedForCard) seriesDone += 1;
    progress += blockedForCard && !coverage.done ? 1 : coverage.progress;
  }

  const from = intents.reduce(
    (min, intent) => Math.min(min, intent.target.from),
    Number.POSITIVE_INFINITY,
  );
  // 已知终点的上界：range 取目标终点，latest 取冻结的 resolvedTo，开放终点用该组已知的
  // 最新数据时间兜底。它不是调度目标，只是一个画得出来的事实。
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
  /*
   * 卡片状态不能直接照抄 Intent 状态：一个 all 市场 Intent 有 5224 个标的，整体永远
   * running，但不代表这 200 张卡都在下。单卡按自己的覆盖判 done；暂停/受阻/失败
   * 仍然是任务级事实，优先保留。没有事实行时退回 Intent 状态（queued/live 之类）。
   */
  /*
   * 覆盖已经全部完成时，queued 只能是宿主的投影/缓存慢了一拍；不能把
   * “1/1、100%”画成排队中。running 不在这里兜底：running 可能真的是全量 Intent
   * 还在跑，只是当前这张卡先完成了。
   */
  let state = seriesTotal > 0 && seriesDone === seriesTotal && intentState === 'queued'
    ? 'done'
    : intentState;
  const hasCardFacts = [...group.rows.values()].some(seriesHasFacts);
  if (perCard
    && intentState !== 'paused' && intentState !== 'blocked' && intentState !== 'failed' && intentState !== 'done') {
    if (seriesTotal > 0 && seriesDone === seriesTotal) {
      state = intents.some((intent) => intent.target.kind === 'follow') ? 'live' : 'done';
    } else if (hasCardFacts && intentState !== 'queued') {
      state = 'running';
    }
  }
  const lastAttempt = lastAttemptOf(intents);
  const finishedAt = finishedAtOf(intents);
  /*
   * 成员卡的 detail 是“Intent 最近一次尝试”的结论，不是这条序列的。序列已经
   * 100% 完成时再显示上游退避/限流，就会出现「100% + 1 秒后重试」这种自相矛盾；
   * 只有结算事实自带的 detail 才保留。
   */
  const settledDetail = intents.some((intent) => intent.finishedAt !== undefined && intent.detail !== undefined);
  const detail = seriesTotal > 0 && seriesDone === seriesTotal && !settledDetail
    ? undefined
    : taskDetailOf(intents, lastAttempt);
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
    coveragePct: seriesTotal === 0 ? 0 : Math.floor((progress / seriesTotal) * 100),
    startedAt: startedAtOf(intents),
    ...(finishedAt === undefined ? {} : { finishedAt }),
    ...(detail === undefined ? {} : { detail }),
    ...(lastAttempt === undefined ? {} : { lastAttempt }),
  };
}

/** 任务开始时刻 = 成员里最早的那条命令（`intents` 非空由调用方保证）。 */
function startedAtOf(intents: readonly IntentView[]): number {
  let startedAt = Number.POSITIVE_INFINITY;
  for (const intent of intents) startedAt = Math.min(startedAt, intent.startedAt);
  return startedAt;
}

/** 只有每个成员都 done 且都有 finishedAt 才算完成；取最大值（最后一条完成）。 */
function finishedAtOf(intents: readonly IntentView[]): number | undefined {
  let finishedAt: number | undefined;
  for (const intent of intents) {
    if (intent.state !== 'done' || intent.finishedAt === undefined) return undefined;
    finishedAt = finishedAt === undefined ? intent.finishedAt : Math.max(finishedAt, intent.finishedAt);
  }
  return finishedAt;
}

/** 成员里 `at` 最大的那条 attempt；同 `at` 保留先出现的（`intents` 已按 createdAt 排好）。 */
function lastAttemptOf(intents: readonly IntentView[]): AttemptSummary | undefined {
  let latest: AttemptSummary | undefined;
  for (const intent of intents) {
    const attempt = intent.lastAttempt;
    if (attempt === undefined) continue;
    if (latest === undefined || attempt.at > latest.at) latest = attempt;
  }
  return latest;
}

/** 第一条带 detail 的已结算成员；没有结算 detail 时退回最晚那次尝试的 message。 */
function taskDetailOf(
  intents: readonly IntentView[],
  lastAttempt: AttemptSummary | undefined,
): string | undefined {
  for (const intent of intents) {
    if (intent.finishedAt !== undefined && intent.detail !== undefined) return intent.detail;
  }
  // 全部已结算且都没有 detail：完成原因就是「完成」，不要回退到旧的失败文案。
  if (intents.every((intent) => intent.finishedAt !== undefined)) return undefined;
  return lastAttempt?.message;
}

/**
 * 这张卡的聚合状态与原因。
 *
 * 每个成员的「本卡状态」是宿主的 `state`，除非本地暂停事实命中它（那就按宿主的第一条规则
 * 压成 `paused`）。然后取优先级最高的那个；原因只在聚合结果仍是 `blocked` 时才报。
 */
function stateOf(
  intents: readonly IntentView[],
  group: TaskGroup,
  index: SuppressionIndex,
): { readonly state: IntentState; readonly reason?: BlockedReason } {
  let state: IntentState = 'done';
  let rank = STATE_RANK.done;
  for (const intent of intents) {
    const candidate: IntentState = isPausedHere(intent, group, index) ? 'paused' : intent.state;
    const candidateRank = STATE_RANK[candidate];
    if (candidateRank < rank) {
      state = candidate;
      rank = candidateRank;
    }
  }
  if (state !== 'blocked') return { state };
  const reason = highestReason(intents);
  return reason === undefined ? { state } : { state, reason };
}

/**
 * 本卡标的是否被任意一条暂停命中。
 *
 * 三种粒度取逻辑或（与宿主的 `isSuppressed` 同口径）：按 Intent 直接命中；按标的要
 * (venue, marketType, symbol) 三元组一致；按序列只认**这个成员 Intent 真请求过**的行 ——
 * 同一条序列对别的 Intent 成立，不代表对本 Intent 成立。暂停文件里没有的粒度不适用。
 */
function isPausedHere(intent: IntentView, group: TaskGroup, index: SuppressionIndex): boolean {
  if (intent.state === 'paused') return true;
  if (index.intentIds.has(intent.id)) return true;
  if (index.symbols.has(symbolKey(intent.venue, intent.marketType, group.symbol))) return true;
  if (index.seriesIds.size === 0) return false;
  for (const row of group.rows.values()) {
    if (!index.seriesIds.has(row.seriesId)) continue;
    if (!intent.kinds.includes(row.kind) || !intent.tfs.includes(row.tf)) continue;
    if (row.wantedBy.some((want) => want.intentId === intent.id)) return true;
  }
  return false;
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

/** 一条序列的判定结果。 */
interface RowCoverage {
  readonly done: boolean;
  /** 0..1。 */
  readonly progress: number;
}

/**
 * 进度分母：这条序列**被要求过的**时间总量。
 *
 * 不能用覆盖段的包络（max(to)-min(from)）：两条 range 下载各下一段互不相接的窗口时
 * （0–10 与 20–30），包络会把中间没人要的 10–20 也算进分母，两条都下完了却永远停在
 * 67%、`done` 永远为 false。`wantedBy` 的窗口并集才是「该有多少」。
 *
 * 开放终点（`to: null`，follow）没有可算的分母，退回段包络；没有任何 `wantedBy` 时也
 * 退回包络（行自带的段就是唯一事实）。
 * @param row - 序列行。
 * @returns 并集毫秒数；算不出时 `undefined`。
 */
function wantedSpan(row: SeriesView): number | undefined {
  const windows: { readonly from: number; readonly to: number }[] = [];
  for (const want of row.wantedBy) {
    if (want.to === null) return undefined;
    if (want.to > want.from) windows.push({ from: want.from, to: want.to });
  }
  const first = windows[0];
  if (first === undefined) return undefined;
  windows.sort((left, right) => left.from - right.from);
  let span = 0;
  let start = first.from;
  let end = first.to;
  for (const window of windows.slice(1)) {
    if (window.from > end) {
      span += end - start;
      start = window.from;
      end = window.to;
      continue;
    }
    end = Math.max(end, window.to);
  }
  return span + (end - start);
}

/**
 * 一条序列行的进度与完成态，与宿主 `rowCoverage` 同口径。
 *
 * 进度始终来自覆盖段（0..1）；`missing` / `unknown` 任一存在就不算完成，「被挡死」只关掉
 * `done` 而不清零进度。`blockedBy` 只认本卡成员 Intent 的 id。
 */
function rowCoverage(row: SeriesView | undefined, intentIds: ReadonlySet<string>): RowCoverage {
  if (row === undefined || !seriesHasFacts(row)) return { done: false, progress: 0 };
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
  // 分母是「被要求过的」时间总量，不是段的包络：见 wantedSpan。
  const span = wantedSpan(row) ?? (to - from);
  const progress = span <= 0
    ? (incomplete ? 0 : 1)
    : Math.min(1, Math.max(0, progressMs / span));
  const blocked = row.blockedBy?.some((intentId) => intentIds.has(intentId)) === true;
  return { done: !incomplete && progress >= 1 && !blocked, progress };
}

/**
 * 一条序列有没有（可判定的）覆盖事实。
 *
 * part / tail / 首末时间戳是数据事实；非 `missing` 的段是覆盖事实 —— 一条核对行可以把整段
 * 标成 `verified-empty` / `closed`，那是「确认这里没有数据」，不是「还没下过」。反过来，
 * 空目录只返回全 missing，那仍是「没下过」，进度与完成都不能算。
 */
function seriesHasFacts(row: SeriesView): boolean {
  return row.parts > 0
    || row.tailRows > 0
    || row.firstTs !== undefined
    || row.lastTs !== undefined
    || row.segments.some((segment) => segment.status !== 'missing');
}

/** `verified-empty` / `closed` 是核对过的空档，不是缺口。 */
function isCoveredStatus(status: CoverageSegmentView['status']): boolean {
  return status === 'covered' || status === 'verified-empty' || status === 'closed';
}

/** 归一化暂停清单：三种粒度各进一个集合，查询是 O(1)。 */
function indexSuppressions(items: readonly SuppressionView[]): SuppressionIndex {
  const intentIds = new Set<string>();
  const symbols = new Set<string>();
  const seriesIds = new Set<string>();
  for (const item of items) {
    const scope = item.scope;
    if (scope.kind === 'intent') intentIds.add(scope.intentId);
    else if (scope.kind === 'symbol') symbols.add(symbolKey(scope.venue, scope.marketType, scope.symbol));
    else seriesIds.add(scope.seriesId);
  }
  return { intentIds, symbols, seriesIds };
}

function addIntent(group: TaskGroup, intent: IntentView): void {
  // 同 id 的 Intent 只算一条（重复入参是调用方的 bug，视图仍须确定）。
  if (group.intents.some((member) => member.id === intent.id)) return;
  group.intents.push(intent);
}

function compareIntents(left: IntentView, right: IntentView): number {
  return left.createdAt - right.createdAt || compareText(left.id, right.id);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** 序列键：`JSON.stringify` 而不是分隔符拼接（标的可能含分隔符）。 */
function kindTfKey(kind: DataKind, tf: Timeframe): string {
  return JSON.stringify([kind, tf]);
}

function symbolKey(venue: string, marketType: string, symbol: string): string {
  return JSON.stringify([venue, marketType, symbol]);
}

function taskIdOf(venue: string, marketType: string, symbol: string): string {
  return `task:${venue}:${marketType}:${symbol}`;
}

/** 缺失的占位符：破折号而不是 0，0 是一个真实的尺寸/时长。 */
const MISSING = '—';

/** 二进制单位：存储分解来自文件大小，宿主的保留上限也按 KiB/MiB 写。 */
const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'] as const;

/**
 * 字节数 → 人能读的尺寸（1024 进位，scaled 单位固定一位小数）。
 *
 * 固定一位小数与金额的取法一致：同一个数字会同时出现在存储面板与市场行里，`1.5 GiB`
 * 与 `1.53 GiB` 并存会让人以为是两次不同的测量。字节档不带小数（`512 B`）—— 文件大小
 * 本身是整数，写 `512.0 B` 只增加了噪音。
 *
 * @param bytes - 字节数。
 * @returns 例如 `0 B`、`512 B`、`1.5 KiB`、`2.0 TiB`；负数或非有限数时 `—`。
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return MISSING;
  const last = BYTE_UNITS.length - 1;
  let value = bytes;
  let unit = 0;
  // 按四舍五入后的值判断进位：否则 1023.96 KiB 会被写成 `1024.0 KiB`。
  while (unit < last && Math.round(value * 10) / 10 >= 1024) {
    value /= 1024;
    unit += 1;
  }
  if (unit === 0) return `${Math.round(value)} B`;
  return `${value.toFixed(1)} ${BYTE_UNITS[unit]}`;
}

/**
 * 毫秒 → 粗粒度时长（`350ms` / `12m 05s` / `4h 12m` / `3d 04h`）。
 *
 * 亚秒保留毫秒：市场健康面板的 `lagMs` 与「刚下完一批」都要这个精度，统一折成 `0s` 会
 * 把 900ms 与 0ms 画成同一个值。但**恰好 0** 写 `0s` —— 那是「还没有用时」，不是
 * 「一毫秒」。分钟以上补零（`5m 03s`），避免同一列里跳位。
 *
 * @param ms - 毫秒。
 * @returns 人类可读时长；负数或非有限数时 `—`。
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return MISSING;
  if (ms === 0) return '0s';
  if (ms < 1_000) return `${Math.round(ms)}ms`;
  const total = Math.floor(ms / 1_000);
  if (total < 60) return `${total}s`;
  if (total < 3_600) return `${Math.floor(total / 60)}m ${pad2(total % 60)}s`;
  if (total < 86_400) return `${Math.floor(total / 3_600)}h ${pad2(Math.floor((total % 3_600) / 60))}m`;
  return `${Math.floor(total / 86_400)}d ${pad2(Math.floor((total % 86_400) / 3_600))}h`;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}
