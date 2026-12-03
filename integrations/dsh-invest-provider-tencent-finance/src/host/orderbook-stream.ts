/**
 * 腾讯 A 股的行情轮询切面：`ticker`、`orderbook`、`trades` 各自一条按标的的连接。
 *
 * 三个通道分开连接：盘口的读取要拿名称/五档（失败会回退），ticker 只读报价，
 * 逐笔只读成交明细；一条出问题时不该连累另一条。上游没有推送，都按 HTTP 轮询：
 * ticker 5s、盘口与逐笔 3s，行情时间不再前进（休市/停牌）时降到 60s。
 * 连接/宽限/重连仍归 Hub。
 *
 * 逐笔的翻页与「最新一屏」在 `ticks.ts` 里；这里只管把新成交变成帧。
 *
 * @module dsh-invest-provider-tencent-finance/host/orderbook-stream
 */

import type {
  Bar,
  ConnectionDriver,
  ConnectionInit,
  DepthSnapshot,
  DetailPorts,
  HistoryFacet,
  StreamFacet,
  StreamFrame,
  StreamSpec,
  StreamTicker,
  StreamTrade,
} from 'dsh-invest';
import { tencentHistoryFacet } from './facets.ts';
import { symbolOf, tencentQuoteReader, type TencentQuoteReader } from './detail.ts';
import { tencentTickReader, tickDayOf, tickTimeOf, TICK_PAGE_SIZE, type TencentTickReader } from './ticks.ts';

const ORDERBOOK_INTERVAL_MS = 3_000;
const TICKER_INTERVAL_MS = 5_000;
/** 逐笔是约 3 秒一笔的分笔，轮询跟上游粒度对齐。 */
const TRADES_INTERVAL_MS = 3_000;
/** 休市/停牌时行情时间不再前进，60s 一枪足够；行情一动就回到正常间隔。 */
const IDLE_INTERVAL_MS = 60_000;
/** 报价/成交时间落后这么久就按「没在动」处理。 */
const IDLE_AFTER_MS = 5 * 60_000;
/**
 * 冷启动回填多少笔。
 *
 * 客户端只留 60 笔，而 `trades` 的 journal 窗口是 64 帧 —— 整日几千笔一次性灌进去
 * 只会溢出重来，所以只发最新一屏。
 */
const TRADE_TAIL = 60;
/** 一次轮询最多往后补几页；3 秒内不可能长出新的一页以上。 */
const TRADE_PAGE_SLACK = 2;
/**
 * K 线每个周期多久读一枪。
 *
 * 分钟线在形成中会变，按周期放大间隔；日/周/月只在收盘后定稿，60s 已经足够快。
 */
const BAR_INTERVALS: Readonly<Record<string, number>> = Object.freeze({
  '1m': 5_000,
  '5m': 10_000,
  '15m': 20_000,
  '30m': 30_000,
  '60m': 30_000,
  '1d': 60_000,
  '1w': 120_000,
  '1M': 120_000,
});
/** K 线这么久没变就按休市处理。 */
const BAR_IDLE_AFTER_MS = 5 * 60_000;
/** 休市后多久读一枪：数据不会变，读的只是「开没开」。 */
const BAR_IDLE_INTERVAL_MS = 5 * 60_000;
/** 一枪读最后几根：最后一根在形成，前一根等它定稿。 */
const BAR_TAIL = 2;

/** 本切面轮询的通道。 */
type PolledChannel = 'bars' | 'ticker' | 'orderbook' | 'trades';

export interface TencentOrderBookOptions {
  readonly intervalMs?: number;
  /** 只有 `ticker` 在订时的间隔；缺省 5s。 */
  readonly tickerIntervalMs?: number;
  readonly warn?: (message: string) => void;
  /** 测试注入；缺省用 tencentQuoteReader。 */
  readonly provider?: TencentQuoteReader;
  /** 测试注入；缺省用 tencentTickReader。 */
  readonly ticks?: TencentTickReader;
  /** K 线读取面；缺省用与 venue 同一份 `tencentHistoryFacet()`。 */
  readonly history?: HistoryFacet;
}

