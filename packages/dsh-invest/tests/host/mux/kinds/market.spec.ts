/**
 * 行情四 kind：key 归一、身份稳定性、落到 Hub 的 StreamRequest。
 *
 * 身份是这里最值得钉的一条：字段顺序不同必须得到同一个身份（否则同一个市场被
 * 开成两条上游），而 timeframe/合约/时段/档数/工作区不同必须得到不同身份
 * （否则两条不同的订阅会共用一份数据）。
 * @module tests/host/mux/kinds/market
 */

import { describe, expect, test, vi } from 'vitest';
import { createStrategyMarket } from '../../../../src/host/trading/executor-strategy-market.ts';
import { createMuxBroker } from '../../../../src/host/mux/broker.ts';
import type { InvestHub } from '../../../../src/host/invest/hub/index.ts';
import type { MuxOpenRequest, MuxSink } from '../../../../src/host/mux/server.ts';
import { createKindRegistry } from '../../../../src/host/mux/kinds/index.ts';
import {
  createMarketPlanners,
  marketIdentity,
  MARKET_KIND_INFOS,
  normalizeMarketKey,
  type MarketKindId,
} from '../../../../src/host/mux/kinds/market.ts';
import type { StreamRequest } from '../../../../src/shared/invest/stream.ts';

/** 一条规划器的错误码。 */
async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}

/** 假 Hub：只实现 `subscribe`，把请求与 sink 交出来。 */
function fakeHub(): {
  hub: InvestHub;
  calls: Array<{ venue: string; request: StreamRequest; sink: { push(value: unknown): void | boolean; status?(state: string): void; error?(error: { code: string; message: string }): void } }>;
  stop: ReturnType<typeof vi.fn>;
} {
  const calls: Array<{ venue: string; request: StreamRequest; sink: never }> = [];
  const stop = vi.fn();
  const hub = {
    subscribe: async (venue: string, request: StreamRequest, sink: never) => {
      calls.push({ venue, request, sink });
      return { key: 'k', stop };
    },
  };
  return { hub: hub as unknown as InvestHub, calls: calls as never, stop };
}

/** 一条订阅请求。 */
function request(kind: MarketKindId, key: unknown, sessionId = 's1'): MuxOpenRequest {
  return { kind, key, sessionId, sink: recorder().sink, signal: new AbortController().signal };
}

/** 记录 sink 收到什么。 */
function recorder(): { sink: MuxSink; frames: unknown[]; states: string[]; errors: string[] } {
  const frames: unknown[] = [];
  const states: string[] = [];
  const errors: string[] = [];
  return {
    frames,
    states,
    errors,
    sink: {
      push(payload) { frames.push(payload); return true; },
      status(state) { states.push(state); },
      error(code) { errors.push(code); },
    },
  };
}

test('策略共享同一条 Hub 订阅，收线过滤与退订按实例隔离', async () => {
  const { hub, calls, stop } = fakeHub();
  const planners = createMarketPlanners({ hub, familyOf: () => 'spot' });
  const broker = createMuxBroker({ plan: planners.get('bars')!, graceMs: 0 });
  const events: unknown[] = [];
  const market = createStrategyMarket('workspace', request => broker.subscribe(request), async (_, event) => {
    events.push(event.data);
  });
  const execute = market.forSession('paper');
  const key = { venue: 'example', symbol: 'ABC', timeframe: '15m' };
  try {
    for (const strategySessionId of ['intrabar', 'close']) {
      const result = await execute({
        actor: 'strategy', strategySessionId, name: 'subscribe', actionId: 'subscribe-' + strategySessionId,
        admission: 'next-step', target: { kind: 'compose' },
        args: { kind: 'bars', key: strategySessionId === 'close' ? { ...key, closedOnly: true } : key },
      });
      expect(result.status).toBe('accepted');
    }
    expect(calls).toHaveLength(1);
    const upstream = calls[0]!.sink;
    upstream.push({ payload: { time: 10, close: 11 } });
    expect(events).toMatchObject([{ strategySessionId: 'intrabar', payload: { close: 11 } }]);
    market.close('paper', 'intrabar');
    expect(stop).not.toHaveBeenCalled();
    upstream.push({ payload: { time: 10, close: 12 } });
    upstream.push({ payload: { time: 10, close: 13 }, closed: true });
    upstream.push({ payload: { time: 10, close: 13 }, closed: true });
    upstream.push({ payload: { time: 20, close: 14 } });
    upstream.push({ payload: { time: 20, close: 15 } });
    upstream.push({ payload: { time: 30, close: 16 } });
    await vi.waitFor(() => expect(events).toHaveLength(3));
    expect(events).toMatchObject([
      { strategySessionId: 'intrabar', payload: { close: 11 } },
      { strategySessionId: 'close', payload: { close: 13 }, meta: { closed: true } },
      { strategySessionId: 'close', payload: { close: 15 }, meta: { inferredClose: true } },
    ]);
  } finally {
    market.close();
    await broker.dispose();
  }
  expect(stop).toHaveBeenCalledTimes(1);
});

