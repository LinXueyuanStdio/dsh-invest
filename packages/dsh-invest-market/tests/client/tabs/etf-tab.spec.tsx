/**
 * ETF 分类页：榜单、成交额与打开 ETF 详情。
 *
 * @module dsh-invest-market/tests/client/tabs/etf-tab
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { EtfTab } from '../../../src/client/tabs/etf-tab.tsx';
import { createLocaleSource, DICT_EN } from '../../../src/client/i18n.ts';
import { CATEGORY_META } from '../../../src/client/category-meta.ts';
import type { MarketCategory, MarketTabProps, OpenInstrumentTarget } from '../../../src/client/types.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';
import { framesData } from '../helpers/data.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

const CATEGORIES: readonly MarketCategory[] = CATEGORY_META.map((meta) => ({
  ...meta,
  icon: () => null,
  component: () => null,
}) as unknown as MarketCategory);

const FRAME = {
  rows: [
    { code: '510300', name: '沪深300ETF华泰柏瑞', price: 4.018, change: -0.042, changePct: -1.03, amount: 1_200_000_000, volume: 300_000_000, market: 1 },
    { code: '159919', name: '沪深300ETF嘉实', price: 4.191, change: 0.01, changePct: 0.24, amount: 860_000_000, market: 0 },
  ],
};

/** 挂 ETF 页。 */
function mountEtf(options: {
  readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
} = {}): { view: Mounted; calls: ReturnType<typeof framesData>['calls'] } {
  const fake = framesData({ 'market:etf-ranking': FRAME }, {
    sources: { 'market:etf-ranking': 'eastmoney:etf-ranking' },
  });
  const props: MarketTabProps = {
    data: fake.api,
    localeSource: createLocaleSource(),
    nonce: 0,
    active: true,
    activeId: 'etf',
    categories: CATEGORIES,
    selectTab: () => undefined,
    ...(options.onOpenInstrument === undefined ? {} : { onOpenInstrument: options.onOpenInstrument }),
  };
  return { view: mount(createElement(EtfTab, props)), calls: fake.calls };
}

describe('EtfTab', () => {
  it('按成交额榜画：名次 / 名称 / 代码 / 涨跌 / 成交额', async () => {
    const { view, calls } = mountEtf();
    mounted = view;
    await flush();
    // 资金流场景 + 三种排序各一次 + ETF 概况的三只 ×（资料 + 净值）。
    expect(calls()).toBe(10);
    const card = view.query('[data-module="etf-amount"]');
    expect(card).not.toBeNull();
    expect(card?.querySelector('.dsh-invest-market-etf-lane-head [data-source]')?.getAttribute('data-source'))
      .toBe('eastmoney:etf-ranking');
    const rows = card?.querySelectorAll('.dsh-invest-market-etf-row') ?? [];
    expect(rows).toHaveLength(2);
    expect(rows[0]?.querySelector('.dsh-invest-market-etf-name')?.textContent).toBe('沪深300ETF华泰柏瑞');
    expect(rows[0]?.querySelector('.dsh-invest-market-code')?.textContent).toBe('510300');
    expect(rows[0]?.querySelector('.dsh-invest-market-etf-price')?.textContent).toBe('4.018');
    expect(rows[0]?.querySelector('.dsh-invest-market-etf-change')?.textContent).toBe('-1.03%');
    expect(rows[0]?.querySelector('.dsh-invest-market-etf-change')?.classList.contains('is-down')).toBe(true);
    expect(rows[0]?.querySelector('.dsh-invest-market-etf-amount')?.textContent).toBe('1.20B');
  });

  it('点一行打开该 ETF 的详情（腾讯 ETF venue，market:etf 模板）', async () => {
    const open = vi.fn();
    const { view } = mountEtf({ onOpenInstrument: open });
    mounted = view;
    await flush();
    const row = view.query('[data-module="etf-amount"] .dsh-invest-market-etf-row.is-clickable') as HTMLElement | null;
    await flush(() => { row?.click(); });
    expect(open).toHaveBeenCalledWith(expect.objectContaining({
      venue: 'tencent',
      ticker: 'sh510300',
      template: 'market:etf',
      name: '沪深300ETF华泰柏瑞',
      price: 4.018,
    }));
  });

  it('三张榜单：成交额 / 涨幅 / 跌幅，窄栏默认只看第一张', async () => {
    const { view } = mountEtf();
    mounted = view;
    await flush();
    const lanes = view.queryAll('.dsh-invest-market-etf-lane');
    expect(lanes.map((one) => one.getAttribute('data-module'))).toEqual(['etf-amount', 'etf-gainers', 'etf-losers']);
    expect(lanes.map((one) => one.getAttribute('data-active'))).toEqual(['true', 'false', 'false']);
  });

  it('分段控件切换榜单', async () => {
    const { view } = mountEtf();
    mounted = view;
    await flush();
    const buttons = view.queryAll('.dsh-invest-market-etf-switch .dsh-invest-market-segment');
    expect(buttons.map((one) => one.textContent)).toEqual(['Turnover', 'Gainers', 'Losers']);
    await flush(() => { (buttons[1] as HTMLButtonElement | undefined)?.click(); });
    const lanes = view.queryAll('.dsh-invest-market-etf-lane');
    expect(lanes.map((one) => one.getAttribute('data-active'))).toEqual(['false', 'true', 'false']);
    expect(buttons[1]?.getAttribute('aria-pressed')).toBe('true');
  });

  it('数据来源只在标题栏显示一次', async () => {
    const { view } = mountEtf();
    mounted = view;
    await flush();
    const lane = view.query('[data-module="etf-amount"]');
    expect(lane?.querySelector('header [data-source]')?.textContent).toBe('Eastmoney');
    expect(lane?.textContent?.match(/Eastmoney/g)).toHaveLength(1);
  });

  it('空载荷给空态', async () => {
    const fake = framesData({ 'market:etf-ranking': { rows: [] } });
    mounted = mount(createElement(EtfTab, {
      data: fake.api,
      localeSource: createLocaleSource(),
      nonce: 0,
      active: true,
      activeId: 'etf',
      categories: CATEGORIES,
      selectTab: () => undefined,
    }));
    await flush();
    expect(mounted.text()).toContain(DICT_EN['state.empty']);
  });
});

