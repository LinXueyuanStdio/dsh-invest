import { expect, it, vi } from 'vitest';
import { FeedError } from '../../../src/host/feed/index.ts';
import { validateArgs } from '../../../src/host/actions/args.ts';
import { createActionRegistry } from '../../../src/shared/actions/registry.ts';
import type { ActionCall } from 'dsh-invest-executor';
import { ExecutorApiError, type ExecutorParticipant, type ExecutorSessionApi } from 'dsh-invest-executor-api';
import { registerExecutorBridgeActions } from '../../../src/host/trading/executor-actions.ts';


it('管理会话密钥、对账、解除关联时只返回公开字段', async () => {
  const registry = createActionRegistry();
  const key = { keyId: 'k1', name: 'test', createdAt: 1, suffix: 'demo' };
  registerExecutorBridgeActions(registry, async () => ({
    ...apiOf().api,
    async createApiKey() { return { ...key, apiKey: 'fixture' }; },
    async listApiKeys() { return [key]; },
    async deleteApiKey() { return true; },
    async unlink() { return true; },
    async reconcile() { return { checked: 1, drift: 0, resolved: 0, failed: 0 }; },
  }));
  const run = (name: string, args = {}) => registry.get('executor.' + name)!.run({ executorSessionId: 'es_1', ...args });
  await run('api_key.create', { name: key.name });
  expect(await run('api_key.list')).toEqual({ items: [{ apiKeyId: 'k1', name: 'test', createdAt: 1, suffix: 'demo' }] });
  await run('api_key.delete', { apiKeyId: 'k1' });
  await run('reconcile');
  await run('unlink');
});

function apiOf() {
  const calls: string[] = [];
  const submitted: ActionCall[] = [];
  const created: unknown[] = [];
  const api: ExecutorSessionApi = {
    async snapshot(id) {
      calls.push(`snapshot:${id}`);
      return {
        executorSessionId: id, asOfSeq: id === 'live' ? 2 : 10,
        accounts: [{
          accountId: 'a1', executorId: 'ex', venue: 'binance', mode: id === 'live' ? 'live' : 'paper',
          positionsComplete: id === 'live', realizedPnl: '3', unrealizedPnl: '-1', equity: id === 'live' ? '1000.50' : '100.00', cash: '5.00',
        }],
        executors: [{ executorId: 'ex', accountId: 'a1', venue: 'binance', kind: 'perp', marketType: 'linear-usdt' }],
        positions: ['a1', 'a2', 'a1'].map((accountId, index) => ({ accountId, instrument: { ticker: 'T' + index },
          qty: index === 0 ? '2' : '-1', avg: '9', mark: '10' })),
        reconcile: ['a1', 'a2'].map(accountId => ({ accountId, instrument: { ticker: 'T0' }, status: 'resolved' })),
        actions: [{
          name: 'order.place', owner: 'executor', actionId: 'order.place:x',
          target: { kind: 'executor', executorId: 'paper:binance:linear-usdt', accountId: 'a1' },
          available: true, inputSchema: { type: 'object', properties: { instrument: {}, side: {}, qty: {} } },
        }],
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
    'executor.api_key.create', 'executor.api_key.list', 'executor.api_key.delete',
    'executor.list_sessions', 'executor.list_accounts', 'executor.read_account', 'executor.list_positions',
    'executor.list_orders', 'executor.list_fills', 'executor.list_ledger_entries', 'executor.read_snapshot', 'executor.list_actions', 'executor.list_inbox',
    'executor.list_events', 'executor.read_paths', 'executor.read_market', 'executor.read_order_form', 'executor.create', 'executor.seed_positions', 'executor.submit',
    'executor.link', 'executor.unlink', 'executor.reconcile', 'executor.stop',
  ]);

  expect(await registry.get('executor.list_sessions')!.run({})).toEqual([{ executorSessionId: 'es_1', createdAt: 1, lastSeq: 2 }]);
  expect(await registry.get('executor.list_actions')!.run({ executorSessionId: 'es_1' })).toHaveLength(1);
  expect(await registry.get('executor.list_inbox')!.run({ executorSessionId: 'es_1' }))
    .toMatchObject({ items: [{ actionId: 'act-1' }], total: 1, status: 'pending' });

  await registry.get('executor.create')!.run({
    executorSessionId: 'es_9', accounts: [{
      executorId: 'paper:binance:linear-usdt', pluginId: 'binance', kind: 'perp', mode: 'paper',
      venue: 'binance', accountId: 'a1', accountRef: 'paper:es_1:a1',
    }],
  }, { sessionId: 'agent-1' });
  expect(created[0]).toMatchObject({ sessionId: 'es_9', agentSessionId: 'agent-1' });
  // 建完自动打开它的整页：动作把「该展示哪一页」声明成 reveal，代理负责推送。
  expect(registry.get('executor.create')!.reveal?.({ executorSessionId: 'es_9', title: '会话九' }))
    .toEqual({ kind: 'executor-session', params: { executorSessionId: 'es_9' }, title: '会话九' });

  const submittedReply = await registry.get('executor.submit')!.run({
    executorSessionId: 'es_1',
    actionName: 'order.place',
    target: { kind: 'executor', executorId: 'paper:binance:linear-usdt', accountId: 'a1' },
    actionArgs: { instrument: 'BTCUSDT' },
  }, { sessionId: 'agent-1' });
  expect(submittedReply).toMatchObject({ ok: true, status: 'queued' });
  expect(submitted[0]).toMatchObject({
    name: 'order.place', actor: 'agent', agentSessionId: 'agent-1', admission: 'next-step',
    target: { kind: 'executor', executorId: 'paper:binance:linear-usdt', accountId: 'a1' },
  });

  expect(await registry.get('executor.stop')!.run({ executorSessionId: 'es_1' })).toEqual({ ok: true });
  expect(calls).toContain('stop');
  dispose();
  expect(registry.get('executor.list_sessions')).toBeUndefined();
});

