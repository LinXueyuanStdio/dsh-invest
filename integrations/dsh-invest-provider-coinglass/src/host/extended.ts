/**
 * CoinGlass Hobbyist 档的扩展 dataset：交易所排行、永续交易对、清算榜、多空比、
 * 加权资金费率、期权最大痛点、基差、CoinGlass 情绪指数、Coinbase 溢价与交易所余额。
 *
 * 载荷一律折成 camelCase 的数字与升序点；缺的可选字段不补 0。所有 URL 仍走
 * `EgressPort` 与同一个令牌闸。
 *
 * @module dsh-invest-provider-coinglass/host/extended
 */

import type { DatasetProvider } from 'dsh-invest';
import { API_BASE, ATTRIBUTION } from '../shared/descriptor.ts';
import { COINGLASS_ENDPOINTS } from '../shared/endpoints.ts';
import {
  API_DATASET,
  BASIS_DATASET,
  BASIS_LIMIT,
  CDRI_DATASET,
  CGDI_DATASET,
  COINBASE_PREMIUM_DATASET,
  COINBASE_PREMIUM_LIMIT,
  EXCHANGE_BALANCE_LIMIT,
  EXCHANGE_BALANCE_LIST_DATASET,
  EXCHANGE_RANK_DATASET,
  EXCHANGE_RANK_LIMIT,
  FUNDING_RATE_WEIGHTED_DATASET,
  FUNDING_RATE_WEIGHTED_LIMIT,
  FUNDING_RATE_WEIGHTS,
  HISTORY_CACHE_TTL_MS,
  HISTORY_MIN_INTERVAL_MS,
  LONG_SHORT_KINDS,
  LONG_SHORT_LIMIT,
  LONG_SHORT_RATIO_DATASET,
  LIQUIDATION_COINS_DATASET,
  LIQUIDATION_COINS_LIMIT,
  LIQUIDATION_EXCHANGES_DATASET,
  LIQUIDATION_RANGES,
  OPEN_INTEREST_EXCHANGES_DATASET,
  OPTION_INFO_DATASET,
  OPTION_MAX_PAIN_DATASET,
  PAIRS_MARKETS_DATASET,
  PAIRS_MARKETS_LIMIT,
  INTERVALS,
  type CoinglassInterval,
  type BasisPayload,
  type BasisPoint,
  type CoinbasePremiumPayload,
  type CoinbasePremiumPoint,
  type ExchangeBalanceListPayload,
  type ExchangeBalanceRow,
  type ExchangeRankPayload,
  type ExchangeRankRow,
  type FundingRateWeight,
  type FundingRateWeightedPayload,
  type FuturesPairRow,
  type FuturesPairsPayload,
  type IndexPoint,
  type IndexSeriesPayload,
  type LiquidationCoinRow,
  type LiquidationCoinsPayload,
  type LiquidationExchangeRow,
  type LiquidationExchangesPayload,
  type LiquidationRange,
  type LongShortKind,
  type LongShortPoint,
  type LongShortRatioPayload,
  type OpenInterestExchangeRow,
  type OpenInterestExchangesPayload,
  type OptionInfoPayload,
  type OptionInfoRow,
  type OptionMaxPainPayload,
  type OptionMaxPainRow,
} from '../shared/datasets.ts';
import { CoinglassError } from './errors.ts';
import type { CoinglassDatasetOptions } from './datasets.ts';
import { readData, readRows } from './datasets.ts';
import { createCoinglassGate } from './gate.ts';
import { coinOf, exchangeOf, intervalOf, limitOf, symbolOf, urlOf } from './params.ts';
import { numberOf, parseFundingRatePoints, parsePoints, recordOf, timeOf } from './parse.ts';

type Params = Readonly<Record<string, unknown>>;

/** 可选的非空文本。 */
function optionalTextParam(params: Params, key: string): string | undefined {
  const raw = params[key];
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new CoinglassError('bad-args', `${key} 必须是非空字符串`);
  }
  return raw.trim();
}

/** 可选币种；给了就校验并折成大写。 */
function optionalCoinOf(params: Params): string | undefined {
  return params['coin'] === undefined ? undefined : coinOf(params);
}

/** 清算的时间窗；缺省 `24h`。 */
function liquidationRangeOf(params: Params): LiquidationRange {
  const raw = params['range'];
  if (raw === undefined) return '24h';
  if (typeof raw !== 'string' || !(LIQUIDATION_RANGES as readonly string[]).includes(raw)) {
    throw new CoinglassError('bad-args', `range 只接受 ${LIQUIDATION_RANGES.join(' / ')}`);
  }
  return raw as LiquidationRange;
}

/** 多空比口径；缺省 `global-account`。 */
function longShortKindOf(params: Params): LongShortKind {
  const raw = params['kind'];
  if (raw === undefined) return 'global-account';
  if (typeof raw !== 'string' || !(LONG_SHORT_KINDS as readonly string[]).includes(raw)) {
    throw new CoinglassError('bad-args', `kind 只接受 ${LONG_SHORT_KINDS.join(' / ')}`);
  }
  return raw as LongShortKind;
}

/** 加权资金费率的权重；缺省 `oi`。 */
function fundingWeightOf(params: Params): FundingRateWeight {
  const raw = params['weight'];
  if (raw === undefined) return 'oi';
  if (typeof raw !== 'string' || !(FUNDING_RATE_WEIGHTS as readonly string[]).includes(raw)) {
    throw new CoinglassError('bad-args', `weight 只接受 ${FUNDING_RATE_WEIGHTS.join(' / ')}`);
  }
  return raw as FundingRateWeight;
}

/** 有缺省值的交易对。 */
function symbolOrDefaultOf(params: Params, fallback: string): string {
  if (params['symbol'] === undefined) return fallback;
  return symbolOf(params);
}

/** 有缺省值的交易所。 */
function exchangeOrDefaultOf(params: Params, fallback: string): string {
  if (params['exchange'] === undefined) return fallback;
  return exchangeOf(params, 'exchange');
}

/** 过滤掉坏行；非空却一行都认不出 → undefined。 */
function rowsOf<T>(rows: readonly unknown[], parse: (record: Record<string, unknown>) => T | undefined): T[] | undefined {
  const out: T[] = [];
  for (const raw of rows) {
    const record = recordOf(raw);
    if (record === undefined) continue;
    const row = parse(record);
    if (row !== undefined) out.push(row);
  }
  if (rows.length > 0 && out.length === 0) return undefined;
  return out;
}

