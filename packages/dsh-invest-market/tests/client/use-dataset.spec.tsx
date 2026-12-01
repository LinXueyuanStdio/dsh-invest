/**
 * dataset hook：订阅/退订、四态、重试与旧帧。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { useDataset } from '../../src/client/use-dataset.ts';
import { MarketVisibilityContext } from '../../src/client/visibility.ts';
import {
  createDatasetCacheClient,
  emptyCacheMarker,
  errorCacheMarker,
  MARKET_CACHE_MARKER_KEY,
  type DatasetCache,
} from '../../src/client/dataset-cache.ts';
import { flush, mount, settle, type Mounted } from './helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

interface Frame {
  data: unknown;
  asOf: number;
  stale?: true;
}

/** 一个可手动推帧的数据面替身。 */
function fakeData(seed?: Frame) {
  let handlers: {
    onData?: (frame: Frame) => void;
    onError?: (error: unknown) => void;
    onStatus?: (status: string) => void;
  } = {};
  let closed = 0;
  const recorder = () => vi.fn((
    _id: string,
    _params: unknown,
    onData: (frame: Frame) => void,
    onError?: (error: unknown) => void,
    onStatus?: (status: string) => void,
  ) => {
    handlers = { onData, ...(onError === undefined ? {} : { onError }), ...(onStatus === undefined ? {} : { onStatus }) };
    onStatus?.('live');
    return () => {
      closed += 1;
      handlers = {};
    };
  });
  const subscribe = recorder();
  const subscribeScene = recorder();
  const peekScene = vi.fn(() => seed as never);
  const api: InvestDataApi = {
    subscribe: subscribe as unknown as InvestDataApi['subscribe'],
    refresh: vi.fn(),
    peek: vi.fn(() => seed as never),
    status: () => 'live',
    scene: {
      subscribe: subscribeScene as unknown as InvestDataApi['subscribe'],
      refresh: vi.fn(),
      peek: peekScene,
    },
  };
  return {
    api,
    subscribe,
    subscribeScene,
    peekScene,
    closed: () => closed,
    emit: (frame: Frame) => { handlers.onData?.(frame); },
    fail: (error: unknown) => { handlers.onError?.(error); },
    status: (status: string) => { handlers.onStatus?.(status); },
  };
}

/** 内存缓存（不碰网络/存储），用来钉缓存路径。 */
function memoryCache(): DatasetCache {
  return createDatasetCacheClient({ storage: null, flushMs: 60_000 });
}

/** 探针：把 hook 的四态、缓存/旧值标记与重试按钮画出来。 */
function Probe(props: { data: InvestDataApi; nonce?: number; cache?: DatasetCache }) {
  const state = useDataset<{ n: number }>(props.data, 'demo:one', undefined, props.nonce ?? 0, props.cache);
  return createElement('div', null,
    createElement('span', { 'data-testid': 'status' }, state.status),
    state.status === 'ready'
      ? createElement('span', { 'data-testid': 'value' }, String(state.value.n))
      : null,
    state.status === 'ready'
      ? createElement('span', { 'data-testid': 'flags' }, `${state.cached ? 'cached' : 'live'}:${state.stale ? 'stale' : 'fresh'}`)
      : null,
    state.status === 'error'
      ? createElement('button', {
        'data-testid': 'retry',
        onClick: state.retry,
        type: 'button',
      }, 'retry')
      : null);
}

/** 探针：场景订阅（`scene: true`）。 */
function SceneProbe(props: { data: InvestDataApi }) {
  const state = useDataset<{ n: number }>(props.data, 'market:global', { market: 'global' }, 0, undefined, { scene: true });
  return createElement('span', { 'data-testid': 'status' }, state.status);
}

/** 探针：可见性开关（分类页被留在树上但切走时传 false）。 */
function VisibleProbe(props: { data: InvestDataApi; visible: boolean }) {
  const state = useDataset<{ n: number }>(props.data, 'demo:one', undefined, 0, undefined, { visible: props.visible });
  return createElement('div', null,
    createElement('span', { 'data-testid': 'status' }, state.status),
    state.status === 'ready'
      ? createElement('span', { 'data-testid': 'value' }, String(state.value.n))
      : null);
}

