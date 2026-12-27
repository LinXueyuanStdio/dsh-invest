/**
 * 加密货币页「衍生品」卡片的场景声明。
 *
 * 载荷契约归应用所有；CoinGlass provider 用 scene binding 自荐。没有候选时核心
 * 返回 `not-covered`，卡片整张隐藏（和「未配置」一样）。
 *
 * @module dsh-invest-market/shared/crypto-derivative-scenes
 */

import type { SceneDeclaration } from 'dsh-invest';
import { scenePath } from './scene-title.ts';
import { isNumber, isRecord, isText, type Verdict } from './scene-validate.ts';

/** 场景版本；载荷形状变化时 +1。 */
export const CRYPTO_DERIVATIVE_SCENE_VERSION = 1;

/** 清算榜。 */
export const SCENE_CRYPTO_LIQUIDATION_RANK = 'market:crypto-liquidation-rank';
/** 交易所排行。 */
export const SCENE_CRYPTO_EXCHANGE_RANK = 'market:crypto-exchange-rank';
/** 按币种的永续交易对快照。 */
export const SCENE_CRYPTO_PERP_PAIRS = 'market:crypto-perp-pairs';
/** 多空比历史。 */
export const SCENE_CRYPTO_LONG_SHORT = 'market:crypto-long-short';
/** 加密 ETF 流量。 */
export const SCENE_CRYPTO_ETF_FLOWS = 'market:crypto-etf-flows';
/** 期权最大痛点。 */
export const SCENE_CRYPTO_MAX_PAIN = 'market:crypto-max-pain';
/** 交易所余额。 */
export const SCENE_CRYPTO_EXCHANGE_BALANCE = 'market:crypto-exchange-balance';
/** 期货基差。 */
export const SCENE_CRYPTO_BASIS = 'market:crypto-basis';

export interface CryptoLiquidationRow {
  readonly symbol: string;
  readonly liquidationUsd24h: number;
  readonly longLiquidationUsd24h: number;
  readonly shortLiquidationUsd24h: number;
  readonly liquidationUsd12h?: number;
  readonly liquidationUsd4h?: number;
  readonly liquidationUsd1h?: number;
}

export interface CryptoLiquidationPayload {
  readonly exchange?: string;
  readonly rows: readonly CryptoLiquidationRow[];
}

export interface CryptoExchangeRankRow {
  readonly exchange: string;
  readonly openInterestUsd?: number;
  readonly volumeUsd?: number;
  readonly liquidationUsd24h?: number;
}

export interface CryptoExchangeRankPayload {
  readonly rows: readonly CryptoExchangeRankRow[];
}

export interface CryptoPerpPairRow {
  readonly exchange: string;
  readonly instrumentId: string;
  readonly symbol: string;
  readonly price: number;
  readonly priceChangePct24h: number;
  readonly volumeUsd: number;
  readonly longVolumeUsd: number;
  readonly shortVolumeUsd: number;
  readonly openInterestUsd: number;
  readonly openInterestQuantity: number;
  readonly openInterestChangePct24h?: number;
  readonly fundingRate?: number;
  readonly nextFundingTime?: number;
  readonly longLiquidationUsd24h?: number;
  readonly shortLiquidationUsd24h?: number;
  readonly openInterestVolumeRatio: number;
}

export interface CryptoPerpPairsPayload {
  readonly coin: string;
  readonly rows: readonly CryptoPerpPairRow[];
}

export interface CryptoLongShortPoint {
  readonly time: number;
  readonly longPercent: number;
  readonly shortPercent: number;
  readonly ratio: number;
}

export interface CryptoLongShortPayload {
  readonly kind: string;
  readonly exchange: string;
  readonly symbol: string;
  readonly interval: string;
  readonly points: readonly CryptoLongShortPoint[];
}

export interface CryptoEtfFlowBreakdown {
  readonly ticker: string;
  readonly flowUsd: number | null;
}

