import { expect, it } from 'vitest';
import { createBarInbox } from '../src/bars.ts';
import type { InboundBar } from '../src/bars.ts';
import { createExecutorLoop } from '../src/loop.ts';
import { fakeClock } from './helpers/fake-clock.ts';
import { loopCompose } from './helpers/fake-compose.ts';

const SCHEDULE = { kind: 'every', everyMs: 60_000 } as const;

const bar = (overrides: Partial<InboundBar> = {}): InboundBar => ({
  venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', time: 0,
  open: 100, high: 101, low: 99, close: 100.5, volume: 2, ...overrides,
});

it('aggregates bars by venue, instrument, and timeframe', () => {
  const inbox = createBarInbox();
  expect(inbox.add(bar({ time: 60_000, open: 100, high: 103, low: 99, close: 102, volume: 2 }))).toBe(true);
  expect(inbox.add(bar({ time: 120_000, open: 102, high: 104, low: 101, close: 103, volume: 3 }))).toBe(true);
  expect(inbox.add(bar({ timeframe: '5m', time: 60_000, open: 50, high: 55, low: 49, close: 54, volume: undefined }))).toBe(true);

  expect(inbox.peek()).toEqual([
    { key: 'binance|BTCUSDT|1m', venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', first: 100, last: 103, high: 104, low: 99, count: 2, volume: 5, fromTime: 60_000, toTime: 120_000 },
    { key: 'binance|BTCUSDT|5m', venue: 'binance', instrument: 'BTCUSDT', timeframe: '5m', first: 50, last: 54, high: 55, low: 49, count: 1, volume: 0, fromTime: 60_000, toTime: 60_000 },
  ]);
});

it('drains each aggregate exactly once', () => {
  const inbox = createBarInbox();
  inbox.add(bar());
  expect(inbox.drain()).toHaveLength(1);
  expect(inbox.peek()).toEqual([]);
  expect(inbox.drain()).toEqual([]);
});

it('drops a bar whose price, range, or time is unusable', () => {
  const inbox = createBarInbox();
  expect(inbox.add(bar({ high: Number.NaN }))).toBe(false);
  expect(inbox.add(bar({ low: 0 }))).toBe(false);
  expect(inbox.add(bar({ close: Number.POSITIVE_INFINITY }))).toBe(false);
  expect(inbox.add(bar({ high: 99, low: 100 }))).toBe(false);
  expect(inbox.add(bar({ time: 1.5 }))).toBe(false);
  expect(inbox.add(bar({ volume: -1 }))).toBe(false);
  expect(inbox.add(bar({ instrument: '' }))).toBe(false);
  expect(inbox.peek()).toEqual([]);
});

it('buffers a bar, requests one bar tick, and writes only an observation', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });
  loop.start(SCHEDULE);

  expect(loop.onBar(bar({ time: 60_000, open: 100, high: 103, low: 99, close: 102, volume: 2 }))).toBe(true);
  expect(clock.requests).toEqual(['bar']);
  expect(loop.inbox()).toHaveLength(1);

  await clock.emit({ at: 60_000, scheduledAt: 60_000, cause: 'bar', barCount: 1 });

  expect(loop.inbox()).toEqual([]);
  expect(appended.some((event) => event.type === 'market/bar')).toBe(false);
  expect(appended.find((event) => event.type === 'market/observation')?.data).toEqual({
    venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', at: 60_000,
    first: 100, last: 102, high: 103, low: 99, count: 1, volume: 2,
  });
  expect(appended.at(-1)?.data).toEqual({ turn: 1, reason: 'heartbeat' });
});

it('drops bars while the loop is not running', async () => {
  const { compose } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({ compose, clock, now: () => 1_000 });

  expect(loop.onBar(bar())).toBe(false);
  loop.start(SCHEDULE);
  await loop.stop();
  expect(loop.onBar(bar())).toBe(false);
  expect(clock.requests).toEqual([]);
});
