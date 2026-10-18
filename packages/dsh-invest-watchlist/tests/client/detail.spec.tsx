/**
 * 详情面板:空态、盘口、分时、日 K、注入 tab。
 */

import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { DetailPanel } from '../../src/client/components/detail-panel.tsx';
import type { WatchlistDetailTabContribution, WatchlistItem, WatchlistQuote } from 'dsh-invest/client/service';
import { DICT_ZH } from '../../src/client/i18nZh.ts';
import { interpolate } from '../../src/client/i18n.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

const item: WatchlistItem = {
  id: 'i-1',
  instrumentId: 'cn:600519' as never,
  groupId: 'g',
  order: 0,
  addedAt: 1,
  note: '长期',
};

const quote: WatchlistQuote = {
  instrumentId: 'cn:600519' as never,
  code: '600519',
  name: '贵州茅台',
  price: 1500,
  prevClose: 1480,
  pct: 1.35,
  chg: 20,
  spark: Array.from({ length: 48 }, (_, index) => 1480 + index),
  providerId: 'test:x',
  asOf: 1,
  fetchedAt: 1,
  stale: false,
};

/** 渲染。 */
function render(patch: Partial<Parameters<typeof DetailPanel>[0]> = {}) {
  const props: Record<string, unknown> = { t, locale: 'zh', colorScheme: 'cn', tabs: [], item, quote };
  if (Object.hasOwn(patch, 'item')) props['item'] = patch.item;
  if (Object.hasOwn(patch, 'quote')) props['quote'] = patch.quote;
  return mount(createElement(DetailPanel, { ...props, ...patch } as never));
}

describe('详情', () => {
  it('没有选中:空态', () => {
    const view = mount(createElement(DetailPanel, { t, locale: 'zh', colorScheme: 'cn', tabs: [] }));
    expect(view.text()).toContain(DICT_ZH['detail.empty']);
    view.unmount();
  });

  it('盘口:五档买卖,标注模拟', () => {
    const view = render();
    expect(view.text()).toContain('贵州茅台');
    expect(view.text()).toContain('600519');
    expect(view.text()).toContain('长期');
    expect(view.queryAll('[data-side="ask"]')).toHaveLength(5);
    expect(view.queryAll('[data-side="bid"]')).toHaveLength(5);
    expect(view.text()).toContain(DICT_ZH['detail.simulated']);
    view.unmount();
  });

  it('分时:48 点画一条 polyline;没有 spark 显示提示', async () => {
    const view = render();
    await flush(() => {
      view.queryAll('.dsh-invest-watchlist-detail-tab')[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view.query('svg polyline')).not.toBeNull();
    view.unmount();

    const empty = render({ quote: { ...quote, spark: [] } });
    await flush(() => {
      empty.queryAll('.dsh-invest-watchlist-detail-tab')[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(empty.text()).toContain(DICT_ZH['detail.noSpark']);
    empty.unmount();
  });

  it('日 K:派生 8 根;spark 不足时提示', async () => {
    const view = render();
    await flush(() => {
      view.queryAll('.dsh-invest-watchlist-detail-tab')[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view.queryAll('svg rect')).toHaveLength(8);
    view.unmount();
    const short = render({ quote: { ...quote, spark: [1, 2] } });
    await flush(() => {
      short.queryAll('.dsh-invest-watchlist-detail-tab')[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(short.text()).toContain(DICT_ZH['detail.noSpark']);
    short.unmount();
  });

  it('没有行情:盘口显示暂无行情', () => {
    const view = render({ quote: undefined });
    expect(view.text()).toContain(DICT_ZH['detail.noQuote']);
    view.unmount();
  });

  it('注入 tab 出现在末尾并可切换;render 抛错只坏自己', async () => {
    const tabs: WatchlistDetailTabContribution[] = [
      { id: 'alert:notes', title: '笔记', render: () => createElement('div', null, '插件内容') },
      { id: 'alert:boom', title: '炸弹', render: () => { throw new Error('boom'); } },
    ];
    const view = render({ tabs });
    expect(view.queryAll('.dsh-invest-watchlist-detail-tab')).toHaveLength(5);
    await flush(() => {
      view.queryAll('.dsh-invest-watchlist-detail-tab')[3]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view.text()).toContain('插件内容');
    await flush(() => {
      view.queryAll('.dsh-invest-watchlist-detail-tab')[4]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view.text()).toContain(DICT_ZH['error.unavailable']);
    view.unmount();
  });
});
