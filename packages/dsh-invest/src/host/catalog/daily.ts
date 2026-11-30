/**
 * 日更节奏的下一次触发时刻：收盘 + delay，按交易所时区。
 *
 * 只做换算，不读状态。周末默认休市（与 `host/feed/session.ts` 同口径）；
 * `holidays` 是 `clock.holidays` 的原样搬运，不再补周末。
 *
 * @module dsh-invest/host/catalog/daily
 */

import type { CatalogCadence } from '../../shared/invest/catalog.ts';

const DAY_MS = 86_400_000;
const LOOKAHEAD_DAYS = 14;
const FORMATTERS = new Map<string, Intl.DateTimeFormat>();

interface LocalDay {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly minutes: number;
}

function formatterOf(timezone: string): Intl.DateTimeFormat {
  const cached = FORMATTERS.get(timezone);
  if (cached !== undefined) return cached;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  FORMATTERS.set(timezone, formatter);
  return formatter;
}

/** 某一时刻在 timezone 的当地日期与钟面分钟。 */
function wallAt(timezone: string, at: number): LocalDay {
  const parts = formatterOf(timezone).formatToParts(at);
  const pick = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    minutes: pick('hour') * 60 + pick('minute'),
  };
}

/** 当地日期 + 当天第几分钟 → epoch 毫秒。两次收敛覆盖 DST。 */
function epochOfLocal(timezone: string, day: LocalDay, minutes: number): number {
  const target = Date.UTC(
    day.year,
    day.month - 1,
    day.day,
    Math.floor(minutes / 60),
    minutes % 60,
  );
  let at = target;
  for (let pass = 0; pass < 3; pass += 1) {
    const wall = wallAt(timezone, at);
    const wallMs = Date.UTC(
      wall.year,
      wall.month - 1,
      wall.day,
      Math.floor(wall.minutes / 60),
      wall.minutes % 60,
    );
    const next = target - (wallMs - at);
    if (next === at) break;
    at = next;
  }
  return at;
}

function addDays(day: LocalDay, offset: number): LocalDay {
  const at = new Date(Date.UTC(day.year, day.month - 1, day.day + offset));
  return {
    year: at.getUTCFullYear(),
    month: at.getUTCMonth() + 1,
    day: at.getUTCDate(),
    minutes: day.minutes,
  };
}

function dayKey(day: LocalDay): string {
  return `${String(day.year).padStart(4, '0')}-${String(day.month).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`;
}

/** `HH:MM`（或 `24:00`）→ 当天第几分钟；非法时 undefined。 */
function minutesOf(clock: string): number | undefined {
  const match = /^(\d{2}):(\d{2})$/.exec(clock.trim());
  if (match === null) return undefined;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (minute > 59 || hour > 24 || (hour === 24 && minute !== 0)) return undefined;
  return hour * 60 + minute;
}

/**
 * 下一次「收盘后 delay」的时刻。
 * @param cadence - `daily` 节奏。
 * @param from - 从这里之后找；通常是当前时刻。
 * @returns epoch 毫秒；节奏不合法时退回 24 小时后。
 */
export function nextDailyAt(
  cadence: Extract<CatalogCadence, { kind: 'daily' }>,
  from: number,
): number {
  const close = minutesOf(cadence.close);
  if (close === undefined) return from + DAY_MS;
  const target = close + Math.max(0, Math.round(cadence.delayMs / 60_000));
  const holidays = new Set(cadence.holidays ?? []);
  const today = wallAt(cadence.timezone, from);
  for (let offset = 0; offset <= LOOKAHEAD_DAYS; offset += 1) {
    const day = addDays(today, offset);
    const weekday = new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    if (holidays.has(dayKey(day))) continue;
    const at = epochOfLocal(cadence.timezone, day, target);
    if (at > from) return at;
  }
  return from + DAY_MS;
}
