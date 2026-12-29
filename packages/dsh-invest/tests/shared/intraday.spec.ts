/**
 * 5 日分时的窗口：最近 5 场的起止与周期深度。
 */
import { describe, expect, it } from 'vitest';
import { dailyBarDateOf, intradayCacheKey, intraday5DayTimeframeOf, intraday5DayWindow } from '../../src/shared/invest/intraday.ts';

const A_SHARE = {
  timezone: 'Asia/Shanghai',
  sessions: [
    { open: '09:30', close: '11:30' },
    { open: '13:00', close: '15:00' },
  ],
} as const;

it('UTC 零点的日线标签与真实时刻分别读取', () => {
  expect(dailyBarDateOf(Date.UTC(2026, 11, 9), 'America/New_York')).toBe('2026-12-09');
  expect(dailyBarDateOf(Date.UTC(2026, 11, 9, 0, 30), 'America/New_York')).toBe('2026-12-08');
});

it('同代码跨市场或扩展时段不共用分时记录', () => {
  const subject = { venue: 'demo', ticker: 'BTCUSD', market: 'spot' };
  const date = '2026-12-08';
  const key = intradayCacheKey(subject, date);
  expect(intradayCacheKey({ ...subject, session: 'regular' }, date)).toBe(key);
  expect(intradayCacheKey({ ...subject, market: 'inverse-btc' }, date)).not.toBe(key);
  expect(intradayCacheKey({ ...subject, session: 'extended' }, date)).not.toBe(key);
});

describe('intraday5DayWindow', () => {
  it('默认用 5min，深度按 5 场开市分钟加一小时余量', () => {
    const now = Date.UTC(2026, 10, 5, 2, 0); // 2026-11-05（周四）10:00 上海
    expect(intraday5DayWindow(A_SHARE, now)).toEqual({
      from: Date.UTC(2026, 9, 30, 1, 30),
      to: Date.UTC(2026, 10, 5, 7, 0),
      bars: 5 * 48 + 12,
      timeframe: '5',
    });
  });

  it('源没有 5min 时回退 1min', () => {
    const now = Date.UTC(2026, 10, 5, 2, 0);
    expect(intraday5DayTimeframeOf(['1', '15'])).toBe('1');
    expect(intraday5DayTimeframeOf(['1', '5'])).toBe('5');
    expect(intraday5DayTimeframeOf(undefined)).toBe('5');
    expect(intraday5DayWindow(A_SHARE, now, 5, '1')).toMatchObject({
      bars: 5 * 240 + 60,
      timeframe: '1',
    });
  });

  it('24x7 / 无时钟：undefined', () => {
    expect(intraday5DayWindow({ timezone: 'Etc/UTC', sessions: [{ open: '00:00', close: '24:00' }] }, Date.now())).toBeUndefined();
    expect(intraday5DayWindow(undefined, Date.now())).toBeUndefined();
  });
});
