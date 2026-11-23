import type { ActionCall, ActionListing, ActionTarget, ExecutorMode } from 'dsh-invest-executor';
export type { ActionCall } from 'dsh-invest-executor';
import type { ExecutorSessionHeader } from 'dsh-invest-executor-session-format';

export type ExecutorSessionStatus = 'created' | 'running' | 'paused' | 'stopped' | 'interrupted' | 'failed';
export type ActionActor = ActionCall['actor'];
export type ActionAdmission = ActionCall['admission'];

export interface ActionCapabilities {
  readonly lotSize?: number;
  readonly tickSize?: number;
  readonly priceUnit?: string;
  readonly quantityUnit?: 'coin' | 'quote' | 'share' | 'lot';
  readonly supportsTpSl?: boolean;
  /** 是否支持只减仓（永续平仓）。缺省按品种默认：永续支持，现货/股票不支持。 */
  readonly supportsReduceOnly?: boolean;
  readonly orderTypes?: readonly string[];
  readonly priceLimit?: { readonly up: string; readonly down: string };
  readonly instruments?: readonly { readonly symbol: string; readonly label?: string }[];
}

export type ActionListingWithCapabilities = ActionListing & { readonly capabilities?: ActionCapabilities };

export interface ExecutorView {
  readonly executorId: string;
  readonly pluginId: string;
  readonly kind: string;
  readonly mode: ExecutorMode;
  readonly accountId: string;
  readonly venue: string;
  readonly health: 'ok' | 'degraded';
}

export interface AccountView {
  readonly accountId: string;
  readonly executorId: string;
  readonly label: string;
  readonly mode: ExecutorMode;
  readonly venue: string;
  readonly equity: string | null;
  readonly currency: string | null;
}

export interface ActionView extends ActionListingWithCapabilities {
  readonly available: boolean;
  readonly kind: string;
  readonly pluginId: string;
  readonly mode: ExecutorMode;
}

export interface InboxView {
  readonly actionId: string;
  readonly name: string;
  readonly target: ActionTarget;
  readonly status: 'pending' | 'claimed' | 'settled';
  readonly result?: 'accepted' | 'rejected' | 'unknown';
  readonly actor: ActionActor;
  readonly admission: ActionAdmission;
  readonly mode: ExecutorMode;
  readonly kind: string;
  readonly pluginId: string;
  readonly executorId?: string;
  readonly accountId?: string;
  readonly time: number;
  readonly rationale?: string;
}

export interface OrderView {
  readonly clientOrderId: string;
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: ExecutorMode;
  readonly status: string;
  readonly qty: string;
  readonly price: string;
  readonly filledQty?: string;
  readonly venueOrderId?: string;
  readonly instrument?: string;
  readonly side?: 'buy' | 'sell';
  readonly orderType?: 'market' | 'limit';
  readonly reduceOnly?: boolean;
  readonly leverage?: number;
  readonly time?: number;
  readonly source?: 'session' | 'external' | 'reconciled';
}

export interface FillView {
  readonly fillId: string;
  readonly orderId?: string;
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: ExecutorMode;
  readonly qty: string;
  readonly price: string;
  readonly fee?: string;
  readonly instrument?: string;
  readonly side?: 'buy' | 'sell';
  readonly source: 'session' | 'external' | 'reconciled';
  readonly time?: number;
  readonly seq?: number;
}

export interface PositionView {
  readonly executorId: string;
  readonly accountId: string;
  readonly instrument: string;
  readonly mode: ExecutorMode;
  readonly qty: string;
  readonly avg: string;
  readonly mark?: string;
  readonly unrealizedPnl?: string;
  readonly notional?: string;
}

export interface PortfolioSlice {
  readonly executorId: string;
  readonly accountId: string;
  readonly currency: string | null;
  readonly equity: string | null;
  readonly unrealizedPnl: string;
  readonly exposure: string;
}

export interface PortfolioView {
  readonly asOfSeq: number;
  readonly currency: string;
  readonly equity: string;
  readonly unrealizedPnl: string;
  readonly exposure: string;
  readonly openOrders: number;
  readonly pendingApprovals: number;
  readonly byAccount: readonly PortfolioSlice[];
}

export interface ApprovalView {
  readonly actionId: string;
  readonly target: ActionTarget;
  readonly order?: string;
  /** 审批对应的结构化订单（拟下单）；有 provider OrderCard 时用它渲染。 */
  readonly orderView?: OrderView;
  readonly notional?: string;
  readonly reason?: string;
  readonly remainingMs: number;
  readonly policy: string;
  readonly outcome?: 'approved' | 'rejected' | 'timeout';
  readonly decidedBy?: string;
  readonly decisionSource?: string;
  readonly deadline?: number;
}

