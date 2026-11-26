/**
 * 详情实例提供给插件 tab 的只读行情端口。
 *
 * 与图表贡献的 `MarketApi` 同形：bars 走详情 bars 的宿主/直连 provider，
 * subscribe 复用页面唯一的行情 WS。插件因此不需要自己解析 venue，也不该
 * 自己 fetch 上游。
 *
 * @module dsh-invest/client/instrument/market
 */

import type { MarketApi } from '../../shared/chart-contributions/types.ts';
import { timeframeOfVela } from '../../shared/invest/timeframe.ts';
import type { ContractSpec, MarketFamily } from '../../shared/invest/identity.ts';
import { sharedMarketStream } from '../chart/market-stream.ts';
import { muxMarketPort } from '../mux/port.ts';
import { marketIdentityOfKey } from '../chart/venue-market.ts';
import { detailProviderOf, loadDetailBars } from '../detail-bars.ts';

/**
 * 拆 ticker 上的市场前缀（`linear-usdt:BTCUSDT`）。
 *
 * 只剥**认得的**市场键；`BTC/USDT:USDT` 这种结算段不是市场，原样保留。没有前缀时
 * 用调用方给的 `market` 兜底（agent 的 detail.open 会带）。
 */
export function marketOfTicker(
  ticker: string,
  market?: string,
): { ticker: string; family?: MarketFamily; contract?: ContractSpec } {
  const at = ticker.indexOf(':');
  if (at > 0) {
    const identity = marketIdentityOfKey(ticker.slice(0, at));
    if (identity !== undefined) {
      return {
        ticker: ticker.slice(at + 1),
        family: identity.family,
        ...(identity.contract === undefined ? {} : { contract: identity.contract }),
      };
    }
  }
  const fallback = market === undefined ? undefined : marketIdentityOfKey(market);
  return {
    ticker,
    ...(fallback === undefined ? {} : { family: fallback.family, ...(fallback.contract === undefined ? {} : { contract: fallback.contract }) }),
  };
}

/**
 * 造一个详情行情端口。
 * @returns `MarketApi`；bars 与订阅都复用详情页已有的数据面。
 */
export function createDetailMarketApi(): MarketApi {
  return {
    async bars({ venue, ticker, timeframe, limit, from, to }) {
      const range = {
        ...(limit === undefined ? {} : { limit }),
        ...(from === undefined ? {} : { from }),
        ...(to === undefined ? {} : { to }),
      };
      return loadDetailBars(
        `${venue}:${ticker}`,
        timeframe,
        Object.keys(range).length === 0 ? {} : range,
      );
    },
    async symbols() {
      return [];
    },
    async symbolInfo() {
      return undefined;
    },
    async capabilities() {
      return { enumerate: false, stream: true, symbolInfo: false };
    },
    book(query, onBook, onError) {
      if (muxMarketPort() === undefined) return undefined;
      const market = marketOfTicker(query.ticker);
      return sharedMarketStream().subscribeBook({
        venue: query.venue,
        ticker: market.ticker,
        ...(query.session === undefined ? {} : { session: query.session }),
        ...(market.family === undefined ? {} : { family: market.family }),
        ...(market.contract === undefined ? {} : { contract: market.contract }),
      }, onBook, onError);
    },
    subscribe({ venue, ticker, timeframe }, onBar) {
      const market = marketOfTicker(ticker);
      const resolution = timeframeOfVela(timeframe) ?? timeframe;
      return sharedMarketStream().subscribe({
        venue,
        ticker: market.ticker,
        timeframe: resolution,
        ...(market.family === undefined ? {} : { family: market.family }),
        ...(market.contract === undefined ? {} : { contract: market.contract }),
      }, onBar, () => {
        // 推送失败时保留已有 bars;下一次重连会重新订阅。
      });
    },
  };
}

/** 取某个 venue 的 provider（诊断/测试用）。 */
export { detailProviderOf };
