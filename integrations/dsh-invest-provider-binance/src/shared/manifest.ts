/**
 * Binance 三个公开行情源的 manifest：catalog + history + stream。
 *
 * 身份与能力都从现有 `Venue` 推导，避免第二套时间表：
 *  - `history` 复用 venue 的 `request/parse`，窗口仍由本侧裁；
 *  - `catalog` 复用 venue 的 `symbols`；
 *  - `stream` 用 `connectBinanceStream` 折成驱动。
 *
 * 执行器 / 交易所适配器 / 湖驱动 / 详情仍是旧服务面，不在 manifest 里。
 *
 * @module dsh-invest-provider-binance/shared/manifest
 */

import type {
  CatalogFacet,
  DetailFacet,
  EgressPort,
  HistoryFacet,
  LakeFacet,
  ExecutionFacet,
  MarketDecl,
  Resolution,
  StreamFacet,
  SymbolRow,
  SnapshotFacet,
  Venue,
  VenueManifest,
} from 'dsh-invest';
import { binanceDetailProvider } from '../host/detail.ts';
import { connectBinanceStream } from '../host/stream-driver.ts';
import { binanceStreams } from '../host/stream.ts';
import { createBinanceCoinmDriver, createBinanceUsdmDriver } from '../host/binance-usdm.ts';
import { createBinanceSpotLakeDriver } from '../host/binance-spot-lake.ts';
import { createBinanceUsdmFunding } from '../host/binance-usdm-funding.ts';
import { binanceFuturesVenue, binanceTestnetVenue, binanceVenue } from '../host/venue.ts';
import {
  FUTURES_BASE,
  SOURCE_IDS,
  SPOT_DATA_BASE,
  SPOT_TESTNET_BASE,
} from './descriptor.ts';

/** Vela 周期 → 契约层周期。 */
const RESOLUTION_OF: Readonly<Record<string, Resolution>> = Object.freeze({
  '1': '1m',
  '5': '5m',
  '15': '15m',
  '30': '30m',
  '60': '60m',
  '240': '4h',
  D: '1d',
  W: '1w',
  M: '1M',
});

/** 契约层周期 → Vela；没有映射时 undefined。 */
const VELA_OF: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(Object.entries(RESOLUTION_OF).map(([vela, resolution]) => [resolution, vela])),
);

/** 这个 venue 能如实验证的周期。 */
function resolutionsOf(venue: Venue): Resolution[] {
  return venue.timeframes.flatMap((vela) => {
    const resolution = RESOLUTION_OF[vela];
    return resolution === undefined ? [] : [resolution];
  });
}

/** 旧 `FeedBar` → 契约层 `Bar`。 */
function toBar(bar: {
  readonly time: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
  readonly volume?: number;
  readonly quoteVolume?: number;
}) {
  return {
    eventTime: bar.time,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    ...(bar.volume === undefined ? {} : { volume: bar.volume }),
    ...(bar.quoteVolume === undefined ? {} : { amount: bar.quoteVolume }),
  } as never;
}

/** 历史切面：包一层旧 `request/parse`。 */
function historyOf(venue: Venue): HistoryFacet {
  return {
    caps: {
      timeframes: resolutionsOf(venue),
      pageSize: venue.maxLimit,
      adjust: ['none'],
      notCoveredStatus: venue.notCoveredStatus,
    },
    async fetch(q, port: EgressPort) {
      const vela = VELA_OF[q.series.timeframe];
      if (vela === undefined) throw new Error(`binance 不支持周期 ${q.series.timeframe}。`);
      if (venue.request === undefined || venue.parse === undefined) {
        throw new Error(`binance venue ${venue.id} 没有 request/parse。`);
      }
      const limit = Math.max(1, q.limit ?? venue.maxLimit);
      const request = venue.request({
        ticker: q.series.symbol,
        timeframe: vela,
        from: q.from ?? 0,
        to: q.to ?? 0,
        limit,
      });
      const response = await port.fetchJson(request.url, request.init);
      if (response.status < 200 || response.status >= 300) {
        throw new Error(`Binance K 线接口返回 HTTP ${response.status}。`);
      }
      const from = q.from ?? 0;
      const to = q.to ?? Number.MAX_SAFE_INTEGER;
      const inside = venue.parse(response.body).filter((bar) => bar.time >= from && bar.time <= to);
      const sliced = inside.length > limit ? inside.slice(inside.length - limit) : inside;
      return { bars: sliced.map(toBar) };
    },
    ...(venue.classifyError === undefined ? {} : { classifyError: venue.classifyError }),
  };
}

