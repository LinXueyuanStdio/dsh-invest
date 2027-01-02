/**
 * dataset store：N 张卡共用一条 WS 订阅的浏览器侧账本。
 *
 * 这些用例钉住的是**合并身份与生命周期**：同 key 只开一条订阅、最后一个 listener
 * 离开后的宽限、宽限内的复用、断线保留旧值、refresh 的转发、listener 之间的隔离，
 * 以及「store 没有读路径」这条结构约束。替身 stream 让每次订阅/停止/刷新都能数出来，
 * 所以断言的是调用账，不是日志。
 *
 * @module tests/client/dataset-store
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInvestDataApi } from '../../src/client/data-api.ts';
import { createDatasetStore } from '../../src/client/dataset-store.ts';
import {
  DATASET_CACHE_MAX_AGE_MS,
  DATASET_CACHE_MAX_ENTRIES,
  DATASET_CACHE_MAX_ENTRY_BYTES,
  DATASET_CACHE_MAX_TOTAL_BYTES,
  datasetCacheEvictions,
  type DatasetCachePersistence,
  type DatasetCacheRecord,
} from '../../src/client/dataset-cache-persistence.ts';
import type { DatasetStreamHandle, StreamStatus } from '../../src/client/stream-types.ts';
import type { DatasetEvent } from '../../src/shared/invest/dataset.ts';
import type { DataError } from '../../src/shared/market/result.ts';

/** 一次 `subscribeDataset` 的账：参数与两个回调都留着，替身才能按句柄投递。 */
interface SubscribeCall {
  readonly dataset: string;
  readonly params: unknown;
  readonly via: 'dataset' | 'scene';
  readonly onData: (event: DatasetEvent) => void;
  readonly onError?: (error: DataError) => void;
}

/** dataset 句柄的替身：stop/refresh 是 mock，状态可手推。 */
class FakeHandle implements DatasetStreamHandle {
  readonly stop = vi.fn();
  readonly refresh = vi.fn();
  status: StreamStatus = 'retrying';
  private readonly statusListeners = new Set<(status: StreamStatus) => void>();

  onStatus(callback: (status: StreamStatus) => void): () => void {
    this.statusListeners.add(callback);
    // 与真句柄一致：注册时立即回一次当前值。
    callback(this.status);
    return () => { this.statusListeners.delete(callback); };
  }

  pushStatus(status: StreamStatus): void {
    this.status = status;
    for (const listener of [...this.statusListeners]) listener(status);
  }
}

/**
 * 一条替身 stream。
 *
 * `handles` / `calls` 按创建顺序对齐；`emit(index, …)` 只投给对应句柄，已 stop 的
 * 句柄按真实现那样丢弃数据（否则「隐藏/宽限之后不再收数据」就没法断言）。
 */
function fakeStream() {
  const handles: FakeHandle[] = [];
  const calls: SubscribeCall[] = [];
  const subscribeDataset = vi.fn((
    dataset: string,
    params: unknown,
    via: 'dataset' | 'scene',
    onData: (event: DatasetEvent) => void,
    onError?: (error: DataError) => void,
  ): DatasetStreamHandle => {
    calls.push({ dataset, params, via, onData, onError });
    const handle = new FakeHandle();
    handles.push(handle);
    return handle;
  });

  const stream = {
    subscribeDataset,
    onStatus: vi.fn((callback: (connected: boolean) => void) => {
      callback(stream.connected);
      return () => {};
    }),
    connected: true,
    status: 'live' as StreamStatus,
    handles,
    calls,
    /** 投一帧给第 index 条订阅（已 stop 的句柄收不到）。 */
    emit(index: number, event: DatasetEvent): void {
      const call = calls[index];
      const handle = handles[index];
      if (call === undefined || handle === undefined || handle.stop.mock.calls.length > 0) return;
      call.onData(event);
    },
    /** 投一次拒绝给第 index 条订阅。 */
    emitError(index: number, error: DataError): void {
      const call = calls[index];
      const handle = handles[index];
      if (call === undefined || handle === undefined || handle.stop.mock.calls.length > 0) return;
      call.onError?.(error);
    },
    /** 推第 index 条订阅自己的状态。 */
    emitStatus(index: number, status: StreamStatus): void {
      handles[index]?.pushStatus(status);
    },
  };
  return stream;
}

