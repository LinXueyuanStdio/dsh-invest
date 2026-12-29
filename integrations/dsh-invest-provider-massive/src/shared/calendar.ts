import { US_MARKET_HOLIDAYS } from 'dsh-invest-market-calendars';
import type { MarketCalendar } from 'dsh-invest';
import type { MassiveInstrumentKind } from '../host/symbols.ts';
import { TIMEFRAME_MS } from './descriptor.ts';

export { US_MARKET_HOLIDAYS };

export const US_STOCK_CLOCK = {
  timezone: 'America/New_York',
  sessions: [{ open: '09:30', close: '16:00' }],
  holidays: US_MARKET_HOLIDAYS,
} as const;

// 行情湖要求显式列出休市日。UTC 外汇周日夜间已经有报价，不能一并跳过。
const saturdays: string[] = [];
const weekends: string[] = [];
for (let time = Date.UTC(1990, 0, 6); time < Date.UTC(2036, 0, 1); time += TIMEFRAME_MS['1w']) {
  const saturday = new Date(time).toISOString().slice(0, 10);
  saturdays.push(saturday);
  weekends.push(saturday, new Date(time + TIMEFRAME_MS['1d']).toISOString().slice(0, 10));
}

const fullDay = [{ open: '00:00', close: '24:00' }];
const equities: MarketCalendar = { ...US_STOCK_CLOCK, hourlyAlignment: 'clock', holidays: [...weekends, ...US_MARKET_HOLIDAYS].sort() };
export const lakeCalendars: Record<MassiveInstrumentKind, MarketCalendar> = {
  stock: equities,
  index: equities,
  option: equities,
  crypto: { timezone: 'UTC', sessions: fullDay, holidays: [] },
  fx: { timezone: 'UTC', sessions: fullDay, holidays: saturdays },
  // 湖时段不能跨午夜。UTC+2 的周一至周五覆盖 CME 周日 17:00 至周五 16:00 CT，
  // 冬夏时令都不会截断夜盘。具体维护和节日窗口由产品级交易时间表核实。
  futures: { timezone: 'Etc/GMT-2', sessions: fullDay, holidays: weekends },
};

const newYork = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23',
});

/** 最晚已收盘的日线标签。美股 16:00 ET，期货按 16:00 CT，货币按 UTC 换日。 */
export function closedThrough(kind: MassiveInstrumentKind, now: number): number {
  const day = TIMEFRAME_MS['1d'];
  if (kind === 'fx' || kind === 'crypto') return Math.floor(now / day) * day - day;
  const parts = Object.fromEntries(newYork.formatToParts(now).map(({ type, value }) => [type, Number(value)]));
  const date = Date.UTC(parts.year!, parts.month! - 1, parts.day!);
  const hour = kind === 'futures' ? 17 : 16;
  return parts.hour! >= hour ? date : date - day;
}
