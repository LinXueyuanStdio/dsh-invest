import type { ActionCall, ActionListing, ActionTarget, ExecutorMode } from 'dsh-invest-executor';
export type { ActionCall } from 'dsh-invest-executor';
import type {
  ClockSchedule,
  ComposedAccount,
  ExecutorEvent,
  ExecutorSessionHeader,
} from 'dsh-invest-executor-session-format';
import type { ExecutorSessionSnapshot } from 'dsh-invest-executor-session-projection';

export type ExecutorSessionStatus = 'created' | 'running' | 'stopped' | 'failed';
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
  readonly timeInForces?: readonly string[];
  readonly postOnly?: boolean;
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
  /**
   * 执行器自带的市场身份（`TradingExecutor.marketType`：`spot` / `usdm` / `linear-usdt`…）。
   *
   * 读视图时从注册表注入，单一真源；执行器已不在注册表时缺席，票据因此不订盘口。
   */
  readonly marketType?: string;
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
  readonly orderType?: string;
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
  /** 执行模式；paper 的 accountId 是本次会话生成的，界面不该拿它当账户名。 */
  readonly mode: ExecutorMode;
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
  readonly status: 'drift' | 'resolved';
  readonly driftId: string;
  readonly decision: 'adopt' | 'ignore' | 'halt' | 'escalate';
  readonly policyId: string;
  readonly executorId?: string;
  readonly accountId?: string;
  readonly diff: readonly { readonly field: string; readonly local: string; readonly external: string }[];
  readonly outstanding?: boolean;
  readonly resolvedBy?: string;
  readonly seq: number;
}

export interface SubscriptionView {
  readonly subscriptionId: string;
  readonly agentSessionId: string;
  readonly kind: string;
  readonly key: unknown;
  readonly status: 'pending' | 'open' | 'closed';
  readonly requestedAt: number;
  readonly openedAt?: number;
  readonly closedAt?: number;
}

export interface InjectView {
  readonly injectionId: string;
  readonly subscriptionId: string;
  readonly agentSessionId: string;
  readonly source: { readonly kind: string; readonly key: string };
  readonly messageId: string;
  readonly status: 'prepared' | 'sent' | 'delivered' | 'failed';
  readonly agentSeq?: number;
  readonly reason?: string;
  readonly preparedAt: number;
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
  readonly mode?: 'paper' | 'live' | 'testnet' | 'backtest';
  /** 冻结的风控模式。 */
  readonly riskRuleId?: string;
  /** link/agent 的会话 id，按 opened 顺序。 */
  readonly sessionIds?: readonly string[];
  /** header 里声明的账户 id。 */
  readonly accountIds?: readonly string[];
  /** 首次 running 的时间。 */
  readonly startedAt?: number;
}

