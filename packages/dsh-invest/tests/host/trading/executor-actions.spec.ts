import { expect, it, vi } from 'vitest';
import { createActionRegistry } from '../../../src/shared/actions/registry.ts';
import type { ActionCall } from 'dsh-invest-executor';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import { registerExecutorBridgeActions } from '../../../src/host/trading/executor-actions.ts';


function apiOf() {
  const calls: string[] = [];
  const submitted: ActionCall[] = [];
  const created: unknown[] = [];
  const api: ExecutorSessionApi = {
    async snapshot(id) {
      calls.push(`snapshot:${id}`);
      return {
        executorSessionId: id,
        actions: [{ name: 'order.place', owner: 'executor', actionId: 'order.place:x', target: { kind: 'executor', executorId: 'paper:binance:linear-usdt', accountId: 'a1' }, available: true }],
        inbox: [
          { actionId: 'act-1', name: 'order.place', target: { kind: 'executor', executorId: 'paper:binance:linear-usdt', accountId: 'a1' }, status: 'pending' },
          { actionId: 'act-0', name: 'order.place', target: { kind: 'executor', executorId: 'paper:binance:linear-usdt', accountId: 'a1' }, status: 'settled' },
        ],
      } as never;
    },
    async submit(_id, call) { submitted.push(call); calls.push(`submit:${call.actionId}`); return { ok: true, actionId: call.actionId, status: 'queued' }; },
    async *eventStream() {},
    async history() { return {} as never; },
    async *journal() {},
    async list() { calls.push('list'); return [{ executorSessionId: 'es_1', createdAt: 1, lastSeq: 2 }]; },
    async create(input) { created.push(input); calls.push('create'); return { executorSessionId: 'es_1' } as never; },
    async stop() { calls.push('stop'); return true; },
  };
  return { api, calls, submitted, created };
}

it('exposes list/actions/inbox/create/submit/control through the same API', async () => {
  const { api, calls, submitted, created } = apiOf();
  const registry = createActionRegistry();
  const dispose = registerExecutorBridgeActions(registry, async () => api);
  expect(registry.list().map((action) => action.name)).toEqual([
    'executor.sessions', 'executor.snapshot', 'executor.actions', 'executor.inbox', 'executor.create',
    'executor.submit', 'executor.subscribe', 'executor.unsubscribe', 'executor.link', 'executor.unlink', 'executor.reconcile', 'executor.stop',
  ]);

  expect(await registry.get('executor.sessions')!.run({})).toEqual([{ executorSessionId: 'es_1', createdAt: 1, lastSeq: 2 }]);
  expect(await registry.get('executor.actions')!.run({ executorSessionId: 'es_1' })).toHaveLength(1);
  expect(await registry.get('executor.inbox')!.run({ executorSessionId: 'es_1' })).toMatchObject([{ actionId: 'act-1' }]);

  await registry.get('executor.create')!.run({
    accounts: [{
      executorId: 'paper:binance:linear-usdt', pluginId: 'binance', kind: 'perp', mode: 'paper',
      venue: 'binance', accountId: 'a1', accountRef: 'paper:es_1:a1',
    }],
  }, { sessionId: 'agent-1' });
  expect(created[0]).toMatchObject({ agentSessionId: 'agent-1' });
  // 建完自动打开它的整页：动作把「该展示哪一页」声明成 reveal，代理负责推送。
  expect(registry.get('executor.create')!.reveal?.({ executorSessionId: 'es_9', title: '会话九' }))
    .toEqual({ kind: 'executor-session', params: { executorSessionId: 'es_9' }, title: '会话九' });

  const submittedReply = await registry.get('executor.submit')!.run({
    executorSessionId: 'es_1',
    name: 'order.place',
    target: { kind: 'executor', executorId: 'paper:binance:linear-usdt', accountId: 'a1' },
    args: { instrument: 'BTCUSDT' },
  }, { sessionId: 'agent-1' });
  expect(submittedReply).toMatchObject({ ok: true, status: 'queued' });
  expect(submitted[0]).toMatchObject({
    name: 'order.place', actor: 'agent', agentSessionId: 'agent-1', admission: 'next-step',
    target: { kind: 'executor', executorId: 'paper:binance:linear-usdt', accountId: 'a1' },
  });

  expect(await registry.get('executor.stop')!.run({ executorSessionId: 'es_1' })).toEqual({ ok: true });
  expect(calls).toContain('stop');
  dispose();
  expect(registry.get('executor.sessions')).toBeUndefined();
});

it('carries the calling agent session when it declares a subscription', async () => {
  const { api, submitted } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => api);
  await registry.get('executor.submit')!.run({
    executorSessionId: 'es_1',
    name: 'subscribe',
    target: { kind: 'compose' },
    args: { kind: 'bars', key: { venue: 'binance', symbol: 'BTCUSDT', timeframe: '1m' } },
  }, { sessionId: 'agent-1' });
  expect(submitted[0]).toMatchObject({
    name: 'subscribe', actor: 'agent', agentSessionId: 'agent-1', target: { kind: 'compose' },
  });

  // 显式给的会话优先；agent 调用没有任何 session 归属时当场拒绝，不写进日志。
  await registry.get('executor.submit')!.run({
    executorSessionId: 'es_1', name: 'subscribe', target: { kind: 'compose' },
    agentSessionId: 'agent-9', args: { kind: 'bars', key: {} },
  }, { sessionId: 'agent-1' });
  expect(submitted[1]).toMatchObject({ agentSessionId: 'agent-9' });
  await expect(registry.get('executor.submit')!.run({
    executorSessionId: 'es_1', name: 'subscribe', target: { kind: 'compose' }, args: { kind: 'bars', key: {} },
  })).rejects.toThrow('agentSessionId is required for actor agent');
});

