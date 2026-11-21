import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { ExecutorRegistry } from 'dsh-invest-executor';
import { createJsonlExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence-jsonl';
import type { LiveBarEvent, LiveSubscription } from '../../../src/host/feed/live.ts';
import { createExecutorSessionService, type ExecutorSessionService } from '../../../src/host/trading/executor-session-service.ts';
import { createExecutorSessionMarket } from '../../../src/host/trading/executor-session-market.ts';
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts';
import { fakeTimers, flush, headerOf, legacyFactory, TRADING_ACCOUNT } from './helpers/executor-session.ts';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

function fakeLive() {
  const subscriptions: Array<{ emit: (event: LiveBarEvent) => void; stopped: boolean }> = [];
  return {
    subscriptions,
    live: {
      subscribe(_query: unknown, onBar: (event: LiveBarEvent) => void): LiveSubscription {
        const entry = { emit: onBar, stopped: false };
        subscriptions.push(entry);
        return { query: _query as never, transport: () => 'polling', stop() { entry.stopped = true; } };
      },
    },
  };
}

it('feeds a live bar into the loop and writes a real market observation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-executor-bar-'));
  roots.push(root);
  const { subscriptions, live } = fakeLive();
  let service!: ExecutorSessionService;
  const market = createExecutorSessionMarket({
    live: () => live,
    positionsOf: async () => [{ instrumentId: 'BTCUSDT' }],
    onBar: (id, bar) => { service.runtime.onBar(id, bar); },
    onStream: (id, event) => {
      const compose = service.composeOf(id);
      if (compose !== undefined) void compose.append(event as never);
    },
    refreshMs: 10_000_000,
  });
  const registry = new ExecutorRegistry();
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }] });
  const time = fakeTimers();
  service = createExecutorSessionService({
    persistence: createJsonlExecutorSessionPersistence({ root, project: null }),
    registry,
    bind: host.bind,
    market: { observe: async () => [] },
    openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
    series: (handle) => market.seriesOf(handle.id),
    onAttach: (handle) => { market.attach(handle); },
    onDetach: (id) => { market.detach(id); },
    now: time.now,
    timers: time.timers,
  });
  const handle = await service.create(headerOf());
  await flush();
  expect(subscriptions).toHaveLength(1);

  subscriptions[0]!.emit({ bar: { time: 1, open: 100, high: 103, low: 99, close: 102 }, closed: false, transport: 'polling' });
  await flush();
  subscriptions[0]!.emit({ bar: { time: 2, open: 102, high: 105, low: 101, close: 104 }, closed: false, transport: 'polling' });

  // 轮询到 turn 和 observation 都落盘，避免固定等待在 CI 负载下抖动。
  let events: Awaited<ReturnType<typeof readAll>> = [];
  const readAll = async () => {
    const out = [];
    for await (const event of handle.events()) out.push(event);
    return out;
  };
  for (let attempt = 0; attempt < 100; attempt += 1) {
    events = await readAll();
    if (events.some((event) => event.type === 'turn/start') && events.some((event) => event.type === 'market/observation')) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(events.map((event) => event.type)).toContain('market/stream/open');
  expect(events.filter((event) => event.type === 'clock/tick').map((event) => event.data)).toContainEqual(
    expect.objectContaining({ cause: 'bar', barCount: 1 }),
  );
  expect(events.filter((event) => event.type === 'turn/start')).toHaveLength(1);
  expect(events.find((event) => event.type === 'market/observation')?.data).toMatchObject({
    venue: 'binance', instrument: 'BTCUSDT', timeframe: '1',
    first: 102, last: 104, high: 105, low: 101, count: 1,
  });

  await service.close(handle.id);
  market.dispose();
  host.dispose();
});
