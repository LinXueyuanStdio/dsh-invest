/**
 * 「交易动态」的纯投影:只回答问题,不碰 DOM 与语言。
 *
 * 输入只有 `ExecutorSessionView`(+ 宿主补的账户汇总),所以同一个 view 在测试、
 * 页面轮询与只读导出里得到同一张表。文案统一给字典 key,由组件用当前语言求值;
 * 券商/用户数据(action 名、reason、code)原样透传,绝不翻译。
 *
 * 账户筛选与核心同一条语义:**空选择 = 全部**;审批**从不**按账户过滤
 * (与 `pendingApprovalOf` 一致——筛掉的账户上的 live 审批不能静默消失)。
 * @module dsh-invest-executor-context/client/model
 */
import type {
  ActivityEventView, ApprovalView, ExecutorSessionView, OrderView,
} from 'dsh-invest-executor-api';
import type { ExecutorAccountStat } from 'dsh-invest-executor-ui';

/** 语气:只决定颜色,不决定文案。 */
export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted';

/** 交易流的行类型(也是筛选的判据)。 */
export type DynamicsKind = 'action' | 'order' | 'fill' | 'risk' | 'venue' | 'reconcile' | 'session' | 'error';

/** 交易流筛选。 */
export type DynamicsFilter = 'all' | 'orders' | 'fills' | 'actions';

const OPEN_ORDER_STATUSES: ReadonlySet<string> = new Set(['new', 'intent', 'submitted', 'ack', 'partial']);

/** 一个账户的可读投影。数值缺席是 `null`,不是 0。 */
export interface AccountRow {
  readonly accountId: string;
  readonly executorId: string;
  readonly label: string;
  readonly venue: string;
  readonly kind: string;
  readonly mode: string;
  readonly currency: string;
  readonly equity: number | null;
  readonly pnl: number | null;
  readonly dayPnl: number | null;
  readonly positionsValue: number | null;
  readonly exposure: number | null;
}

/** 按币种汇总的一组读数。 */
export interface CurrencyTotal {
  readonly currency: string;
  readonly equity: number | null;
  readonly pnl: number | null;
  readonly dayPnl: number | null;
  readonly positionsValue: number | null;
}

/** KPI 汇总;多币种时 `currency = null` 且三个金额不合并。 */
export interface AccountTotals {
  readonly currency: string | null;
  readonly equity: number | null;
  readonly pnl: number | null;
  readonly dayPnl: number | null;
  readonly positionsValue: number | null;
  readonly accounts: number;
  readonly openOrders: number;
  readonly pendingApprovals: number;
  readonly fills: number;
  readonly perCurrency: readonly CurrencyTotal[];
}

/** 权益构成的一段。 */
export interface CompositionSegment {
  readonly accountId: string;
  readonly label: string;
  readonly currency: string;
  readonly value: number;
  readonly share: number;
}

/** 权益构成;多币种时不合并,`segments` 为空。 */
export interface Composition {
  readonly mixed: boolean;
  readonly currency: string;
  readonly total: number;
  readonly metric: 'positionsValue' | 'equity';
  readonly segments: readonly CompositionSegment[];
}

/** 一行交易流。 */
export interface DynamicsRow {
  readonly id: string;
  readonly seq: number | null;
  readonly time: number | null;
  readonly kind: DynamicsKind;
  readonly tone: Tone;
  /** 字典 key;组件用当前语言求值。 */
  readonly titleKey: string;
  /** 券商/动作数据,原样显示(例如 `order.place`、委托 id)。 */
  readonly label?: string;
  /** 券商/用户数据,原样显示(例如原因、错误码)。 */
  readonly detail?: string;
  readonly instrument?: string;
  readonly side?: 'buy' | 'sell';
  readonly qty?: string;
  readonly price?: string;
  readonly fee?: string;
  readonly actor?: string;
  readonly accountId?: string;
  readonly mode?: string;
  readonly source?: string;
  readonly status?: string;
  readonly latencyMs?: number;
}