it('carries the calling agent session when it declares a subscription', async () => {
  const { api, submitted } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => api);
  await registry.get('executor.submit')!.run({
    executorSessionId: 'es_1',
    actionName: 'subscribe',
    target: { kind: 'compose' },
    actionArgs: { kind: 'bars', key: { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m' } },
  }, { sessionId: 'agent-1' });
  expect(submitted[0]).toMatchObject({
    name: 'subscribe', actor: 'agent', agentSessionId: 'agent-1', target: { kind: 'compose' },
  });

  // 显式给的会话优先；agent 调用没有任何 session 归属时当场拒绝，不写进日志。
  await registry.get('executor.submit')!.run({
    executorSessionId: 'es_1', actionName: 'subscribe', target: { kind: 'compose' },
    agentSessionId: 'agent-9', actionArgs: { kind: 'bars', key: {} },
  }, { sessionId: 'agent-1' });
  expect(submitted[1]).toMatchObject({ agentSessionId: 'agent-9' });
  await expect(registry.get('executor.submit')!.run({
    executorSessionId: 'es_1', actionName: 'subscribe', target: { kind: 'compose' }, actionArgs: { kind: 'bars', key: {} },
  })).rejects.toThrow('agentSessionId is required for actor agent');
});

it('列出常驻实盘和模拟账户，按会话隔离同名账户及其余额', async () => {
  const { api } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => ({
    ...api,
    async list() {
      return ['live', 'es_1', 'unavailable'].map(executorSessionId => ({ executorSessionId, lastSeq: 1, createdAt: 1 }));
    },
    async snapshot(id) {
      if (id === 'unavailable') throw new Error('private-provider-message');
      return api.snapshot(id);
    },
  }));
  const list = await registry.get('executor.list_accounts')!.run({});
  expect(list).toMatchObject({
    scope: 'workspace', complete: false, failures: [{ executorSessionId: 'unavailable', code: 'data-unavailable' }],
    items: [
      { executorSessionId: 'live', accountId: 'a1', mode: 'live', market: 'linear-usdt' },
      { executorSessionId: 'es_1', accountId: 'a1', mode: 'paper' },
    ],
  });
  expect(JSON.stringify(list)).not.toContain('private-provider-message');
  expect(await registry.get('executor.list_accounts')!.run({ executorSessionId: 'live' })).toMatchObject({
    scope: 'session', complete: true, items: [{ accountId: 'a1', mode: 'live' }],
  });
  const read = registry.get('executor.read_account')!;
  expect(await read.run({ executorSessionId: 'live', accountId: 'a1' })).toMatchObject({ sections: { summary: { equity: '1000.50' } } });
  expect(await read.run({ executorSessionId: 'live', accountId: 'a1', sections: ['performance', 'exposure', 'reconciliation'] }))
    .toMatchObject({ sections: { performance: { totalPnl: 2 }, exposure: { net: 10, gross: 30 },
      reconciliation: [{ accountId: 'a1', instrument: { ticker: 'T0' } }] } });
  expect(await read.run({ executorSessionId: 'es_1', accountId: 'a1', sections: ['exposure'] }))
    .toMatchObject({ sections: { exposure: { ok: false, code: 'incomplete-positions' } } });
  expect(await read.run({ executorSessionId: 'es_1', accountId: 'a1' })).toMatchObject({ sections: { summary: { equity: '100.00', cash: '5.00' } } });
  await expect(read.run({ executorSessionId: 'es_1', accountId: 'missing' })).rejects.toMatchObject({ code: 'unknown-path' });
  await expect(read.run({ executorSessionId: 'unavailable', accountId: 'a1' })).rejects.toMatchObject({
    code: 'data-unavailable', message: expect.not.stringContaining('private-provider-message'),
  });
});

