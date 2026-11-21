import type { ExecutorSession, TradingAccount } from '../../shared/trading/index.ts';
import type { ExecutorSessionHeader, ExecutorOrderStatus } from 'dsh-invest-executor-session-format';

export interface LegacySessionFacts {
  readonly session: ExecutorSession;
  readonly transactions: readonly Record<string, unknown>[];
  readonly tradingAccounts?: readonly TradingAccount[];
  readonly positions?: readonly {
    readonly at: number;
    readonly positions: readonly { readonly instrumentId: string; readonly qty: number; readonly avgPrice: number }[];
  }[];
}

export interface LegacySessionMigration {
  readonly header: ExecutorSessionHeader;
  readonly events: readonly { readonly type: string; readonly data: unknown }[];
}

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}
function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
function marketOf(executorId: string): { pluginId: string; kind: string; venue: string; marketType: string } {
  const [mode = 'paper', venue = 'binance', marketType = 'spot'] = executorId.split(':');
  return {
    pluginId: venue, venue, marketType,
    kind: marketType === 'usdm' ? 'perp' : marketType === 'spot' ? 'spot' : marketType === 'stock' ? (venue === 'huatai' ? 'ashare' : 'hk') : 'spot',
  };
}
function accountsOf(session: ExecutorSession, tradingAccounts: readonly TradingAccount[]): { executorId: string; accountId: string; mode: 'paper' | 'live' }[] {
  if (session.execution.kind === 'paper') {
    return session.execution.accounts.map((account) => ({ executorId: account.executorId, accountId: account.accountId, mode: 'paper' as const }));
  }
  if (session.execution.kind === 'live') {
    const accountId = session.execution.accountId;
    const account = tradingAccounts.find((entry) => entry.id === accountId);
    return [{ executorId: account?.executorId ?? 'live:unknown:spot', accountId, mode: 'live' }];
  }
  return [];
}

export function migrateLegacySession(facts: LegacySessionFacts): LegacySessionMigration | undefined {
  const { session } = facts;
  if (session.execution.kind === 'backtest' || session.execution.kind === 'testnet') return undefined;
  const accounts = accountsOf(session, facts.tradingAccounts ?? []);
  if (accounts.length === 0) return undefined;
  const header: ExecutorSessionHeader = {
    type: 'executor-session', version: 1, executorSessionId: session.id, createdAt: session.createdAt, origin: 'agent',
    clock: { schedule: { kind: 'every', everyMs: 60_000 } },
    compose: {
      executors: accounts.map((account) => {
        const market = marketOf(account.executorId);
        return {
          executorId: account.executorId, pluginId: market.pluginId, kind: market.kind,
          mode: account.mode, accountId: account.accountId, venue: market.venue,
          accountRef: `legacy:${session.id}:${account.accountId}`,
        };
      }),
    },
    risk: { mode: session.riskRuleId === 'human-approval' ? 'human-approval' : 'full-access', limits: {} },
  };
  const events: { type: string; data: unknown }[] = [
    { type: 'session/created', data: { status: 'created' } },
    { type: 'title/title', data: { text: session.name, source: 'auto' } },
    ...(session.startedAt === undefined ? [] : [{ type: 'session/running', data: { status: 'running' } }]),
  ];
  const first = accounts[0]!;
  for (const account of accounts) {
    events.push({ type: 'account/snapshot', data: {
      executorId: account.executorId, account: account.accountId, mode: account.mode,
      accountId: account.accountId,
      venue: marketOf(account.executorId).venue,
      currency: marketOf(account.executorId).marketType === 'stock' ? (marketOf(account.executorId).venue === 'huatai' ? 'CNY' : 'HKD') : 'USDT',
      balances: {}, cash: session.execution.kind === 'paper'
        ? session.execution.accounts.find((entry) => entry.accountId === account.accountId)?.initialCash ?? 0
        : 0,
      equity: session.execution.kind === 'paper'
        ? session.execution.accounts.find((entry) => entry.accountId === account.accountId)?.initialCash ?? 0
        : 0,
    } });
  }
  let fillIndex = 0;
  for (const record of facts.transactions) {
    const type = record['type'];
    if (type === 'intent') {
      const intent = objectOf(record['intent']);
      const clientOrderId = textOf(intent?.['clientOrderId']);
      if (clientOrderId === undefined) continue;
      const accountId = textOf(intent?.['accountId']) ?? first.accountId;
      const account = accounts.find((entry) => entry.accountId === accountId) ?? first;
      const status = textOf(intent?.['status']);
      const mapped: ExecutorOrderStatus = status === 'filled' ? 'filled' : status === 'canceled' ? 'canceled' : status === 'unknown' ? 'unknown' : status === 'partiallyFilled' ? 'partial' : 'intent';
      events.push({ type: status === 'filled' ? 'order/filled' : status === 'canceled' ? 'order/canceled' : status === 'unknown' ? 'order/unknown' : status === 'partiallyFilled' ? 'order/partial' : 'order/intent', data: {
        executorId: account.executorId, accountId, mode: account.mode, clientOrderId, status: mapped,
        ...(numberOf(intent?.['limitPrice']) === undefined ? {} : { price: numberOf(intent?.['limitPrice']) }),
        ...(numberOf(intent?.['qty']) === undefined ? {} : { qty: numberOf(intent?.['qty']) }),
      } });
    } else if (type === 'fill') {
      const fill = objectOf(record['fill']);
      const clientOrderId = textOf(fill?.['clientOrderId']);
      if (clientOrderId === undefined) continue;
      const accountId = textOf(fill?.['accountId']) ?? first.accountId;
      const account = accounts.find((entry) => entry.accountId === accountId) ?? first;
      const qty = numberOf(fill?.['qty']);
      const price = numberOf(fill?.['price']);
      if (qty === undefined || price === undefined) continue;
      fillIndex += 1;
      events.push({ type: 'fill/fill', data: {
        fillId: `${clientOrderId}-${fillIndex}`, orderId: clientOrderId,
        executorId: account.executorId, accountId, mode: account.mode,
        qty, price, fee: numberOf(fill?.['feeNotional']) ?? 0, source: 'session',
      } });
    }
  }
  const latest = [...(facts.positions ?? [])].sort((left, right) => right.at - left.at)[0];
  for (const position of latest?.positions ?? []) {
    events.push({ type: 'position/snapshot', data: {
      executorId: first.executorId, accountId: first.accountId, instrument: position.instrumentId,
      mode: first.mode, qty: position.qty, avg: position.avgPrice,
    } });
  }
  const terminal = session.status === 'stopped' ? 'session/stopped'
    : session.status === 'interrupted' ? 'session/interrupted'
      : session.status === 'paused' ? 'session/paused'
          : undefined;
  if (terminal !== undefined) events.push({ type: terminal, data: { status: terminal.slice('session/'.length) } });
  return { header, events };
}
