import { describe, expect, test, vi } from 'vitest';
import { createDetailStream, type DetailSocketLike } from '../../src/client/detail-stream.ts';
import type { DetailResponse } from '../../src/shared/detail.ts';

class FakeSocket implements DetailSocketLike {
  static last: FakeSocket | undefined;
  readonly sent: string[] = [];
  private readonly listeners = new Map<string, Array<(event: unknown) => void>>();
  constructor(readonly url: string) { FakeSocket.last = this; }
  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (event: any) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
  send(data: string): void { this.sent.push(data); }
  close(): void { this.emit('close', {}); }
  emit(type: string, event: unknown): void { for (const listener of this.listeners.get(type) ?? []) listener(event); }
}

function snapshot(): DetailResponse<unknown> {
  return {
    ok: true,
    section: 'news',
    source: { id: 'coindesk:news', label: { zh: 'CoinDesk', en: 'CoinDesk' } },
    asOf: 1,
    fetchedAt: 2,
    data: { items: [] },
  };
}

describe('detail stream client', () => {
  test('open 后发 hello + subscribe；收到 snapshot 回调；退订发帧', () => {
    const stream = createDetailStream({ url: () => 'ws://x/detail', WebSocketImpl: FakeSocket });
    const onSnapshot = vi.fn();
    const unsubscribe = stream.subscribe(
      { venue: 'binance', ticker: 'BTCUSDT', section: 'news', locale: 'zh' },
      onSnapshot,
    );
    const socket = FakeSocket.last!;
    expect(socket.url).toBe('ws://x/detail');
    socket.emit('open', {});
    const sent = socket.sent.map((one) => JSON.parse(one) as Record<string, unknown>);
    expect(sent.some((one) => one['topic'] === 'hello')).toBe(true);
    expect(sent.some((one) => one['topic'] === 'subscribe' && one['section'] === 'news')).toBe(true);
    const id = sent.find((one) => one['topic'] === 'subscribe')!['id'] as string;
    socket.emit('message', { data: JSON.stringify({ topic: 'snapshot', id, response: snapshot() }) });
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(socket.sent.map((one) => JSON.parse(one) as Record<string, unknown>).some((one) => one['topic'] === 'unsubscribe')).toBe(true);
    stream.dispose();
  });
});
