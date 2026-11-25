import { expect, it } from 'vitest';
import { ExecutorRegistry } from 'dsh-invest-executor';
import type { PendingExecutorEvent } from 'dsh-invest-executor';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { ExecutorFactory, TradingExecutor } from '../../../src/host/trading/executors.ts';
import { createExecutorSessionService } from '../../../src/host/trading/executor-session-service.ts';
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts';
import { reconcileExecutorSession } from '../../../src/host/trading/executor-session-reconcile.ts';
import { event, fakeTimers, handleOf, headerOf, TRADING_ACCOUNT } from './helpers/executor-session.ts';

function rig(
  events: readonly ExecutorEvent[] = [],
  trading: Partial<TradingExecutor> = {},
  extra: Partial<Parameters<typeof reconcileExecutorSession>[0]> = {},
) {
  const { handle } = handleOf(events);
  const appended: PendingExecutorEvent[] = [];
  const notified: Array<Parameters<NonNullable<Parameters<typeof reconcileExecutorSession>[0]['notifyAgent']>>[0]> = [];
  let halted = 0;
  let haltedAt = -1;
  return {
    handle,
    appended,
    notified,
    halted: () => halted,
    haltedAt: () => haltedAt,
    run: () => reconcileExecutorSession({
      handle,
      openExecution: () => ({ trading: { id: 'paper:binance:usdm', modes: ['paper'], place: async () => ({}), ...trading } as TradingExecutor, tradingAccount: TRADING_ACCOUNT }),
      append: async (entry) => { appended.push(entry); },
      now: () => 1,
      slaMs: 1_000,
      notifyAgent: async (input) => { notified.push(input); return true; },
      halt: () => { halted += 1; haltedAt = appended.length; },
      ...extra,
    }),
  };
}

it('does nothing for an executor without venue reconciliation hooks', async () => {
  const { run, appended } = rig();
  expect(await run()).toEqual({ checked: 0, drift: 0, resolved: 0, failed: 0 });
  expect(appended).toEqual([]);
});

it('writes started and no drift when the venue agrees', async () => {
  const { run, appended } = rig([], {
    reconcile: async () => ({ ok: true }),
    openOrders: async () => [],
  });
  expect(await run()).toEqual({ checked: 1, drift: 0, resolved: 0, failed: 0 });
  expect(appended.map((entry) => entry.type)).toEqual(['reconcile/started', 'reconcile/finished']);
  // 收尾事件指回本次 started 的 seq（测试替身的 lastSeq 恒为 0）。
  expect(appended[1]?.data).toEqual({ executorId: 'paper:binance:usdm', accountId: 'a1', sourceSeq: 0, count: 0 });
});

it('writes drift + assigned when the venue disagrees, and resolves it later', async () => {
  const { run, appended } = rig([], {
    reconcile: async () => ({ ok: false, message: 'balance mismatch' }),
    openOrders: async () => [],
  });
  expect(await run()).toEqual({ checked: 1, drift: 1, resolved: 0, failed: 0 });
  expect(appended.map((entry) => entry.type)).toEqual(['reconcile/started', 'reconcile/drift', 'reconcile/assigned', 'reconcile/finished']);
  expect(appended[1]?.data).toMatchObject({
    executorId: 'paper:binance:usdm', accountId: 'a1',
    diff: [{ field: 'venue', local: 'ok', external: 'balance mismatch' }],
    requiresAgent: true,
  });
  expect(appended[2]?.data).toMatchObject({ taskId: 'task:paper:binance:usdm:0', sourceSeq: 0, slaMs: 1_000, channels: ['agent'] });
});