/** 一个持仓行。 */
export interface PositionRow {
  readonly id: string;
  readonly accountId: string;
  readonly instrument: string;
  readonly side: 'long' | 'short' | null;
  readonly qty: string;
  readonly avg: string;
  readonly pnl: number | null;
  readonly value: number | null;
}

/** 待处理的审批。 */
export interface PendingApprovalRow {
  readonly actionId: string;
  readonly order: string;
  readonly reason?: string;
  readonly notional?: string;
  readonly policy?: string;
  readonly remainingMs: number;
}

/** 待处理的委托。 */
export interface PendingOrderRow {
  readonly clientOrderId: string;
  readonly accountId: string;
  readonly instrument?: string;
  readonly side?: 'buy' | 'sell';
  readonly qty: string;
  readonly price: string;
  readonly status: string;
  readonly time: number | null;
}

/** 待处理的对账残差。 */
export interface PendingReconcileRow {
  readonly id: string;
  readonly accountId: string;
  readonly status: 'drift' | 'failed';
  readonly fields: number;
}

/** 待处理聚合。 */
export interface Pending {
  readonly approvals: readonly PendingApprovalRow[];
  readonly orders: readonly PendingOrderRow[];
  readonly reconciles: readonly PendingReconcileRow[];
  readonly openOrders: number;
  readonly drift: number;
}

/** 一天(或时间未知)的交易流分组。 */
export interface TapeGroup {
  readonly key: string;
  readonly time: number | null;
  readonly rows: readonly DynamicsRow[];
}

/** 虚拟交易流中的日期分隔项。 */
export interface TapeDayItem {
  readonly kind: 'day';
  readonly key: string;
  readonly time: number | null;
}

/** 虚拟交易流中的事件行。 */
export interface TapeRowItem {
  readonly kind: 'row';
  readonly key: string;
  readonly row: DynamicsRow;
}

export type TapeItem = TapeDayItem | TapeRowItem;

/**
 * 把按天分组拍平成日期头 + 事件行的单一序列，供行窗口使用。
 * @param groups - `groupByDay` 的结果。
 * @returns 稳定的 day/row 序列。
 */
export function flattenTape(groups: readonly TapeGroup[]): readonly TapeItem[] {
  const items: TapeItem[] = [];
  groups.forEach((group, index) => {
    items.push({ kind: 'day', key: `day-${index}`, time: group.time });
    for (const row of group.rows) items.push({ kind: 'row', key: `row-${row.id}`, row });
  });
  return items;
}

/** 页签一次渲染需要的全部数据。 */
export interface DynamicsModel {
  readonly accounts: readonly AccountRow[];
  readonly totals: AccountTotals;
  readonly composition: Composition;
  readonly rows: readonly DynamicsRow[];
  readonly totalRows: number;
  readonly positions: readonly PositionRow[];
  readonly pending: Pending;
}

function numberOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function textOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value === '' ? undefined : value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function keepAccount(selected: readonly string[], accountId: string | undefined): boolean {
  if (selected.length === 0) return true;
  if (accountId === undefined || accountId === '') return true;
  return selected.includes(accountId);
}

function sumOf(rows: readonly AccountRow[], pick: (row: AccountRow) => number | null): number | null {
  let sum = 0;
  let seen = false;
  for (const row of rows) {
    const value = pick(row);
    if (value === null) continue;
    sum += value;
    seen = true;
  }
  return seen ? sum : null;
}

/**
 * 账户投影:stats(宿主汇总)优先,其次 portfolio.byAccount,最后 account.equity。
 * @param view - 会话视图。
 * @param selected - 选中的账户;空数组表示全部。
 * @param stats - 宿主读到的账户汇总。
 * @returns 可见账户行。
 */
