import { createElement } from 'react';
import { afterEach, expect, it } from 'vitest';
import { MARKET_CATEGORIES } from '../../../src/client/categories.tsx';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import type { MarketCategoryId } from '../../../src/client/types.ts';
import { framesData } from '../helpers/data.ts';
import { flush, mount, settle, type Mounted } from '../helpers/kit.ts';

let view: Mounted;
afterEach(() => view.unmount());

async function render(id: MarketCategoryId, frames: Record<string, unknown>) {
  const fake = framesData(frames);
  const tab = MARKET_CATEGORIES.find(category => category.id === id)!;
  view = mount(createElement(tab.component, {
    data: fake.api, localeSource: createLocaleSource(), nonce: 0,
    active: true, activeId: id, categories: MARKET_CATEGORIES, selectTab: () => undefined,
  }));
  await settle();
  return fake;
}

async function click(selector: string) {
  await flush(() => (view.query(selector) as HTMLElement).click());
}

async function search(text: string) {
  const field = view.query('input[type=search]') as HTMLInputElement;
  await flush(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

it('报价只统计本板品种，区间缺失不补点，展开不再取数', async () => {
  const base = { price: 4.123, high: 4.2, low: 4, open: 4.01, previousClose: 4.12, changePct: 0.07, change: 0.003 };
  const fake = await render('gold', { 'market:metals': { quotes: [
    { ...base, id: '518880' }, { ...base, id: 'xau', changePct: 0, high: null },
    { ...base, id: 'xag', low: 5 }, { ...base, id: 'outside' },
  ] } });
  expect(view.query('.dsh-invest-market-sample')?.textContent).toBe('Up 2Flat 1Down 0Missing 5');
  expect(view.query('.dsh-invest-market-day')).toBeNull();
  await click('.dsh-invest-market-board-info button');
  expect(view.queryAll('.dsh-invest-market-etf-range')).toHaveLength(1);
  expect(view.query('.dsh-invest-market-etf-range-ends')?.textContent).toContain('4.200');
  expect(view.query('[data-quote-id="518880"]')?.textContent).toContain('+0.003');
  expect(fake.callsOf('market:metals')).toBe(1);
});

it('成交额榜展示 24 小时成交额、榜内名次和小币价格，切榜不重复订阅', async () => {
  const fake = await render('crypto', { 'market:crypto-top': { rows: [
    { id: 'x', name: 'Test', symbol: 'X', rank: 77, marketCap: 15000, volume24h: 6000, price: 0.0000461, changePct24h: 0 },
  ] } });
  const calls = fake.calls();
  await click('.dsh-invest-market-rankings button:nth-child(2)');
  const active = view.query('[data-current=true]')!;
  expect(active.querySelector('.dsh-invest-market-rank')?.textContent).toBe('1');
  expect(active.querySelector('.dsh-invest-market-code')?.textContent).toContain('6.00K');
  expect(active.querySelector('.dsh-invest-market-primary')?.textContent).toBe('0.0000461');
  expect(fake.calls()).toBe(calls);
});

it('期权链按行权价排序，保留单边和同档调整合约，退出后退订', async () => {
  const contract = { name: 'A', month: '2026-12', strike: 3, type: 'call', last: 0.1, delta: 0 };
  const fake = await render('options', { 'instrument:option-chain': {
    month: contract.month, months: [contract.month], underlying: '510050', rows: [
      { ...contract, code: 'a' }, { ...contract, code: 'b' }, { ...contract, code: 'c', strike: 2, type: 'put' },
    ],
  } });
  expect(fake.callsOf('instrument:option-chain')).toBe(0);
  await click('[data-segment="chain"]');
  expect(view.queryAll('tbody th').map(node => node.textContent)).toEqual(['2.0000', '3.0000']);
  expect(view.query('tbody td')?.textContent).toBe('—');
  expect(view.queryAll('details')).toHaveLength(3);
  expect(view.text()).toContain('Delta 0.0000');
  await click('[data-section="option-chain"] .dsh-invest-market-segment:nth-child(2)');
  expect(fake.callsOf('instrument:option-chain')).toBe(2);
  expect(fake.liveOf('instrument:option-chain')).toBe(1);
  await click('[data-segment="contracts"]');
  expect(fake.liveOf('instrument:option-chain')).toBe(0);
});

it('搜索预测结果能看见第四个选项，清空后仍按默认数量显示', async () => {
  const fake = await render('prediction', { 'market:prediction-polymarket': { rows: [
    { id: 'a', question: 'Winner?', outcomes: ['A', 'B', 'C', 'Fourth'].map(label => ({ ticker: label, label, price: 0.25 })) },
  ] } });
  await search('fourth');
  expect(view.text()).toContain('Fourth');
  await search('');
  expect(view.queryAll('.dsh-invest-market-outcome')).toHaveLength(3);
  expect(fake.callsOf('market:prediction-polymarket')).toBe(1);
});

it('按分类简介检索，不订阅报价', async () => {
  const fake = await render('all', {});
  await search('ADR');
  expect(view.queryAll('.dsh-invest-market-category-row').map(node => node.getAttribute('data-category'))).toEqual(['us']);
  expect(fake.calls()).toBe(0);
});

it('A 股复盘保留触板数、连板分布和竞价量价，零值不当作缺报', async () => {
  await render('a-share', {
    'market:limit-statistics': { touched: 108, rows: [{ name: 'First limit', count: 42 }] },
    'market:auction-benchmark': { rows: [{ name: 'Test', price: 12.45, amount: 0, changePct: 0, note: 'Tech' }] },
  });
  await click('[data-segment="review"]');
  expect(view.query('[data-research="strength"]')?.textContent).toContain('108');
  expect(view.query('[data-research="strength"] .dsh-invest-market-bands b')?.textContent).toBe('42');
  const line = view.query('[data-research="auction"]')!.textContent;
  expect(line).toContain('12.45');
  expect(line).toContain('Tech');
  expect(line).toContain('Turnover 0');
});

it('持仓默认请求最近交易日，显示返回日期并可手选其他日期', async () => {
  const fake = await render('futures', { 'market:futures-positions': { rows: [{ name: 'Copper', date: '2026-12-31' }] } });
  await click('[data-segment="positionList"]');
  const field = view.query('input[type=date]') as HTMLInputElement;
  expect(field.value).toBe('2026-12-31');
  expect(fake.callsOf('market:futures-positions')).toBe(1);
  await flush(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '2026-12-30');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(fake.callsOf('market:futures-positions')).toBe(2);
  expect((view.query('input[type=date]') as HTMLInputElement).value).toBe('2026-12-30');
});

it('ETF 榜单保留三位精度，基金经理展示在任天数和回报', async () => {
  await render('etf', {
    'market:etf-ranking': { rows: [{ name: 'ETF', code: '510300', price: 4.018, low: 4.011, high: 4.029, changePct: 1 }] },
    'market:fund-profile': { rows: [{ name: 'Fund', managers: [{ name: 'Manager', days: 261, returnPct: 0 }] }] },
  });
  expect(view.query('[data-module="etf-amount"] .dsh-invest-market-etf-range-ends')?.textContent).toContain('4.011');
  await click('[data-segment="managers"]');
  expect(view.text()).toContain('261 days');
  expect(view.text()).toContain('0.00%');
});

it('主连基差保留收盘价和现货发布日期，主力合约同时显示最后交易日和到期日', async () => {
  await render('futures', {
    'market:futures-basis': { rows: [{ name: 'X', price: 4100, basis: -10, date: '2026-12-25' }] },
    'market:futures-main': { rows: [{ name: 'Y', exchange: 'SHFE', lastTrade: '2027-01-11', end: '2027-01-13' }] },
  });
  await click('[data-segment="basis"]');
  expect(view.text()).toContain('4,100.00');
  expect(view.text()).toContain('2026-12-25');
  expect(view.text()).toContain('-10');
  await click('[data-segment="main"]');
  expect(view.text()).toContain('2027-01-11');
  expect(view.text()).toContain('2027-01-13');
});
