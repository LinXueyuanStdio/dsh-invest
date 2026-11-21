import { expect, it } from 'vitest';
import { migrateLegacySession } from '../../../src/host/trading/legacy-session-migration.ts';
import type { ExecutorSession } from '../../../src/shared/trading/index.ts';

const session: ExecutorSession = {
  id: 'es_old', slug: 'old', name: '旧会话', strategyId: 's1',
  execution: { kind: 'paper', accounts: [{ accountId: 'paper:es_old', executorId: 'paper:binance:usdm', initialCash: 10_000 }] },
  sessionId: 'sess', status: 'stopped', riskRuleId: 'human-approval', createdAt: 1, startedAt: 2, stoppedAt: 3,
};

const transactions = [
  { type: 'intent', intent: { clientOrderId: 'c1', accountId: 'paper:es_old', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 0.05, limitPrice: 68_420, status: 'partiallyFilled' } },
  { type: 'fill', fill: { clientOrderId: 'c1', accountId: 'paper:es_old', qty: 0.05, price: 68_420, feeNotional: 1.7 } },
];

it('converts a legacy paper session into a new header and event stream', () => {
  const migrated = migrateLegacySession({ session, transactions, positions: [{ at: 10, positions: [{ instrumentId: 'BTC/USDT', qty: 0.05, avgPrice: 68_420 }] }] })!;
  expect(migrated.header.executorSessionId).toBe('es_old');
  expect(migrated.header.compose.executors[0]).toMatchObject({ executorId: 'paper:binance:usdm', kind: 'perp', mode: 'paper', accountId: 'paper:es_old' });
  expect(migrated.header.risk.mode).toBe('human-approval');
  expect(migrated.events.map((event) => event.type)).toEqual([
    'session/created', 'title/title', 'session/running', 'account/snapshot', 'order/partial', 'fill/fill', 'position/snapshot', 'session/stopped',
  ]);
  expect(migrated.events.find((event) => event.type === 'fill/fill')?.data).toMatchObject({ orderId: 'c1', qty: 0.05, price: 68_420, fee: 1.7 });
});

it('resolves a live account executor from the account table', () => {
  const migrated = migrateLegacySession({
    session: { ...session, execution: { kind: 'live', accountId: 'acc-live' } },
    transactions: [],
    tradingAccounts: [{ id: 'acc-live', label: 'Live', executorId: 'live:binance:spot', mode: 'live', defaultRiskRuleId: 'full-access', createdAt: 0, updatedAt: 0 }],
  })!;
  expect(migrated.header.compose.executors[0]).toMatchObject({ executorId: 'live:binance:spot', accountId: 'acc-live', mode: 'live' });
});

it('skips backtest and testnet sessions instead of inventing a runtime', () => {
  expect(migrateLegacySession({ session: { ...session, execution: { kind: 'backtest', initialCash: 1 } }, transactions: [] })).toBeUndefined();
  expect(migrateLegacySession({ session: { ...session, execution: { kind: 'testnet', accountId: 'acc' } }, transactions: [] })).toBeUndefined();
});
