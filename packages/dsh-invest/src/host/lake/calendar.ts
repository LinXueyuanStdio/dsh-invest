/**
 * 交易日历（只读、v1 恒开）。
 *
 * v1 不写日历文件：缺失即 `alwaysOpen: true`。`holidays` 命中时返回「不该开」，
 * 供 §7.5 的「空 vs 洞」判断使用；更完整的交易时段/半日市留给后续。
 *
 * @module dsh-invest/host/lake/calendar
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** 一个 venue 的日历。 */
export interface VenueCalendar {
  readonly alwaysOpen: boolean;
  readonly holidays: readonly string[];
}

const OPEN: VenueCalendar = { alwaysOpen: true, holidays: [] };

function dayKey(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

/** 读日历；缺失或坏文件 ⇒ alwaysOpen。 */
export async function readCalendar(root: string, venue: string): Promise<VenueCalendar> {
  const raw = await readFile(join(root, '_meta', 'calendars', `${venue}.json`), 'utf8').catch(() => undefined);
  if (raw === undefined) return OPEN;
  try {
    const parsed = JSON.parse(raw) as { alwaysOpen?: unknown; holidays?: unknown };
    if (typeof parsed.alwaysOpen !== 'boolean' || !Array.isArray(parsed.holidays)) return OPEN;
    return { alwaysOpen: parsed.alwaysOpen, holidays: parsed.holidays.filter((d): d is string => typeof d === 'string') };
  } catch {
    return OPEN;
  }
}

/** 该时刻是否在预期交易时段内。 */
export function isExpectedOpen(calendar: VenueCalendar, at: number): boolean {
  if (calendar.alwaysOpen) return true;
  return !calendar.holidays.includes(dayKey(at));
}
