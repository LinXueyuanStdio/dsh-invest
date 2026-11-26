/**
 * 无头 controller 的数据/可见性：summary depth + 当前 tab、隐藏退订、恢复重取。
 */

import { describe, expect, test, vi } from 'vitest';
import type { DepthSnapshot, DetailResponse, DetailSection, NewsFeed, ProfileDocument } from '../../src/shared/detail.ts';
import type { DetailStream, DetailStreamQuery } from '../../src/client/detail-stream.ts';
import type { DetailApi, DetailClientQuery } from '../../src/client/detail-api.ts';
import type { MarketApi } from '../../src/shared/chart-contributions/types.ts';
import { createInstrumentDetailController } from '../../src/client/instrument/controller.ts';
import { createSlotRegistry, createTemplateRegistry } from '../../src/client/instrument/registry.ts';
import { createDetailPersistence } from '../../src/client/instrument/persistence.ts';
import type { InstrumentDetailPersistence, InstrumentDetailTarget } from '../../src/client/instrument/types.ts';

function ok<T>(section: DetailSection, data: T): DetailResponse<T> {
  return {
    ok: true,
    section,
    source: { id: 'test', label: { zh: '测试', en: 'Test' } },
    asOf: 1_700_000_000_000,
    fetchedAt: 1_700_000_000_500,
    data,
  };
}

function depthData(price = 100): DepthSnapshot {
  return { last: price, changePct: 1.5, bids: [], asks: [] };
}

function fakeApi() {
  const depth = vi.fn<DetailApi['depth']>(async () => ok('depth', depthData()));
  const news = vi.fn<DetailApi['news']>(async () => ok('news', { items: [] } satisfies NewsFeed));
  const announcements = vi.fn<DetailApi['announcements']>(async () => ok('announcements', { items: [] } satisfies NewsFeed));
  const profile = vi.fn<DetailApi['profile']>(async () => ok('profile', { title: 'T', sections: [] } satisfies ProfileDocument));
  return { api: { depth, news, announcements, profile } satisfies DetailApi, depth, news, announcements, profile };
}

function fakeStream() {
  const active = new Map<DetailSection, () => void>();
  const snapshots = new Map<DetailSection, (response: DetailResponse<unknown>) => void>();
  const subscribe = vi.fn((query: DetailStreamQuery, onSnapshot: (response: DetailResponse<unknown>) => void, _onError?: unknown) => {
    const off = (): void => { active.delete(query.section); snapshots.delete(query.section); };
    active.set(query.section, off);
    snapshots.set(query.section, onSnapshot);
    return off;
  });
  const stream = {
    subscribe,
    onStatus: () => () => undefined,
    connected: true,
    dispose: () => undefined,
  } satisfies DetailStream;
  return { stream, subscribe, active, snapshots };
}

function fakeChart() {
  return {
    getState: vi.fn(() => ({})),
    screenshot: vi.fn(() => null),
    getTimeframe: vi.fn(() => 'D'),
    setTimeframe: vi.fn(async () => undefined),
    resize: vi.fn(),
    setPaused: vi.fn(),
    openSettings: vi.fn(),
  };
}

interface SetupOptions {
  readonly now?: () => number;
  readonly indexTemplate?: boolean;
  readonly persistence?: InstrumentDetailPersistence;
  readonly persistKey?: string;
  readonly onBack?: () => void;
  readonly onSearch?: () => void;
  readonly onSelect?: (target: InstrumentDetailTarget) => void;
  readonly market?: MarketApi;
}