/** 一帧事件（载荷形状不重要，store 原样转发）。 */
function eventOf(asOf: number): DatasetEvent {
  return { data: { rows: [] }, asOf };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('dataset store', () => {
  it('同一 key 只开一条订阅，最后一个 listener 离开 1s 后才 stop', async () => {
    vi.useFakeTimers();
    const stream = fakeStream();
    const store = createDatasetStore({ stream });

    const a = store.subscribe('x:y', { limit: 2 }, () => {});
    const b = store.subscribe('x:y', { limit: 2 }, () => {});
    expect(stream.subscribeDataset).toHaveBeenCalledTimes(1);
    expect(stream.calls[0]!.params).toEqual({ limit: 2 });

    a();
    await vi.advanceTimersByTimeAsync(999);
    // b 还在，宽限根本不该开始。
    expect(stream.handles[0]!.stop).not.toHaveBeenCalled();

    b();
    await vi.advanceTimersByTimeAsync(999);
    expect(stream.handles[0]!.stop).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(stream.handles[0]!.stop).toHaveBeenCalledTimes(1);

    store.dispose();
  });

  it('缺省 / null / {} 归一到同一个 key，共用一条订阅', () => {
    const stream = fakeStream();
    const store = createDatasetStore({ stream });

    const offs = [
      store.subscribe('x:y', undefined, () => {}),
      store.subscribe('x:y', null, () => {}),
      store.subscribe('x:y', {}, () => {}),
    ];
    expect(stream.subscribeDataset).toHaveBeenCalledTimes(1);
    expect(stream.calls[0]!.params).toEqual({});

    for (const off of offs) off();
    store.dispose();
  });

  it('切回同一场景时补发缺凭据状态，新帧、其他错误或重连后不再补发', () => {
    const stream = fakeStream();
    const store = createDatasetStore({ stream, persistence: null });
    const missing: DataError = { code: 'unconfigured', message: 'key', retryable: false };
    const subscribe = (error = vi.fn()) => store.subscribeScene('calendar:fund', {}, () => {}, error);
    const off = subscribe();
    stream.emitError(0, missing);
    off();
    const onError = vi.fn();
    subscribe(onError);
    expect(onError).toHaveBeenCalledWith(missing);
    expect(stream.subscribeDataset).toHaveBeenCalledTimes(1);
    stream.emit(0, { data: { rows: [] }, asOf: 2 });
    const next = vi.fn();
    subscribe(next);
    expect(next).not.toHaveBeenCalled();
    stream.emitError(0, missing);
    stream.emitError(0, { code: 'upstream-error', message: 'down', retryable: true });
    const later = vi.fn();
    subscribe(later);
    expect(later).not.toHaveBeenCalled();
    stream.emitError(0, missing);
    store.reconnect();
    const fresh = vi.fn();
    subscribe(fresh);
    expect(fresh).not.toHaveBeenCalled();
    store.dispose();
  });

  it('宽限内重新订阅复用同一句柄，不重开也不停', async () => {
    vi.useFakeTimers();
    const stream = fakeStream();
    const store = createDatasetStore({ stream });

    const a = store.subscribe('x:y', {}, () => {});
    a();
    await vi.advanceTimersByTimeAsync(500);

    const b = store.subscribe('x:y', {}, () => {});
    expect(stream.subscribeDataset).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(stream.handles[0]!.stop).not.toHaveBeenCalled();

    // 第二次离开才重新开始算宽限。
    b();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(stream.handles[0]!.stop).toHaveBeenCalledTimes(1);

    store.dispose();
  });

  it('断线保留最后一个事件，且结构上没有读/取数入口', async () => {
    vi.useFakeTimers();
    const stream = fakeStream();
    const store = createDatasetStore({ stream });

    const seen: DatasetEvent[] = [];
    store.subscribe('x:y', {}, (event) => seen.push(event));
    stream.emit(0, eventOf(1));
    expect(seen).toEqual([eventOf(1)]);

    stream.status = 'down';
    expect(store.status()).toBe('down');
    expect(store.peek('x:y', {})).toMatchObject({ data: { rows: [] }, asOf: 1 });

    // 结构性约束：store 没有 HTTP 读写端口，也就不可能自己轮询。
    expect('read' in store).toBe(false);
    expect('fetch' in store).toBe(false);

    // 断线之后既不重订、也不 refresh：旧值才是这段时间里唯一的数据来源。
    await vi.advanceTimersByTimeAsync(5_000);
    expect(stream.subscribeDataset).toHaveBeenCalledTimes(1);
    expect(stream.handles[0]!.refresh).not.toHaveBeenCalled();

    store.dispose();
  });

  it('refresh 只转给活跃句柄，且按完整 key 匹配', async () => {
    vi.useFakeTimers();
    const stream = fakeStream();
    const store = createDatasetStore({ stream });

    const off = store.subscribe('x:y', {}, () => {});
    store.refresh('x:y', {});
    expect(stream.handles[0]!.refresh).toHaveBeenCalledTimes(1);

    // 参数不同就是另一份身份，不该借走这条句柄。
    store.refresh('x:y', { limit: 2 });
    store.refresh('x:z', {});
    expect(stream.subscribeDataset).toHaveBeenCalledTimes(1);
    expect(stream.handles[0]!.refresh).toHaveBeenCalledTimes(1);

    // 宽限结束、句柄已停：refresh 安静地什么都不做。
    off();
    await vi.advanceTimersByTimeAsync(1_000);
    store.refresh('x:y', {});
    expect(stream.handles[0]!.refresh).toHaveBeenCalledTimes(1);

    store.dispose();
  });

  it('status() 读页面连接，onStatus 转发这条订阅自己的状态', () => {
    const stream = fakeStream();
    stream.status = 'retrying';
    const store = createDatasetStore({ stream });
    expect(store.status()).toBe('retrying');

    const statuses: StreamStatus[] = [];
    store.subscribe('x:y', {}, () => {}, undefined, (status) => statuses.push(status));
    // 句柄建立时立即回一次当前值。
    expect(statuses).toEqual(['retrying']);

    stream.emitStatus(0, 'live');
    expect(statuses).toEqual(['retrying', 'live']);

    // 页面级故障不进这张卡片的状态，反之亦然。
    stream.status = 'down';
    expect(store.status()).toBe('down');
    expect(statuses).toEqual(['retrying', 'live']);

    store.dispose();
  });

  it('首数据超过 12s：给一次可重试的失败，但订阅不拆；来数据之后不再报', async () => {
    vi.useFakeTimers();
    const stream = fakeStream();
    const store = createDatasetStore({ stream });

    const errors: DataError[] = [];
    const frames: DatasetEvent[] = [];
    store.subscribe('x:y', {}, (event) => frames.push(event), (error) => errors.push(error));
    expect(stream.calls).toHaveLength(1);

    // 11s：还没有动静，什么都不该报。
    await vi.advanceTimersByTimeAsync(11_000);
    expect(errors).toHaveLength(0);

    // 12s：报一次可重试的失败，**订阅仍在**（不撤句柄、不重开）。
    await vi.advanceTimersByTimeAsync(1_000);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.retryable).toBe(true);
    expect(stream.calls).toHaveLength(1);

    // 数据到了：数据照常交付，而且不会再补一条超时。
    stream.emit(0, eventOf(1));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(frames).toHaveLength(1);
    expect(errors).toHaveLength(1);
    store.dispose();
  });

  it('首数据在 12s 内到达：一次失败都不报', async () => {
    vi.useFakeTimers();
    const stream = fakeStream();
    const store = createDatasetStore({ stream });
    const errors: DataError[] = [];
    store.subscribe('x:y', {}, () => {}, (error) => errors.push(error));
    stream.emit(0, eventOf(1));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(errors).toHaveLength(0);
    store.dispose();
  });

  it('错误只交给提供了 onError 的订阅者', () => {
    const stream = fakeStream();
    const store = createDatasetStore({ stream });

    const errors: DataError[] = [];
    const a = store.subscribe('x:y', {}, () => {});
    const b = store.subscribe('x:y', {}, () => {}, (error) => errors.push(error));

    const failure: DataError = { code: 'upstream-error', message: 'x', retryable: true };
    stream.emitError(0, failure);
    expect(errors).toEqual([failure]);

    a();
    b();
    store.dispose();
  });

  it('last 事件按 maxKeys 淘汰、按 lastTtlMs 过期', async () => {
    vi.useFakeTimers();
    const stream = fakeStream();
    const store = createDatasetStore({ stream, maxKeys: 2, lastTtlMs: 1_000 });

    store.subscribe('a:a', {}, () => {});
    store.subscribe('b:b', {}, () => {});
    store.subscribe('c:c', {}, () => {});
    stream.emit(0, eventOf(1));
    stream.emit(1, eventOf(2));
    stream.emit(2, eventOf(3));

    // 最早写进来的那份被淘汰，其余保留。
    expect(store.peek('a:a', {})).toBeUndefined();
    expect(store.peek('b:b', {})).toMatchObject({ asOf: 2 });
    expect(store.peek('c:c', {})).toMatchObject({ asOf: 3 });

    await vi.advanceTimersByTimeAsync(1_000);
    expect(store.peek('c:c', {})).toBeUndefined();

    store.dispose();
  });

  it('一个 listener 抛错不会让同 key 的其它 listener 丢数据', () => {
    const stream = fakeStream();
    const store = createDatasetStore({ stream });

    const seen: DatasetEvent[] = [];
    const offA = store.subscribe('x:y', {}, () => { throw new Error('这张卡坏了'); });
    const offB = store.subscribe('x:y', {}, (event) => seen.push(event));
    expect(stream.subscribeDataset).toHaveBeenCalledTimes(1);

    expect(() => { stream.emit(0, eventOf(1)); }).not.toThrow();
    expect(seen).toEqual([eventOf(1)]);
    // 旧值照记：抛错的是渲染回调，不是这一帧。
    expect(store.peek('x:y', {})).toMatchObject({ asOf: 1 });

    offA();
    offB();
    store.dispose();
  });

  it('reconnect 按当前载体重开句柄，数据继续到达；旧值留着', async () => {
    const stream = fakeStream();
    const store = createDatasetStore({ stream, persistence: null });
    const seen: number[] = [];
    store.subscribe('x:y', {}, (event) => { seen.push(event.asOf); });
    stream.emit(0, eventOf(1));
    expect(seen).toEqual([1]);

    // 载体从空端口换到真端口：重开一条，旧句柄停掉。
    store.reconnect();
    expect(stream.handles[0]?.stop).toHaveBeenCalledTimes(1);
    expect(stream.subscribeDataset).toHaveBeenCalledTimes(2);
    stream.emit(1, eventOf(2));
    expect(seen).toEqual([1, 2]);
    expect(store.peek('x:y', {})?.asOf).toBe(2);
  });

  it('reconnect 之后的旧首数据计时器不再误报（只剩新句柄那一次）', async () => {
    vi.useFakeTimers();
    const stream = fakeStream();
    const store = createDatasetStore({ stream, persistence: null });
    const errors: unknown[] = [];
    store.subscribe('x:y', {}, () => {}, (error) => { errors.push(error); });

    store.reconnect();
    await vi.advanceTimersByTimeAsync(12_000);
    // 旧计时器若没撤，会连着新句柄的一起报两次。
    expect(errors).toEqual([expect.objectContaining({ pendingFirstFrame: true })]);
  });

  it('dispose 立刻停句柄、取消宽限，之后不再建订阅', async () => {
    vi.useFakeTimers();
    const stream = fakeStream();
    const store = createDatasetStore({ stream });

    const seen: DatasetEvent[] = [];
    const off = store.subscribe('x:y', {}, (event) => seen.push(event));
    off(); // 宽限计时中

    store.dispose();
    expect(stream.handles[0]!.stop).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(stream.handles[0]!.stop).toHaveBeenCalledTimes(1);
    expect(store.peek('x:y', {})).toBeUndefined();

    // 销毁后的需求不再建句柄，迟到的数据也不投递；并且明确报一次可重试失败 ——
    // 静默返回空退订只会让界面以为是「上游慢」，12s 后才画成不可用。
    const lateError = vi.fn();
    const lateStatus = vi.fn();
    const late = store.subscribe('x:y', {}, (event) => seen.push(event), lateError, lateStatus);
    expect(stream.subscribeDataset).toHaveBeenCalledTimes(1);
    expect(lateStatus).toHaveBeenCalledWith('down');
    expect(lateError).toHaveBeenCalledTimes(1);
    expect(lateError.mock.calls[0]![0]).toMatchObject({ code: 'upstream-error', retryable: true });
    late();
    stream.emit(0, eventOf(1));
    expect(seen).toEqual([]);

    store.dispose(); // 幂等
    expect(stream.handles[0]!.stop).toHaveBeenCalledTimes(1);
  });
});

