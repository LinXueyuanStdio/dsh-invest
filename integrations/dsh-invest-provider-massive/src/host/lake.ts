/** 加密市场全天开市。回填从窗口左端向前翻页，图表历史则取右端。 */
import type { CatalogFacet, LakeFacet, MarketCalendar } from 'dsh-invest';
import { CRYPTO_VENUE, FREE_LIMIT, PAGE_SIZE, TIMEFRAME_MS, TIMEFRAMES, type MassiveTimeframe } from '../shared/descriptor.ts';
import { aggregateUrl, type MassiveHistoryOptions } from './history.ts';
import { callMassive, classifyMassiveError, MassiveError } from './http.ts';
import { aggsBars } from './parse.ts';
import { massiveCryptoSymbolOf } from './symbols.ts';

const calendar: MarketCalendar = { timezone: 'UTC', sessions: [{ open: '00:00', close: '24:00' }], holidays: [] };

function nextOpen(time: number, tf: MassiveTimeframe): number {
  if (tf !== '1M') return time + TIMEFRAME_MS[tf];
  const date = new Date(time);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

export function cryptoLake(
  options: Omit<MassiveHistoryOptions, 'kind'>, catalog: CatalogFacet, paid: boolean,
): LakeFacet {
  const weightPerMinute = paid ? 60 : FREE_LIMIT - 1;
  const id = CRYPTO_VENUE;
  const marketTypes = ['spot'];
  const kinds = ['trade'] as const;
  return {
    caps: { markets: marketTypes, kinds, weightPerMinute, calendars: { spot: calendar } },
    map: { venue: id, marketType: 'spot', ticker: (symbol) => encodeURIComponent(symbol.toUpperCase()), canonical: decodeURIComponent },
    create(port) {
      const common = { id, marketTypes, kinds };
      return {
        ...common,
        bars: {
          ...common, calendar,
          limits: { weightPerMinute, cost: () => 1 },
          async listInstruments() {
            const rows = await catalog.list('spot', port);
            return rows.map(({ ticker }) => ({
              schemaVersion: 1 as const, venue: id, marketType: 'spot', symbol: encodeURIComponent(ticker),
              status: 'TRADING', listings: [{ validFrom: 0 }],
            }));
          },
          async fetchBars(request) {
            const ticker = massiveCryptoSymbolOf(decodeURIComponent(request.symbol));
            const tf = TIMEFRAMES.find((one) => one === request.tf);
            if (request.venue !== id || request.kind !== 'trade' || request.marketType !== 'spot' || !ticker || !tf) {
              throw new RangeError('Massive 加密行情湖不支持此序列。');
            }
            const { from, to } = request;
            const limit = Math.max(1, Math.min(PAGE_SIZE, Math.floor(request.limit)));
            const url = aggregateUrl({ ticker, timeframe: tf, from, to, limit, sort: 'asc', adjusted: false, base: options.base });
            const body = await callMassive({ ...options, url, fetch: port.fetchJson, bucket: 'currencies' });
            const now = (options.now ?? Date.now)();
            const records = aggsBars(body, tf)
              .filter(({ eventTime }) => eventTime >= from && eventTime <= to && nextOpen(eventTime, tf) <= now)
              .slice(0, limit);
            const last = records.at(-1);
            return { records, ...(last ? { nextFrom: nextOpen(last.eventTime, tf) } : {}) };
          },
          classifyError(error) {
            if (classifyMassiveError(error) === 'rate-limited') return { kind: 'rate-limit', retryAfterMs: 60_000 };
            if (error instanceof MassiveError && error.code === 'upstream' && (!error.status || error.status >= 500)) {
              return { kind: 'transient' };
            }
            return { kind: 'fatal' };
          },
        },
      };
    },
  };
}
