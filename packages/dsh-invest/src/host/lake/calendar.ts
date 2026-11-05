/**
 * 交易日历：`<venue>/<marketType>/calendar.csv`。
 *
 * 注册期的 `Market.calendar` 是**缺省**，这份文件是**人工覆盖**：一行一天，
 * `isOpen` 决定开/休，`openTime`/`closeTime` 给当天的时段。读的时候把两者合起来 ——
 * 文件缺省时原样沿用注册日历（所以 A 股的 09:30–15:00 不会因为没建文件就变成 7×24），
 * 有文件时时段以文件为准（半日市、临时调整）、假期取并集（`isOpen=true` 的一天还能
 * 把注册假期「解锁」）。
 *
 * 与缺口台账同一条纪律：读不懂的行原样保留，整表替换只换能解析的那些。
 *
 * @module dsh-invest/host/lake/calendar
 */

import { join } from 'node:path';
import { csvOf, isCsvHeader, isDateKey, readCsvLines, splitCsvLine, writeCsvLines } from './csv.ts';
import { marketDir } from './paths.ts';
import type { MarketCalendar, MarketSession } from './venues/types.ts';
import type { MarketRef } from './checks.ts';

/** 磁盘列（`venue`/`marketType` 由所在目录决定，不重复写进文件）。 */
export const CALENDAR_COLUMNS = ['date', 'isOpen', 'openTime', 'closeTime', 'timezone', 'note'] as const;

/** 一行日历（`venue`/`marketType` 由路径补上，供接口原样回灌）。 */
export interface CalendarRow {
  readonly venue: string;
  readonly marketType: string;
  readonly date: string;
  readonly isOpen: boolean;
  readonly openTime?: string;
  readonly closeTime?: string;
  readonly timezone?: string;
  readonly note?: string;
}

/** 日历文件路径。 */
export function calendarPath(root: string, market: MarketRef): string {
  return join(marketDir(root, market.venue, market.marketType), 'calendar.csv');
}

/** `HH:MM`（`24:00` = 当天最后一刻）→ 当天的第几分钟；不合法返回 `undefined`。 */
function clockMinutes(value: string): number | undefined {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (match === null) return undefined;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  if (Number(match[2]) > 59 || minutes > 24 * 60) return undefined;
  return minutes;
}

/** 校验一行；不合法返回中文原因（路由折成 400，这里是纯函数）。 */
export function validateCalendarRow(row: CalendarRow): string | undefined {
  if (!isDateKey(row.date)) return `日期 "${row.date}" 不是 YYYY-MM-DD`;
  if (typeof row.isOpen !== 'boolean') return `日期 "${row.date}" 的 isOpen 不是布尔`;
  const open = row.openTime;
  const close = row.closeTime;
  if ((open === undefined) !== (close === undefined)) return `日期 "${row.date}" 的 openTime/closeTime 必须成对`;
  if (open !== undefined && close !== undefined) {
    const openMinutes = clockMinutes(open);
    const closeMinutes = clockMinutes(close);
    if (openMinutes === undefined) return `日期 "${row.date}" 的 openTime 不是 HH:MM`;
    if (closeMinutes === undefined) return `日期 "${row.date}" 的 closeTime 不是 HH:MM`;
    if (closeMinutes <= openMinutes) return `日期 "${row.date}" 的收盘时刻必须晚于开盘`;
  }
  if (row.timezone !== undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: row.timezone });
    } catch {
      return `未知时区 "${row.timezone}"`;
    }
  }
  return undefined;
}

function fieldsOf(row: CalendarRow): string[] {
  return [
    row.date,
    row.isOpen ? 'true' : 'false',
    row.openTime ?? '',
    row.closeTime ?? '',
    row.timezone ?? '',
    row.note ?? '',
  ];
}

function isOpenOf(value: string): boolean | undefined {
  const text = value.trim().toLowerCase();
  if (text === 'true' || text === '1') return true;
  if (text === 'false' || text === '0') return false;
  return undefined;
}

