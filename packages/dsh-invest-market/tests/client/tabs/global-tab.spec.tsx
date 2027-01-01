/**
 * 全球分类页：跨市场报价、日频曲线和事件。
 *
 * @module dsh-invest-market/tests/client/tabs/global-tab
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { GlobalTab } from '../../../src/client/tabs/global-tab.tsx';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { MARKET_CATEGORY_IDS } from '../../../src/client/category-meta.ts';
import type { MarketCategory, MarketTabProps, OpenInstrumentTarget } from '../../../src/client/types.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';
import { framesData, silentData, type FakeData } from '../helpers/data.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** 九格指数的一帧。 */
function worldFrame(): Record<string, unknown> {
  const quotes = [
    ['hsi', 22410.8, 22841.6, -430.8, -1.89],
    ['hscei', 7554.37, 7690.34, -135.97, -1.77],
    ['nikkei', 56436.65, 59443.2, -3006.55, -5.06],
    ['ftse', 9284.83, 9213.98, 70.85, 0.77],
    ['dax', 24839.06, 25463.81, -624.75, -2.45],
    ['cac', 7955.54, 8080.74, -125.2, -1.55],
    ['dji', 48751.41, 49097.06, -345.65, -0.7],
    ['nasdaq', 23035.49, 23879.2, -843.71, -3.53],
    ['sp500', 7020.54, 7175.83, -155.29, -2.16],
  ] as const;
  return {
    quotes: quotes.map(([id, price, previousClose, change, changePct]) => ({
      id, price, previousClose, open: null, high: null, low: null, change, changePct,
    })),
    unavailable: [],
  };
}

/** 股指期货的一帧。 */
function futuresFrame(): Record<string, unknown> {
  const ids: Array<[string, number, number]> = [
    ['a50', 12551.78, 12623],
    ['hsiF', 22202.4, 22411],
    ['ym', 48756.69, 49180],
    ['nkF', 55170.2, 56555],
    ['if', 3869, 3915.8],
    ['ic', 5902, 6181],
    ['ih', 2721.6, 2724.8],
    ['im', 5545.6, 5877],
  ];
  return {
    quotes: ids.map(([id, price, previousClose]) => ({
      id,
      price,
      previousClose,
      open: null,
      high: null,
      low: null,
      change: Number((price - previousClose).toFixed(2)),
      changePct: Number((((price - previousClose) / previousClose) * 100).toFixed(2)),
    })),
    unavailable: [],
  };
}

/** 跨资产六格。 */
function crossAssetFrames(): Record<string, unknown> {
  const quote = (id: string, price: number, previousClose: number, change: number) => ({
    id, price, previousClose, change, changePct: (change / previousClose) * 100, marketTime: '2026-12-08',
  });
  return {
    'market:cross-asset:vix': quote('vix', 18.23, 17.8, 0.43),
    'market:cross-asset:dxy': quote('dxy', 99.12, 98.9, 0.22),
    'market:cross-asset:us10y': quote('us10y', 4.12, 4.09, 0.03),
    'market:cross-asset:wti': quote('wti', 68.4, 69.1, -0.7),
    'market:cross-asset:brent': quote('brent', 72.3, 72.9, -0.6),
    'market:cross-asset:gold': quote('gold', 3795.42, 3796.6, -1.18),
  };
}

/** 分类的占位（全球页不读，但 props 要求完整）。 */
const CATEGORIES: readonly MarketCategory[] = MARKET_CATEGORY_IDS.map((id) => ({
  id,
  titleKey: 'category.global',
  summaryKey: 'category.global.summary',
  coverage: 'full',
  datasets: [],
  icon: () => null,
  component: () => null,
}) as unknown as MarketCategory);

/** 挂全球页。 */
function mountGlobal(options: {
  readonly data?: FakeData['api'];
  readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
  readonly onRestartGuide?: () => void;
  readonly onDataTime?: (asOf: number | undefined) => void;
} = {}): Mounted {
  const props: MarketTabProps = {
    data: options.data ?? framesData({
      ...crossAssetFrames(),
      'market:world-indices': worldFrame(),
      'market:futures': futuresFrame(),
    }).api,
    localeSource: createLocaleSource(),
    nonce: 0,
    active: true,
    activeId: 'global',
    categories: CATEGORIES,
    selectTab: () => undefined,
    ...(options.onOpenInstrument === undefined ? {} : { onOpenInstrument: options.onOpenInstrument }),
    ...(options.onRestartGuide === undefined ? {} : { onRestartGuide: options.onRestartGuide }),
    ...(options.onDataTime === undefined ? {} : { onDataTime: options.onDataTime }),
  };
  return mount(createElement(GlobalTab, props));
}

