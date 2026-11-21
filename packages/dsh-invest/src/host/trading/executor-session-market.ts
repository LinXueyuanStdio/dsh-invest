/**
 * 执行会话的行情订阅：把 bar 送进 loop 的 BarInbox，顺便给 observe step 一份
 * series 清单。
 *
 * 与 `market-watch` 分开是刻意的：那条链路服务于旧 `ExecutorSession`（strategyId、
 * 信号脚本、准入门），新会话没有 strategyId，也不需要叫醒 agent。这里只做两件事：
 * 按会话的 venue/持仓订阅 `(venue,ticker,timeframe)`，以及把每根新 bar 交给
 * `runtime.onBar`。旧链路退役后两者可以合并。
 *
 * @module dsh-invest/host/trading/executor-session-market
 */

import type { InboundBar, MarketSeries } from 'dsh-invest-executor-loop';
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session';
import type { ComposedExecutorRef } from 'dsh-invest-executor-session-format';
import type { LiveBars, LiveSubscription } from '../feed/live.ts';
import { tickerOf } from '../feed/live.ts';

export interface ExecutorSessionMarketOptions {
  /** 共享的实时源（与浏览器推送、旧盯盘共用一条上游）。 */
  live(): Pick<LiveBars, 'subscribe'>;
  /** 某个 executor/account 当前持仓；失败按空处理。 */
  positionsOf(handle: ExecutorSessionHandle, executor: ComposedExecutorRef): Promise<readonly { readonly instrumentId: string }[]>;
  onBar(executorSessionId: string, bar: InboundBar): void;
  /** 可选的 stream 生命周期事件（open/close），用于对话里的连接叙事。 */
  onStream?(executorSessionId: string, event: { readonly type: 'market/stream/open' | 'market/stream/close'; readonly data: { readonly venue: string; readonly instrument: string; readonly timeframe: string } }): void;
  /** 订阅的周期；缺省 1 分钟（与 clock 默认的 60s 对齐）。 */
  readonly timeframe?: string;
  /** 重新读持仓、修正订阅的间隔。 */
  readonly refreshMs?: number;
  readonly warn?: (message: string) => void;
}

interface Listener {
  readonly instrument: string;
  /** 已经喂过的最新 bar 时间；首次批次只用来播种，不触发 tick。 */
  lastTime: number;
  seeded: boolean;
  /**
   * 第一轮回调可能是一整批历史（轮询实现一次回 300 根）。用 microtask 划批：
   * 同一同步批次内只更新 lastTime，不喂 loop；批次结束后才把新 bar 交出去。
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
  readonly handle: ExecutorSessionHandle;
  series: readonly MarketSeries[];
}

export interface ExecutorSessionMarket {
  attach(handle: ExecutorSessionHandle): void;
  detach(executorSessionId: string): void;
  /** 同步读：loop 的 observe step 每个 turn 调用一次。 */
  seriesOf(executorSessionId: string): readonly MarketSeries[];
  /** 诊断：当前订阅数。 */
  readonly size: number;
  dispose(): void;
}

function keyOf(venue: string, ticker: string, timeframe: string): string {
  return `${venue}|${ticker}|${timeframe}`;
}