test('组合订阅共享重叠标的，合并首帧和终帧并隔离每组的退订', async () => {
  const { hub, calls, stop } = fakeHub();
  const broker = createMuxBroker({ plan: createMarketPlanners({ hub, familyOf: () => 'spot' }).get('bars')!, graceMs: 0 });
  const events: unknown[] = [];
  const market = createStrategyMarket('workspace', request => broker.subscribe(request), async (_, event) => {
    events.push(event.data);
  });
  const execute = market.forSession('paper');
  const subscribe = (strategySessionId: string, symbols: string[]) => execute({
    actor: 'strategy', strategySessionId, name: 'subscribe', actionId: strategySessionId,
    admission: 'next-step', target: { kind: 'compose' },
    args: { kind: 'bars', key: { venue: 'example', timeframe: '15m', symbols, boundariesOnly: true } },
  });
  try {
    expect((await subscribe('duplicate', ['A', 'A'])).status).toBe('rejected');
    expect((await subscribe('one', ['A', 'B'])).status).toBe('accepted');
    expect((await subscribe('two', ['B', 'C'])).status).toBe('accepted');
    expect(calls).toHaveLength(3);
    const shared = calls.find(entry => entry.request.series.symbol === 'B')!.sink;
    for (const close of [1, 2]) shared.push({ payload: { time: 0, close } });
    shared.push({ payload: { time: 0, close: 3 }, closed: true, sourceAt: 10, receivedAt: 20 });
    shared.push({ payload: { time: 0, close: 4 }, closed: true });
    await vi.waitFor(() => expect(events).toHaveLength(2));
    const frames = [
      { symbol: 'B', payload: { close: 1 }, meta: { first: true } },
      { symbol: 'B', payload: { close: 3 }, meta: {
        closed: true, sourceAt: 10, receivedAt: 20, routedAt: expect.any(Number),
      } },
    ];
    expect(events).toMatchObject([{ strategySessionId: 'one', frames }, { strategySessionId: 'two', frames }]);
    market.close('paper', 'one');
    shared.push({ payload: { time: 1, close: 5 } });
    await vi.waitFor(() => expect(events).toHaveLength(3));
    expect(events[2]).toMatchObject({ strategySessionId: 'two', frames: [{ symbol: 'B', payload: { close: 5 } }] });
  } finally {
    market.close();
    await broker.dispose();
  }
  expect(stop).toHaveBeenCalledTimes(3);
});

test('策略只能订阅明确公开且无参数的数据集', async () => {
  const open = vi.fn(async () => ({ stop() {} }));
  const market = createStrategyMarket('workspace', open, async () => {}, name => name === 'example:public');
  const subscribe = (key: unknown) => market.forSession('paper')({
    actor: 'strategy', strategySessionId: 'reader', actionId: 'request', name: 'subscribe',
    admission: 'next-step', target: { kind: 'compose' }, args: { kind: 'dataset', key },
  });
  for (const key of [{ dataset: 'example:private' }, { dataset: 'example:public', scene: true },
    { dataset: 'example:public', params: { credential: 'private' } }]) {
    expect((await subscribe(key)).status).toBe('rejected');
  }
  expect((await subscribe({ dataset: 'example:public' })).status).toBe('accepted');
  expect(open).toHaveBeenCalledTimes(1);
  market.close();
});

