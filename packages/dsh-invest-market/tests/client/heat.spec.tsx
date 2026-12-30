import { createElement } from 'react';
import { expect, it, vi } from 'vitest';
import { HeatPage, StockHeat } from '../../src/client/pages/heat.tsx';
import { tilesOf, layout, stockTiles } from '../../src/client/heat-layout.ts';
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
  expect(tiles[1]).toEqual({ name: 'Banks', changePct: 1, amount: 40, members: rows.slice(0, 2) });
  for (const { tile, w, h } of layout(tiles)) expect(w * h).toBeCloseTo(tile.amount * 100);
  expect(tilesOf(rows, '')[0]?.stock?.name).toBe('C');
});

it('A 股市场热力图首屏展示缓存，推送到达后切换到最新行情', async () => {
  const { api } = framesData({}, { silent: true });
  let push: Parameters<typeof api.scene.subscribe>[2] | undefined;
  const data: typeof api = { ...api, scene: {
    ...api.scene,
    peek: (id: string) => id === 'market:a-share-heat' ? { data: { rows, total: 80 }, asOf: 100, stale: true as const } : undefined,
    subscribe: (_id, _params, onData) => { push = onData; return () => {}; },
  } };
  const card = mount(createElement(StockHeat, { data, localeSource: createLocaleSource(), nonce: 0 }));
  expect(card.query('.dsh-invest-market-tree')?.textContent).toContain('Banks');
  expect(card.query('.is-cached')).not.toBeNull();
  await flush(() => push?.({ data: { rows: [{ ...rows[0], industry: 'Energy' }], total: 1 }, asOf: 200 }));
  expect(card.query('.dsh-invest-market-tree')?.textContent).toContain('Energy');
  expect(card.query('.is-cached')).toBeNull();
  card.unmount();
});

it('行业压页，个股打开详情', async () => {
  const props = {
    data: framesData({ 'market:a-share-heat': { rows, total: 80 } }).api,
    localeSource: createLocaleSource(), mode: 'stocks' as const, back: vi.fn(), coreT: () => 'Go back',
    onHeat: vi.fn(), onOpenInstrument: vi.fn(),
  };
  const page = mount(createElement(HeatPage, props));
  await flush();
  expect(page.query('.dsh-invest-page-header h2')?.textContent).toBeTruthy();
  expect(page.query('.dsh-invest-market-section-head')).toBeNull();
  (page.query('.dsh-invest-page-back[aria-label="Go back"]') as HTMLElement).click();
  expect(props.back).toHaveBeenCalledOnce();
  (page.query('.dsh-invest-market-heat-group [title*="000001"]') as HTMLElement).click();
  expect(props.onOpenInstrument).toHaveBeenCalledWith(expect.objectContaining({ ticker: '000001', price: 9 }));
  props.onOpenInstrument.mockClear();
  (page.query('.dsh-invest-market-heat-heading[title^="Banks"]') as HTMLElement).click();
  expect(props.onHeat).toHaveBeenCalledWith('stocks', 'Banks', 'Banks');
  page.unmount();
  const detail = mount(createElement(HeatPage, { ...props, industry: 'Banks' }));
  await flush();
  expect(detail.query('.dsh-invest-page-title')?.textContent).toBe('Banks');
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
  const page = mount(createElement(HeatPage, { data, mode: 'boards', localeSource: createLocaleSource(), back: vi.fn(), coreT: () => 'Go back' }));
  await flush();
  expect(page.query('[data-board="BK0001"]')?.textContent).toContain('+3.00%');
  await flush(() => { (page.query('.dsh-invest-market-heat-filters button:last-child') as HTMLElement).click(); });
  expect(page.query('[data-board="BK0001"]')?.textContent).toContain('-1.00%');
  expect(page.query('[data-board="BK0002"]')).toBeNull();
  page.unmount();
});

