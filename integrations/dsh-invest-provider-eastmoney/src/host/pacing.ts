/**
 * 东财出站的按主机配额与封禁退避。
 *
 * 核心的 `OutboundGuard` 按 host+pathname 退避 2s→60s，治的是「同一个慢端点被
 * 5 秒一轮的图表反复重试」。东财的风控不是按端点记的，是按**主机 + IP**记的：
 * 越线后对端直接掐 socket（`Empty reply`），而且一台先红、另一台后红 —— 2026-11-27
 * 本机实测 21:32 起 `push2his` 全红、`push2` 到 22:xx 才跟着红，而 `datacenter-web`
 * 与 `push2ex` 一直是绿的。K 线、分时、目录是三个 pathname，却共用 push2his/push2
 * 这两份配额，按 pathname 分开退避在这里等于没有退避。
 *
 * 两条纪律：
 *  1. **配额按主机算**：突发上限对立「≤5 次/秒」，稳态速率对立「≤120 次/分钟」。
 *  2. **退避也按主机算，且要长到覆盖一次封禁**：10s 起翻倍、封顶 10 分钟。冷却期内
 *     请求**不发出**，直接给一句可读的 `rate-limited`，界面才会说「稍后重试」而不是
 *     每 5 秒再打一次已经掐线的对端。
 *
 * @module dsh-invest-provider-eastmoney/host/pacing
 */

import type { EgressPort } from 'dsh-invest';
import { FeedError } from './errors.ts';

/** 出站读取面里本模块只用到的那一部分。 */
export type OutboundPort = Pick<EgressPort, 'fetchJson'>;

/** `fetchJson` 的初始化参数（头字段只读）。 */
export type OutboundInit = Parameters<EgressPort['fetchJson']>[1];

/** `fetchJson` 的返回。 */
export type OutboundResponse = Awaited<ReturnType<EgressPort['fetchJson']>>;

/** 一台主机的配额与退避参数。 */
export interface PacingLimits {
  /** 一次可突发几枪。 */
  readonly burst: number;
  /** 稳态每秒几枪。 */
  readonly perSecond: number;
  /** 第一次失败后的冷却；再失败翻倍。 */
  readonly baseCooldownMs: number;
  /** 冷却上限。 */
  readonly maxCooldownMs: number;
}

/** 出厂限额：5 发/秒、120 发/分钟、退避 10s→10min。 */
export const PACING_LIMITS: PacingLimits = {
  burst: 5,
  perSecond: 2,
  baseCooldownMs: 10_000,
  maxCooldownMs: 600_000,
};

/** 注入的时钟与睡眠（测试用，不真等）。 */
export interface PacingDeps {
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}

/** 按主机的配额面。 */
export interface Pacer {
  /** 排队拿到一发配额；退避期内直接抛 `rate-limited`。 */
  acquire(url: string): Promise<void>;
  /** 这一枪通了：清掉失败计数与冷却。 */
  succeed(url: string): void;
  /** 这一枪是暂时性失败：累加并进入（更长的）冷却。 */
  fail(url: string): void;
  /** 诊断：这台主机还要冷却多久（毫秒）。 */
  cooling(url: string): number;
}

interface HostState {
  tokens: number;
  at: number;
  failures: number;
  retryAt: number;
}

/** 退避键就是主机：协议与会话一律不参与。 */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * 造一个按主机配额的闸门。
 * @param limits - 配额与退避参数。
 * @param deps - 时钟与睡眠。
 * @returns 配额面。
 */