describe('key 归一', () => {
  test('family 缺省时按 venue 声明补；没声明就拒', () => {
    expect(normalizeMarketKey(
      { venue: 'binance', symbol: 'BTCUSDT', timeframe: '1m' },
      (venue) => (venue === 'binance' ? 'spot' : undefined),
    )).toEqual({
      venue: 'binance',
      symbol: 'BTCUSDT',
      timeframe: '1m',
      family: 'spot',
    });
    expect(() => normalizeMarketKey({ venue: 'binance', symbol: 'BTCUSDT', timeframe: '1m' })).toThrow();
  });

  test('周期接受 Vela 写法并归一为 N+单位', () => {
    expect(normalizeMarketKey(
      { venue: 'binance', symbol: 'BTCUSDT', timeframe: '60' },
      () => 'spot',
    ).timeframe).toBe('1h');
    expect(normalizeMarketKey(
      { venue: 'binance', symbol: 'BTCUSDT', timeframe: 'D' },
      () => 'spot',
    ).timeframe).toBe('1d');
  });

  test('非法输入都折成 bad-args', async () => {
    const planners = createMarketPlanners({ hub: fakeHub().hub, familyOf: () => 'spot' });
    const plan = planners.get('bars');
    if (plan === undefined) throw new Error('unreachable');
    const cases: unknown[] = [
      undefined,
      [],
      { symbol: 'X', timeframe: '1m' },
      { venue: 'v', symbol: '', timeframe: '1m' },
      { venue: 'v', symbol: 'X', timeframe: '1m', family: 'nope' },
      { venue: 'v', symbol: 'X', timeframe: '1m', session: 'overnight' },
      { venue: 'v', symbol: 'X', timeframe: '1m', depth: 0 },
      { venue: 'v', symbol: 'X', timeframe: '1m', family: 'future' },
      { venue: 'v', symbol: 'X', timeframe: '1m', contract: { margin: 'linear' } },
    ];
    for (const key of cases) {
      expect(await codeOf(plan(request('bars', key)))).toBe('bad-args');
    }
  });

  test('合约按 family 判必填，规整后保留', () => {
    const key = normalizeMarketKey({
      venue: 'binance',
      symbol: 'BTCUSDT',
      timeframe: '1m',
      family: 'future',
      contract: { margin: 'linear', settle: ' USDT ', expiry: 1 },
    });
    expect(key.contract).toEqual({ margin: 'linear', settle: 'USDT', expiry: 1 });
  });
});

describe('身份', () => {
  const base = normalizeMarketKey({ venue: 'binance', symbol: 'BTCUSDT', timeframe: '1m', family: 'spot' });

  test('字段顺序不影响身份', () => {
    const a = normalizeMarketKey({ venue: 'binance', symbol: 'BTCUSDT', timeframe: '1m', family: 'spot' });
    const b = normalizeMarketKey({ timeframe: '1m', symbol: 'BTCUSDT', venue: 'binance', family: 'spot' });
    expect(marketIdentity('bars', a, 'ws')).toBe(marketIdentity('bars', b, 'ws'));
  });

  test('会改变数据的字段都参与身份', () => {
    const variants = [
      marketIdentity('bars', base, 'ws'),
      marketIdentity('orderbook', base, 'ws'),
      marketIdentity('bars', base, 'other'),
      marketIdentity('bars', { ...base, timeframe: '5m' }, 'ws'),
      marketIdentity('bars', { ...base, session: 'extended' }, 'ws'),
      marketIdentity('orderbook', { ...base, depth: 5 }, 'ws'),
      marketIdentity('bars', { ...base, limit: 500 }, 'ws'),
      marketIdentity('bars', {
        ...base,
        family: 'future',
        contract: { margin: 'linear', settle: 'USDT', expiry: 1 },
      }, 'ws'),
    ];
    expect(new Set(variants).size).toBe(variants.length);
  });
});

