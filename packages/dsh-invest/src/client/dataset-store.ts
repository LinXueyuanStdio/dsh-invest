/**
 * 浏览器侧的 dataset 订阅账本：refcount / 宽限 / 可见性 / 旧值。
 *
 * data-stream 只认「一条 WS 上的一条订阅」，而同一个 dataset 参数会被多张卡片同时
 * 需要（同一张热榜卡可能出现两次），布局切换时还会「先卸后装」。如果每张卡各订阅
 * 一次，宿主侧的上游请求会随卡片数翻倍；如果卸载即退订，布局重排的瞬间就会把还在
 * 用的订阅打断。所以这里做三件事：
 *  1. **按身份合并**：`dataset + '\0' + canonicalParams(params)` 相同的订阅共用一条
 *     宿主订阅，N 个 listener 挂在同一份帧上。
 *  2. **最后一个 listener 离开后宽限 graceMs**：布局切换、卡片短暂卸载不触发退订；
 *     宽限内回来直接复用原句柄。
 *  3. **页面隐藏即暂停**：后台标签页不该继续占用上游请求；`setPageVisible(true)` 时
 *     只重建仍有 listener 的 key。
 *
 * **这里没有读路径，也没有定时器轮询。** 构造选项只给一条推送面，没有 fetch/read
 * 端口；store 能拿到的数据只有 WS 帧与它自己保留的旧值。断线时卡片显示的是
 * `peek` 里那份旧值（`lastTtlMs` 内有效），而不是由一个隐藏的定时器去补拉。
 *
 * @module dsh-invest/client/dataset-store
 */

import { canonicalParams, type DatasetEvent } from '../shared/invest/dataset.ts';
import type { DataError } from '../shared/market/result.ts';
import type {
  DataStream,
  DatasetDataHandler,
  DatasetErrorHandler,
  DatasetStreamHandle,
  StreamStatus,
} from './data-stream.ts';

/** 非法参数在键里的哨兵段；同 `datasetTopicKey`，绝不与 `{}` 合并。 */
const INVALID_PARAMS = '\u0001invalid';

/** 构造选项。 */
export interface DatasetStoreOptions {
  /**
   * 页面推送面（Task 6 的 `DataStream`）。
   *
   * 只取订阅与状态读取这四个面，**刻意没有 fetch/read 端口**：store 没有自己的
   * 取数路径，所以「断线后过一会儿再拉一次」这种轮询在类型上就写不出来。
   */
  readonly stream: Pick<DataStream, 'subscribeDataset' | 'onStatus' | 'connected' | 'status'>;
  /** 最后一个 listener 离开后保留句柄多久；缺省 1 s。 */
  readonly graceMs?: number;
  /** `peek` 可返回的旧值寿命；缺省 30 s。 */
  readonly lastTtlMs?: number;
  /** 旧值最多保留多少个 key；缺省 50。 */
  readonly maxKeys?: number;
  /** 时钟（测试注入）；缺省 `Date.now`。 */
  readonly now?: () => number;
}

/** 一份 dataset 的合并订阅面。 */
export interface DatasetStore {
  /**
   * 订阅一份 dataset；返回退订（幂等）。
   *
   * 同一份身份只开一条宿主订阅，`onData` / `onError` / `onStatus` 都是**这个**
   * listener 自己的回调：`onError` 只拒绝这一次订阅，`onStatus` 转发这条 dataset
   * 订阅的状态（不是页面的行情连接状态）。
   * @param dataset - `<plugin>:<local>` 形状的 dataset id。
   * @param params - 参数；缺省 / null 与 `{}` 是同一份身份。
   * @param onData - 每帧数据。
   * @param onError - 宿主拒绝这条订阅时调用。
   * @param onStatus - 这条 dataset 订阅的状态变化；注册时立即回调一次。
   * @returns 退订函数。
   */
  subscribe(
    dataset: string,
    params: unknown,
    onData: DatasetDataHandler,
    onError?: DatasetErrorHandler,
    onStatus?: (status: StreamStatus) => void,
  ): () => void;
  /** 让宿主重读一次这份 dataset；没有活跃句柄时什么也不做。 */
  refresh(dataset: string, params: unknown): void;
  /** 这份身份最后收到的一帧（`lastTtlMs` 内）；没有则 undefined。 */
  peek(dataset: string, params: unknown): DatasetEvent | undefined;
  /** 页面/market 连接状态；dataset 订阅自己的状态在 `subscribe` 的 `onStatus` 上。 */
  status(): StreamStatus;
  /** 页面可见性；隐藏时停掉所有句柄但保留需求。 */
  setPageVisible(visible: boolean): void;
  /** 清定时器、停句柄、丢监听；之后不再订阅，幂等。 */
  dispose(): void;
}

