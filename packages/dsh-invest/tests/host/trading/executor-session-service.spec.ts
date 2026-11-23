import { expect, it } from 'vitest';
import { ExecutorRegistry } from 'dsh-invest-executor';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { createJsonlExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence-jsonl';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createExecutorSessionService } from '../../../src/host/trading/executor-session-service.ts';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts';
import type { ExecutorSessionRuntime, ExecutorSessionRuntimeOptions } from '../../../src/host/trading/executor-session-runtime.ts';
import { headerOf, legacyFactory, TRADING_ACCOUNT } from './helpers/executor-session.ts';

type EventOf = Parameters<typeof projectExecutorSession>[0][number];

function fakeRuntime(calls: string[]): ExecutorSessionRuntime {
  return {
    async created(handle) { calls.push(`created:${handle.id}`); },
    async opened(handle) { calls.push(`opened:${handle.id}`); },
    onBar() { return false; },
    wake() { return false; },
    async release(id) { calls.push(`release:${id}`); },
    size: 0,
    clockOf: () => undefined,
    loopOf: () => undefined,
  };
}

function rig(calls: string[], captured: { options?: ExecutorSessionRuntimeOptions } = {}) {
  const registry = new ExecutorRegistry();
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }] });
  return createExecutorSessionService({
    persistence: createMemoryExecutorSessionPersistence(),
    registry,
    bind: host.bind,
    market: { observe: async () => [] },
    openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
    createRuntime: (options) => { captured.options = options; return fakeRuntime(calls); },
    now: () => 1,
  });
}

it('attaches one runtime per session and reuses the handle it already has', async () => {
  const calls: string[] = [];
  const service = rig(calls);
  const handle = await service.create(headerOf());
  expect(calls).toEqual(['created:es_1']);
  expect(await service.open('es_1')).toBe(handle);
  expect(calls).toEqual(['created:es_1']);

  await service.close('es_1');
  await service.close('es_1');
  expect(calls).toEqual(['created:es_1', 'release:es_1']);
  expect(service.size).toBe(0);
  expect(await service.open('missing')).toBeUndefined();
});

it('writes link/agent at create and lists the persisted summaries', async () => {
  const service = rig([]);
  const handle = await service.create(headerOf(), { agentSessionId: 'agent-1', strategyId: 'p1' });
  const events: EventOf[] = [];
  for await (const event of handle.events()) events.push(event);
  expect(events.map((event) => event.type)).toEqual(['link/agent', 'title/title', 'plugin:executor-session/strategy', 'session/running']);
  expect(events[0]).toMatchObject({ type: 'link/agent', data: { sessionId: 'agent-1' } });
  expect(events[1]).toMatchObject({ type: 'title/title', data: { source: 'auto' } });
  expect(events[2]).toMatchObject({ type: 'plugin:executor-session/strategy', data: { strategyId: 'p1' } });
  expect(events[3]).toMatchObject({ type: 'session/running', data: { status: 'running' } });
  expect(await service.list()).toEqual([{ executorSessionId: 'es_1', createdAt: 1, lastSeq: 4 }]);
  expect(await service.inspect('es_1')).toEqual({ title: '执行会话 · binance/perp · paper', status: 'running', strategyId: 'p1', sessionId: 'agent-1', startedAt: 1, mode: 'paper', riskRuleId: 'human-approval' });
});

it('links any state and only unlinks paused/stopped sessions', async () => {
  const service = rig([]);
  await service.create(headerOf(), { agentSessionId: 'agent-1' });
  expect(await service.unlink('es_1')).toBe(false);
  expect(await service.link('es_1', 'agent-2')).toBe(true);
  expect(await service.pause('es_1')).toBe(true);
  expect(await service.unlink('es_1')).toBe(true);
  const handle = (await service.open('es_1'))!;
  const events: EventOf[] = [];
  for await (const event of handle.events()) events.push(event);
  expect(events.filter((event) => event.type.startsWith('link/')).map((event) => [event.type, event.data])).toEqual([
    ['link/agent', { sessionId: 'agent-1' }],
    ['link/agent', { sessionId: 'agent-2' }],
    ['link/unlinked', { reason: 'user' }],
  ]);
});

it('resumes a paused session by reattaching the runtime', async () => {
  const calls: string[] = [];
  const service = rig(calls);
  await service.create(headerOf());
  expect(await service.pause('es_1')).toBe(true);
  expect(await service.pause('es_1')).toBe(false);
  expect(await service.resume('es_1')).toBe(true);
  expect(await service.resume('es_1')).toBe(false);
  expect(calls).toEqual([
    'created:es_1', 'release:es_1', 'release:es_1', 'opened:es_1',
  ]);
});

it('re-opens a persisted session in a fresh registry and builds one compose', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const options = {
    persistence,
    market: { observe: async () => [] },
    openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
  };
  const first = createExecutorSessionService({
    ...options,
    registry: new ExecutorRegistry(),
    createRuntime: () => fakeRuntime([]),
    now: () => 1,
  });
  await first.create(headerOf());
  await first.close('es_1');

  const registry = new ExecutorRegistry();
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }] });
  const captured: { options?: ExecutorSessionRuntimeOptions } = {};
  const second = createExecutorSessionService({
    ...options, registry, bind: host.bind,
    createRuntime: (runtimeOptions) => { captured.options = runtimeOptions; return fakeRuntime([]); },
    now: () => 1,
  });
  const reopened = await second.open('es_1');
  expect(reopened?.id).toBe('es_1');
  const compose = await captured.options!.composeOf(reopened!, { pending: [], lastTickAt: undefined, tickSeq: 0, terminal: false, paused: false, executorStates: {} });
  expect(second.composeOf('es_1')).toBe(compose);
  expect(compose.executors().map((entry) => `${entry.pluginId}/${entry.kind}/${entry.accountId}`)).toEqual(['binance/perp/a1']);
  await second.close('es_1');
  await expect(compose.submit({ actionId: 'x', name: 'order.place', actor: 'human', admission: 'next-step', target: { kind: 'compose' }, args: {} }))
    .rejects.toMatchObject({ code: 'closed' });
});

