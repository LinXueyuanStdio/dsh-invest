import { describe, expect, it } from 'vitest';
import { createExecutorSessionApi } from '../src/api.ts';
import { createExecutorSessionRoutes } from '../src/routes.ts';
import { bridgeOf, event, listing, recordOf, sourceWith } from './fixtures.ts';

function historyEvents() {
  return Array.from({ length: 120 }, (_, i) => {
    const seq = i + 1;
    return seq === 31 || seq === 61 || seq === 91
      ? event(seq, 'turn/start', { turn: (seq - 31) / 30 + 1, cause: 'schedule' })
      : event(seq, 'clock/tick', { barCount: 1, coalescedCount: 0 });
  });
}

describe('executor history route', () => {
  it('returns a history page and validates the cursor', async () => {
    const record = recordOf(historyEvents());
    const api = createExecutorSessionApi({ bridge: bridgeOf([listing()]), sessions: sourceWith(record) });
    const routes = createExecutorSessionRoutes(api);
    const reply = await routes({
      method: 'GET',
      path: '/dsh-invest/executor-sessions/es_1/history?beforeSeq=120&minEvents=50&minTurns=2&maxEvents=500',
    });
    expect(reply.status).toBe(200);
    expect(reply.ok && 'body' in reply ? reply.body : undefined).toMatchObject({ hasMore: true, totalEvents: 120 });
    const bad = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/es_1/history' });
    expect(bad.status).toBe(400);
    expect(bad.ok).toBe(false);
    const zeroTurns = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/es_1/history?beforeSeq=120&minTurns=0' });
    expect(zeroTurns.status).toBe(400);
    const oversizedMin = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/es_1/history?beforeSeq=120&minEvents=50&maxEvents=20' });
    expect(oversizedMin.status).toBe(400);
  });
});