/** 内存持久层替身：与 IndexedDB 的实现同一份 `DatasetCachePersistence` 契约。 */
class MemoryRecords implements DatasetCachePersistence {
  readonly rows = new Map<string, DatasetCacheRecord>();
  readonly removed: string[] = [];

  async load(): Promise<readonly DatasetCacheRecord[]> {
    return [...this.rows.values()].sort((left, right) => right.savedAt - left.savedAt);
  }

  async write(records: readonly DatasetCacheRecord[]): Promise<void> {
    for (const record of records) this.rows.set(record.key, record);
  }

  async remove(keys: readonly string[]): Promise<void> {
    this.removed.push(...keys);
    for (const key of keys) this.rows.delete(key);
  }

  async clear(): Promise<void> {
    this.rows.clear();
  }
}

describe('dataset 缓存持久层', () => {
  it('IndexedDB 打开被拒时 ready 仍完成，场景继续收帧、peek 和刷新', async () => {
    const open = vi.fn(() => { throw new DOMException('denied', 'SecurityError'); });
    vi.stubGlobal('indexedDB', { open });
    const stream = fakeStream();
    const store = createDatasetStore({ stream });
    const api = createInvestDataApi({ store });
    await api.ready?.();
    expect(open).toHaveBeenCalledOnce();
    const onData = vi.fn();
    api.scene.subscribe('x:y', {}, onData);
    stream.emit(0, { data: [1], asOf: 11 });
    expect(onData).toHaveBeenCalledOnce();
    expect(api.scene.peek('x:y')).toEqual({ data: [1], asOf: 11 });
    api.scene.refresh('x:y');
    expect(stream.handles[0]!.refresh).toHaveBeenCalledOnce();
    store.dispose();
  });

  it('IndexedDB 被阻塞后退回内存，迟到的数据库句柄不再阻止其他页面升级', async () => {
    const close = vi.fn();
    const request = { result: { close } } as unknown as IDBOpenDBRequest;
    vi.stubGlobal('indexedDB', { open: () => request });
    const store = createDatasetStore({ stream: fakeStream() });
    request.onblocked?.call(request, new Event('blocked') as IDBVersionChangeEvent);
    await store.ready();
    request.onsuccess?.call(request, new Event('success'));
    expect(close).toHaveBeenCalledOnce();
    store.dispose();
  });

  it('慢加载只补缺失的身份，换源升版后的实时帧和持久镜像均不被旧值覆盖', async () => {
    vi.useFakeTimers();
    const persistence = new MemoryRecords();
    const seedStream = fakeStream();
    const seed = createDatasetStore({ stream: seedStream, persistence });
    for (const page of [1, 2]) {
      seed.subscribeScene('x:y', { page, limit: 1 }, () => {});
      seedStream.emit(page - 1, { data: [page], source: 's:old', version: 1, asOf: 10 });
    }
    seed.dispose();
    const old = await persistence.load();
    let release!: () => void;
    persistence.load = () => new Promise(resolve => { release = () => resolve(old); });
    const stream = fakeStream();
    const store = createDatasetStore({ stream, persistence });
    const api = createInvestDataApi({ store });
    const args = { limit: 1, page: 1 };
    expect(api.scene.peek('x:y', args)).toBeUndefined();
    api.scene.subscribe('x:y', args, () => {});
    const fresh = { data: { price: 3 }, source: 's:new', version: 2, asOf: 20 };
    stream.emit(0, fresh);
    expect(api.scene.peek('x:y', args)).toEqual(fresh);
    await vi.advanceTimersByTimeAsync(500);
    release();
    await api.ready?.();
    expect(api.scene.peek('x:y', args)).toEqual(fresh);
    expect(api.scene.peek('x:y', { ...args, page: 2 })).toEqual({
      data: [2], stale: true, asOf: 10, source: 's:old', version: 1,
    });
    expect(store.peek('x:y', args)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(api.scene.peek('x:y', args)).toEqual({ ...fresh, stale: true });
    store.dispose();
  });

  it('重连后旧句柄排队中的数据和错误不覆盖新来源、不重复通知', () => {
    const stream = fakeStream();
    const store = createDatasetStore({ stream, persistence: null });
    const onData = vi.fn();
    const onError = vi.fn();
    store.subscribeScene('x:y', {}, onData, onError);
    store.reconnect();
    const fresh = { data: [2], asOf: 20, version: 2, source: 's:new' };
    stream.emit(1, fresh);
    stream.calls[0]!.onData({ data: [1], asOf: 10, version: 1, source: 's:old' });
    stream.calls[0]!.onError?.({ code: 'upstream-error', message: 'old', retryable: true });
    expect(store.peekScene('x:y', {})).toEqual(fresh);
    expect(onData).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
    store.dispose();
  });

  it('缓存转换器失败只放弃本次快照，保留实时帧和后续写入', () => {
    const persistence = new MemoryRecords();
    const stream = fakeStream();
    const store = createDatasetStore({ stream, persistence });
    const onData = vi.fn();
    store.setSnapshotTransform?.('x:y', () => { throw new Error('broken transform'); });
    store.subscribeScene('x:y', {}, onData);
    stream.emit(0, eventOf(1));
    expect(onData).toHaveBeenCalledWith(eventOf(1));
    expect(store.peekScene('x:y', {})).toEqual(eventOf(1));
    store.setSnapshotTransform?.('x:y', undefined);
    stream.emit(0, eventOf(2));
    store.dispose();
    expect([...persistence.rows.values()].map(row => row.asOf)).toEqual([2]);
  });

  it('宿主回放旧帧不重置七天年龄，损坏的参数身份不借用其他订阅', async () => {
    const persistence = new MemoryRecords();
    const stream = fakeStream();
    const now = () => DATASET_CACHE_MAX_AGE_MS + 10;
    const store = createDatasetStore({ stream, persistence, now });
    store.subscribeScene('x:y', {}, () => {});
    stream.emit(0, { data: [1], asOf: 1, stale: true });
    store.dispose();
    const key = 'scene\u0000x:y\u0000{"page":1}';
    persistence.rows.set(key, {
      key, via: 'scene', dataset: 'x:y', params: { page: 2 }, data: [2], asOf: now(), bytes: 128, savedAt: now(),
    });
    const next = createDatasetStore({ stream: fakeStream(), persistence, now });
    await next.ready();
    expect(next.peekScene('x:y', {})).toBeUndefined();
    expect(next.peekScene('x:y', { page: 1 })).toBeUndefined();
    next.dispose();
  });

  it('回读超大或负数字节的元数据时丢弃坏行，保留合法快照', () => {
    expect(datasetCacheEvictions([
      { key: 'huge', savedAt: 100, bytes: DATASET_CACHE_MAX_ENTRY_BYTES + 1 },
      { key: 'bad', savedAt: 99, bytes: -1 },
      { key: 'ok', savedAt: 98, bytes: DATASET_CACHE_MAX_ENTRY_BYTES },
    ], 101)).toEqual(['huge', 'bad']);
  });

  it('6 MiB 载荷带参数与身份可跨页面回放，写回批次也不超过整库预算', async () => {
    const persistence = new MemoryRecords();
    const stream = fakeStream();
    let now = 1_000;
    const first = createDatasetStore({ stream, persistence, now: () => now });
    await first.ready();
    const data = '股'.repeat(2 * 1024 * 1024 - 1) + 'x';
    const params = (i: number) => ({ i, tag: '中'.repeat(650) });
    for (let i = 0; i < 6; i += 1) {
      first.subscribeScene('demo:table', params(i), () => {});
      stream.emit(i, { data, source: 'demo:api', version: 3, degraded: true, asOf: ++now });
    }
    first.dispose();
    const bytes = [...persistence.rows.values()].reduce((sum, row) => sum + row.bytes, 0);
    expect(bytes).toBeLessThanOrEqual(DATASET_CACHE_MAX_TOTAL_BYTES);
    expect(persistence.rows.size).toBe(5);
    const second = createDatasetStore({ stream: fakeStream(), persistence, now: () => now });
    await second.ready();
    expect(second.peekScene('demo:table', params(0))).toBeUndefined();
    const frame = second.peekScene('demo:table', params(5));
    expect(frame?.data === data).toBe(true);
    expect(frame).toMatchObject({ stale: true, source: 'demo:api', degraded: true, asOf: now, version: 3 });
    second.dispose();
  });

  it('首次打开的全市场场景在退订超过 30 秒后仍可回放，实时帧到达后更新', async () => {
    vi.useFakeTimers();
    const persistence = new MemoryRecords();
    const stream = fakeStream();
    const store = createDatasetStore({ stream, persistence });
    await store.ready();
    const id = 'market:a-share-heat';
    const off = store.subscribeScene(id, {}, () => {});
    const rows = Array.from({ length: 5400 }, (_, i) => ({
      ticker: String(600000 + i), name: '测试股份', price: 23.45, changePct: 1.23, amount: 123456789, industry: '半导体',
    }));
    stream.emit(0, { data: { rows, total: rows.length }, asOf: 100, source: 'x:heat', version: 1 });
    off();
    await vi.advanceTimersByTimeAsync(35_000);
    expect(persistence.rows.size).toBe(1);
    expect(store.peekScene(id, {})).toMatchObject({ stale: true, asOf: 100, source: 'x:heat', version: 1, data: { total: 5400 } });
    expect(store.peekScene(id, { date: '2026-01-01' })).toBeUndefined();
    store.subscribeScene(id, {}, () => {});
    stream.emit(1, { data: { rows: rows.slice(0, 1), total: 1 }, asOf: 200 });
    expect(store.peekScene(id, {})).toMatchObject({ asOf: 200, data: { total: 1 } });
    store.dispose();
  });

  it('本次页面新增的快照也按条数、年龄和 UTF-8 字节上限淘汰', async () => {
    vi.useFakeTimers();
    const persistence = new MemoryRecords();
    const stream = fakeStream();
    let now = 1_000;
    const store = createDatasetStore({ stream, persistence, now: () => now });
    await store.ready();
    const off = store.subscribeScene('x:rows', {}, () => {});
    for (let i = 0; i <= DATASET_CACHE_MAX_ENTRIES; i++) {
      now += 1;
      store.subscribeScene('x:rows', { i }, () => {})();
      stream.emit(i + 1, eventOf(now));
    }
    stream.emit(0, { data: '股'.repeat(Math.ceil(DATASET_CACHE_MAX_ENTRY_BYTES / 3)), asOf: now });
    off();
    await vi.advanceTimersByTimeAsync(1_000);
    now += 35_000;
    expect(store.peekScene('x:rows', {})).toBeUndefined();
    expect(store.peekScene('x:rows', { i: 0 })).toBeUndefined();
    expect(store.peekScene('x:rows', { i: 1 })?.stale).toBe(true);
    now += DATASET_CACHE_MAX_AGE_MS;
    expect(store.peekScene('x:rows', { i: 1 })).toBeUndefined();
    store.dispose();
  });

  it('页面重建后 ready 完成即可 peek 到最近一条数据', async () => {
    const persistence = new MemoryRecords();
    const firstStream = fakeStream();
    const first = createDatasetStore({ stream: firstStream, persistence, persistenceDelayMs: 0 });
    first.subscribe('x:y', {}, () => {});
    firstStream.emit(0, { data: { rows: [1] }, asOf: 123 });
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    first.dispose();

    const second = createDatasetStore({ stream: fakeStream(), persistence });
    await second.ready();
    expect(second.peek('x:y', {})).toMatchObject({ data: { rows: [1] }, asOf: 123, stale: true });
    second.dispose();
  });

  it('ready 之前 peek 不阻塞，hydrate 之后旧数据才出现', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const record: DatasetCacheRecord = {
      bytes: 128,
      key: 'dataset\u0000x:y\u0000{}',
      via: 'dataset',
      dataset: 'x:y',
      params: {},
      data: { rows: [7] },
      asOf: 77,
      savedAt: 1_000,
    };
    const persistence: DatasetCachePersistence = {
      load: async () => { await gate; return [record]; },
      write: async () => {},
      remove: async () => {},
      clear: async () => {},
    };
    const store = createDatasetStore({ stream: fakeStream(), persistence, now: () => 1_000 });
    expect(store.peek('x:y', {})).toBeUndefined();
    release();
    await store.ready();
    expect(store.peek('x:y', {})).toMatchObject({ data: { rows: [7] }, asOf: 77, stale: true });
    store.dispose();
  });

  it('整页 60+ 条 key 都进持久层：先看过的榜不会被挤掉', async () => {
    const persistence = new MemoryRecords();
    const stream = fakeStream();
    const first = createDatasetStore({ stream, persistence, persistenceDelayMs: 0, now: () => 1_000 });
    for (let index = 0; index < 62; index += 1) first.subscribe(`x:${index}`, {}, () => {});
    for (let index = 0; index < 62; index += 1) {
      stream.emit(index, { data: { index }, asOf: 1_000 });
    }
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    first.dispose();
    await new Promise((resolve) => { setTimeout(resolve, 5); });

    const second = createDatasetStore({ stream: fakeStream(), persistence, now: () => 1_000 });
    await second.ready();
    expect(second.peek('x:0', {})).toMatchObject({ data: { index: 0 }, stale: true });
    expect(second.peek('x:60', {})).toMatchObject({ data: { index: 60 }, stale: true });
    second.dispose();
  });

  it('transform 只落盘转换后的数据', async () => {
    const persistence = new MemoryRecords();
    const firstStream = fakeStream();
    const first = createDatasetStore({ stream: firstStream, persistence, persistenceDelayMs: 0 });
    first.setSnapshotTransform?.('x:y', (data) => ({ ...(data as object), history: [] }));
    first.subscribe('x:y', {}, () => {});
    firstStream.emit(0, { data: { rows: [1], history: [1, 2] }, asOf: 123 });
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    first.dispose();
    await new Promise((resolve) => { setTimeout(resolve, 5); });

    const second = createDatasetStore({ stream: fakeStream(), persistence });
    await second.ready();
    expect(second.peek('x:y', {})).toMatchObject({
      data: { rows: [1], history: [] },
      stale: true,
    });
    second.dispose();
  });

  it('首数据版本与旧数据不同：丢掉持久层的旧形状', async () => {
    const persistence = new MemoryRecords();
    const firstStream = fakeStream();
    const first = createDatasetStore({ stream: firstStream, persistence, persistenceDelayMs: 0 });
    first.subscribe('x:y', {}, () => {});
    firstStream.emit(0, { data: { old: true }, asOf: 1, version: 1 });
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    first.dispose();
    await new Promise((resolve) => { setTimeout(resolve, 5); });

    const secondStream = fakeStream();
    const second = createDatasetStore({ stream: secondStream, persistence });
    await second.ready();
    expect(second.peek('x:y', {})).toMatchObject({ data: { old: true } });
    second.subscribe('x:y', {}, () => {});
    secondStream.emit(0, { data: { fresh: true }, asOf: 2, version: 2 });
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    expect(second.peek('x:y', {})).toMatchObject({ data: { fresh: true }, version: 2 });
    expect(persistence.removed).toContain('dataset\u0000x:y\u0000{}');
    second.dispose();
  });

  it('persistence 为 null 时退回纯内存', async () => {
    const store = createDatasetStore({ stream: fakeStream(), persistence: null });
    await store.ready();
    expect(store.peek('x:y', {})).toBeUndefined();
    store.dispose();
  });
});

