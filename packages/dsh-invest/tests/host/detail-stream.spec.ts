import { afterEach, describe, expect, test, vi } from 'vitest';
import { createDetailStreams } from '../../src/host/detail/stream.ts';
import type { ChannelSocket } from '../../src/host/channel/server.ts';
import type { DetailResponse } from '../../src/shared/detail.ts';

function response(id: string): DetailResponse<unknown> {
  return {
    ok: true,
    section: 'news',
    source: { id, label: { zh: id, en: id } },
    asOf: 1,
    fetchedAt: 1,
    data: { items: [] },
  };
}

function socket() {
  const sent: string[] = [];
  const handlers = new Map<string, (value?: unknown) => void>();
  const shape: ChannelSocket = {
    send(data) { sent.push(data); },
    close() { handlers.get('close')?.(); },
    on(event, listener) { handlers.set(event, listener as (value?: unknown) => void); },
  };
  return {
    shape,
    sent,
    receive(frame: unknown) { handlers.get('message')?.(JSON.stringify(frame)); },
    close() { handlers.get('close')?.(); },
  };
}

const frames = (sent: string[]) => sent.map((one) => JSON.parse(one) as Record<string, unknown>);

async function settle(): Promise<void> {
  for (let index = 0; index < 12; index += 1) await Promise.resolve();
}

afterEach(() => { vi.useRealTimers(); });

describe('detail stream', () => {
  test('订阅后先 ack；轮询把快照推回；多个客户端共用一个 key', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async () => response('a:news'));
    const streams = createDetailStreams({ read, resolveRoot: async () => '/ws', pollMs: { news: 1_000 } });
    const a = socket();
    const b = socket();
    streams.attach(a.shape);
    streams.attach(b.shape);
    a.receive({ topic: 'hello', sessionId: 's1' });
    b.receive({ topic: 'hello', sessionId: 's1' });
    a.receive({ topic: 'subscribe', id: 'x', venue: 'binance', ticker: 'BTCUSDT', section: 'news', locale: 'zh' });
    b.receive({ topic: 'subscribe', id: 'y', venue: 'binance', ticker: 'BTCUSDT', section: 'news', locale: 'zh' });
    await settle();

    expect(frames(a.sent).some((one) => one['topic'] === 'subscribed' && one['intervalMs'] === 1_000)).toBe(true);
    expect(frames(b.sent).some((one) => one['topic'] === 'subscribed')).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(frames(a.sent).filter((one) => one['topic'] === 'snapshot')).toHaveLength(1);
    expect(frames(b.sent).filter((one) => one['topic'] === 'snapshot')).toHaveLength(1);
    expect(streams.stats()).toEqual({ clients: 2, subscriptions: 1 });

    a.receive({ topic: 'unsubscribe', id: 'x' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledTimes(2);
    b.close();
    expect(streams.stats()).toEqual({ clients: 1, subscriptions: 0 });
    streams.stop();
  });

  test('provider 有 live 时走推送模式，不发轮询', async () => {
    vi.useFakeTimers();
    let emit: ((result: { readonly ok: true; readonly data: unknown; readonly asOf: number }) => void) | undefined;
    const close = vi.fn();
    const read = vi.fn(async () => response('a:news'));
    const streams = createDetailStreams({
      read,
      live: async (_section, _query, _hints, onResult) => {
        emit = onResult as typeof emit;
        return { close, source: { id: 'binance:market', label: { zh: 'Binance', en: 'Binance' } } };
      },
      resolveRoot: async () => '/ws',
      pollMs: { news: 1_000 },
    });
    const a = socket();
    streams.attach(a.shape);
    a.receive({ topic: 'subscribe', id: 'x', venue: 'binance', ticker: 'BTCUSDT', section: 'news', locale: 'zh' });
    await settle();
    const subscribed = frames(a.sent).find((one) => one['topic'] === 'subscribed');
    expect(subscribed?.['mode']).toBe('stream');
    expect(subscribed?.['intervalMs']).toBe(0);
    emit?.({ ok: true, data: { items: [] }, asOf: 1 });
    const snapshot = frames(a.sent).find((one) => one['topic'] === 'snapshot');
    expect((snapshot?.['response'] as { source?: { id?: string } }).source?.id).toBe('binance:market');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(read).not.toHaveBeenCalled();
    a.close();
    expect(close).toHaveBeenCalled();
    streams.stop();
  });

  test('读取失败推 snapshot 失败信封，不断连接', async () => {
    vi.useFakeTimers();
    const read = vi.fn(async (): Promise<DetailResponse<unknown>> => ({
      ok: false,
      code: 'upstream-error',
      message: 'boom',
      retryable: true,
    }));
    const streams = createDetailStreams({ read, resolveRoot: async () => '/ws', pollMs: { news: 1_000 } });
    const a = socket();
    streams.attach(a.shape);
    a.receive({ topic: 'subscribe', id: 'x', venue: 'binance', ticker: 'BTCUSDT', section: 'news', locale: 'zh' });
    await settle();
    await vi.advanceTimersByTimeAsync(1_000);
    const snapshot = frames(a.sent).find((one) => one['topic'] === 'snapshot');
    expect((snapshot?.['response'] as { ok?: boolean }).ok).toBe(false);
    streams.stop();
  });
});
