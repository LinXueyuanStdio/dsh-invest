import { describe, expect, it } from 'vitest';
import { buildExecutorChatBaseline } from '../src/chat-baseline.ts';
import { event } from './fixtures.ts';

describe('executor chat baseline', () => {
  it('keeps open turn, unresulted actions, and open orders at the page cut', () => {
    const events = [
      event(1, 'clock/tick', { barCount: 1 }),
      event(2, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 1 } }),
      event(3, 'step/start', { turn: 1, step: 1 }),
      event(4, 'action/call', { actionId: 'a1', name: 'order.place', actor: 'agent', admission: 'next-step', target: { kind: 'executor', executorId: 'x', accountId: 'a' }, turn: 1 }),
      event(5, 'order/intent', { clientOrderId: 'o1', executorId: 'x', accountId: 'a', mode: 'paper', status: 'intent', qty: '1', price: '2' }),
      event(6, 'risk/assess', { actionId: 'a1', verdict: 'ask', policy: 'human-approval', deadline: 100 }),
    ];
    const baseline = buildExecutorChatBaseline(events, 6);
    expect(baseline.openTurn).toMatchObject({ turn: 1, tickSeq: 1, anchorSeq: 1, turnSeq: 2, lastSeq: 6 });
    expect(baseline.openActions.map((action) => action.actionId)).toEqual(['a1']);
    expect(baseline.openOrders.map((order) => order.clientOrderId)).toEqual(['o1']);
    expect(baseline.activeApprovals.map((approval) => approval.actionId)).toEqual(['a1']);
    expect(baseline.turns[0]).toMatchObject({ anchorSeq: 1, turnSeq: 2, tickSeq: 1 });
  });
});

describe('chat baseline checkpoint', () => {
  it('extends a checkpoint to the same result as a full fold', async () => {
    const { buildExecutorChatBaseline, extendExecutorChatBaseline } = await import('../src/chat-baseline.ts');
    const events = [
      event(1, 'clock/tick', { barCount: 1 }),
      event(2, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 1 } }),
      event(3, 'step/start', { turn: 1, step: 1 }),
      event(4, 'action/call', { actionId: 'a1', name: 'order.place', actor: 'agent', admission: 'next-step', target: { kind: 'executor', executorId: 'x', accountId: 'a' }, turn: 1 }),
      event(5, 'risk/assess', { actionId: 'a1', verdict: 'ask', policy: 'human-approval', deadline: 100, turn: 1 }),
      event(6, 'order/intent', { clientOrderId: 'o1', executorId: 'x', accountId: 'a', mode: 'paper', status: 'intent', qty: '1', price: '2', turn: 1 }),
      event(7, 'turn/end', { turn: 1, reason: 'completed' }),
    ];
    const base = buildExecutorChatBaseline(events, 4);
    for (const cut of [5, 6, 7]) {
      expect(extendExecutorChatBaseline(base, events.filter((entry) => entry.seq > 4), cut))
        .toEqual(buildExecutorChatBaseline(events, cut));
    }
  });
});
