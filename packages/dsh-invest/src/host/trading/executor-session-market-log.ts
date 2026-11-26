/**
 * v2 会话的行情适配：`header.accounts[].instruments` → live 订阅 → `host.onBar`。
 *
 * 与 v1 `executor-session-market` 的差别不是接口，而是事实来源：v2 的标的是 header
 * 的出生事实（`ComposedAccountLog.instruments`），不随持仓变化，所以这里没有
 * `positionsOf`、没有定时重读，也不写 `market/stream/*` 事件 —— v2 日志里没有这类
 * 记录，会话看到的世界只有 bar 与 loop 自己写的 cycle/step。
 *
 * 同一个 `(venue,ticker,timeframe)` 在多个会话之间共用一条上游订阅（轮询源按会话
 * 复制会成倍打上游），每个会话各自维护播种进度。
 *
 * @module dsh-invest/host/trading/executor-session-market-v2
 */

import type { InboundBar, MarketSeries } from 'dsh-invest-executor-loop';
import type { ExecutorSessionHandleLog } from 'dsh-invest-executor-session';
import type { ComposedAccountLog } from 'dsh-invest-executor-session-format';
import type { LiveBars, LiveSubscription } from '../feed/live.ts';
import { tickerOf } from '../feed/live.ts';

export interface ExecutorSessionMarketLogOptions {
  /** 共享的实时源（与浏览器推送、v1 盯盘共用一条上游）。 */
  live(): Pick<LiveBars, 'subscribe'>;
  /** 投一根新 bar 进会话循环；返回 false 表示那个会话当前没有 loop（终态/未 attach）。 */
  host: { onBar(executorSessionId: string, bar: InboundBar): boolean };
  /** 订阅的周期；缺省 1 分钟（与 v1 及 clock 默认的 60s 对齐）。 */
  readonly timeframe?: string;
  readonly warn?: (message: string) => void;
}

export interface ExecutorSessionMarketLog {
  attach(handle: ExecutorSessionHandleLog): void;
  detach(executorSessionId: string): void;
  /** 同步读：loop 的 observe step 每个 turn 调用一次；没 attach 的会话是空表。 */
  seriesOf(executorSessionId: string): readonly MarketSeries[];
  dispose(): void;
}

interface Listener {
  readonly instrument: string;
  /** 已经喂过的最新 bar 时间；同一时间的重复回调必须丢掉（轮询每次重发最近 300 根）。 */
  lastTime: number;
  seeded: boolean;
  /**
   * 第一轮回调是一整批历史（轮询实现一次回 300 根）。用 microtask 划批：
   * 同一同步批次内只推进 lastTime，批次结束后才把新 bar 交出去。
   */
  priming: boolean;
}

interface Subscription {
  readonly key: string;
  readonly venue: string;
  readonly ticker: string;
  readonly timeframe: string;
  readonly live: LiveSubscription;
  readonly listeners: Map<string, Listener>;
}

interface Attached {
  readonly series: readonly MarketSeries[];
}

function keyOf(venue: string, ticker: string, timeframe: string): string {
  return `${venue}|${ticker}|${timeframe}`;
}

/**
 * 账户声明里能真正订阅的 series：跳过空 venue/空 instrument（手写的 handle 可能带），
 * 并按订阅键去重 —— 两个账户点名同一标的只需要一条上游。同键不同写法（`BTC/USDT`
 * 与 `BTCUSDT`）归并到先出现的那条，否则一条上游会被记成两根 bar。
 */
function seriesOfAccounts(
  accounts: readonly ComposedAccountLog[],
  timeframe: string,
): MarketSeries[] {
  const series: MarketSeries[] = [];
  const seen = new Set<string>();
  for (const account of accounts) {
    if (account.venue === '') continue;
    for (const instrument of account.instruments) {
      if (instrument === '') continue;
      const ticker = tickerOf(instrument);
      if (ticker === '') continue;
      const key = keyOf(account.venue, ticker, timeframe);
      if (seen.has(key)) continue;
      seen.add(key);
      series.push({ venue: account.venue, instrument, timeframe });
    }
  }
  return series;
}

