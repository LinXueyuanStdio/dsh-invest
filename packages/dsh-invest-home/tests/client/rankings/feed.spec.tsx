import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { useRankingFeed, type RankingFeed } from '../../../src/client/rankings/feed.ts';
import type { RankingEntry } from '../../../src/client/rankings/types.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;
let latest: RankingFeed | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  latest = undefined;
  vi.useRealTimers();
});

const ENTRY: RankingEntry = {
  id: 'demo:rows',
  scene: 'home:ranking:demo.rows',
  label: { zh: '榜', en: 'Board' },
  category: 'a-share',
  params: { limit: 100 },
  itemsPath: 'items',
  row: { idPath: 'id', namePath: 'name' },
  columns: [{ key: 'c', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent' }],
};

interface Fake {
  readonly api: InvestDataApi;
  readonly subscribe: ReturnType<typeof vi.fn>;
  readonly sceneSubscribe: ReturnType<typeof vi.fn>;
  readonly off: ReturnType<typeof vi.fn>;
  emit(data: unknown, source?: string): void;
  fail(error: unknown): void;
  status(value: 'live' | 'retrying' | 'down'): void;
}

function makeData(): Fake {
  let onData: Parameters<InvestDataApi['scene']['subscribe']>[2] | undefined;
  let onError: ((error: unknown) => void) | undefined;
  let onStatus: ((value: 'live' | 'retrying' | 'down') => void) | undefined;
  const off = vi.fn();
  const wire = () => vi.fn((
    _dataset: string,
    _params: unknown,
    next: (event: { data: unknown; asOf: number }) => void,
    failure?: (error: unknown) => void,
    status?: (value: string) => void,
  ) => {
    onData = next;
    onError = failure;
    onStatus = status as typeof onStatus;
    status?.('live');
    return off;
  });
  const subscribe = wire();
  const sceneSubscribe = wire();
  return {
    api: {
      subscribe: subscribe as unknown as InvestDataApi['subscribe'],
      refresh: vi.fn(),
      peek: vi.fn(),
      scene: {
        subscribe: sceneSubscribe as unknown as InvestDataApi['subscribe'],
        refresh: vi.fn(),
        peek: vi.fn(),
      },
      status: () => 'live' as const,
    },
    subscribe,
    sceneSubscribe,
    off,
    emit(data, source) { onData?.({ data, asOf: 1, ...(source ? { source } : {}) }); },
    fail(error) { onError?.(error); },
    status(value) { onStatus?.(value); },
  };
}

function Probe(props: { data: InvestDataApi; entry?: RankingEntry; active: boolean }): ReactElement {
  const feed = useRankingFeed({
    data: props.data,
    entry: props.entry ?? ENTRY,
    active: props.active,
  });
  latest = feed;
  return createElement('span', { 'data-status': feed.state.status }, String(feed.rows.length));
}

describe('榜单数据 hook', () => {
  it('忽略坏缓存，实时坏帧可重试，保留上一帧及来源，真空榜能清空', async () => {
    const fake = makeData();
    const entry = { ...ENTRY, id: 'sina:convertible-gainers', category: 'convertible',
      itemsPath: 'rows', row: { idPath: 'code', namePath: 'name' } };
    const bad = { rows: [{ ticker: '113050' }, { code: 123001 }, { code: 'invalid' }] };
    vi.mocked(fake.api.scene.peek).mockReturnValue({ asOf: 1, data: bad });
    mounted = mount(createElement(Probe, { data: fake.api, entry, active: true }));
    expect(latest?.state.status).toBe('loading');
    await flush(() => fake.emit(bad));
    expect(latest?.state).toMatchObject({ status: 'error', code: 'invalid-payload' });
    await flush(() => latest!.retry());
    expect(fake.api.scene.refresh).toHaveBeenCalledOnce();
    await flush(() => {
      fake.emit({ rows: [...bad.rows, { code: '113050', name: '南银转债' }] }, 'sina:convertibles');
      fake.emit(bad, 'eastmoney:convertible-quotes');
    });
    expect(latest?.state).toMatchObject({ status: 'ready', stale: true, source: 'sina:convertibles' });
    expect(latest?.rows.map(row => row.name)).toEqual(['南银转债']);
    await flush(() => fake.emit({ rows: [] }, 'eastmoney:convertible-quotes'));
    expect(latest?.state).toEqual({ status: 'empty', source: 'eastmoney:convertible-quotes' });
    expect(latest?.rows).toHaveLength(0);
  });

  it('实时首帧解析失败后，迟到的空快照不能覆盖错误提示', async () => {
    const fake = makeData();
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    fake.api.ready = () => ready;
    mounted = mount(createElement(Probe, { data: fake.api, active: true }));
    await flush(() => fake.emit({ items: [{}] }));
    vi.mocked(fake.api.scene.peek).mockReturnValue({ asOf: 1, data: { items: [] } });
    await flush(release);
    expect(latest?.state).toMatchObject({ status: 'error', code: 'invalid-payload' });
  });

  it('自定义榜区分归一化异常与主动过滤，支持嵌套字段和数字标识', async () => {
    const fake = makeData();
    const entry: RankingEntry = { ...ENTRY, itemsPath: 'group.items', row: { idPath: 'key.id', namePath: 'name' },
      normalize(row) {
        if (row.broken) throw new Error('bad row');
        return row.hidden ? undefined : row;
      } };
    mounted = mount(createElement(Probe, { data: fake.api, entry, active: true }));
    for (const frame of [{}, { group: { items: [{}] } }, { group: { items: [{ broken: true }] } }]) {
      await flush(() => fake.emit(frame));
      expect(latest?.state).toMatchObject({ status: 'error', code: 'invalid-payload' });
    }
    await flush(() => fake.emit({ group: { items: [{ hidden: true }] } }));
    expect(latest?.state.status).toBe('empty');
    await flush(() => fake.emit({ group: { items: [{ key: { id: 0 } }] } }));
    expect(latest?.state.status).toBe('ready');
  });

  it('保留空榜的真实来源，缺凭据时清空旧行，补好后原订阅恢复', async () => {
    const fake = makeData();
    mounted = mount(createElement(Probe, { data: fake.api, active: true }));
    expect(latest?.target?.id).toBe(fake.sceneSubscribe.mock.calls[0]?.[0]);
    expect(latest?.target?.params).toEqual(fake.sceneSubscribe.mock.calls[0]?.[1]);
    await flush(() => fake.emit({ items: [] }, 'sina:empty'));
    expect(latest?.state).toMatchObject({ status: 'empty', source: 'sina:empty' });
    const data = { items: [{ id: 'a', name: 'A', changePct: 1 }] };
    await flush(() => fake.emit(data, 'sina:list'));
    await flush(() => fake.fail({ code: 'unconfigured' }));
    expect(latest?.state).toMatchObject({ status: 'error', code: 'unconfigured' });
    expect(latest?.rows).toHaveLength(0);
    await flush(() => fake.emit(data, 'ths:list'));
    expect(latest?.state).toMatchObject({ status: 'ready', source: 'ths:list' });
    expect(fake.sceneSubscribe).toHaveBeenCalledTimes(1);
  });

  it('读缓存补行后没有首帧也不丢数据，实时空榜不会被迟到的快照填入旧行', async () => {
    vi.useFakeTimers();
    const fake = makeData();
    const delayed = () => {
      let release!: () => void;
      const ready = new Promise<void>(resolve => { release = resolve; });
      fake.api.ready = () => ready;
      vi.mocked(fake.api.scene.peek).mockReturnValue(undefined);
      return () => {
        vi.mocked(fake.api.scene.peek).mockReturnValue({
          asOf: 9, stale: true, source: 'demo:first', data: { items: [{ id: 'a', name: 'A', changePct: 1 }] },
        });
        release();
      };
    };
    const release = delayed();
    mounted = mount(createElement(Probe, { data: fake.api, active: true }));
    await flush(release);
    await flush(() => { vi.advanceTimersByTime(10_100); });
    expect(latest?.state).toMatchObject({ status: 'ready', stale: true, asOf: 9, cached: true, source: 'demo:first' });
    expect(latest?.rows).toHaveLength(1);
    await flush(() => fake.emit({ items: [{ id: 'b', name: 'B', changePct: 2 }] }, 'demo:second'));
    expect(latest?.state).toMatchObject({ status: 'ready', source: 'demo:second' });
    expect(latest?.state).not.toHaveProperty('cached');
    const late = delayed();
    mounted.rerender(createElement(Probe, { data: fake.api, active: true, entry: { ...ENTRY, params: { limit: 20 } } }));
    await flush(() => fake.emit({ items: [] }));
    await flush(late);
    expect(latest?.state.status).toBe('empty');
    expect(latest?.rows).toHaveLength(0);
  });

  it('快照缺少榜单字段时继续加载，推送和断线同轮到达保留可用内容', async () => {
    const fake = makeData();
    vi.mocked(fake.api.scene.peek).mockReturnValue({ asOf: 1, stale: true, data: { legacy: [] } });
    mounted = mount(createElement(Probe, { data: fake.api, active: true }));
    expect(latest?.state.status).toBe('loading');
    await flush(() => {
      fake.emit({ items: [{ id: 'a', name: 'A', changePct: 1 }] });
      fake.status('down');
    });
    expect(latest?.state).toMatchObject({ status: 'ready', stale: true });
    expect(latest?.rows).toHaveLength(1);
  });

  it('active 保持订阅；非 active 不订阅', async () => {
    const fake = makeData();
    mounted = mount(createElement(Probe, { data: fake.api, active: true }));
    await flush(() => { fake.emit({ items: [] }); });
    expect(fake.sceneSubscribe).toHaveBeenCalledTimes(1);
    expect(fake.off).not.toHaveBeenCalled();
    expect(latest?.state.status).toBe('empty');

    const next = makeData();
    mounted.rerender(createElement(Probe, { data: next.api, active: false }));
    expect(next.subscribe).not.toHaveBeenCalled();
  });

  it('控制 dataset 缺帧时按共享目录的 scene 订阅，不退回主导出 dataset', async () => {
    const fake = makeData();
    const entry: RankingEntry = {
      ...ENTRY,
      id: 'eastmoney:a-share-losers',
      itemsPath: 'losers',
    };
    mounted = mount(createElement(Probe, { data: fake.api, entry, active: true }));
    await flush();
    expect(fake.subscribe).not.toHaveBeenCalled();
    expect(fake.sceneSubscribe).toHaveBeenCalledTimes(1);
    expect(fake.sceneSubscribe.mock.calls[0]?.[0]).toBe('home:ranking:eastmoney.a-share-losers');
    expect(fake.sceneSubscribe.mock.calls[0]?.[1]).toEqual({ limit: 100 });
  });

  it('载荷点名 unavailable 时给可重试的 unavailable，不是 empty', async () => {
    const fake = makeData();
    const entry: RankingEntry = {
      ...ENTRY,
      itemsPath: 'industry',
      unavailablePath: 'unavailable',
      section: 'industry',
    };
    mounted = mount(createElement(Probe, { data: fake.api, entry, active: true }));
    await flush(() => { fake.emit({ industry: [], unavailable: ['industry'] }); });
    expect(latest?.state.status).toBe('unavailable');
  });

  it('错误后 retry 重新订阅', async () => {
    const fake = makeData();
    mounted = mount(createElement(Probe, { data: fake.api, active: true }));
    await flush(() => { fake.fail(Object.assign(new Error('上游限速'), { code: 'rate-limited' })); });
    expect(latest?.state).toMatchObject({ status: 'error', code: 'rate-limited' });
    await flush(() => { latest?.retry(); });
    expect(fake.api.scene.refresh).toHaveBeenCalledTimes(1);
    expect(fake.sceneSubscribe).toHaveBeenCalledTimes(1);
  });

  it('文档隐藏时不订阅，恢复可见后才订阅', async () => {
    let visibility: DocumentVisibilityState = 'hidden';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
    const fake = makeData();
    mounted = mount(createElement(Probe, { data: fake.api, active: true }));
    await flush();
    expect(fake.subscribe).not.toHaveBeenCalled();
    visibility = 'visible';
    await flush(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(fake.sceneSubscribe).toHaveBeenCalledTimes(1);
  });

  it('store 里已有帧时 peek 直接种子，不等订阅', async () => {
    const fake = makeData();
    fake.api.scene.peek = vi.fn(() => ({
      data: { items: [{ id: 'seed', name: 'Seed', changePct: 1 }] },
      asOf: 1,
    })) as unknown as InvestDataApi['peek'];
    mounted = mount(createElement(Probe, { data: fake.api, active: true }));
    await flush();
    expect(latest?.state.status).toBe('ready');
    expect(latest?.rows).toHaveLength(1);
  });

  it('retrying/down 保留已有行并标 stale', async () => {
    const fake = makeData();
    mounted = mount(createElement(Probe, { data: fake.api, active: true }));
    await flush(() => { fake.emit({ items: [{ id: 'a', name: 'A', changePct: 1 }] }); });
    await flush(() => { fake.status('retrying'); });
    expect(latest?.state).toMatchObject({ status: 'ready', stale: true });
    expect(latest?.rows).toHaveLength(1);
  });
});