export interface CryptoEtfFlowPoint {
  readonly time: number;
  readonly flowUsd: number;
  readonly priceUsd: number;
  readonly etfFlows: readonly CryptoEtfFlowBreakdown[];
}

export interface CryptoEtfFlowsPayload {
  readonly asset: string;
  readonly days: number;
  readonly points: readonly CryptoEtfFlowPoint[];
}

export interface CryptoMaxPainRow {
  readonly date: string;
  readonly maxPainPrice: number;
  readonly callOpenInterest: number;
  readonly putOpenInterest: number;
  readonly callOpenInterestNotional: number;
  readonly putOpenInterestNotional: number;
}

export interface CryptoMaxPainPayload {
  readonly coin: string;
  readonly exchange: string;
  readonly rows: readonly CryptoMaxPainRow[];
}

export interface CryptoExchangeBalanceRow {
  readonly exchange: string;
  readonly totalBalance: number;
  readonly balanceChange1d?: number;
  readonly balanceChangePercent1d?: number;
  readonly balanceChange7d?: number;
  readonly balanceChangePercent7d?: number;
  readonly balanceChange30d?: number;
  readonly balanceChangePercent30d?: number;
}

export interface CryptoExchangeBalancePayload {
  readonly coin: string;
  readonly rows: readonly CryptoExchangeBalanceRow[];
}

export interface CryptoBasisPoint {
  readonly time: number;
  readonly openBasis: number;
  readonly closeBasis: number;
  readonly openChange: number;
  readonly closeChange: number;
}

export interface CryptoBasisPayload {
  readonly exchange: string;
  readonly symbol: string;
  readonly interval: string;
  readonly points: readonly CryptoBasisPoint[];
}

type RowCheck = (row: Record<string, unknown>) => string | undefined;

function checkRows(rows: readonly unknown[], element: string, check: RowCheck): Verdict {
  for (const row of rows) {
    if (!isRecord(row)) return `${element} 的元素不是对象`;
    const problem = check(row);
    if (problem !== undefined) return problem;
  }
  return true;
}

function optionalNumber(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return value === undefined || isNumber(value) ? undefined : `${key} 不是有限数`;
}

/** 清算榜载荷。 */
export function validateCryptoLiquidation(data: unknown): Verdict {
  if (!isRecord(data)) return '载荷不是对象';
  if (!Array.isArray(data['rows'])) return 'rows 不是数组';
  if (data['exchange'] !== undefined && !isText(data['exchange'])) return 'exchange 不是字符串';
  return checkRows(data['rows'], 'rows', (row) => {
    if (!isText(row['symbol'])) return 'row.symbol 不是字符串';
    for (const field of ['liquidationUsd24h', 'longLiquidationUsd24h', 'shortLiquidationUsd24h'] as const) {
      if (!isNumber(row[field])) return `row.${field} 不是有限数`;
    }
    for (const field of ['liquidationUsd12h', 'liquidationUsd4h', 'liquidationUsd1h'] as const) {
      const problem = optionalNumber(row, field);
      if (problem !== undefined) return problem;
    }
    return undefined;
  });
}

/** 交易所排行载荷。 */
export function validateCryptoExchangeRank(data: unknown): Verdict {
  if (!isRecord(data)) return '载荷不是对象';
  if (!Array.isArray(data['rows'])) return 'rows 不是数组';
  return checkRows(data['rows'], 'rows', (row) => {
    if (!isText(row['exchange'])) return 'row.exchange 不是字符串';
    for (const field of ['openInterestUsd', 'volumeUsd', 'liquidationUsd24h'] as const) {
      const problem = optionalNumber(row, field);
      if (problem !== undefined) return problem;
    }
    return undefined;
  });
}

