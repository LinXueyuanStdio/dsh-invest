import { describe, expect, it } from 'vitest';
import {
  accountRows,
  accountTotals,
  buildDynamics,
  compositionOf,
  dynamicsRows,
  flattenTape,
  groupByDay,
  matchesFilter,
  matchesTapeQuery,
  pendingOf,
  positionRows,
  tapeFilterCounts,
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

  it('权益构成:优先持仓市值;多币种不画堆叠条', () => {
    const single = singleCurrencyView();
    const singleTotals = accountTotals(single, accountRows(single, [], { a1: STATS.a1 }), []);
    const composition = compositionOf(accountRows(single, [], { a1: STATS.a1 }), singleTotals);
    expect(composition.metric).toBe('positionsValue');
    expect(composition.segments).toHaveLength(1);
    expect(composition.segments[0]?.share).toBe(1);

    const mixed = sessionView();
    const mixedTotals = accountTotals(mixed, accountRows(mixed, []), []);
    expect(compositionOf(accountRows(mixed, []), mixedTotals)).toMatchObject({ mixed: true, segments: [] });
  });
});

describe('交易流', () => {
  it('只收交易事件,新到旧,并带委托/成交的金额与方向', () => {
    const { rows, total } = dynamicsRows(sessionView(), []);
    expect(total).toBe(9);
    expect(rows[0]?.titleKey).toBe('executor.dynamics.event.reconcile.drift');
    const fill = rows.find((row) => row.id.endsWith('fill/fill'));
    expect(fill).toMatchObject({ kind: 'fill', side: 'buy', instrument: 'BTCUSDT', qty: '0.05', price: '68000', fee: '1.2' });
    const action = rows.find((row) => row.titleKey === 'executor.dynamics.event.action.call');
    expect(action?.label).toBe('order.place');
  });

  it('按账户过滤;没有账户归属的会话事件保留', () => {
    const { rows } = dynamicsRows(sessionView(), ['a2']);
    expect(rows.map((row) => row.id)).toEqual([
      expect.stringContaining('reconcile/drift'),
      expect.stringContaining('error/raised'),
      expect.stringContaining('session/created'),
    ]);
  });

  it('筛选规则:委托/成交/动作互斥', () => {
    const { rows } = dynamicsRows(sessionView(), []);
    expect(rows.filter((row) => matchesFilter(row, 'orders')).every((row) => row.kind === 'order')).toBe(true);
    expect(rows.filter((row) => matchesFilter(row, 'fills')).every((row) => row.kind === 'fill')).toBe(true);
    const actions = rows.filter((row) => matchesFilter(row, 'actions'));
    expect(actions.some((row) => row.kind === 'order' || row.kind === 'fill')).toBe(false);
    expect(rows.filter((row) => matchesFilter(row, 'all'))).toHaveLength(rows.length);
  });

  it('flattens day groups into stable day/row items', () => {
    const view = sessionView();
    const t0 = view.activity[0]!.time;
    const template = dynamicsRows(view, []).rows[0]!;
    const group = groupByDay([{ ...template, id: 'a', time: t0 }, { ...template, id: 'b', time: t0 + 1_000 }]);
    expect(flattenTape(group)).toEqual([
      { kind: 'day', key: 'day-0', time: t0 },
      { kind: 'row', key: 'row-a', row: expect.objectContaining({ id: 'a' }) },
      { kind: 'row', key: 'row-b', row: expect.objectContaining({ id: 'b' }) },
    ]);
  });

  it('searches tape rows and counts filters', () => {
    const view = sessionView();
    const template = dynamicsRows(view, []).rows[0]!;
    const rows = [
      { ...template, kind: 'order' as const, label: 'order.place', detail: 'BTCUSDT' },
      { ...template, kind: 'order' as const, label: 'order.cancel', detail: 'ETHUSDT' },
      { ...template, kind: 'fill' as const, label: 'fill', detail: 'BTCUSDT' },
      { ...template, kind: 'action' as const, label: 'chart.run_script', detail: 'plot' },
    ];
    expect(matchesTapeQuery(rows[0]!, 'btc')).toBe(true);
    expect(matchesTapeQuery(rows[0]!, 'nope')).toBe(false);
    expect(matchesTapeQuery(rows[0]!, '  ')).toBe(true);
    expect(tapeFilterCounts(rows)).toEqual({ all: 4, orders: 2, fills: 1, actions: 1 });
  });

  it('没有 activity 时回退收件箱/委托/成交', () => {
    const { rows, total } = dynamicsRows({ ...sessionView(), activity: [] }, ['a1']);
    expect(total).toBe(4);
    expect(rows.map((row) => row.kind).sort()).toEqual(['action', 'fill', 'order', 'order']);
  });

  it('按本地日期分组,时间未知单独一组', () => {
    const view = sessionView();
    const day = 86_400_000;
    const t0 = view.activity[0]!.time;
    const template = dynamicsRows(view, []).rows[0]!;
    const grouped = groupByDay([
      { ...template, id: 'a', time: t0 },
      { ...template, id: 'b', time: t0 + 1_000 },
      { ...template, id: 'c', time: t0 + day },
      { ...template, id: 'd', time: null },
    ]);
    expect(grouped).toHaveLength(3);
    expect(grouped[0]?.rows.map((row) => row.id)).toEqual(['a', 'b']);
    expect(grouped[2]).toMatchObject({ key: 'unknown', time: null });
  });
});

describe('持仓与待处理', () => {
  it('持仓按市值降序,带多空方向', () => {
    const rows = positionRows(sessionView(), []);
    expect(rows.map((row) => row.instrument)).toEqual(['0700.HK', 'BTCUSDT']);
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

  it('buildDynamics 一次给全页签要的数据', () => {
    const model = buildDynamics(singleCurrencyView(), [], { a1: STATS.a1 });
    expect(model.accounts).toHaveLength(1);
    expect(model.totals.currency).toBe('USDT');
    expect(model.rows.length).toBeGreaterThan(0);
    expect(model.positions).toHaveLength(1);
    expect(model.pending.approvals).toHaveLength(0);
  });
});