describe('落到 Hub', () => {
  test('bars：StreamRequest 的每个字段都对', async () => {
    const { hub, calls, stop } = fakeHub();
    const planners = createMarketPlanners({ hub, workspaceOf: async () => 'ws1', familyOf: () => 'spot' });
    const plan = await planners.get('bars')!(request('bars', {
      venue: 'binance', symbol: 'BTCUSDT', timeframe: '1m', session: 'extended', limit: 500,
    }));
    const rec = recorder();
    const handle = await plan.open(rec.sink);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.venue).toBe('binance');
    expect(calls[0]?.request).toEqual({
      workspace: 'ws1',
      series: { venue: 'binance', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m' },
      channel: 'bars',
      session: 'extended',
      limit: 500,
    });
    expect(handle.mode).toBe('stream');

    calls[0]?.sink.push({ close: 1 });
    calls[0]?.sink.status?.('live');
    calls[0]?.sink.error?.({ code: 'rate-limited', message: '慢点' });
    expect(rec.frames).toEqual([{ close: 1 }]);
    expect(rec.states).toEqual(['live']);
    expect(rec.errors).toEqual(['rate-limited']);

    handle.stop();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  test('Hub 的 {payload} 信封在 mux 前解开，客户端拿到裸载荷', async () => {
    const { hub, calls } = fakeHub();
    const planners = createMarketPlanners({ hub, familyOf: () => 'spot' });
    const plan = await planners.get('orderbook')!(request('orderbook', {
      venue: 'binance', symbol: 'BTCUSDT', timeframe: '1m',
    }));
    const rec = recorder();
    await plan.open(rec.sink);
    const book = { bids: [{ price: 1, volume: 2 }], asks: [{ price: 3, volume: 4 }], asOf: 9 };
    calls[0]?.sink.push({ payload: book, closed: true });
    expect(rec.frames).toEqual([book]);
  });

  test('orderbook 带 depth，ticker/trades 用各自的 channel', async () => {
    const { hub, calls } = fakeHub();
    const planners = createMarketPlanners({ hub, familyOf: () => 'spot' });
    const bookPlan = await planners.get('orderbook')!(request('orderbook', {
      venue: 'binance', symbol: 'BTCUSDT', timeframe: '1m', depth: 5,
    }));
    await bookPlan.open(recorder().sink);
    expect(calls[0]?.request.channel).toBe('orderbook');
    expect(calls[0]?.request.depth).toBe(5);

    const tickerPlan = await planners.get('ticker')!(request('ticker', {
      venue: 'binance', symbol: 'BTCUSDT', timeframe: '1m',
    }));
    await tickerPlan.open(recorder().sink);
    expect(calls[1]?.request.channel).toBe('ticker');
    expect(calls[1]?.request.depth).toBeUndefined();
  });

  test('工作区解析失败不阻塞订阅（按无工作区开）', async () => {
    const { hub, calls } = fakeHub();
    const planners = createMarketPlanners({
      hub,
      workspaceOf: () => { throw new Error('boom'); },
      familyOf: () => 'spot',
    });
    const plan = await planners.get('bars')!(request('bars', {
      venue: 'binance', symbol: 'BTCUSDT', timeframe: '1m',
    }));
    await plan.open(recorder().sink);
    expect(calls[0]?.request.workspace).toBeUndefined();
  });

  test('会话解析不到工作区时，用页面自报的工作区兜底', async () => {
    /*
     * 侧栏晚于页面启动渲染，`hello` 常常没有会话；缺了工作区，Hub 会去读全局
     * 代理设置（用户把代理配在工作区），Binance 直连失败、盘口永远空着。
     */
    const { hub, calls } = fakeHub();
    const planners = createMarketPlanners({
      hub,
      workspaceOf: async () => undefined,
    });
    const plan = await planners.get('orderbook')!({
      kind: 'orderbook',
      key: { venue: 'binance', symbol: 'BTC/USDT:USDT', timeframe: '1m', family: 'perp', contract: { margin: 'linear', settle: 'USDT' }, depth: 10 },
      workspace: ' /ws/page ',
      sink: recorder().sink,
      signal: new AbortController().signal,
    });
    await plan.open(recorder().sink);
    expect(calls[0]?.request.workspace).toBe('/ws/page');
  });

  test('没有会话时不问会话解析器；它的进程 cwd 回退不能盖掉页面工作区', async () => {
    /*
     * 真实宿主的 `workspaceOf` 是 `createWorkspaceResolver`：拿不到会话时它会回退到
     * 进程 cwd（桌面端是 profile 目录），而不是返回 undefined。那一份 cwd 没有用户
     * 工作区里的代理设置，盘口于是直连超时。
     */
    const { hub, calls } = fakeHub();
    const workspaceOf = vi.fn(async () => '/host/profile-cwd');
    const planners = createMarketPlanners({ hub, workspaceOf, familyOf: () => 'spot' });
    const plan = await planners.get('orderbook')!({
      kind: 'orderbook',
      key: { venue: 'binance', symbol: 'BTC/USDT:USDT', timeframe: '1m', family: 'perp', contract: { margin: 'linear', settle: 'USDT' }, depth: 10 },
      workspace: '/ws/from-page',
      sink: recorder().sink,
      signal: new AbortController().signal,
    });
    await plan.open(recorder().sink);
    expect(calls[0]?.request.workspace).toBe('/ws/from-page');
    expect(workspaceOf).not.toHaveBeenCalled();
  });

  test('会话解析到工作区时，页面自报的工作区不覆盖它', async () => {
    const { hub, calls } = fakeHub();
    const planners = createMarketPlanners({ hub, workspaceOf: async () => 'ws-from-session', familyOf: () => 'spot' });
    const plan = await planners.get('bars')!({
      kind: 'bars',
      key: { venue: 'binance', symbol: 'BTCUSDT', timeframe: '1m' },
      sessionId: 's1',
      workspace: '/ws/from-page',
      sink: recorder().sink,
      signal: new AbortController().signal,
    });
    await plan.open(recorder().sink);
    expect(calls[0]?.request.workspace).toBe('ws-from-session');
  });

  test('Hub 的上游失败原样抛出（server 折成 err）', async () => {
    const hub = {
      subscribe: async () => { throw Object.assign(new Error('没有 venue'), { code: 'not-covered' }); },
    } as unknown as InvestHub;
    const planners = createMarketPlanners({ hub, familyOf: () => 'spot' });
    const plan = await planners.get('bars')!(request('bars', {
      venue: 'nope', symbol: 'X', timeframe: '1m',
    }));
    await expect(plan.open(recorder().sink)).rejects.toThrow('没有 venue');
  });
});

describe('注册表', () => {
  const entries = MARKET_KIND_INFOS.map((info) => ({
    info,
    plan: async () => ({ identity: info.id, open: async () => ({ stop: () => {} }) }),
  }));

  test('目录就是登记的四项，未注册的 kind 回 unsupported', async () => {
    const registry = createKindRegistry(entries);
    expect(registry.kinds().map((info) => info.id)).toEqual([
      'bars', 'orderbook', 'ticker', 'trades', 'markPrice', 'fundingRate', 'liquidations', 'bidsAsks',
    ]);
    expect(registry.has('bars')).toBe(true);
    expect(registry.has('dataset')).toBe(false);
    await expect(registry.plan({ ...request('bars', {}), kind: 'dataset' })).rejects.toMatchObject({
      code: 'unsupported',
    });
  });

  test('重复 kind 直接抛错（后注册不覆盖）', () => {
    expect(() => createKindRegistry([entries[0]!, entries[0]!])).toThrow(/重复注册/);
  });
});
