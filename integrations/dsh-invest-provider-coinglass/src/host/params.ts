/**
 * 四个 dataset 的参数校验与请求 URL。
 *
 * 参数名使用用户会写的词；`interval` 只接受 CoinGlass 文档列出的取值，越界与类型不对
 * 在本地就折成 `bad-args`，不浪费一次受配额限制的请求。
 *
 * @module dsh-invest-provider-coinglass/host/params
 */

import { API_BASE } from '../shared/descriptor.ts';
import {
  DEFAULT_EXCHANGES,
  DEFAULT_INTERVAL,
  ETF_ASSETS,
  ETF_DAYS,
  FUNDING_RATE_LIMIT,
  INTERVALS,
  LIQUIDATION_LIMIT,
  OPEN_INTEREST_LIMIT,
  type CoinglassInterval,
  type EtfAsset,
  type LimitRange,
} from '../shared/datasets.ts';
import { CoinglassError } from './errors.ts';

/** 参数不合法。 */
function bad(message: string): never {
  throw new CoinglassError('bad-args', message);
}

/** 币种符号（大写）。 */
export function coinOf(params: Readonly<Record<string, unknown>>): string {
  const raw = params['coin'];
  if (typeof raw !== 'string' || raw.trim() === '') bad('coin 必填，例如 BTC');
  const coin = raw.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._-]{0,39}$/u.test(coin)) bad('coin 只接受币种符号，例如 BTC');
  return coin;
}

/** 交易所名。 */
export function exchangeOf(params: Readonly<Record<string, unknown>>, key: 'exchange'): string {
  const raw = params[key];
  if (typeof raw !== 'string' || raw.trim() === '') bad(`${key} 必填，例如 Binance`);
  const value = raw.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/u.test(value)) bad(`${key} 只接受交易所名，例如 Binance`);
  return value;
}

/** 交易对符号。 */
export function symbolOf(params: Readonly<Record<string, unknown>>): string {
  const raw = params['symbol'];
  if (typeof raw !== 'string' || raw.trim() === '') bad('symbol 必填，例如 BTCUSDT');
  const value = raw.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._/:-]{0,39}$/u.test(value)) bad('symbol 只接受交易对，例如 BTCUSDT');
  return value;
}

/** 逗号分隔的交易所集合；缺省 Binance,OKX,Bybit。 */
function exchangesOf(params: Readonly<Record<string, unknown>>): readonly string[] {
  const raw = params['exchanges'];
  if (raw === undefined) return [...DEFAULT_EXCHANGES];
  if (typeof raw !== 'string') bad('exchanges 必须是逗号分隔的字符串，例如 Binance,OKX,Bybit');
  const names = raw.split(',').map((one) => one.trim());
  if (names.some((one) => one === '')) bad('exchanges 里有空的交易所名');
  for (const name of names) {
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/u.test(name)) bad(`exchanges 里的交易所名不认识：${name}`);
  }
  return [...new Set(names)];
}

/** `interval`；缺省 `1d`。 */
export function intervalOf(params: Readonly<Record<string, unknown>>): CoinglassInterval {
  const raw = params['interval'];
  if (raw === undefined) return DEFAULT_INTERVAL;
  if (typeof raw !== 'string') bad(`interval 只接受 ${INTERVALS.join(' / ')}`);
  const value = raw.trim().toLowerCase();
  if (!(INTERVALS as readonly string[]).includes(value)) {
    bad(`interval 只接受 ${INTERVALS.join(' / ')}`);
  }
  return value as CoinglassInterval;
}

/** `limit`（整数，带上下限与缺省）。 */
export function limitOf(raw: unknown, range: LimitRange, label = 'limit'): number {
  if (raw === undefined) return range.default;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < range.min || raw > range.max) {
    bad(`${label} 必须是 ${range.min}–${range.max} 的整数`);
  }
  return raw;
}

/** `unit`；缺省 `usd`。 */
function unitOf(params: Readonly<Record<string, unknown>>): 'usd' | 'coin' {
  const raw = params['unit'];
  if (raw === undefined) return 'usd';
  if (raw === 'usd' || raw === 'coin') return raw;
  bad('unit 只接受 usd 或 coin');
}

