import { expect, it } from 'vitest';
import { activityPlot, limitEvents, minute, nearestMinute, nearLimits } from '../../src/client/activity.ts';
import { validateLimitPools } from '../../src/shared/surface-scenes.ts';
import type { LimitPoolsPayload } from '../../src/client/market-data.ts';

const date = '2026-12-30';
const stock = { ticker: '600001', name: '示例', price: 11, changePct: 10 };
const pools: LimitPoolsPayload = {
  date, limitUp: { count: 1, rows: [{ ...stock, time: '10:02:10', industry: '机械' }] },
  broken: { count: 1, rows: [{ ...stock, ticker: '600002', firstSeal: '11:29:59' }] },
  limitDown: { count: 1, rows: [{ ...stock, ticker: '600003', lastSeal: '13:01:05', industry: '化工' }] },
  yesterday: { count: 1, promoted: 0 }, sentiment: { maxStreak: 1, ladder: { 1: 1 } },
};
const timeline = { date, rows: [{ ...stock, reason: '减速器+机器人', time: '10:02:10', lastSeal: '14:55:20' }] };

it('同一交易日按代码合并，区分首封、回封和开板股的首次封板', () => {
  expect(validateLimitPools(pools)).toBe(true);
  expect(validateLimitPools({ ...pools, broken: { count: 1, rows: [{ ...stock, firstSeal: 123 }] } })).not.toBe(true);
  const { events } = limitEvents(pools, timeline);
  expect(events.map(e => [e.kind, e.time])).toEqual([
    ['reseal', '14:55:20'], ['down', '13:01:05'], ['opened', '11:29:59'], ['up', '10:02:10'],
  ]);
  expect(events[0]?.theme).toBe('减速器');
  expect(limitEvents(pools, { ...timeline, date: '2026-12-29' }).events.at(-1)?.theme).toBe('机械');
  expect(limitEvents({ ...pools, date: '2026-12-29' }, timeline).events).toHaveLength(2);
});

it('集合竞价贴左端，午休压缩，异日与尚未到达的事件不标在曲线上', () => {
  expect(['09:25:13', '09:30', '11:30', '12:30', '13:00', '15:00'].map(minute)).toEqual([0, 0, 120, undefined, 120, 240]);
  const line = { id: 'sse', previousClose: 3500,
    points: ['09:30', '10:02', '11:29', '13:01'].map(time => ({ time: date + ' ' + time, price: 3510 })) };
  const { events } = limitEvents(pools, timeline);
  expect(activityPlot(line, '2026-12-31', events)).toBeUndefined();
  const plot = activityPlot(line, date, events)!;
  expect(plot.path.at(-1)?.x).toBeCloseTo(121 / 2.4);
  expect([...plot.tags.values()].map(t => t.event.kind)).toEqual(['down', 'opened', 'up']);
});

it('按实际分钟吸附，保留分时明细，下午事件不会吸附到午休前的点', () => {
  const line = { id: 'sse', date, previousClose: 3500, points: [
    { time: '09:31', price: 3502 }, { time: '11:30', price: 3503 },
    { time: '13:00', price: 3505, open: 3501, high: 3508, low: 3499, averagePrice: 3504 },
    { time: '13:03', price: 3506 }, { time: '14:40', price: 3507 },
  ] };
  const event = { stock, kind: 'up' as const, time: '13:00:05', theme: '示例' };
  const plot = activityPlot(line, date, [event])!;
  expect(plot.tags.get(3)?.point).toMatchObject({ ...line.points[2], x: 50 });
  expect(nearestMinute(plot.path, 5).time).toBe('09:31');
  expect(nearestMinute(plot.path, 52).time).toBe('13:03');
  expect(nearestMinute(plot.path, 100).time).toBe('14:40');
  expect(nearestMinute(plot.path, 5).averagePrice).toBeUndefined();
});

it('按真实限价筛选临近涨跌停，保留恰好 2%，排除已封板与无上下限的报价', () => {
  const quotes = [11.76, 12, 8.08, 7.99, 11.75, 11.99].map((price, i) => ({
    symbol: 'sh60000' + i, price, previousClose: 10, marketTime: date + ' 10:00:15',
    changePct: (price - 10) * 10, open: 10, high: 12, low: 8, amount: 100, change: price - 10,
    ...i < 5 ? { limitUp: 12, limitDown: 8 } : {},
  }));
  const rows = nearLimits(new Map(quotes.map(q => [q.symbol, '示例'])), { quotes, unavailable: [] });
  expect(rows.map(r => [r.ticker, r.up])).toEqual([['600002', false], ['600000', true]]);
});