/** 目录切面：包一层旧 `symbols`。 */
function catalogOf(venue: Venue): CatalogFacet {
  return {
    caps: {},
    async list(_market, port): Promise<readonly SymbolRow[]> {
      if (venue.symbols === undefined) throw new Error(`binance venue ${venue.id} 没有 symbols。`);
      const rows = await venue.symbols({ fetchJson: port.fetchJson });
      return rows.map((row) => ({
        ticker: row.ticker,
        ...(row.description === undefined ? {} : { description: row.description }),
        ...(row.type === undefined ? {} : { type: row.type }),
        ...(row.mintick === undefined ? {} : { mintick: row.mintick }),
      }));
    },
  };
}

/** 快照切面：旧 `venue.tickers` 的 request/parse 外面套一个出站端口。 */
function snapshotOf(venue: Venue): SnapshotFacet | undefined {
  const tickers = venue.tickers;
  if (tickers === undefined) return undefined;
  return {
    caps: {},
    async read(port) {
      const request = tickers.request();
      const response = await port.fetchJson(request.url, request.init);
      if (response.status < 200 || response.status >= 300) {
        throw new Error(`binance 快照 HTTP ${response.status}`);
      }
      return { tickers: tickers.parse(response.body), asOf: Date.now() };
    },
  };
}

/** 推送切面：`connKey` 用 venue 级 public（组合流一条连接）。 */
function streamOf(venueId: string): StreamFacet | undefined {
  const stream = binanceStreams().find((one) => one.id === venueId);
  if (stream === undefined) return undefined;
  return {
    caps: {
      channels: ['bars'],
      unwatch: true,
      connKey: () => `${venueId}#public`,
    },
    connect: connectBinanceStream(stream, (timeframe) => VELA_OF[timeframe]),
  };
}

/** 一个 manifest。 */
function manifestOf(options: {
  readonly id: string;
  readonly display: { zh: string; en: string };
  readonly description: { zh: string; en: string };
  readonly assetClass: NonNullable<VenueManifest['assetClass']>;
  readonly marketType: NonNullable<VenueManifest['marketType']>;
  readonly order: number;
  readonly venue: Venue;
  readonly market: MarketDecl;
  readonly defaultInstrument?: string;
  readonly lake?: LakeFacet;
  readonly execution?: ExecutionFacet;
}): VenueManifest {
  const stream = streamOf(options.id);
  const snapshot = snapshotOf(options.venue);
  return {
    id: options.id,
    display: options.display,
    description: options.description,
    assetClass: options.assetClass,
    // Binance 是手工维护的已知源,允许进全局 symbol search / 动态分组。
    dynamicScreen: true,
    marketType: options.marketType,
    order: options.order,
    ...(options.defaultInstrument === undefined ? {} : { defaultInstrument: options.defaultInstrument }),
    markets: [options.market],
    facets: {
      catalog: catalogOf(options.venue),
      history: historyOf(options.venue),
      ...(snapshot === undefined ? {} : { snapshot }),
      detail: detailOf(),
      ...(stream === undefined ? {} : { stream }),
      ...(options.lake === undefined ? {} : { lake: options.lake }),
      ...(options.execution === undefined ? {} : { execution: options.execution }),
    },
  };
}

/** 详情切面：盘口支持 WS 推送，profile/news 走同一个 provider。 */
function detailOf(): DetailFacet {
  const provider = binanceDetailProvider();
  return {
    caps: { sections: ['depth', 'news', 'profile'] },
    priority: provider.priority ?? 100,
    accepts: (ref) => provider.accepts({ venue: ref.venue, ticker: ref.symbol }),
    profile: (q, ports) => provider.profile!(q, ports),
    news: (q, ports) => provider.news!(q, ports),
    depth: (q, ports) => provider.depth!(q, ports),
    live: (section, q, ports, onResult) => provider.live!(section, q, ports, onResult),
  };
}

/** 现货湖切面：spot klines 回填（此前驱动已实现但没有 manifest 引用）。 */
function spotLake(): LakeFacet {
  return {
    caps: { markets: ['spot'], kinds: ['trade'], weightPerMinute: 1200 },
    map: { venue: 'binance', marketType: 'spot', ticker: (ticker) => ticker.trim().toUpperCase() },
    create(port) {
      return createBinanceSpotLakeDriver(port.fetchJson as never);
    },
  };
}

