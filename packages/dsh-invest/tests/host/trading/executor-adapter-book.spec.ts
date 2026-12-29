import { expect, test } from 'vitest';
import { bookSnapshotOf } from '../../../src/host/trading/executor-adapter.ts';

test('仓位保证金与账户占用分开写入，异常仓位保证金不入账', () => {
  const row = { instrument: { venue: 'v', ticker: 'A' }, qty: -2, avgPrice: 100, leverage: 5 };
  const book = bookSnapshotOf({
    cash: 200, margin: 120, availableCash: 0, positions: [{ ...row, margin: 40 }, { ...row, margin: -1 }],
  });
  expect(book.positions[0]).toMatchObject({ leverage: 5, margin: 40 });
  expect(book.positions[1]).not.toHaveProperty('margin');
  expect(book.balances).toMatchObject({ margin: 120, availableCash: 0 });
});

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
