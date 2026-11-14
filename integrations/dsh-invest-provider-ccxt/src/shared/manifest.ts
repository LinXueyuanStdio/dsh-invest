/**
 * CCXT 的 curated manifest：一个源一份 catalog + history。
 *
 * 长尾交易所**不在**这里：它们的 `market: 'any'` 混着多种市场身份，不能诚实地折成
 * 一个 `marketKey`；宽进宽出会把「未知」写成「已知」。长尾由 `ccxtLongTailManifests`
 * 按发现结果逐条注册（多市场拆成多份 manifest），不再有旧注册面。
 *
 * @module dsh-invest-provider-ccxt/shared/manifest
 */

import type {
  Bar,
  CatalogFacet,
  EgressPort,
  HistoryFacet,
  DetailFacet,
  ExecutionFacet,
  LakeFacet,
  MarketDecl,
  Resolution,
  StreamFacet,
  SymbolGrammar,
  SymbolRow,
  Venue,
  VenueManifest,
} from 'dsh-invest';
import { ccxtDetailProvider } from '../host/detail.ts';
import { createCcxtExecutorFactory } from '../host/executors.ts';
import { ccxtExecutorModes, createCcxtExchangeAdapter, credentialFieldsOf } from '../host/exchange.ts';
import { createCcxtBarSource, encodeLakeSymbol, weightPerMinuteOf } from '../host/lake.ts';
import { hyperliquidStream } from '../host/stream.ts';
import { connectCcxtStream } from '../host/stream-driver.ts';
import { CCXT_TIMEFRAMES, ccxtVenue } from '../host/venue.ts';
import { SOURCES, type CcxtSource } from './descriptor.ts';
import type { CcxtExchangeInfo } from '../host/discovery.ts';
import { resolvedMarketTypes } from '../host/discovery.ts';
import { ccxtVelaTimeframes } from './catalog.ts';

/** Vela → 契约层；`360` 这类 ccxt 周期现在有写法了（Task 1）。 */
const RESOLUTION_OF: Readonly<Record<string, Resolution>> = Object.freeze({
  '1': '1m',
  '5': '5m',
  '15': '15m',
  '30': '30m',
  '60': '60m',
  '120': '2h',
  '240': '4h',
  '360': '6h',
  '480': '8h',
  '720': '12h',
  D: '1d',
  W: '1w',
  M: '1M',
});

/** 契约层 → Vela。 */
const VELA_OF: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(Object.entries(RESOLUTION_OF).map(([vela, resolution]) => [resolution, vela])),
);

/** 一条源能如实验证的周期。 */
function resolutionsOf(source: CcxtSource): Resolution[] {
  const timeframes = source.timeframes ?? Object.keys(CCXT_TIMEFRAMES);
  return timeframes.flatMap((vela) => {
    const resolution = RESOLUTION_OF[vela];
    return resolution === undefined ? [] : [resolution];
  });
}

/** 市场身份的展示文案。 */
function displayOf(market: string): { zh: string; en: string } {
  if (market === 'spot') return { zh: '现货', en: 'Spot' };
  const [margin, settle = ''] = market.split('-');
  if (margin === 'linear' || margin === 'inverse') {
    return { zh: `${settle.toUpperCase()} 永续`, en: `${settle.toUpperCase()} perpetual` };
  }
  return { zh: market, en: market };
}

/**
 * 把 ccxt 的 market 字符串折成 manifest 的市场声明。
 * @param market - `spot` / `linear-usdc` / `inverse-btc` …
 * @returns family + contract；`any` 或未知形状直接抛。
 */
export function ccxtSymbolGrammar(market: string): SymbolGrammar {
  if (market === 'spot') {
    return { matches: (ticker) => !ticker.includes(':') && !ticker.includes('-') };
  }
  if (market === 'linear' || market === 'inverse' || market.startsWith('linear-') || market.startsWith('inverse-')) {
    return { matches: (ticker) => ticker.includes(':') };
  }
  if (market.startsWith('future-') || market.startsWith('option-')) {
    return { matches: (ticker) => ticker.includes('-') };
  }
  throw new Error(`ccxt: 不认识的 market '${market}'（长尾的 'any' 不能折成一个 marketKey）`);
}

