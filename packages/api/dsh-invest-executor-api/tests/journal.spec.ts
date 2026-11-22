import { describe, expect, it } from 'vitest';
import { createExecutorSessionApi } from '../src/api.ts';
import { createExecutorSessionRoutes } from '../src/routes.ts';
import { bridgeOf, event, listing, recordOf, sourceWith } from './fixtures.ts';

function events() {
  return [
    ...Array.from({ length: 30 }, (_, i) => event(i + 1, 'clock/tick', { barCount: 1 })),
    event(31, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 1 } }),
    event(32, 'action/call', { actionId: 'a1', name: 'order.place', actor: 'agent', admission: 'next-step', target: { kind: 'executor', executorId: 'x', accountId: 'a' }, turn: 1 }),
    event(33, 'turn/end', { turn: 1, reason: 'completed' }),
    ...Array.from({ length: 30 }, (_, i) => event(34 + i, 'clock/tick', { barCount: 1 })),
    event(64, 'turn/start', { turn: 2, trigger: { kind: 'clock', tickSeq: 2 } }),
  ];
}

describe('executor journal', () => {
  it('opens with a tail window, projections, and a chat baseline', async () => {
    const record = recordOf(events());
    const api = createExecutorSessionApi({ bridge: bridgeOf([listing()]), sessions: sourceWith(record) });
    const frames: any[] = [];
    for await (const frame of api.journal(record.id, 65)) frames.push(frame);
    expect(frames).toHaveLength(1);
    expect(frames[0].type).toBe('opened');
    expect(frames[0].cursor).toBe(64);
    expect(frames[0].entries.length).toBeGreaterThan(0);
    expect(frames[0].entries.at(-1).seq).toBe(64);
    expect(frames[0].projections.executorSessionId).toBe(record.id);
    expect(frames[0].projections).not.toHaveProperty('activity');
    expect(frames[0].chatBaseline.turns[0]).toMatchObject({ anchorSeq: 30, turnSeq: 31, tickSeq: 1 });
  });

  it('exposes the journal route as an SSE stream', async () => {
    const record = recordOf(events());
    const api = createExecutorSessionApi({ bridge: bridgeOf([listing()]), sessions: sourceWith(record) });
    const reply = await createExecutorSessionRoutes(api)({
      method: 'GET',
      path: `/dsh-invest/executor-sessions/${record.id}/journal?fromSeq=65`,
    });
    expect(reply.status).toBe(200);
    if (!reply.ok || !('stream' in reply)) throw new Error('not a stream');
    const frames: string[] = [];
    for await (const frame of reply.stream) frames.push(frame);
    expect(frames).toHaveLength(1);
    expect(frames[0]).toContain('"type":"opened"');
  });
});
