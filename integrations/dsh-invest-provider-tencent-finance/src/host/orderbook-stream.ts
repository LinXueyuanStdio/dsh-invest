/**
 * 腾讯 A 股的行情轮询切面：`ticker` 与 `orderbook` 各自一条按标的的连接。
 *
 * 两个通道分开连接：盘口的读取要拿名称/五档（失败会回退），ticker 只读报价；
 * 一条出问题时不该连累另一条。上游没有推送，都按 HTTP 轮询：
 * ticker 5s、盘口 3s，行情时间不再前进（休市/停牌）时降到 60s。连接/宽限/重连仍归 Hub。
 *
 * @module dsh-invest-provider-tencent-finance/host/orderbook-stream
 */

import type {
  ConnectionDriver,
  ConnectionInit,
  DepthSnapshot,
  DetailPorts,
  StreamFacet,
  StreamFrame,
  StreamSpec,
  StreamTicker,
} from 'dsh-invest';
import { tencentQuoteReader, type TencentQuoteReader } from './detail.ts';

const ORDERBOOK_INTERVAL_MS = 3_000;
const TICKER_INTERVAL_MS = 5_000;
/** 休市/停牌时行情时间不再前进，60s 一枪足够；行情一动就回到正常间隔。 */
const IDLE_INTERVAL_MS = 60_000;
/** 报价时间落后这么久就按「没在动」处理。 */
const IDLE_AFTER_MS = 5 * 60_000;

/** 本切面轮询的通道。 */
type PolledChannel = 'ticker' | 'orderbook';

export interface TencentOrderBookOptions {
  readonly intervalMs?: number;
  /** 只有 `ticker` 在订时的间隔；缺省 5s。 */
  readonly tickerIntervalMs?: number;
  readonly warn?: (message: string) => void;
  /** 测试注入；缺省用 tencentQuoteReader。 */
  readonly provider?: TencentQuoteReader;
}

function channelOf(spec: StreamSpec): PolledChannel | undefined {
  return spec.channel === 'ticker' || spec.channel === 'orderbook' ? spec.channel : undefined;
}

function portOf(init: ConnectionInit, warn: (message: string) => void): DetailPorts {
  return {
    fetchJson: init.port.fetchJson as DetailPorts['fetchJson'],
    now: Date.now,
    warn,
  };
}

/**
 * 造腾讯的行情切面（`ticker` + `orderbook`，两条独立连接）。
 * @param options - 轮询间隔与诊断出口。
 * @returns `stream` 切面。
 */
