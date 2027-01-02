import { createElement } from 'react';
import { expect, it, vi } from 'vitest';
import { HeatPage, StockHeat } from '../../src/client/pages/heat.tsx';
import { tilesOf, layout, stockLayout } from '../../src/client/heat-layout.ts';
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

it('成分股很多时优先展示成交额靠前的个股，行业权重仍取全部成分', () => {
  const tail = Array.from({ length: 500 }, (_, i) => ({ ...rows[1]!, ticker: String(601000 + i), amount: 1 }));
  const input = [...tail, rows[1]!, rows[0]!];
  const group = tilesOf(input)[0]!;
  expect(group.amount).toBe(540);
  expect(group.changePct).toBeCloseTo((40 - 1000) / 540);
  const boxes = stockLayout(group.members!, 220, 100);
  expect(boxes.map(box => box.tile.ticker)).toEqual(['000001', '600000']);
  expect(boxes[0]!.w * boxes[0]!.h).toBeCloseTo(7500);
  expect(input[0]).toBe(tail[0]);
  expect(stockLayout(group.members!, 800, 600).length).toBeGreaterThan(2);
  expect(tilesOf(input, 'Banks')).toHaveLength(502);
});

it.each([[125, 200], [300, 100], [530, 330]])('成交额接近时 %d × %d 的个股格能显示简称和涨跌幅', (w, h) => {
  const stocks = Array.from({ length: 500 }, (_, i) => ({ amount: 1000 - i }));
  const boxes = stockLayout(stocks, w, h);
  expect(boxes.length).toBeGreaterThan(1);
  expect(boxes.map(box => box.tile)).toEqual(stocks.slice(0, boxes.length));
  for (const box of boxes) {
    expect(box.w * w / 100).toBeGreaterThanOrEqual(48);
    expect(box.h * h / 100).toBeGreaterThanOrEqual(34);
  }
});

it('行业详情图突出高成交个股，完整排名仍可打开低成交个股', () => {
  const stocks = Array.from({ length: 500 }, (_, i) => ({ ...rows[0]!, ticker: String(601000 + i), amount: i + 1 }));
  const onOpenInstrument = vi.fn();
  const page = mount(createElement(HeatPage, {
    data: framesData({ 'market:a-share-heat': { rows: stocks, total: 500 } }).api,
    mode: 'stocks', industry: 'Banks', localeSource: createLocaleSource(), back: vi.fn(), coreT: () => 'Back', onOpenInstrument,
  }));
  expect(page.query('.dsh-invest-market-tree [title*="601499"]')).not.toBeNull();
  expect(page.query('.dsh-invest-market-tree [title*="601000"]')).toBeNull();
  const lines = page.queryAll('.dsh-invest-market-heat-line');
  expect(lines).toHaveLength(500);
  (lines.at(-1) as HTMLElement).click();
  expect(onOpenInstrument).toHaveBeenCalledWith(expect.objectContaining({ ticker: '601000' }));
  page.unmount();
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
  expect(cells).toHaveLength(26);
  expect(cells[0]?.textContent).toContain('21,300.54');
  expect(cells[1]?.disabled).toBe(true);
  expect(cells[1]?.textContent).toContain('—');
  cells[0]!.click();
  expect(onOpenInstrument).toHaveBeenCalledWith(expect.objectContaining({ price: 21300.54, changePct: 1.04 }));
  page.unmount();
});

it('成交额板块展示新浪来源和交易日，打开新浪行业详情，不提供主力净占比', async () => {
  const onOpenInstrument = vi.fn();
  const data = framesData({ 'market:sector-flow': {
    boardType: 'industry', period: 'today', weight: 'turnover', tradeDate: '2026-12-25',
    rows: [{ code: 'new_a', name: 'A', amount: 123000000, changePct: -2 }],
  } }, { sources: { 'market:sector-flow': 'sina:sector-boards' } }).api;
  const page = mount(createElement(HeatPage, {
    data, mode: 'boards', localeSource: createLocaleSource(), coreT: () => 'Back', back: vi.fn(), onOpenInstrument,
  }));
  await flush();
  expect(page.query('.dsh-invest-market-section')?.textContent).toContain('2026-12-25');
  expect(page.query('.dsh-invest-page-actions .dsh-invest-market-signal-source')?.textContent).toBe('Sina Finance');
  expect(page.query('.dsh-invest-market-tree')?.textContent).toContain('-2.00%');
  (page.query('[data-board="new_a"]') as HTMLButtonElement).click();
  expect(onOpenInstrument).toHaveBeenCalledWith(expect.objectContaining({ venue: 'sina.board', ticker: 'new_a' }));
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
