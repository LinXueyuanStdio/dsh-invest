import { createElement } from 'react';
import { afterEach, expect, it } from 'vitest';
import { fallbackTranslate as t } from '../../src/client/i18n.ts';
import { basisPoints, YieldChart } from '../../src/client/components/yield-curves.tsx';
import { YIELD_SCENE, type YieldRow } from '../../src/shared/yields.ts';
import { MetalComparison } from '../../src/client/components/metal-comparison.tsx';
import { PriceBars } from '../../src/client/components/rank-bars.tsx';
import { recovery, IndustryWeights, onlyDrawdowns } from '../../src/client/components/fund-periods.tsx';
import { splitFunds } from '../../src/client/etf/balance.tsx';
import { flush, mount, type Mounted } from './helpers/kit.ts';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});
async function click(selector: string, i = 0) {
  await flush(() => (view!.queryAll(selector)[i] as HTMLElement).click());
}

it('收益率按同日同期限算基点，缺报不连线或填零，历史可以回看', async () => {
  const base: YieldRow = { date: '2026-12-25', curve: 'treasury', m3: 1, m6: 1, y1: 1, y3: 1, y5: 1, y7: 1, y10: 1.6, y30: 2 };
  const rows: YieldRow[] = [
    { ...base, curve: 'bank_aaa', y10: 1.82, y30: null },
    base, { ...base, date: '2026-12-24', y10: 1.55 },
  ];
  expect(YIELD_SCENE.validate({ rows })).toBe(true);
  expect(YIELD_SCENE.validate({ rows: [{ ...base, y10: '0' }] })).not.toBe(true);
  expect(basisPoints(0, null)).toBeUndefined();
  view = mount(createElement(YieldChart, { t, rows }));
  expect(view.text()).toContain('+22.00 bp');
  expect(view.text()).toContain('+5.00 bp');
  await click('.dsh-invest-market-tenors button', 7);
  expect(view.query('.dsh-invest-market-yield-cards')?.textContent).toContain('2.0000%');
  expect(view.text()).not.toContain('+22.00 bp');
  await click('.dsh-invest-market-depth-tools button', 1);
  expect(view.queryAll('circle')).toHaveLength(2);
  await click('[aria-label="2026-12-24"]');
  expect(view.query('.dsh-invest-market-depth-readings')?.textContent).toContain('2026-12-24');
});

it('收益率表与历史曲线同步切换口径，缺报时不跨日算变动或连接断点', async () => {
  const first: YieldRow = { date: '2026-12-23', curve: 'treasury', m3: 0, m6: 1, y1: 1, y3: 1, y5: 1, y7: 1, y10: 1.6, y30: 2 };
  const last = { ...first, date: '2026-12-25' };
  const rows: YieldRow[] = [
    { ...last, curve: 'bank_aaa', y10: 1.55 }, last,
    { ...first, date: '2026-12-24', y10: 1.59 },
    first, { ...first, curve: 'bank_aaa', y10: 1.65 },
  ];
  view = mount(createElement(YieldChart, { t, rows }));
  const slider = () => view!.query('[role=slider]')!.getAttribute('aria-valuetext');
  const row = () => view!.query('.dsh-invest-market-yield-table [aria-pressed=true]')!.getAttribute('aria-label');
  await click('.dsh-invest-market-depth-tools button', 3);
  expect(row()).toBe('10Y · Treasury +1.00 bp · Bank AAA — · MTN AAA —');
  await click('.dsh-invest-market-depth-tools button', 4);
  expect(row()).toBe('10Y · Bank AAA -5.00 bp · MTN AAA —');
  await click('.dsh-invest-market-depth-tools button', 1);
  expect(view.queryAll('circle')).toHaveLength(2);
  expect(view.queryAll('g line')).toHaveLength(0);
  await click('[aria-label="2026-12-23"]');
  expect(slider()).toContain('Bank AAA +5.00 bp');
  await click('.dsh-invest-market-yield-table button', 0);
  expect(slider()).toContain('3M · Bank AAA 0.00 bp');
  await click('.dsh-invest-market-depth-tools button', 3);
  await click('.dsh-invest-market-depth-tools button', 0);
  expect(view.text()).toContain(t('yield.noComparison'));
  await click('.dsh-invest-market-depth-tools button', 2);
  expect(slider()).toContain('Treasury 0.0000%');
  view.rerender(createElement(YieldChart, { t, rows: [last] }));
  expect(slider()).toContain('2026-12-25 · 3M');
});

it('ETF 成交额前三剔除未报，流量拆分时保持流出为负，零不参与', () => {
  const rows = [1, 0, 3, 2, 4].map(amount => ({ amount, flow: amount - 1, name: '', code: String(amount), category: '' }));
  const split = splitFunds([...rows, { name: '', code: 'x', category: '' }], 'amount');
  expect(split?.top?.map(r => r.amount)).toEqual([4, 3, 2]);
  expect(split?.others).toHaveLength(2);
  expect(splitFunds(rows, 'flow')?.negative?.map(r => r.flow)).toEqual([-1]);
  expect(splitFunds(rows, 'delta')).toBeUndefined();
});

it('回撤回本幅度及季度权重使用正确分母和日期顺序', async () => {
  expect(recovery(20)).toBe(25);
  expect(recovery(100)).toBeUndefined();
  const rows = ['2026Q2', '2026Q1'].map((date, i) => ({
    date, name: 'A', facts: [{ zh: '占比', en: 'Weight', format: 'percent' as const, value: 10 + i }],
  }));
  const single = rows.map(({ name, facts }) => ({ name, facts }));
  expect(onlyDrawdowns(single)).toBe(true);
  expect(onlyDrawdowns(rows)).toBe(false);
  view = mount(createElement(IndustryWeights, { t, rows: [...rows, { ...rows[0]!, name: 'B' }] }));
  expect(view.text()).toContain('-1.00');
  await click('button', 1);
  expect(view.text()).toContain('—');
  expect(view.text()).not.toContain('+10.00');
});

it('金银比只在同单位的市场显示，比较保留两份报价时间', async () => {
  const quotes = new Map(['xau', 'xag', 'au', 'ag'].map((id, i) => [id, {
    id, price: i === 0 ? 3200 : 40, open: 39, previousClose: null, low: null, high: null,
    change: 1, changePct: i, marketTime: 'time-' + i,
  }]));
  view = mount(createElement(MetalComparison, { quotes, t }));
  expect(view.text()).toContain('80.00');
  await click('.dsh-invest-market-metal', 1);
  expect(view.text()).not.toContain('80.00');
  expect(view.text()).toContain('time-2');
  expect(view.text()).toContain('time-3');
});

it('榜内柱图切换到开盘涨幅，跳过无开盘价的样本，点选后跟随标的', async () => {
  const rows = [0, 10, 20].map(open => ({
    code: String(open), name: 'Fund' + open, open, price: 11, changePct: 3, change: 1,
  }));
  const props = { rows, t, locale: 'en', turnover: false };
  view = mount(createElement(PriceBars, props));
  await click('.dsh-invest-market-depth-action', 1);
  expect(view.query('.dsh-invest-market-bars-plot button')?.hasAttribute('disabled')).toBe(true);
  await click('.dsh-invest-market-bars-plot button', 2);
  expect(view.text()).toContain('-45.00%');
  view.rerender(createElement(PriceBars, { ...props, rows: [...rows].reverse() }));
  expect(view.text()).toContain('#1 Fund20');
});
