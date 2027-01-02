import type { ExecutorMarketData, ExecutorMarketQuery } from './market.ts';
import type { InstrumentRef } from './view.ts';
import type { OrderForm } from 'dsh-invest-executor';
import { ExecutorApiError, isOpenOrder, type ExecutorSessionView, type FillView, type OrderView } from './view.ts';

export interface AgentRef {
  readonly kind: 'agent';
  readonly agentSessionId: string;
}

export type ExecutorParticipant = AgentRef | StrategyLink;
export type ExecutorParticipantRef = AgentRef | StrategyRef;

export interface StrategyRef {
  readonly kind: 'strategy';
  readonly strategySessionId: string;
}

export interface StrategyLink extends StrategyRef {
  readonly strategyId: string;
  readonly version: string;
  readonly expectedMode: 'paper' | 'testnet' | 'live';
}

export interface AccountQuery {
  readonly accountId: string;
  readonly instrument?: InstrumentRef;
  readonly clientOrderId?: string;
  readonly orderId?: string;
  readonly openOnly?: boolean;
  readonly scope?: 'session' | 'account';
  readonly from?: number;
  readonly to?: number;
  readonly limit?: number;
  readonly cursor?: string;
}

export interface LedgerEntry {
  readonly ledgerEntryId: string;
  readonly type: string;
  readonly time: number;
  readonly amount: string;
  readonly currency: string;
  readonly instrument?: InstrumentRef;
}

export interface AccountPage<T> {
  readonly scope: 'session' | 'account';
  readonly asOfSeq: number;
  readonly complete: boolean;
  readonly nextCursor?: string;
  readonly items: readonly T[];
}

export interface ExecutorAccountReads {
  readMarket?(executorSessionId: string, input: { readonly accountId: string; readonly query: ExecutorMarketQuery }): Promise<ExecutorMarketData>;
  inspectMarket?(executorSessionId: string, input: { readonly instrument: InstrumentRef }): Promise<unknown>;
  orderForm?(executorSessionId: string, input: { readonly accountId: string; readonly ticker: string }): Promise<{ readonly form: OrderForm | null }>;
  orders?(executorSessionId: string, input: AccountQuery): Promise<AccountPage<OrderView & { readonly avgPrice?: string }>>;
  fills?(executorSessionId: string, input: AccountQuery): Promise<AccountPage<FillView & { readonly feeCurrency?: string }>>;
  ledger?(executorSessionId: string, input: AccountQuery): Promise<AccountPage<LedgerEntry>>;
}

function invalid(reason: string): never {
  throw new ExecutorApiError('bad-body', reason);
}

export function accountQuery(input: AccountQuery): AccountQuery {
  if (!input || typeof input.accountId !== 'string' || !input.accountId.trim()) invalid('accountId required');
  const { instrument, limit = 50, scope = 'session', from = 0, to = Number.MAX_SAFE_INTEGER } = input;
  if (instrument !== undefined && (!instrument || typeof instrument.venue !== 'string' || !instrument.venue
    || typeof instrument.ticker !== 'string' || !instrument.ticker)) invalid('invalid instrument');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) invalid('limit must be 1..200');
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || from > to) invalid('invalid time range');
  if (scope !== 'session' && scope !== 'account') invalid('invalid scope');
  if (input.openOnly !== undefined && typeof input.openOnly !== 'boolean') invalid('invalid openOnly');
  for (const identifier of [input.clientOrderId, input.orderId, input.cursor]) {
    if (identifier !== undefined && (typeof identifier !== 'string' || !identifier.trim())) invalid('invalid query identifier');
  }
  return input;
}

function selected(row: { accountId: string; instrument?: InstrumentRef; time?: number }, query: AccountQuery) {
  return row.accountId === query.accountId && (!query.instrument ||
    (row.instrument?.venue === query.instrument.venue && row.instrument.ticker === query.instrument.ticker
      && (!query.instrument.market || query.instrument.market === row.instrument.market)))
    && (query.from === undefined || (row.time !== undefined && row.time >= query.from))
    && (query.to === undefined || (row.time !== undefined && row.time <= query.to));
}

