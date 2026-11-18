/**
 * 行情页：四态、各分区内容、双语与一键刷新。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { MarketSurface } from '../../src/client/components/market-surface.tsx';
import { createLocaleSource, DICT_EN, DICT_ZH } from '../../src/client/i18n.ts';
import type { LocaleFace } from '../../src/client/types.ts';
import { flush, mount, settle, type Mounted } from './helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** 默认全部成功的 fixture。 */
const FRAMES: Record<string, unknown> = {
  'sina:global': {
    quotes: [{
      id: 'hangSeng', price: 23294.75, previousClose: 23508.17,
      open: null, high: null, low: null, change: -213.42, changePct: -0.91,
    }],
    unavailable: ['sse', 'nasdaq', 'kospi', 'nikkei', 'brent', 'newYorkGold'],
  },
  'tencent:index-quotes': {
    marketStatus: 'trading',
    quotes: [{
      id: 'sse', ticker: 'sh000001', price: 3587.83, previousClose: 3584.58,
      open: 3596.55, high: 3597, low: 3560.44, change: 3.25, changePct: 0.09,
      amount: 650231688071, marketTime: '2026-11-18 15:00:00',
    }],
    unavailable: ['szse', 'chinext', 'star50'],
  },
  'eastmoney:breadth': { rising: 2000, falling: 1500, flat: 100 },
  'tencent:turnover': {
    points: [
      { date: '2026-11-17', amount: 1_000_000_000_000 },
      { date: '2026-11-18', amount: 1_200_000_000_000 },
    ],
  },
  'eastmoney:trends': {
    series: [{
      id: 'sse', previousClose: 3584.58,
      points: [
        { time: '2026-11-18 09:30', price: 3596.55, averagePrice: 3596.49 },
        { time: '2026-11-18 09:31', price: 3582.44, averagePrice: 3587.468 },
      ],
    }],
    unavailable: ['szse', 'chinext', 'star50'],
  },
  'eastmoney:movers': {
    gainers: [{ ticker: '600519', name: '贵州茅台', price: 1500, changePct: 3.5 }],
    losers: [],
    netInflow: [{ ticker: '300750', name: '宁德时代', price: 210, changePct: 1, netInflow: 500_000_000 }],
    netOutflow: [],
    unavailable: [],
  },
  'eastmoney:hotspots': {
    industry: [{ code: 'BK0475', name: '银行', changePct: 2.4 }],
    concept: [],
    unavailable: [],
  },
  'eastmoney:headlines': {
    items: [{ id: '1', title: '标题一', time: '2026-11-18 19:00:00', summary: '摘要一' }],
  },
  'eastmoney:flash': {
    items: [{ id: '2', title: '快讯一', time: '2026-11-18 19:01:00', summary: '' }],
  },
};

/** 一个按 id 同步推一帧的数据面。 */
function dataWith(frames: Record<string, unknown> = FRAMES, failAll = false) {
  let calls = 0;
  const api = {
    subscribe(_id: string, _params: unknown, onData: (frame: unknown) => void, onError?: (error: unknown) => void, onStatus?: (status: string) => void) {
      calls += 1;
      onStatus?.('live');
      if (failAll) {
        onError?.({ code: 'upstream-error', message: 'boom' });
        return () => {};
      }
      const value = frames[_id];
      onData({ data: value === undefined ? null : value, asOf: Date.now() });
      return () => {};
    },
    refresh: vi.fn(),
    peek: () => undefined,
    status: () => 'live',
  } as unknown as InvestDataApi;
  return { api, calls: () => calls };
}

/** 一个永不推帧的数据面。 */
function silentData(): InvestDataApi {
  return {
    subscribe: () => () => {},
    refresh: vi.fn(),
    peek: () => undefined,
    status: () => 'live',
  } as unknown as InvestDataApi;
}

/** 中文语言面。 */
function zhFace(): LocaleFace {
  return {
    register: () => () => undefined,
    bind: () => (key: string) => (DICT_ZH as Record<string, string>)[key] ?? key,
    getSnapshot: () => ({ active: 'zh' }),
    subscribe: () => () => undefined,
  };
}

describe('加载 / 错误 / 空', () => {
  it('没有帧时每个分区都显示可断言的加载文本', () => {
    mounted = mount(createElement(MarketSurface, { data: silentData(), localeSource: createLocaleSource() }));
    expect(mounted.text()).toContain(DICT_EN['state.loading']);
    expect(mounted.text()).not.toContain(DICT_EN['state.empty']);
  });

  it('全部失败时每个分区都有可重试的失败说明', async () => {
    const fake = dataWith({}, true);
    mounted = mount(createElement(MarketSurface, { data: fake.api, localeSource: createLocaleSource() }));
    await settle();
    const text = mounted.text();
    expect(text).toContain(DICT_EN['state.error']);
    expect(text).toContain(DICT_EN['state.retry']);
    expect(fake.calls()).toBe(9);
  });

  it('空帧显示「暂无数据」，不是错误', async () => {
    mounted = mount(createElement(MarketSurface, { data: dataWith({}).api, localeSource: createLocaleSource() }));
    await settle();
    expect(mounted.text()).toContain(DICT_EN['state.empty']);
    expect(mounted.text()).not.toContain(DICT_EN['state.error']);
  });
});