it('subscribes / unsubscribes through the compose action in one call', async () => {
  const { api, submitted } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => api);
  await registry.get('executor.subscribe')!.run({
    executorSessionId: 'es_1',
    kind: 'alerts',
    key: { alertId: 'alert-1' },
  }, { sessionId: 'agent-1' });
  expect(submitted[0]).toMatchObject({
    name: 'subscribe', actor: 'agent', agentSessionId: 'agent-1', target: { kind: 'compose' },
    args: { kind: 'alerts', key: { alertId: 'alert-1' } },
  });
  await registry.get('executor.unsubscribe')!.run({
    executorSessionId: 'es_1',
    subscriptionId: 'sub_1',
  }, { sessionId: 'agent-1' });
  expect(submitted[1]).toMatchObject({
    name: 'unsubscribe', actor: 'agent', agentSessionId: 'agent-1', target: { kind: 'compose' },
    args: { subscriptionId: 'sub_1' },
  });
  await expect(registry.get('executor.subscribe')!.run({
    executorSessionId: 'es_1', kind: 'alerts', key: {},
  })).rejects.toThrow('agentSessionId is required');
});

it('links the calling session by default and brings its page to the front', async () => {
  const linked: Array<[string, string]> = [];
  const { api } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => ({
    ...api,
    async link(id: string, agentSessionId: string) { linked.push([id, agentSessionId]); return true; },
  }));
  const action = registry.get('executor.link')!;
  const reply = await action.run({ executorSessionId: 'es_1' }, { sessionId: 'agent-9' });
  expect(linked).toEqual([['es_1', 'agent-9']]);
  // 结果里带 id：reveal 才能把这一页压进页面栈，用户才看得到标题末尾的连接状态。
  expect(reply).toEqual({ ok: true, executorSessionId: 'es_1' });
  expect(action.reveal?.(reply)).toEqual({ kind: 'executor-session', params: { executorSessionId: 'es_1' } });
  // 显式给的会话优先（人在替另一个会话连接）。
  await action.run({ executorSessionId: 'es_1', agentSessionId: 'agent-other' }, { sessionId: 'agent-9' });
  expect(linked[1]).toEqual(['es_1', 'agent-other']);
  // 既没给、调用方也没有会话：如实报错，不去猜。
  await expect(action.run({ executorSessionId: 'es_1' }, {}))
    .rejects.toThrow('agentSessionId is required');
  expect(linked).toHaveLength(2);
});

it('treats an already-linked session as connected instead of failing the link', async () => {
  const { api } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => ({
    ...api,
    async link() { return false; },
    async snapshot(id: string) {
      return { executorSessionId: id, title: 'BTC 网格', link: { status: 'linked', sessionIds: ['agent-1'] } } as never;
    },
  }));
  expect(await registry.get('executor.link')!.run({ executorSessionId: 'es_1' }, { sessionId: 'agent-1' }))
    .toEqual({ ok: true, executorSessionId: 'es_1', alreadyLinked: true, title: 'BTC 网格' });
  // 连在别的会话上就不是「已经连着」：不能谎报成功。
  expect(await registry.get('executor.link')!.run({ executorSessionId: 'es_1' }, { sessionId: 'agent-2' }))
    .toEqual({ ok: false, executorSessionId: 'es_1' });
});

it('treats the second agent as already linked when it is in sessionIds', async () => {
  const { api } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => ({
    ...api,
    async link() { return false; },
    async snapshot(id: string) {
      return { executorSessionId: id, link: { status: 'linked', sessionIds: ['agent-1', 'agent-2'] } } as never;
    },
  }));
  expect(await registry.get('executor.link')!.run({ executorSessionId: 'es_1' }, { sessionId: 'agent-2' }))
    .toEqual({ ok: true, executorSessionId: 'es_1', alreadyLinked: true });
});

it('rejects a missing target before the API is touched', async () => {
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => { throw new Error('should not be called'); });
  await expect(registry.get('executor.submit')!.run({ executorSessionId: 'es_1', name: 'order.place' }))
    .rejects.toThrow('target must be an object');
});

it('动作自带成功形状、示例与失败码，view_action 不用跑一次才知道', async () => {
  const registry = createActionRegistry();
  const { api } = apiOf();
  const off = registerExecutorBridgeActions(registry, async () => api);
  try {
    const submit = registry.list().find((action) => action.name === 'executor.submit')!;
    expect(submit.examples?.[0]).toMatchObject({ name: 'order.place' });
    expect(submit.returns).toMatchObject({ type: 'object' });
    expect(submit.errors).toContain('blocked-session');
    /* 参数里的关键字段要带说明：target 与 args 是 agent 最容易猜错的两处。 */
    const args = submit.args as Record<string, any>;
    expect(args.properties.name.description).toBeTruthy();
    expect(args.properties.target.properties.kind.enum).toEqual(['executor', 'compose']);
    expect(args.properties.args.description).toBeTruthy();
  } finally { off(); }
});
