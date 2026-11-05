/**
 * 丢一条 WebSocket:该关的关,该吞的吞。
 *
 * 单独成文件的原因:`live.ts`(一条订阅一条 socket)与 `pool.ts`(一条连接多条频道)
 * 都要做同一件事,而这段理由一旦抄成两份,下一次改 `ws` 行为时只会改到一份。
 *
 * 为什么不能把 `onerror` 置空再 close:`ws` 在 CONNECTING 上 close() 走
 * abortHandshake,把 "closed before the connection was established" 排到**下一次**
 * nextTick 的 'error' 事件里。close() 外面的 try/catch 抓不到这个异步错误;而没有
 * 'error' 监听器时 EventEmitter 会直接把它抛成未捕获异常,桌面宿主据此判定致命并
 * 退出整个 DSH Host(窗口随即断连)。所以留一个空监听器接住它,而不是置空。
 *
 * @module dsh-invest/host/feed/socket
 */

import type { LiveSocket } from './live.ts';

/** 丢掉一条 socket:关掉它,并保证关闭过程中的异步错误不会变成未捕获异常。 */
export function discardSocket(socket: LiveSocket): void {
  socket.onopen = null;
  socket.onmessage = null;
  socket.onerror = () => {};
  socket.onclose = null;
  try {
    socket.close();
  } catch {
    // 已经关掉的 socket 再 close 会抛;这里只关心它不再回调。
  }
}
