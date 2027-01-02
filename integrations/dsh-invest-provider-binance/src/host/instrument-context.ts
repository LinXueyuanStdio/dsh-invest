import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import { FUTURES_BASE, SOURCE_IDS } from '../shared/descriptor.ts';
import { canonicalSymbolOf, LINEAR_MARKET, upstreamTickerOf } from '../shared/market.ts';
import { readJson } from './dataset-http.ts';
import { exchangeIncrements, isUsdmPerpetual, optionalNumberOf, positiveOf, softRecord, symbolText } from './parse.ts';

type Row = Record<string, unknown>;
const market = FUTURES_BASE + '/fapi/v1/';
const exchange = market + 'exchangeInfo';
export const PUBLIC_BRACKETS = 'https://www.binance.com/bapi/futures/v1/friendly/future/common/brackets';
const terms = market + 'fundingInfo';
const sections = ['specification', 'underlying', 'leverage', 'margin', 'funding'];

function invalid(): never {
  throw Object.assign(new Error('Invalid Binance symbol context query'), { code: 'bad-args' });
}

function queryOf(params: Row) {
  const { instrument, sections: requested, notional, leverage, side, limit = 3 } = params;
  const ref = softRecord(instrument);
  if (Object.keys(params).some(key => !['instrument', 'sections', 'notional', 'leverage', 'side', 'limit'].includes(key))
    || !ref || Object.keys(ref).some(key => !['venue', 'market', 'ticker'].includes(key))
    || ref.venue !== SOURCE_IDS.main || typeof ref.market !== 'string' || !ref.market
    || typeof ref.ticker !== 'string' || !ref.ticker.trim() || ref.ticker.length > 128
    || !Array.isArray(requested) || !requested.length || requested.some(key => !sections.includes(key))
    || (notional !== undefined && (typeof notional !== 'number' || !Number.isFinite(notional) || notional <= 0))
    || (leverage !== undefined && (typeof leverage !== 'number' || !Number.isSafeInteger(leverage) || leverage < 1))
    || (side !== undefined && side !== 'buy' && side !== 'sell')
    || typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 1000) invalid();
  const canonical = ref.ticker.trim().toUpperCase();
  if (ref.market === LINEAR_MARKET && canonical.includes(':')
    && !/^[\p{L}\p{N}_]+\/([A-Z0-9]+):\1$/u.test(canonical)) invalid();
  const ticker = upstreamTickerOf({ ticker: canonical, market: LINEAR_MARKET });
  if (!ticker || !/^[\p{L}\p{N}_]+$/u.test(ticker)) invalid();
  return { ticker, supported: ref.market === LINEAR_MARKET, requested: [...new Set<string>(requested)], notional, leverage, side, limit };
}

type Query = ReturnType<typeof queryOf>;

function unavailable(reason: string) {
  return { available: false as const, reason };
}

function malformed(): never {
  throw new Error('Invalid Binance public market data');
}

function rowOf(value: unknown): Row {
  return softRecord(value) ?? malformed();
}

function timeOf(value: unknown) {
  const time = positiveOf(value);
  return time && Number.isSafeInteger(time) ? time : malformed();
}

function rowsOf(value: unknown): Row[] {
  return Array.isArray(value) ? value.map(rowOf) : malformed();
}

// Host cache keys include symbol and section. These three public tables span all symbols.
// Keep a bounded set per plugin lifetime, never sharing a request across workspaces.
function batch(url: string, select: (body: unknown) => unknown, now: () => number) {
  const tables = new Map<string | undefined, { until: number; result: Promise<Map<string, Row>> }>();
  return (ctx: DatasetReadContext) => {
    ctx.signal.throwIfAborted();
    const existing = tables.get(ctx.workspace);
    if (existing && existing.until > now()) return existing.result;
    const result = readJson(ctx.port, url).then(body => {
      const byTicker = new Map<string, Row>();
      for (const row of rowsOf(select(body))) {
        const ticker = symbolText(row.symbol, 'symbol');
        if (byTicker.has(ticker)) malformed();
        byTicker.set(ticker, row);
      }
      return byTicker;
    });
    if (tables.size >= 4 && !existing) tables.delete(tables.keys().next().value);
    tables.set(ctx.workspace, { until: now() + 60_000, result });
    void result.catch(() => {
      if (tables.get(ctx.workspace)?.result === result) tables.delete(ctx.workspace);
    });
    return result;
  };
}

function underlying(row: Row) {
  return {
    baseAsset: symbolText(row.baseAsset, 'baseAsset'),
    contractType: row.contractType,
    underlyingType: symbolText(row.underlyingType, 'underlyingType'),
    underlyingSubType: Array.isArray(row.underlyingSubType)
      ? row.underlyingSubType.map(item => symbolText(item, 'underlyingSubType')) : [],
    tradFi: row.contractType === 'TRADIFI_PERPETUAL',
  };
}