/** Orders are mutable. Never continue an offset into a changed book. Fills are append-only. */
export function accountPage<T>(items: readonly T[], query: AccountQuery, asOfSeq: number, scope: 'session' | 'account',
  seqOf?: (entry: T) => number): AccountPage<T> {
  let offset = 0;
  if (query.cursor !== undefined) {
    const match = /^(\d+):(\d+)$/.exec(query.cursor);
    if (!match || !Number.isSafeInteger(Number(match[2])) || Number(match[1]) > asOfSeq) invalid('invalid cursor');
    const fence = Number(match[1]);
    if (seqOf === undefined && fence !== asOfSeq) invalid('book changed, restart query');
    if (seqOf) items = items.filter(item => seqOf(item) <= fence);
    asOfSeq = fence;
    offset = Number(match[2]);
    if (offset >= items.length) invalid('cursor beyond end');
  }
  const page = items.slice(offset, offset + (query.limit ?? 50));
  const end = offset + page.length;
  return { items: page, scope, asOfSeq, complete: end === items.length,
    ...(end < items.length ? { nextCursor: String(asOfSeq) + ':' + String(end) } : {}) };
}

function accountOf(view: ExecutorSessionView, query: AccountQuery) {
  accountQuery(query);
  const account = view.accounts.find(a => a.accountId === query.accountId);
  if (!account) invalid('unknown account');
  if (query.scope === 'account' && account.mode !== 'paper') invalid('account-wide query unsupported');
  return account;
}

export function sessionFills(view: ExecutorSessionView, query: AccountQuery) {
  const account = accountOf(view, query);
  const fills = view.fills.filter(f => selected(f, query) && (!query.clientOrderId || f.clientOrderId === query.clientOrderId)
    && (!query.orderId || f.orderId === query.orderId)).map(f => ({
      ...f, ...(f.fee !== undefined && account.currency && account.mode === 'paper' ? { feeCurrency: account.currency } : {}),
    })).sort((a,b) => (a.seq ?? 0) - (b.seq ?? 0));
  return accountPage(fills, query, view.asOfSeq, query.scope ?? 'session', f => f.seq ?? 0);
}

export function sessionOrders(view: ExecutorSessionView, query: AccountQuery) {
  const account = accountOf(view, query);
  const totals = new Map<string, { qty: number; cost: number }>();
  for (const fill of view.fills) {
    if (fill.accountId !== query.accountId || !fill.clientOrderId) continue;
    const sum = totals.get(fill.clientOrderId) ?? { qty: 0, cost: 0 };
    sum.qty += Number(fill.qty);
    sum.cost += Number(fill.qty) * Number(fill.price);
    totals.set(fill.clientOrderId, sum);
  }
  const rows = view.orders.filter(o => selected(o, query) && (!query.clientOrderId || o.clientOrderId === query.clientOrderId)
    && (!query.orderId || (o.venueOrderId ?? (account.mode === 'paper' ? o.clientOrderId : undefined)) === query.orderId)
    && (!query.openOnly || isOpenOrder(o.status))).map(o => {
      const sum = totals.get(o.clientOrderId);
      return sum && sum.qty > 0 && Math.abs(sum.qty - Number(o.filledQty)) <= sum.qty * 1e-10
        ? { ...o, avgPrice: String(sum.cost / sum.qty) } : o;
    });
  return accountPage(rows, query, view.asOfSeq, query.scope ?? 'session');
}

/** The provider writes ledger rows atomically with the state that consumed them.
 * The event sequence fences a page even when several rows share one timestamp. */
export function sessionLedger(view: ExecutorSessionView, query: AccountQuery,
  events: readonly { type: string; seq: number; data?: unknown }[]): AccountPage<LedgerEntry> {
  const account = accountOf(view, query);
  if (!account.reads?.ledger) throw new ExecutorApiError('ledger-unsupported', 'account does not provide a ledger');
  if (query.openOnly !== undefined || query.clientOrderId || query.orderId) invalid('invalid ledger filter');
  const entries: Array<LedgerEntry & { seq: number }> = [];
  const seen = new Set<string>();
  for (const event of events) {
    if (event.type !== 'plugin:executor-state' || event.seq > view.asOfSeq) continue;
    const state = event.data as { accountId?: string; executorId?: string; ledger?: LedgerEntry[] };
    if (state.accountId !== query.accountId || state.executorId !== account.executorId || !state.ledger) continue;
    for (const entry of state.ledger) {
      if (seen.has(entry.ledgerEntryId) || !selected({ ...entry, accountId: query.accountId }, query)) continue;
      seen.add(entry.ledgerEntryId);
      entries.push({ ...entry, seq: event.seq });
    }
  }
  return accountPage(entries, query, view.asOfSeq, query.scope ?? 'session', entry => entry.seq);
}
