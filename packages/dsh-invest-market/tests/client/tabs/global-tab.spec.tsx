/**
 * 全球分类页：三区域九格指数 + 股指期货 + 要闻/快讯。
 *
 * @module dsh-invest-market/tests/client/tabs/global-tab
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { GlobalTab } from '../../../src/client/tabs/global-tab.tsx';
import { createLocaleSource } from '../../../src/client/i18n.ts';
import { createDatasetCacheClient, type DatasetCache } from '../../../src/client/dataset-cache.ts';
import { MARKET_CATEGORY_IDS } from '../../../src/client/category-meta.ts';
import type { MarketCategory, MarketTabProps, OpenInstrumentTarget } from '../../../src/client/types.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';
import { framesData, silentData, type FakeData } from '../helpers/data.ts';

let mounted: Mounted | undefined;
let cache: DatasetCache | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  cache?.dispose();
  cache = undefined;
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

/** 一帧资讯。 */
function newsFrame(): Record<string, unknown> {
  return {
    items: [
      { id: '1', title: '日韩股市收跌', time: '2026-11-20 14:32:00', summary: '摘要一' },
      { id: '2', title: '港股走弱', time: '2026-11-20 14:31:00', summary: '第二条摘要' },
    ],
  };
}

/** 十个分类的占位（全球页不读，但 props 要求完整）。 */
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
  cache = createDatasetCacheClient({ storage: null, flushMs: 60_000 });
  const props: MarketTabProps = {
    data: options.data ?? framesData({
      'market:world-indices': worldFrame(),
      'sina:futures': futuresFrame(),
      'market:headlines': newsFrame(),
      'market:flash': newsFrame(),
      'eastmoney:headlines': newsFrame(),
      'eastmoney:flash': newsFrame(),
    }).api,
    localeSource: createLocaleSource(),
    cache,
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
  it('三个区域各三格：亚太 / 欧非中东 / 美洲', async () => {
    mounted = mountGlobal();
    await flush();
    const indices = mounted.query('section[data-section="global-indices"]');
    // 三格一组：报价板用 regions 排法（宽屏三区域并排，中窄屏三格铺满一行）。
    expect(indices?.querySelector('.dsh-invest-market-quote-board')?.getAttribute('data-layout')).toBe('regions');
    const regions = indices?.querySelectorAll('.dsh-invest-market-quote-region') ?? [];
    expect([...regions].map((one) => one.getAttribute('data-group'))).toEqual([
      'asiaPacific', 'europe', 'americas',
    ]);
    for (const region of regions) {
      expect(region.querySelectorAll('.dsh-invest-market-quote-item')).toHaveLength(3);
    }
    expect(mounted.text()).toContain('Asia-Pacific');
    expect(mounted.text()).toContain('22,410.80');
    expect(mounted.text()).toContain('FTSE 100');
    expect(mounted.text()).toContain('S&P 500');
  });

  it('股指期货一段八格（国内四个 + 外盘四个）', async () => {
    mounted = mountGlobal();
    await flush();
    const section = mounted.query('section[data-section="index-futures"]');
    expect(section?.querySelectorAll('.dsh-invest-market-quote-item')).toHaveLength(8);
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
      venue: 'eastmoney.world',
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

  it('要闻第一条带摘要，其余与快讯都收成单行', async () => {
    mounted = mountGlobal();
    await flush();
    const cards = mounted.queryAll('.dsh-invest-market-news-card');
    expect(cards.map((one) => one.getAttribute('data-module'))).toEqual(['headlines', 'flash']);
    expect(cards[0]?.textContent).toContain('摘要一');
    expect(cards[0]?.textContent).not.toContain('第二条摘要');
    expect(cards[1]?.textContent).toContain('日韩股市收跌');
  });

  it('一条 dataset 缺失只坏一个分区，资讯照常', async () => {
    mounted = mountGlobal({
      data: framesData({
        'market:headlines': newsFrame(),
        'market:flash': newsFrame(),
        'eastmoney:headlines': newsFrame(),
        'eastmoney:flash': newsFrame(),
      }).api,
    });
    await flush();
    const worldSection = mounted.query('section[data-section="global-indices"]');
    expect(worldSection?.textContent).toContain('No data');
    expect(mounted.queryAll('.dsh-invest-market-news-card')[0]?.textContent).toContain('日韩股市收跌');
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
