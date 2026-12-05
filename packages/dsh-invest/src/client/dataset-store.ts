/**
 * 浏览器侧的 dataset 订阅账本：refcount / 宽限 / 旧值。
 *
 * data-stream 只认「一条 WS 上的一条订阅」，而同一个 dataset 参数会被多张卡片同时
 * 需要（同一张热榜卡可能出现两次），布局切换时还会「先卸后装」。如果每张卡各订阅
 * 一次，宿主侧的上游请求会随卡片数翻倍；如果卸载即退订，布局重排的瞬间就会把还在
 * 用的订阅打断。所以这里做两件事：
 *  1. **按身份合并**：`dataset + '\0' + canonicalParams(params)` 相同的订阅共用一条
 *     宿主订阅，N 个 listener 挂在同一份帧上。
 *  2. **最后一个 listener 离开后宽限 graceMs**：布局切换、卡片短暂卸载不触发退订；
 *     宽限内回来直接复用原句柄。
 *
 * **页面可见性是消费方的责任**（`use-card-data` 在 `document.visibilityState` 变化时
 * 释放自己的需求）：store 自己没有「暂停整个页面」的开关 —— 那个开关从来没有生产
 * 调用方，留着只会让读代码的人以为后台标签页由这里停。
 *
 * **这里没有读路径，也没有定时器轮询。** 构造选项只给一条推送面，没有 fetch/read
 * 端口；store 能拿到的数据只有 WS 帧与它自己保留的旧值。断线时卡片显示的是
 * `peek` 里那份旧值（`lastTtlMs` 内有效），而不是由一个隐藏的定时器去补拉。
 *
 * @module dsh-invest/client/dataset-store
 */

import { canonicalParams, type DatasetEvent, type DatasetVia } from '../shared/invest/dataset.ts';
import type { DataError } from '../shared/market/result.ts';
import type {
  DataStream,
  DatasetDataHandler,
  DatasetErrorHandler,
  DatasetStreamHandle,
  StreamStatus,
} from './stream-types.ts';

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
  /** 浏览器快照存储；缺省 localStorage，`null` 关闭（测试/隐私模式）。 */
  readonly storage?: DatasetSnapshotStorage | null;
  /** 快照写回延迟（毫秒）；缺省 250，测试可设 0。 */
  readonly snapshotDelayMs?: number;
  /** 快照 TTL；缺省 24h。 */
  readonly snapshotTtlMs?: number;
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
  /**
   * 订阅一个场景（虚拟 dataset）。
   *
   * 与 {@link subscribe} 共用合并、宽限与旧值；身份里带 `scene`，同一个 id
   * 按 dataset 与按场景订阅是两条账。
   */
  subscribeScene(
    scene: string,
    params: unknown,
    onData: DatasetDataHandler,
    onError?: DatasetErrorHandler,
    onStatus?: (status: StreamStatus) => void,
  ): () => void;
  /** 让宿主重读一次这份 dataset；没有活跃句柄时什么也不做。 */
  refresh(dataset: string, params: unknown): void;
  /** 让宿主重读一次这个场景；没有活跃句柄时什么也不做。 */
  refreshScene(scene: string, params: unknown): void;
  /** 这份身份最后收到的一帧（`lastTtlMs` 内）；没有则 undefined。 */
  peek(dataset: string, params: unknown): DatasetEvent | undefined;
  /** 这个场景最后收到的一帧（`lastTtlMs` 内）；没有则 undefined。 */
  peekScene(scene: string, params: unknown): DatasetEvent | undefined;
  /** 页面/market 连接状态；dataset 订阅自己的状态在 `subscribe` 的 `onStatus` 上。 */
  status(): StreamStatus;
  /**
   * 数据面载体换了（mux 端口刚到位或被重装）：停掉现有句柄，按当前 stream 重开。
   *
   * 订阅比载体先建立时，句柄会落在一个永远断开的端口上；不重开就只能等满 12s
   * 首帧超时，把「连接晚到」画成「数据源不可用」。
   */
  reconnect(): void;
  /**
   * 注册一份 dataset 的**快照转换**：落 localStorage 前把历史数组摘掉/替换。
   *
   * 只影响快照，不改内存里的帧；传 `undefined` 撤销。子插件用它把 spark/trends
   * 的持久副本收进历史库，而不是在快照里再留一份。
   */
  setSnapshotTransform?(dataset: string, transform: ((data: unknown) => unknown) | undefined): void;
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
  readonly via: DatasetVia;
  readonly params: unknown;
  readonly consumers: Set<Consumer>;
  handle: DatasetStreamHandle | undefined;
  releaseTimer: ReturnType<typeof setTimeout> | undefined;
  /** 首帧计时器；跟着句柄走，句柄停掉时必须撤掉。 */
  firstFrameTimer: ReturnType<typeof setTimeout> | undefined;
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
 * `via + '\0' + id + '\0' + canonicalParams(params)`。
 *
 * 非法参数落哨兵段而不是 `{}`：把坏身份并进合法身份，会让一张参数写错的卡片
 * 借走另一张卡片的数据。`via` 进键：同一个 id 按 dataset 与按场景订阅是两份账。
 * @param via - 来源（dataset / 场景）。
 * @param id - dataset id 或场景 id。
 * @param params - 已归一化的参数。
 * @returns 合并身份键。
 */