export interface ReconcileView {
  readonly status: 'started' | 'drift' | 'assigned' | 'resolved' | 'finished' | 'failed';
  readonly executorId: string;
  readonly accountId: string;
  readonly diff: readonly { readonly field: string; readonly local: string; readonly external: string }[];
  readonly source?: 'session' | 'external' | 'reconciled';
  readonly resolvedBy?: string;
  readonly seq?: number;
}

export type ClockScheduleKind = 'every' | 'cron' | 'rrule';

/** 调度参数；详情弹层要显示具体周期/表达式，而不只是 kind。 */
export type ClockScheduleView =
  | { readonly kind: 'every'; readonly everyMs: number }
  | { readonly kind: 'cron'; readonly expression: string; readonly timeZone: string }
  | { readonly kind: 'rrule'; readonly rrule: string };

export interface ClockView {
  readonly status: 'idle' | 'running' | 'stopped';
  readonly scheduleKind: ClockScheduleKind | null;
  readonly schedule?: ClockScheduleView;
  readonly nextAt: number | null;
  readonly lastTickAt: number | null;
  readonly lastCause: 'schedule' | 'bar' | 'restart' | 'manual' | null;
  readonly coalescedCount: number;
  readonly barCount: number;
}

export interface ActivityEventView {
  readonly seq: number;
  readonly time: number;
  readonly type: string;
  readonly data: unknown;
}

export interface ExecutorSessionSummaryView {
  readonly executorSessionId: string;
  readonly createdAt: number;
  readonly lastSeq: number;
  readonly title?: string;
  readonly status?: ExecutorSessionStatus;
  readonly strategyId?: string;
  /** 第一执行器的 mode；列表的「类型」列用。 */
  readonly mode?: 'paper' | 'live' | 'backtest';
  /** 冻结的风控模式。 */
  readonly riskRuleId?: string;
  /** link/agent 的会话 id。 */
  readonly sessionId?: string;
  /** 首次 running 的时间。 */
  readonly startedAt?: number;
}

export interface ExecutorSessionLinkView {
  readonly status: 'none' | 'linked' | 'unlinked' | 'repaired' | 'broken';
  readonly sessionId?: string;
}

export interface ExecutorReconcileReport {
  readonly checked: number;
  readonly drift: number;
  readonly resolved: number;
  readonly failed: number;
}

/** 一条回测结果落成终态 Executor Session 的输入；不经过执行器下单链。 */
export interface ExecutorBacktestCreateInput {
  readonly name: string;
  readonly strategyId?: string;
  readonly engineId: string;
  readonly initialCash: number;
  readonly finalEquity: number;
  readonly pnl: number;
  readonly pnlPct: number;
  readonly maxDrawdownPct: number;
  readonly instrumentId?: string;
  readonly trades?: readonly {
    readonly side: 'buy' | 'sell';
    readonly time: number;
    readonly price: number;
    readonly qty: number;
    readonly fee: number;
  }[];
}

export interface ExecutorSessionCreateInput {
  readonly header: ExecutorSessionHeader;
  /** 创建它的 agent session；写入 `link/agent`，不复制进 header。 */
  readonly agentSessionId?: string;
  /** 创建它的策略；写入 plugin 记录，不复制进 header。 */
  readonly strategyId?: string;
}

export type ExecutorTurnStatus = 'open' | 'closed' | 'error' | 'aborted' | 'interrupted';

export interface ExecutorTurnView {
  readonly turn: number;
  /** Turn header anchor: the clock/tick that opens this Turn. */
  readonly anchorSeq: number;
  /** Actual turn/start seq. */
  readonly turnSeq: number;
  /** tickSeq from turn/start.trigger; absent when the log cannot pair it. */
  readonly tickSeq: number | null;
  /** Backward-compatible alias of turnSeq. */
  readonly startSeq: number;
  readonly endSeq?: number;
  readonly time: number;
  readonly status: ExecutorTurnStatus;
  readonly reason?: string;
}

export interface ExecutorHistoryWindow {
  readonly firstSeq: number;
  readonly hasMore: boolean;
  readonly totalEvents: number;
  readonly loadedEvents: number;
}

