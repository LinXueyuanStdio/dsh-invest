/**
 * 共享的令牌闸：30 次/分（Hobbyist 档）+ 429 后的冷却。
 *
 * 四个 dataset 共用一个 Key 的配额，所以闸只有一份。窗口内超出时最多等 `waitMs`；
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
  /** 取一个配额；取不到（要等太久 / 在冷却期）抛 `rate-limited`。 */
  take(): Promise<void>;
  /** 收到 429 后进入冷却；缺省 `COINGLASS_COOLDOWN_MS`。 */
  coolDown(ms?: number): void;
}

/** 令牌闸的参数（测试注入时钟与休眠）。 */
export interface RateGateOptions {
  readonly limit: number;
  readonly windowMs: number;
  readonly waitMs?: number;
  readonly cooldownMs?: number;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}

/**
 * 造一个滑动窗口令牌闸。
 * @param options - 限额、窗口与可注入的时钟。
 * @returns 令牌闸。
 */
export function createRateGate(options: RateGateOptions): RateGate {
  const now = options.now ?? (() => Date.now());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  const waitMs = options.waitMs ?? COINGLASS_GATE_WAIT_MS;
  const cooldownMs = options.cooldownMs ?? COINGLASS_COOLDOWN_MS;
  const calls: number[] = [];
  let blockedUntil = 0;

  return {
    async take() {
      for (;;) {
        const at = now();
        if (at < blockedUntil) {
          throw new CoinglassError('rate-limited', 'CoinGlass 处于限流冷却期，请稍后再读。');
        }
        while (calls.length > 0 && at - calls[0]! >= options.windowMs) calls.shift();
        if (calls.length < options.limit) {
          calls.push(at);
          return;
        }
        const wait = calls[0]! + options.windowMs - at;
        if (wait > waitMs) {
          throw new CoinglassError(
            'rate-limited',
            `CoinGlass 每分钟最多 ${options.limit} 次请求，配额已用完，请稍后再读。`,
          );
        }
        await sleep(Math.max(1, wait));
      }
    },
    coolDown(ms = cooldownMs) {
      blockedUntil = Math.max(blockedUntil, now() + ms);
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
