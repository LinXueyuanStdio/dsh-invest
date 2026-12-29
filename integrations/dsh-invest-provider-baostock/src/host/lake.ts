import type { BarSource, HistoryFacet, LakeFacet } from 'dsh-invest';
import holidays from '../shared/holidays.json' with { type: 'json' };
import { BaoClient, BaoError } from './client.ts';
import { dateOf, dayOf, DAY } from './market.ts';
import { CLOSE } from './snapshot.ts';

// 与腾讯行情源共用同一口径的沪深休市日快照（历史指数缺口及 2024–2027 沪深交易所公告）。
// 行情时钟自动跳过周末，湖的 UTC 日线则要显式排除周末。
const weekends = [];
for (let day = Date.UTC(1990, 0, 1); day < Date.UTC(2031, 0, 1); day += DAY) {
  if ([0, 6].includes(new Date(day).getUTCDay())) weekends.push(dateOf(day));
}
const calendar = {
  timezone: 'UTC', sessions: [{ open: '00:00', close: '24:00' }],
  holidays: [...weekends, ...holidays].sort(), firstDay: '1990-12-19',
};
const weightPerMinute = 20;
const maxWindowMs = 1000 * DAY;

export function lakeOf(client: BaoClient, id: string, tickerOf: (raw: string) => string | undefined, history: HistoryFacet): LakeFacet {
  return {
    caps: { markets: ['stock'], kinds: ['trade'], weightPerMinute, calendars: { stock: calendar } },
    map: { venue: id, marketType: 'stock', ticker: raw => tickerOf(raw) ?? raw },
    create(port) {
      const bars: BarSource = {
        id, marketTypes: ['stock'], kinds: ['trade'], calendar,
        limits: { weightPerMinute, maxWindowMs, cost: () => 1 },
        async listInstruments() {
          const rows = await client.market(port, 'query_stock_basic', ['', '']);
          const instruments = rows.flatMap(row => {
            const symbol = tickerOf(row.code ?? '');
            if (!symbol || row.type !== '1' || row.status !== '1' || !row.ipoDate) return [];
            return [{
              schemaVersion: 1 as const, venue: id, marketType: 'stock', symbol,
              status: 'TRADING', name: row.code_name, tickSize: 0.01,
              listings: [{ validFrom: dayOf(row.ipoDate) }],
            }];
          });
          if (!instruments.length) throw new BaoError('upstream-error', '未收到可回填的在市 A 股目录');
          return instruments;
        },
        async fetchBars(req) {
          const symbol = tickerOf(req.symbol);
          if (req.venue !== id || req.marketType !== 'stock' || !symbol || req.kind !== 'trade' || req.tf !== '1d'
              || !Number.isInteger(req.limit) || req.limit < 1) {
            throw new BaoError('bad-args', '仅支持本交易所 A 股的成交日线');
          }
          // 历史接口取尾部，湖从头推进。先读满一个有界窗口，再按请求条数截取最早一页。
          const to = Math.min(req.to, req.from + maxWindowMs, Date.now() - CLOSE);
          if (to < req.from) return { records: [] };
          const page = await history.fetch({
            series: { venue: id, family: 'stock', symbol, timeframe: '1d', adjust: 'none' },
            from: req.from, to, limit: 2000,
          }, port);
          const records = page.bars.slice(0, req.limit);
          const last = records.at(-1);
          return { records, ...(last ? { nextFrom: last.eventTime + DAY } : {}) };
        },
        classifyError(error) {
          if (error instanceof BaoError) {
            if (error.code === 'rate-limited') return { kind: 'rate-limit', retryAfterMs: 3_600_000 };
            if (error.code !== 'upstream-error') return { kind: 'fatal' };
          }
          return { kind: 'transient' };
        },
      };
      return { id, marketTypes: bars.marketTypes, kinds: bars.kinds, timeframes: ['1d'], calendar, bars };
    },
  };
}