export function ccxtMarketDecl(market: string): MarketDecl {
  if (market === 'spot') {
    return { family: 'spot', display: displayOf(market), symbols: ccxtSymbolGrammar(market) };
  }
  const [margin, settle] = market.split('-');
  if (margin === 'linear' || margin === 'inverse') {
    /*
     * ccxt 的粗粒度声明只有 `linear` / `inverse`，没有 settle。这里给一个保守默认：
     * 线性按 USDT、反向按 BTC；显式的 `linear-usdc` 等仍然优先（resolvedMarketTypes
     * 会先去掉较粗的那条）。
     */
    const effective = settle !== undefined && settle !== ''
      ? settle.toUpperCase()
      : margin === 'linear' ? 'USDT' : 'BTC';
    return {
      family: 'perp',
      contract: { margin, settle: effective },
      display: displayOf(market),
      symbols: ccxtSymbolGrammar(market),
    };
  }
  throw new Error(`ccxt: 不认识的 market '${market}'（长尾的 'any' 不能折成一个 marketKey）`);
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
}): Bar {
  return {
    eventTime: bar.time as Bar['eventTime'],
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    ...(bar.volume === undefined ? {} : { volume: bar.volume }),
    ...(bar.quoteVolume === undefined ? {} : { amount: bar.quoteVolume }),
  };
}

/** 历史切面：委托 `ccxtVenue.bars`（它自己管 ccxt 客户端与周期表）。 */
function historyOf(venue: Venue, caps: { readonly timeframes: readonly Resolution[]; readonly pageSize: number }): HistoryFacet {
  return {
    caps: {
      timeframes: caps.timeframes,
      pageSize: caps.pageSize,
      adjust: ['none'],
      notCoveredStatus: [],
    },
    async fetch(q, port: EgressPort) {
      const vela = VELA_OF[q.series.timeframe];
      if (vela === undefined) throw new Error(`ccxt 不支持周期 ${q.series.timeframe}。`);
      if (venue.bars === undefined) throw new Error(`ccxt venue ${venue.id} 没有 bars。`);
      const limit = Math.max(1, q.limit ?? caps.pageSize);
      const from = q.from ?? 0;
      const to = q.to ?? Number.MAX_SAFE_INTEGER;
      const bars = await venue.bars(
        { ticker: q.series.symbol, timeframe: vela, from, to, limit },
        { fetchJson: port.fetchJson },
      );
      const inside = bars.filter((bar) => bar.time >= from && bar.time <= to);
      const sliced = inside.length > limit ? inside.slice(inside.length - limit) : inside;
      return { bars: sliced.map(toBar) };
    },
  };
}