export function accountRows(
  view: ExecutorSessionView,
  selected: readonly string[],
  stats?: Readonly<Record<string, ExecutorAccountStat>>,
): readonly AccountRow[] {
  return view.accounts
    .filter((account) => keepAccount(selected, account.accountId))
    .map((account) => {
      const stat = stats?.[account.accountId];
      const slice = view.portfolio.byAccount.find((entry) => entry.accountId === account.accountId);
      const executor = view.executors.find((entry) => entry.executorId === account.executorId);
      return {
        accountId: account.accountId,
        executorId: account.executorId,
        label: account.label,
        venue: account.venue,
        kind: executor?.kind ?? '',
        mode: account.mode,
        currency: account.currency ?? '',
        equity: stat?.equity ?? numberOf(slice?.equity) ?? numberOf(account.equity),
        pnl: stat?.pnl ?? numberOf(slice?.unrealizedPnl),
        dayPnl: stat?.dayPnl ?? null,
        positionsValue: stat?.positionsValue ?? null,
        exposure: numberOf(slice?.exposure),
      };
    });
}

/**
 * 账户行 → KPI 汇总。
 * @param view - 会话视图(订单/成交/审批计数)。
 * @param rows - 可见账户行。
 * @param selected - 选中的账户;空数组表示全部。
 * @returns 汇总。
 */
export function accountTotals(
  view: ExecutorSessionView,
  rows: readonly AccountRow[],
  selected: readonly string[],
): AccountTotals {
  const currencies = [...new Set(rows.map((row) => row.currency))];
  const mixed = currencies.length > 1;
  const perCurrency = currencies.map((currency) => {
    const scoped = rows.filter((row) => row.currency === currency);
    return {
      currency,
      equity: sumOf(scoped, (row) => row.equity),
      pnl: sumOf(scoped, (row) => row.pnl),
      dayPnl: sumOf(scoped, (row) => row.dayPnl),
      positionsValue: sumOf(scoped, (row) => row.positionsValue),
    };
  });
  const only = mixed ? undefined : perCurrency[0];
  const orders = view.orders.filter((order) => keepAccount(selected, order.accountId));
  const fills = view.fills.filter((fill) => keepAccount(selected, fill.accountId));
  return {
    currency: mixed ? null : (only?.currency ?? ''),
    equity: only?.equity ?? null,
    pnl: only?.pnl ?? null,
    dayPnl: only?.dayPnl ?? null,
    positionsValue: only?.positionsValue ?? null,
    accounts: rows.length,
    openOrders: orders.filter((order) => OPEN_ORDER_STATUSES.has(order.status)).length,
    // 审批从不按账户过滤。
    pendingApprovals: view.approvals.filter((approval) => approval.outcome === undefined).length,
    fills: fills.length,
    perCurrency,
  };
}

/**
 * 权益构成:单币种才画堆叠条;优先用持仓市值,没有时退回权益。
 * @param rows - 可见账户行。
 * @param totals - 汇总(判多币种)。
 * @returns 构成。
 */
export function compositionOf(rows: readonly AccountRow[], totals: AccountTotals): Composition {
  const metric = rows.some((row) => row.positionsValue !== null) ? 'positionsValue' : 'equity';
  if (totals.currency === null) {
    return { mixed: true, currency: '', total: 0, metric, segments: [] };
  }
  const valued = rows
    .map((row) => ({
      accountId: row.accountId,
      label: row.label,
      currency: row.currency,
      value: metric === 'positionsValue' ? row.positionsValue : row.equity,
    }))
    .filter((row): row is { accountId: string; label: string; currency: string; value: number } => row.value !== null && row.value > 0)
    .sort((one, other) => other.value - one.value);
  const total = valued.reduce((sum, row) => sum + row.value, 0);
  return {
    mixed: false,
    currency: totals.currency,
    total,
    metric,
    segments: valued.map((row) => ({ ...row, share: total > 0 ? row.value / total : 0 })),
  };
}

/**
 * 持仓行:按账户筛选,按市值(或数量×均价)从大到小。
 * @param view - 会话视图。
 * @param selected - 选中的账户。
 * @returns 持仓行。
 */
