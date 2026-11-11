/**
 * 带代理的 WebSocket 打开器。
 *
 * 单独成模块是为了能被集成测试直接覆盖：Hub 与旧 `/market` 都走它，只有把
 * 「wss 目标 + HTTP 代理是否真的发出 CONNECT」钉在测试里，才不会在真实宿主里
 * 静默直连。
 *
 * @module dsh-invest/host/feed/proxy-socket
 */

import { WebSocket } from 'ws';
import type { LiveSocket } from './live.ts';
import { createWebSocketAgent, parseProxyUrl } from './proxy.ts';
import type { ProxySettings } from '../../shared/settings.ts';

/**
 * 打开一条 WebSocket；代理只支持 `http://` 的 CONNECT。
 * @param url - `ws:` / `wss:` 目标。
 * @param proxy - 代理设置。
 * @param warn - 代理地址不可用时的告警（只由调用方决定是否只报一次）。
 * @returns 已开始握手的 socket。
 */
export function openProxiedSocket(
  url: string,
  proxy: ProxySettings,
  warn: (message: string) => void,
): LiveSocket {
  if (!proxy.enabled) return new WebSocket(url) as unknown as LiveSocket;
  const endpoint = parseProxyUrl(proxy.url);
  if (endpoint === undefined) {
    warn(`代理地址不可用(只支持 http://),WebSocket 已回退直连:${proxy.url}`);
    return new WebSocket(url) as unknown as LiveSocket;
  }
  return new WebSocket(url, {
    agent: createWebSocketAgent(endpoint, url.startsWith('wss:')),
  }) as unknown as LiveSocket;
}
