import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import { LINEAR_MARKET, upstreamTickerOf } from '../shared/market.ts';
import { FUTURES_BASE, FUTURES_TESTNET_BASE } from '../shared/descriptor.ts';
import { symbolFiltersOf } from './binance-rest.ts';
import { readJson } from './dataset-http.ts';
import { isUsdmPerpetual } from './parse.ts';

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

function invalidQuery(): never {
  throw Object.assign(new Error('Invalid Binance market query'), { code: 'bad-args' });
}

function timestamp(value: unknown) {
  if (value === undefined) return;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) invalidQuery();
  return value;
}

/** Actual settlements, not the estimated rate on the mark-price stream. */
export const usdmSettlements: DatasetProvider = {
  id: 'binance:usdm-settlements',
  title: { zh: 'U 本位最近资金费率结算', en: 'USDⓈ-M latest funding settlements' },
  strategyPublic: true,
  minIntervalMs: 60_000,
  async read({ port }) {
    const page = await readJson(port, FUTURES_BASE + '/fapi/v1/fundingRate?limit=1000');
    const rates: Record<string, { time: number; rate: number }> = Object.create(null);
    for (const row of rows(page).map(record)) {
      const symbol = tickerOf(row);
      const time = numberOf(row['fundingTime']);
      if (!rates[symbol] || rates[symbol]!.time < time) {
        rates[symbol] = { time, rate: numberOf(row['fundingRate']) };
      }
    }
    return { rates };
  },
};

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
  if (kind !== 'funding' && Object.keys(query).length !== 1) invalidQuery();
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
          ticker, tradable: row['status'] === 'TRADING', perpetual: isUsdmPerpetual(row['contractType']),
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
      const limit = query['limit'] === undefined ? 500 : query['limit'];
      const from = timestamp(query['from']);
      const to = timestamp(query['to']);
      if (Object.keys(query).some(key => !['kind', 'ticker', 'from', 'to', 'limit'].includes(key))
        || typeof ticker !== 'string' || !ticker.trim() || ticker.length > 128
        || typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 1000
        || (from !== undefined && to !== undefined && from > to)) invalidQuery();
      const symbol = upstreamTickerOf({ ticker, market: LINEAR_MARKET });
      if (!symbol) invalidQuery();
      const params = {
        symbol, limit: String(limit),
        ...(from === undefined ? {} : { startTime: String(from) }),
        ...(to === undefined ? {} : { endTime: String(to) }),
      };
      return { kind, items: rows(await get('fundingRate', params)).map(record).map(row => {
        if (tickerOf(row) !== symbol) throw new Error('unexpected funding symbol');
        return { time: numberOf(row['fundingTime']), rate: numberOf(row['fundingRate']) };
      }) };
    }
    default: return invalidQuery();
  }
}
