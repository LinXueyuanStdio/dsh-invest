/**
 * 行情页：四态、各分区内容、双语与一键刷新。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { MarketSurface } from '../../src/client/components/market-surface.tsx';
import type { OpenInstrumentTarget } from '../../src/client/types.ts';
import { createLocaleSource, DICT_EN, DICT_ZH, type LocaleSource } from '../../src/client/i18n.ts';
import {
  createDatasetCacheClient,
  errorCacheMarker,
  type DatasetCache,
} from '../../src/client/dataset-cache.ts';
import type { LocaleFace } from '../../src/client/types.ts';
import { flush, mount, settle, type Mounted } from './helpers/kit.ts';

let mounted: Mounted | undefined;
let cache: DatasetCache | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  cache?.dispose();
  cache = undefined;
});

/** 一份不碰网络/存储的内存缓存；每个用例独立，避免跨用例串数据。 */
function freshCache(): DatasetCache {
  cache = createDatasetCacheClient({ storage: null, flushMs: 60_000 });
  return cache;
}

/** 挂载行情页；默认注入一份全新的内存缓存。 */
function mountSurface(
  data: InvestDataApi,
  options: {
    readonly localeSource?: LocaleSource;
    readonly cache?: DatasetCache;
    readonly now?: () => number;
    readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
  } = {},
): Mounted {
  return mount(createElement(MarketSurface, {
    data,
    localeSource: options.localeSource ?? createLocaleSource(),
    cache: options.cache ?? freshCache(),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.onOpenInstrument === undefined ? {} : { onOpenInstrument: options.onOpenInstrument }),
  }));
}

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
    mounted = mountSurface(silentData());
    expect(mounted.text()).toContain(DICT_EN['state.loading']);
    expect(mounted.text()).not.toContain(DICT_EN['state.empty']);
  });

  it('全部失败时每个分区都有可重试的失败说明', async () => {
    const fake = dataWith({}, true);
    mounted = mountSurface(fake.api);
    await settle();
    const text = mounted.text();
    expect(text).toContain(DICT_EN['state.error']);
    expect(text).toContain(DICT_EN['state.retry']);
    expect(fake.calls()).toBe(9);
  });

  it('空帧显示「暂无数据」，不是错误', async () => {
    mounted = mountSurface(dataWith({}).api);
    await settle();
    expect(mounted.text()).toContain(DICT_EN['state.empty']);
    expect(mounted.text()).not.toContain(DICT_EN['state.error']);
  });
});

describe('成交额（日频序列）', () => {
  it('按最新交易日 / 上一交易日标注，不再出现「今日累计 / 同一分钟」', async () => {
    mounted = mountSurface(dataWith().api);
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
    mounted = mountSurface(dataWith({ ...FRAMES, 'tencent:turnover': { points: [] } }).api);
    await settle();
    const card = mounted.queryAll('.dsh-invest-market-card').find((one) =>
      one.querySelector('.dsh-invest-market-card-title')?.textContent === DICT_EN['turnover.label']);
    expect(card).toBeDefined();
    expect(card?.textContent).toContain(DICT_EN['state.empty']);
    expect(card?.querySelector('.dsh-invest-market-turnover-amount')).toBeNull();
  });

  it('旧 provider 的载荷（没有 points）按空态画，不让整页崩', async () => {
    mounted = mountSurface(dataWith({
      ...FRAMES,
      'tencent:turnover': {
        todayAmount: 1_200_000_000_000,
        series: [{ date: '2026-11-18', amount: 1_200_000_000_000 }],
      },
    }).api);
    await settle();
    const card = mounted.queryAll('.dsh-invest-market-card').find((one) =>
      one.querySelector('.dsh-invest-market-card-title')?.textContent === DICT_EN['turnover.label']);
    expect(card?.textContent).toContain(DICT_EN['state.empty']);
  });

  it('只有一个交易日时不给涨跌幅，上一交易日用占位符', async () => {
    mounted = mountSurface(dataWith({
      ...FRAMES,
      'tencent:turnover': { points: [{ date: '2026-11-18', amount: 1_200_000_000_000 }] },
    }).api);
    await settle();
    const text = mounted.query('.dsh-invest-market-turnover')?.textContent ?? '';
    expect(text).toContain('—');
    expect(text).not.toContain('%');
  });
});