it('按账户分页持仓，保留快照完整性，快照更新后需重新获取游标', async () => {
  const { api } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => api);
  const read = registry.get('executor.list_positions')!;
  const target = { executorSessionId: 'es_1', accountId: 'a1' };
  const page = await read.run({ ...target, limit: 1 }) as { nextCursor: string };
  expect(page).toMatchObject({ ...target, positionsComplete: false, total: 2, complete: false, items: [{ instrument: { ticker: 'T0', market: 'linear-usdt', venue: 'binance' }, weight: 0.2 }] });
  expect(await read.run({ ...target, cursor: page.nextCursor })).toMatchObject({
    positionsComplete: false, complete: true, items: [{ instrument: { ticker: 'T2' }, weight: -0.1 }],
  });
  await expect(read.run({ ...target, executorSessionId: 'live', cursor: page.nextCursor })).rejects.toMatchObject({ code: 'bad-args' });
});

const sessionAccount = { executorSessionId: 'es_1', accountId: 'a1' };
const instrument = { venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT' };

it('委托、成交与流水使用结构化标的和独立筛选项，原样保留执行器的读取范围与分页', async () => {
  const { api } = apiOf();
  const registry = createActionRegistry();
  const page = { scope: 'account' as const, asOfSeq: 10, complete: false, nextCursor: '10:1', items: [] };
  const query = vi.fn(async () => page);
  registerExecutorBridgeActions(registry, async () => ({ ...api, orders: query, fills: query, ledger: query }));
  for (const [name, filters] of [
    ['executor.list_orders', { openOnly: true, clientOrderId: 'client' }],
    ['executor.list_fills', { orderId: 'order' }],
    ['executor.list_ledger_entries', { from: 1, to: 3 }],
  ] as const) {
    const params = { ...filters, limit: 3, scope: 'account' };
    const result = await registry.get(name)!.run({ ...sessionAccount, ...params, instrument });
    expect(result).toMatchObject({ ...sessionAccount, ...page });
    expect(query).toHaveBeenLastCalledWith('es_1', { ...params, accountId: 'a1', instrument: instrument });
  }
  await expect(registry.get('executor.list_ledger_entries')!.run({ ...sessionAccount, openOnly: true }))
    .rejects.toMatchObject({ code: 'bad-args' });
  await expect(registry.get('executor.list_orders')!.run({ ...sessionAccount, from: 30, to: 1 }))
    .rejects.toMatchObject({ code: 'bad-args' });
  expect(query).toHaveBeenCalledTimes(3);
});

it('账户不提供流水时标明能力限制', async () => {
  const { api } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => ({
    ...api, ledger: async () => { throw new ExecutorApiError('ledger-unsupported', 'no ledger'); },
  }));
  await expect(registry.get('executor.list_ledger_entries')!.run(sessionAccount))
    .rejects.toMatchObject({ code: 'not-implemented' });
});

