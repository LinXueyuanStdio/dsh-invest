import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { WorldPage } from '../../src/client/world-page.tsx';
import { translatorFor } from '../../src/client/i18n.ts';
import { indexRows, fxRows } from '../../src/client/markets.ts';
import { mount, settle } from './helpers/kit.ts';
import { worldData } from './helpers/world-data.ts';
import { applyColorScheme, colorSchemeService, upDownColorsOf } from './helpers/core-client.ts';

const fx = {
  date: '2025-01-10', time: '09:15', rows: [
    { code: 'USD', pair: 'USD/CNY', name: '美元/人民币', price: 7.12, changeBp: 15 },
    { code: 'JPY', pair: '100JPY/CNY', name: '100日元/人民币', price: 4.16, changeBp: -3 },
    { code: 'KRW', pair: 'CNY/KRW', name: '人民币/韩元', price: 189.55 },
  ],
};
const indices = { quotes: [
  { id: 'sp500', price: 4500, changePct: 0.5, marketTime: '2025-01-09 16:00' },
  { id: 'nikkei', price: 39000, changePct: -1.2 },
] };
const global = { quotes: [
  { id: 'nikkei', price: 38000, changePct: -1.4 },
  { id: 'sse', price: 3200, changePct: 1.05 },
  { id: 'brent', price: 67.8, changePct: 2.1 },
] };
const ready = { identity: '', status: 'ready', stale: false, cached: false, retry: vi.fn() } as const;

