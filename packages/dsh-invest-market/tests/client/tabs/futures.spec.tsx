import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { FUTURES_GROUPS } from '../../../src/client/futures-groups.ts';
import { createLocaleSource, DICT_EN, DICT_ZH } from '../../../src/client/i18n.ts';
import { Futures } from '../../../src/client/tabs/research.tsx';
import { framesData } from '../helpers/data.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let view: Mounted;
afterEach(() => view?.unmount());

async function open(ids: string[], daily?: unknown) {
  const quotes = ids.map(id => ({ id, price: 3.1447, change: 0.1401, changePct: 4.66,
    open: 3, previousClose: 3.0046, low: 2.9971, high: 3.1845 }));
  const fake = framesData({ 'market:derivatives-daily': daily, 'market:futures': { quotes, unavailable: [] } });
  const onOpenInstrument = vi.fn();
  view = mount(createElement(Futures, {
    data: fake.api, localeSource: createLocaleSource(), nonce: 0, active: true,
    activeId: 'futures', categories: [], selectTab: vi.fn(), onOpenInstrument,
  }));
  await flush();
  return { fake, onOpenInstrument };
}

async function click(selector: string) {
  await flush(() => (view.query(selector) as HTMLElement).click());
}

it('两个维度覆盖同一批合约，各出现一次，所有分组与品种都有双语名称', () => {
  const all = new Set<string>();
  for (const { exchange, sector } of Object.values(FUTURES_GROUPS)) {
    const ids = exchange.flatMap(g => g.ids);
    expect(sector.flatMap(g => g.ids).sort()).toEqual(ids.sort());
    for (const id of ids) {
      expect(all.has(id)).toBe(false);
      all.add(id);
      for (const dict of [DICT_EN, DICT_ZH]) expect(dict).toHaveProperty([`futures.name.${id}`]);
    }
    for (const g of [...exchange, ...sector]) expect(DICT_ZH).toHaveProperty([g.titleKey!]);
  }
  expect(all.size).toBe(109);
});

it('切换内外盘和分组复用一条订阅，展开只影响本组，详情保留期货身份与精度', async () => {
  const { fake, onOpenInstrument } = await open(['lc', 'jd', 'ho', 'ng', 'si', 'gsi']);
  await click('[data-segment="domestic"]');
  expect(view.queryAll('[data-group="dce"] [data-quote-id]')).toHaveLength(3);
  expect(view.query('[data-quote-id="si"]')).toBeNull();
  expect(view.query('[data-quote-id="gsi"]')?.textContent).toContain('Silicon');
  await click('[data-group="dce"] [aria-expanded]');
  await click('[data-quote-id="jd"]');
  expect(onOpenInstrument).toHaveBeenCalledWith(expect.objectContaining({ name: 'Eggs', venue: 'sina.futures', ticker: 'jd' }));
  expect(view.queryAll('[data-group="shfe"] [data-quote-id]')).toHaveLength(3);
  await click('[data-group="dce"] [aria-expanded]');
  expect(view.query('[data-quote-id="jd"]')).toBeNull();
  await click('[data-segment="overseas"]');
  expect(view.query('[data-quote-id="ho"]')?.textContent).toContain('3.1447');
  expect(view.query('[data-quote-id="ho"]')?.textContent).toContain('+0.1401');
  expect(view.query('[data-quote-id="cl"]')?.tagName).toBe('DIV');
  await click('[data-segment="sector"]');
  await click('[data-group="energy"] [aria-expanded]');
  await click('[data-quote-id="ho"]');
  expect(onOpenInstrument).toHaveBeenCalledWith(expect.objectContaining({ ticker: 'ho', price: 3.1447 }));
  expect(fake.callsOf('market:futures')).toBe(1);
  await click('[data-segment="basis"]');
  expect(fake.liveOf('market:futures')).toBe(0);
});

it('仅有外盘帧时内盘给出可重试的空态，切回外盘仍可读', async () => {
  const { fake } = await open(['gc']);
  await click('[data-segment="domestic"]');
  expect(view.text()).toContain(DICT_EN['futures.empty']);
  await click('[role="status"] button');
  expect(fake.callsOf('market:futures')).toBe(2);
  await click('[data-segment="overseas"]');
  expect(view.query('button[data-quote-id="gc"]')).not.toBeNull();
});