/** 可选数字字段。 */
function optionalNumber(record: Record<string, unknown>, key: string): number | undefined {
  return numberOf(record[key]);
}

// ── 参数与 URL ────────────────────────────────────────────────────────────

/** 交易所排行参数。 */
export interface ExchangeRankParams { readonly limit: number }

/** 永续交易对参数。 */
export interface PairsMarketsParams { readonly coin: string; readonly limit: number }

/** 清算榜参数。 */
export interface LiquidationCoinsParams {
  readonly exchange?: string;
  readonly limit: number;
}

/** 清算交易所榜参数。 */
export interface LiquidationExchangesParams {
  readonly range: LiquidationRange;
  readonly coin?: string;
}

/** 交易所未平仓合约参数。 */
export interface OpenInterestExchangesParams { readonly coin: string }

/** 多空比参数。 */
export interface LongShortRatioParams {
  readonly kind: LongShortKind;
  readonly exchange: string;
  readonly symbol: string;
  readonly interval: CoinglassInterval;
  readonly limit: number;
}

/** 加权资金费率参数。 */
export interface FundingRateWeightedParams {
  readonly coin: string;
  readonly weight: FundingRateWeight;
  readonly interval: CoinglassInterval;
  readonly limit: number;
}

/** 期权最大痛点参数。 */
export interface OptionMaxPainParams { readonly coin: string; readonly exchange: string }

/** 期权汇总参数。 */
export interface OptionInfoParams { readonly coin: string }

/** 基差参数。 */
export interface BasisParams {
  readonly exchange: string;
  readonly symbol: string;
  readonly interval: CoinglassInterval;
  readonly limit: number;
}

/** Coinbase 溢价参数。 */
export interface CoinbasePremiumParams {
  readonly interval: CoinglassInterval;
  readonly limit: number;
}

/** 交易所余额参数。 */
export interface ExchangeBalanceParams { readonly coin: string; readonly limit: number }

/**
 * 校验交易所排行参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function exchangeRankParamsOf(params: Params): ExchangeRankParams {
  return { limit: limitOf(params['limit'], EXCHANGE_RANK_LIMIT) };
}

/**
 * 校验永续交易对参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function pairsMarketsParamsOf(params: Params): PairsMarketsParams {
  return {
    coin: coinOf(params),
    limit: limitOf(params['limit'], PAIRS_MARKETS_LIMIT),
  };
}

/**
 * 校验清算榜参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function liquidationCoinsParamsOf(params: Params): LiquidationCoinsParams {
  const exchange = optionalTextParam(params, 'exchange');
  const limit = limitOf(params['limit'], LIQUIDATION_COINS_LIMIT);
  return { ...(exchange === undefined ? {} : { exchange }), limit };
}

/**
 * 校验清算交易所榜参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function liquidationExchangesParamsOf(params: Params): LiquidationExchangesParams {
  const coin = optionalCoinOf(params);
  return {
    range: liquidationRangeOf(params),
    ...(coin === undefined ? {} : { coin }),
  };
}

/**
 * 校验交易所未平仓合约参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function openInterestExchangesParamsOf(params: Params): OpenInterestExchangesParams {
  return { coin: coinOf(params) };
}

/**
 * 校验多空比参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function longShortRatioParamsOf(params: Params): LongShortRatioParams {
  return {
    kind: longShortKindOf(params),
    exchange: exchangeOrDefaultOf(params, 'Binance'),
    symbol: symbolOrDefaultOf(params, 'BTCUSDT'),
    interval: intervalOf(params),
    limit: limitOf(params['limit'], LONG_SHORT_LIMIT),
  };
}

/**
 * 校验加权资金费率参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function fundingRateWeightedParamsOf(params: Params): FundingRateWeightedParams {
  return {
    coin: coinOf(params),
    weight: fundingWeightOf(params),
    interval: intervalOf(params),
    limit: limitOf(params['limit'], FUNDING_RATE_WEIGHTED_LIMIT),
  };
}

/**
 * 校验期权最大痛点参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function optionMaxPainParamsOf(params: Params): OptionMaxPainParams {
  return { coin: coinOf(params), exchange: exchangeOf(params, 'exchange') };
}

/**
 * 校验期权汇总参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function optionInfoParamsOf(params: Params): OptionInfoParams {
  return { coin: coinOf(params) };
}

/**
 * 校验基差参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function basisParamsOf(params: Params): BasisParams {
  return {
    exchange: exchangeOf(params, 'exchange'),
    symbol: symbolOf(params),
    interval: intervalOf(params),
    limit: limitOf(params['limit'], BASIS_LIMIT),
  };
}

/**
 * 校验 Coinbase 溢价参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function coinbasePremiumParamsOf(params: Params): CoinbasePremiumParams {
  return {
    interval: intervalOf(params),
    limit: limitOf(params['limit'], COINBASE_PREMIUM_LIMIT),
  };
}

/**
 * 校验交易所余额参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function exchangeBalanceParamsOf(params: Params): ExchangeBalanceParams {
  return {
    coin: coinOf(params),
    limit: limitOf(params['limit'], EXCHANGE_BALANCE_LIMIT),
  };
}

/** 通用端点参数：一个白名单内的 CoinGlass 路径 + query。 */
export interface ApiParams {
  readonly path: string;
  readonly query: Readonly<Record<string, string | number | boolean | readonly (string | number | boolean)[]>>;
  readonly maxRows?: number;
}

/**
 * 校验通用端点参数。
 * @param params - 参数。
 * @returns 规范化参数。
 */
