import { describe, expect, it } from 'vitest';
import { HISTORY_MAX_EVENTS, HISTORY_MIN_EVENTS, selectHistoryPage } from '../src/history.ts';

function event(seq: number, type = 'clock/tick'): { seq: number; time: number; type: string; data: Record<string, unknown> } {
  return { seq, time: seq, type, data: {} };
}

describe('selectHistoryPage', () => {
  it('selects at least 50 events and two turns, starting at a turn boundary', () => {
    const events = [
      ...Array.from({ length: 30 }, (_, i) => event(i + 1)),
      event(31, 'turn/start'), ...Array.from({ length: 25 }, (_, i) => event(32 + i)),
      event(57, 'turn/start'), ...Array.from({ length: 25 }, (_, i) => event(58 + i)),
    ];
    const page = selectHistoryPage(events as never, {
      beforeSeq: 100,
      minEvents: HISTORY_MIN_EVENTS,
      minTurns: 2,
      maxEvents: HISTORY_MAX_EVENTS,
    });
    expect(page.events.length).toBeGreaterThanOrEqual(50);
    expect(page.events[0]?.type).toBe('turn/start');
    expect(page.firstSeq).toBe(31);
    expect(page.hasMore).toBe(true);
    expect(page.totalEvents).toBe(82);
  });

  it('honors an inclusive through cursor independently of the live tail', () => {
    const events = [...Array.from({ length: 30 }, (_, i) => event(i + 1)), event(31, 'turn/start'), ...Array.from({ length: 29 }, (_, i) => event(32 + i))];
    const page = selectHistoryPage(events as never, {
      beforeSeq: 61, throughSeq: 40, minEvents: 5, minTurns: 1, maxEvents: 100,
    });
    expect(page.events.at(-1)?.seq).toBe(40);
    expect(page.hasMore).toBe(true);
    expect(page.asOfSeq).toBe(40);
    expect(page.totalEvents).toBe(60);
  });

  it('caps an oversized turn without claiming history is exhausted', () => {
    const events = Array.from({ length: 700 }, (_, i) => event(i + 1));
    const page = selectHistoryPage(events as never, {
      beforeSeq: 701,
      minEvents: 50,
      minTurns: 2,
      maxEvents: 500,
    });
    expect(page.events).toHaveLength(500);
    expect(page.firstSeq).toBe(201);
    expect(page.hasMore).toBe(true);
  });
});