export interface ExecutorSessionLinkView {
  readonly status: 'none' | 'linked' | 'broken';
  /**
   * 仍连着的全部 agent session（按 opened 顺序）。
   *
   * 一个执行会话本来就有 N 个平等操作者；标题末尾的「已连接」要能列出并跳到每一条。
   * 缺席 = 空。
   */
  readonly sessionIds?: readonly string[];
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

/** 创建会话要的账户出生事实；`instruments` 缺省为空（订阅不改变出生名单）。 */
export interface ExecutorSessionAccountInput {
  readonly executorId: string;
  readonly pluginId: string;
  readonly kind: string;
  readonly mode: ExecutorMode;
  readonly venue: string;
  readonly accountId: string;
  readonly accountRef: string;
  readonly instruments?: readonly string[];
  readonly initialCash?: number;
  readonly leverage?: number;
}

/**
 * 创建一条会话的输入。宿主负责把这里的事实组装成 header（agents、strategy、
 * scheduler/risk policy 与 generation 都是宿主的默认值，不是客户端知识）。
 */
export interface ExecutorSessionCreateInput {
  /** 省略时由宿主生成（agent 不需要自己编 id）。 */
  readonly sessionId?: string;
  readonly accounts: readonly ExecutorSessionAccountInput[];
  readonly by?: string;
  readonly timezone?: string;
  /** 创建它的 agent session；写进 header.agents。 */
  readonly agentSessionId?: string;
  /** 创建它的策略；写进 header.strategy。 */
  readonly strategyId?: string;
  /** 会话目的；缺省是普通执行会话，`live` 是工作区级实盘会话。 */
  readonly purpose?: 'strategy' | 'live';
  readonly scheduler?: ClockSchedule;
  readonly riskMode?: string;
  readonly policies?: Readonly<Record<string, { readonly version: number; readonly value: unknown }>>;
}

export type ExecutorTurnStatus = 'open' | 'closed' | 'error' | 'aborted' | 'interrupted';

export interface ExecutorTurnView {
  readonly turn: number;
  /** Turn header anchor: the scheduler tick that opens this Turn. */
  readonly anchorSeq: number;
  /** Actual cycle/start seq. */
  readonly turnSeq: number;
  /** tickSeq from cycle/start; absent when the log cannot pair it. */
  readonly tickSeq: number | null;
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

export interface AttentionView {
  readonly kind: 'approval' | 'drift' | 'inject';
  readonly id: string;
  readonly since: number;
  readonly actionId?: string;
}

export interface ConnectivityView {
  readonly scheduler: 'running' | 'stopped' | 'unknown';
  readonly venue: 'ok' | 'error' | 'unknown';
  readonly watch: 'open' | 'closed' | 'unknown';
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
  readonly subscriptions: readonly SubscriptionView[];
  readonly injects: readonly InjectView[];
  readonly attention: readonly AttentionView[];
  readonly connectivity: ConnectivityView;
  readonly link: ExecutorSessionLinkView;
  /** 日志里的展示事件序列；对话/轨迹的事实源。 */
  readonly activity: readonly ActivityEventView[];
  /** 完整日志里的 Turn 轮廓；TurnNavigator 需要在未加载页时仍知道目标 seq。 */
  readonly turns?: readonly ExecutorTurnView[];
  /** activity 窗口在完整事件日志里的位置；老 fixture 可缺省。 */
  readonly history?: ExecutorHistoryWindow;
}

export class ExecutorApiError extends Error {
  constructor(readonly code: 'not-found' | 'missing-target' | 'bad-body' | 'foreign-action-target' | 'bad-from-seq', message: string) {
    super(`${code}: ${message}`);
    this.name = 'ExecutorApiError';
  }
}

/* ------------------------------------------------------------------ */
/* 从日志折叠出的 view                                                  */
/* ------------------------------------------------------------------ */

function plain(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function decimalOf(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

function numberField(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** opaque JSON 的展示文本：对象摊成 JSON，不做结构猜测。 */
function displayText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

function accountRefOf(
  header: ExecutorSessionHeader,
  target: ActionTarget,
): ComposedAccount | undefined {
  if (target.kind !== 'executor') return undefined;
  return header.accounts.find((entry) =>
    entry.executorId === target.executorId && entry.accountId === target.accountId);
}

function accountOf(
  entry: ComposedAccount,
  marketTypeOf: ((executorId: string) => string | undefined) | undefined,
): ExecutorView {
  const marketType = marketTypeOf?.(entry.executorId);
  return {
    executorId: entry.executorId,
    pluginId: entry.pluginId,
    kind: entry.kind,
    mode: entry.mode,
    accountId: entry.accountId,
    venue: entry.venue,
    health: 'ok',
    ...(marketType === undefined ? {} : { marketType }),
  };
}

function scheduleFromHeader(header: ExecutorSessionHeader): ClockSchedule | undefined {
  const value = plain(header.policies['scheduler']?.value);
  if (value === undefined) return undefined;
  const kind = value['kind'];
  if (kind === 'every' && typeof value['everyMs'] === 'number') return { kind: 'every', everyMs: value['everyMs'] };
  if (kind === 'cron' && typeof value['expression'] === 'string' && typeof value['timeZone'] === 'string') {
    return { kind: 'cron', expression: value['expression'], timeZone: value['timeZone'] };
  }
  if (kind === 'rrule' && typeof value['rrule'] === 'string') return { kind: 'rrule', rrule: value['rrule'] };
  return undefined;
}

interface SchedulerFacts {
  status: ClockView['status'];
  nextAt: number | null;
  lastTickAt: number | null;
  lastCause: ClockView['lastCause'];
  coalescedCount: number;
  barCount: number;
}

/** 调度事实全部在 `scheduler/*` 事件里；header 只提供周期。 */
function schedulerOf(events: readonly ExecutorEvent[], status: ExecutorSessionStatus): SchedulerFacts {
  let nextAt: number | null = null;
  let lastTickAt: number | null = null;
  let lastCause: ClockView['lastCause'] = null;
  let coalescedCount = 0;
  let barCount = 0;
  let running = false;
  let stopped = false;
  for (const event of events) {
    const data = plain(event.data);
    switch (event.type) {
      case 'scheduler/armed':
        running = true;
        stopped = false;
        nextAt = numberField(data?.['nextAt']) ?? nextAt;
        break;
      case 'scheduler/tick':
        running = true;
        lastTickAt = numberField(data?.['at']) ?? event.at;
        /*
         * tick 带 nextAt 时用它；没带（旧日志 / 假时钟）就保留上一次的 —— 之前这里
         * `?? null` 会把每个运行中的会话在第一次 tick 之后读成「没有下次调度」，
         * footer 的倒计时于是停在「—」，看起来像时钟自己停了。every 调度的旧日志
         * 仍能由客户端按 lastTickAt 往前滚。
         */
        nextAt = numberField(data?.['nextAt']) ?? nextAt;
        lastCause = typeof data?.['cause'] === 'string' ? data['cause'] as SchedulerFacts['lastCause'] : null;
        coalescedCount = numberField(data?.['coalescedCount']) ?? coalescedCount;
        barCount = numberField(data?.['barCount']) ?? barCount;
        break;
      case 'scheduler/coalesced':
        coalescedCount += 1;
        break;
      case 'scheduler/stopped':
        stopped = true;
        running = false;
        nextAt = null;
        break;
      default:
        break;
    }
  }
  const clock: ClockView['status'] = stopped ? 'stopped'
    : running ? 'running'
      : status === 'stopped' || status === 'failed' ? 'stopped' : 'idle';
  return { status: clock, nextAt, lastTickAt, lastCause, coalescedCount, barCount };
}

interface ActionFacts {
  readonly name: string;
  readonly actor: ActionActor;
  readonly admission: ActionAdmission;
  readonly target: ActionTarget;
  readonly args: unknown;
  readonly rationale?: string;
  readonly time: number;
  readonly result?: 'accepted' | 'rejected' | 'unknown';
}

/** actionId → 调用事实；审批与 inbox 都要回指被审/被调的动作。 */
function actionsOf(events: readonly ExecutorEvent[]): Map<string, ActionFacts> {
  const facts = new Map<string, ActionFacts>();
  for (const event of events) {
    if (event.type !== 'action/call') continue;
    const data = plain(event.data);
    const actionId = textOf(data?.['actionId']);
    const name = textOf(data?.['name']);
    const actor = data?.['actor'];
    const admission = data?.['admission'];
    const target = plain(data?.['target']);
    if (actionId === undefined || name === undefined) continue;
    if (actor !== 'human' && actor !== 'agent' && actor !== 'loop' && actor !== 'automation') continue;
    if (admission !== 'immediate' && admission !== 'next-step' && admission !== 'next-turn' && admission !== 'inject') continue;
    if (target === undefined) continue;
    const targetValue: ActionTarget = target['kind'] === 'executor'
      && typeof target['executorId'] === 'string' && typeof target['accountId'] === 'string'
      ? { kind: 'executor', executorId: target['executorId'], accountId: target['accountId'] }
      : { kind: 'compose' };
    facts.set(actionId, {
      name,
      actor,
      admission,
      target: targetValue,
      args: data?.['args'],
      ...(typeof data?.['rationale'] === 'string' ? { rationale: data['rationale'] } : {}),
      time: event.at,
    });
    continue;
  }
  for (const event of events) {
    const data = plain(event.data);
    const actionId = textOf(data?.['actionId']);
    if (actionId === undefined) continue;
    const factsOfAction = facts.get(actionId);
    if (factsOfAction === undefined) continue;
    const result = event.type === 'action/result'
      ? (data?.['status'] === 'accepted' || data?.['status'] === 'rejected' || data?.['status'] === 'unknown'
        ? data['status'] as ActionFacts['result'] : 'unknown')
      : event.type === 'action/rejected' ? 'rejected' : undefined;
    if (result === undefined) continue;
    facts.set(actionId, { ...factsOfAction, result });
  }
  return facts;
}

/** book/snapshot 的仓位/余额是本仓写入的已知形状（adapter 侧），坏行只丢自己。 */
interface BookFacts {
  readonly positions: readonly PositionView[];
  readonly balances: Readonly<Record<string, { currency: string | null; cash: string | null; equity: string | null }>>;
}

function bookOf(snapshot: ExecutorSessionSnapshot): BookFacts {
  const book = snapshot.book;
  if (book === undefined) return { positions: [], balances: {} };
  const positions: PositionView[] = [];
  for (const row of Array.isArray(book.positions) ? book.positions : []) {
    const position = plain(row);
    if (position === undefined) continue;
    const instrument = textOf(position['instrument']);
    if (instrument === undefined) continue;
    const qty = numberField(position['qty']);
    const avg = numberField(position['avg']);
    const mark = numberField(position['mark']) ?? numberField(position['markPrice']);
    const notional = numberField(position['notional']) ?? (qty === undefined || mark === undefined ? undefined : qty * mark);
    const unrealized = qty === undefined || avg === undefined || mark === undefined ? undefined : (mark - avg) * qty;
    positions.push({
      executorId: book.executorId,
      accountId: book.accountId,
      instrument,
      mode: 'paper',
      qty: decimalOf(position['qty']),
      avg: decimalOf(position['avg']),
      ...(mark === undefined ? {} : { mark: String(mark) }),
      ...(notional === undefined ? {} : { notional: String(notional) }),
      ...(unrealized === undefined ? {} : { unrealizedPnl: String(unrealized) }),
    });
  }
  const balances: Record<string, { currency: string | null; cash: string | null; equity: string | null }> = {};
  const raw = plain(book.balances);
  if (raw !== undefined) {
    balances[book.accountId] = {
      currency: textOf(raw['currency']) ?? null,
      cash: typeof raw['cash'] === 'number' ? String(raw['cash']) : null,
      equity: typeof raw['equity'] === 'number' ? String(raw['equity']) : null,
    };
  }
  return { positions, balances };
}

/** 一条 `action/call` 里的下单参数 → 审批卡上的拟下单行；只读，不写入任何事实。 */
function approvalOrderView(
  action: ActionFacts,
  approvalId: string,
  fallbackMode: ExecutorMode,
): OrderView | undefined {
  if (action.target.kind !== 'executor') return undefined;
  const args = plain(action.args);
  const instrument = textOf(args?.['instrument']);
  const side = args?.['side'];
  if (instrument === undefined || (side !== 'buy' && side !== 'sell')) return undefined;
  const type = args?.['type'] ?? args?.['orderType'];
  return {
    clientOrderId: approvalId,
    executorId: action.target.executorId,
    accountId: action.target.accountId,
    mode: fallbackMode,
    status: 'intent',
    qty: decimalOf(args?.['qty']) || '0',
    price: decimalOf(args?.['price']),
    instrument,
    side,
    ...(typeof type === 'string' && type !== '' ? { orderType: type } : {}),
    ...(typeof args?.['reduceOnly'] === 'boolean' ? { reduceOnly: args['reduceOnly'] } : {}),
    ...(typeof args?.['leverage'] === 'number' ? { leverage: args['leverage'] } : {}),
    time: action.time,
  };
}

export interface ExecutorSessionViewInput {
  readonly executorSessionId: string;
  readonly header: ExecutorSessionHeader;
  readonly snapshot: ExecutorSessionSnapshot;
  /** 完整日志：action 回指与调度事实不在快照里，只能从事件读。 */
  readonly events: readonly ExecutorEvent[];
  readonly actions: readonly ActionListingWithCapabilities[];
  readonly now: number;
  readonly labels?: Readonly<Record<string, string>>;
  readonly executorHealth?: Readonly<Record<string, 'ok' | 'degraded'>>;
  /** 执行器 id → 它自带的市场身份；视图不落盘，每次投影现取。 */
  readonly executorMarketTypeOf?: (executorId: string) => string | undefined;
  /** 执行器 id → 记账币；账户还没有 book 快照时用它给 currency 兜底。 */
  readonly executorSettleCurrencyOf?: (executorId: string) => string | undefined;
  readonly activity?: readonly ActivityEventView[];
  readonly turns?: readonly ExecutorTurnView[];
  readonly history?: ExecutorHistoryWindow;
}

export function createExecutorSessionView(input: ExecutorSessionViewInput): ExecutorSessionView {
  const { header, snapshot } = input;
  const eventTimes = new Map(input.events.map((event) => [event.seq, event.at]));
  const book = bookOf(snapshot);
  const actionsFacts = actionsOf(input.events);
  const modeOf = (target: ActionTarget): ExecutorMode => target.kind === 'executor'
    ? header.accounts.find((entry) => entry.executorId === target.executorId && entry.accountId === target.accountId)?.mode ?? 'paper'
    : 'paper';

  const executors = header.accounts.map((entry) => accountOf(entry, input.executorMarketTypeOf));
  const accounts: AccountView[] = header.accounts.map((entry) => {
    const balance = book.balances[entry.accountId];
    return {
      accountId: entry.accountId,
      executorId: entry.executorId,
      label: input.labels?.[entry.executorId] ?? `${entry.pluginId}/${entry.kind}`,
      mode: entry.mode,
      venue: entry.venue,
      equity: balance?.equity ?? (entry.initialCash === undefined ? null : String(entry.initialCash)),
      currency: balance?.currency ?? input.executorSettleCurrencyOf?.(entry.executorId) ?? null,
    };
  });

  const actions: ActionView[] = input.actions.map((listing) => {
    const ref = accountRefOf(header, listing.target);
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

  const inbox: InboxView[] = [];
  for (const [actionId, action] of actionsFacts) {
    const mode = modeOf(action.target);
    const ref = accountRefOf(header, action.target);
    inbox.push({
      actionId,
      name: action.name,
      target: action.target,
      status: action.result === undefined ? 'pending' : 'settled',
      ...(action.result === undefined ? {} : { result: action.result }),
      actor: action.actor,
      admission: action.admission,
      mode,
      kind: ref?.kind ?? 'compose',
      pluginId: ref?.pluginId ?? 'compose',
      ...(action.target.kind === 'executor'
        ? { executorId: action.target.executorId, accountId: action.target.accountId }
        : {}),
      time: action.time,
      ...(action.rationale === undefined ? {} : { rationale: action.rationale }),
    });
  }
  inbox.sort((left, right) => right.time - left.time);

  const orders: OrderView[] = Object.values(snapshot.orders).map((order) => {
    const time = eventTimes.get(order.asOfSeq);
    return {
      clientOrderId: order.clientOrderId,
      executorId: order.executorId ?? '',
      accountId: order.accountId ?? '',
      mode: order.mode ?? 'paper',
      status: order.status,
      qty: decimalOf(order.qty),
      price: decimalOf(order.price),
      ...(order.filledQty === undefined || order.filledQty === 0 ? {} : { filledQty: decimalOf(order.filledQty) }),
      ...(order.venueOrderId === undefined && order.orderId === undefined
        ? {}
        : { venueOrderId: order.venueOrderId ?? order.orderId }),
      ...(order.instrument === undefined ? {} : { instrument: order.instrument }),
      ...(order.side === undefined ? {} : { side: order.side }),
      ...(order.orderType === undefined ? {} : { orderType: order.orderType }),
      ...(order.reduceOnly === undefined ? {} : { reduceOnly: order.reduceOnly }),
      ...(order.leverage === undefined ? {} : { leverage: order.leverage }),
      ...(order.source === undefined ? {} : { source: order.source }),
      ...(time === undefined ? {} : { time }),
    };
  });
  const fills: FillView[] = Object.values(snapshot.fills).map((fill) => {
    const time = eventTimes.get(fill.asOfSeq);
    return {
      fillId: fill.fillId,
      orderId: fill.orderId,
      executorId: fill.executorId ?? '',
      accountId: fill.accountId ?? '',
      mode: fill.mode ?? 'paper',
      qty: decimalOf(fill.qty),
      price: decimalOf(fill.price),
      ...(fill.fee === undefined ? {} : { fee: decimalOf(fill.fee) }),
      source: fill.source,
      seq: fill.asOfSeq,
      ...(time === undefined ? {} : { time }),
    };
  });

  const approvals: ApprovalView[] = snapshot.approvals.map((approval) => {
    const action = actionsFacts.get(approval.actionId);
    const target = action?.target ?? { kind: 'compose' };
    const decided = approval.status !== 'pending';
    const outcome = approval.status === 'approved' || approval.status === 'rejected'
      ? approval.status
      : approval.status === 'withdrawn' ? 'rejected' : undefined;
    const orderView = action === undefined ? undefined
      : approvalOrderView(action, approval.approvalId, modeOf(target));
    return {
      actionId: approval.actionId,
      target,
      ...(orderView === undefined ? {} : { orderView }),
      ...(approval.reason === undefined ? {} : { reason: approval.reason }),
      remainingMs: decided ? 0 : Math.max(0, approval.dueAt - input.now),
      policy: approval.policyId,
      ...(outcome === undefined ? {} : { outcome }),
      ...(approval.by === undefined ? {} : { decidedBy: approval.by }),
      ...(approval.status === 'withdrawn' ? { decisionSource: 'withdrawn' } : approval.by === undefined ? {} : { decisionSource: approval.by }),
      deadline: approval.dueAt,
    };
  });

  const reconcile: ReconcileView[] = snapshot.reconcile.map((row) => {
    const local = displayText(row.local);
    const external = displayText(row.venue);
    const field = row.field ?? row.class ?? '';
    return {
      status: row.status,
      driftId: row.driftId,
      decision: row.decision,
      policyId: row.policyId,
      ...(row.executorId === undefined ? {} : { executorId: row.executorId }),
      ...(row.accountId === undefined ? {} : { accountId: row.accountId }),
      diff: field === '' && local === '' && external === '' ? [] : [{ field, local, external }],
      ...(row.outstanding === undefined ? {} : { outstanding: row.outstanding }),
      ...(row.resolvedBy === undefined ? {} : { resolvedBy: row.resolvedBy }),
      seq: row.asOfSeq,
    };
  });

  const subscriptions: SubscriptionView[] = snapshot.subscriptions.map((row) => ({
    subscriptionId: row.subscriptionId ?? row.actionId,
    agentSessionId: row.agentSessionId,
    kind: row.kind,
    key: row.key,
    status: row.status,
    requestedAt: row.requestedAt,
    ...(row.openedAt === undefined ? {} : { openedAt: row.openedAt }),
    ...(row.closedAt === undefined ? {} : { closedAt: row.closedAt }),
  }));

  const injects: InjectView[] = snapshot.injects.map((row) => ({
    injectionId: row.injectionId,
    subscriptionId: row.subscriptionId,
    agentSessionId: row.agentSessionId,
    source: { kind: row.source.kind, key: row.source.key },
    messageId: row.messageId,
    status: row.status,
    ...(row.agentSeq === undefined ? {} : { agentSeq: row.agentSeq }),
    ...(row.reason === undefined ? {} : { reason: row.reason }),
    preparedAt: row.preparedAt,
  }));

  const openStatuses = new Set(['intent', 'ack', 'partial', 'unknown']);
  const openOrders = orders.filter((order) => openStatuses.has(order.status)).length;
  const pendingApprovals = approvals.filter((approval) => approval.outcome === undefined).length;
  const currencies = [...new Set(accounts.flatMap((account) => account.currency === null ? [] : [account.currency]))];
  const equityTotal = accounts.reduce((sum, account) => sum + (Number(account.equity) || 0), 0);
  /*
   * 一条 book 只对应一个账户；按 accountId 把仓位归到各自的切片。空账本不是
   * 「读不到」：没有持仓时浮盈与敞口就是 0，把空字符串留给界面会让账户行永远
   * 显示「尚未读到」。
   */
  const sliceOf = (account: AccountView): PortfolioSlice => {
    const rows = book.positions.filter((position) => position.accountId === account.accountId);
    /*
     * 纸上账户一出生就是空仓，没有 book 也能断言 0；实盘/测试网没有 book 是
     * 「还没读到账户」，不能把未知写成 0 —— 那会让用户以为没有敞口。
     */
    const unknown = rows.length === 0 && snapshot.book === undefined && account.mode !== 'paper';
    const total = (pick: (position: PositionView) => string | undefined): string => {
      if (rows.length === 0) return unknown ? '' : '0.00';
      const values = rows.map(pick);
      if (values.some((value) => value === undefined)) return '';
      return values.reduce<number>((sum, value) => sum + (Number(value) || 0), 0).toFixed(2);
    };
    return {
      executorId: account.executorId,
      accountId: account.accountId,
      mode: account.mode,
      currency: account.currency,
      equity: account.equity,
      unrealizedPnl: total((position) => position.unrealizedPnl),
      exposure: total((position) => position.notional),
    };
  };
  const byAccount = accounts.map(sliceOf);
  const totalOf = (pick: (slice: PortfolioSlice) => string): string => {
    if (byAccount.some((slice) => pick(slice) === '')) return '';
    return byAccount.reduce<number>((sum, slice) => sum + (Number(pick(slice)) || 0), 0).toFixed(2);
  };
  const portfolio: PortfolioView = {
    asOfSeq: snapshot.asOfSeq,
    currency: currencies.length === 0 ? '' : currencies.length === 1 ? currencies[0]! : 'mixed',
    equity: accounts.some((account) => account.equity !== null) ? String(equityTotal) : '',
    unrealizedPnl: totalOf((slice) => slice.unrealizedPnl),
    exposure: totalOf((slice) => slice.exposure),
    openOrders,
    pendingApprovals,
    byAccount,
  };

  const schedule = scheduleFromHeader(header);
  const scheduler = schedulerOf(input.events, snapshot.state);
  const clock: ClockView = {
    status: scheduler.status,
    scheduleKind: schedule?.kind ?? null,
    ...(schedule === undefined ? {} : { schedule }),
    nextAt: scheduler.nextAt,
    lastTickAt: scheduler.lastTickAt,
    lastCause: scheduler.lastCause,
    coalescedCount: scheduler.coalescedCount,
    barCount: scheduler.barCount,
  };

  const agents = [...snapshot.agents];
  const link: ExecutorSessionLinkView = agents.length === 0
    ? { status: 'none' }
    : { status: 'linked', sessionIds: agents };

  return {
    executorSessionId: input.executorSessionId,
    asOfSeq: snapshot.asOfSeq,
    status: snapshot.state,
    title: snapshot.title ?? '',
    clock,
    accounts,
    executors,
    actions,
    inbox,
    orders,
    fills,
    positions: book.positions,
    portfolio,
    approvals,
    reconcile,
    subscriptions,
    injects,
    attention: snapshot.attention.map((row) => ({
      kind: row.kind,
      id: row.id,
      since: row.since,
      ...(row.actionId === undefined ? {} : { actionId: row.actionId }),
    })),
    connectivity: snapshot.connectivity,
    link,
    activity: input.activity ?? [],
    turns: input.turns ?? [],
    history: input.history ?? { firstSeq: 0, hasMore: false, totalEvents: 0, loadedEvents: 0 },
  };
}