describe('成交额（日频序列）', () => {
  it('按最新交易日 / 上一交易日标注，不再出现「今日累计 / 同一分钟」', async () => {
    mounted = mount(createElement(MarketSurface, { data: dataWith().api, localeSource: createLocaleSource() }));
    await settle();
    const turnover = mounted.query('.dsh-invest-market-turnover');
    expect(turnover).not.toBeNull();
    const text = turnover?.textContent ?? '';
    expect(text).toContain(DICT_EN['turnover.latestDay'].replace('{date}', '2026-11-18'));
    expect(text).toContain(DICT_EN['turnover.previousDay']);
    expect(text).toContain(DICT_EN['turnover.caveat']);
    expect(text).not.toContain('same minute');
    expect(text).not.toContain('Today');
    // 涨跌幅由最后两个交易日算，不再依赖 provider 的兼容字段。
    expect(text).toContain('+20.00%');
  });

  it('空序列画空态，不是编造的 0.00', async () => {
    mounted = mount(createElement(MarketSurface, {
      data: dataWith({ ...FRAMES, 'tencent:turnover': { points: [] } }).api,
      localeSource: createLocaleSource(),
    }));
    await settle();
    const card = mounted.queryAll('.dsh-invest-market-card').find((one) =>
      one.querySelector('.dsh-invest-market-card-title')?.textContent === DICT_EN['turnover.label']);
    expect(card).toBeDefined();
    expect(card?.textContent).toContain(DICT_EN['state.empty']);
    expect(card?.querySelector('.dsh-invest-market-turnover-amount')).toBeNull();
  });

  it('旧 provider 的载荷（没有 points）按空态画，不让整页崩', async () => {
    mounted = mount(createElement(MarketSurface, {
      data: dataWith({
        ...FRAMES,
        'tencent:turnover': {
          todayAmount: 1_200_000_000_000,
          series: [{ date: '2026-11-18', amount: 1_200_000_000_000 }],
        },
      }).api,
      localeSource: createLocaleSource(),
    }));
    await settle();
    const card = mounted.queryAll('.dsh-invest-market-card').find((one) =>
      one.querySelector('.dsh-invest-market-card-title')?.textContent === DICT_EN['turnover.label']);
    expect(card?.textContent).toContain(DICT_EN['state.empty']);
  });

  it('只有一个交易日时不给涨跌幅，上一交易日用占位符', async () => {
    mounted = mount(createElement(MarketSurface, {
      data: dataWith({
        ...FRAMES,
        'tencent:turnover': { points: [{ date: '2026-11-18', amount: 1_200_000_000_000 }] },
      }).api,
      localeSource: createLocaleSource(),
    }));
    await settle();
    const text = mounted.query('.dsh-invest-market-turnover')?.textContent ?? '';
    expect(text).toContain('—');
    expect(text).not.toContain('%');
  });
});

describe('数据渲染', () => {
  it('指数、全球、涨跌家数、成交额、排行、热点与资讯都画出来', async () => {
    mounted = mount(createElement(MarketSurface, { data: dataWith().api, localeSource: createLocaleSource() }));
    await settle();
    const text = mounted.text();
    expect(text).toContain(DICT_EN['page.title']);
    expect(text).toContain(DICT_EN['status.trading']);
    expect(text).toContain('Hang Seng');
    expect(text).toContain('23,294.75');
    expect(text).toContain('-0.91%');
    expect(text).toContain('3,587.83');
    expect(text).toContain('+0.09%');
    expect(text).toContain('2,000');
    expect(text).toContain('1.20T');
    expect(text).toContain('贵州茅台');
    expect(text).toContain('银行');
    expect(text).toContain('标题一');
    expect(text).toContain('快讯一');
  });

  it('语言面到达后切到中文', async () => {
    const source = createLocaleSource();
    mounted = mount(createElement(MarketSurface, { data: dataWith().api, localeSource: source }));
    await settle();
    expect(mounted.text()).toContain('Market');
    await flush(() => { source.set(zhFace()); });
    const text = mounted.text();
    expect(text).toContain('行情');
    expect(text).toContain('涨幅榜');
    expect(text).not.toContain('Gainers');
  });

  it('一键刷新重新订阅全部 9 条 dataset', async () => {
    const fake = dataWith();
    mounted = mount(createElement(MarketSurface, { data: fake.api, localeSource: createLocaleSource() }));
    await settle();
    expect(fake.calls()).toBe(9);
    await flush(() => {
      (mounted!.query('button[aria-label="Refresh"]') as HTMLElement | null)?.click();
    });
    expect(fake.calls()).toBe(18);
  });
});
