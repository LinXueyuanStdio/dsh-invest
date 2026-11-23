import { describe, expect, it } from 'vitest';
import type { ActivityEventView, ExecutorTurnView } from 'dsh-invest-executor-api';
import { buildConversationRowSet } from '../src/conversation-rows.ts';
import { createConversationController } from '../src/conversation-core/conversation-controller.ts';
import { buildChatRows } from '../src/chat-row-model.ts';
import { translatorFor } from '../src/i18n.ts';
import { sessionView } from './helpers.ts';

const event = (seq: number, type: string, data: Record<string, unknown> = {}): ActivityEventView => ({ seq, time: seq, type, data });

describe('conversation row set', () => {
  it('builds the whole window once and maps rows back to Node keys', () => {
    const turn: ExecutorTurnView = { turn: 1, anchorSeq: 1, turnSeq: 2, tickSeq: 1, startSeq: 2, time: 1, status: 'closed', endSeq: 5 };
    const controller = createConversationController();
    controller.replace([
      event(1, 'clock/tick'), event(2, 'turn/start', { turn: 1 }),
      event(3, 'step/start', { turn: 1, step: 1 }), event(4, 'action/call', { actionId: 'a1', turn: 1 }),
      event(5, 'turn/end', { turn: 1, reason: 'completed' }),
    ], [turn]);
    const set = buildConversationRowSet({
      view: sessionView(), t: translatorFor('zh'), selectedAccountIds: [], activity: controller.snapshot().entries, conversation: controller.snapshot(),
    });
    expect(set.rows.some((row) => row.id === 'turn-header:1')).toBe(true);
    expect(set.nodeRows.has('turn-process:1')).toBe(true);
    expect(set.nodeRows.has('action:a1')).toBe(true);
    expect(set.rowNodeKey.get('turn-header:1')).toBe('tick:seq:1');
    expect(set.rows.filter((row) => row.id === 'turn-header:1')).toHaveLength(1);
    const step = set.rows.find((row) => row.id === 'event:3');
    expect(step?.kind).toBe('executor');
    expect(step?.title).toContain('执行器');
    expect(step?.title).not.toContain('Agent');
  });
});


describe('conversation row terminal state', () => {
  const turn: ExecutorTurnView = { turn: 1, anchorSeq: 1, turnSeq: 2, tickSeq: 1, startSeq: 2, time: 1, status: 'closed', endSeq: 9 };
  const build = (activity: readonly ActivityEventView[]) => {
    const controller = createConversationController();
    controller.replace(activity, [turn]);
    return buildConversationRowSet({
      view: sessionView(), t: translatorFor('zh'), selectedAccountIds: [], activity: controller.snapshot().entries, conversation: controller.snapshot(),
    });
  };

  it('shows a finished step with its terminal status, not its start', () => {
    const set = build([
      event(1, 'clock/tick'), event(2, 'turn/start', { turn: 1 }),
      event(3, 'step/start', { turn: 1, step: 1 }),
      event(4, 'step/end', { turn: 1, step: 1, status: 'error' }),
      event(5, 'turn/end', { turn: 1, reason: 'error' }),
    ]);
    expect(set.nodeRows.has('step:1:1')).toBe(true);
    expect(set.nodeRows.has('event:3')).toBe(false);
    const step = set.nodeRows.get('step:1:1')!;
    expect(step.id).toBe('event:4');
    expect(step.status?.tone).toBe('bad');
  });

  it('shows the last reconcile outcome instead of the first phase', () => {
    const set = build([
      event(1, 'clock/tick'), event(2, 'turn/start', { turn: 1 }),
      event(3, 'reconcile/started', { turn: 1, executorId: 'e1', accountId: 'a1' }),
      event(4, 'reconcile/failed', { turn: 1, executorId: 'e1', accountId: 'a1' }),
      event(5, 'turn/end', { turn: 1, reason: 'error' }),
    ]);
    const reconcile = set.nodeRows.get('reconcile:e1:a1')!;
    expect(reconcile.id).toBe('event:4');
    expect(reconcile.tone).toBe('bad');
    expect(set.nodeRows.has('event:3')).toBe(false);
  });

  it('shows the last account snapshot', () => {
    const set = build([
      event(1, 'account/snapshot', { executorId: 'e1', accountId: 'a1', currency: 'USDT', equity: 10 }),
      event(2, 'account/snapshot', { executorId: 'e1', accountId: 'a1', currency: 'USDT', equity: 20 }),
    ]);
    const account = set.nodeRows.get('account:e1:a1')!;
    expect(account.body).toContain('20');
    expect(account.id).toBe('event:2');
  });

  it('keeps one row per durable Node key when a projection repeats it', () => {
    const activity = [
      event(1, 'clock/tick'), event(2, 'turn/start', { turn: 1 }),
      event(3, 'action/call', { actionId: 'a1', turn: 1 }),
      event(4, 'turn/end', { turn: 1, reason: 'completed' }),
    ];
    const controller = createConversationController();
    controller.replace(activity, [turn], {
      executorSessionId: 'es_1', status: 'running', clock: sessionView().clock, approvals: [], accounts: [],
      baseline: {
        projectionAsOfSeq: 4,
        turns: [turn],
        openTurn: null,
        openActions: [{ actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step', target: { kind: 'executor', executorId: 'e1', accountId: 'a1' }, seq: 3, time: 3 }],
        openOrders: [],
        activeApprovals: [],
      },
    });
    const keys = controller.snapshot().nodes.values().map((node) => node.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.filter((key) => key === 'action:a1')).toHaveLength(1);
  });
});