/** 永续交易对载荷。 */
export function validateCryptoPerpPairs(data: unknown): Verdict {
  if (!isRecord(data)) return '载荷不是对象';
  if (!isText(data['coin'])) return 'coin 不是字符串';
  if (!Array.isArray(data['rows'])) return 'rows 不是数组';
  return checkRows(data['rows'], 'rows', (row) => {
    for (const field of ['exchange', 'instrumentId', 'symbol'] as const) {
      if (!isText(row[field])) return `row.${field} 不是字符串`;
    }
    for (const field of [
      'price', 'priceChangePct24h', 'volumeUsd', 'longVolumeUsd', 'shortVolumeUsd',
      'openInterestUsd', 'openInterestQuantity', 'openInterestVolumeRatio',
    ] as const) {
      if (!isNumber(row[field])) return `row.${field} 不是有限数`;
    }
    for (const field of [
      'openInterestChangePct24h', 'fundingRate', 'nextFundingTime',
      'longLiquidationUsd24h', 'shortLiquidationUsd24h',
    ] as const) {
      const problem = optionalNumber(row, field);
      if (problem !== undefined) return problem;
    }
    return undefined;
  });
}

/** 多空比载荷。 */
export function validateCryptoLongShort(data: unknown): Verdict {
  if (!isRecord(data)) return '载荷不是对象';
  for (const field of ['kind', 'exchange', 'symbol', 'interval'] as const) {
    if (!isText(data[field])) return `${field} 不是字符串`;
  }
  if (!Array.isArray(data['points'])) return 'points 不是数组';
  for (const point of data['points']) {
    if (!isRecord(point)) return 'points 的元素不是对象';
    for (const field of ['time', 'longPercent', 'shortPercent', 'ratio'] as const) {
      if (!isNumber(point[field])) return `point.${field} 不是有限数`;
    }
  }
  return true;
}

/** ETF 流量载荷。 */
export function validateCryptoEtfFlows(data: unknown): Verdict {
  if (!isRecord(data)) return '载荷不是对象';
  if (!isText(data['asset'])) return 'asset 不是字符串';
  if (!isNumber(data['days'])) return 'days 不是有限数';
  if (!Array.isArray(data['points'])) return 'points 不是数组';
  return checkRows(data['points'], 'points', (point) => {
    for (const field of ['time', 'flowUsd', 'priceUsd'] as const) {
      if (!isNumber(point[field])) return `point.${field} 不是有限数`;
    }
    if (point['etfFlows'] !== undefined) {
      if (!Array.isArray(point['etfFlows'])) return 'point.etfFlows 不是数组';
      for (const entry of point['etfFlows']) {
        if (!isRecord(entry)) return 'etfFlows 的元素不是对象';
        if (!isText(entry['ticker'])) return 'etfFlows.ticker 不是字符串';
        if (entry['flowUsd'] !== null && entry['flowUsd'] !== undefined && !isNumber(entry['flowUsd'])) {
          return 'etfFlows.flowUsd 不是有限数';
        }
      }
    }
    return undefined;
  });
}

/** 期权最大痛点载荷。 */
export function validateCryptoMaxPain(data: unknown): Verdict {
  if (!isRecord(data)) return '载荷不是对象';
  if (!isText(data['coin'])) return 'coin 不是字符串';
  if (!isText(data['exchange'])) return 'exchange 不是字符串';
  if (!Array.isArray(data['rows'])) return 'rows 不是数组';
  return checkRows(data['rows'], 'rows', (row) => {
    if (!isText(row['date'])) return 'row.date 不是字符串';
    for (const field of [
      'maxPainPrice', 'callOpenInterest', 'putOpenInterest',
      'callOpenInterestNotional', 'putOpenInterestNotional',
    ] as const) {
      if (!isNumber(row[field])) return `row.${field} 不是有限数`;
    }
    return undefined;
  });
}