function specification(row: Row) {
  const filters = rowsOf(row.filters);
  const lot = (type: string) => filters.find(filter => filter.filterType === type);
  const size = lot('LOT_SIZE');
  const marketSize = lot('MARKET_LOT_SIZE');
  const increments = exchangeIncrements(row);
  if (!increments.tickSize || !increments.stepSize) malformed();
  return {
    ticker: row.symbol, contractType: row.contractType, status: symbolText(row.status, 'status'),
    baseAsset: symbolText(row.baseAsset, 'baseAsset'), quoteAsset: symbolText(row.quoteAsset, 'quoteAsset'),
    marginAsset: symbolText(row.marginAsset, 'marginAsset'), ...increments,
    maxQty: positiveOf(size?.maxQty), marketMinQty: positiveOf(marketSize?.minQty),
    marketMaxQty: positiveOf(marketSize?.maxQty), marketStepSize: positiveOf(marketSize?.stepSize),
    liquidationFeeRate: optionalNumberOf(row.liquidationFee), onboardDate: positiveOf(row.onboardDate),
  };
}

export function publicBracketRows(body: unknown): Row[] {
  return rowsOf(rowOf(rowOf(body).data).brackets);
}

export function tiersOf(row: Row) {
  let previousCap = 0;
  const tiers = rowsOf(row.riskBrackets).map(item => {
    const floor = optionalNumberOf(item.bracketNotionalFloor);
    const cap = positiveOf(item.bracketNotionalCap);
    const maxLeverage = positiveOf(item.maxOpenPosLeverage);
    const maintenanceMarginRate = positiveOf(item.bracketMaintenanceMarginRate);
    const maintenanceAmount = optionalNumberOf(item.cumFastMaintenanceAmount);
    if (floor !== previousCap || !cap || cap <= floor || !maxLeverage || !Number.isSafeInteger(maxLeverage)
      || !maintenanceMarginRate || maintenanceMarginRate > 1
      || (maintenanceAmount !== undefined && (maintenanceAmount < 0 || maintenanceAmount > floor * maintenanceMarginRate))) malformed();
    previousCap = cap;
    return { floor, cap, maxLeverage, maintenanceMarginRate, maintenanceAmount };
  });
  if (!tiers.length) malformed();
  return tiers;
}

function risk(row: Row, query: Query, section: string) {
  const { notional, leverage, side } = query;
  const tiers = tiersOf(row);
  const updateTime = timeOf(row.updateTime);
  // Binance publishes brackets as floor < position <= cap.
  const selectedTier = notional === undefined ? undefined : tiers.find(tier => notional <= tier.cap);
  if (section === 'leverage') {
    return {
      scope: 'public', updateTime, tiers, maxLeverage: tiers[0]!.maxLeverage,
      ...(notional !== undefined && { notional, selectedTier: selectedTier ?? unavailable('notional-out-of-range') }),
    };
  }
  const liquidationPrice = { ...unavailable('account-position-required'),
    requires: ['marginMode', 'walletBalance', 'entryPrice', 'positionQuantity', 'otherPositions'] };
  if (notional === undefined) return { ...unavailable('notional-required'), liquidationPrice };
  if (!selectedTier) return { ...unavailable('notional-out-of-range'), liquidationPrice };
  if (leverage && leverage > selectedTier.maxLeverage) {
    return { ...unavailable('leverage-exceeds-tier'), selectedTier, liquidationPrice };
  }
  const { maintenanceAmount, maintenanceMarginRate } = selectedTier;
  return {
    scope: 'public-estimate', unit: 'quote-asset', updateTime, notional, side, leverage, selectedTier, liquidationPrice,
    initialMargin: leverage ? notional / leverage : unavailable('leverage-required'),
    maintenanceMargin: maintenanceAmount === undefined ? unavailable('maintenance-amount-missing')
      : notional * maintenanceMarginRate - maintenanceAmount,
  };
}

async function part(ctx: DatasetReadContext, source: string, read: () => Promise<Row>) {
  try {
    const value = await read();
    ctx.signal.throwIfAborted();
    return { available: true, source, ...value };
  } catch (error) {
    ctx.signal.throwIfAborted();
    return { source, ...unavailable(softRecord(error)?.code === 'rate-limited' ? 'rate-limited' : 'upstream-error') };
  }
}