/** 解析一行（不含表头）；列数、日期、开休标记任一不合规都返回 `undefined`。 */
export function parseCalendarRow(line: string, market: MarketRef): CalendarRow | undefined {
  const fields = splitCsvLine(line);
  if (fields === undefined || fields.length !== CALENDAR_COLUMNS.length) return undefined;
  const [date, isOpen, openTime, closeTime, timezone, note] = fields as [
    string, string, string, string, string, string,
  ];
  if (!isDateKey(date)) return undefined;
  const open = isOpenOf(isOpen);
  if (open === undefined) return undefined;
  if ((openTime === '') !== (closeTime === '')) return undefined;
  return {
    venue: market.venue,
    marketType: market.marketType,
    date,
    isOpen: open,
    ...(openTime === '' ? {} : { openTime }),
    ...(closeTime === '' ? {} : { closeTime }),
    ...(timezone === '' ? {} : { timezone }),
    ...(note === '' ? {} : { note }),
  };
}

/** 读一个市场的日历行；文件不存在返回空数组。 */
export async function readCalendarRows(root: string, market: MarketRef): Promise<CalendarRow[]> {
  const lines = await readCsvLines(calendarPath(root, market));
  if (lines === undefined) return [];
  const rows: CalendarRow[] = [];
  for (const [index, line] of lines.entries()) {
    if (index === 0 && isCsvHeader(line, CALENDAR_COLUMNS)) continue;
    const row = parseCalendarRow(line, market);
    if (row !== undefined) rows.push(row);
  }
  return rows;
}

/**
 * 读出一个市场实际生效的日历（注册日历 + 文件覆盖）。
 *
 * @param root - 湖根。
 * @param market - 目录所属市场。
 * @param base - 注册期日历；文件缺省或没有可用时段时沿用它。
 */
export async function readCalendar(
  root: string,
  market: MarketRef,
  base?: MarketCalendar,
): Promise<MarketCalendar> {
  const rows = await readCalendarRows(root, market);
  const timezone = rows.find((row) => row.timezone !== undefined)?.timezone ?? base?.timezone ?? 'UTC';

  const seen = new Set<string>();
  const sessions: MarketSession[] = [];
  for (const row of rows) {
    if (!row.isOpen || row.openTime === undefined || row.closeTime === undefined) continue;
    const key = `${row.openTime}-${row.closeTime}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sessions.push({ open: row.openTime, close: row.closeTime });
  }
  if (sessions.length === 0 && base !== undefined) sessions.push(...base.sessions);
  if (sessions.length === 0) sessions.push({ open: '00:00', close: '24:00' });
  sessions.sort((left, right) => (clockMinutes(left.open) ?? 0) - (clockMinutes(right.open) ?? 0));

  // 文件的 `isOpen=true` 可以推翻注册假期（临时开市），所以先并集再减掉开市日。
  const openDates = new Set(rows.filter((row) => row.isOpen).map((row) => row.date));
  const holidays = [...new Set([...(base?.holidays ?? []), ...rows.filter((row) => !row.isOpen).map((row) => row.date)])]
    .filter((date) => !openDates.has(date))
    .sort();

  return { timezone, sessions, holidays };
}

/**
 * 整表替换一个市场的日历（读不懂的行原样保留）。
 *
 * 先校验全部行再落地：半张表写下去比不写更糟 —— 读接口会把它当成「用户确认过的日历」。
 */
export async function writeCalendar(
  root: string,
  market: MarketRef,
  rows: readonly CalendarRow[],
): Promise<void> {
  for (const row of rows) {
    const invalid = validateCalendarRow(row);
    if (invalid !== undefined) throw new TypeError(`lake: ${invalid}`);
  }
  const path = calendarPath(root, market);
  const lines = (await readCsvLines(path)) ?? [];
  const kept: string[] = [];
  for (const [index, line] of lines.entries()) {
    if (index === 0 && isCsvHeader(line, CALENDAR_COLUMNS)) continue;
    if (parseCalendarRow(line, market) === undefined) kept.push(line);
  }
  await writeCsvLines(path, [CALENDAR_COLUMNS.join(','), ...kept, ...rows.map((row) => csvOf(fieldsOf(row)))]);
}
