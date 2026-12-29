import type { ExecutorMarketData, ExecutorMarketQuery, TradingAccount } from 'dsh-invest';
import { LINEAR_MARKET, upstreamTickerOf } from '../shared/market.ts';
import { symbolFiltersOf, type BinanceRest } from './binance-rest.ts';
import { BINANCE_INTERVALS } from './venue.ts';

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

/** Same unsigned REST client, environment and egress as the selected USDⓈ-M executor. */
export async function readUsdmMarket(rest: BinanceRest, account: TradingAccount, query: ExecutorMarketQuery): Promise<ExecutorMarketData> {
  const get = (endpoint: string, params?: Record<string, string>) =>
    rest.request(account, 'GET', '/fapi/v1/' + endpoint, params);
  switch (query.kind) {
    case 'time':
      return { kind: query.kind, time: numberOf(record(await get('time'))['serverTime']) };
    case 'instruments': {
      const instruments = rows(record(await get('exchangeInfo'))['symbols']).map(record);
      return { kind: query.kind, items: instruments.map(row => {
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
      return { kind: query.kind, items: rows(await get('premiumIndex')).map(record).map(row => ({
        ticker: tickerOf(row), time: numberOf(row['time']), price: numberOf(row['markPrice']),
      })) };
    case 'fundingIntervals':
      return { kind: query.kind, items: rows(await get('fundingInfo')).map(record).map(row => ({
        ticker: tickerOf(row), intervalMs: numberOf(row['fundingIntervalHours']) * 3_600_000,
      })) };
    case 'funding':
    case 'bars': {
      const symbol = upstreamTickerOf({ ticker: query.ticker, market: LINEAR_MARKET });
      const params = {
        symbol, limit: String(query.limit),
        ...(query.from === undefined ? {} : { startTime: String(query.from) }),
        ...(query.to === undefined ? {} : { endTime: String(query.to) }),
      };
      if (query.kind === 'funding') {
        return { kind: query.kind, items: rows(await get('fundingRate', params)).map(record).map(row => {
          if (tickerOf(row) !== symbol) throw new Error('unexpected funding symbol');
          return { time: numberOf(row['fundingTime']), rate: numberOf(row['fundingRate']) };
        }) };
      }
      const interval = Object.hasOwn(BINANCE_INTERVALS, query.timeframe)
        ? BINANCE_INTERVALS[query.timeframe]! : query.timeframe;
      return { kind: query.kind, items: rows(await get('klines', { ...params, interval })).map(value => {
        const row = rows(value);
        return {
          time: numberOf(row[0]), open: numberOf(row[1]), high: numberOf(row[2]), low: numberOf(row[3]),
          close: numberOf(row[4]), volume: numberOf(row[5]), closeTime: numberOf(row[6]), quoteVolume: numberOf(row[7]),
          trades: numberOf(row[8]), takerBuyVolume: numberOf(row[9]), takerBuyQuoteVolume: numberOf(row[10]),
        };
      }) };
    }
  }
}
