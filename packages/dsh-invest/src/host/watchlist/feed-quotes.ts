/**
 * 自选的**真实行情来源**:走宿主已经存在的数据面(`HostFeed` + 工作区设置)。
 *
 * 这里不是另造一条取数链路,而是把「自选要的行情」翻译成宿主行情缓存认识的一次
 * 读取:
 *
 *  · venue / ticker 来自 `instrumentId`(`binance:BTCUSDT`);没有冒号时用当前
 *    工作区 settings 里的 `activeProvider` 补上 —— 与服务面/图表用的是同一份设置。
 *  · 价格与涨跌幅来自**日线**最近两根(收盘价与前一收盘价),分时来自最近 48 根
 *    小时线。两次读取都走 `HostFeed` 的 LRU/单飞/代理/限速,所以自选不会成为
 *    绕过服务面的第二条出站路径。
 *  · 单只票失败**不拖垮整批**:能取到的照常返回;全部失败才抛错,让
 *    `getQuotes` 折成 `quote-failed` 并显示可重试原因。
 *
 * @module dsh-invest/host/watchlist/feed-quotes
 */

import { homedir } from 'node:os';
import type { InvestSettings } from '../../shared/settings.ts';
import type { HostFeed } from '../feed/index.ts';
import type { InvestRuntime } from '../settings/runtime.ts';
import type {
  WatchlistQuote,
  WatchlistQuoteQuery,
  WatchlistQuoteSource,
  WatchlistScope,
} from '../../shared/watchlist.ts';

/** 这个来源的 id。 */
export const FEED_QUOTE_SOURCE_ID = 'dsh-invest:feed';

/** 行情由宿主 feed 提供;缓存超过这个时长就标 stale。 */
const STALE_AFTER_MS = 10 * 60_000;

/** 分时取多少根小时线。 */
const SPARK_BARS = 48;

/** 构造参数。 */
export interface FeedQuoteSourceOptions {
  /** 同一个工作区运行时(设置 + feed 按根缓存)。 */
  readonly runtime: Pick<InvestRuntime, 'read' | 'feed'>;
  /** 时钟(测试)。 */
  readonly now?: () => number;
  /** 诊断出口。 */
  readonly warn?: (message: string) => void;
}

/** 解析出来的 venue/ticker。 */
export interface ParsedInstrument {
  readonly venue: string;
  readonly ticker: string;
}

/**
 * 把 `instrumentId` 解析成 venue + ticker。
 *
 * 支持三种写法:`binance:BTCUSDT`、图表里的 `BINANCE.HOST:BTCUSDT`、以及裸
 * ticker(用当前 activeProvider 补 venue)。venue 统一小写、去掉 `.host` /
 * `direct:` 前缀 —— 这三种写法在宿主里指的是同一个源。
 * @param raw - 文档里的 instrumentId。
 * @param defaultVenue - 没有冒号时用的 venue。
 * @returns 解析结果;空串返回 undefined。
 */
export function parseInstrument(raw: string, defaultVenue: string): ParsedInstrument | undefined {
  const text = raw.trim();
  if (text === '') return undefined;
  const colon = text.indexOf(':');
  const rawVenue = colon < 0 ? defaultVenue : text.slice(0, colon);
  const ticker = (colon < 0 ? text : text.slice(colon + 1)).trim();
  if (ticker === '') return undefined;
  const venue = rawVenue
    .trim()
    .toLowerCase()
    .replace(/\.host$/, '')
    .replace(/^direct:/, '');
  if (venue === '') return undefined;
  return { venue, ticker: ticker.toUpperCase() };
}

/** 作用域 → 工作区线索(全局自选用 `~/.dsh-invest/settings.json`)。 */
function hintsFor(scope: WatchlistScope): { cwd: string } {
  return { cwd: scope.kind === 'global' ? homedir() : scope.workspace };
}

