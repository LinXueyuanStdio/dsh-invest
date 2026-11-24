import { describe, expect, it, vi } from 'vitest';
import { createHubStreamChannel } from '../../../../src/host/invest/hub/stream-channel.ts';
import { createInvestHub } from '../../../../src/host/invest/hub/index.ts';
import type { InvestHub } from '../../../../src/host/invest/hub/index.ts';
import type { DatasetHub } from '../../../../src/host/invest/datasets/hub.ts';
import type { ChannelSocket } from '../../../../src/host/channel/server.ts';
import type { DatasetEvent } from '../../../../src/shared/invest/dataset.ts';
import { FeedError } from '../../../../src/host/feed/index.ts';
import { streamTopicKey } from '../../../../src/shared/invest/stream.ts';
import type { StreamRequest } from '../../../../src/shared/invest/stream.ts';

/** 记录发出的文本，测试手动触发消息/关闭。 */
function fakeSocket() {
  const sent: string[] = [];
  const handlers = new Map<string, (value?: unknown) => void>();
  return {
    sent,
    bufferedAmount: 0,
    on(event: string, listener: (value?: unknown) => void) { handlers.set(event, listener); },
    send(data: string) { sent.push(data); },
    close() { handlers.get('close')?.(); },
    fire(event: string, value?: unknown) { handlers.get(event)?.(value); },
  };
}

const frame = (value: unknown) => JSON.stringify(value);

/** 把通道发出去的帧解析成对象，按顺序。 */
const parsed = (socket: ReturnType<typeof fakeSocket>): Record<string, unknown>[] =>
  socket.sent.map((one) => JSON.parse(one) as Record<string, unknown>);

/** 向通道发一帧并让出微任务；异步订阅落定后再用 `vi.waitFor` 断言。 */
async function send(socket: ReturnType<typeof fakeSocket>, value: unknown): Promise<void> {
  socket.fire('message', frame(value));
  await Promise.resolve();
}

/** 只实现订阅面的 dataset hub 替身；未实现的方法在用例里用不到。 */
function datasetHubOf(subscribe: DatasetHub['subscribe'], refresh: DatasetHub['refresh'] = () => {}): DatasetHub {
  return { subscribe, refresh } as unknown as DatasetHub;
}

/** 只实现订阅面的市场 hub 替身；未实现的方法在用例里用不到。 */
function marketHubOf(subscribe: InvestHub['subscribe']): InvestHub {
  return { subscribe } as unknown as InvestHub;
}