describe('useDataset', () => {
  it('scene: true 时走 data.scene，旧值也从场景面取', async () => {
    const fake = fakeData({ data: { n: 9 }, asOf: 5 });
    mounted = mount(createElement(SceneProbe, { data: fake.api }));
    await settle();
    expect(fake.subscribeScene).toHaveBeenCalledWith('market:global', { market: 'global' }, expect.any(Function), expect.any(Function), expect.any(Function));
    expect(fake.subscribe).not.toHaveBeenCalled();
    expect(fake.peekScene).toHaveBeenCalledWith('market:global', { market: 'global' });
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
  });

  it('初始 loading；收到帧后 ready；空帧是 empty', async () => {
    const fake = fakeData();
    mounted = mount(createElement(Probe, { data: fake.api }));
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('loading');

    await flush(() => { fake.emit({ data: { n: 7 }, asOf: 123 }); });
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
    expect(mounted.query('[data-testid="value"]')?.textContent).toBe('7');

    await flush(() => { fake.emit({ data: null, asOf: 124 }); });
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('empty');
  });

  it('peek 有旧帧时首帧就是 ready，不闪加载', () => {
    const fake = fakeData({ data: { n: 3 }, asOf: 99 });
    mounted = mount(createElement(Probe, { data: fake.api }));
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
    expect(mounted.query('[data-testid="value"]')?.textContent).toBe('3');
  });

  it('失败 → error；retry 重新订阅；down 不覆盖已有数据', async () => {
    const fake = fakeData();
    mounted = mount(createElement(Probe, { data: fake.api }));
    await flush(() => { fake.fail({ code: 'rate-limited', message: 'slow down' }); });
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('error');
    expect(fake.subscribe).toHaveBeenCalledTimes(1);

    await flush(() => { (mounted!.query('[data-testid="retry"]') as HTMLElement | null)?.click(); });
    expect(fake.subscribe).toHaveBeenCalledTimes(2);

    await flush(() => { fake.emit({ data: { n: 1 }, asOf: 1 }); });
    await flush(() => { fake.status('down'); });
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
  });

  it('loading 时 down → error；卸载退订', async () => {
    const fake = fakeData();
    mounted = mount(createElement(Probe, { data: fake.api }));
    await flush(() => { fake.status('down'); });
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('error');

    mounted.unmount();
    mounted = undefined;
    expect(fake.closed()).toBe(1);
  });

  it('缓存里有帧时首次渲染就是 ready，不是 loading', () => {
    const cache = memoryCache();
    cache.save({ dataset: 'demo:one', data: { n: 11 }, asOf: 88 });
    mounted = mount(createElement(Probe, { data: fakeData().api, cache }));
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
    expect(mounted.query('[data-testid="value"]')?.textContent).toBe('11');
    expect(mounted.query('[data-testid="flags"]')?.textContent).toBe('cached:stale');
    cache.dispose();
  });

  it('收到帧后写进缓存；断线只把画面标旧，不换成错误', async () => {
    const cache = memoryCache();
    const fake = fakeData();
    mounted = mount(createElement(Probe, { data: fake.api, cache }));
    await flush(() => { fake.emit({ data: { n: 5 }, asOf: 50 }); });
    expect(cache.read('demo:one', {})).toMatchObject({ data: { n: 5 }, asOf: 50 });

    await flush(() => { fake.status('down'); });
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
    expect(mounted.query('[data-testid="flags"]')?.textContent).toBe('live:stale');
    cache.dispose();
  });

  it('新帧到达后缓存帧被覆盖为实时帧', async () => {
    const cache = memoryCache();
    cache.save({ dataset: 'demo:one', data: { n: 1 }, asOf: 1 });
    const fake = fakeData();
    mounted = mount(createElement(Probe, { data: fake.api, cache }));
    expect(mounted.query('[data-testid="flags"]')?.textContent).toBe('cached:stale');
    await flush(() => { fake.emit({ data: { n: 2 }, asOf: 2 }); });
    expect(mounted.query('[data-testid="value"]')?.textContent).toBe('2');
    expect(mounted.query('[data-testid="flags"]')?.textContent).toBe('live:fresh');
    cache.dispose();
  });

  it('缓存里的失败 / 空态标记也在首帧画出来，不重新空等', () => {
    const failed = memoryCache();
    failed.save({ dataset: 'demo:one', data: errorCacheMarker('upstream-error', 'boom'), asOf: 1 });
    mounted = mount(createElement(Probe, { data: fakeData().api, cache: failed }));
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('error');
    failed.dispose();
    mounted.unmount();

    const empty = memoryCache();
    empty.save({ dataset: 'demo:one', data: emptyCacheMarker(), asOf: 1 });
    mounted = mount(createElement(Probe, { data: fakeData().api, cache: empty }));
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('empty');
    empty.dispose();
  });

  it('nonce 变化时重新订阅', async () => {
    const fake = fakeData();
    mounted = mount(createElement(Probe, { data: fake.api, nonce: 0 }));
    expect(fake.subscribe).toHaveBeenCalledTimes(1);
    mounted.rerender(createElement(Probe, { data: fake.api, nonce: 1 }));
    await settle();
    expect(fake.subscribe).toHaveBeenCalledTimes(2);
  });
});

