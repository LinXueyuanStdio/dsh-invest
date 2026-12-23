import { expect, test } from 'vitest';
import { bookSnapshotOf } from '../../../src/host/trading/executor-adapter.ts';

test('bookSnapshotOf 把账户快照的新增指标带进 balances，缺省字段不出现', () => {
  const book = bookSnapshotOf({
    cash: 100,
    equity: 110,
    positions: [],
    availableCash: 90,
    buyingPower: 200,
    frozenCash: 10,
    margin: 50,
    maintenanceMargin: 20,
    unrealizedPnl: 5,
    realizedPnl: -1,
    dayPnl: 2,
    riskRatio: 0.2,
  }, 'USDT');
  expect(book.balances).toEqual({
    currency: 'USDT',
    cash: 100,
    equity: 110,
    availableCash: 90,
    buyingPower: 200,
    frozenCash: 10,
    margin: 50,
    maintenanceMargin: 20,
    unrealizedPnl: 5,
    realizedPnl: -1,
    dayPnl: 2,
    riskRatio: 0.2,
  });

  const minimal = bookSnapshotOf({ cash: 3, positions: [] });
  expect(minimal.balances).toEqual({ cash: 3 });
  const inverse = bookSnapshotOf({ cash: 1, positions: [
    { instrument: { venue: 'v', ticker: 'contract' }, qty: 5, avgPrice: 50100, markPrice: 50000 },
  ] }, 'BTC', 'inverse-btc');
  expect(inverse.positions[0]).not.toHaveProperty('notional');
  expect(inverse.balances).not.toHaveProperty('equity');
  expect(minimal.balances).not.toHaveProperty('buyingPower');
  expect(minimal.balances).not.toHaveProperty('availableCash');
});