export function createPacer(limits: PacingLimits = PACING_LIMITS, deps: PacingDeps = {}): Pacer {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number): Promise<void> => new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  }));
  // 速率非正/非有限 = 不成闸（测试与诊断用），不是「每秒 0 发」的死锁。
  const unfettered = !Number.isFinite(limits.perSecond) || limits.perSecond <= 0;
  const states = new Map<string, HostState>();
  const stateOf = (host: string): HostState => {
    const existing = states.get(host);
    if (existing !== undefined) return existing;
    const created: HostState = { tokens: limits.burst, at: now(), failures: 0, retryAt: 0 };
    states.set(host, created);
    return created;
  };

  return {
    async acquire(url) {
      if (unfettered) return;
      const host = hostOf(url);
      const state = stateOf(host);
      for (;;) {
        const at = now();
        const left = state.retryAt - at;
        if (left > 0) {
          const seconds = Math.max(1, Math.ceil(left / 1000));
          throw new FeedError(
            'rate-limited',
            `东方财富接口正在退避（${host} 疑似限流/风控），约 ${seconds} 秒后自动重试。`,
          );
        }
        state.tokens = Math.min(limits.burst, state.tokens + ((at - state.at) * limits.perSecond) / 1000);
        state.at = at;
        if (state.tokens >= 1) {
          state.tokens -= 1;
          return;
        }
        await sleep(Math.max(1, Math.ceil(((1 - state.tokens) / limits.perSecond) * 1000)));
      }
    },
    succeed(url) {
      const state = states.get(hostOf(url));
      if (state === undefined) return;
      state.failures = 0;
      state.retryAt = 0;
    },
    fail(url) {
      const state = stateOf(hostOf(url));
      state.failures += 1;
      const ttl = Math.min(limits.maxCooldownMs, limits.baseCooldownMs * 2 ** (state.failures - 1));
      state.retryAt = now() + ttl;
    },
    cooling(url) {
      return Math.max(0, (states.get(hostOf(url))?.retryAt ?? 0) - now());
    },
  };
}

/** 进程内那一份：所有切面共用，否则按切面各记一份等于没记。 */
let singleton = createPacer();

/** 当前那一份配额面。 */
export function pacing(): Pacer {
  return singleton;
}

/** 换一套限额并清空状态（测试与诊断用）。 */
export function configurePacing(limits: Partial<PacingLimits>): void {
  singleton = createPacer({ ...PACING_LIMITS, ...limits });
}

/** 回到出厂限额并清空状态。 */
export function resetPacing(): void {
  singleton = createPacer();
}

/**
 * 过一层配额与退避再发。
 * @param url - 完整 URL（只取主机）。
 * @param call - 真正的出站调用。
 * @returns 与 `call` 相同。
 */
async function paced<T extends { readonly status: number }>(url: string, call: () => Promise<T>): Promise<T> {
  const pacer = singleton;
  await pacer.acquire(url);
  let response: T;
  try {
    response = await call();
  } catch (error) {
    if (isTransportFailure(error)) pacer.fail(url);
    throw error;
  }
  // 429 是上游明说「别来了」，5xx 是它自己坏了：两者都进冷却。
  if (response.status === 429 || response.status >= 500) pacer.fail(url);
  else pacer.succeed(url);
  return response;
}

/**
 * 带配额地读一次 JSON。
 * @param port - 出站面。
 * @param url - 完整 URL。
 * @param init - 头字段/方法。
 * @returns 与 `port.fetchJson` 相同。
 */
export function pacedFetchJson(
  port: OutboundPort,
  url: string,
  init?: OutboundInit,
): Promise<OutboundResponse> {
  return paced(url, () => port.fetchJson(url, init));
}

/**
 * 给一个出站函数套上配额。
 *
 * 目录、湖驱动、轮询切面把 `fetchJson` 当参数往下传（形状还各不相同），在那里逐处
 * 调 {@link pacedFetchJson} 会漏一处就漏一条路；套一次更稳。
 * @param fetchJson - 未设防的出站函数。
 * @returns 同形的出站函数。
 */
export function pacedFetch<Init, Response extends { readonly status: number }>(
  fetchJson: (url: string, init?: Init) => Promise<Response>,
): (url: string, init?: Init) => Promise<Response> {
  return (url, init) => paced(url, () => fetchJson(url, init));
}

/**
 * 这个失败是不是「配额/退避」这条路上的。
 *
 * 调用方（`getJson` 之类）自己会包一层 `upstream-error`，退避期的拒绝不能被包掉：
 * 包掉之后界面就会把它当成网络错误一直重试，正好绕过退避。
 * @param error - 捕获的异常。
 * @returns 是退避拒绝时给 `rate-limited`。
 */
export function classifyPacing(error: unknown): 'rate-limited' | undefined {
  return error instanceof FeedError && error.code === 'rate-limited' ? 'rate-limited' : undefined;
}

/** 网络层失败的印记（核心的文案 + 各种 errno）。 */
const TRANSPORT_FAILURE = /上游连接失败|fetch failed|UND_ERR_|ECONNRESET|ECONNREFUSED|ECONNABORTED|EPIPE|socket hang up/i;

/** 超时与取消不算封禁：链路慢不等于对端在拒我们。 */
function isTransportFailure(error: unknown): boolean {
  if (error instanceof FeedError) return error.transport;
  return error instanceof Error && TRANSPORT_FAILURE.test(error.message);
}