it('账户环境行情与下单表单先核对场馆和市场，再向执行器传入代码', async () => {
  const { api } = apiOf();
  const registry = createActionRegistry();
  const readMarket = vi.fn(async () => ({ kind: 'bars' as const, items: [] }));
  const orderForm = vi.fn(async () => ({ form: null }));
  registerExecutorBridgeActions(registry, async () => ({ ...api, readMarket, orderForm }));
  const params = { kind: 'bars', timeframe: '1m', from: 0, to: 123, limit: 5 };
  const market = registry.get('executor.read_market')!;
  expect(await market.run({ ...sessionAccount, ...params, instrument })).toMatchObject({ kind: 'bars', items: [], instrument });
  expect(readMarket).toHaveBeenCalledWith('es_1', { accountId: 'a1', query: { ...params, ticker: instrument.ticker } });
  const form = registry.get('executor.read_order_form')!;
  await form.run({ ...sessionAccount, instrument });
  expect(orderForm).toHaveBeenCalledWith('es_1', { accountId: 'a1', ticker: instrument.ticker });
  await expect(form.run({ ...sessionAccount, instrument: { ...instrument, venue: 'other' } })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(market.run({ ...sessionAccount, ...params, instrument: { ...instrument, market: 'spot' } })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(market.run({ ...sessionAccount, ...params, instrument, unexpected: true })).rejects.toMatchObject({ code: 'bad-args' });
  await expect(market.run({ ...sessionAccount, instrument, kind: 'funding', timeframe: '1m' })).rejects.toMatchObject({ code: 'bad-args' });
  expect(readMarket).toHaveBeenCalledTimes(1);
  expect(orderForm).toHaveBeenCalledTimes(1);
});

it('无标的的会话行情按账户查询，限流原因只留给私有 HTTP 层', async () => {
  const { api } = apiOf();
  const registry = createActionRegistry();
  const cause = new FeedError('rate-limited', 'private-provider-message');
  const readMarket = vi.fn(async () => ({ kind: 'time' as const, time: 123 })).mockRejectedValueOnce(cause);
  registerExecutorBridgeActions(registry, async () => ({ ...api, readMarket }));
  const action = registry.get('executor.read_market')!;
  const params = { ...sessionAccount, kind: 'time' };
  const failure = await action.run(params).catch((error: unknown) => error);
  expect(failure).toMatchObject({ code: 'data-unavailable', cause });
  expect(JSON.stringify(failure)).not.toContain('private-provider-message');
  expect(await action.run(params)).toMatchObject({ kind: 'time', time: 123 });
  expect(readMarket).toHaveBeenCalledWith('es_1', { accountId: 'a1', query: { kind: 'time' } });
});

it('取消后不再向执行器发读取请求', async () => {
  const { api, calls } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => api);
  const controller = new AbortController();
  controller.abort(new Error('cancel-read'));
  await expect(registry.get('executor.read_account')!.run(sessionAccount, { signal: controller.signal })).rejects.toThrow('cancel-read');
  expect(calls).toEqual([]);
});

it('links the calling session by default and brings its page to the front', async () => {
  const linked: Array<[string, ExecutorParticipant]> = [];
  const { api } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => ({
    ...api,
    async link(executorSessionId: string, participant: ExecutorParticipant) { linked.push([executorSessionId, participant]); return true; },
  }));
  const action = registry.get('executor.link')!;
  const reply = await action.run({ executorSessionId: 'es_1' }, { sessionId: 'agent-9' });
  expect(linked).toEqual([['es_1', { kind: 'agent', agentSessionId: 'agent-9' }]]);
  // 结果里带 id：reveal 才能把这一页压进页面栈，用户才看得到标题末尾的连接状态。
  expect(reply).toEqual({ ok: true, executorSessionId: 'es_1' });
  expect(action.reveal?.(reply)).toEqual({ kind: 'executor-session', params: { executorSessionId: 'es_1' } });
  // 显式给的会话优先（人在替另一个会话连接）。
  await action.run({ executorSessionId: 'es_1', agentSessionId: 'agent-other' }, { sessionId: 'agent-9' });
  expect(linked[1]).toEqual(['es_1', { kind: 'agent', agentSessionId: 'agent-other' }]);
  // 既没给、调用方也没有会话：如实报错，不去猜。
  await expect(action.run({ executorSessionId: 'es_1' }, {}))
    .rejects.toThrow('agentSessionId is required');
  await expect(action.run({ executorSessionId: 'es_1', strategy: { kind: 'strategy' } }, { sessionId: 'agent-9' }))
    .rejects.toThrow('strategy-key-required');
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
  await expect(registry.get('executor.submit')!.run({ executorSessionId: 'es_1', actionName: 'order.place' }))
    .rejects.toThrow('target must be an object');
});