function channelOf(spec: StreamSpec): PolledChannel | undefined {
  return spec.channel === 'bars' || spec.channel === 'ticker' || spec.channel === 'orderbook' || spec.channel === 'trades'
    ? spec.channel
    : undefined;
}

/** 契约 `Bar` → 图表订阅的 `FeedBar` 形态（`time` 而不是 `eventTime`）。 */
function frameBarOf(bar: Bar): Record<string, number> {
  return {
    time: bar.eventTime,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    ...(bar.volume === undefined ? {} : { volume: bar.volume }),
    ...(bar.amount === undefined ? {} : { quoteVolume: bar.amount }),
  };
}

function portOf(init: ConnectionInit, warn: (message: string) => void): DetailPorts {
  return {
    fetchJson: init.port.fetchJson as DetailPorts['fetchJson'],
    now: Date.now,
    warn,
  };
}

/**
 * 造腾讯的行情切面（`ticker` + `orderbook` + `trades`，各一条独立连接）。
 * @param options - 轮询间隔与诊断出口。
 * @returns `stream` 切面。
 */
export function createTencentOrderBookStream(options: TencentOrderBookOptions = {}): StreamFacet {
  const orderbookInterval = options.intervalMs ?? ORDERBOOK_INTERVAL_MS;
  const tickerInterval = options.tickerIntervalMs ?? TICKER_INTERVAL_MS;
  const warn = options.warn ?? (() => {});
  const provider = options.provider ?? tencentQuoteReader();
  const ticks = options.ticks ?? tencentTickReader;
  const history = options.history ?? tencentHistoryFacet();

  return {
    caps: {
      channels: ['bars', 'ticker', 'orderbook', 'trades'],
      timeframes: history.caps.timeframes,
      unwatch: true,
      // 一条逻辑连接只装一个标的的一个通道、一个周期；Hub 的 connKey 因此按它们分开。
      connKey: (spec) => (spec.channel === 'bars'
        ? `tencent#bars#${spec.series.symbol}#${spec.series.timeframe}`
        : `tencent#${spec.channel}#${spec.series.symbol}`),
    },

    async connect(init) {
      const first = init.specs[0];
      if (first === undefined) throw Object.assign(new Error('tencent: 这条连接没有可用的 spec'), { code: 'bad-args' });
      const active = new Map<string, PolledChannel>();
      for (const spec of init.specs) {
        const channel = channelOf(spec);
        if (channel !== undefined) active.set(spec.key, channel);
      }
      if (active.size === 0) throw Object.assign(new Error('tencent: 没有 bars/ticker/orderbook/trades spec'), { code: 'bad-args' });
      const firstChannel = active.get(first.key);
      if (firstChannel === undefined) {
        throw Object.assign(new Error('tencent: 第一条 spec 不在本连接上'), { code: 'bad-args' });
      }
      // 报价类通道共用同一个报价读取面；K 线走 history，由它自己的符号规则判断。
      if (firstChannel !== 'bars' && !provider.accepts({ venue: first.series.venue, ticker: first.series.symbol })) {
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
      /**
       * 逐笔的交易日：上游只给 `HH:MM:SS`，日期必须取自报价快照。
       * 开盘前上游可能还挂着上一交易日的明细，用本地时钟会让整屏成交标错日。
       */
      let tickDay: string | undefined;
      /** 已发出的最大序号；`-1` = 还没发过。 */
      let tickSeq = -1;
      /**
       * 已发出的最新一笔的 `HH:MM:SS`。
       *
       * 认「换日」不能看序号：新一天从 0 重来，很可能比昨天的游标还小、也可能正好撞上，
       * 两种都不保险。时刻反而干净 —— 新一天最早的一笔（09:25）一定早于昨天收盘那笔。
       */
      let lastClock: string | undefined;
      /** 当前已知的末页；稳态只重读它。 */
      let tickPage = 0;
      /** 最近一次**收到新成交**的时刻；成交停了（休市/停牌）就降频。 */
      let lastTickAt: number | undefined;
      /**
       * 逐笔通道可用。
       *
       * 「当日还没有成交」不是「这个源不支持」：开盘前连上一整天都没有明细，
       * 把它报成 `not-covered` 会让界面把逐笔列永久隐藏（客户端只认一次）。
       */
      let tradesUsable = true;
      /** 已经发出去的 bar 签名（按起始时刻）；值没变就不再发。 */
      const barsPushed = new Map<number, string>();
      /** 最近一次 K 线内容变化的时刻；不变就按休市降频。 */
      let barsChangedAt = Date.now();
      const notify = (): void => { wake?.(); wake = undefined; };
      const hasChannel = (channel: PolledChannel): boolean => [...active.values()].includes(channel);
      const hasOrderBook = (): boolean => hasChannel('orderbook');
      const idle = (): boolean => {
        if (hasChannel('bars')) return Date.now() - barsChangedAt > BAR_IDLE_AFTER_MS;
        if (hasOrderBook()) return marketClosed;
        if (hasChannel('trades')) return lastTickAt !== undefined && Date.now() - lastTickAt > IDLE_AFTER_MS;
        return quoteAt !== undefined && Date.now() - quoteAt > IDLE_AFTER_MS;
      };
      const intervalOf = (): number => {
        if (hasChannel('bars')) {
          if (idle()) return BAR_IDLE_INTERVAL_MS;
          return BAR_INTERVALS[first.series.timeframe] ?? 60_000;
        }
        if (idle()) return IDLE_INTERVAL_MS;
        if (hasOrderBook()) return orderbookInterval;
        return hasChannel('trades') ? TRADES_INTERVAL_MS : tickerInterval;
      };

      const emitEach = (channel: PolledChannel, payloads: readonly unknown[]): number => {
        let queued = 0;
        for (const payload of payloads) {
          for (const [key, one] of active) {
            if (one !== channel) continue;
            queue.push({ kind: 'frame', key, payload });
            queued += 1;
          }
        }
        return queued;
      };

      const emit = (channel: PolledChannel, payload: unknown): number => emitEach(channel, [payload]);

      /**
       * 读逐笔：冷启动（还没有交易日）先拿快照定日、二分找末页、回填最新一屏；
       * 之后每次从已知末页往后读，只发序号更新的那些。
       * @returns 这一枪是否给了帧。
       */
      const readTrades = async (
        query: { readonly venue: string; readonly ticker: string; readonly locale: 'zh' },
      ): Promise<boolean> => {
        const symbol = symbolOf(first.series.symbol);
        if (symbol === undefined) {
          tradesUsable = false;
          ended = true;
          queue.push({ kind: 'status', state: 'retrying' });
          notify();
          return false;
        }

        if (tickDay === undefined) {
          const quote = await provider.ticker(query, ports);
          if (ended) return false;
          if (!quote.ok) {
            if (quote.code === 'not-covered' || quote.code === 'bad-args') {
              tradesUsable = false;
              ended = true;
              queue.push({ kind: 'status', state: 'retrying' });
              notify();
              return false;
            }
            queue.push({ kind: 'status', state: 'retrying' });
            notify();
            return false;
          }
          const day = tickDayOf(quote.data.timestamp);
          if (day === undefined) {
            queue.push({ kind: 'status', state: 'retrying' });
            notify();
            return false;
          }
          tickDay = day;
          tickPage = await ticks.findLastPage(ports, symbol) ?? 0;
        }

        const day = tickDay;
        if (day === undefined) return false;
        const payloads: StreamTrade[] = [];
        // 上界先钉住：循环里 `tickPage` 会前进，条件里读它会变成不封顶。
        const until = tickPage + TRADE_PAGE_SLACK;
        for (let page = tickPage; page <= until; page += 1) {
          const one = await ticks.readPage(ports, symbol, page);
          if (ended || one === undefined) break;
          // 换日：丢掉这一页，下一枪按冷启动重定日。
          const newest = one.ticks[one.ticks.length - 1];
          if (newest !== undefined && lastClock !== undefined && newest.clock < lastClock) {
            tickDay = undefined;
            tickSeq = -1;
            tickPage = 0;
            lastClock = undefined;
            return false;
          }
          tickPage = page;
          const fresh = one.ticks.filter((tick) => tick.seq > tickSeq);
          if (fresh.length > 0) {
            tickSeq = fresh[fresh.length - 1]!.seq;
            lastClock = fresh[fresh.length - 1]!.clock;
            lastTickAt = Date.now();
            for (const tick of fresh.length > TRADE_TAIL ? fresh.slice(-TRADE_TAIL) : fresh) {
              payloads.push({
                id: String(tick.seq),
                price: tick.price,
                // 逐笔的量是手（科创板在这一路也是手，与 K 线不同），`amount` 要股。
                amount: tick.volume * 100,
                ...(tick.side === undefined ? {} : { side: tick.side }),
                timestamp: tickTimeOf(day, tick.clock),
              });
            }
          }
          // 末页没满说明后面还没有新页。
          if (one.ticks.length < TICK_PAGE_SIZE) break;
        }
        if (payloads.length === 0) return false;
        if (emitEach('trades', payloads) === 0) return false;
        notify();
        return true;
      };

      /** K 线通道可用；上游明确说没有时置 false，让第一条读把它折成 not-covered。 */
      let barsUsable = true;

      /** 读一枪 K 线；只把内容变了的那些发出去。 */
      const readBars = async (): Promise<boolean> => {
        if (ended) return false;
        try {
          const page = await history.fetch({
            series: first.series,
            limit: BAR_TAIL,
            to: Date.now(),
          }, init.port);
          if (ended) return false;
          let changed = false;
          for (const bar of page.bars) {
            const payload = frameBarOf(bar);
            const signature = JSON.stringify(payload);
            if (barsPushed.get(bar.eventTime) === signature) continue;
            barsPushed.set(bar.eventTime, signature);
            if (emit('bars', payload) > 0) changed = true;
          }
          if (!changed) return false;
          barsChangedAt = Date.now();
          // 游标只留最近几根：下一次读到的仍会是尾部，旧的签名没有用处。
          if (barsPushed.size > 8) {
            const keep = [...barsPushed.keys()].sort((a, b) => b - a).slice(0, 4);
            for (const at of [...barsPushed.keys()]) if (!keep.includes(at)) barsPushed.delete(at);
          }
          notify();
          return true;
        } catch (error) {
          if (ended) return false;
          const code = (error as { code?: unknown } | null)?.code;
          if (code === 'not-covered' || history.classifyError?.(error) === 'not-covered') {
            barsUsable = false;
          } else {
            warn(`tencent bars 读取失败:${error instanceof Error ? error.message : String(error)}`);
          }
          queue.push({ kind: 'status', state: 'retrying' });
          notify();
          return false;
        }
      };

      /** 读一个通道；至少给一条帧时返回 true。 */
      const readChannel = async (channel: PolledChannel): Promise<boolean> => {
        if (ended) return false;
        const query = { venue: first.series.venue, ticker: first.series.symbol, locale: 'zh' } as const;
        try {
          if (channel === 'bars') return await readBars();
          if (channel === 'trades') return await readTrades(query);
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

      const firstRead = await readChannel(firstChannel);
      // 逐笔空屏、K 线还没开盘都属于正常状态，只有上游明确拒绝才算不覆盖。
      const emptyIsFine = (firstChannel === 'trades' && tradesUsable)
        || (firstChannel === 'bars' && barsUsable);
      if (!firstRead && !emptyIsFine) {
        const error = new Error(`tencent: ${first.series.symbol} 报价不可用`);
        throw Object.assign(error, { code: 'not-covered' });
      }
      if (hasChannel('bars') && !barsUsable) {
        throw Object.assign(new Error(`tencent: ${first.series.symbol} ${first.series.timeframe} 没有可推送的 K 线`), { code: 'not-covered' });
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