export function positionRows(view: ExecutorSessionView, selected: readonly string[]): readonly PositionRow[] {
  return view.positions
    .filter((position) => keepAccount(selected, position.accountId))
    .map((position) => {
      const qty = numberOf(position.qty);
      const side: PositionRow['side'] = qty === null || qty === 0 ? null : qty > 0 ? 'long' : 'short';
      const value = numberOf(position.notional)
        ?? (qty !== null && numberOf(position.mark) !== null ? Math.abs(qty * (numberOf(position.mark) as number)) : null)
        ?? (qty !== null && numberOf(position.avg) !== null ? Math.abs(qty * (numberOf(position.avg) as number)) : null);
      return {
        id: `${position.accountId}:${position.instrument}`,
        accountId: position.accountId,
        instrument: position.instrument,
        side,
        qty: position.qty,
        avg: position.avg,
        pnl: numberOf(position.unrealizedPnl),
        value,
      };
    })
    .sort((one, other) => (other.value ?? 0) - (one.value ?? 0) || one.instrument.localeCompare(other.instrument));
}

function approvalRow(approval: ApprovalView): PendingApprovalRow {
  return {
    actionId: approval.actionId,
    order: approval.order ?? '',
    ...(approval.reason === undefined ? {} : { reason: approval.reason }),
    ...(approval.notional === undefined ? {} : { notional: approval.notional }),
    ...(approval.policy === undefined ? {} : { policy: approval.policy }),
    remainingMs: Math.max(0, approval.remainingMs),
  };
}

function pendingOrderRow(order: OrderView): PendingOrderRow {
  return {
    clientOrderId: order.clientOrderId,
    accountId: order.accountId,
    ...(order.instrument === undefined ? {} : { instrument: order.instrument }),
    ...(order.side === undefined ? {} : { side: order.side }),
    qty: order.qty,
    price: order.price,
    status: order.status,
    time: order.time ?? null,
  };
}

/**
 * 待处理:审批(不过滤账户)+ 挂单 + 对账残差。
 * @param view - 会话视图。
 * @param selected - 选中的账户。
 * @returns 待处理聚合。
 */
export function pendingOf(view: ExecutorSessionView, selected: readonly string[]): Pending {
  const approvals = view.approvals.filter((approval) => approval.outcome === undefined).map(approvalRow);
  const orders = view.orders
    .filter((order) => keepAccount(selected, order.accountId) && OPEN_ORDER_STATUSES.has(order.status))
    .sort((one, other) => (other.time ?? 0) - (one.time ?? 0))
    .map(pendingOrderRow);
  const reconciles = view.reconcile
    .filter((row) => (row.status === 'drift' || row.status === 'failed') && keepAccount(selected, row.accountId))
    .map((row) => ({
      id: `${row.accountId}:${row.executorId}:${row.status}:${row.seq ?? 0}`,
      accountId: row.accountId,
      status: row.status as 'drift' | 'failed',
      fields: row.diff.length,
    }));
  return {
    approvals,
    orders,
    reconciles,
    openOrders: orders.length,
    drift: reconciles.length,
  };
}

/** 标题 key 的映射;没有映射的类型走 `unknown`。 */
const TITLES: Readonly<Record<string, string>> = {
  'action/call': 'executor.dynamics.event.action.call',
  'action/result': 'executor.dynamics.event.action.result',
  'action/rejected': 'executor.dynamics.event.action.rejected',
  'order/new': 'executor.dynamics.event.order.intent',
  'order/intent': 'executor.dynamics.event.order.intent',
  'order/submitted': 'executor.dynamics.event.order.submitted',
  'order/ack': 'executor.dynamics.event.order.ack',
  'order/partial': 'executor.dynamics.event.order.partial',
  'order/filled': 'executor.dynamics.event.order.filled',
  'order/canceled': 'executor.dynamics.event.order.canceled',
  'order/rejected': 'executor.dynamics.event.order.rejected',
  'order/expired': 'executor.dynamics.event.order.expired',
  'order/unknown': 'executor.dynamics.event.order.unknown',
  'order/reconciled': 'executor.dynamics.event.order.reconciled',
  'fill/fill': 'executor.dynamics.event.fill',
  'risk/assess': 'executor.dynamics.event.risk.assess',
  'risk/kill-switch': 'executor.dynamics.event.risk.killSwitch',
  'venue/call': 'executor.dynamics.event.venue.call',
  'venue/result': 'executor.dynamics.event.venue.result',
  'venue/error': 'executor.dynamics.event.venue.error',
  'reconcile/started': 'executor.dynamics.event.reconcile.started',
  'reconcile/drift': 'executor.dynamics.event.reconcile.drift',
  'reconcile/assigned': 'executor.dynamics.event.reconcile.assigned',
  'reconcile/resolved': 'executor.dynamics.event.reconcile.resolved',
  'reconcile/failed': 'executor.dynamics.event.reconcile.failed',
  'session/created': 'executor.dynamics.event.session.created',
  'session/running': 'executor.dynamics.event.session.running',
  'session/paused': 'executor.dynamics.event.session.paused',
  'session/stopped': 'executor.dynamics.event.session.stopped',
  'session/interrupted': 'executor.dynamics.event.session.interrupted',
  'session/failed': 'executor.dynamics.event.session.failed',
  'error/error': 'executor.dynamics.event.error',
};