it('动作自带成功形状、示例与失败码，view_action 不用跑一次才知道', async () => {
  const registry = createActionRegistry();
  const { api } = apiOf();
  const off = registerExecutorBridgeActions(registry, async () => api);
  try {
    const submit = registry.list().find((action) => action.name === 'executor.submit')!;
    expect(submit.examples?.[0]).toMatchObject({ actionName: 'order.place' });
    expect(submit.returns).toMatchObject({ type: 'object' });
    expect(submit.errors).toContain('blocked-session');
    /* 参数里的关键字段要带说明：target 与 args 是 agent 最容易猜错的两处。 */
    const args = submit.args as Record<string, any>;
    expect(args.properties.actionName.description).toBeTruthy();
    expect(args.properties.target.properties.kind.enum).toEqual(['executor', 'compose']);
    expect(args.properties.actionArgs.description).toBeTruthy();
  } finally { off(); }
});

it('默认精简视图，按 include/detail 渐进放大', async () => {
  const { api } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => api);

  const compact = await registry.get('executor.read_snapshot')!.run({ executorSessionId: 'es_1' }) as Record<string, unknown>;
  expect(compact.executorSessionId).toBe('es_1');
  expect(compact.actions).toBeUndefined();
  expect(compact.activity).toBeUndefined();
  expect(compact.turns).toBeUndefined();
  expect(compact.counts).toMatchObject({ actions: 1, inbox: 2, accounts: 1, executors: 1, positions: 3 });

  const withActions = await registry.get('executor.read_snapshot')!.run({
    executorSessionId: 'es_1', include: ['actions'],
  }) as Record<string, unknown>;
  expect(withActions.actions).toHaveLength(1);

  const full = await registry.get('executor.read_snapshot')!.run({
    executorSessionId: 'es_1', detail: 'full',
  }) as Record<string, unknown>;
  expect(full.actions).toHaveLength(1);

  const list = await registry.get('executor.list_actions')!.run({ executorSessionId: 'es_1' }) as Array<Record<string, unknown>>;
  expect(list[0]).toMatchObject({ actionName: 'order.place', owner: 'executor' });
  expect(list[0]).not.toHaveProperty('inputSchema');

  const one = await registry.get('executor.list_actions')!.run({ executorSessionId: 'es_1', actionName: 'order.place' }) as Record<string, unknown>;
  expect(one).toHaveProperty('inputSchema');
});