describe('数据渲染', () => {
  it('指数、全球、涨跌家数、成交额、排行、热点与资讯都画出来', async () => {
    mounted = mountSurface(dataWith().api);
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
    mounted = mountSurface(dataWith().api, { localeSource: source });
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
    mounted = mountSurface(fake.api);
    await settle();
    expect(fake.calls()).toBe(9);
    await flush(() => {
      (mounted!.query('button[aria-label="Refresh"]') as HTMLElement | null)?.click();
    });
    expect(fake.calls()).toBe(18);
  });
});

describe('缓存重开 / 休市 / 空 / 不可用', () => {
  it('打开一次后再打开：缓存帧立即画出，不再出现加载中', async () => {
    const shared = freshCache();
    const first = mountSurface(dataWith().api, { cache: shared });
    await settle();
    expect(first.text()).toContain('3,587.83');
    first.unmount();

    // 第二次用根本不会推帧的数据面：能画出来的只可能是缓存。
    mounted = mountSurface(silentData(), { cache: shared });
    const text = mounted.text();
    expect(text).toContain('3,587.83');
    expect(text).toContain(DICT_EN['state.cached']);
    expect(text).not.toContain(DICT_EN['state.loading']);
    expect(text).toContain(DICT_EN['status.trading']);
  });

  it('上次失败的分区重开时直接画失败 + 重试，不重新转圈', () => {
    const shared = freshCache();
    shared.save({
      dataset: 'tencent:index-quotes',
      data: errorCacheMarker('upstream-error', 'boom'),
      asOf: Date.now(),
    });
    mounted = mountSurface(silentData(), { cache: shared });
    const indices = mounted.queryAll('.dsh-invest-market-section')[1];
    expect(indices?.textContent).toContain(DICT_EN['state.error']);
    expect(indices?.textContent).toContain(DICT_EN['state.retry']);
    expect(indices?.querySelector('.dsh-invest-market-loading')).toBeNull();
  });

  it('休市时分区标「休市」并说明显示最近一次数据，数据仍然在', async () => {
    const indices = { ...(FRAMES['tencent:index-quotes'] as object), marketStatus: 'closed' };
    mounted = mountSurface(dataWith({ ...FRAMES, 'tencent:index-quotes': indices }).api);
    await settle();
    const text = mounted.text();
    expect(text).toContain(DICT_EN['state.closed']);
    expect(text).toContain(DICT_EN['state.closedHint']);
    expect(text).toContain('3,587.83');
    expect(text).not.toContain(DICT_EN['state.loading']);
  });

  it('空载荷给空态与解释，不给错误', async () => {
    mounted = mountSurface(dataWith({
      'sina:global': { quotes: [], unavailable: [] },
      'tencent:index-quotes': { marketStatus: 'trading', quotes: [], unavailable: [] },
      'eastmoney:breadth': { rising: 0, falling: 0, flat: 0 },
      'tencent:turnover': { points: [] },
      'eastmoney:trends': { series: [], unavailable: [] },
      'eastmoney:movers': { gainers: [], losers: [], netInflow: [], netOutflow: [], unavailable: [] },
      'eastmoney:hotspots': { industry: [], concept: [], unavailable: [] },
      'eastmoney:headlines': { items: [] },
      'eastmoney:flash': { items: [] },
    }).api);
    await settle();
    const text = mounted.text();
    expect(text).toContain(DICT_EN['state.empty']);
    expect(text).toContain(DICT_EN['state.emptyHint']);
    expect(text).not.toContain(DICT_EN['state.error']);
    // 指数分区本身也是空态，而不是四张「不可用」卡。
    const indices = mounted.queryAll('.dsh-invest-market-section')[1];
    expect(indices?.querySelector('.dsh-invest-market-empty')).not.toBeNull();
    expect(indices?.querySelector('.dsh-invest-market-index')).toBeNull();
  });

  it('标的缺一项时显示「不可用」，不画成 0', async () => {
    mounted = mountSurface(dataWith().api);
    await settle();
    expect(mounted.text()).toContain(DICT_EN['state.unavailable']);
  });

  it('资讯是两张卡，不是嵌套四张', async () => {
    mounted = mountSurface(dataWith().api);
    await settle();
    expect(mounted.queryAll('.dsh-invest-market-news-card')).toHaveLength(2);
  });

  it('缓存帧上有重试入口，点它重新订阅', async () => {
    const shared = freshCache();
    shared.save({
      dataset: 'tencent:index-quotes',
      data: FRAMES['tencent:index-quotes'],
      asOf: Date.now(),
    });
    let calls = 0;
    const data = {
      subscribe: () => { calls += 1; return () => {}; },
      refresh: () => {},
      peek: () => undefined,
      status: () => 'live',
    } as unknown as InvestDataApi;
    mounted = mountSurface(data, { cache: shared });
    expect(mounted.text()).toContain(DICT_EN['state.retry']);
    expect(calls).toBe(9);
    await flush(() => {
      (mounted!.query('.dsh-invest-market-chip.is-action') as HTMLElement | null)?.click();
    });
    // 分区级重试只重订阅这一条；头部的一键刷新才重订阅全部 9 条。
    expect(calls).toBe(10);
  });
});