/** 目录切面：委托 `ccxtVenue.symbols`（按 `market` 过滤）。 */
function catalogOf(venue: Venue): CatalogFacet {
  return {
    caps: {},
    async list(_market, port): Promise<readonly SymbolRow[]> {
      if (venue.symbols === undefined) throw new Error(`ccxt venue ${venue.id} 没有 symbols。`);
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

/** 只有 Hyperliquid 有可用的推送描述；其它 curated 源没有 WS。 */
function streamOf(source: CcxtSource): StreamFacet | undefined {
  if (source.id !== 'hyperliquid') return undefined;
  return {
    caps: {
      channels: ['bars'],
      timeframes: resolutionsOf(source),
      unwatch: true,
      // 非合并流：一条 socket 只装一个 symbol+timeframe。
      connKey: (spec) => `${source.id}#${spec.series.symbol}#${VELA_OF[spec.series.timeframe] ?? ''}`,
    },
    connect: connectCcxtStream(hyperliquidStream(), (timeframe) => VELA_OF[timeframe]),
  };
}

/** curated 源的 lake 切面：市场身份直接来自 source，权重用保守缺省。 */
function lakeOfSource(source: CcxtSource): LakeFacet {
  const marketKey = source.market === 'spot'
    ? 'spot'
    : `${source.market.split('-')[0]}-${(source.market.split('-')[1] ?? '').toLowerCase()}`;
  return {
    caps: { markets: [marketKey], kinds: ['trade'], weightPerMinute: weightPerMinuteOf(undefined) },
    // 湖把 ccxt 的 `BTC/USDT` 当单个路径段，所以读写两侧必须用同一份编码。
    map: { venue: source.id, marketType: source.market, ticker: encodeLakeSymbol },
    create(port) {
      const bars = createCcxtBarSource({
        id: source.id,
        http: port.fetchJson as never,
        marketTypes: [source.market],
      });
      return { id: bars.id, marketTypes: bars.marketTypes, kinds: bars.kinds, bars };
    },
  };
}

/** 一个 manifest。`info` 缺席时不投影 execution：宁可不提供，也不拿占位 URL/凭据冒充。 */
function manifestOf(source: CcxtSource, info?: CcxtExchangeInfo): VenueManifest {
  const venue = ccxtVenue({
    id: source.id,
    market: source.market,
    ...(source.timeframes === undefined ? {} : { timeframes: source.timeframes }),
    ...(source.maxLimit === undefined ? {} : { maxLimit: source.maxLimit }),
  });
  return {
    id: source.id,
    display: { zh: source.label, en: source.label },
    description: { zh: source.description, en: source.description },
    assetClass: 'crypto',
    // curated 的五个是手工维护的已知源，允许进全局 symbol search；长尾仍靠 dynamicScreen 过滤。
    dynamicScreen: true,
    marketType: source.market === 'spot' ? 'spot' : 'perp',
    order: source.order,
    markets: [ccxtMarketDecl(source.market)],
    facets: {
      catalog: catalogOf(venue),
      history: historyOf(venue, { timeframes: resolutionsOf(source), pageSize: source.maxLimit ?? 1000 }),
      ...(streamOf(source) === undefined ? {} : { stream: streamOf(source)! }),
      lake: lakeOfSource(source),
      detail: detailOf(source.id),
      ...(info === undefined ? {} : { execution: executionOf(info, [ccxtMarketDecl(source.market)]) }),
    },
  };
}

/**
 * curated 的 manifest（长尾不在此列）。
 * @param sources - 缺省为 `SOURCES`（五个 curated）。
 * @returns 每个源一份 manifest。
 */
export function ccxtManifests(
  sources: readonly CcxtSource[] = SOURCES,
  infos?: ReadonlyMap<string, CcxtExchangeInfo>,
): readonly VenueManifest[] {
  return sources.map((source) => manifestOf(source, infos?.get(source.id)));
}

/** depth 详情切面：每个 venue 只认自己的 ticker，depth 由共享 provider 解析。 */
function detailOf(venueId: string): DetailFacet {
  const provider = ccxtDetailProvider({ exchanges: () => [venueId] });
  return {
    caps: { sections: ['depth'] },
    priority: provider.priority ?? 200,
    accepts: (ref) => ref.venue === venueId,
    depth: (q, ports) => provider.depth!(q, ports),
  };
}

/** 长尾 manifest 的 execution 切面：一个 venue × 每个市场身份一个工厂。 */
function executionOf(info: CcxtExchangeInfo, markets: readonly MarketDecl[]): ExecutionFacet | undefined {
  const modes = ccxtExecutorModes(info);
  if (modes.length === 0) return undefined;
  const marketKeys = markets.map((market) => market.family === 'spot'
    ? 'spot'
    : `${market.contract!.margin}-${market.contract!.settle.toLowerCase()}`);
  return {
    ...(Array.isArray(info.requiredCredentials) ? { adapter: createCcxtExchangeAdapter(info) } : {}),
    caps: {
      modes,
      markets: marketKeys,
      methods: ['createOrder', 'cancelOrder', 'fetchBalance', 'fetchPositions', 'fetchOrders', 'fetchMyTrades', 'setLeverage', 'setMarginMode'],
    },
    credential: Array.isArray(info.requiredCredentials) ? credentialFieldsOf(info) : [],
    perMarket: true,
    executorId: (mode, market) => `${mode}:ccxt:${info.id}:${market}`,
    createIn: (mode, market, scope) => createCcxtExecutorFactory(info, market, mode as never).create(scope),
  };
}

/** 长尾 manifest 的 lake 切面：驱动仍是 ccxt，caps 用规范 marketKey。 */
function lakeOf(info: CcxtExchangeInfo, markets: readonly MarketDecl[]): LakeFacet {
  const lakeMarketTypes = resolvedMarketTypes(info.marketTypes);
  return {
    caps: {
      markets: markets.map((market) => market.family === 'spot'
        ? 'spot'
        : `${market.contract!.margin}-${market.contract!.settle.toLowerCase()}`),
      kinds: ['trade'],
      weightPerMinute: weightPerMinuteOf(info.rateLimitMs),
    },
    // 长尾可能同时有 spot 与 perp，`Venue` 的市场轴表达不了；只在唯一市场时供热读。
    ...(lakeMarketTypes.length === 1
      ? { map: { venue: info.id, marketType: lakeMarketTypes[0]!, ticker: encodeLakeSymbol } }
      : {}),
    create(port) {
      const bars = createCcxtBarSource({
        id: info.id,
        http: port.fetchJson as never,
        ...(info.rateLimitMs === undefined ? {} : { rateLimitMs: info.rateLimitMs }),
        marketTypes: lakeMarketTypes,
      });
      return { id: bars.id, marketTypes: bars.marketTypes, kinds: bars.kinds, bars };
    },
  };
}

export function ccxtLongTailManifests(infos: readonly CcxtExchangeInfo[]): readonly VenueManifest[] {
  const manifests: VenueManifest[] = [];
  const curated = new Set(SOURCES.map((source) => source.id));
  for (const info of infos) {
    // curated 已有手写 manifest；发现结果里的同 id 不能再产一份（会撞 venue id）。
    if (curated.has(info.id)) continue;
    let markets: MarketDecl[];
    try {
      const types = info.marketTypes.length === 0 ? ['spot'] : resolvedMarketTypes(info.marketTypes);
      markets = types.map(ccxtMarketDecl);
    } catch {
      // 连市场身份都落不出来：不注册，交给诊断日志，而不是退回旧表。
      continue;
    }
    if (markets.length === 0) continue;
    const vela = ccxtVelaTimeframes(info.timeframes) ?? Object.keys(CCXT_TIMEFRAMES);
    const resolutions = vela.flatMap((timeframe) => {
      const resolution = RESOLUTION_OF[timeframe];
      return resolution === undefined ? [] : [resolution];
    });
    const venue = ccxtVenue({ id: info.id, market: 'any', timeframes: vela, maxLimit: 1000 });
    manifests.push({
      id: info.id,
      display: { zh: info.id, en: info.id },
      description: { zh: `${info.id} public data (ccxt)`, en: `${info.id} public data (ccxt)` },
      assetClass: 'crypto',
      marketType: markets.some((market) => market.family === 'perp') ? 'perp' : 'spot',
      order: 100 + manifests.length,
      markets,
      facets: {
        catalog: catalogOf(venue),
        detail: detailOf(info.id),
        // 没有 OHLCV 的交易所只提供目录/详情，不伪造历史或湖能力。
        ...(info.hasFetchOHLCV
          ? {
            history: historyOf(venue, { timeframes: resolutions, pageSize: 1000 }),
            lake: lakeOf(info, markets),
            ...(executionOf(info, markets) === undefined ? {} : { execution: executionOf(info, markets)! }),
          }
          : {}),
      },
    });
  }
  return manifests;
}
