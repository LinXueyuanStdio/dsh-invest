/**
 * 组合视图的宿主订阅：首帧读一次全量，之后由变更信号驱动重算。
 *
 * `refreshSec` 是推送节流的**下限**：一次落定后，这段时间内的变更合并成一次尾随
 * 重算；手动 `refresh()` 绕过节流。没有定时链 —— 没有变更就没有上游读取。
 *
 * 上游是 `runtime.portfolioViews()`（成交重放 + 账户快照）。变更信号由装配侧接：
 * 执行会话的 `fill/fill` append 与账户/策略写入。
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
  /** 变更信号；缺席时只有首帧与手动刷新。 */
  readonly watchChanges?: (listener: () => void) => () => void;
  /** 推送节流下限（秒）。 */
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

/** 只有成交会改变组合视图；订单状态与检查点不会。 */
export function changesPortfolios(eventType: string): boolean {
  return eventType === 'fill/fill';
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 造一条组合订阅。
 * @param options - 读面、变更信号、节流与回调。
 * @returns 句柄；`stop()` 后不再发帧。
 */
export function createPortfolioSubscription(options: PortfolioStreamOptions): PortfolioSubscription {
  const now = options.now ?? Date.now;
  const intervalMs = Math.max(1, Math.round(options.refreshSec)) * 1_000;
  let stopped = false;
  let reading = false;
  /** 读的过程中又来了变更：落定后再跑一轮（按节流）。 */
  let rerun = false;
  /** 读的过程中手动刷新：落定后立刻再读一次。 */
  let rerunImmediate = false;
  /** 已排的尾随重算；同一时刻最多一个。 */
  let pending = false;
  let cancel: (() => void) | undefined;
  let lastEmitAt = 0;
  let reportedError = false;

  const run = async (): Promise<void> => {
    if (stopped) return;
    if (reading) {
      rerun = true;
      return;
    }
    reading = true;
    try {
      const snapshot = await options.read();
      if (stopped) return;
      lastEmitAt = now();
      reportedError = false;
      options.emit(snapshot, { asOf: lastEmitAt });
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
        rerun = false;
        void run();
        return;
      }
      if (rerun) {
        rerun = false;
        schedule();
      }
    }
  };

  const schedule = (): void => {
    if (stopped || pending) return;
    pending = true;
    const wait = Math.max(0, lastEmitAt + intervalMs - now());
    cancel = options.schedule(() => {
      pending = false;
      cancel = undefined;
      void run();
    }, wait);
  };

  const changed = (): void => {
    if (stopped) return;
    if (reading) {
      rerun = true;
      return;
    }
    if (now() - lastEmitAt >= intervalMs) {
      void run();
      return;
    }
    schedule();
  };

  const unwatch = options.watchChanges?.(changed);
  void run();

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      cancel?.();
      cancel = undefined;
      unwatch?.();
    },
    refresh() {
      if (stopped) return;
      if (pending) {
        cancel?.();
        cancel = undefined;
        pending = false;
      }
      rerun = false;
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
