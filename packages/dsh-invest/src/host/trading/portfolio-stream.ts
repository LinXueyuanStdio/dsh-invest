/**
 * 组合视图的宿主订阅：首帧立刻读一次，之后按 `refreshSec` 周期重读。
 *
 * 为什么不是「有变更才读」：持仓估值用的是场地的标记价，价格自己会动，而价格
 * 变化不产生任何写入事件。只挂在 `fill/fill` 上，页面的现价、未实现盈亏与权益
 * 就会停在上一次成交的时刻。周期重读把行情变化一并带出来。
 *
 * 上游是 `runtime.portfolioViews()`（成交重放 + 账户快照）。
 *
 * @module dsh-invest/host/trading/portfolio-stream
 */

import type { PortfolioView } from '../../shared/trading/portfolio.ts';

/** 一次组合快照（与 HTTP `/trading/portfolios` 的响应同形）。 */
export interface PortfolioSnapshot {
  readonly portfolios: readonly PortfolioView[];
  readonly failures: readonly { readonly id: string; readonly message: string }[];
}

/** 构造参数。 */
export interface PortfolioStreamOptions {
  readonly read: () => Promise<PortfolioSnapshot>;
  /** 重读周期（秒），也是两次推送之间的最小间隔。 */
  readonly refreshSec: number;
  readonly emit: (frame: PortfolioSnapshot, meta: { readonly asOf: number }) => void;
  readonly status?: (state: 'live' | 'retrying' | 'down') => void;
  readonly error: (code: string, message: string) => void;
  readonly schedule: (fn: () => void, ms: number) => () => void;
  readonly now?: () => number;
}

/** 订阅句柄。 */
export interface PortfolioSubscription {
  stop(): void;
  /** 立即重算一次（手动刷新）。 */
  refresh(): void;
  readonly mode: 'stream';
  readonly intervalMs: number;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 造一条组合订阅。
 * @param options - 读面、变更信号、周期与回调。
 * @returns 句柄；`stop()` 后不再发帧。
 */
export function createPortfolioSubscription(options: PortfolioStreamOptions): PortfolioSubscription {
  const now = options.now ?? Date.now;
  const intervalMs = Math.max(1, Math.round(options.refreshSec)) * 1_000;
  let stopped = false;
  let reading = false;
  /** 读的过程中手动刷新：落定后立刻再读一次。 */
  let rerunImmediate = false;
  /** 已排的下一拍；同一时刻最多一个。 */
  let pending = false;
  let cancel: (() => void) | undefined;
  let reportedError = false;

  const scheduleNext = (): void => {
    if (stopped || pending) return;
    pending = true;
    cancel = options.schedule(() => {
      pending = false;
      cancel = undefined;
      void run();
    }, intervalMs);
  };

  const run = async (): Promise<void> => {
    if (stopped) return;
    if (reading) return;
    reading = true;
    try {
      const snapshot = await options.read();
      if (stopped) return;
      reportedError = false;
      options.emit(snapshot, { asOf: now() });
    } catch (error) {
      if (stopped) return;
      if (!reportedError) {
        reportedError = true;
        options.error('upstream-error', messageOf(error));
      }
    } finally {
      reading = false;
      if (stopped) return;
      if (rerunImmediate) {
        rerunImmediate = false;
        void run();
        return;
      }
      scheduleNext();
    }
  };

  void run();

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      cancel?.();
      cancel = undefined;
    },
    refresh() {
      if (stopped) return;
      if (pending) {
        cancel?.();
        cancel = undefined;
        pending = false;
      }
      if (reading) {
        rerunImmediate = true;
        return;
      }
      void run();
    },
    mode: 'stream',
    intervalMs,
  };
}
