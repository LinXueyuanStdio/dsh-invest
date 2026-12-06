/**
 * Polymarket 的 manifest:一个身份 + 四个切面。
 *
 * 身份(`polymarket` / 预测市场)只在这里出现一次;核心把 catalog / history /
 * snapshot / detail 投影成旧的 `Venue` 与详情面,图表、自选与设置页一行不改。
 *
 * 四个切面**共用同一个 token 回查器**:目录读到的 token id 直接喂给历史,
 * 于是「从目录点开一张图」不会再多打一次 Gamma。
 *
 * @module dsh-invest-provider-polymarket/shared/manifest
 */

import type { DataKind, ExecutionFacet, LakeFacet, QuoteFacet, QuoteRow, QuoteTarget, SnapshotFacet, VenueManifest } from 'dsh-invest';
import { TWENTY_FOUR_SEVEN_CALENDAR } from './calendar.ts';
import { executorIdOf } from 'dsh-invest/identity';
import { createPolymarketCatalog } from '../host/catalog.ts';
import { createPolymarketDetail } from '../host/detail.ts';
import { createPolymarketHistory } from '../host/history.ts';
import { createPolymarketSnapshot } from '../host/snapshot.ts';
import { createPolymarketStream } from '../host/stream.ts';
import { createPolymarketDriver } from '../host/lake.ts';
import { createPolymarketPaperExecutor } from '../host/paper.ts';
import { acceptsPolymarketTicker } from '../host/symbol.ts';
import { createTokenResolver } from '../host/tokens.ts';
import {
  ASSET_CLASS,
  HISTORY_MIN_INTERVAL_MS,
  HISTORY_RETRY_DELAY_MS,
  MARKET_DISPLAY,
  MARKET_KEY,
  MARKET_TYPE,
  VENUE_DESCRIPTION,
  VENUE_ID,
  VENUE_LABEL,
  VENUE_LINKS,
  VENUE_ORDER,
} from './descriptor.ts';

/** manifest 工厂的可注入面(测试与代理镜像用)。 */
export interface PolymarketManifestOptions {
  /** Gamma origin。 */
  readonly gammaBase?: string;
  /** CLOB origin。 */
  readonly clobBase?: string;
  /** 目录读几页。 */
  readonly pages?: number;
  /** 时钟;测试注入固定值。 */
  readonly now?: () => number;
  /** CLOB 行情 WS origin;测试注入。 */
  readonly wsUrl?: string;
  /** 诊断出口(目录提前结束时说明一次)。 */
  readonly warn?: (message: string) => void;
}

/**
 * Polymarket 的注册项。
 * @param options - origin、页数、时钟与诊断出口。
 * @returns 单元素数组(一个 venue 一份 manifest)。
 */
/** 把 venue 级快照显式适配成批量报价面。 */
function quoteOf(snapshot: SnapshotFacet): QuoteFacet {
  return {
    caps: { markets: snapshot.caps.markets },
    async quote(targets, port) {
      const page = await snapshot.read(port);
      const byTicker = new Map(page.tickers.map((ticker) => [ticker.ticker, ticker]));
      const rows: QuoteRow[] = [];
      const missing: QuoteTarget[] = [];
      for (const target of targets) {
        const quote = byTicker.get(target.ticker);
        if (quote === undefined) {
          missing.push(target);
          continue;
        }
        rows.push({
          ...target,
          price: quote.price,
          ...(quote.changePct === undefined ? {} : { pct: quote.changePct }),
          ...(quote.quoteVolume === undefined ? {} : { amount: quote.quoteVolume }),
          timestamp: page.asOf,
        });
      }
      return { rows, asOf: page.asOf, ...(missing.length === 0 ? {} : { missing }) };
    },
  };
}