describe('dataset store 场景身份', () => {
  it('同一个 id 按 dataset 与按场景订阅是两条账', () => {
    const stream = fakeStream();
    const store = createDatasetStore({ stream });
    store.subscribe('market:global', {}, () => {});
    store.subscribeScene('market:global', {}, () => {});
    expect(stream.subscribeDataset).toHaveBeenCalledTimes(2);
    expect(stream.calls.map((call) => call.via)).toEqual(['dataset', 'scene']);
    store.dispose();
  });

  it('peek 与 peekScene 各认各的数据', () => {
    const stream = fakeStream();
    const store = createDatasetStore({ stream });
    store.subscribeScene('home:ranking:x', { limit: 3 }, () => {});
    stream.emit(0, { data: { items: 1 }, asOf: 7 });
    expect(store.peekScene('home:ranking:x', { limit: 3 })).toMatchObject({ data: { items: 1 } });
    expect(store.peek('home:ranking:x', { limit: 3 })).toBeUndefined();
    store.dispose();
  });

  it('refreshScene 只刷新场景那条句柄', () => {
    const stream = fakeStream();
    const store = createDatasetStore({ stream });
    store.subscribe('x:y', {}, () => {});
    store.subscribeScene('x:y', {}, () => {});
    store.refreshScene('x:y', {});
    expect(stream.handles[0]!.refresh).not.toHaveBeenCalled();
    expect(stream.handles[1]!.refresh).toHaveBeenCalledTimes(1);
    store.dispose();
  });
});
