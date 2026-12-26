import type { MarketCalendar } from 'dsh-invest';
import type { MassiveInstrumentKind } from '../host/symbols.ts';
import { TIMEFRAME_MS } from './descriptor.ts';

/** NYSE 假期（2024–2029），含 2025 年 1 月 9 日全国哀悼日。 */
export const US_MARKET_HOLIDAYS = [
  '2024-01-01', '2024-01-15', '2024-02-19', '2024-03-29', '2024-05-27',
  '2024-06-19', '2024-07-04', '2024-09-02', '2024-11-28', '2024-12-25',
  '2025-01-01', '2025-01-09', '2025-01-20', '2025-02-17', '2025-04-18', '2025-05-26',
  '2025-06-19', '2025-07-04', '2025-09-01', '2025-11-27', '2025-12-25',
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25',
  '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31',
  '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
  '2028-01-17', '2028-02-21', '2028-04-14', '2028-05-29', '2028-06-19',
  '2028-07-04', '2028-09-04', '2028-11-23', '2028-12-25',
  '2029-01-01', '2029-01-15', '2029-02-19', '2029-03-30', '2029-05-28',
  '2029-06-19', '2029-07-04', '2029-09-03', '2029-11-22', '2029-12-25',
];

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
  // 冬夏时令都不会截断夜盘。维护间隔与各产品假期由上游是否有 bar 决定。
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
