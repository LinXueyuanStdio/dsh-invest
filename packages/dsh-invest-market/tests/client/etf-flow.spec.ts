import { expect, it } from 'vitest';
import { fundsOf, groupsOf, totals } from '../../src/client/etf/model.ts';
import type { FlowPanel } from '../../src/shared/etf-flow.ts';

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