function setup(options: SetupOptions = {}) {
  const api = fakeApi();
  const stream = fakeStream();
  const templates = createTemplateRegistry({ warn: () => { /* 静音 */ }, features: [] });
  templates.register({
    id: 'default',
    title: 'Default',
    defaults: { tabs: ['core:depth', 'core:news', 'core:profile'] },
    render: () => null,
  });
  if (options.indexTemplate === true) {
    templates.register({
      id: 'index',
      title: 'Index',
      defaults: { tabs: ['core:news', 'core:profile'] },
      render: () => null,
    });
  }
  const slots = createSlotRegistry({ warn: () => { /* 静音 */ }, features: [] });
  slots.registerTab({ id: 'core:depth', core: true, title: '盘口', order: 10, render: () => null });
  slots.registerTab({ id: 'core:news', core: true, title: '资讯', order: 20, render: () => null });
  slots.registerTab({ id: 'core:profile', core: true, title: '简况', order: 30, render: () => null });
  let now = options.now ?? (() => 1_000);
  const controller = createInstrumentDetailController({
    id: 'detail:1',
    api: api.api,
    stream: stream.stream,
    locale: () => 'zh',
    templates,
    slots,
    now,
    ...(options.market === undefined ? {} : { market: options.market }),
    ...(options.persistence === undefined ? {} : { persistence: options.persistence }),
    ...(options.persistKey === undefined ? {} : { persistKey: options.persistKey }),
    ...(options.onBack === undefined ? {} : { onBack: options.onBack }),
    ...(options.onSearch === undefined ? {} : { onSearch: options.onSearch }),
    ...(options.onSelect === undefined ? {} : { onSelect: options.onSelect }),
  });
  const chart = fakeChart();
  controller.attachChart(chart);
  return {
    controller, api, stream, chart, templates, slots,
    setNow: (next: () => number) => { now = next; },
  };
}

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
  };
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('InstrumentDetailController: data + visibility', () => {
  test('setTarget + setVisible 取一次 summary depth，不取 news', async () => {
    const { controller, api } = setup();
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    controller.setVisible(true);
    await settle();
    expect(api.depth).toHaveBeenCalledTimes(1);
    expect(api.news).not.toHaveBeenCalled();
    const snapshot = controller.getSnapshot();
    expect(snapshot.template).toMatchObject({ id: 'default', status: 'ready' });
    expect(snapshot.sections.depth.status).toBe('ready');
    expect(snapshot.tab).toBe('core:depth');
  });

  test('setTab 到 core:news 才取 news；summary depth 的订阅仍在', async () => {
    const { controller, api, stream } = setup();
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    controller.setVisible(true);
    await settle();
    controller.setTab('core:news');
    await settle();
    expect(api.news).toHaveBeenCalledTimes(1);
    const sections = stream.subscribe.mock.calls.map(([query]) => (query as DetailStreamQuery).section);
    expect(new Set(sections)).toEqual(new Set(['depth', 'news']));
    expect(controller.getSnapshot().tab).toBe('core:news');
  });

  test('流帧更新第一页时保留已加载的更多资讯', async () => {
    const { controller, api, stream } = setup();
    const page1 = {
      items: [
        { id: 'a', title: 'A', source: 's', publishedAt: 1 },
        { id: 'b', title: 'B', source: 's', publishedAt: 2 },
      ],
      nextCursor: 'p2',
    } satisfies NewsFeed;
    const page2 = {
      items: [
        { id: 'c', title: 'C', source: 's', publishedAt: 3 },
        { id: 'd', title: 'D', source: 's', publishedAt: 4 },
      ],
    } satisfies NewsFeed;
    api.news.mockImplementation((async (query: DetailClientQuery) => (
      ok('news', query.cursor === 'p2' ? page2 : page1)
    )) as DetailApi['news']);
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    controller.setVisible(true);
    await settle();
    controller.setTab('core:news');
    await settle();
    expect((controller.getSnapshot().sections.news.data as NewsFeed).items).toHaveLength(2);

    await controller.loadMore();
    await settle();
    expect((controller.getSnapshot().sections.news.data as NewsFeed).items).toHaveLength(4);

    stream.snapshots.get('news')?.(ok('news', page1));
    await settle();
    const news = controller.getSnapshot().sections.news.data as NewsFeed;
    expect(news.items.map((item) => item.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(controller.getSnapshot().sections.news.nextCursor).toBeUndefined();
  });

  test('depth 返回 marketClosed 后不再轮询 summary depth', async () => {
    const { controller, api, stream } = setup();
    api.depth.mockImplementation((async () => ok('depth', { ...depthData(), marketClosed: true })) as DetailApi['depth']);
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    controller.setVisible(true);
    await settle();
    expect(api.depth).toHaveBeenCalledTimes(1);
    expect(stream.active.has('depth')).toBe(false);
    expect(controller.getSnapshot().sections.depth.status).toBe('ready');

    controller.setVisible(false);
    controller.setVisible(true);
    await settle();
    expect(api.depth).toHaveBeenCalledTimes(1);
  });

  test('有 mux 盘口端口时 depth 走 market，不再调 detail API', async () => {
    let emit: ((book: DepthSnapshot) => void) | undefined;
    const off = vi.fn();
    const book = vi.fn(((_query, onBook: (book: DepthSnapshot) => void) => {
      emit = onBook;
      return off;
    }) as NonNullable<MarketApi['book']>);
    const market: MarketApi = {
      bars: async () => [],
      symbols: async () => [],
      symbolInfo: async () => undefined,
      capabilities: async () => ({ enumerate: false, stream: true, symbolInfo: false }),
      subscribe: () => () => undefined,
      book,
    };
    const { controller, api } = setup({ market });
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    controller.setVisible(true);
    await settle();
    expect(book).toHaveBeenCalledTimes(1);
    expect(api.depth).not.toHaveBeenCalled();

    emit?.({ last: 123, bids: [], asks: [], asOf: 42 });
    await settle();
    expect(controller.getSnapshot().sections.depth).toMatchObject({
      status: 'ready',
      data: { last: 123 },
    });
  });

  test('market orderbook 明确 not-covered 时回退 detail depth，且不反复重试', async () => {
    let fail: ((code: string, message: string) => void) | undefined;
    const off = vi.fn();
    const book = vi.fn(((_query, _onBook: unknown, onError: (code: string, message: string) => void) => {
      fail = onError;
      return off;
    }) as NonNullable<MarketApi['book']>);
    const market: MarketApi = {
      bars: async () => [],
      symbols: async () => [],
      symbolInfo: async () => undefined,
      capabilities: async () => ({ enumerate: false, stream: true, symbolInfo: false }),
      subscribe: () => () => undefined,
      book,
    };
    const { controller, api, stream } = setup({ market });
    controller.setTarget({ instrumentId: 'eastmoney.sh.stock:600519' });
    controller.setVisible(true);
    await settle();
    expect(book).toHaveBeenCalledTimes(1);
    expect(api.depth).not.toHaveBeenCalled();

    fail?.('not-covered', '没有盘口源');
    await settle();
    expect(off).toHaveBeenCalledTimes(1);
    expect(api.depth).toHaveBeenCalledTimes(1);
    expect(stream.active.has('depth')).toBe(false);
    expect(controller.getSnapshot().sections.depth.status).toBe('ready');

    controller.setVisible(false);
    controller.setVisible(true);
    await settle();
    expect(book).toHaveBeenCalledTimes(1);
    expect(api.depth).toHaveBeenCalledTimes(1);
  });

  test('market 盘口休市后关闭 orderbook，不再重订阅', async () => {
    let emit: ((book: DepthSnapshot) => void) | undefined;
    const off = vi.fn();
    const book = vi.fn(((_query, onBook: (book: DepthSnapshot) => void) => {
      emit = onBook;
      return off;
    }) as NonNullable<MarketApi['book']>);
    const market: MarketApi = {
      bars: async () => [],
      symbols: async () => [],
      symbolInfo: async () => undefined,
      capabilities: async () => ({ enumerate: false, stream: true, symbolInfo: false }),
      subscribe: () => () => undefined,
      book,
    };
    const { controller, api } = setup({ market });
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    controller.setVisible(true);
    await settle();
    emit?.({ last: 123, bids: [], asks: [], marketClosed: true });
    await settle();
    expect(off).toHaveBeenCalledTimes(1);
    expect(api.depth).not.toHaveBeenCalled();

    controller.setVisible(false);
    controller.setVisible(true);
    await settle();
    expect(book).toHaveBeenCalledTimes(1);
  });

  test('隐藏：退订、暂停 chart、中止在飞请求', async () => {
    const { controller, api, stream, chart } = setup();
    let signal: AbortSignal | undefined;
    api.depth.mockImplementation(((query: DetailClientQuery) => {
      signal = query.signal;
      return new Promise<DetailResponse<DepthSnapshot>>(() => { /* 永不 resolve */ });
    }) as DetailApi['depth']);
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    controller.setVisible(true);
    await settle();
    expect(stream.active.size).toBeGreaterThan(0);
    controller.setVisible(false);
    expect(stream.active.size).toBe(0);
    expect(chart.setPaused).toHaveBeenLastCalledWith(true);
    expect(signal?.aborted).toBe(true);
  });

  test('恢复：按 TTL 重取 depth、resize、setPaused(false)', async () => {
    let nowMs = 1_000;
    const { controller, api, chart } = setup({ now: () => nowMs });
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    controller.setVisible(true);
    await settle();
    expect(api.depth).toHaveBeenCalledTimes(1);
    controller.setVisible(false);
    nowMs += 5_000;
    controller.setVisible(true);
    await settle();
    expect(api.depth).toHaveBeenCalledTimes(2);
    expect(chart.resize).toHaveBeenCalled();
    expect(chart.setPaused).toHaveBeenLastCalledWith(false);
  });

  test('换标的：清三段、旧请求中止、取新标的 depth', async () => {
    const { controller, api } = setup();
    let firstSignal: AbortSignal | undefined;
    api.depth.mockImplementationOnce(((query: DetailClientQuery) => {
      firstSignal = query.signal;
      return new Promise<DetailResponse<DepthSnapshot>>(() => { /* 永不 resolve */ });
    }) as DetailApi['depth']);
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    controller.setVisible(true);
    await settle();
    controller.setTarget({ instrumentId: 'binance:ETHUSDT' });
    await settle();
    expect(firstSignal?.aborted).toBe(true);
    expect(api.depth).toHaveBeenCalledTimes(2);
    expect(api.depth.mock.calls[1]?.[0]).toMatchObject({ ticker: 'ETHUSDT' });
    expect(controller.getSnapshot().target.instrumentId).toBe('binance:ETHUSDT');
  });

  test('dispose 幂等：退订、暂停、再调不抛', async () => {
    const { controller, stream, chart } = setup();
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    controller.setVisible(true);
    await settle();
    controller.dispose();
    controller.dispose();
    expect(stream.active.size).toBe(0);
    expect(chart.setPaused).toHaveBeenLastCalledWith(true);
  });

  test('快照在两次变更之间保持同一引用', async () => {
    const { controller } = setup();
    const first = controller.getSnapshot();
    expect(controller.getSnapshot()).toBe(first);
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    expect(controller.getSnapshot()).not.toBe(first);
  });
});


describe('InstrumentDetailController: templates + tabs', () => {
  test('default 模板的 core tab 按 order 排列', async () => {
    const { controller } = setup();
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    await settle();
    expect(controller.getSnapshot().tabs.map((one) => one.id)).toEqual(['core:depth', 'core:news', 'core:profile']);
  });

  test('index 模板默认没有盘口；切模板后回退到第一个 tab', async () => {
    const { controller } = setup({ indexTemplate: true });
    controller.setTarget({ instrumentId: 'tencent:000001' });
    await settle();
    expect(controller.getSnapshot().tab).toBe('core:depth');
    controller.setTemplate('index');
    await settle();
    expect(controller.getSnapshot().tabs.map((one) => one.id)).toEqual(['core:news', 'core:profile']);
    expect(controller.getSnapshot().tab).toBe('core:news');
  });

  test('插件 tab 按 templates 过滤，order 生效，注册后立即重算', async () => {
    const { controller, slots } = setup({ indexTemplate: true });
    controller.setTarget({ instrumentId: 'tencent:000001' });
    await settle();
    slots.registerTab({ id: 'demo:extra', title: 'Extra', order: 25, templates: ['index'], render: () => null });
    await settle();
    expect(controller.getSnapshot().tabs.map((one) => one.id)).not.toContain('demo:extra');
    controller.setTemplate('index');
    await settle();
    expect(controller.getSnapshot().tabs.map((one) => one.id)).toEqual(['core:news', 'demo:extra', 'core:profile']);
  });

  test('tab filter 可以隐藏核心 tab', async () => {
    const { controller, slots } = setup();
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    await settle();
    slots.registerTabFilter({ id: 'demo:hide-depth', hide: (tab) => tab.id === 'core:depth' });
    await settle();
    expect(controller.getSnapshot().tabs.map((one) => one.id)).toEqual(['core:news', 'core:profile']);
    expect(controller.getSnapshot().tab).not.toBe('core:depth');
  });

  test('when=false 的 tab 不出现', async () => {
    const { controller, slots } = setup();
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    await settle();
    slots.registerTab({ id: 'demo:cond', title: 'Cond', order: 5, when: () => false, render: () => null });
    await settle();
    expect(controller.getSnapshot().tabs.map((one) => one.id)).not.toContain('demo:cond');
  });

  test('setTab 未知 id 返回 false 且不改变状态', async () => {
    const { controller } = setup();
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    await settle();
    const before = controller.getSnapshot().tab;
    expect(controller.setTab('nope')).toBe(false);
    expect(controller.getSnapshot().tab).toBe(before);
  });

  test('tab 按 persistKey + template 记忆', async () => {
    const persistence = createDetailPersistence({ storage: memoryStorage() });
    const first = setup({ persistence, persistKey: 'test' });
    first.controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    await settle();
    expect(first.controller.setTab('core:news')).toBe(true);
    const second = setup({ persistence, persistKey: 'test' });
    second.controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    await settle();
    expect(second.controller.getSnapshot().tab).toBe('core:news');
  });
});


describe('InstrumentDetailController: header 与 loadMore', () => {
  test('pager 在 symbols 里回绕并通知 onSelect', async () => {
    const onSelect = vi.fn();
    const { controller } = setup({ onSelect });
    const symbols = [{ instrumentId: 'cn:1' }, { instrumentId: 'cn:2' }, { instrumentId: 'cn:3' }];
    controller.setTarget({ instrumentId: 'cn:1' }, symbols);
    await settle();
    controller.pager(-1);
    expect(controller.getSnapshot().target.instrumentId).toBe('cn:3');
    controller.pager(1);
    expect(controller.getSnapshot().target.instrumentId).toBe('cn:1');
    expect(onSelect).toHaveBeenCalled();
  });

  test('back/search 转发宿主回调', () => {
    const onBack = vi.fn();
    const onSearch = vi.fn();
    const { controller } = setup({ onBack, onSearch });
    controller.back();
    controller.search();
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  test('loadMore 用 nextCursor 拉下一页，不重复发', async () => {
    const { controller, api } = setup();
    controller.setTarget({ instrumentId: 'binance:BTCUSDT' });
    controller.setVisible(true);
    await settle();
    api.news.mockResolvedValueOnce(ok('news', { items: [], nextCursor: 'c1' } satisfies NewsFeed));
    controller.setTab('core:news');
    await settle();
    expect(controller.getSnapshot().sections.news.nextCursor).toBe('c1');
    api.news.mockResolvedValueOnce(ok('news', { items: [] } satisfies NewsFeed));
    await controller.loadMore();
    expect(api.news).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'c1' }));
    api.news.mockClear();
    await controller.loadMore();
    expect(api.news).not.toHaveBeenCalled();
  });
});
