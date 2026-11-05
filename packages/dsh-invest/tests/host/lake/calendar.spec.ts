import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CALENDAR_COLUMNS,
  calendarPath,
  readCalendar,
  readCalendarRows,
  writeCalendar,
  type CalendarRow,
} from '../../../src/host/lake/calendar.ts';
import type { MarketCalendar } from '../../../src/host/lake/venues/types.ts';

const market = { venue: 'binance', marketType: 'usdm' };
const HEADER = CALENDAR_COLUMNS.join(',');

let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

async function makeRoot(): Promise<string> {
  root = await mkdtemp(join(tmpdir(), 'lake-calendar-'));
  return root;
}

function row(over: Partial<CalendarRow> = {}): CalendarRow {
  return { venue: 'binance', marketType: 'usdm', date: '2026-01-02', isOpen: true, ...over };
}

describe('lake calendar（交易日历 CSV）', () => {
  it('没有文件时沿用注册日历；连注册日历都没有就是 7×24', async () => {
    await makeRoot();
    const base: MarketCalendar = {
      timezone: 'Asia/Shanghai',
      sessions: [{ open: '09:30', close: '15:00' }],
      holidays: ['2026-01-01'],
    };
    expect(await readCalendar(root, market, base)).toEqual(base);
    expect(await readCalendar(root, market)).toEqual({
      timezone: 'UTC',
      sessions: [{ open: '00:00', close: '24:00' }],
      holidays: [],
    });
  });

  it('open 行给 sessions，closed 行给 holidays；时区取行内值，注册假期合并', async () => {
    await makeRoot();
    await writeCalendar(root, market, [
      row({ date: '2026-01-02', openTime: '09:30', closeTime: '15:00', timezone: 'Asia/Shanghai' }),
      row({ date: '2026-01-05', isOpen: false, note: '元旦调休' }),
    ]);
    const base: MarketCalendar = {
      timezone: 'UTC',
      sessions: [{ open: '00:00', close: '24:00' }],
      holidays: ['2025-12-25'],
    };

    expect(await readCalendar(root, market, base)).toEqual({
      timezone: 'Asia/Shanghai',
      sessions: [{ open: '09:30', close: '15:00' }],
      holidays: ['2025-12-25', '2026-01-05'],
    });
  });

  it('写回整表替换解析行，但保留无法解析的行', async () => {
    await makeRoot();
    const path = calendarPath(root, market);
    await mkdir(dirname(path), { recursive: true });
    const garbage = '这不是,一行,日历';
    await writeFile(path, `${HEADER}\n2026-01-02,true,00:00,24:00,UTC,\n${garbage}\n`, 'utf8');

    await writeCalendar(root, market, [row({ date: '2026-02-02', isOpen: false, note: '春节' })]);

    const text = await readFile(path, 'utf8');
    expect(text.split('\n')).toContain(garbage);
    expect(text).not.toContain('2026-01-02,true');
    const rows = await readCalendarRows(root, market);
    expect(rows).toEqual([row({ date: '2026-02-02', isOpen: false, note: '春节' })]);
  });

  it('读回的行带 venue/marketType，可直接回灌 PUT', async () => {
    await makeRoot();
    const rows = [
      row({ date: '2026-03-02', openTime: '09:30', closeTime: '15:00', timezone: 'Asia/Shanghai', note: 'x' }),
      row({ date: '2026-03-03', isOpen: false }),
    ];
    await writeCalendar(root, market, rows);
    expect(await readCalendarRows(root, market)).toEqual(rows);
  });

  it('坏日期、单边的开收盘时间、未知时区都拒绝写', async () => {
    await makeRoot();
    await expect(writeCalendar(root, market, [row({ date: '2026/01/02' })])).rejects.toThrow(TypeError);
    await expect(writeCalendar(root, market, [row({ openTime: '09:30' })])).rejects.toThrow(TypeError);
    // 收盘早于开盘不是「当天内」的 session。
    await expect(
      writeCalendar(root, market, [row({ openTime: '15:00', closeTime: '09:30' })]),
    ).rejects.toThrow(TypeError);
    await expect(writeCalendar(root, market, [row({ timezone: 'Mars/Base' })])).rejects.toThrow(TypeError);
  });

  it('isOpen=true 但没有时段的行不给 session（沿用注册日历）', async () => {
    await makeRoot();
    await writeCalendar(root, market, [row({ date: '2026-04-01', isOpen: true })]);
    const base: MarketCalendar = {
      timezone: 'UTC',
      sessions: [{ open: '14:00', close: '21:00' }],
      holidays: [],
    };
    const calendar = await readCalendar(root, market, base);
    expect(calendar.sessions).toEqual([{ open: '14:00', close: '21:00' }]);
    expect(calendar.holidays).toEqual([]);
    expect(calendar.timezone).toBe('UTC');
  });
});
