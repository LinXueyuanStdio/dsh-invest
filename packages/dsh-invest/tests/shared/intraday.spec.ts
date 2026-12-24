/**
 * 5 日分时的窗口：最近 5 场的起止与 1 分钟 bar 深度。
 */
import { describe, expect, it } from 'vitest';
import { intraday5DayWindow } from '../../src/shared/invest/intraday.ts';

const A_SHARE = {
  timezone: 'Asia/Shanghai',
  sessions: [
    { open: '09:30', close: '11:30' },
    { open: '13:00', close: '15:00' },
  ],
} as const;

describe('intraday5DayWindow', () => {
  it('首场开盘到末场收盘，深度按 5 场开市分钟加一点余量', () => {
    const now = Date.UTC(2026, 10, 5, 2, 0); // 2026-11-05（周四）10:00 上海
    expect(intraday5DayWindow(A_SHARE, now)).toEqual({
      from: Date.UTC(2026, 9, 30, 1, 30),
      to: Date.UTC(2026, 10, 5, 7, 0),
      bars: 5 * 240 + 60,
    });
  });

  it('24x7 / 无时钟：undefined', () => {
    expect(intraday5DayWindow({ timezone: 'Etc/UTC', sessions: [{ open: '00:00', close: '24:00' }] }, Date.now())).toBeUndefined();
    expect(intraday5DayWindow(undefined, Date.now())).toBeUndefined();
  });
});
