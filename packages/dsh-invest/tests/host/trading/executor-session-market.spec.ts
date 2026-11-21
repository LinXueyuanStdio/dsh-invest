import { expect, it } from 'vitest';
import type { LiveBarEvent, LiveSubscription } from '../../../src/host/feed/live.ts';
import type { InboundBar } from 'dsh-invest-executor-loop';
import { createExecutorSessionMarket } from '../../../src/host/trading/executor-session-market.ts';
import { flush, handleOf } from './helpers/executor-session.ts';

interface FakeSubscription {
  readonly query: { readonly venue: string; readonly ticker: string; readonly timeframe: string };
  readonly emit: (event: LiveBarEvent) => void;
  stopped: boolean;
}

function fakeLive(): { subscriptions: FakeSubscription[]; live: { subscribe: (query: FakeSubscription['query'], onBar: (event: LiveBarEvent) => void) => LiveSubscription } } {
  const subscriptions: FakeSubscription[] = [];
  return {
    subscriptions,
    live: {
      subscribe(query, onBar) {
        const entry: FakeSubscription = { query, emit: onBar, stopped: false };
        subscriptions.push(entry);
        return {
          query,
          transport: () => 'polling',
          stop() { entry.stopped = true; },
        };
      },
    },
  };
}

function bar(time: number, close: number): LiveBarEvent {
  return { bar: { time, open: 1, high: close, low: 1, close }, closed: false, transport: 'polling' };
}

it('subscribes by venue and position, seeds the first batch, then feeds new bars', async () => {
  const { subscriptions, live } = fakeLive();
  const bars: Array<{ id: string; bar: InboundBar }> = [];
  const streams: string[] = [];
  const market = createExecutorSessionMarket({
    live: () => live,
    positionsOf: async (_handle, executor) => executor.accountId === 'a1' ? [{ instrumentId: 'BTCUSDT' }] : [],
    onBar: (id, entry) => { bars.push({ id, bar: entry }); },
    onStream: (_id, event) => { streams.push(event.type); },
    refreshMs: 10_000_000,
  });
  const { handle } = handleOf();
  market.attach(handle);
  await flush();

  expect(subscriptions.map((entry) => entry.query)).toEqual([{ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }]);
  expect(market.seriesOf('es_1')).toEqual([{ venue: 'binance', instrument: 'BTCUSDT', timeframe: '1' }]);
  expect(streams).toEqual(['market/stream/open']);

  // 第一根只播种，不开 turn。
  subscriptions[0]!.emit(bar(1, 100));
  expect(bars).toEqual([]);
  await flush();
  subscriptions[0]!.emit(bar(2, 101));
  subscriptions[0]!.emit(bar(2, 101));
  subscriptions[0]!.emit(bar(3, 102));
  expect(bars.map((entry) => [entry.bar.time, entry.bar.close, entry.bar.instrument])).toEqual([
    [2, 101, 'BTCUSDT'],
    [3, 102, 'BTCUSDT'],
  ]);

  market.detach('es_1');
  expect(subscriptions[0]!.stopped).toBe(true);
  expect(streams).toEqual(['market/stream/open', 'market/stream/close']);
  expect(market.seriesOf('es_1')).toEqual([]);
  market.dispose();
});

it('shares one upstream between sessions and only stops it after the last detach', async () => {
  const { subscriptions, live } = fakeLive();
  const bars: Array<{ id: string; bar: InboundBar }> = [];
  const market = createExecutorSessionMarket({
    live: () => live,
    positionsOf: async () => [{ instrumentId: 'BTCUSDT' }],
    onBar: (id, entry) => { bars.push({ id, bar: entry }); },
    refreshMs: 10_000_000,
  });
  const first = handleOf();
  const second = handleOf();
  const other = { ...second.handle, id: 'es_2' };
  market.attach(first.handle);
  market.attach(other);
  await flush();
  expect(subscriptions).toHaveLength(1);

  subscriptions[0]!.emit(bar(1, 100));
  await flush();
  subscriptions[0]!.emit(bar(2, 101));
  expect(bars.map((entry) => entry.id).sort()).toEqual(['es_1', 'es_2']);

  market.detach('es_1');
  expect(subscriptions[0]!.stopped).toBe(false);
  market.detach('es_2');
  expect(subscriptions[0]!.stopped).toBe(true);
  market.dispose();
});

it('does not subscribe when the session has no position yet', async () => {
  const { subscriptions, live } = fakeLive();
  const market = createExecutorSessionMarket({
    live: () => live,
    positionsOf: async () => [],
    onBar: () => {},
    refreshMs: 10_000_000,
  });
  market.attach(handleOf().handle);
  await flush();
  expect(subscriptions).toEqual([]);
  market.dispose();
});