/** 交易流只收交易相关事件;行情/clock/step 属于轨迹页。 */
const TAPE_TYPES = new Set([...Object.keys(TITLES), 'session/policy']);

function kindOf(type: string): DynamicsKind {
  const group = type.slice(0, type.indexOf('/'));
  switch (group) {
    case 'action': return 'action';
    case 'order': return 'order';
    case 'fill': return 'fill';
    case 'risk': return 'risk';
    case 'venue': return 'venue';
    case 'reconcile': return 'reconcile';
    case 'session': return 'session';
    default: return 'error';
  }
}

function toneOf(type: string, value?: string): Tone {
  if (type === 'risk/assess') {
    if (value === 'deny') return 'bad';
    if (value === 'ask') return 'warn';
    return value === 'allow' ? 'ok' : 'muted';
  }
  const status = value ?? type.slice(type.indexOf('/') + 1);
  if (type === 'error/error' || type === 'risk/kill-switch') return 'bad';
  if (/rejected|failed|error|drift|kill-switch/u.test(status)) return 'bad';
  if (/unknown|partial|expired|paused|interrupted|assess/u.test(status)) return 'warn';
  if (/filled|accepted|resolved|reconciled|running|submitted|ack/u.test(status)) return 'ok';
  if (/created|started|intent|call|assigned|repaired|policy/u.test(status)) return 'info';
  return 'muted';
}

function titleOf(type: string): string {
  return TITLES[type] ?? 'executor.dynamics.event.unknown';
}

function pickText(data: Record<string, unknown>, key: string): string | undefined {
  return textOf(data[key]);
}

function rowOfEvent(view: ExecutorSessionView, event: ActivityEventView): DynamicsRow | null {
  if (!TAPE_TYPES.has(event.type)) return null;
  const data = recordOf(event.data) ?? {};
  const target = recordOf(data['target']);
  const accountId = pickText(data, 'accountId') ?? (target === undefined ? undefined : pickText(target, 'accountId'));
  const clientOrderId = pickText(data, 'clientOrderId');
  const order = clientOrderId === undefined ? undefined : view.orders.find((entry) => entry.clientOrderId === clientOrderId);
  const fillId = pickText(data, 'fillId');
  const fill = fillId === undefined ? undefined : view.fills.find((entry) => entry.fillId === fillId);
  const type = event.type;
  const status = pickText(data, 'status') ?? pickText(data, 'verdict');
  const instrument = pickText(data, 'instrument') ?? order?.instrument ?? fill?.instrument;
  const side = order?.side ?? fill?.side;
  const label = type.startsWith('action/') || type.startsWith('venue/')
    ? pickText(data, 'name')
    : clientOrderId ?? fillId;
  const detail = pickText(data, 'reason') ?? pickText(data, 'text') ?? pickText(data, 'code');
  const mode = pickText(data, 'mode') ?? order?.mode ?? fill?.mode;
  const qty = pickText(data, 'qty') ?? textOf(order?.qty) ?? textOf(fill?.qty);
  const price = pickText(data, 'price') ?? textOf(order?.price) ?? textOf(fill?.price);
  const fee = pickText(data, 'fee') ?? textOf(fill?.fee);
  const actor = pickText(data, 'actor');
  const source = pickText(data, 'source');
  const latency = numberOf(data['latencyMs']);
  return {
    id: `${event.seq}:${type}`,
    seq: event.seq,
    time: Number.isFinite(event.time) ? event.time : null,
    kind: kindOf(type),
    tone: toneOf(type, status),
    titleKey: titleOf(type),
    ...(label === undefined ? {} : { label }),
    ...(detail === undefined ? {} : { detail }),
    ...(instrument === undefined ? {} : { instrument }),
    ...(side === undefined ? {} : { side }),
    ...(qty === undefined ? {} : { qty }),
    ...(price === undefined ? {} : { price }),
    ...(fee === undefined ? {} : { fee }),
    ...(actor === undefined ? {} : { actor }),
    ...(accountId === undefined ? {} : { accountId }),
    ...(mode === undefined ? {} : { mode }),
    ...(source === undefined ? {} : { source }),
    ...(status === undefined ? {} : { status }),
    ...(latency === null ? {} : { latencyMs: latency }),
  };
}

