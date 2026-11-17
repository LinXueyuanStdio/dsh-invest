/**
 * 无头 controller 的数据/可见性：summary depth + 当前 tab、隐藏退订、恢复重取。
 */

import { describe, expect, test, vi } from 'vitest';
import type { DepthSnapshot, DetailResponse, DetailSection, NewsFeed, ProfileDocument } from '../../src/shared/detail.ts';
import type { DetailStream, DetailStreamQuery } from '../../src/client/detail-stream.ts';
import type { DetailApi, DetailClientQuery } from '../../src/client/detail-api.ts';
import { createInstrumentDetailController } from '../../src/client/instrument/controller.ts';
import { createSlotRegistry, createTemplateRegistry } from '../../src/client/instrument/registry.ts';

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
  const profile = vi.fn<DetailApi['profile']>(async () => ok('profile', { title: 'T', sections: [] } satisfies ProfileDocument));
  return { api: { depth, news, profile } satisfies DetailApi, depth, news, profile };
}

function fakeStream() {
  const active = new Map<DetailSection, () => void>();
  const subscribe = vi.fn((query: DetailStreamQuery, _onSnapshot: unknown, _onError?: unknown) => {
    const off = (): void => { active.delete(query.section); };
    active.set(query.section, off);
    return off;
  });
  const stream = {
    subscribe,
    onStatus: () => () => undefined,
    connected: true,
    dispose: () => undefined,
  } satisfies DetailStream;
  return { stream, subscribe, active };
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

function setup(options: { readonly now?: () => number } = {}) {
  const api = fakeApi();
  const stream = fakeStream();
  const templates = createTemplateRegistry({ warn: () => { /* 静音 */ }, features: [] });
  templates.register({
    id: 'default',
    title: 'Default',
    defaults: { tabs: ['core:depth', 'core:news', 'core:profile'] },
    render: () => null,
  });
  const slots = createSlotRegistry({ warn: () => { /* 静音 */ }, features: [] });
  let now = options.now ?? (() => 1_000);
  const controller = createInstrumentDetailController({
    id: 'detail:1',
    api: api.api,
    stream: stream.stream,
    locale: () => 'zh',
    templates,
    slots,
    now,
  });
  const chart = fakeChart();
  controller.attachChart(chart);
  return {
    controller, api, stream, chart,
    setNow: (next: () => number) => { now = next; },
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