/** `asset`；缺省 `bitcoin`。 */
function assetOf(params: Readonly<Record<string, unknown>>): EtfAsset {
  const raw = params['asset'];
  if (raw === undefined) return 'bitcoin';
  if (typeof raw !== 'string' || !(ETF_ASSETS as readonly string[]).includes(raw.trim().toLowerCase())) {
    bad(`asset 只接受 ${ETF_ASSETS.join(' / ')}`);
  }
  return raw.trim().toLowerCase() as EtfAsset;
}

/** 清算历史参数。 */
export interface LiquidationParams {
  readonly coin: string;
  readonly exchanges: readonly string[];
  readonly interval: CoinglassInterval;
  readonly limit: number;
}

/** 未平仓合约参数。 */
export interface OpenInterestParams {
  readonly coin: string;
  readonly interval: CoinglassInterval;
  readonly limit: number;
  readonly unit: 'usd' | 'coin';
}

/** 资金费率参数。 */
export interface FundingRateParams {
  readonly exchange: string;
  readonly symbol: string;
  readonly interval: CoinglassInterval;
  readonly limit: number;
}

/** ETF 流量参数。 */
export interface EtfFlowsParams {
  readonly asset: EtfAsset;
  readonly days: number;
}

/**
 * 校验清算历史参数。
 * @param params - 已过 `canonicalParams` 的参数。
 * @returns 规范化参数。
 */
export function liquidationParamsOf(params: Readonly<Record<string, unknown>>): LiquidationParams {
  return {
    coin: coinOf(params),
    exchanges: exchangesOf(params),
    interval: intervalOf(params),
    limit: limitOf(params['limit'], LIQUIDATION_LIMIT),
  };
}

/**
 * 校验未平仓合约参数。
 * @param params - 已过 `canonicalParams` 的参数。
 * @returns 规范化参数。
 */
export function openInterestParamsOf(params: Readonly<Record<string, unknown>>): OpenInterestParams {
  return {
    coin: coinOf(params),
    interval: intervalOf(params),
    limit: limitOf(params['limit'], OPEN_INTEREST_LIMIT),
    unit: unitOf(params),
  };
}

/**
 * 校验资金费率参数。
 * @param params - 已过 `canonicalParams` 的参数。
 * @returns 规范化参数。
 */
export function fundingRateParamsOf(params: Readonly<Record<string, unknown>>): FundingRateParams {
  return {
    exchange: exchangeOf(params, 'exchange'),
    symbol: symbolOf(params),
    interval: intervalOf(params),
    limit: limitOf(params['limit'], FUNDING_RATE_LIMIT),
  };
}

/**
 * 校验 ETF 流量参数。
 * @param params - 已过 `canonicalParams` 的参数。
 * @returns 规范化参数。
 */
export function etfFlowsParamsOf(params: Readonly<Record<string, unknown>>): EtfFlowsParams {
  return {
    asset: assetOf(params),
    days: limitOf(params['days'], ETF_DAYS, 'days'),
  };
}

/** 拼一个 CoinGlass 请求 URL。 */
export function urlOf(path: string, query: Readonly<Record<string, string | number>> = {}): string {
  const url = new URL(path, API_BASE);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
  return url.toString();
}

/**
 * 清算历史端点。
 * @param params - 规范化参数。
 * @returns 完整 URL。
 */
export function liquidationHistoryUrl(params: LiquidationParams): string {
  return urlOf('/api/futures/liquidation/aggregated-history', {
    exchange_list: params.exchanges.join(','),
    symbol: params.coin,
    interval: params.interval,
    limit: params.limit,
  });
}

/**
 * 未平仓合约端点。
 * @param params - 规范化参数。
 * @returns 完整 URL。
 */
export function openInterestHistoryUrl(params: OpenInterestParams): string {
  return urlOf('/api/futures/open-interest/aggregated-history', {
    symbol: params.coin,
    interval: params.interval,
    limit: params.limit,
    unit: params.unit,
  });
}

/**
 * 资金费率端点。
 * @param params - 规范化参数。
 * @returns 完整 URL。
 */
export function fundingRateHistoryUrl(params: FundingRateParams): string {
  return urlOf('/api/futures/funding-rate/history', {
    exchange: params.exchange,
    symbol: params.symbol,
    interval: params.interval,
    limit: params.limit,
  });
}

/**
 * ETF 流量端点；上游不接受任何查询参数。
 * @param params - 规范化参数。
 * @returns 完整 URL。
 */
export function etfFlowsHistoryUrl(params: EtfFlowsParams): string {
  return urlOf(`/api/etf/${params.asset}/flow-history`);
}