/** 没有事件流时的回退:收件箱 + 委托 + 成交各投影一遍。 */
function fallbackRows(view: ExecutorSessionView, selected: readonly string[]): readonly DynamicsRow[] {
  const rows: DynamicsRow[] = [];
  for (const item of view.inbox) {
    if (!keepAccount(selected, item.accountId)) continue;
    const settled = item.status === 'settled';
    rows.push({
      id: `inbox:${item.actionId}`,
      seq: null,
      time: Number.isFinite(item.time) ? item.time : null,
      kind: 'action',
      tone: item.result === 'rejected' ? 'bad' : item.result === 'unknown' ? 'warn' : settled ? 'ok' : 'info',
      titleKey: item.status === 'pending' ? 'executor.dynamics.event.action.call' : 'executor.dynamics.event.action.result',
      label: item.name,
      ...(item.rationale === undefined ? {} : { detail: item.rationale }),
      actor: item.actor,
      ...(item.accountId === undefined ? {} : { accountId: item.accountId }),
      mode: item.mode,
      ...(item.result === undefined ? {} : { status: item.result }),
    });
  }
  for (const order of view.orders) {
    if (!keepAccount(selected, order.accountId) || order.time === undefined) continue;
    rows.push({
      id: `order:${order.clientOrderId}`,
      seq: null,
      time: order.time,
      kind: 'order',
      tone: toneOf('order/submitted', order.status),
      titleKey: titleOf(`order/${order.status === 'cancelled' ? 'canceled' : order.status}`),
      label: order.clientOrderId,
      ...(order.instrument === undefined ? {} : { instrument: order.instrument }),
      ...(order.side === undefined ? {} : { side: order.side }),
      qty: order.qty,
      price: order.price,
      accountId: order.accountId,
      mode: order.mode,
      status: order.status,
    });
  }
  for (const fill of view.fills) {
    if (!keepAccount(selected, fill.accountId) || fill.time === undefined) continue;
    rows.push({
      id: `fill:${fill.fillId}`,
      seq: fill.seq ?? null,
      time: fill.time,
      kind: 'fill',
      tone: 'ok',
      titleKey: titleOf('fill/fill'),
      label: fill.fillId,
      ...(fill.instrument === undefined ? {} : { instrument: fill.instrument }),
      ...(fill.side === undefined ? {} : { side: fill.side }),
      qty: fill.qty,
      price: fill.price,
      ...(fill.fee === undefined ? {} : { fee: fill.fee }),
      accountId: fill.accountId,
      mode: fill.mode,
      source: fill.source,
    });
  }
  return rows.sort((one, other) => (other.time ?? 0) - (one.time ?? 0));
}

