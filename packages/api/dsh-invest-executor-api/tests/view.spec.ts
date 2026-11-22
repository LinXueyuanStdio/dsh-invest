import { describe, expect, it } from 'vitest';
import { createExecutorSessionView, pendingInboxOf, readList } from '../src/view.ts';
import { header, listing, projected } from './fixtures.ts';

function view() {
  return createExecutorSessionView({
    executorSessionId: header.executorSessionId,
    header,
    title: '多市场组合 · binance/perp + longbridge/hk · mixed',
    status: 'running',
    asOfSeq: projected.asOfSeq,
    actions: [
      listing(),
      listing({
        actionId: 'act-order-hk', name: 'order.place',
        target: { kind: 'executor', executorId: 'live:longbridge:stock', accountId: 'a-hk' },
        executorId: 'live:longbridge:stock', accountId: 'a-hk',
        capabilities: { lotSize: 100, priceUnit: 'HKD', quantityUnit: 'share' },
      }),
    ],
    snapshot: projected,
    now: 1_000,
    executorHealth: { 'live:longbridge:stock': 'degraded' },
  });
}

describe('executor session view', () => {
  it('keeps executor/account/mode on every action and derives open counts', () => {
    const v = view();
    expect(v.actions.map((a) => [a.name, a.executorId, a.accountId, a.mode])).toEqual([
      ['order.place', 'paper:binance:usdm', 'a-perp', 'paper'],
      ['order.place', 'live:longbridge:stock', 'a-hk', 'live'],
    ]);
    expect(v.asOfSeq).toBe(3);
    expect(v.clock).toEqual({
      status: 'running', scheduleKind: 'every', nextAt: 60_000,
      lastTickAt: 59_000, lastCause: 'bar', coalescedCount: 1, barCount: 2,
    });
    expect(v.portfolio).toMatchObject({ openOrders: 2, pendingApprovals: 1, currency: 'mixed' });
    expect(v.portfolio.byAccount.map((s) => [s.accountId, s.currency, s.equity])).toEqual([
      ['a-perp', 'USDT', '10842.20'],
      ['a-hk', 'HKD', '42500'],
    ]);
    expect(v.executors.map((e) => [e.executorId, e.health])).toEqual([
      ['paper:binance:usdm', 'ok'], ['live:longbridge:stock', 'degraded'],
    ]);
  });

  it('defaults a missing clock projection to idle instead of inventing a schedule', () => {
    const v = createExecutorSessionView({
      executorSessionId: header.executorSessionId, header, title: 't', status: 'created', asOfSeq: 0,
      actions: [], now: 0,
      snapshot: { ...projected, asOfSeq: 0, clock: undefined },
    });
    expect(v.clock).toEqual({
      status: 'idle', scheduleKind: null, nextAt: null,
      lastTickAt: null, lastCause: null, coalescedCount: 0, barCount: 0,
    });
  });

  it('never invents an equity or a currency for an account without a snapshot', () => {
    const v = createExecutorSessionView({
      executorSessionId: header.executorSessionId, header, title: 't', status: 'created', asOfSeq: 0,
      actions: [], now: 0,
      snapshot: { ...projected, asOfSeq: 0, accounts: [], inbox: [], orders: [], fills: [], positions: [], approvals: [], reconcile: [], portfolio: undefined },
    });
    expect(v.accounts.map((a) => [a.equity, a.currency])).toEqual([[null, null], [null, null]]);
    expect(v.portfolio.currency).toBe('');
    expect(v.executors.map((e) => e.health)).toEqual(['ok', 'ok']);
  });

  it('reads projections keyed by id and projections given as arrays', () => {
    const keyed = { ...projected, orders: Object.fromEntries(readList(projected.orders).map((o) => [o.clientOrderId, o])) };
    expect(readList(keyed.orders).map((o) => o.clientOrderId)).toEqual(['c1', 'c2', 'c3']);
    expect(readList(projected.orders)).toHaveLength(3);
  });

  it('keeps one approval per action, counts only pending ones, and freezes a decided countdown', () => {
    const v = view();
    const pending = v.approvals.find((a) => a.actionId === 'act-2');
    expect(pending).toMatchObject({ outcome: undefined, remainingMs: 300, orderView: { clientOrderId: 'act-2', instrument: '0700.HK', status: 'intent' } });
    expect(v.approvals.find((a) => a.actionId === 'act-1')).toMatchObject({ outcome: 'approved', remainingMs: 0 });
    expect(v.approvals).toHaveLength(2);
    expect(pendingInboxOf(v).map((i) => i.actionId)).toEqual(['act-2']);

    const withLateResult = createExecutorSessionView({
      executorSessionId: header.executorSessionId, header, title: 't', status: 'running',
      asOfSeq: projected.asOfSeq, actions: [listing()], now: 1_000,
      snapshot: {
        ...projected,
        approvals: [
          ...readList(projected.approvals),
          { ...readList(projected.approvals)[0]!, outcome: 'rejected', decidedBy: 'u-1', decisionSource: 'human' },
        ],
      },
    });
    expect(withLateResult.approvals.filter((a) => a.actionId === 'act-2')).toHaveLength(1);
    expect(withLateResult.approvals.find((a) => a.actionId === 'act-2')).toMatchObject({ outcome: 'rejected' });
  });
});

describe('executor session link', () => {
  it('projects link/agent into the view without copying it into the header', () => {
    const v = createExecutorSessionView({
      executorSessionId: header.executorSessionId,
      header,
      title: 't',
      status: 'running',
      asOfSeq: 2,
      actions: [],
      snapshot: { ...projected, link: { status: 'linked', sessionId: 'agent-1' } },
      now: 0,
    });
    expect(v.link).toEqual({ status: 'linked', sessionId: 'agent-1' });
    expect(JSON.stringify(header)).not.toContain('agent-1');
  });

  it('defaults to none when the log has no link event', () => {
    const v = view();
    expect(v.link).toEqual({ status: 'none' });
  });
});
