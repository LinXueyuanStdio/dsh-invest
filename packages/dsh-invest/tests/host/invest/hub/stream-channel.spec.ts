import { describe, expect, it, vi } from 'vitest';
import { createHubStreamChannel } from '../../../../src/host/invest/hub/stream-channel.ts';
import type { InvestHub } from '../../../../src/host/invest/hub/index.ts';
import type { ChannelSocket } from '../../../../src/host/channel/server.ts';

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

  it('旧 venue id 在入口归一并补市场身份；不把别名当第二身份', async () => {
    const seen: { venue: string; series: { family: string; symbol: string; contract?: unknown } }[] = [];
    const hub = {
      subscribe: vi.fn(async (venue: string, request: { series: { family: string; symbol: string; contract?: unknown } }) => {
        seen.push({ venue, series: request.series });
        return { key: 'k', stop: vi.fn() };
      }),
    } as unknown as InvestHub;
    const channel = createHubStreamChannel({
      hub,
      aliases: () => ({ old: { venue: 'binance', market: 'linear-usdt', symbolSuffix: '.P' } }),
    });
    const socket = fakeSocket();
    channel.attach(socket as unknown as ChannelSocket);
    socket.fire('message', frame({ op: 'subscribe', id: 'a', venue: 'OLD', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m', channel: 'bars' }));
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0]).toMatchObject({
      venue: 'binance',
      series: { family: 'perp', symbol: 'BTCUSDT.P', contract: { margin: 'linear', settle: 'USDT' } },
    });
    socket.fire('close');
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
