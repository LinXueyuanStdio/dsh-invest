/**
 * WS 载体：有宿主 Connection 时用它的 `openWebSocket`（桌面端的真实 origin 与
 * 认证由 harness 决定），没有时退回自己按 streamBaseUrl 拼的 URL。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { carrierSocketImpl, installWsCarrier } from '../../src/client/ws-carrier.ts';

function fakeSocket(): {
  addEventListener: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
} {
  return { addEventListener: vi.fn(), send: vi.fn(), close: vi.fn() };
}

afterEach(() => {
  installWsCarrier(undefined);
  delete (globalThis as { WebSocket?: unknown }).WebSocket;
});

describe('ws carrier', () => {
  it('载体在位时构造 socket 走 openWebSocket，路径由调用点决定', () => {
    const socket = fakeSocket();
    const open = vi.fn(() => socket);
    installWsCarrier({ open });
    const Impl = carrierSocketImpl('/dsh-invest/stream');
    const made = new Impl('ws://app/dsh-invest/stream');
    expect(open).toHaveBeenCalledWith('/dsh-invest/stream');
    made.send('{"t":1}');
    expect(socket.send).toHaveBeenCalledWith('{"t":1}');
    made.close(1000, 'done');
    expect(socket.close).toHaveBeenCalledWith(1000, 'done');
  });

  it('没有载体时用传入的 url 建原生 WebSocket', () => {
    const urls: string[] = [];
    class FakeSocket {
      constructor(url: string) { urls.push(url); }
      addEventListener(): void { /* noop */ }
      send(): void { /* noop */ }
      close(): void { /* noop */ }
    }
    (globalThis as { WebSocket?: unknown }).WebSocket = FakeSocket;
    const Impl = carrierSocketImpl('/dsh-invest/ws');
    new Impl('ws://127.0.0.1:50144/dsh-invest/ws');
    expect(urls).toEqual(['ws://127.0.0.1:50144/dsh-invest/ws']);
  });

  it('载体开 socket 抛错时退回原生实现，下一次重连还会再试载体', () => {
    const urls: string[] = [];
    class FakeSocket {
      constructor(url: string) { urls.push(url); }
      addEventListener(): void { /* noop */ }
      send(): void { /* noop */ }
      close(): void { /* noop */ }
    }
    (globalThis as { WebSocket?: unknown }).WebSocket = FakeSocket;
    const open = vi.fn(() => { throw new Error('connection not ready'); });
    installWsCarrier({ open });
    const Impl = carrierSocketImpl('/dsh-invest/ws');
    new Impl('ws://127.0.0.1:50144/dsh-invest/ws');
    expect(open).toHaveBeenCalledTimes(1);
    expect(urls).toEqual(['ws://127.0.0.1:50144/dsh-invest/ws']);
  });

  it('撤销只摘掉自己装的那一个', () => {
    const first = { open: vi.fn(() => fakeSocket()) };
    const second = { open: vi.fn(() => fakeSocket()) };
    const disposeFirst = installWsCarrier(first);
    installWsCarrier(second);
    disposeFirst();
    const Impl = carrierSocketImpl('/dsh-invest/ws');
    new Impl('ws://x/dsh-invest/ws');
    expect(second.open).toHaveBeenCalledTimes(1);
  });
});
