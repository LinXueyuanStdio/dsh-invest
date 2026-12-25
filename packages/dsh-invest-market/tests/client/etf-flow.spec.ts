import { expect, it } from 'vitest';
import { ends, scale } from '../../src/client/etf/trend-model.ts';
import { fundsOf, groupsOf, totals } from '../../src/client/etf/model.ts';
import { themeOf, type FlowPanel } from '../../src/shared/etf-flow.ts';

it('份额、净流入和成交金额各自统计覆盖，缺净值和无基期的基金不计入净流入', () => {
  const panel = {
    since: ['2026-12-23'],
    rows: [
      { code: '510300', name: '沪深300ETF', shares: 3, bases: [4], nav: 4.1 },
      { code: '588000', name: '科创50ETF', shares: 1, bases: [0], nav: null },
      { code: '518880', name: '黄金ETF', shares: 1, bases: [null], nav: 2 },
    ],
  } as FlowPanel;
  const quotes = [{ code: '510300', name: '沪深300ETF', price: 4, amount: 300000000, changePct: 1 }];
  const rows = fundsOf(panel, 'f1', quotes, (key) => key);
  expect(rows[0]).toMatchObject({ shares: 3, amount: 3, delta: -1, rate: -25, flow: -4.1, alert: 'etf.flow.jump' });
  expect(rows[1]?.rate).toBeUndefined();
  expect(rows[2]?.delta).toBeUndefined();
  expect(totals(rows, 'delta')).toMatchObject({ count: 2, sum: 0, inc: 1, dec: 1 });
  expect(totals(rows, 'flow')).toMatchObject({ count: 1, sum: -4.1 });
  expect(groupsOf(rows, 'delta', false)).toMatchObject([
    { name: 'etf.theme.broad', sum: 0, count: 2, size: 2 },
    { name: 'etf.theme.resources', sum: undefined, count: 0 },
  ]);
});

it('大量曲线末值重合时，右侧标签有序避让且不会越过画布', () => {
  const lines = Array.from({ length: 14 }, (_, i) => ({
    id: String(i), color: 'blue', label: 'ETF', points: [0, 0], sum: 0, price: false,
  }));
  const axis = scale(lines, false);
  expect(axis.y(0)).toBeCloseTo(50);
  for (const y of [0, 50, 100]) {
    const labels = ends(lines, 260, () => y);
    expect(labels[0]?.top).toBeGreaterThanOrEqual(0);
    expect(labels.at(-1)?.top).toBeLessThanOrEqual(260);
    expect(labels.slice(1).every(({ top }, i) => top - labels[i]!.top >= 18)).toBe(true);
  }
});

it('沪市交易所短名称与深市全称映射到同一大类', () => {
  expect(['HS300ETF', '华夏300', '1000ETF', '沪深300ETF嘉实'].map(themeOf)).toEqual(Array(4).fill('broad'));
  expect(['短融ETF', '城投ETF', '科创AAA'].map(themeOf)).toEqual(Array(3).fill('bonds'));
  expect(['科创半导', '中概互联', '卫星ETF永赢'].map(themeOf)).toEqual(Array(3).fill('tech'));
});