function keyOf(via: DatasetVia, id: string, params: unknown): string {
  return `${via}\u0000${id}\u0000${canonicalParams(params) ?? INVALID_PARAMS}`;
}

/**
 * 造一份浏览器侧账本。
 * @param options - 推送面、宽限/旧值参数与时钟。
 * @returns 订阅面。
 */
/**
 * 浏览器侧 dataset 快照缓存的上限。
 *
 * 行情页/首页的卡片在页面刷新后要等 WS 首帧；首页卡片走的是宿主缓存，dataset 没有。
 * 这里把最后一帧写进 localStorage，`peek` 先给旧值，首帧到了再覆盖。缓存是加速层：
 * 读/写失败都静默，不改变 store 的任何语义。
 */
const SNAPSHOT_PREFIX = 'dsh-invest:dataset:v1:';
const SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000;
const SNAPSHOT_MAX_BYTES = 256 * 1024;
/*
 * 键数上限要装得下「首页 29 条榜 + 十几张卡 + 行情页分区」。40 只够一个页面：
 * 打开热榜轮完几个类目，先看过的榜就被挤掉，回到那一页又变成骨架。
 * 总额按 UTF-16 长度估，留出 localStorage 配额（通常 5 MiB）的余量。
 */
const SNAPSHOT_MAX_KEYS = 120;
const SNAPSHOT_MAX_TOTAL_CHARS = 2 * 1024 * 1024;
const SNAPSHOT_DELAY_MS = 250;

/** localStorage 的最小面（测试注入用）。 */
export interface DatasetSnapshotStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length: number;
  key(index: number): string | null;
}

/** 默认不碰 localStorage：测试/无 DOM 环境返回 undefined。 */
function defaultSnapshotStorage(): DatasetSnapshotStorage | undefined {
  try {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
    if (env?.['VITEST'] === 'true') return undefined;
    const storage = (globalThis as { localStorage?: DatasetSnapshotStorage }).localStorage;
    return storage === undefined ? undefined : storage;
  } catch {
    return undefined;
  }
}

/**
 * 首帧等待上限（规格 §7.2）：超过它就先给一次可重试的失败，订阅不拆。
 *
 * 12s 的来源：宿主侧上游的默认超时是 5–10s，再叠一次重试；比 12s 更短会把「慢但能成」
 * 的正常路径也报成失败。
 */
const FIRST_FRAME_TIMEOUT_MS = 12_000;

