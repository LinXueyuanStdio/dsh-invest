import { afterEach, expect, it } from 'vitest';
import { createElement } from 'react';
import { EventBands, groupEvents } from '../../src/client/components/event-bands.tsx';
import { fallbackTranslate } from '../../src/client/i18n.ts';
import { median, rangePosition } from '../../src/client/components/quote-comparison.tsx';
import { LhbBoard } from '../../src/client/components/modules/lhb.tsx';
import { QuoteBoard } from '../../src/client/components/modules/quote-board.tsx';
import { HotspotsGrid } from '../../src/client/components/modules/hotspots.tsx';
import { flush, mount, type Mounted } from './helpers/kit.ts';

let ui: Mounted | undefined;
afterEach(() => { ui?.unmount(); ui = undefined; });

const t = (key: string) => key;
const quote = { id: 'hsi', price: 12, low: 10, high: 14, changePct: 6, change: 1, open: 11, previousClose: 11 };

it('区间不完整、价格越界或无振幅时不计算位置', () => {
  expect(rangePosition(quote)).toBe(50);
  for (const high of [null, 10, 11]) expect(rangePosition({ ...quote, high })).toBeUndefined();
  expect(median([197, 20, 18, 12])).toBe(19);
});

it('报价组复用同一刻度，切换日内位置时解除筛选并跳过缺值', async () => {
  ui = mount(createElement(QuoteBoard, { scene: 'market:hk-quotes', t, locale: 'zh',
    groups: [{ id: 'indices', ids: ['hsi', 'hscei'] }, { id: 'tech', ids: ['00700'] }],
    value: { quotes: [quote, { ...quote, id: 'hscei', low: null }, { ...quote, id: '00700', price: 14 }], unavailable: [] },
  }));
  const select = ui.query('.dsh-invest-market-lane') as HTMLElement;
  await flush(() => select.click());
  expect(ui.queryAll('.dsh-invest-market-quote-item')).toHaveLength(2);
  const mode = ui.queryAll('.dsh-invest-market-lens-toggle').find(el => el.textContent === 'lens.range') as HTMLElement;
  await flush(() => mode.click());
  expect(ui.queryAll('.dsh-invest-market-quote-position').map(el => el.textContent)).toEqual([
    'lens.range 50.0%', 'lens.range —', 'lens.range 100.0%',
  ]);
  expect(ui.queryAll('.dsh-invest-market-quote-item')).toHaveLength(3);
  expect(ui.text()).toContain('100.0%');
});

it('分组中位数在组标题显示，筛选后只汇总组内有效报价', async () => {
  ui = mount(createElement(QuoteBoard, { scene: 'market:us-quotes', t, locale: 'en',
    groups: [{ id: 'indices', ids: ['spx', 'dji'] }, { id: 'megaCaps', ids: ['tsla', 'msft'] }],
    value: { quotes: [
      { ...quote, id: 'spx', changePct: -1 }, { ...quote, id: 'dji', changePct: 3 },
      { ...quote, id: 'msft', changePct: -2 },
    ], unavailable: ['tsla'] },
  }));
  const summary = () => ui?.query('.dsh-invest-market-feature')?.textContent;
  expect(summary()).toContain('-1.00%');
  const row = ui.query('.dsh-invest-market-lane') as HTMLElement;
  expect(row.textContent).toContain('+1.00%');
  await flush(() => row.click());
  expect(summary()).toContain('+1.00%');
  expect(ui.queryAll('.dsh-invest-market-quote-item')).toHaveLength(2);
  await flush(() => (ui!.query('.dsh-invest-market-lane') as HTMLElement).click());
  expect(summary()).toContain('-1.00%');
});

it('披露卡每月只列一次，汇总显示总记录数', () => {
  ui = mount(createElement(EventBands, { bands: [{ id: '2026-11', count: 9 }, { id: '2026-12', count: 4 }],
    label: 'hkFilings', t: fallbackTranslate }));
  expect(ui.query('.dsh-invest-market-feature')?.textContent).toContain('13 total');
  expect(ui.text().match(/2026-11/g)).toHaveLength(1);
  expect(ui.queryAll('.dsh-invest-market-bands b').map(el => el.textContent)).toEqual(['9', '4']);
});

it('净额与涨跌筛选保留原榜名次，取消后保留只有成交额的记录', async () => {
  const rows = [[1, 2], [-1, 3], [-2, -3], [0, 0]].map(([changePct, netBuy], i) => ({
    ticker: String(i), name: 'name' + i, changePct: changePct!, netBuy: netBuy!,
  }));
  ui = mount(createElement(LhbBoard, { value: { rows: [...rows, { ticker: '4', name: 'other', amount: 8 }] },
    closed: false, t, locale: 'zh' }));
  const button = ui.query('.dsh-invest-market-plot button') as HTMLElement;
  await flush(() => button.click());
  expect(ui.queryAll('li')).toHaveLength(1);
  expect(ui.query('li')?.textContent).toContain('name1');
  expect(ui.query('.dsh-invest-market-rank')?.textContent).toBe('2');
  await flush(() => button.click());
  expect(ui.queryAll('li')).toHaveLength(5);
});

it('分时与月份仅统计有日期的样本，失效的筛选自动还原', () => {
  const rows = ['10:00', '09:25:00', '09:59', ''].map(time => ({ name: time, time }));
  const grouped = groupEvents(rows, 'breaks', '<09:30')!;
  expect(grouped.bands.map(b => b.id)).toEqual(['<09:30', '09:30–09:59', '10:00–10:59']);
  expect(rows.filter(grouped.matches)).toEqual([rows[1]]);
  const months = groupEvents(['2026-01-01', '2026-12-01', '2026-12-02'].map(date => ({ name: date, date })), 'hkFilings', '2025-01')!;
  expect(months.active).toBe('');
  expect(months.bands[0]).toEqual({ id: '2026-12', count: 2 });
});

it('热点切换成交额排序不更改原始榜单', async () => {
  const industry = [{ code: 'a', name: 'A', changePct: 3, amount: 100 }, { code: 'b', name: 'B', changePct: 1, amount: 300 }];
  ui = mount(createElement(HotspotsGrid, { t, closed: false, retry: () => {}, value: { industry, concept: [], unavailable: [] } }));
  const button = ui.query('.dsh-invest-market-lens-toggle') as HTMLElement;
  expect(ui.query('.dsh-invest-market-feature b')?.textContent).toBe('B');
  await flush(() => button.click());
  expect(ui.query('.dsh-invest-market-feature b')?.textContent).toBe('A');
  expect(ui.query('li')?.textContent).toContain('B');
  expect(industry[0]?.name).toBe('A');
});