export function createTencentOrderBookStream(options: TencentOrderBookOptions = {}): StreamFacet {
  const orderbookInterval = options.intervalMs ?? ORDERBOOK_INTERVAL_MS;
  const tickerInterval = options.tickerIntervalMs ?? TICKER_INTERVAL_MS;
  const warn = options.warn ?? (() => {});
  const provider = options.provider ?? tencentQuoteReader();

  return {
    caps: {
      channels: ['ticker', 'orderbook'],
      unwatch: true,
      // 一条逻辑连接只装一个标的的一个通道；Hub 的 connKey 因此按两者分开。
      connKey: (spec) => `tencent#${spec.channel}#${spec.series.symbol}`,
    },

    async connect(init) {
      const first = init.specs[0];
      if (first === undefined) throw Object.assign(new Error('tencent: 这条连接没有可用的 spec'), { code: 'bad-args' });
      const active = new Map<string, PolledChannel>();
      for (const spec of init.specs) {
        const channel = channelOf(spec);
        if (channel !== undefined) active.set(spec.key, channel);
      }
      if (active.size === 0) throw Object.assign(new Error('tencent: 没有 ticker/orderbook spec'), { code: 'bad-args' });
      if (!provider.accepts({ venue: first.series.venue, ticker: first.series.symbol })) {
        throw Object.assign(new Error(`tencent: 不提供 ${first.series.symbol} 的报价`), { code: 'not-covered' });
      }
      const ports = portOf(init, warn);
      const queue: StreamFrame[] = [];
      let wake: (() => void) | undefined;
      let ended = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      /** 一枪在读；新通道订阅撞上在飞的读取时不再另发一枪。 */
      let reading = false;
      /** 盘口快照说休市。 */
      let marketClosed = false;
      /** 最近一条报价的上游时间；行情不动时用它降频。 */
      let quoteAt: number | undefined;
      const notify = (): void => { wake?.(); wake = undefined; };
      const hasOrderBook = (): boolean => [...active.values()].includes('orderbook');
      const idle = (): boolean => {
        if (hasOrderBook()) return marketClosed;
        return quoteAt !== undefined && Date.now() - quoteAt > IDLE_AFTER_MS;
      };
      const intervalOf = (): number => {
        if (idle()) return IDLE_INTERVAL_MS;
        return hasOrderBook() ? orderbookInterval : tickerInterval;
      };

      const emit = (channel: PolledChannel, payload: unknown): number => {
        let queued = 0;
        for (const [key, one] of active) {
          if (one !== channel) continue;
          queue.push({ kind: 'frame', key, payload });
          queued += 1;
        }
        return queued;
      };

      /** 读一个通道；至少给一条帧时返回 true。 */
      const readChannel = async (channel: PolledChannel): Promise<boolean> => {
        if (ended) return false;
        const query = { venue: first.series.venue, ticker: first.series.symbol, locale: 'zh' } as const;
        try {
          if (channel === 'orderbook') {
            const result = await provider.depth(query, ports);
            if (ended) return false;
            if (result.ok) {
              marketClosed = result.data.marketClosed === true;
              if (emit('orderbook', result.data) > 0) {
                notify();
                return true;
              }
            }
            if (!result.ok && (result.code === 'not-covered' || result.code === 'bad-args')) {
              ended = true;
              queue.push({ kind: 'status', state: 'retrying' });
              notify();
              return false;
            }
            queue.push({ kind: 'status', state: 'retrying' });
            notify();
            return false;
          }

          const result = await provider.ticker(query, ports);
          if (ended) return false;
          if (result.ok) {
            quoteAt = result.data.timestamp;
            if (emit('ticker', result.data) > 0) {
              notify();
              return true;
            }
          }
          if (!result.ok && (result.code === 'not-covered' || result.code === 'bad-args')) {
            ended = true;
            queue.push({ kind: 'status', state: 'retrying' });
            notify();
            return false;
          }
          queue.push({ kind: 'status', state: 'retrying' });
          notify();
          return false;
        } catch (error) {
          if (ended) return false;
          warn(`tencent ${channel} 读取失败:${error instanceof Error ? error.message : String(error)}`);
          queue.push({ kind: 'status', state: 'retrying' });
          notify();
          return false;
        }
      };

      const schedule = (): void => {
        if (ended) return;
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = undefined;
          kick();
        }, intervalOf());
        (timer as { unref?: () => void }).unref?.();
      };

      /** 每条在订的通道读一枪；正常只有一条。 */
      const readAll = async (): Promise<void> => {
        for (const channel of new Set(active.values())) await readChannel(channel);
      };

      /** 立刻读一枪再排下一枪；新通道订阅时用它，别让用户等一个轮询周期。 */
      const kick = (): void => {
        if (ended || reading) return;
        reading = true;
        void readAll().finally(() => {
          reading = false;
          schedule();
        });
      };

      const firstChannel = active.get(first.key);
      if (firstChannel === undefined) {
        throw Object.assign(new Error('tencent: 第一条 spec 不是 ticker/orderbook'), { code: 'bad-args' });
      }
      const firstRead = await readChannel(firstChannel);
      if (!firstRead) {
        const error = new Error(`tencent: ${first.series.symbol} 报价不可用`);
        throw Object.assign(error, { code: 'not-covered' });
      }
      schedule();

      const driver: ConnectionDriver = {
        ready: Promise.resolve(),
        subscribe(spec) {
          const channel = channelOf(spec);
          if (channel === undefined || active.has(spec.key)) return;
          active.set(spec.key, channel);
          kick();
        },
        unsubscribe(spec) {
          if (!active.delete(spec.key)) return;
          if (active.size === 0) {
            if (timer !== undefined) clearTimeout(timer);
            timer = undefined;
            return;
          }
          schedule();
        },
        frames: {
          async *[Symbol.asyncIterator]() {
            for (;;) {
              if (queue.length === 0) {
                if (ended) return;
                await new Promise<void>((resolve) => { wake = resolve; });
              }
              const frame = queue.shift();
              if (frame !== undefined) yield frame;
              else if (ended) return;
            }
          },
        },
        async close() {
          ended = true;
          if (timer !== undefined) clearTimeout(timer);
          timer = undefined;
          notify();
        },
      };
      return driver;
    },
  };
}