export function apiParamsOf(params: Params): ApiParams {
  const path = params['path'];
  if (typeof path !== 'string' || !COINGLASS_ENDPOINTS.includes(path)) {
    throw new CoinglassError('bad-args', 'path 必须是 CoinGlass 文档列出的 /api/… 路径');
  }
  const rawQuery = params['query'];
  if (rawQuery !== undefined && (typeof rawQuery !== 'object' || rawQuery === null || Array.isArray(rawQuery))) {
    throw new CoinglassError('bad-args', 'query 必须是普通对象');
  }
  const query: Record<string, string | number | boolean | readonly (string | number | boolean)[]> = {};
  for (const [key, value] of Object.entries((rawQuery ?? {}) as Record<string, unknown>)) {
    if (typeof value === 'string' || typeof value === 'boolean'
      || (typeof value === 'number' && Number.isFinite(value))) {
      query[key] = value;
      continue;
    }
    if (Array.isArray(value) && value.every((one) =>
      typeof one === 'string' || typeof one === 'boolean'
      || (typeof one === 'number' && Number.isFinite(one)))) {
      query[key] = value as readonly (string | number | boolean)[];
      continue;
    }
    throw new CoinglassError('bad-args', `query.${key} 只接受字符串、数字、布尔或它们的数组`);
  }
  const rawMaxRows = params['maxRows'];
  let maxRows: number | undefined;
  if (rawMaxRows !== undefined) {
    if (typeof rawMaxRows !== 'number' || !Number.isInteger(rawMaxRows) || rawMaxRows < 1 || rawMaxRows > 10000) {
      throw new CoinglassError('bad-args', 'maxRows 必须是 1–10000 的整数');
    }
    maxRows = rawMaxRows;
  }
  return { path, query, ...(maxRows === undefined ? {} : { maxRows }) };
}

/**
 * 通用端点 URL。
 * @param params - 规范化参数。
 * @returns 完整 URL。
 */
export function apiUrl(params: ApiParams): string {
  const url = new URL(params.path, API_BASE);
  for (const [key, value] of Object.entries(params.query)) {
    url.searchParams.set(key, Array.isArray(value) ? value.map(String).join(',') : String(value));
  }
  return url.toString();
}

/** 交易所排行端点。 */
export function exchangeRankUrl(): string {
  return urlOf('/api/futures/exchange-rank');
}

/** 永续交易对端点。 */
export function pairsMarketsUrl(params: PairsMarketsParams): string {
  return urlOf('/api/futures/pairs-markets', { symbol: params.coin });
}

/** 清算榜端点。 */
export function liquidationCoinsUrl(params: LiquidationCoinsParams): string {
  return urlOf('/api/futures/liquidation/coin-list', {
    ...(params.exchange === undefined ? {} : { exchange: params.exchange }),
  });
}

/** 清算交易所榜端点。 */
export function liquidationExchangesUrl(params: LiquidationExchangesParams): string {
  return urlOf('/api/futures/liquidation/exchange-list', {
    range: params.range,
    ...(params.coin === undefined ? {} : { symbol: params.coin }),
  });
}

/** 交易所未平仓合约端点。 */
export function openInterestExchangesUrl(params: OpenInterestExchangesParams): string {
  return urlOf('/api/futures/open-interest/exchange-list', { symbol: params.coin });
}

/** 多空比端点（按口径分派）。 */
export function longShortRatioUrl(params: LongShortRatioParams): string {
  const path = params.kind === 'global-account'
    ? '/api/futures/global-long-short-account-ratio/history'
    : params.kind === 'top-account'
      ? '/api/futures/top-long-short-account-ratio/history'
      : '/api/futures/top-long-short-position-ratio/history';
  return urlOf(path, {
    exchange: params.exchange,
    symbol: params.symbol,
    interval: params.interval,
    limit: params.limit,
  });
}

/** 加权资金费率端点（按权重分派）。 */
export function fundingRateWeightedUrl(params: FundingRateWeightedParams): string {
  const path = params.weight === 'oi'
    ? '/api/futures/funding-rate/oi-weight-history'
    : '/api/futures/funding-rate/vol-weight-history';
  return urlOf(path, {
    symbol: params.coin,
    interval: params.interval,
    limit: params.limit,
  });
}

/** 期权最大痛点端点。 */
export function optionMaxPainUrl(params: OptionMaxPainParams): string {
  return urlOf('/api/option/max-pain', { symbol: params.coin, exchange: params.exchange });
}

/** 期权汇总端点。 */
export function optionInfoUrl(params: OptionInfoParams): string {
  return urlOf('/api/option/info', { symbol: params.coin });
}

/** 基差端点。 */
export function basisUrl(params: BasisParams): string {
  return urlOf('/api/futures/basis/history', {
    exchange: params.exchange,
    symbol: params.symbol,
    interval: params.interval,
    limit: params.limit,
  });
}

/** CGDI 端点。 */
export function cgdiUrl(): string {
  return urlOf('/api/futures/cgdi-index/history');
}

/** CDRI 端点。 */
export function cdriUrl(): string {
  return urlOf('/api/futures/cdri-index/history');
}

/** Coinbase 溢价端点。 */
export function coinbasePremiumUrl(params: CoinbasePremiumParams): string {
  return urlOf('/api/coinbase-premium-index', {
    interval: params.interval,
    limit: params.limit,
  });
}

/** 交易所余额端点。 */
export function exchangeBalanceListUrl(params: ExchangeBalanceParams): string {
  return urlOf('/api/exchange/balance/list', { symbol: params.coin });
}

// ── 解析 ────────────────────────────────────────────────────────────────

/**
 * 解析交易所排行。
 * @param rows - 上游 `data`。
 * @returns 按未平仓额降序的行。
 */
export function parseExchangeRank(rows: readonly unknown[]): ExchangeRankRow[] | undefined {
  const parsed = rowsOf(rows, (record) => {
    const exchange = typeof record['exchange'] === 'string' ? record['exchange'].trim() : '';
    if (exchange === '') return undefined;
    return {
      exchange,
      ...(optionalNumber(record, 'open_interest_usd') === undefined
        ? {}
        : { openInterestUsd: optionalNumber(record, 'open_interest_usd')! }),
      ...(optionalNumber(record, 'volume_usd') === undefined
        ? {}
        : { volumeUsd: optionalNumber(record, 'volume_usd')! }),
      ...(optionalNumber(record, 'liquidation_usd_24h') === undefined
        ? {}
        : { liquidationUsd24h: optionalNumber(record, 'liquidation_usd_24h')! }),
    };
  });
  return parsed?.sort((a, b) => (b.openInterestUsd ?? -1) - (a.openInterestUsd ?? -1));
}

/**
 * 解析永续交易对快照。
 * @param rows - 上游 `data`。
 * @returns 按未平仓额降序的行。
 */
