/**
 * CCXT Pro 的 K 线推送 → `ConnectionDriver`。
 *
 * ccxt 自己维护 WebSocket、重连与市场表；这一层只做三件事：把 unified 周期的
 * 映射交给 ccxt、把 `watchOHLCV` 的数组折成 `FeedBar`、把「出现更晚一根」翻译成
 * 上一根的 `closed`。重连链仍归 Hub：`frames` 结束（上游抛错）后由 Hub 重新
 * `connect` 一次。
 *
 * @module dsh-invest-provider-ccxt/host/stream-pro
 */

import type {
  ConnectionDriver,
  ConnectionInit,
  FeedBar,
  FetchJson,
  StreamFrame,
  StreamSpec,
} from 'dsh-invest';
import { exchangeIdOfVenue } from '../shared/descriptor.ts';
import {
  ccxtProxyConfig,
  createClientCache,
  loadCcxtProExchange,
  type CcxtExchangeLike,
  type CcxtLoader,
} from './venue.ts';

/** 契约层周期 → ccxt unified 周期；拼不出来时 undefined。 */
export type CcxtTimeframeOf = (timeframe: string) => string | undefined;

/** 一个按出站面/代理复用的 Pro 客户端缓存；三个通道共用同一份。 */
export type CcxtProClients = (
  fetchJson: FetchJson,
  exchange: string,
  config?: Readonly<Record<string, unknown>>,
) => Promise<CcxtExchangeLike>;

/** 单条连接允许积压的帧数上限（与其它 provider 的驱动一致）。 */
const MAX_QUEUED_FRAMES = 1024;

/** 一根 ccxt OHLCV 行；形状不认识时 undefined。 */
function barOf(row: unknown): FeedBar | undefined {
  if (!Array.isArray(row) || row.length < 5) return undefined;
  const [time, open, high, low, close, volume] = row as readonly unknown[];
  if (typeof time !== 'number' || !Number.isFinite(time)) return undefined;
  for (const value of [open, high, low, close]) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  }
  return {
    time,
    open: open as number,
    high: high as number,
    low: low as number,
    close: close as number,
    ...(typeof volume === 'number' && Number.isFinite(volume) ? { volume } : {}),
  };
}

/** 造一个 CCXT Pro K 线驱动。 */
export function connectCcxtProBars(
  velaOf: CcxtTimeframeOf,
  load: CcxtLoader = loadCcxtProExchange,
  clients: CcxtProClients = createClientCache(load),
): (init: ConnectionInit) => Promise<ConnectionDriver> {
  // 一个出站面（工作区）一个交易所一份 Pro 客户端；同一客户端的 watchOHLCV 可多路复用。
  return async (init) => {
    const first = init.specs[0];
    if (first === undefined) throw new Error('ccxt: 这条连接没有可用的 spec');
    const timeframe = velaOf(first.series.timeframe);
    if (timeframe === undefined) throw new Error(`ccxt: 不支持的周期 ${first.series.timeframe}`);
    const ticker = first.series.symbol;
    const exchangeId = exchangeIdOfVenue(first.series.venue) ?? first.series.venue;

    const exchange: CcxtExchangeLike = await clients(
      init.port.fetchJson,
      exchangeId,
      ccxtProxyConfig(init.proxyUrl),
    );
    if (typeof exchange.watchOHLCV !== 'function' || exchange.has?.['watchOHLCV'] !== true) {
      throw new Error(`ccxt: ${exchangeId} 没有 watchOHLCV`);
    }

    const queue: StreamFrame[] = [];
    let wake: (() => void) | undefined;
    let ended = false;
    let closed = false;
    let last: FeedBar | undefined;
    let lastTime = 0;
    let lastClosedTime = 0;

    const notify = (): void => { wake?.(); wake = undefined; };
    const push = (bar: FeedBar, closedBar = false): void => {
      if (ended) return;
      if (closedBar && bar.time <= lastClosedTime) return;
      queue.push({
        kind: 'frame',
        key: first.key,
        payload: bar,
        ...(closedBar ? { closed: true } : {}),
      });
      if (closedBar) lastClosedTime = bar.time;
      if (queue.length > MAX_QUEUED_FRAMES) queue.shift();
      notify();
    };
    const emitRow = (row: unknown): void => {
      const bar = barOf(row);
      if (bar === undefined) return;
      if (bar.time < lastTime) return;
      if (last !== undefined && bar.time > lastTime) push(last, true);
      last = bar;
      lastTime = bar.time;
      push(bar);
    };

    /*
     * `ready` 由第一帧兑现，而不是在 `connect` 里 await：Hub 的 `readyTimeoutMs`
     * 只覆盖 `driver.ready`，在 connect 里等首帧会让握手超时永远不生效。
     */
    let resolveReady: (() => void) | undefined;
    let rejectReady: ((error: unknown) => void) | undefined;
    const ready = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    const pump = async (): Promise<void> => {
      const rows = await exchange.watchOHLCV!(ticker, timeframe);
      if (ended) return;
      resolveReady?.();
      resolveReady = undefined;
      for (const row of rows) emitRow(row);
      while (!ended) {
        const next = await exchange.watchOHLCV!(ticker, timeframe);
        if (ended) return;
        for (const row of next) emitRow(row);
      }
    };

    void pump().catch((error: unknown) => {
      // 首帧失败 = 这次订阅失败（调用方回退轮询）；之后的失败 = 帧流结束，
      // Hub 的 slot 会按退避重连。
      ended = true;
      rejectReady?.(error);
      rejectReady = undefined;
      notify();
    });

    return {
      ready,
      subscribe(spec: StreamSpec) {
        if (spec.key === first.key) return;
      },
      unsubscribe(spec: StreamSpec) {
        if (spec.key === first.key) return;
      },
      frames: {
        async *[Symbol.asyncIterator]() {
          while (!ended) {
            const frame = queue.shift();
            if (frame !== undefined) {
              yield frame;
              continue;
            }
            await new Promise<void>((resolve) => { wake = resolve; });
          }
          while (queue.length > 0) yield queue.shift()!;
        },
      },
      async close() {
        ended = true;
        closed = true;
        try {
          const result = exchange.unwatchOHLCV?.(ticker, timeframe);
          if (result !== undefined) void Promise.resolve(result).catch(() => {});
        } catch {
          // 上游已经断了；关闭路径不能反过来打断释放。
        }
        notify();
      },
    };
  };
}

