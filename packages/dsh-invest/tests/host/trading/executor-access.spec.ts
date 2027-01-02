import { expect, it, vi } from 'vitest';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import { createActionRegistry } from '../../../src/shared/actions/registry.ts';
import { FeedError } from '../../../src/host/feed/index.ts';
import { registerExecutorBridgeActions } from '../../../src/host/trading/executor-actions.ts';
import { accessFailure, executorCall, executorHttp, type ExecutorAccess } from '../../../src/host/trading/executor-access.ts';

const executorSessionId = 'es_one';
const strategySessionId = 'strategy';
const accountId = 'paper';
const instrument = { venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT:USDT' };
const bars = { kind: 'bars', timeframe: '15m', from: 1, to: 100, limit: 2 };

function fixture() {
  const actions = createActionRegistry();
  const trace = vi.fn();
  const api: ExecutorSessionApi = {
    async snapshot() {
      return {
        executorSessionId, status: 'running', accounts: [{ accountId, mode: 'paper' }],
        executors: [{ accountId, venue: instrument.venue, marketType: instrument.market, kind: 'perp' }],
        strategies: [{ strategySessionId, expectedMode: 'paper' }],
        actions: [{ available: true, name: 'subscribe', target: { kind: 'compose' } }],
      } as never;
    },
    async *eventStream() {},
    async *journal() {},
    async history() { return {} as never; },
    async submit(_id, call) { return { ok: true, actionId: call.actionId, status: 'queued' }; },
  };
  const access: ExecutorAccess = { executorSessionId, workspace: 'local', api, actions, trace, current: async () => true };
  registerExecutorBridgeActions(actions, async context => {
    expect(context).toEqual({ cwd: 'local' });
    return api;
  });
  const get = (path: string, args: Record<string, unknown>) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(args)) params.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    return executorHttp(access, 'GET', '/executor-sessions/es_one/' + path + '?' + params, strategySessionId, null);
  };
  return { access, api, get, trace };
}

it('binds private strategy REST queries and flat CLI/WS reads to the same account and instrument', async () => {
  const { access, api, get, trace } = fixture();
  const query = { ...bars, ticker: instrument.ticker };
  api.readMarket = vi.fn(async () => ({ kind: 'bars' as const, items: [] }));
  api.inspectMarket = vi.fn(async () => ({ instrument, price: '10' }));
  api.orderForm = vi.fn(async () => ({ form: null }));
  const args = { accountId, instrument, ...bars };
  const native = await get('market', { accountId, query });
  expect(native).toMatchObject({ kind: 'bars', instrument, items: [] });
  expect(await get('market', args)).toEqual(native);
  expect(await executorCall(access, strategySessionId, 'executor.read_market', { executorSessionId, ...args })).toEqual(native);
  expect(api.readMarket).toHaveBeenCalledTimes(3);
  expect(api.readMarket).toHaveBeenCalledWith(executorSessionId, { accountId, query });
  expect(trace).toHaveBeenCalledWith(expect.objectContaining({
    action: 'executor.read_market', strategySessionId, argKeys: ['accountId', 'executorSessionId', 'from', 'instrument', 'kind', 'limit', 'timeframe', 'to'],
  }), 'local');
  expect(JSON.stringify(trace.mock.calls)).not.toContain(instrument.ticker);
  expect(await get('market', { instrument })).toMatchObject({ instrument, price: '10' });
  expect(api.inspectMarket).toHaveBeenCalledWith(executorSessionId, { instrument });
  expect(await get('order-form', { accountId, ticker: instrument.ticker })).toEqual({ form: null });
  expect(api.orderForm).toHaveBeenCalledWith(executorSessionId, { accountId, ticker: instrument.ticker });
});

it('passes the instrument and page filters to each private account reader', async () => {
  const { api, get } = fixture();
  for (const path of ['orders', 'fills', 'ledger'] as const) {
    api[path] = vi.fn(async () => ({ scope: 'session' as const, asOfSeq: 4, complete: true, items: [] }));
    await get(path, { accountId, instrument, cursor: 'page-2', limit: 5 });
    expect(api[path]).toHaveBeenCalledWith(executorSessionId, expect.objectContaining({
      accountId, instrument, cursor: 'page-2', limit: 5,
    }));
  }
});

it('rejects conflicting sources, undeclared parameters and global discovery before a provider read', async () => {
  const { api, access, get } = fixture();
  api.readMarket = vi.fn();
  for (const args of [
    { accountId, instrument, query: { kind: 'marks' } },
    { accountId, query: { kind: 'marks', executorSessionId: 'foreign' } },
    { accountId, instrument: { ...instrument, venue: 'other' }, ...bars },
    { accountId, instrument: { ...instrument, url: 'forbidden' }, ...bars },
  ]) expect(await get('market', args).catch(accessFailure)).toMatchObject({ status: 400 });
  await expect(executorCall(access, strategySessionId, 'executor.list_accounts', { executorSessionId }))
    .rejects.toMatchObject({ status: 403 });
  const invalid = { executorSessionId, accountId, ...bars, instrument, url: 'x' };
  expect(await executorCall(access, strategySessionId, 'executor.read_market', invalid).catch(accessFailure))
    .toMatchObject({ status: 400 });
  expect(api.readMarket).not.toHaveBeenCalled();
});

it('preserves the provider retry status and strategy actor without exposing upstream details', async () => {
  const { api, access, get } = fixture();
  api.readMarket = async () => { throw new FeedError('rate-limited', 'private-detail'); };
  expect(await get('market', { accountId, query: { kind: 'time' } }).catch(accessFailure))
    .toMatchObject({ status: 429, code: 'rate-limited', message: 'rate-limited' });
  const submit = vi.spyOn(api, 'submit');
  const args = { kind: 'bars', key: { venue: instrument.venue, symbol: instrument.ticker, timeframe: '15m' } };
  await executorHttp(access, 'POST', '/executor-sessions/es_one/subscribe', strategySessionId, { ...args, actionId: 's1' });
  expect(submit).toHaveBeenCalledWith(executorSessionId, expect.objectContaining({
    actor: 'strategy', strategySessionId, name: 'subscribe', args,
  }));
});
