/**
 * 共享的令牌闸：30 次/分（Hobbyist 档）+ 429 后的冷却。
 *
 * 所有 dataset 共用一个 Key 的配额，所以闸只有一份。窗口内超出时最多等 `waitMs`；
 * 等到仍不够或处于冷却期就报 `rate-limited`，让界面显示可重试的失败说明。
 *
 * @module dsh-invest-provider-coinglass/host/gate
 */

import { CoinglassError } from './errors.ts';

/** 最低档 Hobbyist 的每分钟请求数。 */
export const COINGLASS_RATE_LIMIT = 30;

/** 令牌闸的窗口。 */
export const COINGLASS_RATE_WINDOW_MS = 60_000;

/** 一次读在闸前最多等多久。 */
export const COINGLASS_GATE_WAIT_MS = 2_000;

/** 收到 429 后的冷却时长。 */
export const COINGLASS_COOLDOWN_MS = 60_000;

/** 令牌闸。 */
export interface RateGate {
  /** 取一个配额并返回完成后要调用的释放函数；取不到（要等太久 / 在冷却期）抛 `rate-limited`。 */
  take(signal?: AbortSignal): Promise<() => void>;
  /** 收到 429 后进入冷却；缺省 `COINGLASS_COOLDOWN_MS`。 */
  coolDown(ms?: number): void;
}

/** 令牌闸的参数（测试注入时钟）。 */
export interface RateGateOptions {
  readonly limit: number;
  readonly windowMs: number;
  readonly waitMs?: number;
  readonly cooldownMs?: number;
  readonly maxConcurrent?: number;
  readonly maxQueued?: number;
  readonly now?: () => number;
}

/**
 * 造一个滑动窗口令牌闸。
 * @param options - 限额、窗口与可注入的时钟。
 * @returns 令牌闸。
 */
export function createRateGate(options: RateGateOptions): RateGate {
  const now = options.now ?? (() => Date.now());
  const maxConcurrent = options.maxConcurrent ?? 4;
  const maxQueued = options.maxQueued ?? 16;
  const waitMs = options.waitMs ?? COINGLASS_GATE_WAIT_MS;
  const cooldownMs = options.cooldownMs ?? COINGLASS_COOLDOWN_MS;
  const calls: number[] = [];
  let blockedUntil = 0;

  let active = 0;
  const waiting = new Set<() => void>();
  const limited = () => new CoinglassError('rate-limited', 'CoinGlass 暂无限流额度，请稍后再读。');
  const release = () => {
    active--;
    waiting.values().next().value?.();
  };

  return {
    async take(signal) {
      const deadline = now() + waitMs;
      for (;;) {
        signal?.throwIfAborted();
        const at = now();
        if (at < blockedUntil || at > deadline) throw limited();
        while (calls.length > 0 && at - calls[0]! >= options.windowMs) calls.shift();
        const delay = calls.length < options.limit ? 0 : calls[0]! + options.windowMs - at;
        if (!delay && active < maxConcurrent) {
          calls.push(at);
          active++;
          return release;
        }
        if (at >= deadline || at + delay > deadline || waiting.size >= maxQueued) throw limited();
        await new Promise<void>((resolve) => {
          const wake = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', wake);
            waiting.delete(wake);
            resolve();
          };
          const timer = setTimeout(wake, delay || deadline - at);
          waiting.add(wake);
          signal?.addEventListener('abort', wake, { once: true });
        });
      }
    },
    coolDown(ms = cooldownMs) {
      blockedUntil = Math.max(blockedUntil, now() + ms);
      for (const wake of waiting) wake();
    },
  };
}

/**
 * CoinGlass 的默认闸：Hobbyist 的 30 次/分。
 * @returns 令牌闸。
 */
export function createCoinglassGate(): RateGate {
  return createRateGate({
    limit: COINGLASS_RATE_LIMIT,
    windowMs: COINGLASS_RATE_WINDOW_MS,
    waitMs: COINGLASS_GATE_WAIT_MS,
    cooldownMs: COINGLASS_COOLDOWN_MS,
  });
}
