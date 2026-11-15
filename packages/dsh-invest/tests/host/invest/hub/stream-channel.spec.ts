import { describe, expect, it, vi } from 'vitest';
import { createHubStreamChannel } from '../../../../src/host/invest/hub/stream-channel.ts';
import { createInvestHub } from '../../../../src/host/invest/hub/index.ts';
import type { InvestHub } from '../../../../src/host/invest/hub/index.ts';
import type { ChannelSocket } from '../../../../src/host/channel/server.ts';
import { streamTopicKey } from '../../../../src/shared/invest/stream.ts';
import type { StreamRequest } from '../../../../src/shared/invest/stream.ts';

/** 记录发出的文本，测试手动触发消息/关闭。 */
function fakeSocket() {
  const sent: string[] = [];
  const handlers = new Map<string, (value?: unknown) => void>();
  return {
    sent,
    on(event: string, listener: (value?: unknown) => void) { handlers.set(event, listener); },
    send(data: string) { sent.push(data); },
    close() { handlers.get('close')?.(); },
    fire(event: string, value?: unknown) { handlers.get(event)?.(value); },
  };
}

const frame = (value: unknown) => JSON.stringify(value);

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
});
