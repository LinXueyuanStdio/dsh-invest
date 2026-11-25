import { expect, it } from 'vitest';
import { ExecutorRegistry } from 'dsh-invest-executor';
import { createSessionCompose, sessionSeedOf } from '../../../src/host/trading/executor-session-compose.ts';
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts';
import { EVERY_MINUTE, event, handleOf, legacyFactory, targetOf, TRADING_ACCOUNT } from './helpers/executor-session.ts';

const rules = [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }];
const E1 = targetOf('paper:binance:usdm', 'a1');

async function rig(events = [event(1, 'action/call', { actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', target: E1, args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' } })]) {
  const { handle, appended } = handleOf(events);
  const registry = new ExecutorRegistry();
  const calls: string[] = [];
  const trading = legacyFactory().create({} as never);
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules });
  const seed = await sessionSeedOf(handle);
  const compose = await createSessionCompose({
    registry, handle, restore: seed.pending, bind: host.bind, now: () => 1_000,
    openExecution: () => ({ trading: { ...trading, place: async () => { calls.push('place'); return { orderId: 'o-1' }; } }, tradingAccount: TRADING_ACCOUNT }),
  });
  return { handle, appended, compose, calls, host };
}

it('folds the log once into pending rows, lastTickAt, and tickSeq', async () => {
  const { handle } = handleOf([
    event(1, 'action/call', { actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', target: E1, args: {} }),
    event(2, 'clock/started', { schedule: EVERY_MINUTE, nextAt: 60_000 }),
    event(3, 'clock/tick', { at: 60_000, scheduledAt: 60_000, cause: 'schedule', coalescedCount: 0, barCount: 0 }),
    event(4, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 4 } }),
    event(5, 'action/result', { actionId: 'a', status: 'accepted' }),
  ]);
  await expect(sessionSeedOf(handle)).resolves.toEqual({ pending: [], lastTickAt: 60_000, tickSeq: 4, terminal: false, recoverable: false, executorStates: {} });
});

it('restores executor rows to their own inbox and compose rows to the compose inbox', async () => {
  const executorRow = await rig();
  expect(executorRow.compose.inbox().map((item) => [item.actionId, item.owner, item.status])).toEqual([['a', 'executor', 'pending']]);
  expect(executorRow.compose.executorOf(E1)?.inbox().map((item) => item.actionId)).toEqual(['a']);

  const composeRow = await rig([
    event(1, 'action/call', { actionId: 'p', name: 'compose.pause', actor: 'human', admission: 'next-step', target: { kind: 'compose' }, args: {} }),
  ]);
  expect(composeRow.compose.inbox().map((item) => [item.actionId, item.owner])).toEqual([['p', 'compose']]);
  expect(composeRow.compose.executorOf(E1)?.inbox()).toEqual([]);
});

it('writes compose and worker events through one serial seq', async () => {
  const { compose, appended, calls } = await rig();
  await Promise.all([
    compose.append({ type: 'title/title', data: { text: '执行会话', source: 'auto' } }),
    compose.append({ type: 'session/running', data: { status: 'running' } }),
  ]);
  await expect(compose.executorOf(E1)!.pumpOne(() => ({ outcome: 'allow' }))).resolves.toMatchObject({ status: 'filled' });
  expect(calls).toEqual(['place']);
  expect(appended.map((entry) => entry.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(appended.map((entry) => entry.type)).toEqual([
    'title/title', 'session/running', 'venue/call', 'order/intent',
    'order/submitted', 'order/filled', 'fill/fill', 'venue/result',
  ]);
  expect(appended.every((entry) => entry.time === 1_000)).toBe(true);
  expect(appended.filter((entry) => entry.type === 'venue/call')).toHaveLength(1);
});

it('restores the executor-owned ledger from the last plugin record', async () => {
  const { handle } = handleOf([
    event(1, 'plugin:executor-state', { executorId: 'paper:binance:usdm', state: { cash: 90 } }),
    event(2, 'plugin:executor-state', { executorId: 'paper:binance:usdm', state: { cash: 80 } }),
  ]);
  const seed = await sessionSeedOf(handle);
  expect(seed.executorStates).toEqual({ 'paper:binance:usdm': { cash: 80 } });
  const restored: unknown[] = [];
  const registry = new ExecutorRegistry();
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules });
  await createSessionCompose({
    registry, handle, restore: seed.pending, restoreStates: seed.executorStates,
    bind: host.bind, now: () => 1_000,
    openExecution: () => ({
      trading: {
        ...legacyFactory().create({} as never),
        restoreState: (id: string, state: unknown) => { restored.push([id, state]); },
      },
      tradingAccount: TRADING_ACCOUNT,
    }),
  });
  expect(restored).toEqual([['es_1', { cash: 80 }]]);
});
