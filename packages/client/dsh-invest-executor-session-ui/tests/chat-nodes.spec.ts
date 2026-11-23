import { describe, expect, it } from 'vitest';
import type { ActivityEventView, ExecutorTurnView } from 'dsh-invest-executor-api';
import { buildExecutorNodes } from '../src/conversation-core/build-nodes.ts';

const event = (seq: number, type: string, data: Record<string, unknown>): ActivityEventView => ({ seq, time: seq, type, data });
const turn = (overrides: Partial<ExecutorTurnView> = {}): ExecutorTurnView => ({
  turn: 1, anchorSeq: 1, turnSeq: 2, tickSeq: 1, startSeq: 2, time: 1, status: 'open', ...overrides,
});

describe('executor chat nodes', () => {
  it('merges action and order lifecycles while keeping fill separate', () => {
    const nodes = buildExecutorNodes({
      turns: [turn()],
      activity: [
        event(2, 'turn/start', { turn: 1 }),
        event(3, 'action/call', { actionId: 'a1', turn: 1 }),
        event(4, 'order/intent', { clientOrderId: 'o1', turn: 1 }),
        event(5, 'fill/fill', { fillId: 'f1', clientOrderId: 'o1', turn: 1 }),
        event(6, 'action/result', { actionId: 'a1', turn: 1 }),
        event(7, 'order/filled', { clientOrderId: 'o1', turn: 1 }),
      ],
    });
    expect(nodes.map((node) => node.key)).toEqual([
      'turn-process:1', 'action:a1', 'order:o1', 'fill:f1',
    ]);
    const action = nodes.find((node) => node.key === 'action:a1')!;
    expect(action.anchorSeq).toBe(3);
    expect(action.lastSeq).toBe(6);
    expect(action.events).toHaveLength(2);
    const order = nodes.find((node) => node.key === 'order:o1')!;
    expect(order.anchorSeq).toBe(4);
    expect(order.lastSeq).toBe(7);
  });

  it('uses the turn trigger tick as the boundary key when it can be paired', () => {
    const nodes = buildExecutorNodes({
      turns: [turn({ anchorSeq: 1, turnSeq: 2, tickSeq: 9 })],
      activity: [event(1, 'clock/tick', { barCount: 1 }), event(2, 'turn/start', { turn: 1 })],
    });
    expect(nodes.map((node) => node.key)).toEqual(['tick:9', 'turn-process:1']);
    expect(nodes[0]?.kind).toBe('clock-tick');
  });

  it('treats an anchor tick as a boundary even without trigger.tickSeq', () => {
    const nodes = buildExecutorNodes({
      turns: [turn({ tickSeq: null })],
      activity: [event(1, 'clock/tick', {}), event(2, 'title/title', {})],
    });
    expect(nodes.map((node) => node.key)).toEqual(['tick:seq:1', 'event:2']);
    expect(nodes[0]?.kind).toBe('clock-tick');
  });

  it('falls back to a clock key for a tick outside every Turn', () => {
    const nodes = buildExecutorNodes({ turns: [], activity: [event(1, 'clock/tick', {})] });
    expect(nodes[0]?.key).toBe('clock:1');
    expect(nodes[0]?.kind).toBe('system');
  });
});
