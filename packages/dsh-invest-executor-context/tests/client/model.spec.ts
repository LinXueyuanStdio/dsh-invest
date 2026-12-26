import { describe, expect, it } from 'vitest';
import {
  accountRows,
  accountTotals,
  buildDynamics,
  allocationOf,
  pendingOf,
  positionRows,
} from '../../src/client/model.ts';
import { sessionView, singleCurrencyView } from './helpers.tsx';

const STATS = {
  a1: { equity: 11100, pnl: 130.5, dayPnl: 8, positionsValue: 7000 },
};

describe('账户投影与汇总', () => {
  it('stats 优先于 portfolio 与 account.equity,缺席时逐级回退', () => {
    const rows = accountRows(sessionView(), [], STATS);
    expect(rows[0]).toMatchObject({ accountId: 'a1', equity: 11100, pnl: 130.5, dayPnl: 8, positionsValue: 7000 });
    expect(rows[1]).toMatchObject({ accountId: 'a2', equity: 42500, pnl: -80, positionsValue: null });
    expect(rows[1]?.dayPnl).toBeNull();
  });

  it('空选择 = 全部;选中集合过滤账户行', () => {
    expect(accountRows(sessionView(), []).map((row) => row.accountId)).toEqual(['a1', 'a2']);
    expect(accountRows(sessionView(), ['a2']).map((row) => row.accountId)).toEqual(['a2']);
  });

  it('多币种不合并:金额为 null,按币种分组', () => {
    const view = sessionView();
    const rows = accountRows(view, [], STATS);
    const totals = accountTotals(view, rows, []);
    expect(totals.currency).toBeNull();
    expect(totals.equity).toBeNull();
    expect(totals.pnl).toBeNull();
    expect(totals.perCurrency.map((entry) => entry.currency)).toEqual(['USDT', 'HKD']);
    expect(totals.perCurrency[0]?.equity).toBe(11100);
    expect(totals.perCurrency[1]?.equity).toBe(42500);
  });

  it('单币种合计;挂单/成交按账户过滤,审批从不按账户过滤', () => {
    const view = singleCurrencyView();
    const totals = accountTotals(view, accountRows(view, [], { a1: STATS.a1 }), []);
    expect(totals.currency).toBe('USDT');
    expect(totals.equity).toBe(11100);
    expect(totals.pnl).toBe(130.5);
    expect(totals.positionsValue).toBe(7000);
    // a1 的两笔委托都已终结。
    expect(totals.openOrders).toBe(0);
    expect(totals.fills).toBe(1);
    expect(totals.pendingApprovals).toBe(0);
    // 审批不属于账户筛选:选中 a1,挂在 a2 上的 act-2 仍然计入。
    const full = sessionView();
    expect(accountTotals(full, accountRows(full, ['a1']), ['a1']).pendingApprovals).toBe(1);
  });

  it('权益和持仓用各自的分母，跨币种和缺价不画误导性的占比', () => {
    const view = sessionView();
    const accounts = accountRows(view, [], STATS);
    const rows = positionRows(view, []);
    expect(allocationOf(accounts, rows, 'equity').total).toBeNull();
    expect(allocationOf(accounts, rows, 'positions').slices).toHaveLength(0);
    const one = accounts.slice(0, 1);
    const long = rows[1]!;
    expect(allocationOf(one, [long], 'equity').total).toBe(11100);
    expect(allocationOf(one, [long], 'positions').total).toBe(6840);
    expect(allocationOf(one, [long, { ...long, value: null }], 'positions').total).toBeNull();
    expect(allocationOf([{ ...one[0]!, equity: -8 }], [long], 'equity').total).toBeNull();
  });

  it('同标的合并绝对市值，其他一组保留每行，反向合约不拿均价补估值', () => {
    const view = singleCurrencyView();
    const base = view.positions[0]!;
    const rows = positionRows({ ...view, accounts: [...view.accounts, { ...view.accounts[0]!, accountId: 'a2' }], positions: [
      base, { ...base, accountId: 'a2', notional: '-160', qty: '-1' },
      ...Array.from({ length: 7 }, (_, i) => ({ ...base, instrument: { ...base.instrument, ticker: String(i) }, notional: '100' })),
    ] }, []);
    const chart = allocationOf([], rows, 'positions');
    expect(chart.total).toBe(7700);
    expect(chart.slices).toHaveLength(6);
    expect(chart.slices[0]?.value).toBe(7000);
    expect(chart.slices.flatMap((slice) => slice.ids)).toHaveLength(9);
    const { notional, ...withoutPrice } = base;
    expect(notional).toBeDefined();
    const inverse = { ...withoutPrice, instrument: { ...base.instrument, market: 'inverse-btc' } };
    expect(positionRows({ ...view, positions: [inverse] }, [])[0]).toMatchObject({ value: null, valueCurrency: 'USD' });
  });
});

describe('持仓与待处理', () => {
  it('持仓按市值降序,带多空方向', () => {
    const rows = positionRows(sessionView(), []);
    expect(rows.map((row) => row.instrument.ticker)).toEqual(['0700.HK', 'BTCUSDT']);
    expect(rows[0]?.side).toBe('short');
    expect(rows[1]?.side).toBe('long');
    expect(rows[0]?.pnl).toBe(100);
  });

  it('待处理:审批不过滤账户;挂单与对账跟账户筛选', () => {
    const pending = pendingOf(sessionView(), ['a1']);
    expect(pending.approvals.map((row) => row.actionId)).toEqual(['act-2']);
    expect(pending.orders).toHaveLength(0);
    expect(pending.reconciles).toHaveLength(0);
    const all = pendingOf(sessionView(), []);
    expect(all.orders.map((row) => row.clientOrderId)).toEqual(['c2']);
    expect(all.reconciles).toHaveLength(1);
    expect(all.openOrders).toBe(1);
  });

  it('只提醒尚未解决的对账差异，成交按时间倒序取所选账户的最近三笔', () => {
    const view = sessionView();
    const fills = [1, 4, 2, 3].map((time) => ({ ...view.fills[0]!, time, fillId: String(time) }));
    const model = buildDynamics({
      ...view,
      fills: [...fills, view.fills[1]!],
      reconcile: [{ ...view.reconcile[0]!, outstanding: false }],
    }, ['a1', 'a2']);
    expect(model.pending.reconciles).toHaveLength(0);
    expect(model.recentFills.map((row) => row.fillId)).toEqual(['f2', '4', '3']);
    expect(buildDynamics({ ...view, fills: [...fills, view.fills[1]!] }, ['a1']).recentFills.map((row) => row.fillId))
      .toEqual(['4', '3', '2']);
  });

  it('buildDynamics 一次给全页签要的数据', () => {
    const model = buildDynamics(singleCurrencyView(), [], { a1: STATS.a1 });
    expect(model.accounts).toHaveLength(1);
    expect(model.totals.currency).toBe('USDT');
    expect(model.positions).toHaveLength(1);
    expect(model.pending.approvals).toHaveLength(0);
  });
});
