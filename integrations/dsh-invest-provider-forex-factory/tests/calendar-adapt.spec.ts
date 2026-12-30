/**
 * 财经日历适配：时区、影响级别与可选字段。
 *
 * @module tests/calendar-adapt
 */

import { describe, expect, it } from 'vitest';
import { calendarRowsOf } from '../src/host/calendar-adapt.ts';

describe('calendarRowsOf', () => {
  it('ISO 时间折成北京时间，High/Medium/Low 折成 1–4', () => {
    expect(calendarRowsOf({
      events: [
        {
          title: 'CPI m/m', country: 'USD', date: '2026-12-08T19:30:00-05:00',
          impact: 'High', forecast: '0.3%', previous: '0.2%',
        },
        {
          title: 'PMI', country: 'CNY', date: '2026-12-08T09:30:00+08:00',
          impact: 'Medium',
        },
      ],
    })).toEqual({
      rows: [
        {
          date: '2026-12-09', time: '08:30', event: 'CPI m/m',
          importance: 4, country: 'USD', previous: '0.2%', forecast: '0.3%',
        },
        {
          date: '2026-12-08', time: '09:30', event: 'PMI', importance: 3, country: 'CNY',
        },
      ],
    });
  });

  it('缺日期或标题的事件丢掉，未知影响级别不编', () => {
    expect(calendarRowsOf({
      events: [
        { title: '', date: '2026-12-08T09:30:00+08:00', impact: 'High' },
        { title: '没有日期' },
        { title: '未知级别', date: '2026-12-08T09:30:00+08:00', impact: 'N/A' },
      ],
    })).toEqual({
      rows: [{ date: '2026-12-08', time: '09:30', event: '未知级别' }],
    });
  });

  it('只有明确的空事件数组可以回空；坏容器和整页无效的时间交给场景换源', () => {
    expect(calendarRowsOf({ events: [] })).toEqual({ rows: [] });
    for (const data of [
      undefined, { unrelated: true }, { events: {} }, { events: [null, {}] },
      { events: [{ title: 'CPI', date: '2026-02-30T10:00:00Z' }] },
      { events: [{ title: 'CPI', date: '2026-12-01T10:00:00' }] },
    ]) expect(() => calendarRowsOf(data)).toThrow(TypeError);
  });
});