/** 一个数值字段；只认有限数。 */
function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 一个对象但不是数组。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** ccxt 的 side 只有 buy/sell；其它值不带。 */
function sideOf(value: unknown): 'buy' | 'sell' | undefined {
  return value === 'buy' || value === 'sell' ? value : undefined;
}

/** ccxt ticker → StreamTicker；字段缺失就不写，不补 0。 */
function tickerPayload(result: unknown, now: number): unknown {
  const row = recordOf(result);
  if (row === undefined) return undefined;
  const timestamp = numberOf(row['timestamp']) ?? now;
  const last = numberOf(row['last']) ?? numberOf(row['close']);
  const bid = numberOf(row['bid']);
  const ask = numberOf(row['ask']);
  const changePct = numberOf(row['percentage']);
  const baseVolume = numberOf(row['baseVolume']);
  const quoteVolume = numberOf(row['quoteVolume']);
  if (last === undefined && bid === undefined && ask === undefined) return undefined;
  return {
    ...(last === undefined ? {} : { last }),
    ...(bid === undefined ? {} : { bid }),
    ...(ask === undefined ? {} : { ask }),
    ...(changePct === undefined ? {} : { changePct }),
    ...(baseVolume === undefined ? {} : { baseVolume }),
    ...(quoteVolume === undefined ? {} : { quoteVolume }),
    timestamp,
  };
}

/** 一条待入队帧。 */
interface PayloadFrame {
  readonly payload: unknown;
  readonly closed?: boolean;
}

/**
 * 一支 CCXT Pro 的 `watch*` 循环 → `ConnectionDriver`。
 *
 * 与 bars 驱动分开：bars 要判断「上一根是否收盘」，ticker/trades 只需要把每次
 * resolve 的结果折成帧。共同的账（Pro 客户端、ready 超时、队列、退订）在这里。
 */
