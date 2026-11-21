import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { AccountState, ApprovalState, OrderState, PortfolioSlice, PortfolioState } from './types.ts';
import { ProjectionError, foldEvents, type Projection } from './projection.ts';

export interface AccountProjectionState {
  readonly accounts: Readonly<Record<string, AccountState>>;
}

function record(value: unknown, detail: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new ProjectionError('unknown', detail);
  return value as Record<string, unknown>;
}

function string(value: unknown, detail: string): string {
  if (typeof value !== 'string' || value === '') throw new ProjectionError('unknown', detail);
  return value;
}

function finite(value: unknown, detail: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ProjectionError('unknown', detail);
  return value;
}

function mode(value: unknown): 'paper' | 'live' | 'testnet' | 'backtest' {
  if (value !== 'paper' && value !== 'live' && value !== 'testnet' && value !== 'backtest') throw new ProjectionError('unknown', 'mode must be paper, live, testnet or backtest');
  return value;
}

export const accountKey = (executorId: string, accountId: string, m: 'paper' | 'live' | 'testnet' | 'backtest'): string =>
  `${executorId}|${accountId}|${m}`;

function apply(state: AccountProjectionState, event: ExecutorEvent): AccountProjectionState {
  if (event.type !== 'account/snapshot') return state;
  const data = record(event.data, 'account snapshot must be an object');
  const executorId = string(data['executorId'], 'account snapshot needs executorId');
  const accountId = string(data['accountId'], 'account snapshot needs accountId');
  const m = mode(data['mode']);
  const venue = string(data['venue'], 'account snapshot needs venue');
  const currency = string(data['currency'], 'account snapshot needs currency');
  const equity = finite(data['equity'], 'account snapshot needs finite equity');
  const cash = finite(data['cash'] ?? 0, 'account cash must be finite');
  const rawBalances = data['balances'] === undefined ? {} : record(data['balances'], 'balances must be an object');
  const balances: Record<string, number> = {};
  for (const [asset, value] of Object.entries(rawBalances)) balances[asset] = finite(value, `balance ${asset} must be finite`);
  const account: AccountState = {
    executorId, accountId, mode: m, venue, currency, equity, cash, balances, asOfSeq: event.seq,
  };
  return { accounts: { ...state.accounts, [accountKey(executorId, accountId, m)]: account } };
}

export const accountProjection: Projection<AccountProjectionState> = {
  initialState: () => ({ accounts: {} }),
  apply,
};

export function projectAccounts(events: readonly ExecutorEvent[]): AccountProjectionState {
  return foldEvents(accountProjection, events);
}

const OPEN_ORDER = (status: OrderState['status']): boolean =>
  status !== 'filled' && status !== 'canceled' && status !== 'rejected' && status !== 'expired' && status !== 'reconciled';

/** 组合只做展示：绝不跨币种相加。 */
export function buildPortfolio(input: {
  accounts: Readonly<Record<string, AccountState>>;
  orders: Readonly<Record<string, OrderState>>;
  approvals: readonly ApprovalState[];
}): PortfolioState {
  const orderGroups = new Map<string, OrderState[]>();
  for (const order of Object.values(input.orders)) {
    const key = accountKey(order.executorId, order.accountId, order.mode);
    (orderGroups.get(key) ?? orderGroups.set(key, []).get(key)!).push(order);
  }
  const slices: PortfolioSlice[] = [];
  const totals: Record<string, number> = {};
  let asOfSeq = 0;
  for (const account of Object.values(input.accounts)) {
    const key = accountKey(account.executorId, account.accountId, account.mode);
    totals[account.currency] = (totals[account.currency] ?? 0) + account.equity;
    const openOrders = (orderGroups.get(key) ?? []).filter((order) => OPEN_ORDER(order.status)).length;
    const approvals = input.approvals.filter((approval) => approval.target.kind === 'executor'
      && approval.target.executorId === account.executorId
      && approval.target.accountId === account.accountId);
    const pendingApprovals = approvals.filter((approval) => approval.status === 'pending').length;
    asOfSeq = Math.max(asOfSeq, account.asOfSeq, ...(orderGroups.get(key) ?? []).map((order) => order.asOfSeq), ...approvals.map((approval) => approval.seq));
    slices.push({
      executorId: account.executorId,
      accountId: account.accountId,
      mode: account.mode,
      venue: account.venue,
      currency: account.currency,
      equity: account.equity,
      cash: account.cash,
      balances: account.balances,
      openOrders,
      pendingApprovals,
    });
  }
  const currency = slices[0]?.currency ?? '';
  return {
    asOfSeq,
    currency,
    equity: totals[currency] ?? 0,
    mixedCurrency: Object.keys(totals).length > 1,
    totals,
    slices,
  };
}