describe('全球行情', () => {
  it('保留原货币对、百日元单位、反向报价与缺失值，不把基点写成百分比', () => {
    const rows = fxRows({ ...ready, value: fx }, 'zh');
    expect(rows[0]).toMatchObject({ country: 'USA', movement: '+15 bp', time: '2025-01-10 09:15' });
    expect(rows[1]).toMatchObject({ name: '100JPY/CNY', price: '4.1600', movement: '-3 bp' });
    expect(rows[2]).toMatchObject({ name: 'CNY/KRW', movement: '—' });
  });

  it('两份行情去重，优先新帧，商品不标在某一个国家', () => {
    const rows = indexRows({ ...ready, value: indices, stale: true }, { ...ready, value: global }, 'en');
    expect(rows.filter(row => row.id === 'nikkei')).toHaveLength(1);
    expect(rows.find(row => row.id === 'nikkei')).toMatchObject({ price: '38,000.00', stale: false });
    expect(rows.find(row => row.id === 'brent')?.country).toBeNull();
    expect(rows.find(row => row.id === 'sp500')).toMatchObject({ country: 'USA', movement: '+0.5%', stale: true });
  });

  it('缺少行情源时仍可手动重试，退出后宏观数据继续可用', async () => {
    const { api } = worldData();
    const page = mount(<WorldPage data={api} t={translatorFor('zh')} locale="zh" autoTour={false} />);
    const get = (name: string) => page.query(`[data-testid="world-${name}"]`) as HTMLElement;
    try {
      await settle();
      act(() => get('markets-toggle').click());
      expect(get('markets').textContent).toContain('行情暂不可用');
      act(() => get('markets').querySelector('button')!.click());
      expect(api.scene.refresh).toHaveBeenCalledWith('market:global', {});
      act(() => get('kind-fx').click());
      expect(get('markets').textContent).toContain('中间价暂不可用');
      act(() => get('side-dismiss').click());
      expect(get('legend').textContent).toContain('World Bank WDI');
    } finally { page.unmount(); }
  });

  it('设置切换时重绘地球标注的涨跌色，价格保持中性且不重新订阅', async () => {
    const { api } = worldData();
    const ctx = document.createElement('canvas').getContext('2d')!;
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 900, 710));
    const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(900);
    const height = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(710);
    const side = vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockReturnValue(810);
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
    const inks = new Map<string, string>();
    ctx.fillText = text => inks.set(text, String(ctx.fillStyle));
    const subscribe = api.scene.subscribe;
    const marketCalls = vi.fn();
    api.scene.subscribe = (id, params, push, ...rest) => {
      if (!id.startsWith('market:')) return subscribe(id, params, push, ...rest);
      marketCalls(id);
      push({ data: global, asOf: 110 });
      return () => {};
    };
    applyColorScheme('cn');
    const page = mount(<WorldPage data={api} colorScheme={colorSchemeService} t={translatorFor('zh')} locale="zh" autoTour={false} />);
    try {
      await settle();
      act(() => (page.query('[data-testid="world-markets-toggle"]') as HTMLElement).click());
      await settle();
      const priceInk = inks.get('3,200.00');
      expect(priceInk).toBeDefined();
      expect(inks.get('+1.1%')).toBe(upDownColorsOf('cn').up);
      inks.clear();
      act(() => { applyColorScheme('intl'); });
      expect(inks.get('+1.1%')).toBe(upDownColorsOf('intl').up);
      expect(inks.get('3,200.00')).toBe(priceInk);
      expect(marketCalls).toHaveBeenCalledTimes(2);
    } finally {
      page.unmount();
      applyColorScheme('cn');
      context.mockRestore();
      side.mockRestore();
      height.mockRestore();
      width.mockRestore();
      rect.mockRestore();
    }
  });

  it('按需订阅两条行情场景与中间价，切换、排序、定位后退出恢复原指标', async () => {
    const { api } = worldData();
    const subscribe = api.scene.subscribe;
    const marketCalls = vi.fn();
    api.scene.subscribe = (id, params, push, ...rest) => {
      if (id === 'world:fx') push({ data: fx, asOf: 120 });
      else if (id.startsWith('market:')) {
        marketCalls(id);
        push({ data: id === 'market:global' ? global : indices, asOf: 110, source: 'sina:global' });
      } else return subscribe(id, params, push, ...rest);
      return () => {};
    };
    const page = mount(<WorldPage data={api} t={translatorFor('zh')} locale="zh" autoTour={false} />);
    const get = (name: string) => page.query(`[data-testid="world-${name}"]`) as HTMLElement;
    const click = (name: string) => act(() => get(name).click());
    try {
      await settle();
      const original = get('page').dataset['indicator'];
      expect(marketCalls).not.toHaveBeenCalled();
      click('markets-toggle');
      expect(marketCalls).toHaveBeenCalledTimes(2);
      expect(get('markets').textContent).toContain('布伦特原油');
      expect(get('market-sp500').textContent).toContain('标普 500');
      click('market-sp500');
      expect(get('page').dataset['selectedCountry']).toBe('USA');
      click('kind-fx');
      expect(get('market-JPY').textContent).toContain('100JPY/CNY');
      expect(get('markets').textContent).toContain('中国货币网');
      expect(get('market-JPY').textContent).toContain('100日元/人民币');
      click('market-sort');
      click('market-sort');
      expect(page.query('.dsh-invest-world-market-row')?.textContent).toContain('100JPY/CNY');
      click('market-JPY');
      expect(get('page').dataset['selectedCountry']).toBe('JPN');
      click('side-dismiss');
      expect(get('page').dataset['market']).toBe('');
      expect(get('page').dataset['indicator']).toBe(original);
    } finally { page.unmount(); }
  });

  it('自动播放只穿插有效报价，回看和打开面板沿用同一货币对', async () => {
    const { api } = worldData();
    const subscribe = api.scene.subscribe;
    api.scene.subscribe = (id, params, push, ...rest) => {
      if (id === 'world:fx') push({ data: { ...fx, rows: fx.rows.slice(0, 1) }, asOf: 120 });
      else if (id.startsWith('market:')) push({ data: indices, asOf: 110, stale: true });
      else return subscribe(id, params, push, ...rest);
      return () => {};
    };
    const page = mount(<WorldPage data={api} t={translatorFor('zh')} locale="zh" autoTour />);
    const get = (name: string) => page.query(`[data-testid="world-${name}"]`) as HTMLElement;
    const click = (name: string) => act(() => get(name).click());
    try {
      await settle();
      for (let i = 0; i < 3; i++) click('tour-next');
      expect(get('tour').dataset['scene']).toBe('fx-USD');
      expect(get('tour').textContent).toContain('USD/CNY');
      expect(get('tour').textContent).toContain('+15 bp');
      click('tour-prev');
      expect(get('page').dataset['market']).toBe('');
      click('tour-next');
      click('tour-open');
      expect(get('markets').dataset['market']).toBe('fx');
      expect(get('market-USD').getAttribute('aria-pressed')).toBe('true');
      expect(get('page').dataset['tourActive']).toBe('false');
    } finally { page.unmount(); }
  });
});