describe('useDataset 可见性', () => {
  it('visible: false 退订但留住最后一帧；恢复可见后重新订阅', async () => {
    const fake = fakeData();
    mounted = mount(createElement(VisibleProbe, { data: fake.api, visible: true }));
    await flush(() => { fake.emit({ data: { n: 4 }, asOf: 10 }); });
    expect(mounted.query('[data-testid="value"]')?.textContent).toBe('4');

    mounted.rerender(createElement(VisibleProbe, { data: fake.api, visible: false }));
    await settle();
    expect(fake.closed()).toBe(1);
    expect(mounted.query('[data-testid="value"]')?.textContent).toBe('4');

    mounted.rerender(createElement(VisibleProbe, { data: fake.api, visible: true }));
    await settle();
    expect(fake.subscribe).toHaveBeenCalledTimes(2);
  });

  it('壳给的不可见 context 让整棵子树的订阅都停下', async () => {
    const fake = fakeData();
    const render = (visible: boolean) => createElement(
      MarketVisibilityContext.Provider,
      { value: visible },
      createElement(Probe, { data: fake.api }),
    );
    mounted = mount(render(false));
    await settle();
    expect(fake.subscribe).not.toHaveBeenCalled();

    mounted.rerender(render(true));
    await settle();
    expect(fake.subscribe).toHaveBeenCalledTimes(1);
  });
});

describe('useDataset unconfigured', () => {
  it('unconfigured → 独立状态；已有数据也切过去（卡片隐藏）', async () => {
    const fake = fakeData({ data: { n: 1 }, asOf: 1 });
    mounted = mount(createElement(Probe, { data: fake.api }));
    await settle();
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
    fake.fail({ code: 'unconfigured', message: 'missing token' });
    await settle();
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('unconfigured');
  });

  it('unconfigured 后定时重订阅；补配置后恢复', async () => {
    vi.useFakeTimers();
    try {
      const fake = fakeData();
      mounted = mount(createElement(Probe, { data: fake.api }));
      expect(fake.subscribe).toHaveBeenCalledTimes(1);
      fake.fail({ code: 'unconfigured', message: 'missing token' });
      await settle();
      expect(mounted.query('[data-testid="status"]')?.textContent).toBe('unconfigured');

      await vi.advanceTimersByTimeAsync(5_000);
      await settle();
      expect(fake.subscribe).toHaveBeenCalledTimes(2);

      fake.emit({ data: { n: 9 }, asOf: 2 });
      await settle();
      expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
      expect(mounted.query('[data-testid="value"]')?.textContent).toBe('9');
    } finally {
      vi.useRealTimers();
    }
  });

  it('缓存里的 unconfigured 也会定时重订阅', async () => {
    vi.useFakeTimers();
    try {
      const cache = memoryCache();
      cache.save({
        dataset: 'demo:one',
        data: { [MARKET_CACHE_MARKER_KEY]: 'error', code: 'unconfigured', message: 'missing token' },
        asOf: 1,
      });
      const fake = fakeData();
      mounted = mount(createElement(Probe, { data: fake.api, cache }));
      await settle();
      expect(mounted.query('[data-testid="status"]')?.textContent).toBe('unconfigured');
      expect(fake.subscribe).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(5_000);
      await settle();
      expect(fake.subscribe).toHaveBeenCalledTimes(2);
      fake.emit({ data: { n: 3 }, asOf: 2 });
      await settle();
      expect(mounted.query('[data-testid="status"]')?.textContent).toBe('ready');
      cache.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('缓存里的 unconfigured 也直接进该状态', async () => {
    const cache = memoryCache();
    cache.save({
      dataset: 'demo:one',
      data: { [MARKET_CACHE_MARKER_KEY]: 'error', code: 'unconfigured', message: 'missing token' },
      asOf: 1,
    });
    const fake = fakeData();
    mounted = mount(createElement(Probe, { data: fake.api, cache }));
    await settle();
    expect(mounted.query('[data-testid="status"]')?.textContent).toBe('unconfigured');
  });
});
