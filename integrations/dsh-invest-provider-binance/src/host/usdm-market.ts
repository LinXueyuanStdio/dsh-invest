import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import { LINEAR_MARKET, upstreamTickerOf } from '../shared/market.ts';
import { FUTURES_BASE, FUTURES_TESTNET_BASE } from '../shared/descriptor.ts';
import { symbolFiltersOf } from './binance-rest.ts';
import { readJson } from './premium-index.ts';

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid Binance market record');
  return value as Record<string, unknown>;
}

function rows(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('invalid Binance market page');
  return value;
}

function numberOf(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  throw new Error('invalid Binance market number');
}

function tickerOf(row: Record<string, unknown>) {
  const ticker = row['symbol'];
  if (typeof ticker !== 'string' || !ticker) throw new Error('invalid Binance symbol');
  return ticker;
}

/** Public data shared by on-demand reads and the dataset subscription hub. */
export function usdmMarketDataset(testnet: boolean): DatasetProvider {
  const origin = testnet ? FUTURES_TESTNET_BASE : FUTURES_BASE;
  return {
    id: testnet ? 'binance:usdm-testnet' : 'binance:usdm-public',
    title: { zh: 'Binance U 本位公开行情', en: 'Binance USDⓈ-M public market' },
    read: context => readPage(origin, context),
    classifyError: error => (error as { code?: string })?.code === 'rate-limited' ? 'rate-limited' : undefined,
  };
}

async function readPage(origin: string, { params: query, port }: DatasetReadContext) {
  const get = (endpoint: string, params?: Record<string, string>) =>
    readJson(port, origin + '/fapi/v1/' + endpoint + (params ? '?' + new URLSearchParams(params).toString() : ''));
  const kind = query['kind'];
  switch (kind) {
    case 'time':
      return { kind, time: numberOf(record(await get('time'))['serverTime']) };
    case 'instruments': {
      const instruments = rows(record(await get('exchangeInfo'))['symbols']).map(record);
      return { kind, items: instruments.map(row => {
        const ticker = tickerOf(row);
        const base = row['baseAsset'];
        const quote = row['quoteAsset'];
        return {
          ticker, tradable: row['status'] === 'TRADING', perpetual: row['contractType'] === 'PERPETUAL',
          ...(typeof base === 'string' ? { baseAsset: base } : {}),
          ...(typeof quote === 'string' ? { quoteAsset: quote } : {}),
          ...symbolFiltersOf({ symbols: [row] }, ticker),
        };
      }) };
    }
    case 'marks':
      return { kind, items: rows(await get('premiumIndex')).map(record).map(row => ({
        ticker: tickerOf(row), time: numberOf(row['time']), price: numberOf(row['markPrice']),
      })) };
    case 'fundingIntervals':
      return { kind, items: rows(await get('fundingInfo')).map(record).map(row => ({
        ticker: tickerOf(row), intervalMs: numberOf(row['fundingIntervalHours']) * 3_600_000,
      })) };
    case 'funding': {
      const ticker = query['ticker'];
      const limit = query['limit'] ?? 500;
      if (typeof ticker !== 'string' || !ticker.trim() || typeof limit !== 'number' ||
        !Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error('invalid funding window');
      const symbol = upstreamTickerOf({ ticker, market: LINEAR_MARKET });
      const params = {
        symbol, limit: String(limit),
        ...(query['from'] === undefined ? {} : { startTime: String(query['from']) }),
        ...(query['to'] === undefined ? {} : { endTime: String(query['to']) }),
      };
      return { kind, items: rows(await get('fundingRate', params)).map(record).map(row => {
        if (tickerOf(row) !== symbol) throw new Error('unexpected funding symbol');
        return { time: numberOf(row['fundingTime']), rate: numberOf(row['fundingRate']) };
      }) };
    }
    default: throw new Error('unsupported market dataset query');
  }
}