export function polymarketManifests(options: PolymarketManifestOptions = {}): readonly VenueManifest[] {
  const resolver = createTokenResolver({
    ...(options.gammaBase === undefined ? {} : { base: options.gammaBase }),
  });
  const pages = options.pages;
  const warn = options.warn;
  const now = options.now;

  return [{
    id: VENUE_ID,
    display: VENUE_LABEL,
    description: VENUE_DESCRIPTION,
    assetClass: ASSET_CLASS,
    marketType: MARKET_TYPE,
    order: VENUE_ORDER,
    defaultMarket: MARKET_KEY,
    links: VENUE_LINKS,
    markets: [{
      // 预测市场是核心的独立家族(事件合约),不是伪装的现货:
      // `marketKey('prediction')` 让身份、筛选与自选分组都不再把它当币价。
      family: 'prediction',
      display: MARKET_DISPLAY,
      // 24/7 连续市场:没有收盘时刻,所以不声明 clock。
      symbols: { matches: acceptsPolymarketTicker },
    }],
    facets: {
      catalog: createPolymarketCatalog({
        ...(options.gammaBase === undefined ? {} : { base: options.gammaBase }),
        ...(pages === undefined ? {} : { pages }),
        ...(warn === undefined ? {} : { warn }),
        resolver,
      }),
      history: createPolymarketHistory({
        ...(options.gammaBase === undefined ? {} : { gammaBase: options.gammaBase }),
        ...(options.clobBase === undefined ? {} : { base: options.clobBase }),
        ...(now === undefined ? {} : { now }),
        minIntervalMs: HISTORY_MIN_INTERVAL_MS,
        retryDelayMs: HISTORY_RETRY_DELAY_MS,
        resolver,
      }),
      lake: polymarketLake(options, resolver),
      execution: polymarketExecution(),
      snapshot: createPolymarketSnapshot({
        ...(options.gammaBase === undefined ? {} : { base: options.gammaBase }),
        ...(pages === undefined ? {} : { pages }),
        ...(now === undefined ? {} : { now }),
        resolver,
      }),
      quote: quoteOf(createPolymarketSnapshot({
        ...(options.gammaBase === undefined ? {} : { base: options.gammaBase }),
        ...(pages === undefined ? {} : { pages }),
        ...(now === undefined ? {} : { now }),
        resolver,
      })),
      detail: createPolymarketDetail({
        ...(options.gammaBase === undefined ? {} : { base: options.gammaBase }),
        ...(now === undefined ? {} : { now }),
      }),
      stream: createPolymarketStream({
        resolver,
        ...(options.wsUrl === undefined ? {} : { wsUrl: options.wsUrl }),
        ...(warn === undefined ? {} : { warn }),
      }),
    },
  }];
}

/** 湖切面：概率 K 线只回填 1h/4h/1d；目录与历史复用同一份 resolver。 */
function polymarketLake(options: PolymarketManifestOptions, resolver: ReturnType<typeof createTokenResolver>): LakeFacet {
  return {
    caps: {
      markets: [MARKET_KEY],
      kinds: ['trade'],
      weightPerMinute: 30,
      calendars: { [MARKET_KEY]: TWENTY_FOUR_SEVEN_CALENDAR },
    },
    map: { venue: VENUE_ID, marketType: MARKET_KEY },
    create(port) {
      const bars = createPolymarketDriver(port, {
        catalog: {
          ...(options.gammaBase === undefined ? {} : { base: options.gammaBase }),
          ...(options.pages === undefined ? {} : { pages: options.pages }),
          ...(options.warn === undefined ? {} : { warn: options.warn }),
          resolver,
        },
        history: {
          ...(options.clobBase === undefined ? {} : { base: options.clobBase }),
          ...(options.gammaBase === undefined ? {} : { gammaBase: options.gammaBase }),
          ...(options.now === undefined ? {} : { now: options.now }),
          resolver,
        },
      });
      const driver: {
        readonly id: string;
        readonly marketTypes: readonly string[];
        readonly kinds: readonly DataKind[];
        readonly timeframes: typeof bars.timeframes;
        readonly bars: typeof bars;
      } = {
        id: bars.id,
        marketTypes: bars.marketTypes,
        kinds: bars.kinds,
        timeframes: bars.timeframes,
        bars,
      };
      return driver;
    },
  };
}

/** 执行切面：只有本地模拟盘（Polymarket 没有公开下单 API）。 */
function polymarketExecution(): ExecutionFacet {
  return {
    perMarket: true,
    caps: { modes: ['paper'], markets: [MARKET_KEY], methods: ['createOrder', 'cancelOrder', 'fetchBalance', 'fetchPositions'] },
    credential: [],
    modesFor: () => ['paper'],
    executorId: (mode, market) => executorIdOf(mode, VENUE_ID, market),
    createIn: (mode, market, scope) => createPolymarketPaperExecutor({
      scope,
      id: `${mode}:${VENUE_ID}:${market}`,
      venue: VENUE_ID,
      market,
      now: scope.now,
    }),
  };
}
