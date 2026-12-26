/**
 * 「交易动态」的纯投影:只回答问题,不碰 DOM 与语言。
 *
 * 输入只有 `ExecutorSessionView`(+ 宿主补的账户汇总),所以同一个 view 在测试、
 * 页面轮询与只读导出里得到同一份读数。文案统一给字典 key,由组件用当前语言求值;
 * 券商/用户数据(action 名、reason、code)原样透传,绝不翻译。
 *
 * 账户筛选与核心同一条语义:**空选择 = 全部**;审批**从不**按账户过滤
 * (与 `pendingApprovalOf` 一致——筛掉的账户上的 live 审批不能静默消失)。
 * @module dsh-invest-executor-context/client/model
 */
import type { ApprovalView, ExecutorSessionView, FillView, OrderView, PositionView } from 'dsh-invest-executor-api';
import { resolveExecutorUi, resolveSymbolIdentity, type ExecutorAccountStat, type SymbolIdentity } from 'dsh-invest-executor-ui';

/** 语气:只决定颜色,不决定文案。 */
export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted' | 'up' | 'down';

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

export interface PositionRow {
  readonly id: string;
  readonly accountId: string;
  readonly instrument: PositionView['instrument'];
  readonly position: PositionView;
  readonly symbol: SymbolIdentity;
  readonly side: 'long' | 'short' | null;
  readonly pnl: number | null;
  readonly value: number | null;
  readonly valueCurrency: string;
  readonly currency: string;
  readonly accountLabel: string;
}

/** 扇区保存所覆盖的持仓，图例点选后可直接定位到下方列表。 */
export interface AllocationSlice {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly ids: readonly string[];
}

export type AllocationMode = 'positions' | 'equity';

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
  readonly status: 'drift';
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