it('执行会话视图:positions 也按 limit 取尾页,include 才给全量', async () => {
  const { api } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => ({
    ...api,
    async snapshot(id: string) {
      return {
        executorSessionId: id,
        accounts: [{ accountId: 'a1', positionsComplete: true }],
        executors: [{ executorId: 'paper:binance:linear-usdt' }],
        positions: [0, 1, 2].map((index) => ({ accountId: 'a1', instrument: { venue: 'binance', ticker: `T${index}` } })),
        actions: [], inbox: [], orders: [], fills: [], approvals: [], reconcile: [],
        subscriptions: [], injects: [], attention: [], activity: [], turns: [],
      } as never;
    },
  }));

  const page = await registry.get('executor.read_snapshot')!.run({ executorSessionId: 'es_1', limit: 2 }) as Record<string, unknown>;
  expect(page['accounts']).toMatchObject([{ positionsComplete: false }]);
  expect((page['positions'] as unknown[])).toHaveLength(2);
  expect((page['counts'] as Record<string, number>)['positions']).toBe(3);

  expect(validateArgs(registry.get('executor.read_snapshot')!.args, { executorSessionId: 'es_1', include: ['positions'] })).toBeUndefined();
  const all = await registry.get('executor.read_snapshot')!.run({
    executorSessionId: 'es_1', limit: 2, include: ['positions'],
  }) as Record<string, unknown>;
  expect(all['accounts']).toMatchObject([{ positionsComplete: true }]);
  expect((all['positions'] as unknown[])).toHaveLength(3);
});

it('executor.list_inbox:默认 pending 尾页 20,limit 收窄,detail 放大', async () => {
  const { api } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => ({
    ...api,
    async snapshot(id: string) {
      return {
        executorSessionId: id,
        inbox: [
          { actionId: 'b', name: 'order.place', status: 'pending', target: { kind: 'executor' }, mode: 'paper', kind: 'perp', time: 2 },
          { actionId: 'a', name: 'order.place', status: 'pending', target: { kind: 'executor' }, mode: 'paper', kind: 'perp', time: 1 },
          { actionId: 'c', name: 'order.place', status: 'settled', target: { kind: 'executor' }, mode: 'paper', kind: 'perp', time: 3 },
        ],
      } as never;
    },
  }));

  const pending = await registry.get('executor.list_inbox')!.run({ executorSessionId: 'es_1' }) as {
    items: Array<Record<string, unknown>>; total: number;
  };
  expect(pending.total).toBe(2);
  expect(pending.items.map((one) => one['actionId'])).toEqual(['a', 'b']);
  expect(pending.items[0]).not.toHaveProperty('target');
  expect(pending.items[0]).toMatchObject({ mode: 'paper', kind: 'perp', time: 1 });

  const tail = await registry.get('executor.list_inbox')!.run({ executorSessionId: 'es_1', limit: 1 }) as {
    items: Array<Record<string, unknown>>;
  };
  expect(tail.items.map((one) => one['actionId'])).toEqual(['b']);

  const full = await registry.get('executor.list_inbox')!.run({ executorSessionId: 'es_1', detail: 'full' }) as {
    items: Array<Record<string, unknown>>;
  };
  expect(full.items[0]).toHaveProperty('target');

  await expect(registry.get('executor.list_inbox')!.run({ executorSessionId: 'es_1', actionId: 'c' }))
    .resolves.toMatchObject({ total: 1, items: [{ actionId: 'c', status: 'settled' }] });
  const settled = await registry.get('executor.list_inbox')!.run({ executorSessionId: 'es_1', status: 'settled' }) as {
    items: Array<Record<string, unknown>>; total: number;
  };
  expect(settled.total).toBe(1);
  expect(settled.items[0]?.['actionId']).toBe('c');
});