export function createExecutorSessionMarketLog(
  options: ExecutorSessionMarketLogOptions,
): ExecutorSessionMarketLog {
  const timeframe = options.timeframe ?? '1';
  const warn = options.warn ?? (() => {});
  const sessions = new Map<string, Attached>();
  const subscriptions = new Map<string, Subscription>();
  const warned = new Set<string>();
  let disposed = false;

  function warnOnce(key: string, message: string): void {
    if (warned.has(key)) return;
    warned.add(key);
    warn(message);
  }

  function feed(
    subscription: Subscription,
    event: { readonly time: number; readonly open: number; readonly high: number; readonly low: number; readonly close: number; readonly volume?: number },
  ): void {
    for (const [executorSessionId, listener] of subscription.listeners) {
      // 第一根只用来播种：否则启动瞬间会拿一整批历史开一个 turn。
      if (!listener.seeded) {
        listener.seeded = true;
        listener.priming = true;
        listener.lastTime = Math.max(listener.lastTime, event.time);
        queueMicrotask(() => { listener.priming = false; });
        continue;
      }
      if (listener.priming) {
        listener.lastTime = Math.max(listener.lastTime, event.time);
        continue;
      }
      if (event.time <= listener.lastTime) continue;
      listener.lastTime = event.time;
      options.host.onBar(executorSessionId, {
        venue: subscription.venue,
        instrument: listener.instrument,
        timeframe: subscription.timeframe,
        time: event.time,
        open: event.open,
        high: event.high,
        low: event.low,
        close: event.close,
        ...(event.volume === undefined ? {} : { volume: event.volume }),
      });
    }
  }

  function dropListener(subscription: Subscription, executorSessionId: string): void {
    subscription.listeners.delete(executorSessionId);
    if (subscription.listeners.size === 0) {
      subscription.live.stop();
      subscriptions.delete(subscription.key);
    }
  }

  function subscribe(key: string, series: MarketSeries, executorSessionId: string): void {
    let subscription = subscriptions.get(key);
    if (subscription === undefined) {
      const ticker = tickerOf(series.instrument);
      if (ticker === '') return;
      let live: LiveSubscription;
      try {
        live = options.live().subscribe(
          { venue: series.venue, ticker, timeframe: series.timeframe },
          (event) => {
            const current = subscriptions.get(key);
            if (current === undefined) return;
            feed(current, {
              time: event.bar.time,
              open: event.bar.open,
              high: event.bar.high,
              low: event.bar.low,
              close: event.bar.close,
              ...(event.bar.volume === undefined ? {} : { volume: event.bar.volume }),
            });
          },
        );
      } catch (error) {
        // 一个 venue 订阅不上不该带走整条会话：其余标的继续喂，失败只报一次。
        warnOnce(key, `订阅行情失败(${key})：${error instanceof Error ? error.message : String(error)}`);
        return;
      }
      subscription = {
        key,
        venue: series.venue,
        ticker,
        timeframe: series.timeframe,
        live,
        listeners: new Map(),
      };
      subscriptions.set(key, subscription);
    }
    if (!subscription.listeners.has(executorSessionId)) {
      subscription.listeners.set(executorSessionId, {
        instrument: series.instrument,
        lastTime: 0,
        seeded: false,
        priming: false,
      });
    }
  }

  return {
    attach(handle) {
      if (disposed) return;
      if (sessions.has(handle.id)) return;
      const series = Object.freeze(seriesOfAccounts(handle.header.accounts, timeframe));
      sessions.set(handle.id, { series });
      for (const entry of series) {
        subscribe(keyOf(entry.venue, tickerOf(entry.instrument), entry.timeframe), entry, handle.id);
      }
    },
    detach(executorSessionId) {
      sessions.delete(executorSessionId);
      for (const subscription of [...subscriptions.values()]) {
        dropListener(subscription, executorSessionId);
      }
    },
    seriesOf(executorSessionId) {
      return sessions.get(executorSessionId)?.series ?? [];
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const subscription of subscriptions.values()) subscription.live.stop();
      subscriptions.clear();
      sessions.clear();
    },
  };
}