it('综合显示六格，排行可切换排序及夜盘，切到板块退订日报且不重复统计', async () => {
  const { fake } = await open(['ma', 'ag', 'cu', 'au', 'sc', 'lc', 'lh'], {
    date: '2026-12-31', coverage: ['shfe', 'cffex'], rows: [
      { symbol: 'cu2702', product: 'cu', close: 98950, pct: 2, change: 20, volume: 8, interestChange: -12 },
      { symbol: 'IF2701', product: 'if', close: 4000, pct: 4, change: 30, volume: 6 },
    ],
  });
  expect(view.queryAll('[data-group="featured"] button[data-quote-id]')).toHaveLength(6);
  expect(view.query('tbody tr')?.getAttribute('data-contract')).toBe('IF2701');
  await click('[data-sort="close"]');
  expect(view.query('tbody tr')?.getAttribute('data-contract')).toBe('cu2702');
  await click('[data-sort="close"]');
  expect(view.query('tbody tr')?.getAttribute('data-contract')).toBe('IF2701');
  await click('[data-sector="night"]');
  expect(view.queryAll('tbody tr')).toHaveLength(1);
  expect(view.query('tbody')?.textContent).toContain('cu2702');
  await click('[data-segment="domestic"]');
  const stats = view.query('.dsh-invest-market-sample')?.textContent;
  await click('[data-segment="sector"]');
  expect(view.query('[data-group="night"] [data-quote-id="ma"]')).not.toBeNull();
  expect(view.query('.dsh-invest-market-sample')?.textContent).toEqual(stats);
  expect(fake.liveOf('market:derivatives-daily')).toBe(0);
});

it('主力排行整行和合约按钮打开对应主连，工业硅不跳到外盘白银', async () => {
  const { onOpenInstrument } = await open([], {
    date: '2026-12-31', coverage: ['gfex', 'shfe'], rows: [
      { symbol: 'si2702', product: 'si', close: 9800, pct: -2, change: -200, volume: 6 },
      { symbol: 'cu2702', product: 'cu', close: 98950, pct: 2, change: 20, volume: 8 },
    ],
  });
  await click('[data-sort="pct"]');
  await click('tbody tr:first-child td:nth-child(2)');
  expect(onOpenInstrument).toHaveBeenCalledWith({
    venue: 'sina.futures', ticker: 'gsi', template: 'market:index', name: 'Silicon', price: 9800, changePct: -2,
  });
  await click('[data-sector="night"]');
  await click('[data-contract="cu2702"] button');
  expect(onOpenInstrument).toHaveBeenLastCalledWith(expect.objectContaining({ ticker: 'cu', price: 98950 }));
  expect(onOpenInstrument).toHaveBeenCalledTimes(2);
});

it('期权按品种取最活跃合约，商品优先按收盘价排，支持加载更多', async () => {
  const { fake } = await open([], {
    date: '2026-12-31', coverage: ['sn'], rows: Array.from({ length: 12 }, (_, i) => ({
      symbol: 'sn2702P' + (350000 + i), product: 'sn', close: 12 - i, pct: i, change: i,
      volume: 1 + i, right: 'put', strike: 350000 + i,
    })),
  });
  await click('[data-segment="options"]');
  await click('[data-segment="commodity"]');
  expect(fake.liveOf('market:futures')).toBe(0);
  expect(fake.liveOf('market:derivatives-daily')).toBe(1);
  expect(view.query('.dsh-invest-market-active-options')?.textContent).toContain('350011');
  expect(view.query('tbody tr')?.getAttribute('data-contract')).toBe('sn2702P350000');
  expect(view.query('[data-contract] button')).toBeNull();
  expect(view.queryAll('tbody tr')).toHaveLength(10);
  await click('.dsh-invest-market-daily > button');
  expect(view.queryAll('tbody tr')).toHaveLength(12);
});
