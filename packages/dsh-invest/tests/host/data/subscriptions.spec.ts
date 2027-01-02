import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ActionRunContext } from '../../../src/shared/actions.ts';
import { SESSION_EXECUTION_EVENTS_DATASET_ID, SESSION_SIGNALS_DATASET_ID, SESSION_VIEW_DATASET_ID } from '../../../src/shared/invest/session.ts';
import { validateArgs } from '../../../src/host/actions/args.ts';
import { createActionRegistry } from '../../../src/host/actions/registry.ts';
import { rateLimitDataset, registerDataSubscriptionActions } from '../../../src/host/data/subscriptions.ts';
import { createInvestRuntime } from '../../../src/host/invest/runtime.ts';
import type { MuxHandle, MuxOpenRequest } from '../../../src/host/mux/server.ts';

const datasetId = 'research:rates';
const sceneId = 'research:global:rates';
const executorSessionId = 'es_1';
const sessionId = 'agent-a';
const title = { zh: '利率', en: 'Rates' };
const bars = { kind: 'bars', instrument: { venue: 'demo', market: 'linear-usdt', ticker: 'BTCUSDT' }, timeframe: '1h' };
const contract = { margin: 'linear', settle: 'USDT' } as const;

function setup() {
  const registry = createActionRegistry();
  const runtime = createInvestRuntime();
  runtime.provideDataset({ id: datasetId, title, params: { country: { type: 'string' } }, read: async () => [] });
  runtime.provideDataset({ id: SESSION_VIEW_DATASET_ID, title, read: async () => [] });
  runtime.provideScene({ id: sceneId, title, version: 1, validate: () => true });
  runtime.provideSceneBinding({ scene: sceneId, sceneVersion: 1, source: datasetId });
  vi.spyOn(runtime, 'marketOf').mockImplementation((venue, market) =>
    venue === 'demo' && market === 'linear-usdt' ? { family: 'perp', contract, symbols: [], display: title } : undefined);
  const stop = vi.fn();
  const subscribe = vi.fn(async (_input: MuxOpenRequest): Promise<MuxHandle> => ({ stop }));
  const submit = vi.fn(async () => ({ ok: true, actionId: 'req_1', status: 'queued' } as const));
  const link = { status: 'linked', sessionIds: [sessionId] };
  const view = {
    executorSessionId, link, accounts: [{ accountId: 'acct' }],
    subscriptions: [
      { agentSessionId: sessionId, subscriptionId: 'sub_1', kind: 'orders', key: { accountId: 'acct', credential: 'hidden' }, status: 'open' },
      { agentSessionId: 'other', subscriptionId: 'sub_2', kind: 'orders', key: {}, status: 'open' },
      { agentSessionId: sessionId, subscriptionId: 'sub_3', kind: 'alerts', key: {}, status: 'closed' },
    ],
  } as unknown as ExecutorSessionView;
  const followup = vi.fn();
  const off = vi.fn();
  let closeAgent!: (event: unknown) => void;
  const dispose = registerDataSubscriptionActions(registry, {
    runtime, workspace: async context => context.cwd ?? '/a',
    agents: () => ({ get: (id: string) => id === sessionId ? { followup } : undefined }),
    apiFor: async () => ({ submit, snapshot: async () => view }), broker: () => ({ subscribe }),
    onAgentDisposed(listener) { closeAgent = listener; return off; },
  });
  onTestFinished(() => { dispose(); runtime.dispose(); });
  const run = (name: string, args: unknown, context: ActionRunContext = { sessionId }) => registry.get(name)!.run(args, context);
  return { registry, run, dispose, off, closeAgent, stop, subscribe, submit, followup, link };
}

afterEach(() => vi.useRealTimers());