/** 交易所余额载荷。 */
export function validateCryptoExchangeBalance(data: unknown): Verdict {
  if (!isRecord(data)) return '载荷不是对象';
  if (!isText(data['coin'])) return 'coin 不是字符串';
  if (!Array.isArray(data['rows'])) return 'rows 不是数组';
  return checkRows(data['rows'], 'rows', (row) => {
    if (!isText(row['exchange'])) return 'row.exchange 不是字符串';
    if (!isNumber(row['totalBalance'])) return 'row.totalBalance 不是有限数';
    for (const field of [
      'balanceChange1d', 'balanceChangePercent1d', 'balanceChange7d',
      'balanceChangePercent7d', 'balanceChange30d', 'balanceChangePercent30d',
    ] as const) {
      const problem = optionalNumber(row, field);
      if (problem !== undefined) return problem;
    }
    return undefined;
  });
}

/** 基差载荷。 */
export function validateCryptoBasis(data: unknown): Verdict {
  if (!isRecord(data)) return '载荷不是对象';
  for (const field of ['exchange', 'symbol', 'interval'] as const) {
    if (!isText(data[field])) return `${field} 不是字符串`;
  }
  if (!Array.isArray(data['points'])) return 'points 不是数组';
  for (const point of data['points']) {
    if (!isRecord(point)) return 'points 的元素不是对象';
    for (const field of ['time', 'openBasis', 'closeBasis', 'openChange', 'closeChange'] as const) {
      if (!isNumber(point[field])) return `point.${field} 不是有限数`;
    }
  }
  return true;
}

/** 加密货币页的八个衍生品场景。 */
export const CRYPTO_DERIVATIVE_SCENES: readonly SceneDeclaration[] = [
  {
    id: SCENE_CRYPTO_LIQUIDATION_RANK,
    version: CRYPTO_DERIVATIVE_SCENE_VERSION,
    title: scenePath('crypto', { zh: '清算榜', en: 'Liquidation ranking' }),
    validate: validateCryptoLiquidation,
  },
  {
    id: SCENE_CRYPTO_EXCHANGE_RANK,
    version: CRYPTO_DERIVATIVE_SCENE_VERSION,
    title: scenePath('crypto', { zh: '交易所排行', en: 'Exchange ranking' }),
    validate: validateCryptoExchangeRank,
  },
  {
    id: SCENE_CRYPTO_PERP_PAIRS,
    version: CRYPTO_DERIVATIVE_SCENE_VERSION,
    title: scenePath('crypto', { zh: '永续交易对', en: 'Perpetual pairs' }),
    validate: validateCryptoPerpPairs,
  },
  {
    id: SCENE_CRYPTO_LONG_SHORT,
    order: ['coinglass:long-short-ratio', 'binance:long-short'],
    version: CRYPTO_DERIVATIVE_SCENE_VERSION,
    title: scenePath('crypto', { zh: '多空比', en: 'Long/short ratio' }),
    validate: validateCryptoLongShort,
  },
  {
    id: SCENE_CRYPTO_ETF_FLOWS,
    version: CRYPTO_DERIVATIVE_SCENE_VERSION,
    title: scenePath('crypto', { zh: 'ETF 流量', en: 'ETF flows' }),
    validate: validateCryptoEtfFlows,
  },
  {
    id: SCENE_CRYPTO_MAX_PAIN,
    version: CRYPTO_DERIVATIVE_SCENE_VERSION,
    title: scenePath('crypto', { zh: '期权最大痛点', en: 'Option max pain' }),
    validate: validateCryptoMaxPain,
  },
  {
    id: SCENE_CRYPTO_EXCHANGE_BALANCE,
    version: CRYPTO_DERIVATIVE_SCENE_VERSION,
    title: scenePath('crypto', { zh: '交易所余额', en: 'Exchange balances' }),
    validate: validateCryptoExchangeBalance,
  },
  {
    id: SCENE_CRYPTO_BASIS,
    version: CRYPTO_DERIVATIVE_SCENE_VERSION,
    title: scenePath('crypto', { zh: '期货基差', en: 'Futures basis' }),
    validate: validateCryptoBasis,
  },
];