export interface ExecutorSessionView {
  readonly executorSessionId: string;
  readonly asOfSeq: number;
  readonly status: ExecutorSessionStatus;
  readonly title: string;
  readonly clock: ClockView;
  readonly accounts: readonly AccountView[];
  readonly executors: readonly ExecutorView[];
  readonly actions: readonly ActionView[];
  readonly inbox: readonly InboxView[];
  readonly orders: readonly OrderView[];
  readonly fills: readonly FillView[];
  readonly positions: readonly PositionView[];
  readonly portfolio: PortfolioView;
  readonly approvals: readonly ApprovalView[];
  readonly reconcile: readonly ReconcileView[];
  readonly link: ExecutorSessionLinkView;
  /** session.v1.jsonl 的只读事件序列；对话/轨迹的事实源。 */
  readonly activity: readonly ActivityEventView[];
  /** 完整日志里的 Turn 轮廓；TurnNavigator 需要在未加载页时仍知道目标 seq。 */
  readonly turns?: readonly ExecutorTurnView[];
  /** activity 窗口在完整事件日志里的位置；老 fixture 可缺省。 */
  readonly history?: ExecutorHistoryWindow;
}

export type ProjectedCollection<T> = readonly T[] | Readonly<Record<string, T>>;

export interface ProjectedInboxItem {
  readonly actionId: string;
  readonly name: string;
  readonly target: ActionTarget;
  readonly status: 'pending' | 'claimed' | 'settled';
  readonly result?: 'accepted' | 'rejected' | 'unknown';
  readonly actor: ActionActor;
  readonly admission: ActionAdmission;
  readonly time?: number;
  readonly rationale?: string;
}
export interface ProjectedOrder {
  readonly clientOrderId: string;
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: ExecutorMode;
  readonly status: string;
  readonly qty: string;
  readonly price: string;
  readonly filledQty?: string;
  readonly venueOrderId?: string;
  readonly instrument?: string;
  readonly side?: 'buy' | 'sell';
  readonly orderType?: 'market' | 'limit';
  readonly reduceOnly?: boolean;
  readonly leverage?: number;
  readonly time?: number;
  readonly source?: 'session' | 'external' | 'reconciled';
}
export interface ProjectedFill {
  readonly fillId: string;
  readonly orderId?: string;
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: ExecutorMode;
  readonly qty: string;
  readonly price: string;
  readonly fee?: string;
  readonly instrument?: string;
  readonly side?: 'buy' | 'sell';
  readonly source: 'session' | 'external' | 'reconciled';
  readonly time?: number;
  readonly seq?: number;
}
export interface ProjectedPosition {
  readonly executorId: string;
  readonly accountId: string;
  readonly instrument: string;
  readonly mode: ExecutorMode;
  readonly qty: string;
  readonly avg: string;
  readonly mark?: string;
  readonly unrealizedPnl?: string;
  readonly notional?: string;
}
export interface ProjectedAccount {
  readonly executorId: string;
  readonly accountId: string;
  readonly mode: ExecutorMode;
  readonly equity?: string;
  readonly currency?: string;
  readonly unrealizedPnl?: string;
  readonly exposure?: string;
}
export interface ProjectedApproval {
  readonly actionId: string;
  readonly target: ActionTarget;
  readonly deadline: number;
  readonly policy: string;
  readonly order?: string;
  readonly orderView?: ProjectedOrder;
  readonly notional?: string;
  readonly reason?: string;
  readonly outcome?: 'approved' | 'rejected' | 'timeout';
  readonly decidedBy?: string;
  readonly decisionSource?: string;
}
export interface ProjectedReconcile {
  readonly status: 'started' | 'drift' | 'assigned' | 'resolved' | 'finished' | 'failed';
  readonly executorId: string;
  readonly accountId: string;
  readonly diff: readonly { readonly field: string; readonly local: string; readonly exchange?: string; readonly external?: string }[];
  readonly source?: 'session' | 'external' | 'reconciled';
  readonly resolvedBy?: string;
  readonly seq?: number;
}
export interface ProjectedPortfolio {
  readonly currency?: string;
  readonly equity?: string;
  readonly unrealizedPnl?: string;
  readonly exposure?: string;
}
export interface ProjectedClock {
  readonly status: 'idle' | 'running' | 'stopped';
  readonly scheduleKind?: ClockScheduleKind;
  readonly schedule?: ClockScheduleView;
  readonly nextAt?: number;
  readonly lastTickAt?: number;
  readonly lastCause?: 'schedule' | 'bar' | 'restart' | 'manual';
  readonly coalescedCount?: number;
  readonly barCount?: number;
}
export interface ProjectedSession {
  readonly asOfSeq: number;
  readonly link?: { readonly status: 'none' | 'linked' | 'unlinked' | 'repaired' | 'broken'; readonly sessionId?: string };
  readonly clock?: ProjectedClock;
  readonly inbox: ProjectedCollection<ProjectedInboxItem>;
  readonly orders: ProjectedCollection<ProjectedOrder>;
  readonly fills?: ProjectedCollection<ProjectedFill>;
  readonly positions: ProjectedCollection<ProjectedPosition>;
  readonly accounts: ProjectedCollection<ProjectedAccount>;
  readonly approvals: ProjectedCollection<ProjectedApproval>;
  readonly reconcile: ProjectedCollection<ProjectedReconcile>;
  readonly portfolio?: ProjectedPortfolio;
}