export function parsePairsMarkets(rows: readonly unknown[]): FuturesPairRow[] | undefined {
  const parsed = rowsOf(rows, (record) => {
    const exchange = typeof record['exchange_name'] === 'string' ? record['exchange_name'].trim() : '';
    const instrumentId = typeof record['instrument_id'] === 'string' ? record['instrument_id'].trim() : '';
    const symbol = typeof record['symbol'] === 'string' ? record['symbol'].trim() : '';
    const price = numberOf(record['current_price']);
    const priceChangePct24h = numberOf(record['price_change_percent_24h']);
    const volumeUsd = numberOf(record['volume_usd']);
    const longVolumeUsd = numberOf(record['long_volume_usd']);
    const shortVolumeUsd = numberOf(record['short_volume_usd']);
    const openInterestUsd = numberOf(record['open_interest_usd']);
    const openInterestQuantity = numberOf(record['open_interest_quantity']);
    const openInterestVolumeRatio = numberOf(record['open_interest_volume_radio']);
    if (exchange === '' || instrumentId === '' || symbol === ''
      || price === undefined || priceChangePct24h === undefined || volumeUsd === undefined
      || longVolumeUsd === undefined || shortVolumeUsd === undefined
      || openInterestUsd === undefined || openInterestQuantity === undefined
      || openInterestVolumeRatio === undefined) {
      return undefined;
    }
    const row: FuturesPairRow = {
      exchange,
      instrumentId,
      symbol,
      price,
      priceChangePct24h,
      volumeUsd,
      longVolumeUsd,
      shortVolumeUsd,
      openInterestUsd,
      openInterestQuantity,
      openInterestVolumeRatio,
    };
    return {
      ...row,
      ...(numberOf(record['open_interest_change_percent_24h']) === undefined
        ? {}
        : { openInterestChangePct24h: numberOf(record['open_interest_change_percent_24h'])! }),
      ...(numberOf(record['funding_rate']) === undefined
        ? {}
        : { fundingRate: numberOf(record['funding_rate'])! }),
      ...(timeOf(record['next_funding_time']) === undefined
        ? {}
        : { nextFundingTime: timeOf(record['next_funding_time'])! }),
      ...(numberOf(record['long_liquidation_usd_24h']) === undefined
        ? {}
        : { longLiquidationUsd24h: numberOf(record['long_liquidation_usd_24h'])! }),
      ...(numberOf(record['short_liquidation_usd_24h']) === undefined
        ? {}
        : { shortLiquidationUsd24h: numberOf(record['short_liquidation_usd_24h'])! }),
    };
  });
  return parsed?.sort((a, b) => b.openInterestUsd - a.openInterestUsd);
}

/**
 * 解析按币清算榜。
 * @param rows - 上游 `data`。
 * @returns 按 24 小时清算额降序的行。
 */
export function parseLiquidationCoins(rows: readonly unknown[]): LiquidationCoinRow[] | undefined {
  const parsed = rowsOf(rows, (record) => {
    const symbol = typeof record['symbol'] === 'string' ? record['symbol'].trim() : '';
    const liquidationUsd24h = numberOf(record['liquidation_usd_24h']);
    const longLiquidationUsd24h = numberOf(record['long_liquidation_usd_24h']);
    const shortLiquidationUsd24h = numberOf(record['short_liquidation_usd_24h']);
    if (symbol === '' || liquidationUsd24h === undefined
      || longLiquidationUsd24h === undefined || shortLiquidationUsd24h === undefined) {
      return undefined;
    }
    const liquidationUsd12h = numberOf(record['liquidation_usd_12h']);
    const liquidationUsd4h = numberOf(record['liquidation_usd_4h']);
    const liquidationUsd1h = numberOf(record['liquidation_usd_1h']);
    return {
      symbol,
      liquidationUsd24h,
      longLiquidationUsd24h,
      shortLiquidationUsd24h,
      ...(liquidationUsd12h === undefined ? {} : { liquidationUsd12h }),
      ...(liquidationUsd4h === undefined ? {} : { liquidationUsd4h }),
      ...(liquidationUsd1h === undefined ? {} : { liquidationUsd1h }),
    };
  });
  return parsed?.sort((a, b) => b.liquidationUsd24h - a.liquidationUsd24h);
}

/**
 * 解析清算交易所榜。
 * @param rows - 上游 `data`。
 * @returns 行（保留上游顺序，可能含 `All` 行）。
 */
export function parseLiquidationExchanges(rows: readonly unknown[]): LiquidationExchangeRow[] | undefined {
  return rowsOf(rows, (record) => {
    const exchange = typeof record['exchange'] === 'string' ? record['exchange'].trim() : '';
    const liquidationUsd = numberOf(record['liquidation_usd']);
    if (exchange === '' || liquidationUsd === undefined) return undefined;
    const long = numberOf(record['longLiquidation_usd']);
    const short = numberOf(record['shortLiquidation_usd']);
    return {
      exchange,
      liquidationUsd,
      ...(long === undefined ? {} : { longLiquidationUsd: long }),
      ...(short === undefined ? {} : { shortLiquidationUsd: short }),
    };
  });
}

/**
 * 解析交易所未平仓合约。
 * @param rows - 上游 `data`。
 * @returns 按未平仓额降序的行。
 */
export function parseOpenInterestExchanges(rows: readonly unknown[]): OpenInterestExchangeRow[] | undefined {
  const parsed = rowsOf(rows, (record) => {
    const exchange = typeof record['exchange'] === 'string' ? record['exchange'].trim() : '';
    const symbol = typeof record['symbol'] === 'string' ? record['symbol'].trim() : '';
    const openInterestUsd = numberOf(record['open_interest_usd']);
    const openInterestQuantity = numberOf(record['open_interest_quantity']);
    if (exchange === '' || symbol === '' || openInterestUsd === undefined || openInterestQuantity === undefined) {
      return undefined;
    }
    return {
      exchange,
      symbol,
      openInterestUsd,
      openInterestQuantity,
      ...(numberOf(record['open_interest_by_coin_margin']) === undefined
        ? {}
        : { openInterestByCoinMargin: numberOf(record['open_interest_by_coin_margin'])! }),
      ...(numberOf(record['open_interest_by_stable_coin_margin']) === undefined
        ? {}
        : { openInterestByStableCoinMargin: numberOf(record['open_interest_by_stable_coin_margin'])! }),
      ...(numberOf(record['open_interest_change_percent_1h']) === undefined
        ? {}
        : { openInterestChangePct1h: numberOf(record['open_interest_change_percent_1h'])! }),
      ...(numberOf(record['open_interest_change_percent_4h']) === undefined
        ? {}
        : { openInterestChangePct4h: numberOf(record['open_interest_change_percent_4h'])! }),
      ...(numberOf(record['open_interest_change_percent_24h']) === undefined
        ? {}
        : { openInterestChangePct24h: numberOf(record['open_interest_change_percent_24h'])! }),
    };
  });
  return parsed?.sort((a, b) => b.openInterestUsd - a.openInterestUsd);
}

