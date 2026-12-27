import { createElement } from 'react';
import { expect, it, vi } from 'vitest';
import { HeatPage } from '../../src/client/pages/heat.tsx';
import { tilesOf, layout } from '../../src/client/heat-layout.ts';
import { createLocaleSource } from '../../src/client/i18n.ts';
import { framesData } from './helpers/data.ts';
import { flush, mount } from './helpers/kit.ts';

const rows = [
  { ticker: '000001', price: 9, name: 'A', changePct: 2, amount: 30, industry: 'Banks' },
  { ticker: '600000', price: 8, name: 'B', changePct: -2, amount: 10, industry: 'Banks' },
  { ticker: '600001', price: 6, name: 'C', changePct: 0, amount: 60, industry: '' },
];

it('按成交额加权行业涨幅，矩形面积与成交额成比例', () => {
  const tiles = tilesOf(rows);
  expect(tiles[1]).toEqual({ name: 'Banks', changePct: 1, amount: 40 });
  for (const { tile, w, h } of layout(tiles)) expect(w * h).toBeCloseTo(tile.amount * 100);
  expect(tilesOf(rows, '')[0]?.stock?.name).toBe('C');
});

it('行业压页，个股打开详情', async () => {
  const props = {
    data: framesData({ 'market:a-share-heat': { rows, total: 80 } }).api,
    localeSource: createLocaleSource(), mode: 'stocks' as const, back: vi.fn(),
    onHeat: vi.fn(), onOpenInstrument: vi.fn(),
  };
  const page = mount(createElement(HeatPage, props));
  await flush();
  (page.query('[title^="Banks"]') as HTMLElement).click();
  expect(props.onHeat).toHaveBeenCalledWith('stocks', 'Banks', 'Banks');
  page.unmount();
  const detail = mount(createElement(HeatPage, { ...props, industry: 'Banks' }));
  await flush();
  (detail.query('.dsh-invest-market-heat-line') as HTMLElement).click();
  expect(props.onOpenInstrument).toHaveBeenCalledWith(expect.objectContaining({ ticker: '000001', price: 9 }));
  detail.unmount();
});

it('板块页切换净占比，缺失占比时不复用涨跌幅', async () => {
  const data = framesData({ 'market:sector-flow': {
    boardType: 'industry', period: 'today', rows: [
      { code: 'BK0001', name: 'A', changePct: 3, mainPct: -1 },
      { code: 'BK0002', name: 'B', changePct: 2 },
    ],
  } }).api;
  const page = mount(createElement(HeatPage, { data, mode: 'boards', localeSource: createLocaleSource(), back: vi.fn() }));
  await flush();
  expect(page.query('[data-board="BK0001"]')?.textContent).toContain('+3.00%');
  await flush(() => { (page.query('.dsh-invest-market-heat-filters button:last-child') as HTMLElement).click(); });
  expect(page.query('[data-board="BK0001"]')?.textContent).toContain('-1.00%');
  expect(page.query('[data-board="BK0002"]')).toBeNull();
  page.unmount();
});
