import type { BarSource, EgressPort, HistoryFacet, LakeFacet } from 'dsh-invest';
import { ApiError, invalid, malformed, type Row } from './api-client.ts';
import type { Market } from './catalog.ts';
import { DAY } from './prices.ts';
import holidays from '../shared/holidays.json' with { type: 'json' };

// Same exchange holiday snapshot as the existing BaoStock driver. The lake
// needs explicit weekend exclusions, unlike the chart's session clock.
const closed = new Set(holidays);
for (let t = Date.UTC(1990, 0, 1); t < Date.UTC(2031, 0, 1); t += DAY) {
  const d = new Date(t);
  if (d.getUTCDay() % 6 === 0) closed.add(d.toISOString().slice(0, 10));
}
const calendar = {
  timezone: 'UTC', sessions: [{ open: '00:00', close: '24:00' }],
  holidays: [...closed].sort(), firstDay: '1990-12-19',
};

export function dailyLake(market: Market, history: HistoryFacet, list: (port: EgressPort) => Promise<Map<string, Row>>): LakeFacet {
  const { id } = market;
  const ticker = (raw: string) => market.fullCode(raw)?.slice(0, 6);
  const weightPerMinute = 20;
  const maxWindowMs = 365 * DAY;
  return {
    caps: { markets: ['stock'], kinds: ['trade'], calendars: { stock: calendar }, weightPerMinute },
    map: { venue: id, marketType: 'stock', ticker: raw => ticker(raw) ?? raw },
    create(port) {
      const bars: BarSource = {
        id, kinds: ['trade'], marketTypes: ['stock'], calendar,
        limits: { weightPerMinute, maxWindowMs, cost: () => 1 },
        async listInstruments() {
          const result = [];
          for (const [symbol, info] of await list(port)) {
            const validFrom = Date.parse(String(info.list_date));
            if (!Number.isFinite(validFrom) || info.end_date && Date.parse(String(info.end_date)) < Date.now()) continue;
            result.push({ schemaVersion: 1 as const, venue: id, marketType: 'stock', symbol, name: String(info.name),
              status: 'TRADING', tickSize: 0.01, listings: [{ validFrom }] });
          }
          if (!result.length) malformed();
          return result;
        },
        async fetchBars(req) {
          const symbol = ticker(req.symbol);
          if (req.venue !== id || !symbol || req.marketType !== 'stock' || req.tf !== '1d' || req.kind !== 'trade'
            || !Number.isSafeInteger(req.limit) || req.limit < 1) invalid('Expected a THS stock daily series');
          const to = Math.min(req.from + maxWindowMs, req.to, Date.now() - 7 * 3_600_000);
          if (to < req.from) return { records: [] };
          const page = await history.fetch({
            series: { venue: id, family: 'stock', symbol, timeframe: '1d', adjust: 'none' },
            from: req.from, to, limit: 366,
          }, port);
          const records = page.bars.slice(0, req.limit);
          const last = records.at(-1);
          return last ? { records, nextFrom: last.eventTime + DAY } : { records: [] };
        },
        classifyError(error) {
          if (error instanceof ApiError && error.code === 'rate-limited') return { kind: 'rate-limit', retryAfterMs: 60_000 };
          return { kind: error instanceof ApiError && error.code !== 'upstream-error' ? 'fatal' : 'transient' };
        },
      };
      return { id, calendar, marketTypes: bars.marketTypes, kinds: bars.kinds, timeframes: ['1d'], bars };
    },
  };
}