describe('全球资产的当地休市', () => {
  /** 一条带当地时间的全球报价。 */
  function globalWith(marketTime: string): Record<string, unknown> {
    return {
      quotes: [{
        id: 'sse', price: 3_587.83, previousClose: 3_584.58,
        open: null, high: null, low: null, change: 3.25, changePct: 0.09, marketTime,
      }],
      unavailable: [],
    };
  }

  it('报价日期不是当地今天时标「休市」', async () => {
    const fixed = Date.parse('2026-11-18T12:00:00+08:00');
    mounted = mountSurface(
      dataWith({ ...FRAMES, 'sina:global': globalWith('2026-11-17 15:00:00') }).api,
      { now: () => fixed },
    );
    await settle();
    const global = mounted.query('.dsh-invest-market-global')?.textContent ?? '';
    expect(global).toContain(DICT_EN['state.closed']);
  });

  it('报价是当地今天时不标休市', async () => {
    const fixed = Date.parse('2026-11-18T12:00:00+08:00');
    mounted = mountSurface(
      dataWith({ ...FRAMES, 'sina:global': globalWith('2026-11-18 10:00:00') }).api,
      { now: () => fixed },
    );
    await settle();
    const first = mounted.query('.dsh-invest-market-global-item')?.textContent ?? '';
    expect(first).toContain('3,587.83');
    expect(first).not.toContain(DICT_EN['state.closed']);
    expect(first).not.toContain(DICT_EN['state.unavailable']);
  });
});


describe('按内容编排的版式', () => {
  it('六个分区：指数卡自己带分时，不再单独占一个分区', async () => {
    mounted = mountSurface(dataWith().api);
    await settle();
    const sections = mounted.queryAll('.dsh-invest-market-section');
    expect(sections).toHaveLength(6);
    expect(sections.map((one) => one.getAttribute('data-section')))
      .toEqual(['global', 'indices', 'pulse', 'movers', 'hotspots', 'news']);
    // 四张指数卡都在；只有拿到分时的那一张画出曲线。
    expect(mounted.queryAll('.dsh-invest-market-index')).toHaveLength(4);
    expect(mounted.queryAll('.dsh-invest-market-index-spark svg')).toHaveLength(1);
  });

  it('板块热点的行带宽高色带（幅度），榜单的行不带', async () => {
    mounted = mountSurface(dataWith().api);
    await settle();
    expect(mounted.queryAll('.dsh-invest-market-hotspots .dsh-invest-market-heat-bar').length).toBeGreaterThan(0);
    expect(mounted.queryAll('.dsh-invest-market-movers .dsh-invest-market-heat-bar')).toHaveLength(0);
  });

  it('资金榜的主值跟着资金方向走色，不当成当天涨跌', async () => {
    const movers = {
      ...(FRAMES['eastmoney:movers'] as Record<string, unknown>),
      netInflow: [{ ticker: '600000', name: '浦发银行', price: 9.9, changePct: -3.2, netInflow: 320_000_000 }],
    };
    mounted = mountSurface(dataWith({ ...FRAMES, 'eastmoney:movers': movers }).api);
    await settle();
    const card = mounted.queryAll('.dsh-invest-market-card')
      .find((one) => one.getAttribute('data-module') === 'netInflow');
    const primary = card?.querySelector('.dsh-invest-market-primary');
    expect(primary?.textContent).toContain('320.00M');
    // 净流入 → 涨色（红），即便这只股票当天下跌。
    expect(primary?.classList.contains('is-up')).toBe(true);
    // 当天涨跌落在次要值上，自己带跌色。
    const secondary = card?.querySelector('.dsh-invest-market-secondary');
    expect(secondary?.textContent).toContain('-3.20%');
    expect(secondary?.classList.contains('is-down')).toBe(true);
  });

  it('要闻第一条带摘要，其余与快讯都收成单行', async () => {
    mounted = mountSurface(dataWith({
      ...FRAMES,
      'eastmoney:headlines': {
        items: [
          { id: '1', title: '头条一', time: '2026-11-18 19:00:00', summary: '头条摘要' },
          { id: '2', title: '头条二', time: '2026-11-18 18:59:00', summary: '第二条摘要' },
        ],
      },
      'eastmoney:flash': {
        items: [{ id: '3', title: '快讯一', time: '2026-11-18 19:01:00', summary: '快讯摘要' }],
      },
    }).api);
    await settle();
    const headlines = mounted.queryAll('.dsh-invest-market-news-card')
      .find((one) => one.getAttribute('data-module') === 'headlines');
    expect(headlines?.textContent).toContain('头条摘要');
    expect(headlines?.textContent).not.toContain('第二条摘要');
    const flash = mounted.queryAll('.dsh-invest-market-news-card')
      .find((one) => one.getAttribute('data-module') === 'flash');
    expect(flash?.textContent).toContain('快讯一');
    expect(flash?.textContent).not.toContain('快讯摘要');
  });
});

