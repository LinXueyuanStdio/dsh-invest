import { describe, expect, it, vi } from 'vitest';
import type { ActivityEventView } from 'dsh-invest-executor-api';
import { buildExecutorNodes } from '../src/conversation-core/build-nodes.ts';
import { createExecutorNodeStore } from '../src/conversation-core/node-store.ts';
import { buildExecutorGroups } from '../src/conversation-core/group-definition.ts';

const event = (seq: number, type: string, data: Record<string, unknown>): ActivityEventView => ({ seq, time: seq, type, data });

describe('executor node store', () => {
  it('notifies only changed keys and keeps sources stable', () => {
    const initial = buildExecutorNodes({ turns: [], activity: [event(1, 'title/title', {}), event(2, 'error/error', {})] });
    const store = createExecutorNodeStore(initial);
    const first = store.source('event:1');
    const listener = vi.fn();
    first.subscribe(listener);
    store.replace([...initial, ...buildExecutorNodes({ turns: [], activity: [event(3, 'clock/tick', {})] })]);
    expect(listener).not.toHaveBeenCalled();
    expect(store.get('tick:seq:3')?.kind).toBe('clock-tick');
  });

  it('groups one Turn, leaves tick/approval/error outside, and reuses the key on prepend', () => {
    const turns = [{ turn: 1, anchorSeq: 1, turnSeq: 2, tickSeq: 1, startSeq: 2, time: 1, status: 'closed' }] as const;
    const later = buildExecutorNodes({
      turns,
      activity: [
        event(1, 'clock/tick', {}), event(2, 'turn/start', { turn: 1 }),
        event(3, 'step/start', { turn: 1, step: 1 }), event(4, 'action/call', { actionId: 'a1', turn: 1 }),
        event(5, 'risk/assess', { actionId: 'a1' }), event(6, 'error/error', { turn: 1 }),
        event(7, 'turn/end', { turn: 1, reason: 'completed' }),
      ],
    });
    const before = buildExecutorGroups(later, turns);
    expect(before.turns[0]?.groups[0]?.members).toEqual(['step:1:1', 'action:a1']);
    expect(before.turns[0]?.groups[0]?.categories).toEqual([{ kind: 'step', count: 1 }, { kind: 'action', count: 1 }]);
    expect(before.byNode.has('tick:1')).toBe(false);
    expect(before.byNode.has('approval:a1')).toBe(false);
    expect(before.byNode.has('event:6')).toBe(false);
    const earlier = buildExecutorNodes({
      turns,
      activity: [event(1, 'clock/tick', {}), event(2, 'turn/start', { turn: 1 }), event(3, 'step/start', { turn: 1, step: 1 }), event(4, 'action/call', { actionId: 'a1', turn: 1 })],
    });
    const after = buildExecutorGroups(earlier, turns, before.turns.flatMap((turn) => turn.groups));
    expect(after.turns[0]?.groups[0]?.key).toBe(before.turns[0]?.groups[0]?.key);
  });
});
