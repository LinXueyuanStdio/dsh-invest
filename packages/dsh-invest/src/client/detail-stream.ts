/**
 * 浏览器侧的详情推送连接：一条 WS，多路复用多个 section 订阅。
 *
 * 面板不再自己 setInterval；连接断开时按退避重连，并把当前订阅集重发一遍。
 * 首屏仍由 HTTP 读负责，这里只接收订阅后的后续快照。连接不上时上层保留 HTTP
 * 首屏，不会永远转圈。
 *
 * @module dsh-invest/client/detail-stream
 */

import { DETAIL_STREAM_PATH, parseDetailHostFrame } from '../shared/detail-stream.ts';
import type { DetailResponse, DetailSection } from '../shared/detail.ts';
import { getSessionId } from './session.ts';
import { wsUrlOf } from './ws-url.ts';
import { carrierSocketImpl } from './ws-carrier.ts';
import { muxDetailPort } from './mux/port.ts';

/** 浏览器 WebSocket 的最小面（测试注入替身）。 */
export interface DetailSocketLike {
  addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (event: any) => void): void;
  send(data: string): void;
  close(): void;
}

/** 一条订阅。 */
export interface DetailStreamQuery {
  readonly venue: string;
  readonly ticker: string;
  readonly section: DetailSection;
  readonly locale: 'zh' | 'en';
}

/** 客户端推送面。 */
export interface DetailStream {
  subscribe(
    query: DetailStreamQuery,
    onSnapshot: (response: DetailResponse<unknown>) => void,
    onError?: (code: string, message: string) => void,
  ): () => void;
  onStatus(callback: (connected: boolean) => void): () => void;
  readonly connected: boolean;
  dispose(): void;
}

/** 构造选项。 */
export interface DetailStreamOptions {
  readonly url: () => string;
  readonly WebSocketImpl?: new (url: string) => DetailSocketLike;
  readonly reconnect?: { baseMs?: number; maxMs?: number; jitter?: number };
}

/** 内部订阅。 */
interface Sub {
  readonly query: DetailStreamQuery;
  readonly onSnapshot: (response: DetailResponse<unknown>) => void;
  readonly onError: ((code: string, message: string) => void) | undefined;
}

let lastId = 0;

/** 造一条详情推送连接。 */
export function createDetailStream(options: DetailStreamOptions): DetailStream {
  const baseMs = options.reconnect?.baseMs ?? 500;
  const maxMs = options.reconnect?.maxMs ?? 30_000;
  const jitter = options.reconnect?.jitter ?? 0.2;
  const Impl = options.WebSocketImpl
    ?? (globalThis as { WebSocket?: new (url: string) => DetailSocketLike }).WebSocket;

  const subs = new Map<string, Sub>();
  const statusListeners = new Set<(connected: boolean) => void>();
  let socket: DetailSocketLike | undefined;
  let opened = false;
  let disposed = false;
  let attempts = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const notify = (): void => { for (const listener of [...statusListeners]) listener(opened); };

  const scheduleReconnect = (): void => {
    if (disposed || timer !== undefined || Impl === undefined) return;
    const delay = Math.min(maxMs, baseMs * 2 ** attempts) * (1 + (Math.random() * 2 - 1) * jitter);
    attempts += 1;
    timer = setTimeout(() => { timer = undefined; connect(); }, delay);
  };

  const sendFrame = (frame: unknown): void => {
    if (!opened || socket === undefined) return;
    try { socket.send(JSON.stringify(frame)); } catch { /* close 会收口 */ }
  };

  const connect = (): void => {
    if (disposed || socket !== undefined || Impl === undefined) return;
    const url = options.url();
    if (url === '') return;
    let next: DetailSocketLike;
    try { next = new Impl(url); } catch { scheduleReconnect(); return; }
    socket = next;
    next.addEventListener('open', () => {
      if (disposed || socket !== next) return;
      opened = true;
      attempts = 0;
      notify();
      const sessionId = getSessionId();
      sendFrame(sessionId === undefined ? { topic: 'hello' } : { topic: 'hello', sessionId });
      for (const [id, sub] of subs) sendFrame({ topic: 'subscribe', id, ...sub.query });
    });
    next.addEventListener('message', (event) => {
      if (disposed || socket !== next) return;
      const frame = parseDetailHostFrame(event?.data);
      if (frame === undefined) return;
      const sub = subs.get(frame.id);
      if (sub === undefined) return;
      if (frame.topic === 'snapshot') { sub.onSnapshot(frame.response); return; }
      if (frame.topic === 'error') sub.onError?.(frame.code, frame.message);
    });
    const drop = (): void => {
      if (socket !== next) return;
      socket = undefined;
      opened = false;
      notify();
      scheduleReconnect();
    };
    next.addEventListener('close', drop);
    next.addEventListener('error', drop);
  };

  const closeSocket = (): void => {
    const current = socket;
    socket = undefined;
    opened = false;
    if (current === undefined) return;
    try { current.close(); } catch { /* 已关闭 */ }
  };

  return {
    subscribe(query, onSnapshot, onError) {
      const id = `d${++lastId}`;
      subs.set(id, { query, onSnapshot, onError });
      if (socket === undefined) connect();
      else if (opened) sendFrame({ topic: 'subscribe', id, ...query });
      return () => {
        if (!subs.delete(id)) return;
        sendFrame({ topic: 'unsubscribe', id });
      };
    },
    onStatus(callback) {
      statusListeners.add(callback);
      callback(opened);
      return () => { statusListeners.delete(callback); };
    },
    get connected() { return opened; },
    dispose() {
      if (disposed) return;
      disposed = true;
      subs.clear();
      statusListeners.clear();
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      closeSocket();
    },
  };
}

/** 默认端点：同源 `ws(s)://<host>/dsh-invest/detail/ws`（桌面端走 carrier 注入的 origin）。 */
export function detailStreamUrl(): string {
  return wsUrlOf(DETAIL_STREAM_PATH);
}

let shared: DetailStream | undefined;

/** 页面级单例。 */
export function sharedDetailStream(): DetailStream {
  // 有 mux 端口就走在它上面（一条页面 socket）；否则回退旧的 /detail/ws。
  const port = muxDetailPort();
  if (port !== undefined) return port;
  if (shared === undefined) {
    shared = createDetailStream({
      url: detailStreamUrl,
      // 与动作通道/行情 Hub 同一条规则:有 Connection 载体就交给它。
      WebSocketImpl: carrierSocketImpl(DETAIL_STREAM_PATH),
    });
  }
  return shared;
}

/** 丢掉单例（测试用）。 */
export function resetSharedDetailStream(): void {
  shared?.dispose();
  shared = undefined;
}