/**
 * 解析多空比历史。
 * @param rows - 上游 `data`。
 * @param kind - 口径（决定字段前缀）。
 * @returns 点（升序）或 undefined。
 */
export function parseLongShortPoints(
  rows: readonly unknown[],
  kind: LongShortKind,
): LongShortPoint[] | undefined {
  const prefix = kind === 'global-account' ? 'global_account' : kind === 'top-account' ? 'top_account' : 'top_position';
  return parsePoints(rows, (record) => {
    const time = timeOf(record['time']);
    const longPercent = numberOf(record[`${prefix}_long_percent`]);
    const shortPercent = numberOf(record[`${prefix}_short_percent`]);
    const ratio = numberOf(record[`${prefix}_long_short_ratio`]);
    if (time === undefined || longPercent === undefined || shortPercent === undefined || ratio === undefined) {
      return undefined;
    }
    return { time, longPercent, shortPercent, ratio };
  });
}

/**
 * 解析期权最大痛点。
 * @param rows - 上游 `data`。
 * @returns 按到期日升序的行。
 */
export function parseOptionMaxPain(rows: readonly unknown[]): OptionMaxPainRow[] | undefined {
  const parsed = rowsOf(rows, (record) => {
    const date = typeof record['date'] === 'string' ? record['date'].trim() : '';
    const maxPainPrice = numberOf(record['max_pain_price']);
    const callOpenInterest = numberOf(record['call_open_interest']);
    const putOpenInterest = numberOf(record['put_open_interest']);
    const callOpenInterestNotional = numberOf(record['call_open_interest_notional']);
    const putOpenInterestNotional = numberOf(record['put_open_interest_notional']);
    if (!/^\d{6}$/u.test(date) || maxPainPrice === undefined
      || callOpenInterest === undefined || putOpenInterest === undefined
      || callOpenInterestNotional === undefined || putOpenInterestNotional === undefined) {
      return undefined;
    }
    return {
      date,
      maxPainPrice,
      callOpenInterest,
      putOpenInterest,
      callOpenInterestNotional,
      putOpenInterestNotional,
    };
  });
  return parsed?.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * 解析期权交易所汇总。
 * @param rows - 上游 `data`。
 * @returns 行。
 */
export function parseOptionInfo(rows: readonly unknown[]): OptionInfoRow[] | undefined {
  return rowsOf(rows, (record) => {
    const exchange = typeof record['exchange_name'] === 'string' ? record['exchange_name'].trim() : '';
    const openInterest = numberOf(record['open_interest']);
    if (exchange === '' || openInterest === undefined) return undefined;
    return {
      exchange,
      openInterest,
      ...(numberOf(record['open_interest_usd']) === undefined
        ? {}
        : { openInterestUsd: numberOf(record['open_interest_usd'])! }),
      ...(numberOf(record['open_interest_change_24h']) === undefined
        ? {}
        : { openInterestChangePct24h: numberOf(record['open_interest_change_24h'])! }),
      ...(numberOf(record['volume_usd_24h']) === undefined
        ? {}
        : { volumeUsd24h: numberOf(record['volume_usd_24h'])! }),
    };
  });
}

/**
 * 解析基差历史。
 * @param rows - 上游 `data`。
 * @returns 点（升序）或 undefined。
 */
export function parseBasisPoints(rows: readonly unknown[]): BasisPoint[] | undefined {
  return parsePoints(rows, (record) => {
    const time = timeOf(record['time']);
    const openBasis = numberOf(record['open_basis']);
    const closeBasis = numberOf(record['close_basis']);
    const openChange = numberOf(record['open_change']);
    const closeChange = numberOf(record['close_change']);
    if (time === undefined || openBasis === undefined || closeBasis === undefined
      || openChange === undefined || closeChange === undefined) {
      return undefined;
    }
    return { time, openBasis, closeBasis, openChange, closeChange };
  });
}

/**
 * 解析单值指数历史。
 * @param rows - 上游 `data`。
 * @param field - 值字段名。
 * @returns 点（升序）或 undefined。
 */
export function parseIndexPoints(rows: readonly unknown[], field: string): IndexPoint[] | undefined {
  return parsePoints(rows, (record) => {
    const time = timeOf(record['time']);
    const value = numberOf(record[field]);
    if (time === undefined || value === undefined) return undefined;
    return { time, value };
  });
}

/**
 * 解析 Coinbase 溢价；上游 `time` 是秒，这里折成毫秒。
 * @param rows - 上游 `data`。
 * @returns 点（升序）或 undefined。
 */
export function parseCoinbasePremiumPoints(rows: readonly unknown[]): CoinbasePremiumPoint[] | undefined {
  return parsePoints(rows, (record) => {
    const rawTime = timeOf(record['time']);
    const premium = numberOf(record['premium']);
    const premiumRate = numberOf(record['premium_rate']);
    const coinbasePrice = numberOf(record['coinbase_price']);
    if (rawTime === undefined || premium === undefined || premiumRate === undefined
      || coinbasePrice === undefined) {
      return undefined;
    }
    return {
      time: rawTime < 1e12 ? rawTime * 1000 : rawTime,
      premium,
      premiumRate,
      coinbasePrice,
    };
  });
}

/**
 * 解析交易所余额榜。
 * @param rows - 上游 `data`。
 * @returns 按余额降序的行。
 */
export function parseExchangeBalanceRows(rows: readonly unknown[]): ExchangeBalanceRow[] | undefined {
  const parsed = rowsOf(rows, (record) => {
    const exchange = typeof record['exchange_name'] === 'string' ? record['exchange_name'].trim() : '';
    const totalBalance = numberOf(record['total_balance']);
    if (exchange === '' || totalBalance === undefined) return undefined;
    return {
      exchange,
      totalBalance,
      ...(numberOf(record['balance_change_1d']) === undefined
        ? {}
        : { balanceChange1d: numberOf(record['balance_change_1d'])! }),
      ...(numberOf(record['balance_change_percent_1d']) === undefined
        ? {}
        : { balanceChangePercent1d: numberOf(record['balance_change_percent_1d'])! }),
      ...(numberOf(record['balance_change_7d']) === undefined
        ? {}
        : { balanceChange7d: numberOf(record['balance_change_7d'])! }),
      ...(numberOf(record['balance_change_percent_7d']) === undefined
        ? {}
        : { balanceChangePercent7d: numberOf(record['balance_change_percent_7d'])! }),
      ...(numberOf(record['balance_change_30d']) === undefined
        ? {}
        : { balanceChange30d: numberOf(record['balance_change_30d'])! }),
      ...(numberOf(record['balance_change_percent_30d']) === undefined
        ? {}
        : { balanceChangePercent30d: numberOf(record['balance_change_percent_30d'])! }),
    };
  });
  return parsed?.sort((a, b) => b.totalBalance - a.totalBalance);
}

// ── datasets ───────────────────────────────────────────────────────────────

/** 历史类 dataset 共用的轮询与缓存。 */
const HISTORY = {
  minIntervalMs: HISTORY_MIN_INTERVAL_MS,
  cacheTtlMs: HISTORY_CACHE_TTL_MS,
} as const;

/**
 * 造扩展 dataset。
 * @param options - 认证与共享闸。
 * @returns dataset 列表。
 */
export function coinglassExtendedDatasets(options: CoinglassDatasetOptions): readonly DatasetProvider[] {
  const gate = options.gate ?? createCoinglassGate();

  const exchangeRank: DatasetProvider = {
    id: EXCHANGE_RANK_DATASET,
    title: { zh: 'CoinGlass 交易所排行', en: 'CoinGlass exchange ranking' },
    description: {
      zh: `各交易所的未平仓合约、24 小时成交额与 24 小时清算额；${ATTRIBUTION}`,
      en: `Open interest, 24h volume and 24h liquidations by exchange; ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      limit: { type: 'integer', minimum: 1, maximum: 500, description: '最多回多少行，缺省 100' },
    },
    async read(ctx) {
      const params = exchangeRankParamsOf(ctx.params);
      const rows = await readRows(ctx, exchangeRankUrl(), options, gate);
      const parsed = parseExchangeRank(rows);
      if (parsed === undefined) throw new CoinglassError('upstream-error', 'CoinGlass 交易所排行响应不认识，接口可能已变。');
      const payload: ExchangeRankPayload = { rows: parsed.slice(0, params.limit) };
      return payload;
    },
  };

  const pairsMarkets: DatasetProvider = {
    id: PAIRS_MARKETS_DATASET,
    title: { zh: 'CoinGlass 永续交易对', en: 'CoinGlass perpetual pairs' },
    description: {
      zh: `按币种列出各交易所的永续交易对：价格、涨跌、成交额、未平仓合约与资金费率；${ATTRIBUTION}`,
      en: `Perpetual trading pairs by coin: price, change, volume, open interest and funding; ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      coin: { type: 'string', description: '币种符号，例如 BTC' },
      limit: { type: 'integer', minimum: 1, maximum: 300, description: '按未平仓额降序最多回多少行，缺省 100' },
    },
    async read(ctx) {
      const params = pairsMarketsParamsOf(ctx.params);
      const rows = await readRows(ctx, pairsMarketsUrl(params), options, gate);
      const parsed = parsePairsMarkets(rows);
      if (parsed === undefined) throw new CoinglassError('upstream-error', 'CoinGlass 永续交易对响应不认识，接口可能已变。');
      const payload: FuturesPairsPayload = { coin: params.coin, rows: parsed.slice(0, params.limit) };
      return payload;
    },
  };

  const liquidationCoins: DatasetProvider = {
    id: LIQUIDATION_COINS_DATASET,
    title: { zh: 'CoinGlass 清算榜', en: 'CoinGlass liquidation ranking' },
    description: {
      zh: `按币种列出 24 / 12 / 4 / 1 小时的多空清算金额（USD）；${ATTRIBUTION}`,
      en: `Liquidation amounts by coin over 24 / 12 / 4 / 1 hours (USD); ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      exchange: { type: 'string', description: '交易所名；缺省为全市场合计' },
      limit: { type: 'integer', minimum: 1, maximum: 500, description: '按 24 小时清算额降序最多回多少行，缺省 100' },
    },
    async read(ctx) {
      const params = liquidationCoinsParamsOf(ctx.params);
      const rows = await readRows(ctx, liquidationCoinsUrl(params), options, gate);
      const parsed = parseLiquidationCoins(rows);
      if (parsed === undefined) throw new CoinglassError('upstream-error', 'CoinGlass 清算榜响应不认识，接口可能已变。');
      const payload: LiquidationCoinsPayload = {
        ...(params.exchange === undefined ? {} : { exchange: params.exchange }),
        rows: parsed.slice(0, params.limit),
      };
      return payload;
    },
  };

  const liquidationExchanges: DatasetProvider = {
    id: LIQUIDATION_EXCHANGES_DATASET,
    title: { zh: 'CoinGlass 交易所清算榜', en: 'CoinGlass exchange liquidation ranking' },
    description: {
      zh: `按交易所列出某一时间窗的清算额，可限定币种；${ATTRIBUTION}`,
      en: `Liquidation amounts by exchange for a time range, optionally a coin; ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      coin: { type: 'string', description: '币种符号，例如 BTC；缺省为全币种' },
      range: { type: 'string', enum: [...LIQUIDATION_RANGES], description: '时间窗，缺省 24h' },
    },
    async read(ctx) {
      const params = liquidationExchangesParamsOf(ctx.params);
      const rows = await readRows(ctx, liquidationExchangesUrl(params), options, gate);
      const parsed = parseLiquidationExchanges(rows);
      if (parsed === undefined) throw new CoinglassError('upstream-error', 'CoinGlass 交易所清算榜响应不认识，接口可能已变。');
      const payload: LiquidationExchangesPayload = {
        range: params.range,
        ...(params.coin === undefined ? {} : { coin: params.coin }),
        rows: parsed,
      };
      return payload;
    },
  };

  const openInterestExchanges: DatasetProvider = {
    id: OPEN_INTEREST_EXCHANGES_DATASET,
    title: { zh: 'CoinGlass 交易所未平仓合约', en: 'CoinGlass open interest by exchange' },
    description: {
      zh: `按交易所列出某币种的未平仓合约、数量与变化；${ATTRIBUTION}`,
      en: `Open interest, quantity and change by exchange for a coin; ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      coin: { type: 'string', description: '币种符号，例如 BTC' },
    },
    async read(ctx) {
      const params = openInterestExchangesParamsOf(ctx.params);
      const rows = await readRows(ctx, openInterestExchangesUrl(params), options, gate);
      const parsed = parseOpenInterestExchanges(rows);
      if (parsed === undefined) throw new CoinglassError('upstream-error', 'CoinGlass 交易所未平仓合约响应不认识，接口可能已变。');
      const payload: OpenInterestExchangesPayload = { coin: params.coin, rows: parsed };
      return payload;
    },
  };

  const longShortRatio: DatasetProvider = {
    id: LONG_SHORT_RATIO_DATASET,
    title: { zh: 'CoinGlass 多空比', en: 'CoinGlass long/short ratio' },
    description: {
      zh: `交易所交易对的全局账户 / 大户账户 / 大户持仓多空比历史；${ATTRIBUTION}`,
      en: `Global account, top account and top position long/short ratio history for an exchange pair; ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      kind: { type: 'string', enum: [...LONG_SHORT_KINDS], description: '口径，缺省 global-account' },
      exchange: { type: 'string', description: '交易所名，缺省 Binance' },
      symbol: { type: 'string', description: '交易对，缺省 BTCUSDT' },
      interval: intervalSchemaLite(),
      limit: { type: 'integer', minimum: 1, maximum: 1000, description: '最多回多少条，缺省 30' },
    },
    async read(ctx) {
      const params = longShortRatioParamsOf(ctx.params);
      const rows = await readRows(ctx, longShortRatioUrl(params), options, gate);
      const points = parseLongShortPoints(rows, params.kind);
      if (points === undefined) throw new CoinglassError('upstream-error', 'CoinGlass 多空比响应不认识，接口可能已变。');
      const payload: LongShortRatioPayload = {
        kind: params.kind,
        exchange: params.exchange,
        symbol: params.symbol,
        interval: params.interval,
        points: points.slice(-params.limit),
      };
      return payload;
    },
  };

  const fundingRateWeighted: DatasetProvider = {
    id: FUNDING_RATE_WEIGHTED_DATASET,
    title: { zh: 'CoinGlass 加权资金费率', en: 'CoinGlass weighted funding rate' },
    description: {
      zh: `按币种的未平仓量 / 成交量加权资金费率开高低收（百分数）；${ATTRIBUTION}`,
      en: `Open interest / volume weighted funding-rate OHLC for a coin (percentage); ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      coin: { type: 'string', description: '币种符号，例如 BTC' },
      weight: { type: 'string', enum: [...FUNDING_RATE_WEIGHTS], description: '权重，缺省 oi' },
      interval: intervalSchemaLite(),
      limit: { type: 'integer', minimum: 1, maximum: 1000, description: '最多回多少条，缺省 90' },
    },
    async read(ctx) {
      const params = fundingRateWeightedParamsOf(ctx.params);
      const rows = await readRows(ctx, fundingRateWeightedUrl(params), options, gate);
      const points = parseFundingRatePoints(rows);
      if (points === undefined) throw new CoinglassError('upstream-error', 'CoinGlass 加权资金费率响应不认识，接口可能已变。');
      const payload: FundingRateWeightedPayload = {
        coin: params.coin,
        interval: params.interval,
        weight: params.weight,
        points: points.slice(-params.limit),
      };
      return payload;
    },
  };

  const optionMaxPain: DatasetProvider = {
    id: OPTION_MAX_PAIN_DATASET,
    title: { zh: 'CoinGlass 期权最大痛点', en: 'CoinGlass option max pain' },
    description: {
      zh: `各到期日的最大痛点价格与看涨 / 看跌未平仓；${ATTRIBUTION}`,
      en: `Max pain price and call / put open interest by expiry; ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      coin: { type: 'string', description: '币种符号，例如 BTC' },
      exchange: { type: 'string', description: '交易所名，例如 Deribit' },
    },
    async read(ctx) {
      const params = optionMaxPainParamsOf(ctx.params);
      const rows = await readRows(ctx, optionMaxPainUrl(params), options, gate);
      const parsed = parseOptionMaxPain(rows);
      if (parsed === undefined) throw new CoinglassError('upstream-error', 'CoinGlass 期权最大痛点响应不认识，接口可能已变。');
      const payload: OptionMaxPainPayload = { coin: params.coin, exchange: params.exchange, rows: parsed };
      return payload;
    },
  };

  const optionInfo: DatasetProvider = {
    id: OPTION_INFO_DATASET,
    title: { zh: 'CoinGlass 期权交易所汇总', en: 'CoinGlass option exchange summary' },
    description: {
      zh: `按交易所的期权未平仓与成交额汇总；${ATTRIBUTION}`,
      en: `Option open interest and volume by exchange; ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      coin: { type: 'string', description: '币种符号，例如 BTC' },
    },
    async read(ctx) {
      const params = optionInfoParamsOf(ctx.params);
      const rows = await readRows(ctx, optionInfoUrl(params), options, gate);
      const parsed = parseOptionInfo(rows);
      if (parsed === undefined) throw new CoinglassError('upstream-error', 'CoinGlass 期权交易所汇总响应不认识，接口可能已变。');
      const payload: OptionInfoPayload = { coin: params.coin, rows: parsed };
      return payload;
    },
  };

  const basis: DatasetProvider = {
    id: BASIS_DATASET,
    title: { zh: 'CoinGlass 基差', en: 'CoinGlass basis' },
    description: {
      zh: `交易所交易对的基差百分比历史；${ATTRIBUTION}`,
      en: `Basis percentage history for an exchange trading pair; ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      exchange: { type: 'string', description: '交易所名，例如 Binance' },
      symbol: { type: 'string', description: '交易对，例如 BTCUSDT' },
      interval: intervalSchemaLite(),
      limit: { type: 'integer', minimum: 1, maximum: 1000, description: '最多回多少条，缺省 30' },
    },
    async read(ctx) {
      const params = basisParamsOf(ctx.params);
      const rows = await readRows(ctx, basisUrl(params), options, gate);
      const points = parseBasisPoints(rows);
      if (points === undefined) throw new CoinglassError('upstream-error', 'CoinGlass 基差响应不认识，接口可能已变。');
      const payload: BasisPayload = {
        exchange: params.exchange,
        symbol: params.symbol,
        interval: params.interval,
        points: points.slice(-params.limit),
      };
      return payload;
    },
  };

  const cgdi: DatasetProvider = {
    id: CGDI_DATASET,
    title: { zh: 'CoinGlass CGDI 指数', en: 'CoinGlass CGDI index' },
    description: {
      zh: `CoinGlass 衍生品指数（CGDI）的完整日序列；${ATTRIBUTION}`,
      en: `Full daily history of the CoinGlass Derivatives Index (CGDI); ${ATTRIBUTION}`,
    },
    ...HISTORY,
    async read(ctx) {
      const rows = await readRows(ctx, cgdiUrl(), options, gate);
      const points = parseIndexPoints(rows, 'cgdi_index_value');
      if (points === undefined) throw new CoinglassError('upstream-error', 'CoinGlass CGDI 指数响应不认识，接口可能已变。');
      const payload: IndexSeriesPayload = { points };
      return payload;
    },
  };

  const cdri: DatasetProvider = {
    id: CDRI_DATASET,
    title: { zh: 'CoinGlass CDRI 指数', en: 'CoinGlass CDRI index' },
    description: {
      zh: `CoinGlass 衍生品风险指数（CDRI）的完整日序列；${ATTRIBUTION}`,
      en: `Full daily history of the CoinGlass Derivatives Risk Index (CDRI); ${ATTRIBUTION}`,
    },
    ...HISTORY,
    async read(ctx) {
      const rows = await readRows(ctx, cdriUrl(), options, gate);
      const points = parseIndexPoints(rows, 'cdri_index_value');
      if (points === undefined) throw new CoinglassError('upstream-error', 'CoinGlass CDRI 指数响应不认识，接口可能已变。');
      const payload: IndexSeriesPayload = { points };
      return payload;
    },
  };

  const coinbasePremium: DatasetProvider = {
    id: COINBASE_PREMIUM_DATASET,
    title: { zh: 'CoinGlass Coinbase 溢价', en: 'CoinGlass Coinbase premium' },
    description: {
      zh: `Coinbase 相对 Binance 的 BTC 溢价与溢价率历史；${ATTRIBUTION}`,
      en: `BTC premium and premium-rate history of Coinbase over Binance; ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      interval: intervalSchemaLite(),
      limit: { type: 'integer', minimum: 1, maximum: 1000, description: '最多回多少条，缺省 30' },
    },
    async read(ctx) {
      const params = coinbasePremiumParamsOf(ctx.params);
      const rows = await readRows(ctx, coinbasePremiumUrl(params), options, gate);
      const points = parseCoinbasePremiumPoints(rows);
      if (points === undefined) throw new CoinglassError('upstream-error', 'CoinGlass Coinbase 溢价响应不认识，接口可能已变。');
      const payload: CoinbasePremiumPayload = { interval: params.interval, points: points.slice(-params.limit) };
      return payload;
    },
  };

  const exchangeBalanceList: DatasetProvider = {
    id: EXCHANGE_BALANCE_LIST_DATASET,
    title: { zh: 'CoinGlass 交易所余额', en: 'CoinGlass exchange balances' },
    description: {
      zh: `按交易所列出某币种的链上余额与 1 / 7 / 30 天变化；${ATTRIBUTION}`,
      en: `On-chain balances and 1 / 7 / 30 day changes by exchange for a coin; ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      coin: { type: 'string', description: '币种符号，例如 BTC' },
      limit: { type: 'integer', minimum: 1, maximum: 500, description: '按余额降序最多回多少行，缺省 100' },
    },
    async read(ctx) {
      const params = exchangeBalanceParamsOf(ctx.params);
      const rows = await readRows(ctx, exchangeBalanceListUrl(params), options, gate);
      const parsed = parseExchangeBalanceRows(rows);
      if (parsed === undefined) throw new CoinglassError('upstream-error', 'CoinGlass 交易所余额响应不认识，接口可能已变。');
      const payload: ExchangeBalanceListPayload = { coin: params.coin, rows: parsed.slice(0, params.limit) };
      return payload;
    },
  };

  const api: DatasetProvider = {
    id: API_DATASET,
    title: { zh: 'CoinGlass 通用端点', en: 'CoinGlass raw endpoint' },
    description: {
      zh: `按 CoinGlass 文档的 REST 路径直接读取；query 原样透传，返回 { path, data }；请先看 https://docs.coinglass.com/reference/endpoint-overview 的参数。${ATTRIBUTION}`,
      en: `Read a documented CoinGlass REST path directly; query is passed through and the payload is { path, data }. See https://docs.coinglass.com/reference/endpoint-overview for parameters. ${ATTRIBUTION}`,
    },
    ...HISTORY,
    params: {
      path: { type: 'string', enum: [...COINGLASS_ENDPOINTS], description: 'CoinGlass 文档里的 /api/… 路径' },
      query: { type: 'object', description: '该端点的查询参数（键值对）' },
      maxRows: { type: 'integer', minimum: 1, maximum: 10000, description: '可选：数组结果只留最后 N 条' },
    },
    async read(ctx) {
      const params = apiParamsOf(ctx.params);
      const data = await readData(ctx, apiUrl(params), options, gate);
      const sliced = params.maxRows === undefined || !Array.isArray(data)
        ? data
        : data.slice(-params.maxRows);
      return { path: params.path, data: sliced };
    },
  };

  return [
    api,
    exchangeRank,
    pairsMarkets,
    liquidationCoins,
    liquidationExchanges,
    openInterestExchanges,
    longShortRatio,
    fundingRateWeighted,
    optionMaxPain,
    optionInfo,
    basis,
    cgdi,
    cdri,
    coinbasePremium,
    exchangeBalanceList,
  ];
}

/** 周期参数的文档形状。 */
function intervalSchemaLite(): Record<string, unknown> {
  return {
    type: 'string',
    enum: [...INTERVALS],
    description: `区间周期，缺省 1d；可用值 ${INTERVALS.join(' / ')}。最短可用周期取决于 CoinGlass 套餐（Hobbyist 4h 起）`,
  };
}