/** 页签一次渲染需要的全部数据。 */
export interface DynamicsModel {
  readonly accounts: readonly AccountRow[];
  readonly totals: AccountTotals;
  readonly recentFills: readonly FillView[];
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

function keepAccount(selected: readonly string[], accountId: string | undefined): boolean {
  if (selected.length === 0) return true;
  if (accountId === undefined || accountId === '') return true;
  return selected.includes(accountId);
}

function sumOf(rows: readonly AccountRow[], pick: (row: AccountRow) => number | null): number | null {
  let sum = 0;
  for (const row of rows) {
    const value = pick(row);
    if (value === null) return null;
    sum += value;
  }
  return rows.length === 0 ? null : sum;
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
        currency: account.currency ?? slice?.currency ?? '',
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
  const mixed = currencies.length > 1 || (rows.length > 1 && currencies[0] === '');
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

/** 持仓按标的汇总绝对市值，权益按账户分组。缺价或负权益时饼图没有可靠的分母。 */
export function allocationOf(accounts: readonly AccountRow[], positions: readonly PositionRow[], mode: AllocationMode): {
  currency: string;
  total: number | null;
  slices: readonly AllocationSlice[];
} {
  const byEquity = mode === 'equity';
  const currencies = new Set(byEquity ? accounts.map((row) => row.currency) : positions.map((row) => row.valueCurrency));
  const currency = currencies.size === 1 ? [...currencies][0]! : '';
  const unavailable = { currency, total: null, slices: [] };
  if (currency === '') return unavailable;
  const slices: AllocationSlice[] = [];
  if (byEquity) {
    for (const row of accounts) {
      if (row.equity === null || !Number.isFinite(row.equity) || row.equity < 0) return unavailable;
      if (row.equity === 0) continue;
      slices.push({ key: JSON.stringify(['account', row.accountId]), label: row.label || row.accountId, value: row.equity,
        ids: positions.filter((p) => p.accountId === row.accountId).map((p) => p.id) });
    }
  } else {
    const symbols = new Map<string, { key: string; label: string; value: number; ids: string[] }>();
    for (const row of positions) {
      if (row.value === null) return unavailable;
      if (row.value === 0) continue;
      const { venue, market, ticker } = row.instrument;
      const key = JSON.stringify([venue, market, ticker]);
      const slice = symbols.get(key) ?? { key, label: row.symbol.name, value: 0, ids: [] };
      slice.ids.push(row.id);
      slice.value += row.value;
      symbols.set(key, slice);
    }
    slices.push(...symbols.values());
  }
  slices.sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  if (!Number.isFinite(total)) return unavailable;
  if (slices.length > 6) {
    const others = slices.splice(5);
    slices.push({ key: 'other', label: '', ids: others.flatMap((slice) => slice.ids),
      value: others.reduce((sum, slice) => sum + slice.value, 0) });
  }
  return { currency, total, slices };
}

/** 市值和浮盈由执行器投影；强平价、杠杆等明细仍由 provider 展示。 */
export function positionRows(view: ExecutorSessionView, selected: readonly string[]): readonly PositionRow[] {
  const executors = new Map(view.executors.map((entry) => [entry.executorId, entry]));
  const accounts = new Map(view.accounts.map((entry) => [entry.accountId, entry]));
  return view.positions
    .filter((position) => keepAccount(selected, position.accountId))
    .map((position): PositionRow => {
      const { executorId, accountId, instrument } = position;
      const executor = executors.get(executorId);
      const account = accounts.get(accountId);
      const currency = account?.currency ?? view.portfolio.byAccount.find((row) => row.accountId === accountId)?.currency ?? '';
      const market = instrument.market ?? executor?.marketType ?? '';
      const valueCurrency = market.startsWith('inverse-') ? 'USD'
        : market.startsWith('linear-') ? market.slice('linear-'.length).toUpperCase() : currency;
      const ui = executor === undefined ? undefined : resolveExecutorUi(executor.pluginId, executor.kind);
      const qty = numberOf(position.qty);
      const notional = numberOf(position.notional);
      return {
        id: JSON.stringify([executorId, accountId, instrument.venue, instrument.market, instrument.ticker]),
        accountId, instrument, position, currency, valueCurrency,
        accountLabel: account?.label ?? accountId,
        symbol: resolveSymbolIdentity(ui?.symbolIdentity, {
          ticker: instrument.ticker,
          ...(instrument.name === undefined ? {} : { name: instrument.name }),
          ...(executor === undefined ? {} : { executor }),
        }),
        side: qty === null || qty === 0 ? null : qty > 0 ? 'long' : 'short',
        pnl: numberOf(position.unrealizedPnl),
        value: notional === null ? null : Math.abs(notional),
      };
    })
    .sort((a, b) => a.valueCurrency.localeCompare(b.valueCurrency) || (b.value ?? -1) - (a.value ?? -1) || a.id.localeCompare(b.id));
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
    ...(order.instrument === undefined ? {} : { instrument: order.instrument.ticker }),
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
  const resolved = new Set(view.reconcile.filter((row) => row.status === 'resolved').map((row) => row.driftId));
  const reconciles = view.reconcile
    .filter((row) => row.status === 'drift' && row.outstanding !== false && !resolved.has(row.driftId) && keepAccount(selected, row.accountId))
    .map((row) => ({
      id: row.driftId,
      accountId: row.accountId ?? '',
      status: 'drift' as const,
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

/**
 * 一次算完页签要的全部投影。
 * @param view - 会话视图。
 * @param selected - 选中的账户;空数组表示全部。
 * @param stats - 宿主读到的账户汇总。
 * @returns 模型。
 */
export function buildDynamics(
  view: ExecutorSessionView,
  selected: readonly string[],
  stats?: Readonly<Record<string, ExecutorAccountStat>>,
): DynamicsModel {
  const positions = positionRows(view, selected);
  const accounts = accountRows(view, selected, stats);
  const recentFills = view.fills.filter((fill) => keepAccount(selected, fill.accountId))
    .sort((a, b) => (b.time ?? 0) - (a.time ?? 0) || (b.seq ?? 0) - (a.seq ?? 0)).slice(0, 3);
  const totals = accountTotals(view, accounts, selected);
  return {
    accounts,
    totals,
    recentFills,
    positions,
    pending: pendingOf(view, selected),
  };
}