describe('打开标的详情', () => {
  it('点全球资产打开 quote-only 详情', async () => {
    const open = vi.fn();
    mounted = mountSurface(dataWith().api, { onOpenInstrument: open });
    await settle();
    const item = mounted.query('.dsh-invest-market-global-item.is-clickable') as HTMLElement | null;
    expect(item).not.toBeNull();
    await flush(() => { item?.click(); });
    expect(open).toHaveBeenCalledWith(expect.objectContaining({
      instrumentId: 'sina-global:hangSeng',
      template: 'market:quote',
      name: 'Hang Seng',
    }));
  });

  it('点板块热点打开 board 模板', async () => {
    const open = vi.fn();
    mounted = mountSurface(dataWith().api, { onOpenInstrument: open });
    await settle();
    const row = mounted.query('.dsh-invest-market-hotspots .dsh-invest-market-row.is-clickable') as HTMLElement | null;
    expect(row).not.toBeNull();
    await flush(() => { row?.click(); });
    expect(open).toHaveBeenCalledWith(expect.objectContaining({
      instrumentId: 'eastmoney.board:BK0475',
      template: 'market:board',
      assetClass: 'index',
    }));
  });

  it('点指数卡打开指数模板，带名称与报价', async () => {
    const open = vi.fn();
    mounted = mountSurface(dataWith().api, { onOpenInstrument: open });
    await settle();
    const card = mounted.query('.dsh-invest-market-index.is-clickable') as HTMLElement | null;
    expect(card).not.toBeNull();
    await flush(() => { card?.click(); });
    expect(open).toHaveBeenCalledWith(expect.objectContaining({
      instrumentId: 'eastmoney.index:000001',
      template: 'index',
      assetClass: 'index',
      name: 'SSE Composite',
      price: 3587.83,
      changePct: 0.09,
    }));
  });

  it('点个股榜行打开个股模板；指数行不抢个股的点击', async () => {
    const open = vi.fn();
    mounted = mountSurface(dataWith().api, { onOpenInstrument: open });
    await settle();
    const rows = mounted.queryAll('.dsh-invest-market-movers .dsh-invest-market-row.is-clickable');
    expect(rows.length).toBeGreaterThan(0);
    await flush(() => { (rows[0] as HTMLElement | undefined)?.click(); });
    expect(open).toHaveBeenCalledWith(expect.objectContaining({
      instrumentId: 'tencent:600519',
      template: 'stock',
      name: '贵州茅台',
      price: 1500,
    }));
  });

  it('没有详情能力时卡片与行不可点', async () => {
    mounted = mountSurface(dataWith().api);
    await settle();
    expect(mounted.query('.dsh-invest-market-index.is-clickable')).toBeNull();
    expect(mounted.query('.dsh-invest-market-movers .dsh-invest-market-row.is-clickable')).toBeNull();
  });
});