function connectCcxtProWatch<S>(
  options: {
    readonly channel: 'ticker' | 'trades';
    readonly flag: 'watchTicker' | 'watchTrades';
    watch(exchange: CcxtExchangeLike, spec: StreamSpec): Promise<unknown>;
    unwatch?(exchange: CcxtExchangeLike, spec: StreamSpec): void;
    state(): S;
    frames(result: unknown, spec: StreamSpec, state: S, now: number): readonly PayloadFrame[];
  },
  load: CcxtLoader = loadCcxtProExchange,
  clients: CcxtProClients = createClientCache(load),
): (init: ConnectionInit) => Promise<ConnectionDriver> {
  return async (init) => {
    const first = init.specs[0];
    if (first === undefined) throw new Error('ccxt: 这条连接没有可用的 spec');
    const exchangeId = exchangeIdOfVenue(first.series.venue) ?? first.series.venue;
    const exchange = await clients(
      init.port.fetchJson,
      exchangeId,
      ccxtProxyConfig(init.proxyUrl),
    );
    if (exchange.has?.[options.flag] !== true) {
      throw new Error(`ccxt: ${exchangeId} 没有 ${options.flag}`);
    }

    const queue: StreamFrame[] = [];
    const state = options.state();
    let wake: (() => void) | undefined;
    let ended = false;
    let resolveReady: (() => void) | undefined;
    let rejectReady: ((error: unknown) => void) | undefined;
    const ready = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    const notify = (): void => { wake?.(); wake = undefined; };
    const push = (frame: PayloadFrame): void => {
      if (ended || frame.payload === undefined) return;
      queue.push({ kind: 'frame', key: first.key, payload: frame.payload, ...(frame.closed === true ? { closed: true } : {}) });
      if (queue.length > MAX_QUEUED_FRAMES) queue.shift();
      notify();
    };
    const pump = async (): Promise<void> => {
      let firstResult = true;
      while (!ended) {
        const result = await options.watch(exchange, first);
        if (ended) return;
        if (firstResult) {
          firstResult = false;
          resolveReady?.();
          resolveReady = undefined;
        }
        for (const frame of options.frames(result, first, state, Date.now())) push(frame);
      }
    };
    void pump().catch((error: unknown) => {
      ended = true;
      rejectReady?.(error);
      rejectReady = undefined;
      notify();
    });

    return {
      ready,
      subscribe(spec: StreamSpec) {
        if (spec.key === first.key) return;
      },
      unsubscribe(spec: StreamSpec) {
        if (spec.key === first.key) return;
      },
      frames: {
        async *[Symbol.asyncIterator]() {
          while (!ended) {
            const frame = queue.shift();
            if (frame !== undefined) {
              yield frame;
              continue;
            }
            await new Promise<void>((resolve) => { wake = resolve; });
          }
          while (queue.length > 0) yield queue.shift()!;
        },
      },
      async close() {
        ended = true;
        try {
          options.unwatch?.(exchange, first);
        } catch {
          // 关闭路径不能反过来打断释放。
        }
        notify();
      },
    };
  };
}

/** CCXT Pro 的实时报价驱动。 */
export function connectCcxtProTicker(
  load: CcxtLoader = loadCcxtProExchange,
  clients: CcxtProClients = createClientCache(load),
): (init: ConnectionInit) => Promise<ConnectionDriver> {
  return connectCcxtProWatch({
    channel: 'ticker',
    flag: 'watchTicker',
    watch: (exchange, spec) => exchange.watchTicker!(spec.series.symbol),
    unwatch: (exchange, spec) => { void exchange.unwatchTicker?.(spec.series.symbol)?.catch(() => {}); },
    state: () => undefined,
    frames: (result, _spec, _state, now) => {
      const payload = tickerPayload(result, now);
      return payload === undefined ? [] : [{ payload }];
    },
  }, load, clients);
}

/** CCXT Pro 的逐笔成交驱动；按 id/时间+价+量去重，源一次可能回整批缓存。 */
export function connectCcxtProTrades(
  load: CcxtLoader = loadCcxtProExchange,
  clients: CcxtProClients = createClientCache(load),
): (init: ConnectionInit) => Promise<ConnectionDriver> {
  return connectCcxtProWatch<Set<string>>({
    channel: 'trades',
    flag: 'watchTrades',
    watch: (exchange, spec) => exchange.watchTrades!(spec.series.symbol),
    unwatch: (exchange, spec) => { void exchange.unwatchTrades?.(spec.series.symbol)?.catch(() => {}); },
    state: () => new Set<string>(),
    frames: (result, _spec, seen, now) => {
      const all = Array.isArray(result) ? result : (result === undefined || result === null ? [] : [result]);
      // 有些交易所首帧回整本成交缓存；只发最近的 100 笔，避免新订阅被历史刷屏。
      const rows = all.length > 100 ? all.slice(-100) : all;
      const frames: PayloadFrame[] = [];
      for (const raw of rows) {
        const row = recordOf(raw);
        if (row === undefined) continue;
        const price = numberOf(row['price']);
        const amount = numberOf(row['amount']);
        if (price === undefined || amount === undefined) continue;
        const timestamp = numberOf(row['timestamp']) ?? now;
        const id = typeof row['id'] === 'string' ? row['id'] : undefined;
        const key = id ?? `${timestamp}:${price}:${amount}`;
        if (seen.has(key)) continue;
        // 防止长连接把整本成交缓存留在内存里；清掉后最坏重发一轮，由客户端按 id 去重。
        if (seen.size >= 2048) seen.clear();
        seen.add(key);
        frames.push({
          payload: {
            ...(id === undefined ? {} : { id }),
            price,
            amount,
            ...(sideOf(row['side']) === undefined ? {} : { side: sideOf(row['side'])! }),
            timestamp,
          },
        });
      }
      return frames;
    },
  }, load, clients);
}