/**
 * 读一只票的真实行情。
 *
 * 日线只用最近两根:上一根收盘价就是「前收」,最后一根收盘价是现价 —— 这是
 * 日线能给出的、与交易所口径一致的涨跌幅。小时线只用于 sparkline,失败不影响
 * 报价(少一张走势图,不少一个价格)。
 * @param feed - 宿主行情缓存。
 * @param parsed - venue/ticker。
 * @param requested - 原始 instrumentId(放回 quote,保证 Map 对得上)。
 * @param fetchedAt - 取数时刻。
 * @param warn - 诊断出口。
 * @returns 行情。
 */
async function quoteOf(
  feed: HostFeed,
  parsed: ParsedInstrument,
  requested: string,
  fetchedAt: number,
  warn: (message: string) => void,
): Promise<WatchlistQuote> {
  const daily = await feed.bars({
    venue: parsed.venue,
    ticker: parsed.ticker,
    timeframe: 'D',
    limit: 2,
  });
  const bars = daily.bars;
  const last = bars.at(-1);
  if (last === undefined) throw new Error(`${parsed.venue}:${parsed.ticker} 没有日线数据`);
  const previous = bars.at(-2) ?? last;
  const price = last.close;
  const prevClose = previous.close;
  const chg = price - prevClose;
  const pct = prevClose === 0 ? 0 : (chg / prevClose) * 100;

  let spark: number[] | undefined;
  try {
    const hourly = await feed.bars({
      venue: parsed.venue,
      ticker: parsed.ticker,
      timeframe: '60',
      limit: SPARK_BARS,
    });
    spark = hourly.bars.map((bar) => bar.close);
  } catch (error) {
    warn(`[dsh-invest] 自选 ${requested} 的分时读取失败(报价保留):${String(error)}`);
  }

  return {
    instrumentId: requested as never,
    code: parsed.ticker,
    name: parsed.ticker,
    market: parsed.venue.toUpperCase(),
    price,
    prevClose,
    pct,
    chg,
    ...(spark === undefined ? {} : { spark }),
    providerId: FEED_QUOTE_SOURCE_ID,
    asOf: daily.asOf,
    fetchedAt,
    stale: fetchedAt - daily.asOf > STALE_AFTER_MS,
  };
}

/**
 * 造一个走宿主真实数据面的自选行情来源。
 * @param options - 工作区运行时与时钟。
 * @returns quote source。
 */
export function createFeedQuoteSource(options: FeedQuoteSourceOptions): WatchlistQuoteSource {
  const now = options.now ?? (() => Date.now());
  const warn = options.warn ?? (() => { /* 没有诊断出口时静默 */ });

  return {
    id: FEED_QUOTE_SOURCE_ID,
    async quote(query: WatchlistQuoteQuery): Promise<readonly WatchlistQuote[]> {
      if (query.instrumentIds.length === 0) return [];
      const hints = hintsFor(query.scope);
      let settings: InvestSettings;
      try {
        settings = await options.runtime.read(hints);
      } catch {
        // 设置读不到时仍然可以试默认 venue;真正的失败会由 feed 的 not-covered 说出。
        settings = { activeProvider: 'binance' } as InvestSettings;
      }
      const defaultVenue = settings.activeProvider;
      const feed = await options.runtime.feed(hints);
      const fetchedAt = now();
      const settled = await Promise.allSettled(query.instrumentIds.map(async (raw) => {
        const parsed = parseInstrument(String(raw), defaultVenue);
        if (parsed === undefined) throw new Error(`instrumentId 不合法:${String(raw)}`);
        return quoteOf(feed, parsed, String(raw), fetchedAt, warn);
      }));
      const quotes: WatchlistQuote[] = [];
      const errors: string[] = [];
      for (const result of settled) {
        if (result.status === 'fulfilled') quotes.push(result.value);
        else errors.push(result.reason instanceof Error ? result.reason.message : String(result.reason));
      }
      if (quotes.length === 0 && errors.length > 0) {
        throw new Error(errors[0]);
      }
      return quotes;
    },
  };
}
