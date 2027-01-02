import { afterEach, describe, expect, it, vi } from 'vitest';
import { snapshotParams, warmDataset, warmOpening } from '../../src/client/prewarm.ts';
import { TEST_SHAPES_PAYLOAD, worldData } from './helpers/world-data.ts';

describe('世界页数据预热', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('启动错峰，只订阅未缓存的首页数据，收到同步首帧后立即释放', () => {
    vi.useFakeTimers();
    const fake = worldData();
    fake.api.scene.peek = id => id === 'world:boundaries' ? { data: TEST_SHAPES_PAYLOAD, asOf: 123 } : undefined;
    const release = vi.fn();
    const subscribe = fake.api.scene.subscribe;
    fake.api.scene.subscribe = (...args) => {
      const off = subscribe(...args);
      return () => { release(); off(); };
    };
    const cancel = warmOpening(fake.api);
    vi.advanceTimersByTime(1000);
    expect(fake.calls).toHaveLength(0);
    vi.advanceTimersByTime(500);
    expect(fake.calls).toEqual([
      { dataset: 'world:countries', params: {} },
      { dataset: 'world:snapshot', params: { indicator: 'NY.GDP.PCAP.CD', source: '2' } },
    ]);
    cancel();
    expect(release).toHaveBeenCalledTimes(2);
  });

  it('快速掠过不预取，停留只取指定年份，超时后释放', () => {
    vi.useFakeTimers();
    const { api } = worldData();
    const off = vi.fn();
    const subscribe = vi.fn(() => off);
    api.scene.subscribe = subscribe;
    warmDataset(api, 'world:snapshot', snapshotParams('A'), 250)();
    const stop = warmDataset(api, 'world:snapshot', snapshotParams('B', '2022'), 250);
    vi.advanceTimersByTime(250);
    expect(subscribe).toHaveBeenCalledExactlyOnceWith('world:snapshot',
      { indicator: 'B', year: '2022', source: '2' }, expect.any(Function), expect.any(Function));
    expect(off).not.toHaveBeenCalled();
    vi.advanceTimersByTime(15_000);
    expect(off).toHaveBeenCalledTimes(1);
    stop();
    expect(off).toHaveBeenCalledTimes(1);
  });
});