async function funding(ctx: DatasetReadContext, { ticker, limit }: Query, readTerms: ReturnType<typeof batch>) {
  const symbol = encodeURIComponent(ticker);
  const premium = market + 'premiumIndex?symbol=' + symbol;
  const history = market + 'fundingRate?symbol=' + symbol + '&limit=' + limit;
  const [reference, settlements, adjustments] = await Promise.all([
    part(ctx, premium, async () => {
      const row = rowOf(await readJson(ctx.port, premium));
      if (row.symbol !== ticker) malformed();
      return {
        rate: optionalNumberOf(row.lastFundingRate) ?? malformed(),
        time: timeOf(row.time), nextFundingTime: timeOf(row.nextFundingTime),
        markPrice: positiveOf(row.markPrice), indexPrice: positiveOf(row.indexPrice),
      };
    }),
    part(ctx, history, async () => {
      const rows = rowsOf(await readJson(ctx.port, history));
      if (!rows.length) return unavailable('no-settlements');
      if (rows.length > limit) malformed();
      const items = rows.map(row => {
        if (row.symbol !== ticker) malformed();
        return { time: timeOf(row.fundingTime), rate: optionalNumberOf(row.fundingRate) ?? malformed(),
          markPrice: positiveOf(row.markPrice) };
      });
      return { items: items.sort((a, b) => b.time - a.time) };
    }),
    part(ctx, terms, async () => {
      const row = (await readTerms(ctx)).get(ticker);
      if (!row) return unavailable('no-published-adjustment');
      return { intervalHours: positiveOf(row.fundingIntervalHours) ?? malformed(),
        cap: optionalNumberOf(row.adjustedFundingRateCap), floor: optionalNumberOf(row.adjustedFundingRateFloor),
        updateTime: positiveOf(row.updateTime) };
    }),
  ]);
  const available = reference.available || settlements.available || adjustments.available;
  return { ...(available ? { available } : unavailable('funding-unavailable')), reference, settlements, terms: adjustments };
}

export function instrumentDatasets(now = Date.now): DatasetProvider[] {
  const instruments = batch(exchange, body => rowOf(body).symbols, now);
  const limits = batch(PUBLIC_BRACKETS, publicBracketRows, now);
  const readTerms = batch(terms, body => body, now);
  return [{
    id: 'binance:underlyings', strategyPublic: true,
    description: {
      zh: '交易中的股票、商品和外汇永续。按 underlyingType 分类，股票可用 data.search_instrument 的 EQUITY 等分类筛选。无公司主题关系。',
      en: 'Active TradFi perpetuals by underlyingType. Use data.search_instrument for classes such as EQUITY. No issuer themes.',
    },
    title: { zh: '币安 TradFi 永续标的', en: 'Binance TradFi perpetual underlyings' },
    minIntervalMs: 60_000, cacheTtlMs: 60_000,
    classifyError: error => softRecord(error)?.code === 'rate-limited' ? 'rate-limited' : undefined,
    async read(ctx) {
      if (Object.keys(ctx.params).length) invalid();
      const table = await instruments(ctx);
      ctx.signal.throwIfAborted();
      const items = [];
      for (const row of table.values()) {
        if (row.status !== 'TRADING' || row.contractType !== 'TRADIFI_PERPETUAL') continue;
        const asset = underlying(row);
        const quote = symbolText(row.quoteAsset, 'quoteAsset');
        const ticker = canonicalSymbolOf(LINEAR_MARKET, asset.baseAsset + '/' + quote) ?? malformed();
        items.push({ instrument: { venue: SOURCE_IDS.main, market: LINEAR_MARKET, ticker }, ...asset });
      }
      return { items };
    },
  }, {
    id: 'binance:instrument-context',
    instrumentSections: { [LINEAR_MARKET]: sections },
    title: { zh: '币安 U 本位永续合约信息', en: 'Binance USDⓈ-M perpetual contract context' },
    minIntervalMs: 5000, cacheTtlMs: 5000,
    params: {
      instrument: { type: 'object', description: 'binance / linear-usdt / ticker' },
      sections: { type: 'array', items: { enum: sections } },
      notional: { type: 'number', description: 'Position value in quote asset' },
      leverage: { type: 'integer', minimum: 1 }, side: { enum: ['buy', 'sell'] },
      limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'Number of funding settlements' },
    },
    async read(ctx) {
      ctx.signal.throwIfAborted();
      const query = queryOf(ctx.params);
      function readSection(key: string) {
        if (!query.supported) return unavailable('unsupported-market');
        if (key === 'funding') return funding(ctx, query, readTerms);
        if (key === 'leverage' || key === 'margin') {
          return part(ctx, PUBLIC_BRACKETS, async () => {
            const row = (await limits(ctx)).get(query.ticker);
            return row ? risk(row, query, key) : unavailable('no-public-brackets');
          });
        }
        return part(ctx, exchange, async () => {
          const row = (await instruments(ctx)).get(query.ticker);
          if (!row || !isUsdmPerpetual(row.contractType)) return unavailable('perpetual-not-found');
          if (key === 'specification') return specification(row);
          return { ...underlying(row), unavailableFields: { reason: 'not-in-exchange-info',
            fields: ['companyName', 'industry', 'themes'] } };
        });
      }
      return Object.fromEntries(await Promise.all(query.requested.map(async key => [key, await readSection(key)])));
    },
  }];
}