/** 一个 listener 的回调组；`statusOff` 是它挂在当前句柄上的状态监听。 */
interface Consumer {
  readonly onData: DatasetDataHandler;
  readonly onError: DatasetErrorHandler | undefined;
  readonly onStatus: ((status: StreamStatus) => void) | undefined;
  statusOff: (() => void) | undefined;
}

/** 一份身份的账：需求（listeners）、句柄、宽限计时器与旧值。 */
interface Entry {
  readonly dataset: string;
  readonly params: unknown;
  readonly consumers: Set<Consumer>;
  handle: DatasetStreamHandle | undefined;
  releaseTimer: ReturnType<typeof setTimeout> | undefined;
  last: DatasetEvent | undefined;
  lastAt: number | undefined;
}

/**
 * 缺省 / null / `{}` 都是「没有参数」（R7 的合并身份）：键与发给宿主的帧都用这一份。
 * @param params - 调用方给的参数。
 * @returns 可送进 `canonicalParams` 的参数。
 */
function normalizeParams(params: unknown): unknown {
  return params === undefined || params === null ? {} : params;
}

/**
 * `dataset + '\0' + canonicalParams(params)`。
 *
 * 非法参数落哨兵段而不是 `{}`：把坏身份并进合法身份，会让一张参数写错的卡片
 * 借走另一张卡片的数据。
 * @param dataset - dataset id。
 * @param params - 已归一化的参数。
 * @returns 合并身份键。
 */
function keyOf(dataset: string, params: unknown): string {
  return `${dataset}\u0000${canonicalParams(params) ?? INVALID_PARAMS}`;
}

/**
 * 造一份浏览器侧账本。
 * @param options - 推送面、宽限/旧值参数与时钟。
 * @returns 订阅面。
 */
