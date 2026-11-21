import { expect, it } from 'vitest';
import type { MarketSeries } from '../src/market.ts';
import { createExecutorLoop } from '../src/loop.ts';
import { fakeClock } from './helpers/fake-clock.ts';
import { loopCompose } from './helpers/fake-compose.ts';

const SCHEDULE = { kind: 'every', everyMs: 60_000 } as const;
const SERIES: MarketSeries = { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m' };

it('reads the market port on an empty tick and writes a snapshot observation', async () => {
  const calls: MarketSeries[][] = [];
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock, now: () => 1_000,
    series: () => [SERIES],
    observation: {
      observe: async (series) => {
        calls.push([...series]);
        return [{ ...series[0]!, at: 999, last: 68_000, changePct: 1.5 }];
      },
    },
  });

  loop.start(SCHEDULE);
  await clock.emit({ at: 1_000, scheduledAt: 1_000, cause: 'schedule' });

  expect(calls).toEqual([[SERIES]]);
  expect(appended.find((event) => event.type === 'market/observation')?.data).toEqual({
    venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', at: 1_000,
    first: 68_000, last: 68_000, high: 68_000, low: 68_000, count: 0, volume: 0, changePct: 1.5,
  });
  expect(appended.at(-1)?.data).toEqual({ turn: 1, reason: 'heartbeat' });
});

it('merges bars with the snapshot and drops a quote nobody asked for', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock, now: () => 1_000,
    series: () => [SERIES],
    observation: {
      observe: async () => [
        { ...SERIES, at: 999, last: 68_000, changePct: 1.5 },
        { venue: 'binance', instrument: 'ETHUSDT', timeframe: '1m', at: 999, last: 3_000 },
      ],
    },
  });

  loop.start(SCHEDULE);
  loop.onBar({ ...SERIES, time: 60_000, open: 100, high: 103, low: 99, close: 102, volume: 2 });
  await clock.emit({ at: 60_000, scheduledAt: 60_000, cause: 'bar', barCount: 1 });

  const observations = appended.filter((event) => event.type === 'market/observation').map((event) => event.data);
  expect(observations).toEqual([{
    venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', at: 60_000,
    first: 100, last: 102, high: 103, low: 99, count: 1, volume: 2, changePct: 1.5,
  }]);
});

it('contains a market port failure but keeps the bars and closes the step', async () => {
  const { compose, appended } = loopCompose();
  const clock = fakeClock();
  const loop = createExecutorLoop({
    compose, clock, now: () => 1_000,
    series: () => [SERIES],
    observation: { observe: async () => { throw new Error('feed down'); } },
  });

  loop.start(SCHEDULE);
  loop.onBar({ ...SERIES, time: 60_000, open: 100, high: 103, low: 99, close: 102, volume: 2 });
  await clock.emit({ at: 60_000, scheduledAt: 60_000, cause: 'bar', barCount: 1 });

  expect(appended.find((event) => event.type === 'error/error')?.data)
    .toEqual({ code: 'market-observe-error', retryable: true });
  expect(appended.filter((event) => event.type === 'market/observation')).toHaveLength(1);
  expect(appended.filter((event) => event.type === 'step/start')).toHaveLength(1);
  expect(appended.filter((event) => event.type === 'step/end')).toEqual([
    expect.objectContaining({ data: { turn: 1, step: 1, status: 'error' } }),
  ]);
  expect(appended.at(-1)?.data).toEqual({ turn: 1, reason: 'error' });
});
