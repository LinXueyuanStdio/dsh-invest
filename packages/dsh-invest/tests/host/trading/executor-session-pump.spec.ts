import { expect, it } from 'vitest';
import { ExecutorRegistry } from 'dsh-invest-executor';
import type { AuthorizeDecision } from 'dsh-invest-executor';
import type { InboundBar } from 'dsh-invest-executor-loop';
import { createSessionCompose, sessionSeedOf } from '../../../src/host/trading/executor-session-compose.ts';
import { createExecutorSessionRuntime } from '../../../src/host/trading/executor-session-runtime.ts';
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts';
import { event, fakeTimers, flush, handleOf, legacyFactory, targetOf, TRADING_ACCOUNT } from './helpers/executor-session.ts';

const BAR: InboundBar = { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', time: 60_000, open: 100, high: 101, low: 99, close: 100.5, volume: 1 };
const REQUEST = { policy: 'human-approval', deadline: 1_000, summary: 'order.place BTCUSDT' };

it('leaves an ask claimed without executing, then pumps the same item on allow', async () => {
  const E1 = targetOf('paper:binance:usdm', 'a1');
  const { handle, appended } = handleOf([
    event(1, 'session/running', {}),
    event(2, 'action/call', {
      actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', target: E1,
      args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' },
    }),
  ]);
  const registry = new ExecutorRegistry();
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }] });
  const placed: unknown[] = [];
  const trading = { ...legacyFactory().create({} as never), place: async (intent: unknown) => { placed.push(intent); return { orderId: 'o-1' }; } };
  const compose = await createSessionCompose({
    registry, handle, bind: host.bind, restore: (await sessionSeedOf(handle)).pending, now: () => 1_000,
    openExecution: () => ({ trading, tradingAccount: TRADING_ACCOUNT }),
  });
  let decision: AuthorizeDecision = { outcome: 'ask', request: REQUEST };
  const time = fakeTimers();
  const runtime = createExecutorSessionRuntime({
    composeOf: () => compose, market: { observe: async () => [] }, now: time.now, timers: time.timers,
    authorize: async () => decision,
  });
  await runtime.opened(handle);
  await flush();

  expect(runtime.onBar('es_1', BAR)).toBe(true);
  await flush();
  expect(placed).toEqual([]);
  expect(compose.inbox().map((item) => [item.actionId, item.status])).toEqual([['a', 'claimed']]);
  expect(appended.some((entry) => entry.type === 'action/result')).toBe(false);
  expect(appended.filter((entry) => entry.type === 'turn/end').at(-1)?.data).toMatchObject({ reason: 'pending' });

  decision = { outcome: 'allow' };
  await runtime.onBar('es_1', BAR);
  await flush();
  expect(placed).toHaveLength(1);
  expect(appended.filter((entry) => entry.type === 'action/result').at(-1)?.data).toMatchObject({ actionId: 'a', status: 'accepted' });
  await runtime.release('es_1');
});
