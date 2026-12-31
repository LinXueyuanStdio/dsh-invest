import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { FUTURES_GROUPS } from '../../../src/client/futures-groups.ts';
import { createLocaleSource, DICT_EN, DICT_ZH } from '../../../src/client/i18n.ts';
import { Futures } from '../../../src/client/tabs/research.tsx';
import { framesData } from '../helpers/data.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let view: Mounted;
afterEach(() => view?.unmount());

async function open(ids: string[]) {
  const quotes = ids.map(id => ({ id, price: 3.1447, change: 0.1401, changePct: 4.66,
    open: 3, previousClose: 3.0046, low: 2.9971, high: 3.1845 }));
  const fake = framesData({ 'market:futures': { quotes, unavailable: [] } });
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
  expect(all.size).toBe(95);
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