describe('GlobalTab', () => {
  it('合并指数保留实际来源，切源、空帧和同源去重只影响对应卡片', async () => {
    const api = silentData();
    const push = new Map<string, Parameters<typeof api.scene.subscribe>[2]>();
    const subscribe = vi.spyOn(api.scene, 'subscribe').mockImplementation((scene, _, update) => {
      push.set(scene, update);
      return () => { push.delete(scene); };
    });
    mounted = mountGlobal({ data: api });
    await flush();
    const count = subscribe.mock.calls.length;
    const label = () => mounted!.query('[data-section="global-indices"] .dsh-invest-market-section-head [data-source]');
    expect(label()).toBeNull();
    await flush(() => {
      push.get('market:world-indices')!({ data: worldFrame(), source: 'sina:world-indices', asOf: 1 });
      push.get('market:world-extra')!({ data: worldFrame(), source: 'yahoo:world-extra', asOf: 2 });
      push.get('market:regional-indices')!({ data: worldFrame(), source: 'yahoo:regional', asOf: 3 });
    });
    expect(label()?.textContent).toBe('Sina Finance · Yahoo Finance');
    expect(label()?.getAttribute('data-source')).toContain('yahoo:regional');
    expect(mounted.query('[data-section="cross-asset"] [data-source]')).toBeNull();
    await flush(() => {
      push.get('market:world-indices')!({ data: worldFrame(), source: 'eastmoney:indices', asOf: 4 });
      push.get('market:world-extra')!({ data: null, asOf: 5 });
    });
    expect(label()?.textContent).toContain('Eastmoney');
    expect(label()?.textContent).toContain('Yahoo Finance');
    expect(label()?.textContent).not.toContain('Sina');
    await flush(() => {
      push.get('market:world-indices')!({ data: worldFrame(), asOf: 6 });
      push.get('market:regional-indices')!({ data: null, asOf: 7 });
    });
    expect(label()).toBeNull();
    expect(subscribe).toHaveBeenCalledTimes(count);
  });

  it('跨卡共享场景只订阅一次，最后一张滚出后退订并保留快照', async () => {
    const listeners = new Map<Element, (visible: boolean) => void>();
    vi.useFakeTimers();
    vi.stubGlobal('IntersectionObserver', class {
      constructor(private callback: (entries: unknown[]) => void) {}
      observe(target: Element) {
        listeners.set(target, isIntersecting => this.callback([{ target, isIntersecting }]));
      }
      disconnect() {}
    });
    try {
      const data = framesData({
        'market:world-returns': { rows: [], ratios: [{ id: 'goldOil', date: '2026-12-31', values: [50, 60] }] },
      });
      mounted = mountGlobal({ data: data.api });
      const card = (key: string) => mounted!.query('[data-module-slot="global.' + key + '"]')!;
      const scene = 'market:world-returns';
      const visible = (key: string, active: boolean) => listeners.get(card(key))!(active);
      expect(data.callsOf(scene)).toBe(0);
      await flush(() => {
        visible('ratios', true);
        visible('correlation', true);
        vi.advanceTimersByTime(150);
      });
      expect(data.liveOf(scene)).toBe(1);
      await flush(() => {
        visible('ratios', false);
        vi.advanceTimersByTime(150);
      });
      expect(data.callsOf(scene)).toBe(1);
      expect(data.liveOf(scene)).toBe(1);
      await flush(() => {
        visible('correlation', false);
        vi.advanceTimersByTime(150);
      });
      expect(data.liveOf(scene)).toBe(0);
      expect(card('ratios').textContent).toContain('+20.00%');
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('研究卡按场景复用，行业与财报打开对应标的，空窗口不补值', async () => {
    const data = framesData({
      'market:world-sectors': { quotes: [{ id: 'IXN', price: 100, changePct: 1.25 }] },
      'market:company-earnings': [{ symbol: 'AAPL', date: '2027-01-29', hour: 'amc', eps: 0 }],
      'market:world-returns': { rows: [], ratios: [{ id: 'goldSilver', date: '2027-01-01', values: [80, 84] }] },
      'market:world-macro': [{ id: 'CHN', date: '2025', value: 5, change: -1, previous: { date: '2024', value: 6 } }],
    });
    const open = vi.fn();
    mounted = mountGlobal({ data: data.api, onOpenInstrument: open });
    await flush(() => {});
    const card = (key: string) => mounted!.query('[data-module-slot="global.' + key + '"]')!;
    const button = (id: string, selector: string) => card(id).querySelector<HTMLButtonElement>(selector)!;
    expect(data.callsOf('market:world-returns')).toBe(1);
    expect(card('ratios').textContent).toContain('+5.00%');
    await flush(() => button('ratios', '.dsh-invest-market-filters button:last-child').click());
    expect(card('ratios').textContent).not.toContain('+5.00%');
    expect(card('correlation').querySelector('.dsh-invest-market-correlation')).toBeNull();
    await flush(() => button('economies', '.dsh-invest-market-world-row').click());
    expect(card('economies').textContent).toContain('2024 · 6.00%');
    await flush(() => button('sectors', '.dsh-invest-market-sector-map button').click());
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ ticker: 'IXN', price: 100 }));
    expect(card('earnings').textContent).toContain('0.00');
    await flush(() => button('earnings', '.dsh-invest-market-schedule').click());
    expect(card('earnings').textContent).toContain('Est. revenue —');
    await flush(() => button('earnings', '.dsh-invest-market-text-button').click());
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ ticker: 'AAPL' }));
    await flush(() => button('earnings', '.dsh-invest-market-filters button:last-child').click());
    expect(data.callsOf('market:company-earnings')).toBe(2);
  });

  it('分析卡复用订阅，排序与详情使用相应的周期和标的', async () => {
    const data = framesData({
      'market:world-indices': worldFrame(),
      'market:world-returns': { rows: [
        { id: 'hsi', price: 22222, date: '2026-12-30', day: 2, week: 3 },
        { id: 'sp500', price: 6500, date: '2026-12-30', day: 1, week: 5 },
        { id: 'btc', price: 60000, date: '2026-12-30', day: 7, week: 8 },
      ] },
      'market:us-quotes': { quotes: [{ id: 'baba', price: 99, changePct: 2 }] },
      'market:cross-border': { rows: [{ code: '513100', date: '2026-12-30', nav: 2, flow: -0.1 }] },
      'instrument:constituent-quotes': { quotes: [{ symbol: 'sh513100', price: 2.1, changePct: 2, marketTime: '2026-12-31 15:00:00' }] },
    });
    const open = vi.fn();
    mounted = mountGlobal({ data: data.api, onOpenInstrument: open });
    await flush(() => {});
    const card = (key: string) => mounted!.query('[data-module-slot="global.' + key + '"]')!;
    for (const id of ['world-returns', 'us-quotes', 'cross-border']) expect(data.callsOf('market:' + id)).toBe(1);
    await flush(() => [...card('rank').querySelectorAll('button')].find(button => button.textContent === '7D')!.click());
    const top = () => card('rank').querySelector<HTMLButtonElement>('.dsh-invest-market-world-row')!;
    expect(top().textContent).toContain('5.00%');
    await flush(() => top().click());
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ price: 6500, changePct: 1 }));
    await flush(() => card('rank').querySelector<HTMLButtonElement>('button[title="Reverse order"]')!.click());
    expect(top().textContent).toContain('3.00%');
    await flush(() => card('chinaStocks').querySelector<HTMLButtonElement>('button.dsh-invest-market-world-row')!.click());
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ ticker: 'BABA' }));
    expect(card('etfs').textContent).toContain('+5.00%');
    await flush(() => card('etfs').querySelector<HTMLButtonElement>('button.is-fund[title*="Nasdaq"]')!.click());
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ ticker: 'sh513100', template: 'market:etf' }));
  });

  it('日历按北京时间过滤，定时行保留预期和公布值，重要事件可筛选和展开', async () => {
    const date = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const data = framesData({ 'calendar:macro': { rows: [
      { date, event: 'Holiday', country: 'HK' },
      { date, time: '09:00', country: 'CN', importance: 4, event: 'CPI', previous: '1%', forecast: '2%', actual: '3%' },
    ] } });
    mounted = mountGlobal({ data: data.api });
    await flush(() => {});
    const list = () => mounted!.queryAll('.dsh-invest-market-agenda-row');
    expect(list()[0]!.textContent).toContain('09:00');
    expect(list()[0]!.textContent).toContain('Forecast 2%');
    expect(list()[0]!.textContent).toContain('Actual 3%');
    expect(list()[1]!.textContent).toContain('All day');
    await flush(() => (mounted!.queryAll('.dsh-invest-market-agenda .dsh-invest-market-filters button')[1] as HTMLElement).click());
    expect(list()).toHaveLength(1);
    await flush(() => (list()[0] as HTMLElement).click());
    expect(list()[0]!.getAttribute('aria-expanded')).toBe('true');
    expect(list()[0]!.textContent).toContain('Impact 4');
  });

  it('全球八卡按数据语义显示，跨卡共享一次订阅', async () => {
    const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    const quote = (id: string, price: number) => ({ id, price, change: 0.1, changePct: 1 });
    const points = (value: number) => [{ date: '2026-12-30', value: 4 }, { date: '2026-12-31', value }];
    const data = framesData({
      'market:world-hours': [{ timezone: 'Asia/Shanghai', sessions: [{ open: '09:30', close: '11:30' }] }],
      'market:world-fx': { quotes: [quote('cny', 7.15), quote('cnh', 7.16), quote('eur', 1.1234)] },
      'market:cny-fixing': { date: today, rows: [{ pair: 'USD/CNY', price: 7.14 }] },
      'market:world-extra': { quotes: [quote('ndx', 22341.5)] },
      'market:hk-quotes': { quotes: [quote('hstech', 3555.1), quote('00700', 822)] },
      'market:world-contracts': { quotes: [quote('nq', 21345.5), quote('ng', 2.79)] },
      'market:us-curve': { '10y': points(4.25), '2y': points(4.15) },
      'market:euro-yield': points(2.1),
      'market:yield-curves': { rows: [{ date: today, curve: 'treasury', y10: 1.8 }] },
      'market:crypto-global': { totalMarketCapUsd: 2e12, totalVolumeUsd: 1e11, btcDominancePct: 55.9 },
      'market:crypto-top': { rows: [{ symbol: 'btc', price: 88888, changePct24h: 2.5 }] },
      'calendar:macro': { rows: [{ date: today, time: '10:00', event: 'CPI', previous: '1.2%', forecast: '1.4%', actual: '1.3%' },
        { date: '2001-01-01', event: 'Old data' }] },
    });
    mounted = mountGlobal({ data: data.api });
    await flush();
    const text = (id: string) => mounted?.query('[data-module-slot="global.' + id + '"]')?.textContent;
    expect(text('clock')).toContain('Shanghai');
    const clock = mounted.query('.dsh-invest-market-world-clocks button:enabled') as HTMLElement;
    await flush(() => clock.click());
    expect(text('clock')).toContain('09:30–11:30');
    await flush(() => clock.click());
    expect(text('clock')).not.toContain('09:30–11:30');
    expect(text('fx')).toContain('1.1234');
    expect(text('cny')).toContain('0.0100');
    expect(text('cny')).toContain('7.1400');
    expect(text('curve')).toContain('+10.0 bp');
    expect(text('bonds')).toContain('+25.0 bp');
    expect(text('bonds')).toContain('1.800%');
    expect(text('bonds')).toContain('2.100%');
    expect(text('commodities')).toContain('2.79');
    expect(text('cryptoStats')).toContain('55.9%');
    expect(text('coins')).toContain('88,888');
    expect(text('events')).toContain('CPI');
    expect(text('events')).not.toContain('Old data');
    expect(text('indices')).toContain('22,341.50');
    expect(text('indices')).toContain('3,555.10');
    expect(mounted.query('[data-quote-id="nq"] .dsh-invest-market-quote-price')?.textContent?.replaceAll(',', '')).toMatch(/^21345[.]50?$/);
    for (const id of ['world-fx', 'world-contracts', 'world-extra', 'us-curve', 'futures']) {
      expect(data.callsOf('market:' + id)).toBe(1);
    }
  });

  it('汇率、大宗商品、币价和美债按标的打开，空报价不生成按钮', async () => {
    const open = vi.fn();
    const quote = (id: string) => ({ id, price: 1.2345, previousClose: 1.2256, changePct: 0.73 });
    mounted = mountGlobal({ onOpenInstrument: open, data: framesData({
      'market:world-fx': { quotes: ['eur', 'cny', 'cnh'].map(quote) },
      'market:world-contracts': { quotes: [quote('ng')] },
      'market:futures': { quotes: [quote('gc')] },
      'market:crypto-top': { rows: [{ symbol: 'btc', price: 81000, changePct24h: 1.2 }] },
      'market:us-curve': { '10y': [{ date: '2026-12-30', value: 4.2 }, { date: '2026-12-31', value: 4.3 }] },
    }).api });
    await flush();
    const rows = (card: string) => mounted!.queryAll('[data-module-slot="global.' + card + '"] button.dsh-invest-market-world-row');
    expect(rows('fx')).toHaveLength(1);
    expect(rows('fx')[0]?.getAttribute('title')).toContain('1.2256');
    for (const [card, index, venue, ticker] of [
      ['fx', 0, 'yahoo.fx', 'EURUSD=X'], ['cny', 0, 'yahoo.fx', 'USDCNY=X'], ['cny', 1, 'yahoo.fx', 'USDCNH=X'],
      ['commodities', 0, 'sina.futures', 'gc'], ['commodities', 1, 'sina.futures', 'ng'],
      ['coins', 0, 'yahoo.crypto', 'BTC-USD'], ['bonds', 0, 'cboe', 'TNX'],
    ] as const) {
      await flush(() => (rows(card)[index] as HTMLElement).click());
      expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ venue, ticker }));
    }
    const tenor = mounted.query('.dsh-invest-market-world-tenors button:enabled') as HTMLElement;
    await flush(() => tenor.click());
    expect(tenor.getAttribute('aria-pressed')).toBe('true');
    expect(mounted.query('[data-section="curve"]')?.textContent).toContain('+10.0 bp');
  });

  it('部分源失败保留有效汇率，利差不跨日期计算', async () => {
    const data = framesData({
      'market:world-fx': { quotes: [{ id: 'cny', price: 7.187, changePct: 0.1 }] },
      'market:us-curve': { '10y': [{ date: '2026-12-29', value: 4 }], '2y': [{ date: '2026-12-28', value: 3 }] },
    }, { errors: { 'market:cny-fixing': { code: 'timeout' } } });
    mounted = mountGlobal({ data: data.api });
    await flush();
    const cny = mounted.query('[data-section="cny"]');
    expect(cny?.textContent).toContain('7.1870');
    expect(cny?.querySelector('button')).not.toBeNull();
    expect(mounted.query('[data-section="curve"]')?.textContent).not.toContain('100.0 bp');
  });

  it('跨资产条在首位：六格各自出数，10Y 按收益率显示', async () => {
    mounted = mountGlobal();
    await flush();
    const strip = mounted.query('section[data-section="cross-asset"]');
    expect(strip?.querySelectorAll('.dsh-invest-market-cross-asset-cell')).toHaveLength(6);
    expect(strip?.textContent).toContain('VIX');
    expect(strip?.textContent).toContain('18.23');
    expect(strip?.textContent).toContain('4.12%');
    expect(strip?.textContent).toContain('+3 bp');
    expect(strip?.textContent).toContain('COMEX gold');
  });

  it('三个区域共 26 格：亚太 / 欧非中东 / 美洲', async () => {
    mounted = mountGlobal();
    await flush();
    const indices = mounted.query('section[data-section="global-indices"]');
    // 三格一组：报价板用 regions 排法（宽屏三区域并排，中窄屏三格铺满一行）。
    expect(indices?.querySelector('.dsh-invest-market-quote-board')?.getAttribute('data-layout')).toBe('regions');
    const regions = indices?.querySelectorAll('.dsh-invest-market-quote-region') ?? [];
    expect([...regions].map((one) => one.getAttribute('data-group'))).toEqual([
      'asiaPacific', 'europe', 'americas',
    ]);
    expect([...regions].map(region => region.querySelectorAll('.dsh-invest-market-quote-item').length)).toEqual([11, 8, 7]);
    expect(mounted.text()).toContain('Asia-Pacific');
    expect(mounted.text()).toContain('22,410.80');
    expect(mounted.text()).toContain('FTSE 100');
    expect(mounted.text()).toContain('S&P 500');
  });

  it('股指期货国内四个、外盘七个', async () => {
    mounted = mountGlobal();
    await flush();
    const section = mounted.query('section[data-section="index-futures"]');
    expect(section?.querySelectorAll('.dsh-invest-market-quote-item')).toHaveLength(11);
    expect(section?.textContent).toContain('FTSE A50 futures');
    expect(section?.textContent).toContain('CSI 300 futures');
  });

  it('点指数/期货打开详情：有 K 线的走指数模板（腾讯六个 + 东财四个 + 期货）', async () => {
    const open = vi.fn();
    mounted = mountGlobal({ onOpenInstrument: open });
    await flush();
    const hsi = mounted.query('[data-quote-id="hsi"]') as HTMLElement;
    await flush(() => { hsi.click(); });
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({
      venue: 'tencent.index.world',
      ticker: 'hkHSI',
      template: 'market:index',
      name: 'Hang Seng',
    }));
    const nikkei = mounted.query('[data-quote-id="nikkei"]') as HTMLElement;
    await flush(() => { nikkei.click(); });
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({
      venue: 'eastmoney.index.world',
      ticker: 'N225',
      template: 'market:index',
      name: 'Nikkei 225',
    }));

    const futures = mounted.query('[data-quote-id="if"]') as HTMLElement;
    await flush(() => { futures.click(); });
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({
      venue: 'sina.futures',
      ticker: 'if',
      template: 'market:index',
    }));
  });

  it('扩展指数和海外股指期货有报价就能点，缺报价的格子不触发打开', async () => {
    const open = vi.fn();
    const quotes = (ids: string[]) => ({ quotes: ids.map(id => ({ id, price: 3250, change: 10, changePct: 0.31 })) });
    mounted = mountGlobal({ onOpenInstrument: open, data: framesData({
      'market:world-extra': quotes(['shanghai', 'csi300', 'ndx', 'kospi']),
      'market:world-contracts': quotes(['es', 'nq']),
      'market:regional-indices': quotes(['rut']),
      'market:futures': quotes(['ym']),
      'market:asia-futures': quotes(['if', 'ic', 'ih', 'im', 'hsiF', 'a50', 'nkF']),
      'market:russell-future': quotes(['rty']),
    }).api });
    await flush();
    for (const [id, venue, ticker, template] of [
      ['shanghai', 'tencent.index', 'sh000001', 'index'],
      ['csi300', 'tencent.index', 'sh000300', 'index'],
      ['ndx', 'yahoo.index', '^NDX', 'market:index'],
      ['rut', 'yahoo.index', '^RUT', 'market:index'],
      ['kospi', 'market.world-extra', 'kospi', 'market:quote'],
      ['es', 'sina.futures', 'es', 'market:index'],
      ['nq', 'sina.futures', 'nq', 'market:index'],
      ['a50', 'sina.futures', 'a50', 'market:index'],
      ['rty', 'market.world-contracts', 'rty', 'market:quote'],
    ]) {
      const tile = mounted.query('[data-quote-id="' + id + '"]') as HTMLElement;
      await flush(() => tile.click());
      expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ venue, ticker, template, price: 3250 }));
    }
    expect(mounted.query('button[data-quote-id="tsx"]')).toBeNull();
  });

  it('全球指数缺失时股指期货仍然可读', async () => {
    mounted = mountGlobal({
      data: framesData({ 'market:futures': futuresFrame() }).api,
    });
    await flush();
    const worldSection = mounted.query('section[data-section="global-indices"]');
    expect(worldSection?.textContent).toContain('No data');
    expect(mounted.queryAll('.dsh-invest-market-quote-item')).toHaveLength(11);
  });

  it('全空时给可重试的整页空卡', async () => {
    const onRestartGuide = vi.fn();
    mounted = mountGlobal({ data: framesData({}).api, onRestartGuide });
    await flush();
    const card = mounted.query('.dsh-invest-market-empty-card');
    expect(card?.textContent).toContain('No data on this page yet');
    const action = card?.querySelector('button') as HTMLElement | null;
    await flush(() => { action?.click(); });
    expect(onRestartGuide).toHaveBeenCalledTimes(1);
  });

  it('把本页最新一帧的时间报给壳', async () => {
    const report = vi.fn();
    mounted = mountGlobal({ onDataTime: report });
    await flush();
    expect(report).toHaveBeenCalled();
    expect(typeof report.mock.calls.at(-1)?.[0]).toBe('number');
  });

  it('没有帧时每条分区都有可断言的加载文本', () => {
    mounted = mountGlobal({ data: silentData() });
    expect(mounted.text()).toContain('Loading');
  });
});
