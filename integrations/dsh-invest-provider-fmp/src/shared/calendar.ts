import { US_MARKET_HOLIDAYS } from 'dsh-invest-market-calendars';

export { US_MARKET_HOLIDAYS };

/** 行情湖也要排除周末，覆盖范围随交易所公告延伸。 */
function usLakeHolidays(): readonly string[] {
  const years = new Set(US_MARKET_HOLIDAYS.map(day => Number(day.slice(0, 4))));
  const dates = new Set<string>(US_MARKET_HOLIDAYS);
  for (const year of years) {
    for (let time = Date.UTC(year, 0, 1); time < Date.UTC(year + 1, 0, 1); time += 86_400_000) {
      const date = new Date(time);
      const weekday = date.getUTCDay();
      if (weekday === 0 || weekday === 6) dates.add(date.toISOString().slice(0, 10));
    }
  }
  return [...dates].sort();
}

/** FMP 行情时钟与湖共用的交易时段。 */
export const US_STOCK_CALENDAR = {
  timezone: 'America/New_York',
  weekdaysOnly: true,
  sessions: [{ open: '09:30', close: '16:00' }],
  holidays: usLakeHolidays(),
} as const;