export function createExecutorSessionMarket(options: ExecutorSessionMarketOptions): ExecutorSessionMarket {
  const timeframe = options.timeframe ?? '1';
  const refreshMs = options.refreshMs ?? 60_000;
  const warn = options.warn ?? (() => {});
  const sessions = new Map<string, Attached>();
  const subscriptions = new Map<string, Subscription>();
  const warned = new Set<string>();
  let disposed = false;
  let refreshing: Promise<void> = Promise.resolve();

  function warnOnce(key: string, message: string): void {
    if (warned.has(key)) return;
    warned.add(key);
    warn(message);
  }

  function dropListener(subscription: Subscription, executorSessionId: string): void {
    const listener = subscription.listeners.get(executorSessionId);
    subscription.listeners.delete(executorSessionId);
    if (listener !== undefined) {
      options.onStream?.(executorSessionId, {
        type: 'market/stream/close',
        data: { venue: subscription.venue, instrument: listener.instrument, timeframe: subscription.timeframe },
      });
    }
    if (subscription.listeners.size === 0) {
      subscription.live.stop();
      subscriptions.delete(subscription.key);
    }
  }

  function feed(subscription: Subscription, event: { readonly time: number; readonly open: number; readonly high: number; readonly low: number; readonly close: number; readonly volume?: number }): void {
    for (const [executorSessionId, listener] of subscription.listeners) {
      /*
       * live 的轮询实现每次都会把最近 300 根重新回调一遍。第一遍只用来播种：
       * 否则启动瞬间会拿 300 根历史开一个 turn，把「开盘前到现在」当成一次行情到达。
       */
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
      options.onBar(executorSessionId, {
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

  function subscribe(key: string, series: MarketSeries, executorSessionId: string): void {
    let subscription = subscriptions.get(key);
    if (subscription === undefined) {
      const ticker = tickerOf(series.instrument);
      if (ticker === '') return;
      const live = options.live().subscribe(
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
    const listener = subscription.listeners.get(executorSessionId);
    if (listener === undefined) {
      subscription.listeners.set(executorSessionId, {
        instrument: series.instrument,
        lastTime: 0,
        seeded: false,
        priming: false,
      });
      options.onStream?.(executorSessionId, {
        type: 'market/stream/open',
        data: { venue: series.venue, instrument: series.instrument, timeframe: series.timeframe },
      });
    } else if (listener.instrument !== series.instrument) {
      subscription.listeners.set(executorSessionId, { ...listener, instrument: series.instrument });
    }
  }

  function sync(executorSessionId: string, series: readonly MarketSeries[]): void {
    const wanted = new Set<string>();
    for (const entry of series) {
      const key = keyOf(entry.venue, tickerOf(entry.instrument), entry.timeframe);
      wanted.add(key);
      subscribe(key, entry, executorSessionId);
    }
    // 旧订阅里不再属于这条会话的监听要拆掉，否则持仓平掉后还在喂不存在的位置。
    for (const [key, subscription] of subscriptions) {
      if (wanted.has(key)) continue;
      dropListener(subscription, executorSessionId);
    }
  }

  async function refreshOne(attached: Attached): Promise<void> {
    const series: MarketSeries[] = [];
    const seen = new Set<string>();
    for (const executor of attached.handle.header.compose.executors) {
      if (executor.venue === '') continue;
      let positions: readonly { readonly instrumentId: string }[] = [];
      try {
        positions = await options.positionsOf(attached.handle, executor);
      } catch (error) {
        warnOnce(`positions:${executor.accountId}`, `读取执行会话持仓失败(${executor.accountId}):${String(error)}`);
      }
      for (const position of positions) {
        if (position.instrumentId === '') continue;
        const key = keyOf(executor.venue, tickerOf(position.instrumentId), timeframe);
        if (seen.has(key)) continue;
        seen.add(key);
        series.push({ venue: executor.venue, instrument: position.instrumentId, timeframe });
      }
    }
    attached.series = Object.freeze(series);
    sync(attached.handle.id, attached.series);
  }

  function refreshAll(): Promise<void> {
    refreshing = refreshing.then(async () => {
      if (disposed) return;
      for (const attached of [...sessions.values()]) await refreshOne(attached);
    }).catch(() => undefined);
    return refreshing;
  }

  const timer = setInterval(() => { void refreshAll(); }, refreshMs);
  (timer as { unref?: () => void }).unref?.();

  return {
    attach(handle) {
      if (disposed) return;
      if (sessions.has(handle.id)) return;
      const attached: Attached = { handle, series: Object.freeze([]) };
      sessions.set(handle.id, attached);
      void refreshOne(attached).catch(() => undefined);
    },
    detach(executorSessionId) {
      sessions.delete(executorSessionId);
      for (const subscription of [...subscriptions.values()]) dropListener(subscription, executorSessionId);
    },
    seriesOf(executorSessionId) {
      return sessions.get(executorSessionId)?.series ?? [];
    },
    get size() { return subscriptions.size; },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearInterval(timer);
      for (const [key, subscription] of [...subscriptions.entries()]) {
        for (const [executorSessionId, listener] of subscription.listeners) {
          options.onStream?.(executorSessionId, {
            type: 'market/stream/close',
            data: { venue: subscription.venue, instrument: listener.instrument, timeframe: subscription.timeframe },
          });
        }
        subscription.live.stop();
        subscriptions.delete(key);
      }
      sessions.clear();
    },
  };
}
