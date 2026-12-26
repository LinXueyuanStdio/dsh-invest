/** 公网 TCP 只传字节，分帧与业务协议留在 provider。 */
import { lookup } from 'node:dns/promises';
import { connect, isIPv4, type Socket } from 'node:net';
import { once } from 'node:events';
import type { EgressPort } from '../../shared/invest/manifest.ts';
import { isPrivateHostname } from '../../shared/browser.ts';
import { openTcpTunnel, type ProxyEndpoint } from './proxy.ts';
import { createWebSocketOpener } from './ws.ts';
import type { FeedTransportOptions, FetchJson } from './index.ts';

/** 直连与 CONNECT 都只使用已校验的 IPv4，避免二次解析。 */
async function dial(host: string, port: number, proxy?: ProxyEndpoint): Promise<Socket> {
  const signal = AbortSignal.timeout(10_000);
  const { address } = await Promise.race([
    lookup(host, { family: 4 }),
    new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('TCP 地址解析超时')), { once: true });
    }),
  ]);
  if (!isIPv4(address) || isPrivateHostname(address)) throw new Error('TCP 只允许公网 IPv4 地址');
  if (proxy) return openTcpTunnel(proxy, address, port, signal);
  const socket = connect({ host: address, port });
  try {
    await once(socket, 'connect', { signal });
    return socket;
  } catch (error) {
    socket.destroy();
    throw error;
  }
}

/** 与 HTTP 共用工作区代理、主机配额及流量计量，TCP 以会话为单位。 */
export function createTcpOpener(
  proxy?: ProxyEndpoint,
  { hostGate, meter }: FeedTransportOptions = {},
): NonNullable<EgressPort['openTcp']> {
  return async (host, port) => {
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('TCP 端口必须在 1024–65535');
    if (!/^[a-z0-9.-]{1,253}$/i.test(host)) throw new Error('TCP 主机名无效');
    const authority = host + ':' + port;
    const url = 'tcp://' + authority;
    await hostGate?.acquire(url);
    let socket: Socket;
    try {
      socket = await dial(host, port, proxy);
    } catch (error) {
      hostGate?.fail(url, '上游连接失败');
      throw error;
    }

    const expire = () => socket.destroy(new Error('TCP 会话超时'));
    const deadline = setTimeout(expire, 60_000);
    deadline.unref();
    let requestBytes = 0;
    let responseBytes = 0;
    socket.once('close', hadError => {
      clearTimeout(deadline);
      const ok = !hadError && responseBytes > 0;
      if (ok) hostGate?.succeed(url);
      else hostGate?.fail(url, '连接中断');
      meter?.record({ host: authority, route: 'TCP', requestBytes, responseBytes, ok });
    });
    socket.setTimeout(10_000, expire);
    // 首次 receive 之前也可能断开。异步迭代器会在 next 时重抛连接错误。
    socket.on('error', () => {});
    const stream = socket[Symbol.asyncIterator]();
    return {
      send(bytes) {
        if (socket.destroyed) throw new Error('TCP 连接已关闭');
        requestBytes += bytes.byteLength;
        socket.write(bytes);
      },
      async receive() {
        const chunk = await stream.next();
        if (chunk.done) throw new Error('TCP 连接提前关闭');
        const bytes = chunk.value as Uint8Array;
        responseBytes += bytes.byteLength;
        return bytes;
      },
      close() { socket.destroy(); },
    };
  };
}

/** 由同一工作区的传输面提供代理配置，注入的假 fetch 不会意外打开真实连接。 */
export function egressPortOf(fetchJson: FetchJson): EgressPort {
  return {
    fetchJson, openWebSocket: createWebSocketOpener(),
    ...(fetchJson.openTcp ? { openTcp: fetchJson.openTcp } : {}),
  };
}