export interface ExecutorSessionViewInput {
  readonly executorSessionId: string;
  readonly header: ExecutorSessionHeader;
  readonly title: string;
  readonly status: ExecutorSessionStatus;
  readonly asOfSeq: number;
  readonly actions: readonly ActionListingWithCapabilities[];
  readonly snapshot: ProjectedSession;
  readonly now: number;
  readonly labels?: Readonly<Record<string, string>>;
  readonly executorHealth?: Readonly<Record<string, 'ok' | 'degraded'>>;
  readonly activity?: readonly ActivityEventView[];
  readonly turns?: readonly ExecutorTurnView[];
  readonly history?: ExecutorHistoryWindow;
}

export class ExecutorApiError extends Error {
  constructor(readonly code: 'not-found' | 'missing-target' | 'bad-body' | 'foreign-action-target' | 'bad-from-seq', message: string) {
    super(`${code}: ${message}`);
    this.name = 'ExecutorApiError';
  }
}

export function readList<T>(collection: ProjectedCollection<T> | undefined): readonly T[] {
  if (collection === undefined) return [];
  return Array.isArray(collection) ? collection : Object.values(collection);
}

function executorRef(header: ExecutorSessionHeader, target: ActionTarget): ExecutorSessionHeader['compose']['executors'][number] | undefined {
  if (target.kind !== 'executor') return undefined;
  return header.compose.executors.find((entry) => entry.executorId === target.executorId && entry.accountId === target.accountId);
}

