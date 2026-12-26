import type { Bar } from 'dsh-invest';
import { dayFloor } from './parse.ts';

const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export interface Range { readonly from: number; readonly to: number }

/** 仅跳过整个周期都在休市里的 bar。跨开盘或收盘的半根仍可能有成交。 */
export function closedSlots(start: number, end: number, step: number): Range {
  return { from: Math.ceil(start / step) * step, to: Math.floor(end / step) * step - 1 };
}

export function clipRanges(ranges: readonly Range[], window: Range): Range[] {
  const result: Range[] = [];
  for (const range of [...ranges].sort((a, b) => a.from - b.from)) {
    const from = Math.max(window.from, range.from);
    const to = Math.min(window.to, range.to);
    if (from > to) continue;
    const last = result.at(-1);
    if (last && last.to + 1 >= from) result[result.length - 1] = { from: last.from, to: Math.max(last.to, to) };
    else result.push({ from, to });
  }
  return result;
}

// 17:00 美东位于夏令时切换之后，以当日 22:00 UTC 的当地钟点反推。
const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23',
});
function fiveEastern(day: number): number {
  const at = day + 22 * HOUR;
  return at + (17 - Number(eastern.format(at))) * HOUR;
}

/** https://massive.com/knowledge-base/article/what-are-the-forex-market-hours */
export function forexCalendar(ticker: string, window: Range, step: number) {
  const closed: Range[] = [];
  const holidays: Range[] = [];
  const metals = ticker === 'C:XAUUSD' || ticker === 'C:XAGUSD';
  for (let day = dayFloor(window.from) - 2 * DAY; day <= window.to; day += DAY) {
    const date = new Date(day);
    const weekday = date.getUTCDay();
    if (weekday === 5) {
      // 周五和周日分别换算，换季周末可能是 47 或 49 小时。
      closed.push(closedSlots(fiveEastern(day), fiveEastern(day + 2 * DAY), step));
    }
    if (metals && weekday !== 5 && weekday !== 6) {
      const start = fiveEastern(day);
      closed.push(closedSlots(start, start + HOUR, step));
    }
    // 具体停报时刻随年份和货币对变化。只把以下时段当候选，必须再核对完整的报价结果。
    if (date.getUTCMonth() === 11 && [24, 31].includes(date.getUTCDate())) {
      const end = fiveEastern(day + DAY);
      holidays.push(step === DAY
        ? { from: day + DAY, to: day + 2 * DAY - 1 }
        : closedSlots(fiveEastern(day) - 4 * HOUR, end, step));
    }
  }
  return { closed: clipRanges(closed, window), holidays: clipRanges(holidays, window) };
}

/** 完整升序页中仍有报价的格子不能算休市，包含节日前夜偶发的单根报价。 */
export function holidayGaps(holidays: readonly Range[], bars: readonly Bar[], step: number): Range[] {
  const gaps: Range[] = [];
  for (const { from, to } of holidays) {
    let cursor = from;
    for (const { eventTime } of bars) {
      if (eventTime > to) break;
      if (eventTime > cursor) gaps.push({ from: cursor, to: eventTime - 1 });
      cursor = Math.max(cursor, eventTime + step);
    }
    if (cursor <= to) gaps.push({ from: cursor, to });
  }
  return gaps;
}