describe('ETF 份额与成交', () => {
  it('按已披露的交易日比较，切换区间后换基期，选择主题联动明细并能打开详情', async () => {
    const open = vi.fn();
    const fake = framesData({
      'market:etf-ranking': FRAME,
      'market:etf-flow': {
        date: '2026-12-24', szDate: '2026-12-24', szSource: 'tencent', step: 5, since: ['2026-12-22', '2026-12-17'],
        rows: [
          { code: '510300', name: '沪深300ETF', shares: 4, bases: [5, 2], nav: 4 },
          { code: '518880', name: '黄金ETF', shares: 2, bases: [2, 2], nav: 1 },
        ],
        daily: { dates: ['2026-12-22', '2026-12-24'], total: [2, -4], cats: {}, coverage: [1, 1] },
        weekly: {
          dates: ['2021-12-29', '2026-12-24'], total: [2, 1], cats: { broad: [4, 3], resources: [-2, -2] },
          sh: [4, 3], sz: [-2, -2], szCount: [200, 1], szEligible: [201, 2], estimatedCount: [200, 1], coverage: [201, 2],
          reported: { broad: [4, 3] }, prices: { sh000001: [3100, 3410], sz399006: [2000, 2100] },
        },
      },
    });
    mounted = mount(createElement(EtfTab, {
      data: fake.api, localeSource: createLocaleSource(), nonce: 0,
      active: true, activeId: 'etf', categories: CATEGORIES, selectTab: () => undefined, onOpenInstrument: open,
    }));
    await flush();
    const view = mounted;
    const click = async (text: string) => {
      const button = view.queryAll('.dsh-invest-market-flow button').find((item) => item.textContent?.includes(text));
      expect(button).toBeDefined();
      await flush(() => (button as HTMLButtonElement).click());
    };
    expect(view.text()).toContain('2026-12-22 → 2026-12-24');
    expect(view.query('.etf-metrics b')?.textContent).toBe('-4.00');
    expect(view.text()).toContain('Tencent');
    expect(view.query('output')?.textContent).toContain('+3.00');
    expect(view.queryAll('.etf-overlay')).toHaveLength(2);
    expect(view.query('.etf-ends')?.textContent).toContain('110.0');
    expect(view.text()).toContain('SZ 1/2 (50%)');
    await flush(() => { view.query('.etf-plot')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); });
    expect(view.query('.etf-pinned')?.textContent).toContain('2021-12-29');
    expect(view.text()).toContain('SZ 200/201 (99.5%)');
    await click('All groups');
    expect(view.queryAll('.etf-values div')).toHaveLength(4);
    expect(view.query('.etf-pinned')?.textContent).toContain('2021-12-29');
    await click('Unpin');
    expect(view.query('.etf-pinned')).toBeNull();
    expect(view.queryAll('.etf-line')).toHaveLength(2);
    await click('Net outflows');
    expect(view.query('output')?.textContent).toContain('-4.00');
    await click('Total only');
    await click('Exclude inferred');
    expect(view.query('output')?.textContent).toContain('+7.00');
    await click('Clear overlays');
    expect(view.queryAll('.etf-overlay')).toHaveLength(0);
    await click('Exclude inferred');
    await click('3M');
    expect(view.query('output')?.textContent).toContain('-2.00');
    await click('Share change');
    expect(view.query('.etf-metrics b')?.textContent).toBe('-1.00');
    await click('1W');
    expect(view.query('.etf-metrics b')?.textContent).toBe('+2.00');
    await click('Resources');
    expect(view.queryAll('.etf-detail tbody tr')).toHaveLength(1);
    await click('黄金ETF');
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ ticker: 'sh518880', template: 'market:etf' }));
    await click('Reset');
    expect(view.queryAll('.etf-detail tbody tr')).toHaveLength(3);
    await click('Turnover');
    expect(view.query('.etf-metrics b')?.textContent).toBe('20.60');
    view.unmount();
    mounted = undefined;
    expect(fake.live()).toBe(0);
  });
});
