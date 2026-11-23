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


describe('conversation row shadow parity', () => {
  it('keeps the row identity set equal to the legacy materializer', () => {
    const turn: ExecutorTurnView = { turn: 1, anchorSeq: 1, turnSeq: 2, tickSeq: 1, startSeq: 2, time: 1, status: 'closed', endSeq: 5 };
    const activity = [
      event(1, 'clock/tick'), event(2, 'turn/start', { turn: 1 }),
      event(3, 'step/start', { turn: 1, step: 1 }), event(4, 'action/call', { actionId: 'a1', turn: 1 }),
      event(5, 'turn/end', { turn: 1, reason: 'completed' }),
    ];
    const view = sessionView();
    const controller = createConversationController();
    controller.replace(activity, [turn]);
    const clockIds = new Set(activity.filter((entry) => entry.type === 'clock/tick').map((entry) => `event:${String(entry.seq)}`));
    const comparable = (id: string): boolean => id !== 'session-status' && !id.startsWith('turn-header:') && !clockIds.has(id);
    const legacy = buildChatRows(view, translatorFor('zh'), [], activity).map((row) => row.id).filter(comparable).sort();
    const next = buildConversationRowSet({ view, t: translatorFor('zh'), selectedAccountIds: [], activity, conversation: controller.snapshot() }).rows.map((row) => row.id).filter(comparable).sort();
    expect(next).toEqual(legacy);
  });
});