export function createExecutorSessionView(input: ExecutorSessionViewInput): ExecutorSessionView {
  const { header, snapshot } = input;
  const executors: ExecutorView[] = header.compose.executors.map((entry) => ({
    executorId: entry.executorId,
    pluginId: entry.pluginId,
    kind: entry.kind,
    mode: entry.mode,
    accountId: entry.accountId,
    venue: entry.venue,
    health: input.executorHealth?.[entry.executorId] ?? 'ok',
  }));
  const projectedAccounts = readList(snapshot.accounts);
  const accounts: AccountView[] = header.compose.executors.map((entry) => {
    const account = projectedAccounts.find((candidate) => candidate.executorId === entry.executorId && candidate.accountId === entry.accountId);
    return {
      accountId: entry.accountId,
      executorId: entry.executorId,
      label: input.labels?.[entry.executorId] ?? `${entry.pluginId}/${entry.kind}`,
      mode: entry.mode,
      venue: entry.venue,
      equity: account?.equity ?? null,
      currency: account?.currency ?? null,
    };
  });
  const actions: ActionView[] = input.actions.map((listing) => {
    const ref = executorRef(header, listing.target);
    if (listing.target.kind === 'executor' && ref === undefined) {
      throw new ExecutorApiError('foreign-action-target', listing.actionId);
    }
    return {
      ...listing,
      available: listing.available ?? true,
      kind: ref?.kind ?? 'compose',
      pluginId: ref?.pluginId ?? 'compose',
      mode: ref?.mode ?? 'paper',
    };
  });
  const inbox: InboxView[] = readList(snapshot.inbox).map((item) => {
    const ref = executorRef(header, item.target);
    return {
      actionId: item.actionId,
      name: item.name,
      target: item.target,
      status: item.status,
      ...(item.result === undefined ? {} : { result: item.result }),
      actor: item.actor,
      admission: item.admission,
      mode: ref?.mode ?? 'paper',
      kind: ref?.kind ?? 'compose',
      pluginId: ref?.pluginId ?? 'compose',
      ...(item.target.kind === 'executor' ? { executorId: item.target.executorId, accountId: item.target.accountId } : {}),
      time: item.time ?? 0,
      ...(item.rationale === undefined ? {} : { rationale: item.rationale }),
    };
  });
  const orders: OrderView[] = readList(snapshot.orders).map((order) => ({ ...order }));
  const fills: FillView[] = readList(snapshot.fills).map((fill) => ({ ...fill }));
  const positions: PositionView[] = readList(snapshot.positions).map((position) => ({ ...position }));

  const approvalsById = new Map<string, ApprovalView>();
  for (const approval of readList(snapshot.approvals)) {
    const decided = approval.outcome !== undefined;
    approvalsById.set(approval.actionId, {
      actionId: approval.actionId,
      target: approval.target,
      ...(approval.order === undefined ? {} : { order: approval.order }),
      ...(approval.orderView === undefined ? {} : { orderView: { ...approval.orderView } }),
      ...(approval.notional === undefined ? {} : { notional: approval.notional }),
      ...(approval.reason === undefined ? {} : { reason: approval.reason }),
      remainingMs: decided ? 0 : Math.max(0, approval.deadline - input.now),
      policy: approval.policy,
      outcome: approval.outcome,
      ...(approval.decidedBy === undefined ? {} : { decidedBy: approval.decidedBy }),
      ...(approval.decisionSource === undefined ? {} : { decisionSource: approval.decisionSource }),
      deadline: approval.deadline,
    });
  }
  const approvals = [...approvalsById.values()];
  const openStatuses = new Set(['new', 'intent', 'submitted', 'ack', 'partial']);
  const openOrders = orders.filter((order) => openStatuses.has(order.status)).length;
  const pendingApprovals = approvals.filter((approval) => approval.outcome === undefined).length;
  const currencies = [...new Set(accounts.flatMap((account) => account.currency === null ? [] : [account.currency]))];
  const portfolio: PortfolioView = {
    asOfSeq: snapshot.asOfSeq,
    currency: currencies.length === 0 ? '' : currencies.length === 1 ? currencies[0]! : 'mixed',
    equity: snapshot.portfolio?.equity ?? '',
    unrealizedPnl: snapshot.portfolio?.unrealizedPnl ?? '',
    exposure: snapshot.portfolio?.exposure ?? '',
    openOrders,
    pendingApprovals,
    byAccount: accounts.map((account) => ({
      executorId: account.executorId,
      accountId: account.accountId,
      currency: account.currency,
      equity: account.equity,
      unrealizedPnl: projectedAccounts.find((candidate) => candidate.executorId === account.executorId && candidate.accountId === account.accountId)?.unrealizedPnl ?? '',
      exposure: projectedAccounts.find((candidate) => candidate.executorId === account.executorId && candidate.accountId === account.accountId)?.exposure ?? '',
    })),
  };
  const clockProjection = snapshot.clock;
  const clock: ClockView = {
    status: clockProjection?.status ?? 'idle',
    scheduleKind: clockProjection?.scheduleKind ?? null,
    ...(clockProjection?.schedule === undefined ? {} : { schedule: clockProjection.schedule }),
    nextAt: clockProjection?.nextAt ?? null,
    lastTickAt: clockProjection?.lastTickAt ?? null,
    lastCause: clockProjection?.lastCause ?? null,
    coalescedCount: clockProjection?.coalescedCount ?? 0,
    barCount: clockProjection?.barCount ?? 0,
  };
  const reconcile: ReconcileView[] = readList(snapshot.reconcile).map((row) => ({
    status: row.status,
    executorId: row.executorId,
    accountId: row.accountId,
    diff: row.diff.map((entry) => ({ field: entry.field, local: entry.local, external: entry.external ?? entry.exchange ?? '' })),
    ...(row.source === undefined ? {} : { source: row.source }),
    ...(row.resolvedBy === undefined ? {} : { resolvedBy: row.resolvedBy }),
    ...(row.seq === undefined ? {} : { seq: row.seq }),
  }));

  const link: ExecutorSessionLinkView = {
    status: snapshot.link?.status ?? 'none',
    ...(snapshot.link?.sessionId === undefined ? {} : { sessionId: snapshot.link.sessionId }),
  };
  return {
    executorSessionId: input.executorSessionId,
    asOfSeq: input.asOfSeq,
    status: input.status,
    title: input.title,
    clock,
    accounts,
    executors,
    actions,
    inbox,
    orders,
    fills,
    positions,
    portfolio,
    approvals,
    reconcile,
    link,
    activity: input.activity ?? [],
    turns: input.turns ?? [],
    history: input.history ?? { firstSeq: 0, hasMore: false, totalEvents: 0, loadedEvents: 0 },
  };
}

export function pendingInboxOf(view: ExecutorSessionView): readonly InboxView[] {
  return view.inbox.filter((item) => item.status === 'pending');
}