/**
 * 交易流:新到旧;没有 activity 时回退收件箱/委托/成交。
 * @param view - 会话视图。
 * @param selected - 选中的账户。
 * @param limit - 最多返回多少行。
 * @returns 行与总条数。
 */
export function dynamicsRows(
  view: ExecutorSessionView,
  selected: readonly string[],
  limit = 80,
): { readonly rows: readonly DynamicsRow[]; readonly total: number } {
  const projected: DynamicsRow[] = [];
  for (const event of [...view.activity].reverse()) {
    const row = rowOfEvent(view, event);
    if (row === null) continue;
    if (!keepAccount(selected, row.accountId)) continue;
    projected.push(row);
  }
  const all = projected.length > 0 ? projected : fallbackRows(view, selected);
  return { rows: all.slice(0, Math.max(0, limit)), total: all.length };
}

/**
 * 交易流筛选。
 * @param row - 行。
 * @param filter - 筛选。
 * @returns 是否保留。
 */
export function matchesFilter(row: DynamicsRow, filter: DynamicsFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'orders') return row.kind === 'order';
  if (filter === 'fills') return row.kind === 'fill';
  return row.kind !== 'order' && row.kind !== 'fill';
}

/**
 * 交易流搜索：标题 key、label、detail、instrument、id 都参与。
 * @param row - 交易流一行。
 * @param query - 搜索词；空白表示全部。
 * @returns 是否匹配。
 */
export function matchesTapeQuery(row: DynamicsRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle === '') return true;
  return [row.titleKey, row.label ?? '', row.detail ?? '', row.instrument ?? '', row.id]
    .some((value) => value.toLowerCase().includes(needle));
}

/**
 * 各筛选 chip 的行数（基于搜索后的行）。
 * @param rows - 搜索后的交易流。
 * @returns 每个筛选的计数。
 */
export function tapeFilterCounts(rows: readonly DynamicsRow[]): Record<DynamicsFilter, number> {
  return {
    all: rows.length,
    orders: rows.filter((row) => matchesFilter(row, 'orders')).length,
    fills: rows.filter((row) => matchesFilter(row, 'fills')).length,
    actions: rows.filter((row) => matchesFilter(row, 'actions')).length,
  };
}

/**
 * 按本地日期分组(行已新到旧)。
 * @param rows - 交易流行。
 * @returns 分组。
 */
export function groupByDay(rows: readonly DynamicsRow[]): readonly TapeGroup[] {
  const groups: TapeGroup[] = [];
  for (const row of rows) {
    const date = row.time === null ? null : new Date(row.time);
    const key = date === null ? 'unknown' : `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
    const last = groups.at(-1);
    if (last !== undefined && last.key === key) {
      (last.rows as DynamicsRow[]).push(row);
      continue;
    }
    groups.push({ key, time: row.time, rows: [row] });
  }
  return groups;
}

/**
 * 一次算完页签要的全部投影。
 * @param view - 会话视图。
 * @param selected - 选中的账户;空数组表示全部。
 * @param stats - 宿主读到的账户汇总。
 * @param limit - 交易流上限。
 * @returns 模型。
 */
export function buildDynamics(
  view: ExecutorSessionView,
  selected: readonly string[],
  stats?: Readonly<Record<string, ExecutorAccountStat>>,
  limit = 80,
): DynamicsModel {
  const positions = positionRows(view, selected);
  const valued = new Map<string, number>();
  for (const position of positions) {
    if (position.value === null) continue;
    valued.set(position.accountId, (valued.get(position.accountId) ?? 0) + Math.abs(position.value));
  }
  const accounts = accountRows(view, selected, stats).map((row) =>
    row.positionsValue !== null || !valued.has(row.accountId)
      ? row
      : { ...row, positionsValue: valued.get(row.accountId) as number });
  const totals = accountTotals(view, accounts, selected);
  const { rows, total } = dynamicsRows(view, selected, limit);
  return {
    accounts,
    totals,
    composition: compositionOf(accounts, totals),
    rows,
    totalRows: total,
    positions,
    pending: pendingOf(view, selected),
  };
}