it('reopens the same session in the same registry after close', async () => {
  const calls: string[] = [];
  const service = rig(calls);
  await service.create(headerOf());
  await service.close('es_1');
  const reopened = await service.open('es_1');
  expect(reopened?.id).toBe('es_1');
  expect(calls).toEqual(['created:es_1', 'release:es_1', 'opened:es_1']);
  await service.close('es_1');
});


it('writes a terminal backtest record without opening an executor', async () => {
  const service = rig([]);
  const base = headerOf();
  const header = {
    ...base,
    compose: { executors: [{ ...base.compose.executors[0]!, executorId: 'backtest:simple', pluginId: 'backtest', kind: 'backtest', mode: 'backtest' as const, venue: 'backtest', accountRef: 'backtest:es_2' }] },
  };
  const handle = await service.createTerminal(header, {
    strategyId: 'p1', title: '主策略 · 回测',
    events: [
      { type: 'plugin:backtest-result', ignorable: true, data: { engineId: 'simple', finalEquity: 11000, pnl: 1000 } },
      { type: 'account/snapshot', data: { executorId: 'backtest:simple', accountId: 'a1', mode: 'backtest', venue: 'backtest', currency: 'USDT', equity: 11000, cash: 10000, balances: {} } },
    ],
  });
  const events: EventOf[] = [];
  for await (const event of handle.events({ fromSeq: 1 })) events.push(event);
  expect(events.map((event) => event.type)).toEqual([
    'title/title', 'plugin:executor-session/strategy', 'plugin:backtest-result', 'account/snapshot', 'session/stopped',
  ]);
  expect(await service.inspect('es_1')).toMatchObject({ title: '主策略 · 回测', status: 'stopped', strategyId: 'p1' });
  expect(await service.open(handle.id)).toBe(handle);
  await service.close(handle.id);
});

it('inspect 按 lastSeq 缓存，日志前进后按新 lastSeq 重算', async () => {
  const service = rig([]);
  await service.create(headerOf(), { agentSessionId: 'agent-1', strategyId: 'p1' });
  const first = (await service.list())[0]!;
  expect(await service.inspect('es_1', first.lastSeq)).toMatchObject({ status: 'running' });

  await service.pause('es_1');
  // 同一个 lastSeq：命中缓存，返回动作前的结果。
  expect(await service.inspect('es_1', first.lastSeq)).toMatchObject({ status: 'running' });
  // 新 lastSeq：重新读日志并反映 paused。
  const next = (await service.list())[0]!;
  expect(next.lastSeq).toBeGreaterThan(first.lastSeq);
  expect(await service.inspect('es_1', next.lastSeq)).toMatchObject({ status: 'paused' });
});

it('records a human approval decision when no external broker is wired', async () => {
  const calls: string[] = [];
  const service = rig(calls);
  const handle = await service.create(headerOf());
  expect(await service.decideApproval('es_1', 'a1', 'approved')).toBe(true);
  const events: EventOf[] = [];
  for await (const event of handle.events()) events.push(event);
  expect(events.at(-1)).toMatchObject({
    type: 'action/result',
    data: {
      status: 'accepted',
      actionId: 'a1',
      approval: { outcome: 'approved', decisionSource: 'human' },
    },
  });
});


it('re-opens a JSONL session in a fresh service and records approval', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-executor-approval-'));
  try {
    const persistence = createJsonlExecutorSessionPersistence({ root, project: null });
    const make = () => {
      const registry = new ExecutorRegistry();
      const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }] });
      return createExecutorSessionService({
        persistence,
        registry,
        bind: host.bind,
        market: { observe: async () => [] },
        openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
        createRuntime: () => fakeRuntime([]),
        now: () => 1,
      });
    };
    const first = make();
    await first.create(headerOf());
    await first.close('es_1');

    const second = make();
    const seeded = await second.open('es_1');
    expect(seeded).toBeDefined();
    await seeded!.append([
      { type: 'action/call', data: { actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' }, args: {} }, seq: seeded!.lastSeq + 1, time: 2 },
      { type: 'risk/assess', data: { actionId: 'a1', verdict: 'ask', policy: 'human-approval', deadline: 100 }, seq: seeded!.lastSeq + 2, time: 3 },
    ]);
    expect(await second.decideApproval('es_1', 'a1', 'approved')).toBe(true);
    const handle = (await second.open('es_1'))!;
    const events: EventOf[] = [];
    for await (const event of handle.events()) events.push(event);
    expect(events.at(-1)).toMatchObject({ type: 'action/result', data: { actionId: 'a1' } });
    expect(() => projectExecutorSession(events)).not.toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('releases JSONL session locks on dispose so a reload can reopen the same session', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-invest-lock-'));
  try {
    const registry = new ExecutorRegistry();
    const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }] });
    const make = () => createExecutorSessionService({
      persistence: createJsonlExecutorSessionPersistence({ root, project: null }),
      registry,
      bind: host.bind,
      market: { observe: async () => [] },
      openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
      createRuntime: () => fakeRuntime([]),
      now: () => 1,
    });
    const first = make();
    await first.create(headerOf());
    await first.dispose();
    const second = make();
    const reopened = await second.open('es_1');
    expect(reopened?.id).toBe('es_1');
    await second.dispose();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