/** 手动落定的 promise：把 workspace 的解析时机握在测试手里。 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('createHubStreamChannel', () => {
  it('subscribe 调 hub.subscribe，帧按 id 回推；unsubscribe 停订阅', async () => {
    const sink: { current?: Parameters<InvestHub['subscribe']>[2] } = {};
    const stop = vi.fn();
    const hub = {
      subscribe: vi.fn(async (_venue: string, _spec: unknown, next: Parameters<InvestHub['subscribe']>[2]) => {
        sink.current = next;
        return { stop };
      }),
    } as unknown as InvestHub;
    const channel = createHubStreamChannel({ hub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    socket.fire('message', frame({ op: 'subscribe', id: 'a', venue: 'binance', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars' }));
    await vi.waitFor(() => expect(socket.sent).toContainEqual(frame({ op: 'subscribed', id: 'a' })));
    expect(hub.subscribe).toHaveBeenCalledTimes(1);

    sink.current!.push({ payload: { n: 1 }, closed: true });
    expect(socket.sent).toContainEqual(frame({ op: 'frame', id: 'a', payload: { n: 1 }, closed: true }));

    socket.fire('message', frame({ op: 'unsubscribe', id: 'a' }));
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    expect(socket.sent).toContainEqual(frame({ op: 'unsubscribed', id: 'a' }));
  });

  it('私有流：缺 credential 报 bad-args，未授权报 forbidden，授权后 credentialRef 进请求', async () => {
    const specs: StreamRequest[] = [];
    const hub = marketHubOf(vi.fn(async (_venue, spec) => {
      specs.push(spec as StreamRequest);
      return { key: 'k', stop: () => {} };
    }) as unknown as InvestHub['subscribe']);
    let allow = false;
    const channel = createHubStreamChannel({
      hub,
      authorizeCredential: () => allow,
    });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    await send(socket, { op: 'subscribe', id: 'a', venue: 'ccxt.okx', family: 'spot', symbol: '*', timeframe: '1m', channel: 'balance' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual({
      op: 'error', id: 'a', code: 'bad-args', message: '私有流需要 credential',
    }));

    await send(socket, { op: 'subscribe', id: 'b', venue: 'ccxt.okx', family: 'spot', symbol: '*', timeframe: '1m', channel: 'balance', credential: 'conn-1' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual({
      op: 'error', id: 'b', code: 'forbidden', message: '无权订阅这个凭据的私有流',
    }));

    allow = true;
    await send(socket, { op: 'subscribe', id: 'c', venue: 'ccxt.okx', family: 'spot', symbol: '*', timeframe: '1m', channel: 'balance', credential: 'conn-1' });
    await vi.waitFor(() => expect(socket.sent).toContainEqual(frame({ op: 'subscribed', id: 'c' })));
    expect(specs[0]).toMatchObject({ channel: 'balance', credentialRef: 'conn-1' });
  });

  it('ack 之前就 unsubscribe：不再补 subscribed，且订阅被停掉', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const stop = vi.fn();
    const hub = {
      subscribe: vi.fn(async () => {
        await gate;
        return { key: 'k', stop };
      }),
    } as unknown as InvestHub;
    const channel = createHubStreamChannel({ hub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    socket.fire('message', frame({ op: 'subscribe', id: 'a', venue: 'binance', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars' }));
    await vi.waitFor(() => expect(hub.subscribe).toHaveBeenCalledTimes(1));
    socket.fire('message', frame({ op: 'unsubscribe', id: 'a' }));
    release();
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    expect(socket.sent).toContainEqual(frame({ op: 'unsubscribed', id: 'a' }));
    expect(socket.sent).not.toContainEqual(frame({ op: 'subscribed', id: 'a' }));
  });

  it('坏消息 / 未知 op / hub 拒绝都是 error 帧，不断连接', async () => {
    const hub = { subscribe: vi.fn(async () => { throw Object.assign(new Error('no stream'), { code: 'not-covered' }); }) } as unknown as InvestHub;
    const channel = createHubStreamChannel({ hub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    socket.fire('message', '{oops');
    await vi.waitFor(() => expect(JSON.parse(socket.sent[0]!)).toMatchObject({ op: 'error', code: 'bad-args' }));
    socket.fire('message', frame({ op: 'nope' }));
    await vi.waitFor(() => expect(JSON.parse(socket.sent[1]!)).toMatchObject({ op: 'error', code: 'bad-args' }));
    socket.fire('message', frame({ op: 'subscribe', id: 'b', venue: 'x', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars' }));
    await vi.waitFor(() => expect(JSON.parse(socket.sent[2]!)).toMatchObject({ op: 'error', id: 'b', code: 'not-covered' }));
    socket.fire('close');
  });

  it('带 contract 的 perp 订阅不再被 Hub 判成 bad-args', async () => {
    const driver = {
      ready: Promise.resolve(),
      subscribe: vi.fn(),
      unsubscribe: vi.fn(),
      frames: (async function* () {})() as AsyncIterable<never>,
      close: async () => {},
    };
    const facet = {
      caps: { channels: ['bars'] as const, markets: ['spot', 'linear-usdt'], unwatch: true, connKey: () => 'k#public' },
      connect: async () => driver,
    };
    const hub = createInvestHub({ streamOf: () => facet, port: {} as never, schedule: () => () => {} });
    const channel = createHubStreamChannel({ hub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    socket.fire('message', frame({
      op: 'subscribe', id: 'a', venue: 'binance', family: 'perp', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars',
      contract: { margin: 'linear', settle: 'USDT' },
    }));
    await vi.waitFor(() => expect(socket.sent).toContainEqual(frame({ op: 'subscribed', id: 'a' })));
    // perp 的市场键由 contract 拼出，Hub 才会放行 linear-usdt。
    expect(driver.subscribe).toHaveBeenCalledTimes(1);
    expect(socket.sent.some((one) => (JSON.parse(one) as { op?: string }).op === 'error')).toBe(false);

    // 形状不对的 contract 仍然在通道层就被挡住。
    socket.fire('message', frame({
      op: 'subscribe', id: 'b', venue: 'binance', family: 'perp', symbol: 'ETHUSDT', timeframe: '1m', channel: 'bars',
      contract: { margin: 'cross' },
    }));
    await vi.waitFor(() => expect(socket.sent.some((one) => {
      const value = JSON.parse(one) as { op?: string; id?: string; code?: string };
      return value.op === 'error' && value.id === 'b' && value.code === 'bad-args';
    })).toBe(true));
    socket.fire('close');
    await hub.dispose();
  });

  it('session 进 StreamRequest，且不同 session 是不同的 topic', async () => {
    const captured: StreamRequest[] = [];
    const hub = {
      subscribe: vi.fn(async (_venue: string, request: StreamRequest) => {
        captured.push(request);
        return { key: 'k', stop: () => {} };
      }),
    } as unknown as InvestHub;
    const channel = createHubStreamChannel({ hub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    socket.fire('message', frame({
      op: 'subscribe', id: 'r', venue: 'sse', family: 'stock', symbol: '510050', timeframe: '1m', channel: 'bars', session: 'regular',
    }));
    socket.fire('message', frame({
      op: 'subscribe', id: 'x', venue: 'sse', family: 'stock', symbol: '510050', timeframe: '1m', channel: 'bars', session: 'extended',
    }));
    await vi.waitFor(() => expect(captured).toHaveLength(2));
    expect(captured.map((request) => request.session)).toEqual(['regular', 'extended']);
    expect(streamTopicKey(captured[0]!)).not.toBe(streamTopicKey(captured[1]!));

    socket.fire('message', frame({
      op: 'subscribe', id: 'y', venue: 'sse', family: 'stock', symbol: '510050', timeframe: '1m', channel: 'bars', session: 'overnight',
    }));
    await vi.waitFor(() => expect(socket.sent.some((one) => {
      const value = JSON.parse(one) as { op?: string; id?: string; code?: string };
      return value.op === 'error' && value.id === 'y' && value.code === 'bad-args';
    })).toBe(true));
    socket.fire('close');
  });

  it('contract 按 family 校验必填：future 缺 expiry、option 缺 strike/right 都是 bad-args', async () => {
    const hub = { subscribe: vi.fn(async () => ({ key: 'k', stop: () => {} })) } as unknown as InvestHub;
    const channel = createHubStreamChannel({ hub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    const last = (): { op?: string; id?: string; code?: string } => JSON.parse(socket.sent.at(-1)!) as { op?: string; id?: string; code?: string };

    // future 没有 expiry：Hub 若放过去，marketKey 会抛原始 TypeError。
    socket.fire('message', frame({
      op: 'subscribe', id: 'f', venue: 'binance', family: 'future', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars',
      contract: { margin: 'linear', settle: 'USDT' },
    }));
    await vi.waitFor(() => expect(last()).toMatchObject({ op: 'error', id: 'f', code: 'bad-args' }));

    // option 缺 strike/right：同样在通道层就挡住。
    socket.fire('message', frame({
      op: 'subscribe', id: 'o', venue: 'binance', family: 'option', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars',
      contract: { margin: 'inverse', settle: 'BTC', expiry: 1_735_000_000_000 },
    }));
    await vi.waitFor(() => expect(last()).toMatchObject({ op: 'error', id: 'o', code: 'bad-args' }));
    expect(hub.subscribe).not.toHaveBeenCalled();

    // 补齐必填后通过。
    socket.fire('message', frame({
      op: 'subscribe', id: 'ok', venue: 'binance', family: 'option', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars',
      contract: { margin: 'inverse', settle: 'BTC', expiry: 1_735_000_000_000, strike: 100_000, right: 'put' },
    }));
    await vi.waitFor(() => expect(hub.subscribe).toHaveBeenCalledTimes(1));
    socket.fire('close');
  });

  it('ready 超时折成 upstream-error（不是 bad-args），客户端才会重试', async () => {
    const timers: Array<() => void> = [];
    const facet = {
      caps: { channels: ['bars'] as const, markets: ['spot'], unwatch: true, connKey: () => 'k#public' },
      connect: async () => ({
        ready: new Promise<void>(() => { /* 永不 ready */ }),
        subscribe: vi.fn(),
        unsubscribe: vi.fn(),
        frames: (async function* () {})() as AsyncIterable<never>,
        close: vi.fn(async () => {}),
      }),
    };
    const hub = createInvestHub({
      streamOf: () => facet,
      port: {} as never,
      schedule: (fn) => { timers.push(fn); return () => {}; },
      readyTimeoutMs: 10,
    });
    const channel = createHubStreamChannel({ hub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    socket.fire('message', frame({
      op: 'subscribe', id: 't', venue: 'x', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars',
    }));
    await vi.waitFor(() => expect(timers.length).toBeGreaterThan(0));
    for (const fire of [...timers]) fire();

    await vi.waitFor(() => {
      const error = socket.sent.map((one) => JSON.parse(one) as { op?: string; id?: string; code?: string })
        .find((frameOne) => frameOne.op === 'error' && frameOne.id === 't');
      expect(error).toMatchObject({ code: 'upstream-error' });
    });
    await hub.dispose();
    socket.fire('close');
  });

  it('连接关闭时停掉全部订阅', async () => {
    const stop = vi.fn();
    const hub = { subscribe: vi.fn(async () => ({ stop })) } as unknown as InvestHub;
    const channel = createHubStreamChannel({ hub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);
    socket.fire('message', frame({ op: 'subscribe', id: 'a', venue: 'binance', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars' }));
    await vi.waitFor(() => expect(hub.subscribe).toHaveBeenCalledTimes(1));
    socket.fire('close');
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
  });

  it('dataset 订阅：ack 后按 id 回推 payload/asOf，参数原样交给 hub', async () => {
    const captured: Array<{ dataset: string; params: unknown; sink: Parameters<DatasetHub['subscribe']>[3] }> = [];
    const stop = vi.fn();
    const datasetHub = datasetHubOf(async (dataset, params, _workspace, sink) => {
      captured.push({ dataset, params, sink });
      return { key: 'topic-1', stop };
    });
    const channel = createHubStreamChannel({ hub: marketHubOf(vi.fn()), datasetHub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    await send(socket, { op: 'subscribe', id: 'd1', kind: 'dataset', dataset: 'x:y', params: { limit: 2 } });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual({ op: 'subscribed', id: 'd1' }));
    expect(captured).toHaveLength(1);
    expect(captured[0]!.dataset).toBe('x:y');
    expect(captured[0]!.params).toEqual({ limit: 2 });

    captured[0]!.sink.push({ data: { rows: [] }, asOf: 123 });
    captured[0]!.sink.push({ data: { rows: [{ n: 1 }] }, asOf: 456, stale: true });
    const frames = parsed(socket);
    expect(frames).toContainEqual({ op: 'frame', id: 'd1', payload: { rows: [] }, asOf: 123 });
    expect(frames).toContainEqual({ op: 'frame', id: 'd1', payload: { rows: [{ n: 1 }] }, asOf: 456, stale: true });
    // ack 必须排在任何数据帧之前。
    expect(frames.findIndex((one) => one['op'] === 'subscribed' && one['id'] === 'd1'))
      .toBeLessThan(frames.findIndex((one) => one['op'] === 'frame' && one['id'] === 'd1'));

    socket.fire('message', frame({ op: 'unsubscribe', id: 'd1' }));
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    expect(parsed(socket)).toContainEqual({ op: 'unsubscribed', id: 'd1' });
    socket.fire('close');
  });

  it('subscribe 内部同步 push 的首帧被缓冲，subscribed 先发出', async () => {
    const stop = vi.fn();
    const datasetHub = datasetHubOf(async (_dataset, _params, _workspace, sink) => {
      // dataset hub 的 control 源会在 subscribe 里同步 emit 首帧（见 hub.startSource）。
      sink.push({ data: { first: true }, asOf: 1 });
      sink.status?.('live');
      return { key: 'k', stop };
    });
    const channel = createHubStreamChannel({ hub: marketHubOf(vi.fn()), datasetHub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    await send(socket, { op: 'subscribe', id: 'd1', kind: 'dataset', dataset: 'x:y' });
    await vi.waitFor(() => expect(parsed(socket)).toHaveLength(3));
    expect(parsed(socket)).toEqual([
      { op: 'subscribed', id: 'd1' },
      { op: 'frame', id: 'd1', payload: { first: true }, asOf: 1 },
      { op: 'status', id: 'd1', state: 'live' },
    ]);
    socket.fire('close');
  });

  it('refresh 按订阅的 hub key 调到 datasetHub；未知 id 是 bad-request', async () => {
    const refresh = vi.fn();
    const datasetHub = datasetHubOf(async () => ({ key: 'key-d1', stop: () => {} }), refresh);
    const channel = createHubStreamChannel({ hub: marketHubOf(vi.fn()), datasetHub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    await send(socket, { op: 'subscribe', id: 'd1', kind: 'dataset', dataset: 'x:y' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual({ op: 'subscribed', id: 'd1' }));

    await send(socket, { op: 'refresh', id: 'd1' });
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledWith('key-d1'));

    await send(socket, { op: 'refresh', id: 'nope' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual(
      expect.objectContaining({ op: 'error', id: 'nope', code: 'bad-request' }),
    ));
    expect(refresh).toHaveBeenCalledTimes(1);
    socket.fire('close');
  });

  it('unsubscribe 与 close 都只停一次 dataset 句柄', async () => {
    const stop = vi.fn();
    const datasetHub = datasetHubOf(async () => ({ key: 'k', stop }));
    const channel = createHubStreamChannel({ hub: marketHubOf(vi.fn()), datasetHub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    await send(socket, { op: 'subscribe', id: 'd1', kind: 'dataset', dataset: 'x:y' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual({ op: 'subscribed', id: 'd1' }));
    await send(socket, { op: 'unsubscribe', id: 'd1' });
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    socket.close();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('socket 关闭时停掉 dataset 订阅', async () => {
    const stop = vi.fn();
    const datasetHub = datasetHubOf(async () => ({ key: 'k', stop }));
    const channel = createHubStreamChannel({ hub: marketHubOf(vi.fn()), datasetHub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    await send(socket, { op: 'subscribe', id: 'd1', kind: 'dataset', dataset: 'x:y' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual({ op: 'subscribed', id: 'd1' }));
    socket.close();
    await vi.waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
  });

  it('dataset hub 缺席时回 not-implemented，连接保持可用', async () => {
    const stop = vi.fn();
    const market = marketHubOf(vi.fn(async () => ({ key: 'm', stop })));
    const channel = createHubStreamChannel({ hub: market });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    await send(socket, { op: 'subscribe', id: 'd1', kind: 'dataset', dataset: 'x:y' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual(
      expect.objectContaining({ op: 'error', id: 'd1', code: 'not-implemented' }),
    ));
    expect(channel.stats().clients).toBe(1);

    // 同一条 socket 上的市场订阅不受影响。
    await send(socket, { op: 'subscribe', id: 'm1', venue: 'binance', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual({ op: 'subscribed', id: 'm1' }));
    socket.fire('close');
  });

  it('kind 缺省是 market：市场帧不带 kind，dataset hub 不被调用', async () => {
    const sinks: Array<Parameters<InvestHub['subscribe']>[2]> = [];
    const market = marketHubOf(vi.fn(async (_venue, _request, sink) => {
      sinks.push(sink);
      return { key: 'm', stop: () => {} };
    }));
    const datasetSubscribe = vi.fn<DatasetHub['subscribe']>();
    const channel = createHubStreamChannel({ hub: market, datasetHub: datasetHubOf(datasetSubscribe) });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    await send(socket, { op: 'subscribe', id: 'm1', venue: 'binance', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual({ op: 'subscribed', id: 'm1' }));
    await send(socket, { op: 'subscribe', id: 'm2', kind: 'market', venue: 'binance', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual({ op: 'subscribed', id: 'm2' }));

    expect(datasetSubscribe).not.toHaveBeenCalled();
    sinks[0]!.push({ payload: { n: 1 } });
    expect(parsed(socket)).toContainEqual({ op: 'frame', id: 'm1', payload: { n: 1 } });
    socket.fire('close');
  });

  it('dataset 帧沿用 bufferedAmount 高水位：超限时 push 返回 false 且不发帧', async () => {
    let sink: Parameters<DatasetHub['subscribe']>[3] | undefined;
    const datasetHub = datasetHubOf(async (_dataset, _params, _workspace, next) => {
      sink = next;
      return { key: 'k', stop: () => {} };
    });
    const channel = createHubStreamChannel({ hub: marketHubOf(vi.fn()), datasetHub });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    await send(socket, { op: 'subscribe', id: 'd1', kind: 'dataset', dataset: 'x:y' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual({ op: 'subscribed', id: 'd1' }));

    socket.bufferedAmount = (1 << 20) + 1;
    expect(sink!.push({ data: { n: 1 }, asOf: 1 })).toBe(false);
    expect(parsed(socket).some((one) => one['op'] === 'frame')).toBe(false);

    socket.bufferedAmount = 0;
    expect(sink!.push({ data: { n: 2 }, asOf: 2 })).toBe(true);
    expect(parsed(socket)).toContainEqual({ op: 'frame', id: 'd1', payload: { n: 2 }, asOf: 2 });
    socket.fire('close');
  });

  it('hub 拒绝 dataset 订阅时回 error 且不留订阅', async () => {
    const subscribe = vi.fn<DatasetHub['subscribe']>()
      .mockRejectedValueOnce(new FeedError('bad-args', '参数不对'))
      .mockRejectedValueOnce(new FeedError('not-covered', '没有注册 dataset'))
      .mockResolvedValueOnce({ key: 'k', stop: () => {} });
    const channel = createHubStreamChannel({ hub: marketHubOf(vi.fn()), datasetHub: datasetHubOf(subscribe) });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    await send(socket, { op: 'subscribe', id: 'd1', kind: 'dataset', dataset: 'x:y' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual(
      expect.objectContaining({ op: 'error', id: 'd1', code: 'bad-request' }),
    ));
    await send(socket, { op: 'subscribe', id: 'd1', kind: 'dataset', dataset: 'x:y' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual(
      expect.objectContaining({ op: 'error', id: 'd1', code: 'not-covered' }),
    ));
    // 上一次失败没在账上留下这个 id：同 id 可以重新订阅。
    await send(socket, { op: 'subscribe', id: 'd1', kind: 'dataset', dataset: 'x:y' });
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual({ op: 'subscribed', id: 'd1' }));
    expect(subscribe).toHaveBeenCalledTimes(3);
    socket.fire('close');
  });

  it('市场订阅用同名 id 覆盖时，dataset 句柄被就地停掉且只停一次', async () => {
    const workspaceGate = deferred<string | undefined>();
    const datasetStop = vi.fn();
    const marketStop = vi.fn();
    const datasetHub = datasetHubOf(async () => ({ key: 'd', stop: datasetStop }));
    const market = marketHubOf(vi.fn(async () => ({ key: 'm', stop: marketStop })));
    const channel = createHubStreamChannel({
      hub: market,
      datasetHub,
      workspaceOf: () => workspaceGate.promise,
    });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);

    socket.fire('message', frame({ op: 'hello', sessionId: 's1' }));
    // 市场订阅先卡在 workspace 上；dataset 订阅趁这段窗口同步登记同名 id。
    await send(socket, { op: 'subscribe', id: 'x', venue: 'binance', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars' });
    await send(socket, { op: 'subscribe', id: 'x', kind: 'dataset', dataset: 'x:y' });

    workspaceGate.resolve('/ws');
    await vi.waitFor(() => expect(datasetStop).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(parsed(socket)).toContainEqual({ op: 'subscribed', id: 'x' }));

    // 只该有市场那一条 ack；dataset 既没 ack 也没 error，socket 也没被关。
    expect(parsed(socket).filter((one) => one['op'] === 'subscribed' && one['id'] === 'x')).toHaveLength(1);
    expect(parsed(socket).some((one) => one['op'] === 'error')).toBe(false);
    expect(channel.stats().clients).toBe(1);
    expect(marketStop).not.toHaveBeenCalled();

    // 关闭时只剩市场那条在账上；dataset 句柄不会第二次被停。
    socket.fire('close');
    await vi.waitFor(() => expect(marketStop).toHaveBeenCalledTimes(1));
    expect(datasetStop).toHaveBeenCalledTimes(1);
  });
});