export function createDatasetStore(options: DatasetStoreOptions): DatasetStore {
  const stream = options.stream;
  const graceMs = options.graceMs ?? 1_000;
  const lastTtlMs = options.lastTtlMs ?? 30_000;
  const maxKeys = options.maxKeys ?? 50;
  const now = options.now ?? (() => Date.now());

  const entries = new Map<string, Entry>();
  let pageVisible = true;
  let disposed = false;

  /** 停宽限计时器（幂等）。 */
  const cancelRelease = (entry: Entry): void => {
    if (entry.releaseTimer !== undefined) clearTimeout(entry.releaseTimer);
    entry.releaseTimer = undefined;
  };

  /** 没有需求（listener）也没有句柄的条目。 */
  const idle = (entry: Entry): boolean => entry.consumers.size === 0 && entry.handle === undefined;

  /** 旧值缺失或已过 `lastTtlMs`。 */
  const expired = (entry: Entry): boolean =>
    entry.lastAt === undefined || now() - entry.lastAt >= lastTtlMs;

  /** 丢掉条目的旧值；已经空闲就顺手删掉整个条目。 */
  const dropLast = (key: string, entry: Entry): void => {
    entry.last = undefined;
    entry.lastAt = undefined;
    if (idle(entry)) entries.delete(key);
  };

  /**
   * 摘掉状态转发再停句柄。
   *
   * 宽限与页面隐藏都只是「暂时不要」，不是数据源故障；如果让 `stop()` 的终态
   * `down` 透给卡片，用户切个标签页就会看到一次假故障。
   */
  const stopHandle = (entry: Entry): void => {
    for (const consumer of entry.consumers) {
      consumer.statusOff?.();
      consumer.statusOff = undefined;
    }
    const handle = entry.handle;
    entry.handle = undefined;
    handle?.stop();
  };

  /**
   * 记下这一 key 的最新一帧，并按上限裁旧值。
   *
   * 裁剪是惰性的（只在有帧/被 `peek` 时做），所以这里没有清理定时器；`last` 数量
   * 永远不超过 `maxKeys`，内存不会随「看过多少张卡」增长。
   */
  const remember = (key: string, entry: Entry, event: DatasetEvent): void => {
    if (maxKeys <= 0 || lastTtlMs <= 0) return;
    entry.last = event;
    entry.lastAt = now();

    // 先清过期的，再按数量淘汰最旧的：两个上限各自记账会让「过期但没被 peek」的
    // 条目永久占住 maxKeys 的名额。
    for (const [otherKey, other] of entries) {
      if (other.last === undefined) continue;
      if (otherKey !== key && expired(other)) dropLast(otherKey, other);
    }
    let count = 0;
    for (const other of entries.values()) if (other.last !== undefined) count += 1;
    while (count > maxKeys) {
      let oldestKey: string | undefined;
      let oldestAt = Number.POSITIVE_INFINITY;
      for (const [otherKey, other] of entries) {
        if (otherKey === key || other.last === undefined || other.lastAt === undefined) continue;
        if (other.lastAt < oldestAt) {
          oldestAt = other.lastAt;
          oldestKey = otherKey;
        }
      }
      // 只剩当前这一份时不再淘汰：它刚写进来，没有比它更旧的。
      if (oldestKey === undefined) break;
      const oldest = entries.get(oldestKey);
      if (oldest === undefined) break;
      dropLast(oldestKey, oldest);
      count -= 1;
    }
  };

  /**
   * 为一份身份开一条宿主订阅。
   *
   * 帧先记进 `last` 再分发：某个 listener 抛错不该让「这一 key 的旧值」停在上一帧。
   */
  const openHandle = (key: string, entry: Entry): void => {
    if (disposed || !pageVisible || entry.handle !== undefined || entry.consumers.size === 0) return;
    const handle = stream.subscribeDataset(
      entry.dataset,
      entry.params,
      (event) => {
        remember(key, entry, event);
        for (const consumer of [...entry.consumers]) {
          // 某个 listener 在回调里 dispose 了 store：剩下的不该再收到这一帧。
          if (disposed) break;
          consumer.onData(event);
        }
      },
      (error: DataError) => {
        for (const consumer of [...entry.consumers]) {
          if (disposed) break;
          consumer.onError?.(error);
        }
      },
    );
    entry.handle = handle;
    for (const consumer of entry.consumers) {
      if (consumer.onStatus !== undefined) consumer.statusOff = handle.onStatus(consumer.onStatus);
    }
  };

  /**
   * 一个 listener 离开后的收尾。
   *
   * 还有别的 listener 就不排计时器；最后一个离开才等宽限。隐藏时句柄已经停了，
   * 没有可等的东西，直接按旧值决定条目去留。
   */
  const release = (key: string, entry: Entry): void => {
    cancelRelease(entry);
    if (entry.consumers.size > 0) return;
    if (!pageVisible || entry.handle === undefined) {
      if (idle(entry) && expired(entry)) entries.delete(key);
      return;
    }
    entry.releaseTimer = setTimeout(() => {
      entry.releaseTimer = undefined;
      // 宽限期间有人回来过：这个计时器已经过期，复用中的句柄不能停。
      if (disposed || entry.consumers.size > 0) return;
      stopHandle(entry);
      if (idle(entry) && expired(entry)) entries.delete(key);
    }, graceMs);
  };

  return {
    subscribe(dataset, params, onData, onError, onStatus) {
      if (disposed) return () => {};
      const normalized = normalizeParams(params);
      const key = keyOf(dataset, normalized);
      let entry = entries.get(key);
      if (entry === undefined) {
        entry = {
          dataset,
          params: normalized,
          consumers: new Set(),
          handle: undefined,
          releaseTimer: undefined,
          last: undefined,
          lastAt: undefined,
        };
        entries.set(key, entry);
      }
      const consumer: Consumer = { onData, onError, onStatus, statusOff: undefined };
      entry.consumers.add(consumer);
      // 宽限内回来：撤掉退订计时器，继续用原句柄。
      cancelRelease(entry);
      if (entry.handle === undefined) {
        openHandle(key, entry);
      } else if (onStatus !== undefined) {
        consumer.statusOff = entry.handle.onStatus(onStatus);
      }

      let active = true;
      return () => {
        if (!active) return;
        active = false;
        consumer.statusOff?.();
        consumer.statusOff = undefined;
        if (!entry.consumers.delete(consumer)) return;
        release(key, entry);
      };
    },

    refresh(dataset, params) {
      if (disposed) return;
      entries.get(keyOf(dataset, normalizeParams(params)))?.handle?.refresh();
    },

    peek(dataset, params) {
      if (disposed) return undefined;
      const key = keyOf(dataset, normalizeParams(params));
      const entry = entries.get(key);
      if (entry === undefined || entry.last === undefined) return undefined;
      if (expired(entry)) {
        dropLast(key, entry);
        return undefined;
      }
      return entry.last;
    },

    status() {
      return stream.status;
    },

    setPageVisible(visible) {
      if (disposed || visible === pageVisible) return;
      pageVisible = visible;
      if (!visible) {
        // 保留 listeners（需求）与 last（旧值），只把连接让出去。
        for (const entry of entries.values()) {
          cancelRelease(entry);
          stopHandle(entry);
        }
        return;
      }
      for (const [key, entry] of entries) {
        if (entry.consumers.size > 0) openHandle(key, entry);
      }
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      for (const entry of entries.values()) {
        cancelRelease(entry);
        stopHandle(entry);
      }
      entries.clear();
    },
  };
}
