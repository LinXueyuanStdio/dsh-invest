import { describe, expect, it } from 'vitest';
import { createExecutorSessionApi } from '../src/api.ts';
import { bridgeOf, event, listing, recordOf, sourceWith } from './fixtures.ts';

function historyEvents(): ReturnType<typeof event>[] {
  const events: ReturnType<typeof event>[] = [];
  for (let seq = 1; seq <= 120; seq += 1) {
    if (seq === 31 || seq === 61 || seq === 91) {
      events.push(event(seq, 'turn/start', { turn: (seq - 31) / 30 + 1, trigger: { kind: 'clock', tickSeq: (seq - 31) / 30 + 1 } }));
    } else if (seq === 10) {
      events.push(event(seq, 'order/ack', {
        clientOrderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a-perp',
        mode: 'paper', status: 'ack', qty: '0.05', price: '68420', instrument: 'BTCUSDT', side: 'buy',
      }));
    } else {
      events.push(event(seq, 'clock/tick', { barCount: 1, coalescedCount: 0 }));
    }
  }
  events.push(event(121, 'clock/tick', { barCount: 1, coalescedCount: 0 }));
  return events;
}

describe('paged executor session view', () => {
  it('keeps projections full while snapshot activity is one tail page', async () => {
    const record = recordOf(historyEvents());
    const api = createExecutorSessionApi({ bridge: bridgeOf([listing()]), sessions: sourceWith(record) });
    const view = await api.snapshot(record.id);
    expect(view.orders).toHaveLength(1);
    expect(view.activity.length).toBeLessThan(121);
    expect(view.turns).toHaveLength(3);
    expect(view.turns?.at(-1)?.status).toBe('open');
    expect(view.turns?.[0]?.startSeq).toBe(31);
    expect(view.turns?.[0]?.anchorSeq).toBe(30);
    expect(view.turns?.[0]?.turnSeq).toBe(31);
    expect(view.turns?.[0]?.tickSeq).toBe(1);
    expect(view.history?.hasMore).toBe(true);
    expect(view.history?.loadedEvents).toBe(view.activity.length);
    expect(view.history?.totalEvents).toBe(121);
  });

  it('opens SSE with the tail page and does not replay the whole log', async () => {
    const record = recordOf(historyEvents());
    const api = createExecutorSessionApi({ bridge: bridgeOf([listing()]), sessions: sourceWith(record) });
    const frames: Awaited<ReturnType<typeof collect>> = await collect(api.eventStream(record.id, 121));
    expect(frames).toHaveLength(1);
    const first = frames[0];
    expect(first?.type).toBe('view/replace');
    expect(first?.type === 'view/replace' ? first.view.activity.at(-1)?.seq : undefined).toBe(121);
    expect(first?.type === 'view/replace' ? first.view.history?.firstSeq : 0).toBeGreaterThan(1);
    expect(first?.type === 'view/replace' ? first.view.history?.totalEvents : undefined).toBe(121);
  });
});

async function collect(stream: AsyncIterable<unknown>): Promise<readonly any[]> {
  const frames: any[] = [];
  for await (const frame of stream) frames.push(frame);
  return frames;
}
