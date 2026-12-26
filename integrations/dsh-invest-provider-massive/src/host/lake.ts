/** 行情湖只接固定时长且不超过一天的周期。回填和热读使用相同的编码与市场键。 */
import type { CatalogFacet, LakeFacet } from 'dsh-invest';
import { closedThrough, lakeCalendars } from '../shared/calendar.ts';
import { FREE_LIMIT, PAGE_SIZE, TIMEFRAME_MS, TIMEFRAMES } from '../shared/descriptor.ts';
import { clipRanges, forexCalendar, holidayGaps } from './closures.ts';
import { futuresCalendar } from './futures-calendar.ts';
import { readAggregateBars, type MassiveHistoryOptions } from './history.ts';
import { classifyMassiveError, MassiveError } from './http.ts';
import { instruments } from './symbols.ts';

const timeframes = TIMEFRAMES.filter((tf) => tf !== '1w' && tf !== '1M');

function lakeSymbol(ticker: string): string {
  return encodeURIComponent(ticker.trim().toUpperCase());
}

export function massiveLake(
  options: MassiveHistoryOptions, id: string, catalog: CatalogFacet | undefined, paid: boolean,
): LakeFacet {
  const { kind } = options;
  const { symbol, market } = instruments[kind];
  const calendar = lakeCalendars[kind];
  const weightPerMinute = paid ? 60 : FREE_LIMIT - 1;
  const marketTypes = [market];
  const kinds = ['trade'] as const;
  const now = options.now ?? Date.now;
  return {
    caps: { markets: marketTypes, kinds, weightPerMinute, calendars: { [market]: calendar } },
    map: { venue: id, marketType: market, ticker: lakeSymbol, canonical: decodeURIComponent },
    create(port) {
      const schedule = kind === 'futures' ? futuresCalendar(options, port) : undefined;
      const common = { id, marketTypes, kinds, timeframes, calendar };
      return {
        ...common,
        bars: {
          ...common,
          limits: { weightPerMinute, cost: () => 1 },
          async listInstruments() {
            // 未选期权标的时允许按代码回填，不自动遍历全市场合约。
            if (!catalog) return [];
            const rows = await catalog.list(market, port);
            return rows.map(({ ticker, description }) => ({
              schemaVersion: 1 as const, venue: id, marketType: market, symbol: lakeSymbol(ticker),
              ...(description ? { name: description } : {}),
              status: 'TRADING', listings: [{ validFrom: 0 }],
            }));
          },
          async fetchBars(request) {
            const ticker = symbol(decodeURIComponent(request.symbol));
            const tf = timeframes.find((one) => one === request.tf);
            if (request.venue !== id || request.kind !== 'trade' || request.marketType !== market || !ticker || !tf) {
              throw new RangeError(`${id} 行情湖不支持此序列。`);
            }
            const step = TIMEFRAME_MS[tf];
            const from = tf === '1d' ? Math.ceil(request.from / step) * step : request.from;
            const to = Math.min(request.to, tf === '1d' ? closedThrough(kind, now()) : now() - step);
            if (from > to) return { records: [] };
            const window = { from, to };
            const fx = kind === 'fx' ? forexCalendar(ticker, window, step) : undefined;
            const futures = await schedule?.(ticker, window, step);
            let closed = fx?.closed ?? futures?.closed ?? [];
            if (closed[0]?.from === from && closed[0].to === to) {
              return { records: [], verifiedEmptyRanges: closed };
            }
            const limit = Math.max(1, Math.min(PAGE_SIZE, Math.floor(request.limit)));
            // 上游向下对齐到周期起点，窗口从半根开始时要为被裁掉的首根多取一个名额。
            const { bars, complete } = await readAggregateBars(options, port, {
              ticker, timeframe: tf, from, to, limit: limit + (from % step ? 1 : 0), sort: 'asc', adjusted: false,
              sessionStart: futures?.sessionStart,
            });
            if (fx?.holidays.length && complete) {
              closed = clipRanges([...closed, ...holidayGaps(fx.holidays, bars, step)], window);
            }
            const records = bars.slice(0, limit);
            const last = records.at(-1);
            return {
              records, ...(last ? { nextFrom: last.eventTime + step } : {}),
              ...(closed.length ? { verifiedEmptyRanges: closed } : {}),
            };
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