it('detects a local open order missing at the venue and an external order missing locally', async () => {
  const { run, appended } = rig([
    event(1, 'order/ack', { executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', clientOrderId: 'local-1', status: 'ack', qty: 1, price: 1 }),
  ], {
    openOrders: async () => [{ clientOrderId: 'external-1' }],
  });
  expect(await run()).toEqual({ checked: 1, drift: 1, resolved: 0, failed: 0 });
  expect(appended[1]?.data).toMatchObject({
    diff: [
      { field: 'open-order', local: 'local-1', external: 'missing' },
      { field: 'external-order', local: 'missing', external: 'external-1' },
    ],
  });
});

it('resolves the open assigned task when the next pass is clean', async () => {
  const { run, appended } = rig([
    event(1, 'reconcile/drift', { executorId: 'paper:binance:usdm', accountId: 'a1', diff: [{ field: 'venue', local: 'ok', external: 'x' }], requiresAgent: true }),
    event(2, 'reconcile/assigned', { taskId: 't1', sourceSeq: 1, slaMs: 1, channels: ['agent'] }),
  ], {
    reconcile: async () => ({ ok: true }),
    openOrders: async () => [],
  });
  expect(await run()).toEqual({ checked: 1, drift: 0, resolved: 1, failed: 0 });
  expect(appended.map((entry) => entry.type)).toEqual(['reconcile/started', 'reconcile/resolved', 'reconcile/finished']);
  expect(appended[1]?.data).toEqual({ taskId: 't1', executorId: 'paper:binance:usdm', diff: [], resolvedBy: 'system' });
});

it('writes reconcile/failed and keeps going when the venue throws', async () => {
  const { run, appended } = rig([], { reconcile: async () => { throw new Error('network down'); } });
  expect(await run()).toEqual({ checked: 1, drift: 0, resolved: 0, failed: 1 });
  expect(appended.map((entry) => entry.type)).toEqual(['reconcile/started', 'reconcile/failed', 'reconcile/finished']);
  expect(appended[1]?.data).toMatchObject({ message: 'network down' });
});


it('auto-review 把差异发给绑定的 agent 会话', async () => {
  const { run, appended, notified } = rig(
    [event(1, 'link/agent', { sessionId: 'agent-1' })],
    { reconcile: async () => ({ ok: false, message: 'balance mismatch' }), openOrders: async () => [] },
    { policy: { id: 'auto-review' } },
  );
  expect(await run()).toEqual({ checked: 1, drift: 1, resolved: 0, failed: 0 });
  expect(appended.find((entry) => entry.type === 'reconcile/assigned')?.data).toMatchObject({ sessionId: 'agent-1' });
  expect(notified).toHaveLength(1);
  expect(notified[0]).toMatchObject({ executorSessionId: 'es_1', sessionId: 'agent-1', executorId: 'paper:binance:usdm' });
  expect(notified[0]?.diffs).toHaveLength(1);
});

it('record 不叫醒 agent，只留 assigned 行', async () => {
  const { run, notified } = rig(
    [event(1, 'link/agent', { sessionId: 'agent-1' })],
    { reconcile: async () => ({ ok: false, message: 'balance mismatch' }), openOrders: async () => [] },
    { policy: { id: 'record' } },
  );
  await run();
  expect(notified).toEqual([]);
});

it('halt 等本轮差异写完再停住会话', async () => {
  const { run, appended, halted, haltedAt, notified } = rig(
    [event(1, 'link/agent', { sessionId: 'agent-1' })],
    { reconcile: async () => ({ ok: false, message: 'balance mismatch' }), openOrders: async () => [] },
    { policy: { id: 'halt' } },
  );
  await run();
  expect(halted()).toBe(1);
  expect(haltedAt()).toBe(appended.length);
  expect(appended.map((entry) => entry.type)).toEqual([
    'reconcile/started', 'reconcile/drift', 'reconcile/assigned', 'reconcile/finished',
  ]);
  expect(notified).toHaveLength(1);
});

it('halt 策略下用真实 service 停会话，drift/finished 先落盘且不抛错', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const trading = {
    id: 'paper:binance:usdm', modes: ['paper'],
    async place() { return {}; },
    async reconcile() { return { ok: false, message: 'balance mismatch' }; },
    async openOrders() { return []; },
  } as unknown as TradingExecutor;
  const factory: ExecutorFactory = {
    id: 'paper:binance:usdm', venue: 'binance', mode: 'paper', create: () => trading,
  };
  const registry = new ExecutorRegistry();
  const host = registerExecutionFactories({
    registry,
    factories: [factory],
    rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }],
  });
  const time = fakeTimers();
  const service = createExecutorSessionService({
    persistence,
    registry,
    bind: host.bind,
    market: { observe: async () => [] },
    openExecution: () => ({ trading, tradingAccount: TRADING_ACCOUNT }),
    now: time.now,
    timers: time.timers,
    reconcilePolicyFor: async () => ({ id: 'halt' }),
    halt: async (id) => { await service.stop(id); },
  });
  await service.create(headerOf());

  const report = await service.reconcile('es_1');

  expect(report).toMatchObject({ checked: 1, drift: 1, resolved: 0, failed: 0 });
  expect(service.activeIds()).toEqual([]);
  const types = (await persistence.read('es_1')).map((event) => event.type);
  const driftAt = types.indexOf('reconcile/drift');
  const finishedAt = types.indexOf('reconcile/finished');
  const stoppedAt = types.indexOf('session/stopped');
  expect(driftAt).toBeGreaterThan(-1);
  expect(finishedAt).toBeGreaterThan(driftAt);
  expect(stoppedAt).toBeGreaterThan(finishedAt);
  expect(types.at(-1)).toBe('session/stopped');
});

it('auto-review + target new 走后台会话，拿不到时回落到绑定会话', async () => {
  const events = [event(1, 'link/agent', { sessionId: 'agent-1' })];
  const trading = { reconcile: async () => ({ ok: false, message: 'balance mismatch' }), openOrders: async () => [] };
  const created = rig(events, trading, {
    policy: { id: 'auto-review', config: { target: 'new' } },
    ensureReviewSession: async () => 'session-review',
  });
  await created.run();
  expect(created.notified[0]).toMatchObject({ sessionId: 'session-review' });

  const fallback = rig(events, trading, {
    policy: { id: 'auto-review', config: { target: 'new' } },
    ensureReviewSession: async () => undefined,
  });
  await fallback.run();
  expect(fallback.notified[0]).toMatchObject({ sessionId: 'agent-1' });
});