describe('研究订阅与执行会话订阅', () => {
  it('动作示例通过各自的参数校验，研究入口指向交易订阅', () => {
    const { registry } = setup();
    expect(registry.list().map(action => action.name).sort()).toEqual([
      'data.list_subscriptions', 'data.subscribe', 'data.unsubscribe',
      'executor.list_subscriptions', 'executor.subscribe', 'executor.unsubscribe',
    ]);
    for (const scope of ['data', 'executor']) {
      const list = registry.get(scope + '.list_subscriptions')!;
      expect(Object.keys(list.args.properties ?? {})).toEqual(scope === 'executor' ? ['executorSessionId'] : []);
      expect(registry.get(scope + '.subscribe')!.links).toContain(list.name);
      expect(registry.get(scope + '.unsubscribe')!.links).toContain(list.name);
    }
    for (const action of registry.list()) {
      expect(action.examples?.length).toBeGreaterThan(0);
      for (const example of action.examples!) expect(validateArgs(action.args, example, action.name)).toBeUndefined();
      expect(action.args.properties).not.toHaveProperty('key');
    }
    expect(registry.get('data.subscribe')!.title).toContain('executor.subscribe');
  });

  it('同一研究会话按分钟合并普通数据与场景，预警事件立即送达，取消释放定时器', async () => {
    vi.useFakeTimers();
    const { run, subscribe, followup, stop, closeAgent } = setup();
    const params = { country: 'CN' };
    await run('data.subscribe', { datasetId, params });
    const opened = await run('data.subscribe', { sceneId, params }) as { subscriptionId: string };
    await run('data.subscribe', { kind: 'alerts', alertId: 'alert' });
    const [first, second, alerts] = subscribe.mock.calls.map(call => call[0]);
    expect(first).toMatchObject({ kind: 'dataset', sessionId, key: { dataset: datasetId, params } });
    expect(second?.key).toEqual({ dataset: sceneId, params, scene: true });
    expect(alerts?.key).toEqual({ alertId: 'alert' });
    first!.sink.push({ rate: 4.5, token: 'hidden' });
    second!.sink.push({ rate: 3 });
    second!.sink.push({ rows: [{ rate: 2 }] });
    alerts!.sink.push({ type: 'hit', alertId: 'alert' });
    await vi.advanceTimersByTimeAsync(0);
    expect(followup).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(followup.mock.calls)).not.toContain('hidden');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(followup).toHaveBeenCalledTimes(3);
    expect(followup.mock.calls[2]?.[0].content[0].text).toContain('{"rows":[{"rate":2}]}');
    second!.sink.push({ rate: 1 });
    await run('data.unsubscribe', { subscriptionId: opened.subscriptionId });
    expect(second?.signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(followup).toHaveBeenCalledTimes(3);
    closeAgent({ agent: { id: sessionId } });
    expect(stop).toHaveBeenCalledTimes(3);
    expect(await run('data.list_subscriptions', {})).toEqual({ subscriptions: [] });
  });

  it('市场声明转换合约，工作区和 Agent 隔离，卸载即停止', async () => {
    const { registry, run, subscribe, dispose, off, stop } = setup();
    const { subscriptionId } = await run('data.subscribe', bars) as { subscriptionId: string };
    expect(subscribe.mock.calls[0]?.[0].key).toMatchObject({ venue: 'demo', family: 'perp', contract, symbol: 'BTCUSDT', timeframe: '1h' });
    expect(await run('data.list_subscriptions', {})).toEqual({ subscriptions: [{ subscriptionId, status: 'open', ...bars }] });
    for (const ctx of [{ sessionId, cwd: '/b' }, { sessionId: 'agent-b' }]) {
      expect(await run('data.list_subscriptions', {}, ctx)).toEqual({ subscriptions: [] });
      await expect(run('data.unsubscribe', { subscriptionId }, ctx)).rejects.toMatchObject({ code: 'unknown-path' });
    }
    expect(stop).not.toHaveBeenCalled();
    dispose();
    expect(stop).toHaveBeenCalledOnce();
    expect(off).toHaveBeenCalledOnce();
    expect(registry.list()).toHaveLength(0);
  });

  it('拒绝跨会话、混合目标、内部投影和高频行情，账户请求指向 executor.subscribe', async () => {
    const { run, subscribe, submit } = setup();
    await expect(run('data.subscribe', { datasetId }, {})).rejects.toMatchObject({ code: 'blocked-session' });
    for (const args of [{ kind: 'orders' }, { executorSessionId, datasetId }, { datasetId: SESSION_SIGNALS_DATASET_ID }]) {
      await expect(run('data.subscribe', args)).rejects.toThrow('executor.subscribe');
    }
    for (const args of [
      { kind: 'trades' }, { kind: 'ticker' }, { datasetId, params: { workspace: '/b' } },
      { datasetId, params: { country: 1 } }, { datasetId, sceneId }, { sceneId, ...bars },
      { datasetId: SESSION_VIEW_DATASET_ID }, { ...bars, agentSessionId: 'other' }, { ...bars, timeframe: 'oops' },
    ]) await expect(run('data.subscribe', args)).rejects.toThrow();
    await expect(run('executor.subscribe', { executorSessionId, kind: 'orderbook' })).rejects.toMatchObject({ code: 'bad-args' });
    expect(subscribe).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it('仅向已关联的执行会话提交订阅与退订，信号参数只来自会话身份', async () => {
    const { run, submit, link } = setup();
    const args = { executorSessionId, datasetId: SESSION_SIGNALS_DATASET_ID };
    expect(await run('executor.subscribe', args)).toMatchObject({ status: 'queued' });
    expect(submit).toHaveBeenCalledWith(executorSessionId, expect.objectContaining({
      actor: 'agent', agentSessionId: sessionId, target: { kind: 'compose' }, name: 'subscribe',
      args: { kind: 'dataset', key: { dataset: SESSION_SIGNALS_DATASET_ID, params: { sessionId: executorSessionId } } },
    }));
    await run('executor.subscribe', { executorSessionId, kind: 'orders', accountId: 'acct' });
    expect(submit).toHaveBeenCalledWith(executorSessionId, expect.objectContaining({ args: { kind: 'orders', key: { accountId: 'acct' } } }));
    await expect(run('executor.list_subscriptions', {})).rejects.toMatchObject({ code: 'bad-args' });
    expect(await run('executor.list_subscriptions', { executorSessionId })).toEqual({ subscriptions: [
      { executorSessionId, subscriptionId: 'sub_1', kind: 'orders', accountId: 'acct', status: 'open' },
    ] });
    await run('executor.unsubscribe', { executorSessionId, subscriptionId: 'sub_1' });
    expect(submit).toHaveBeenCalledWith(executorSessionId, expect.objectContaining({ name: 'unsubscribe', args: { subscriptionId: 'sub_1' } }));
    await expect(run('executor.unsubscribe', { executorSessionId, subscriptionId: 'sub_2' })).rejects.toMatchObject({ code: 'unknown-path' });
    await expect(run('executor.subscribe', { ...args, params: { sessionId: 'other' } })).rejects.toMatchObject({ code: 'bad-args' });
    link.sessionIds = [];
    await expect(run('executor.list_subscriptions', { executorSessionId })).rejects.toMatchObject({ code: 'blocked-session' });
    await expect(run('executor.subscribe', args)).rejects.toMatchObject({ code: 'blocked-session' });
    expect(submit).toHaveBeenCalledTimes(3);
    for (const dataset of [SESSION_SIGNALS_DATASET_ID, SESSION_EXECUTION_EVENTS_DATASET_ID]) expect(rateLimitDataset({ dataset })).toBe(false);
  });

  it('在打开过程中取消会停止迟到的句柄并清理登记', async () => {
    const { run, subscribe, stop } = setup();
    const controller = new AbortController();
    let ready!: (handle: MuxHandle) => void;
    subscribe.mockImplementationOnce(() => new Promise(resolve => { ready = resolve; }));
    const pending = run('data.subscribe', bars, { sessionId, signal: controller.signal });
    await vi.waitFor(() => expect(subscribe).toHaveBeenCalledOnce());
    controller.abort();
    expect(subscribe.mock.calls[0]![0].signal.aborted).toBe(true);
    ready({ stop });
    await expect(pending).rejects.toMatchObject({ code: 'superseded' });
    expect(stop).toHaveBeenCalledOnce();
    expect(await run('data.list_subscriptions', {})).toEqual({ subscriptions: [] });
  });
});