/** USDⓈ-M 的湖切面：v1 只迁 usdm；coinm 仍直接注册。 */
function usdmLake(): LakeFacet {
  return {
    caps: { markets: ['linear-usdt'], kinds: ['trade'], weightPerMinute: 2400 },
    map: { venue: 'binance', marketType: 'usdm', ticker: (ticker) => ticker.trim().toUpperCase() },
    create(port) {
      const bars = createBinanceUsdmDriver(port.fetchJson as never);
      return {
        id: 'binance',
        marketTypes: ['usdm'],
        kinds: ['trade'],
        bars,
        funding: createBinanceUsdmFunding(port.fetchJson as never),
      };
    },
  };
}

/** COIN-M 的湖切面（只有采集驱动，没有公开 K 线）。 */
function coinmLake(): LakeFacet {
  return {
    caps: {
      markets: ['inverse-btc'],
      kinds: ['trade'],
      weightPerMinute: 2400,
      // coinm 只有采集驱动，没有公开 K 线：显式豁免 V7。
      backfillOnly: true,
    },
    create(port) {
      const bars = createBinanceCoinmDriver(port.fetchJson as never);
      return { id: bars.id, marketTypes: bars.marketTypes, kinds: bars.kinds, bars };
    },
  };
}

/** 四个公开行情源的 manifest（顺序与旧注册一致）。 */
export function binanceManifests(execution: {
  readonly spot?: ExecutionFacet;
  readonly futures?: ExecutionFacet;
  readonly coinm?: ExecutionFacet;
} = {}): readonly VenueManifest[] {
  return [
    manifestOf({
      id: SOURCE_IDS.spot,
      display: { zh: 'Binance 现货', en: 'Binance Spot' },
      description: { zh: 'Binance USDT 现货公开行情', en: 'Binance USDT spot public data' },
      assetClass: 'crypto',
      marketType: 'spot',
      order: 0,
      venue: binanceVenue(SPOT_DATA_BASE),
      market: {
        family: 'spot',
        display: { zh: '现货', en: 'Spot' },
        symbols: { matches: () => true },
      },
      defaultInstrument: 'BINANCE:BTCUSDT',
      lake: spotLake(),
      ...(execution.spot === undefined ? {} : { execution: execution.spot }),
    }),
    manifestOf({
      id: SOURCE_IDS.futures,
      display: { zh: 'Binance 永续合约', en: 'Binance Perpetual' },
      description: { zh: 'Binance USDⓈ-M 永续公开行情', en: 'Binance USDⓈ-M perpetual public data' },
      assetClass: 'crypto',
      marketType: 'perp',
      order: 3,
      venue: binanceFuturesVenue(FUTURES_BASE),
      market: {
        family: 'perp',
        contract: { margin: 'linear', settle: 'USDT' },
        display: { zh: 'USDⓈ-M 永续', en: 'USDⓈ-M perpetual' },
        symbols: { matches: () => true },
      },
      lake: usdmLake(),
      ...(execution.futures === undefined ? {} : { execution: execution.futures }),
    }),
    {
      id: 'binancecoinm',
      display: { zh: 'Binance 币本位', en: 'Binance COIN-M' },
      description: { zh: 'Binance COIN-M 永续公开行情', en: 'Binance COIN-M perpetual public data' },
      assetClass: 'crypto',
      marketType: 'perp',
      order: 5,
      markets: [{
        family: 'perp',
        contract: { margin: 'inverse', settle: 'BTC' },
        display: { zh: 'COIN-M 永续', en: 'COIN-M perpetual' },
        symbols: { matches: () => true },
      }],
      facets: {
        lake: coinmLake(),
        ...(execution.coinm === undefined ? {} : { execution: execution.coinm }),
      },
    },
    manifestOf({
      id: SOURCE_IDS.testnet,
      display: { zh: 'Binance 测试网', en: 'Binance Testnet' },
      description: { zh: 'Binance 现货测试网公开行情', en: 'Binance Spot Testnet public data' },
      assetClass: 'crypto',
      marketType: 'spot',
      order: 4,
      venue: binanceTestnetVenue(SPOT_TESTNET_BASE),
      market: {
        family: 'spot',
        display: { zh: '测试网现货', en: 'Testnet spot' },
        symbols: { matches: () => true },
      },
    }),
  ];
}

/** 契约周期 → Vela（测试/诊断用）。 */
export function binanceVelaOf(resolution: Resolution): string | undefined {
  return VELA_OF[resolution];
}
