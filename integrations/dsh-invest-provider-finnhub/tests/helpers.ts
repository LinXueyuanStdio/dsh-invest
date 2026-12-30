/** 测试夹具：假出站面与共用常量。 */

import type { DetailPorts, EgressPort } from 'dsh-invest';
import { createTokenGate } from '../src/host/gate.ts';

/** 2026-12-01T12:00:00Z（周二）。 */
export const NOW = Date.UTC(2026, 11, 1, 12);
export const DAY = 86_400_000;

/** 假出站面的一次调用。 */
export interface Call {
  readonly url: string;
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

/** 造一个记录调用、按回调应答的出站面。 */
export function portOf(
  respond: (call: Call) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>,
): { calls: Call[]; port: EgressPort } {
  const calls: Call[] = [];
  const port = {
    async fetchJson(url: string, init?: {
      method?: string;
      headers?: Readonly<Record<string, string>>;
      body?: string;
    }) {
      const call: Call = {
        url,
        ...(init?.method === undefined ? {} : { method: init.method }),
        ...(init?.headers === undefined ? {} : { headers: { ...init.headers } }),
        ...(init?.body === undefined ? {} : { body: init.body }),
      };
      calls.push(call);
      return await respond(call);
    },
  } as unknown as EgressPort;
  return { calls, port };
}

/** 只写启动环境的认证面。 */
export function envAuth(key: string | undefined): { environment: () => Record<string, string | undefined> } {
  return { environment: () => (key === undefined ? {} : { FINNHUB_API_KEY: key }) };
}

/**
 * 不限流的令牌闸：假时钟每次读数前进一秒，40 家交易所的目录聚合不会撞上
 * 闸门的每秒突发和在途上限，也不在用例里起真实定时器。
 */
export function openGate(): ReturnType<typeof createTokenGate> {
  let now = 0;
  return createTokenGate({
    limit: 1_000,
    windowMs: 60_000,
    now: () => (now += 1_000),
    waitMs: 0,
    maxActive: 1_000,
    maxPending: 1_000,
  });
}

/** 详情切面的端口：详情要 `now` / `warn`，不只一个 fetchJson。 */
export function detailPortsOf(
  respond: (call: Call) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>,
  now: () => number = () => NOW,
): { calls: Call[]; ports: DetailPorts } {
  const { calls, port } = portOf(respond);
  return {
    calls,
    ports: {
      fetchJson: (url, init) => port.fetchJson(url, init),
      now,
      warn: () => { /* 测试不收集诊断 */ },
    },
  };
}
