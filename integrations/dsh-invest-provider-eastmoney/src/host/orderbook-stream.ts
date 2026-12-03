/**
 * 东财的行情轮询切面：`ticker` 与 `orderbook` 各走一条按标的的连接。
 *
 * 上游只有 HTTP 快照，没有推送。两路**分开 connKey**：东财的盘口只认场内 ETF
 * （个股是 `not-covered`），共用一个连接会让一条盘口订阅把 ticker 一起拖垮。
 *
 * @module dsh-invest-provider-eastmoney/host/orderbook-stream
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
} from 'dsh-invest';
import { eastmoneyQuoteReader, type EastmoneyQuoteReader } from './detail.ts';
import { eastmoneyHistoryFacet } from './facets.ts';
import { pacedFetch } from './pacing.ts';

const INTERVAL_MS = 3_000;
const TICKER_INTERVAL_MS = 5_000;
/**
 * K 线每个周期多久读一枪。
 *
 * 分钟线在形成中会变，按周期放大间隔；日/周/月只在收盘后定稿，60s–120s 足够。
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
/** 休市后多久读一枪。 */
const BAR_IDLE_INTERVAL_MS = 5 * 60_000;
/** 一枪读最后几根：最后一根在形成，前一根等它定稿。 */
const BAR_TAIL = 2;

/** 本切面轮询的通道。 */
type PolledChannel = 'bars' | 'ticker' | 'orderbook';

export interface EastmoneyOrderBookOptions {
  readonly intervalMs?: number;
  /** 只有 `ticker` 在订时的间隔；缺省 5s。 */
  readonly tickerIntervalMs?: number;
  readonly warn?: (message: string) => void;
  /** 测试注入；缺省用 eastmoneyDetailProvider。 */
  readonly provider?: EastmoneyQuoteReader;
  /** 这个流切面属于哪个 venue（东财按 venue 拆了历史切面）。 */
  readonly venue?: string;
  /** K 线读取面；缺省按 `venue` 造一份 `eastmoneyHistoryFacet`。 */
  readonly history?: HistoryFacet;
}

function channelOf(spec: StreamSpec): PolledChannel | undefined {
  return spec.channel === 'bars' || spec.channel === 'ticker' || spec.channel === 'orderbook'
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
    fetchJson: pacedFetch(init.port.fetchJson) as DetailPorts['fetchJson'],
    now: Date.now,
    warn,
  };
}

/**
 * 造东财的行情切面（`ticker` + `orderbook`）。
 * @param options - 轮询间隔与诊断出口。
 * @returns `stream` 切面。
 */
export function createEastmoneyOrderBookStream(options: EastmoneyOrderBookOptions = {}): StreamFacet {
  const intervalMs = options.intervalMs ?? INTERVAL_MS;
  const tickerIntervalMs = options.tickerIntervalMs ?? TICKER_INTERVAL_MS;
  const warn = options.warn ?? (() => {});
  const provider = options.provider ?? eastmoneyQuoteReader();
  const history = options.history ?? eastmoneyHistoryFacet(options.venue ?? 'eastmoney.sh.stock');

  return {
    caps: {
      channels: ['bars', 'ticker', 'orderbook'],
      timeframes: history.caps.timeframes,
      unwatch: true,
      // 一条逻辑连接只装一个标的的一个通道、一个周期；Hub 的 connKey 因此按它们分开。
      connKey: (spec) => (spec.channel === 'bars'
        ? `${spec.series.venue}#bars#${spec.series.symbol}#${spec.series.timeframe}`
        : `${spec.series.venue}#${spec.channel}#${spec.series.symbol}`),
    },

    async connect(init) {
      const first = init.specs[0];
      if (first === undefined) throw Object.assign(new Error('eastmoney: 这条连接没有可用的 spec'), { code: 'bad-args' });
      const active = new Map<string, PolledChannel>();
      for (const spec of init.specs) {
        const channel = channelOf(spec);
        if (channel !== undefined) active.set(spec.key, channel);
      }
      if (active.size === 0) throw Object.assign(new Error('eastmoney: 没有 bars/ticker/orderbook spec'), { code: 'bad-args' });
      const firstChannel = active.get(first.key);
      if (firstChannel === undefined) {
        throw Object.assign(new Error('eastmoney: 第一条 spec 不在本连接上'), { code: 'bad-args' });
      }
      // 报价类通道共用同一个报价读取面；K 线走 history，由它自己的符号规则判断。
      if (firstChannel !== 'bars' && !provider.accepts({ venue: first.series.venue, ticker: first.series.symbol })) {
        throw Object.assign(new Error(`eastmoney: 不提供 ${first.series.symbol} 的报价`), { code: 'not-covered' });
      }
      const ports = portOf(init, warn);
      const queue: StreamFrame[] = [];
      let wake: (() => void) | undefined;
      let ended = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      /** 一枪在读；新通道订阅撞上在飞的读取时不再另发一枪。 */
      let reading = false;
      /** 已经发出去的 bar 签名（按起始时刻）；值没变就不再发。 */
      const barsPushed = new Map<number, string>();
      /** 最近一次 K 线内容变化的时刻；不变就按休市降频。 */
      let barsChangedAt = Date.now();
      /** K 线通道可用；上游明确说没有时置 false。 */
      let barsUsable = true;
      const notify = (): void => { wake?.(); wake = undefined; };
      const hasChannel = (channel: PolledChannel): boolean => [...active.values()].includes(channel);
      const intervalOf = (): number => {
        if (hasChannel('bars')) {
          if (Date.now() - barsChangedAt > BAR_IDLE_AFTER_MS) return BAR_IDLE_INTERVAL_MS;
          return BAR_INTERVALS[first.series.timeframe] ?? 60_000;
        }
        return hasChannel('orderbook') ? intervalMs : tickerIntervalMs;
      };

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
            for (const [key, one] of active) {
              if (one !== 'bars') continue;
              queue.push({ kind: 'frame', key, payload });
              changed = true;
            }
          }
          if (!changed) return false;
          barsChangedAt = Date.now();
          // 游标只留最近几根：下一次读到的仍会是尾部。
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
            warn(`eastmoney bars 读取失败:${error instanceof Error ? error.message : String(error)}`);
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
          const result = channel === 'orderbook'
            ? await provider.depth(query, ports)
            : await provider.ticker(query, ports);
          if (ended) return false;
          if (result.ok) {
            const payload: DepthSnapshot | StreamTicker = result.data;
            let queued = 0;
            for (const [key, one] of active) {
              if (one !== channel) continue;
              queue.push({ kind: 'frame', key, payload });
              queued += 1;
            }
            if (queued > 0) {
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
          warn(`eastmoney ${channel} 读取失败:${error instanceof Error ? error.message : String(error)}`);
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

      /** 立刻读一枪再排下一枪；新通道订阅时用它。 */
      const kick = (): void => {
        if (ended || reading) return;
        reading = true;
        void readAll().finally(() => {
          reading = false;
          schedule();
        });
      };

      const firstRead = await readChannel(firstChannel);
      // 还没开盘的 K 线是正常状态；只有上游明确拒绝才算不覆盖。
      if (!firstRead && firstChannel !== 'bars') {
        const error = new Error(`eastmoney: ${first.series.symbol} 报价不可用`);
        throw Object.assign(error, { code: 'not-covered' });
      }
      if (hasChannel('bars') && !barsUsable) {
        throw Object.assign(new Error(`eastmoney: ${first.series.symbol} ${first.series.timeframe} 没有可推送的 K 线`), { code: 'not-covered' });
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