it.each([0.35, 1, 3.2])('宽高比 %s 时按成交额无重叠铺满，且不改变输入顺序', aspect => {
  const items = [5, 213, 1, 6, 78, 4, 126, 68, 19, 8, 2].map(amount => ({ amount }));
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  const rects = layout(items, aspect);
  expect(rects.map(r => r.tile)).toEqual(items);
  for (const [i, rect] of rects.entries()) {
    const { x, y, w, h, tile } = rect;
    expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
    expect(Math.max(x + w, y + h)).toBeLessThanOrEqual(100 + 1e-8);
    expect(w * h).toBeCloseTo(10000 * tile.amount / total, 6);
    for (const other of rects.slice(i + 1)) {
      const overlapX = Math.min(x + w, other.x + other.w) - Math.max(x, other.x);
      const overlapY = Math.min(y + h, other.y + other.h) - Math.max(y, other.y);
      expect(Math.min(overlapX, overlapY)).toBeLessThan(1e-8);
    }
  }
});

it('小格合并后仍保留全部成交额和加权涨跌幅，放大后展开个股', () => {
  const group = tilesOf([rows[0]!, rows[1]!, { ...rows[2]!, industry: 'Banks', amount: 960 }])[0]!;
  const small = stockTiles(group, 4000, n => String(n));
  expect(small).toHaveLength(2);
  expect(small[0]?.stock?.ticker).toBe('600001');
  expect(small[1]).toEqual({ name: '2', amount: 40, changePct: 1 });
  expect(stockTiles(group, 40000, n => String(n))).toHaveLength(3);
});

it('全球热力按地区展示，缺报保留空位，点击有效报价传递原价', async () => {
  const onOpenInstrument = vi.fn();
  const data = framesData({ 'market:world-indices': {
    quotes: [{ id: 'hsi', price: 21300.54, changePct: 1.04 }], unavailable: ['hscei'],
  } }).api;
  const page = mount(createElement(HeatPage, {
    data, mode: 'world', localeSource: createLocaleSource(), back: vi.fn(), coreT: () => 'Go back', onOpenInstrument,
  }));
  await flush();
  const cells = page.queryAll('.dsh-invest-market-heat-world button') as HTMLButtonElement[];
  expect(cells).toHaveLength(9);
  expect(cells[0]?.textContent).toContain('21,300.54');
  expect(cells[1]?.disabled).toBe(true);
  expect(cells[1]?.textContent).toContain('—');
  cells[0]!.click();
  expect(onOpenInstrument).toHaveBeenCalledWith(expect.objectContaining({ price: 21300.54, changePct: 1.04 }));
  page.unmount();
});

it('成交额板块展示实际权重和交易日，不提供主力净占比或东财跳转', async () => {
  const data = framesData({ 'market:sector-flow': {
    boardType: 'industry', period: 'today', weight: 'turnover', tradeDate: '2026-12-25',
    rows: [{ code: 'new_a', name: 'A', amount: 123000000, changePct: -2 }],
  } }).api;
  const page = mount(createElement(HeatPage, {
    data, mode: 'boards', localeSource: createLocaleSource(), coreT: () => 'Back', back: vi.fn(), onOpenInstrument: vi.fn(),
  }));
  await flush();
  expect(page.query('.dsh-invest-market-section')?.textContent).toContain('2026-12-25');
  expect(page.query('.dsh-invest-market-tree')?.textContent).toContain('-2.00%');
  expect(page.query('[data-board="new_a"]')?.hasAttribute('disabled')).toBe(true);
  expect(page.query('.dsh-invest-market-heat-filters button:last-child')?.hasAttribute('disabled')).toBe(true);
  expect(page.query('.dsh-invest-market-plot')).toBeNull();
  page.unmount();
});

it('本地首帧等待与上游失败分开显示，保留重试按钮', async () => {
  const data = framesData({}, { errors: {
    'market:a-share-heat': { code: 'upstream-error', message: 'pending', pendingFirstFrame: true },
  } }).api;
  const page = mount(createElement(HeatPage, {
    data, mode: 'stocks', localeSource: createLocaleSource(), coreT: () => 'Back', back: vi.fn(),
  }));
  await flush();
  expect(page.query('[role=status]')).not.toBeNull();
  expect(page.query('[role=alert]')).toBeNull();
  expect(page.query('.dsh-invest-page-actions button')).not.toBeNull();
  page.unmount();
});