export function createDatasetStore(options: DatasetStoreOptions): DatasetStore {
  const stream = options.stream;
  const graceMs = options.graceMs ?? 1_000;
  const lastTtlMs = options.lastTtlMs ?? 30_000;
  const maxKeys = options.maxKeys ?? 50;
  const now = options.now ?? (() => Date.now());
  const storage = options.storage === null ? undefined : (options.storage ?? defaultSnapshotStorage());

  const entries = new Map<string, Entry>();
  let disposed = false;
  const pendingSnapshots = new Map<string, { dataset: string; event: DatasetEvent; savedAt: number }>();
  /** dataset id → 落盘前转换（不常驻，按需注册；见 `setSnapshotTransform`）。 */
  const snapshotTransforms = new Map<string, (data: unknown) => unknown>();
  let snapshotTimer: ReturnType<typeof setTimeout> | undefined;

  /** 停宽限计时器（幂等）。 */
  const cancelRelease = (entry: Entry): void => {
    if (entry.releaseTimer !== undefined) clearTimeout(entry.releaseTimer);
    entry.releaseTimer = undefined;
  };

  /** 没有需求（listener）也没有句柄的条目。 */
  const idle = (entry: Entry): boolean => entry.consumers.size === 0 && entry.handle === undefined;

  /** 读一份快照；过期、坏形状、超限都按没有处理。 */
  const readSnapshot = (key: string): { event: DatasetEvent; savedAt: number } | undefined => {
    if (storage === undefined) return undefined;
    let raw: string | null;
    try {
      raw = storage.getItem(`${SNAPSHOT_PREFIX}${key}`);
    } catch {
      return undefined;
    }
    if (raw === null) return undefined;
    try {
      const parsed = JSON.parse(raw) as {
        data?: unknown;
        asOf?: unknown;
        savedAt?: unknown;
        stale?: unknown;
        source?: unknown;
        degraded?: unknown;
      };
      if (typeof parsed.savedAt !== 'number' || !Number.isFinite(parsed.savedAt)) return undefined;
      const ttl = options.snapshotTtlMs ?? SNAPSHOT_TTL_MS;
      if (now() - parsed.savedAt >= ttl) {
        try { storage.removeItem(`${SNAPSHOT_PREFIX}${key}`); } catch { /* ignore */ }
        return undefined;
      }
      if (typeof parsed.asOf !== 'number' || !Number.isFinite(parsed.asOf)) return undefined;
      if (!('data' in parsed) || parsed.data === undefined) return undefined;
      return {
        event: {
          data: parsed.data,
          asOf: parsed.asOf,
          // 盘上那份不是「刚推来的」：即使保存时是新鲜的，现在也已经旧了。
          stale: true,
          ...(typeof parsed.source === 'string' ? { source: parsed.source } : {}),
          ...(parsed.degraded === true ? { degraded: true as const } : {}),
        },
        savedAt: parsed.savedAt,
      };
    } catch {
      return undefined;
    }
  };

  /**
   * 清掉过期/超额的快照，给新条目腾位置。
   * @param reserve - 这一批将要写入几条；键数上限要给它们留出位置。
   */
  const pruneSnapshots = (reserve: number): void => {
    if (storage === undefined) return;
    const ttl = options.snapshotTtlMs ?? SNAPSHOT_TTL_MS;
    const max = Math.max(1, SNAPSHOT_MAX_KEYS);
    const rows: Array<{ key: string; savedAt: number; chars: number }> = [];
    try {
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (key === null || !key.startsWith(SNAPSHOT_PREFIX)) continue;
        const raw = storage.getItem(key) ?? '';
        let savedAt = 0;
        try {
          const parsed = JSON.parse(raw) as { savedAt?: unknown };
          savedAt = typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt) ? parsed.savedAt : 0;
        } catch { /* 坏条目按最旧处理 */ }
        if (savedAt > 0 && now() - savedAt >= ttl) {
          storage.removeItem(key);
          index -= 1;
          continue;
        }
        rows.push({ key, savedAt, chars: raw.length });
      }
      rows.sort((left, right) => left.savedAt - right.savedAt);
      let total = rows.reduce((sum, row) => sum + row.chars, 0);
      while (rows.length + Math.max(0, reserve) > max || total > SNAPSHOT_MAX_TOTAL_CHARS) {
        const oldest = rows.shift();
        if (oldest === undefined) break;
        total -= oldest.chars;
        storage.removeItem(oldest.key);
      }
    } catch {
      /* 存储不可用：缓存关闭，不影响读 */
    }
  };

  const flushSnapshots = (): void => {
    snapshotTimer = undefined;
    if (storage === undefined || pendingSnapshots.size === 0) return;
    const batch = [...pendingSnapshots.entries()];
    pendingSnapshots.clear();
    pruneSnapshots(batch.length);
    for (const [key, entry] of batch) {
      const transform = snapshotTransforms.get(entry.dataset);
      const data = transform === undefined ? entry.event.data : transform(entry.event.data);
      const payload = JSON.stringify({
        data,
        asOf: entry.event.asOf,
        ...(entry.event.stale === true ? { stale: true } : {}),
        ...(entry.event.source === undefined ? {} : { source: entry.event.source }),
        ...(entry.event.degraded === true ? { degraded: true } : {}),
        savedAt: entry.savedAt,
      });
      if (payload.length > SNAPSHOT_MAX_BYTES) continue;
      try {
        storage.setItem(`${SNAPSHOT_PREFIX}${key}`, payload);
      } catch {
        try { storage.removeItem(`${SNAPSHOT_PREFIX}${key}`); } catch { /* ignore */ }
      }
    }
  };

  const scheduleSnapshot = (dataset: string, key: string, event: DatasetEvent): void => {
    if (storage === undefined || disposed) return;
    pendingSnapshots.set(key, { dataset, event, savedAt: now() });
    if (snapshotTimer !== undefined) return;
    snapshotTimer = setTimeout(flushSnapshots, options.snapshotDelayMs ?? SNAPSHOT_DELAY_MS);
  };

  /** 旧值缺失或已过 `lastTtlMs`。 */
  const expired = (entry: Entry): boolean =>
    entry.lastAt === undefined || now() - entry.lastAt >= lastTtlMs;

  /** 丢掉条目的旧值；已经空闲就顺手删掉整个条目。 */
  const dropLast = (key: string, entry: Entry): void => {
    entry.last = undefined;
    entry.lastAt = undefined;
    if (idle(entry)) entries.delete(key);
  };

  /** 撤掉首帧计时器（句柄停掉/换端口时都要撤，否则旧计时器会误报一次失败）。 */
  const clearFirstFrame = (entry: Entry): void => {
    if (entry.firstFrameTimer === undefined) return;
    clearTimeout(entry.firstFrameTimer);
    entry.firstFrameTimer = undefined;
  };

  /**
   * 摘掉状态转发再停句柄。
   *
   * 宽限只是「暂时不要」，不是数据源故障；如果让 `stop()` 的终态 `down` 透给
   * 卡片，用户切个标签页就会看到一次假故障。
   */
  const stopHandle = (entry: Entry): void => {
    clearFirstFrame(entry);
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
    scheduleSnapshot(entry.dataset, key, event);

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
    if (disposed || entry.handle !== undefined || entry.consumers.size === 0) return;
    /*
     * 首帧计时器（规格 §7.2）：订阅开出去 12s 还没有一帧，就给一次**可重试的失败**，
     * 但**不拆订阅** —— 下一帧到了卡片自己会好。
     *
     * 没有它的时候，「上游很慢」和「订阅根本没建起来」在界面上长得一模一样：都是转圈。
     * 计时器只报一次：反复报同一件事只会把界面的重试按钮刷成噪音。
     */
    clearFirstFrame(entry);
    entry.firstFrameTimer = setTimeout(() => {
      entry.firstFrameTimer = undefined;
      if (disposed || entry.consumers.size === 0) return;
      const error = {
        code: 'upstream-error' as const,
        message: `${entry.dataset} 还没有数据（首帧超过 ${String(FIRST_FRAME_TIMEOUT_MS / 1_000)}s）`,
        retryable: true,
      };
      for (const consumer of [...entry.consumers]) {
        if (disposed) break;
        try {
          consumer.onError?.(error);
        } catch {
          /* 一个 listener 抛错不影响其它 listener */
        }
      }
    }, FIRST_FRAME_TIMEOUT_MS);
    const handle = stream.subscribeDataset(
      entry.dataset,
      entry.params,
      entry.via,
      (event) => {
        clearFirstFrame(entry);
        remember(key, entry, event);
        for (const consumer of [...entry.consumers]) {
          // 某个 listener 在回调里 dispose 了 store：剩下的不该再收到这一帧。
          if (disposed) break;
          /*
           * 逐 listener 隔离：一张卡渲染时抛错不该让同一 key 的其它卡丢掉这一帧
           * （与 `registry` 的 notify 同一条纪律）。
           */
          try {
            consumer.onData(event);
          } catch {
            /* 该 listener 自己的问题，store 没有可报的上下文 */
          }
        }
      },
      (error: DataError) => {
        clearFirstFrame(entry);
        for (const consumer of [...entry.consumers]) {
          if (disposed) break;
          try {
            consumer.onError?.(error);
          } catch {
            /* 同上：一个 listener 抛错不影响其它 listener 收到失败 */
          }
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
   * 还有别的 listener 就不排计时器；最后一个离开才等宽限。
   */
  const release = (key: string, entry: Entry): void => {
    cancelRelease(entry);
    if (entry.consumers.size > 0) return;
    if (entry.handle === undefined) {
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

  /**
   * 一条订阅（dataset 或场景）的实现；两个入口只是把 `via` 钉死。
   * @param via - 来源。
   * @param id - dataset id 或场景 id。
   * @param params - 调用方给的参数。
   * @param onData - 每帧。
   * @param onError - 宿主拒绝这条订阅时调用。
   * @param onStatus - 这条订阅自己的状态。
   * @returns 退订。
   */
  function subscribeAt(
    via: DatasetVia,
    id: string,
    params: unknown,
    onData: DatasetDataHandler,
    onError: DatasetErrorHandler | undefined,
    onStatus: ((status: StreamStatus) => void) | undefined,
  ): () => void {
    /*
     * dispose 之后**不能静默返回空退订**：调用方只会看到 12s 之后的首帧超时，
     * 那是「上游慢」的形状。这条状态明确说清是页面侧的账本没了，可重试。
     */
    if (disposed) {
      onStatus?.('down');
      onError?.({
        code: 'upstream-error',
        message: `${id} 的页面数据账本已卸载(宿主正在重载),稍后重试`,
        retryable: true,
      });
      return () => {};
    }
    const normalized = normalizeParams(params);
    const key = keyOf(via, id, normalized);
    let entry = entries.get(key);
    if (entry === undefined) {
      entry = {
        dataset: id,
        via,
        params: normalized,
        consumers: new Set(),
        handle: undefined,
        releaseTimer: undefined,
        firstFrameTimer: undefined,
        last: undefined,
        lastAt: undefined,
      };
      entries.set(key, entry);
    }
    const consumer: Consumer = { onData, onError, onStatus, statusOff: undefined };
    entry.consumers.add(consumer);
    // 宽限内回来：撤掉退订计时器，继续用原句柄。
    cancelRelease(entry);
    if (entry.last === undefined) {
      const cached = readSnapshot(key);
      if (cached !== undefined) {
        entry.last = cached.event;
        // 内存里保留一段以旧值兜底；新鲜度由事件自己的 stale 表达，不靠 lastAt。
        entry.lastAt = now();
      }
    }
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
  }

  /** 一个 id 的旧值（dataset 或场景）。 */
  function peekAt(via: DatasetVia, id: string, params: unknown): DatasetEvent | undefined {
    if (disposed) return undefined;
    const key = keyOf(via, id, normalizeParams(params));
    const entry = entries.get(key);
    if (entry === undefined) {
      return readSnapshot(key)?.event;
    }
    if (entry.last === undefined) {
      const cached = readSnapshot(key);
      if (cached === undefined) return undefined;
      entry.last = cached.event;
      entry.lastAt = now();
      return cached.event;
    }
    if (expired(entry)) {
      dropLast(key, entry);
      return undefined;
    }
    return entry.last;
  }

  return {
    subscribe(dataset, params, onData, onError, onStatus) {
      return subscribeAt('dataset', dataset, params, onData, onError, onStatus);
    },

    subscribeScene(scene, params, onData, onError, onStatus) {
      return subscribeAt('scene', scene, params, onData, onError, onStatus);
    },

    refresh(dataset, params) {
      if (disposed) return;
      entries.get(keyOf('dataset', dataset, normalizeParams(params)))?.handle?.refresh();
    },

    refreshScene(scene, params) {
      if (disposed) return;
      entries.get(keyOf('scene', scene, normalizeParams(params)))?.handle?.refresh();
    },

    peek(dataset, params) {
      return peekAt('dataset', dataset, params);
    },

    peekScene(scene, params) {
      return peekAt('scene', scene, params);
    },

    status() {
      return stream.status;
    },

    reconnect() {
      if (disposed) return;
      /*
       * 只重开已有句柄：没有消费者的条目本来就不该占着上游；旧值（`last`）留着，
       * 重开后的首帧到了再覆盖。
       */
      for (const [key, entry] of [...entries]) {
        if (entry.handle === undefined) continue;
        stopHandle(entry);
        openHandle(key, entry);
      }
    },

    setSnapshotTransform(dataset, transform) {
      const key = dataset.trim();
      if (key === '') return;
      if (transform === undefined) snapshotTransforms.delete(key);
      else snapshotTransforms.set(key, transform);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      if (snapshotTimer !== undefined) clearTimeout(snapshotTimer);
      snapshotTimer = undefined;
      flushSnapshots();
      for (const entry of entries.values()) {
        cancelRelease(entry);
        stopHandle(entry);
      }
      entries.clear();
    },
  };
}
