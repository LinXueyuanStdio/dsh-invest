/**
 * 全球分类页：三区域指数 + 要闻/快讯。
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

/** 七个资产全有报价的一帧（时间戳用「当地今天」避免误标休市）。 */
function globalFrame(options: { readonly sseTime?: string } = {}): Record<string, unknown> {
  const today = new Date();
  const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')} 10:00:00`;
  return {
    quotes: [
      { id: 'sse', price: 3534.83, previousClose: 3578, open: 3570, high: 3580, low: 3520, change: -43, changePct: -1.2, marketTime: options.sseTime ?? stamp },
      { id: 'hangSeng', price: 22372, previousClose: 22800, open: null, high: null, low: null, change: -428, changePct: -1.88, marketTime: stamp },
      { id: 'nasdaq', price: 22484, previousClose: 22385, open: null, high: null, low: null, change: 99, changePct: 0.44, marketTime: stamp },
      { id: 'kospi', price: 4869.96, previousClose: 5137, open: null, high: null, low: null, change: -267, changePct: -5.21, marketTime: stamp },
      { id: 'nikkei', price: 56436.65, previousClose: 59443, open: null, high: null, low: null, change: -3007, changePct: -5.06, marketTime: stamp },
      { id: 'brent', price: 92.51, previousClose: 92, open: null, high: null, low: null, change: 0.5, changePct: 0.55, marketTime: stamp },
      { id: 'newYorkGold', price: 3549, previousClose: 3677, open: null, high: null, low: null, change: -128, changePct: -3.48, marketTime: stamp },
    ],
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
  readonly nonce?: number;
  readonly now?: () => number;
} = {}): Mounted {
  cache = createDatasetCacheClient({ storage: null, flushMs: 60_000 });
  const props: MarketTabProps = {
    data: options.data ?? framesData({
      'sina:global': globalFrame(),
      'eastmoney:headlines': newsFrame(),
      'eastmoney:flash': newsFrame(),
    }).api,
    localeSource: createLocaleSource(),
    cache,
    nonce: options.nonce ?? 0,
    active: true,
    activeId: 'global',
    categories: CATEGORIES,
    selectTab: () => undefined,
    ...(options.onOpenInstrument === undefined ? {} : { onOpenInstrument: options.onOpenInstrument }),
    ...(options.onRestartGuide === undefined ? {} : { onRestartGuide: options.onRestartGuide }),
    ...(options.onDataTime === undefined ? {} : { onDataTime: options.onDataTime }),
    ...(options.now === undefined ? {} : { now: options.now }),
  };
  return mount(createElement(GlobalTab, props));
}

describe('GlobalTab', () => {
  it('三个区域按亚太/欧非中东/美洲分组，七个资产各自落位', async () => {
    mounted = mountGlobal();
    await flush();
    const regions = mounted.queryAll('.dsh-invest-market-global-region');
    expect(regions.map((one) => one.getAttribute('data-region'))).toEqual([
      'asiaPacific', 'europe', 'americas',
    ]);
    expect(regions[0]?.querySelectorAll('.dsh-invest-market-global-item')).toHaveLength(4);
    expect(regions[1]?.querySelectorAll('.dsh-invest-market-global-item')).toHaveLength(1);
    expect(regions[2]?.querySelectorAll('.dsh-invest-market-global-item')).toHaveLength(2);
    expect(mounted.text()).toContain('Asia-Pacific');
    expect(mounted.text()).toContain('3,534.83');
    expect(mounted.text()).toContain('-1.20%');
  });

  it('报价不是当地今天时标休市，不是把昨天的价冒充刚取到的', async () => {
    mounted = mountGlobal({
      data: framesData({
        'sina:global': globalFrame({ sseTime: '2020-01-02 10:00:00' }),
        'eastmoney:headlines': newsFrame(),
        'eastmoney:flash': newsFrame(),
      }).api,
      // 固定「现在」，让判断可重复。
      now: () => Date.parse('2026-11-20T12:00:00+08:00'),
    });
    await flush();
    const cell = mounted.query('[data-global-id="sse"]');
    expect(cell?.textContent).toContain('Closed');
  });

  it('点资产打开详情：上证走指数，其余走 quote-only', async () => {
    const open = vi.fn();
    mounted = mountGlobal({ onOpenInstrument: open });
    await flush();
    const cells = mounted.queryAll('.dsh-invest-market-global-item.is-clickable') as HTMLElement[];
    expect(cells).toHaveLength(7);
    await flush(() => { cells[0]?.click(); });
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({
      instrumentId: 'eastmoney.index:000001',
      template: 'index',
      price: 3534.83,
    }));
    await flush(() => { mounted?.query('[data-global-id="nasdaq"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(open).toHaveBeenLastCalledWith(expect.objectContaining({
      instrumentId: 'sina-global:nasdaq',
      template: 'market:quote',
    }));
  });

  it('要闻第一条带摘要，其余与快讯都收成单行', async () => {
    mounted = mountGlobal();
    await flush();
    const cards = mounted.queryAll('.dsh-invest-market-news-card');
    expect(cards.map((one) => one.getAttribute('data-module'))).toEqual(['headlines', 'flash']);
    const headlines = cards[0];
    expect(headlines?.textContent).toContain('摘要一');
    expect(headlines?.textContent).not.toContain('第二条摘要');
    expect(cards[1]?.textContent).toContain('日韩股市收跌');
  });

  it('三条都空时给可重试的整页空卡，不是空白', async () => {
    const onRestartGuide = vi.fn();
    mounted = mountGlobal({ data: framesData({}).api, onRestartGuide });
    await flush();
    const card = mounted.query('.dsh-invest-market-empty-card');
    expect(card?.textContent).toContain('No data on this page yet');
    const action = card?.querySelector('button') as HTMLElement | null;
    await flush(() => { action?.click(); });
    expect(onRestartGuide).toHaveBeenCalledTimes(1);
  });

  it('one dataset 失败只坏一个分区，其余照常', async () => {
    mounted = mountGlobal({
      data: framesData({
        'eastmoney:headlines': newsFrame(),
        'eastmoney:flash': newsFrame(),
      }).api,
    });
    await flush();
    // sina:global 缺帧 → 空态（不是错误）；资讯两张卡有内容。
    const globalSection = mounted.query('section[data-section="global-indices"]');
    expect(globalSection?.textContent).toContain('No data');
    expect(mounted.queryAll('.dsh-invest-market-news-card')[0]?.textContent).toContain('日韩股市收跌');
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