it('读诊断事件、落盘路径与市场规格', async () => {
  const { api } = apiOf();
  const seen: unknown[] = [];
  const inspectMarket = vi.fn(async (id: string, _input: unknown) => ({
    executorSessionId: id, price: { last: 47_000 }, spec: { minNotional: 50 },
  }));
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => ({
    ...api,
    async events(id: string, request: unknown) { seen.push({ id, request }); return { executorSessionId: id, asOfSeq: 0, firstSeq: 0, lastSeq: 0, events: [] }; },
    async paths(id: string) { return { executorSessionId: id, sqlite: `/tmp/${id}/session.sqlite` }; },
    inspectMarket,
  }));

  await registry.get('executor.list_events')!.run({
    executorSessionId: 'es_1', limit: 20, types: ['order/*', 7], includeData: false,
  });
  expect(seen[0]).toMatchObject({
    id: 'es_1',
    request: { limit: 20, types: ['order/*'], includeData: false },
  });

  // 默认:尾页 20 条、不带 data;显式 includeData:true 才放大。
  await registry.get('executor.list_events')!.run({ executorSessionId: 'es_1' });
  expect(seen[1]).toMatchObject({ request: { limit: 20, includeData: false } });
  await registry.get('executor.list_events')!.run({ executorSessionId: 'es_1', includeData: true });
  expect(seen[2]).toMatchObject({ request: { includeData: true } });

  expect(await registry.get('executor.read_paths')!.run({ executorSessionId: 'es_1' }))
    .toMatchObject({ sqlite: '/tmp/es_1/session.sqlite' });

  expect(await registry.get('executor.read_market')!.run({ executorSessionId: 'es_1', instrument }))
    .toMatchObject({ instrument, price: { last: 47_000 }, spec: { minNotional: 50 } });
  expect(inspectMarket).toHaveBeenCalledWith('es_1', { instrument });
  await expect(registry.get('executor.read_market')!.run({
    executorSessionId: 'es_1', instrument: { venue: 'binance' },
  })).rejects.toMatchObject({ code: 'bad-args' });
});

it('executor.create 的 accounts 带完整的账户字段 schema', () => {
  const { api } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => api);
  const schema = registry.get('executor.create')!.args as unknown as {
    properties: { accounts: { items: { required: string[]; properties: Record<string, unknown> } } };
  };
  const item = schema.properties.accounts.items;
  expect(item.required).toEqual([
    'executorId', 'pluginId', 'kind', 'mode', 'venue', 'accountId', 'accountRef',
  ]);
  expect(Object.keys(item.properties)).toEqual([
    'executorId', 'pluginId', 'kind', 'mode', 'venue', 'accountId', 'accountRef',
    'instruments', 'initialCash', 'leverage', 'marginMode', 'positionMode',
  ]);
});

it('executor.seed_positions 把每个账户的现金与持仓传给 API', async () => {
  const seeded: Array<{ id: string; input: unknown }> = [];
  const { api } = apiOf();
  const registry = createActionRegistry();
  registerExecutorBridgeActions(registry, async () => ({
    ...api,
    async seedPositions(id: string, input: unknown) {
      seeded.push({ id, input });
      return { executorSessionId: id } as never;
    },
  }));

  const result = await registry.get('executor.seed_positions')!.run({
    executorSessionId: 'es_1',
    accounts: [{
      accountId: 'paper:es_1:paper-tencent-stock',
      cash: 80,
      positions: [{
        instrument: { venue: 'tencent', ticker: '603667', market: 'stock' },
        qty: 2200, avgPrice: 52.405, sellableQty: 2200, markPrice: 60.34,
      }],
    }],
  }, { sessionId: 'agent-1' });
  expect(result).toEqual({ executorSessionId: 'es_1' });
  expect(seeded[0]).toEqual({
    id: 'es_1',
    input: {
      accounts: [{
        accountId: 'paper:es_1:paper-tencent-stock',
        cash: 80,
        positions: [{
          instrument: { venue: 'tencent', ticker: '603667', market: 'stock' },
          qty: 2200, avgPrice: 52.405, sellableQty: 2200, markPrice: 60.34,
        }],
      }],
    },
  });
  await expect(registry.get('executor.seed_positions')!.run({
    executorSessionId: 'es_1', accounts: [],
  })).rejects.toThrow('non-empty array');
});
