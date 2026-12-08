/**
 * dataset / scene 最后一帧的 IndexedDB 持久面。
 *
 * 与行情历史的 IndexedDB 分开：历史库存不可变的已收盘序列，这里存「上一次页面看到
 * 的那一帧」。两者都按缓存语义处理 —— 删库、配额满、隐私模式只让下一次重取。
 *
 * 两个 object store：
 *  - `frames`：完整帧（含载荷），键是缓存键；
 *  - `meta`：键、字节数与写入时刻。裁剪只读它，不必把几十 MB 载荷全拉进内存。
 *
 * 上限按「条数 + 单条字节 + 总额 + 年龄」四条守，超限淘汰 `savedAt` 最旧的。
 *
 * @module dsh-invest/client/frame-persistence
 */

import type { DatasetVia } from '../shared/invest/dataset.ts';

/** 一条落盘帧。 */
export interface FrameRecord {
  /** 缓存键：`via + dataset + canonicalParams`（与订阅身份同一份）。 */
  readonly key: string;
  readonly via: DatasetVia;
  readonly dataset: string;
  readonly params: unknown;
  readonly data: unknown;
  readonly asOf: number;
  /** 宿主实际服务的载荷版本；升版前的帧不再回放。 */
  readonly version?: number;
  readonly source?: string;
  readonly degraded?: true;
  /** 写进来的时刻；裁剪与年龄都看它。 */
  readonly savedAt: number;
}

/** 持久面；读失败返回空表，写失败静默。 */
export interface FramePersistence {
  /** 读进上限内的帧（新的在前）；失败返回空表。 */
  load(): Promise<readonly FrameRecord[]>;
  /** 写入/覆盖一批；越界条目丢弃，随后按上限裁剪。 */
  write(records: readonly FrameRecord[]): Promise<void>;
  /** 删掉指定键；失败静默。 */
  remove(keys: readonly string[]): Promise<void>;
  /** 清空整库；失败静默。 */
  clear(): Promise<void>;
}

/** 构造参数。 */
export interface IdbFramePersistenceOptions {
  /** 数据库名；测试可换。 */
  readonly name?: string;
  /** 时钟（测试注入）。 */
  readonly now?: () => number;
  /** 诊断出口；缺省静默。 */
  readonly warn?: (message: string) => void;
}

/** 单条载荷上限；与核心 dataset 的单份载荷上限同值。 */
export const FRAME_DB_MAX_ENTRY_BYTES = 512 * 1024;
/** 最多保留多少条。 */
export const FRAME_DB_MAX_ENTRIES = 512;
/** 整库上限。 */
export const FRAME_DB_MAX_TOTAL_BYTES = 32 * 1024 * 1024;
/** 一条最多能用多久。 */
export const FRAME_DB_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const DEFAULT_DB_NAME = 'dsh-invest:frames';
const DB_VERSION = 1;
const FRAMES_STORE = 'frames';
const META_STORE = 'meta';

/** 落盘的元数据。 */
interface FrameMetaRow {
  readonly key: string;
  readonly bytes: number;
  readonly savedAt: number;
}

/** 浏览器里的 indexedDB；被禁用/不存在时 undefined。 */
function idbOf(): IDBFactory | undefined {
  try {
    return (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  } catch {
    return undefined;
  }
}

/** 一个请求；失败时 reject，由外层统一降级。 */
function requestOf<T>(make: () => IDBRequest): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const request = make();
    request.onsuccess = () => { resolve(request.result as T); };
    request.onerror = () => { reject(request.error ?? new Error('request failed')); };
  });
}

/** 一个容器内的多请求事务；任一失败即 reject。 */
function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => { resolve(); };
    tx.onerror = () => { reject(tx.error ?? new Error('transaction failed')); };
    tx.onabort = () => { reject(tx.error ?? new Error('transaction aborted')); };
  });
}

/** 一条记录占的字节数；按 JSON 的 UTF-8 近似（载荷上限用同一把尺）。 */
function bytesOf(record: FrameRecord): number {
  try {
    return JSON.stringify(record).length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/** 形状检查：不认的行跳过，不连坐整张缓存。 */
function recordOf(row: unknown): FrameRecord | undefined {
  if (typeof row !== 'object' || row === null) return undefined;
  const value = row as Record<string, unknown>;
  if (typeof value['key'] !== 'string' || value['key'] === '') return undefined;
  if (value['via'] !== 'dataset' && value['via'] !== 'scene') return undefined;
  if (typeof value['dataset'] !== 'string' || value['dataset'] === '') return undefined;
  if (typeof value['asOf'] !== 'number' || !Number.isFinite(value['asOf'])) return undefined;
  if (typeof value['savedAt'] !== 'number' || !Number.isFinite(value['savedAt'])) return undefined;
  if (!('data' in value)) return undefined;
  return {
    key: value['key'],
    via: value['via'],
    dataset: value['dataset'],
    params: value['params'] ?? {},
    data: value['data'],
    asOf: value['asOf'],
    savedAt: value['savedAt'],
    ...(typeof value['version'] === 'number' && Number.isFinite(value['version'])
      ? { version: value['version'] }
      : {}),
    ...(typeof value['source'] === 'string' ? { source: value['source'] } : {}),
    ...(value['degraded'] === true ? { degraded: true as const } : {}),
  };
}

/**
 * 造一个 IndexedDB 帧持久面。
 * @param options - 库名、时钟与诊断出口。
 * @returns 持久面；环境没有 IndexedDB 时 undefined。
 */
export function createIdbFramePersistence(
  options: IdbFramePersistenceOptions = {},
): FramePersistence | undefined {
  const factory = idbOf();
  if (factory === undefined) return undefined;
  const name = options.name ?? DEFAULT_DB_NAME;
  const now = options.now ?? (() => Date.now());
  const warn = options.warn ?? (() => {});
  let broken = false;
  let opening: Promise<IDBDatabase | undefined> | undefined;

  const open = (): Promise<IDBDatabase | undefined> => {
    if (broken) return Promise.resolve(undefined);
    if (opening !== undefined) return opening;
    opening = new Promise<IDBDatabase | undefined>((resolve) => {
      let request: IDBOpenDBRequest;
      try {
        request = factory.open(name, DB_VERSION);
      } catch (error) {
        broken = true;
        warn(`帧缓存打开失败：${String(error)}`);
        resolve(undefined);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(FRAMES_STORE)) {
          db.createObjectStore(FRAMES_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          const meta = db.createObjectStore(META_STORE, { keyPath: 'key' });
          meta.createIndex('savedAt', 'savedAt');
        }
      };
      request.onerror = () => {
        broken = true;
        warn(`帧缓存打开失败：${request.error?.message ?? 'unknown'}`);
        resolve(undefined);
      };
      request.onblocked = () => {
        broken = true;
        warn('帧缓存被另一个页面阻塞；本次只用内存。');
        resolve(undefined);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); };
        resolve(db);
      };
    });
    return opening;
  };

  const run = async <T>(work: (db: IDBDatabase) => Promise<T>, fallback: T): Promise<T> => {
    const db = await open();
    if (db === undefined) return fallback;
    try {
      return await work(db);
    } catch (error) {
      warn(`帧缓存读写失败：${error instanceof Error ? error.message : String(error)}`);
      return fallback;
    }
  };

  /** 读全部元数据；坏了按空表。 */
  const metasOf = async (db: IDBDatabase): Promise<FrameMetaRow[]> => {
    const rows = await requestOf<unknown[]>(() => db.transaction(META_STORE, 'readonly').objectStore(META_STORE).getAll());
    const metas: FrameMetaRow[] = [];
    for (const row of rows) {
      if (typeof row !== 'object' || row === null) continue;
      const value = row as Record<string, unknown>;
      if (typeof value['key'] !== 'string') continue;
      if (typeof value['bytes'] !== 'number' || !Number.isFinite(value['bytes'])) continue;
      if (typeof value['savedAt'] !== 'number' || !Number.isFinite(value['savedAt'])) continue;
      metas.push({ key: value['key'], bytes: value['bytes'], savedAt: value['savedAt'] });
    }
    return metas;
  };

  /** 按上限算出要删的键，并真的删掉；返回留下的键。 */
  const prune = async (db: IDBDatabase): Promise<Set<string>> => {
    const metas = await metasOf(db);
    const at = now();
    const kept: FrameMetaRow[] = [];
    const dropped: string[] = [];
    let total = 0;
    for (const meta of metas.sort((left, right) => right.savedAt - left.savedAt)) {
      const dead = at - meta.savedAt > FRAME_DB_MAX_AGE_MS
        || kept.length >= FRAME_DB_MAX_ENTRIES
        || total + meta.bytes > FRAME_DB_MAX_TOTAL_BYTES;
      if (dead) {
        dropped.push(meta.key);
        continue;
      }
      kept.push(meta);
      total += meta.bytes;
    }
    if (dropped.length > 0) {
      const tx = db.transaction([FRAMES_STORE, META_STORE], 'readwrite');
      for (const key of dropped) {
        tx.objectStore(FRAMES_STORE).delete(key);
        tx.objectStore(META_STORE).delete(key);
      }
      await transactionDone(tx);
    }
    return new Set(kept.map((meta) => meta.key));
  };

  return {
    async load() {
      return run(async (db) => {
        const keep = await prune(db);
        if (keep.size === 0) return [] as readonly FrameRecord[];
        const tx = db.transaction([FRAMES_STORE, META_STORE], 'readonly');
        const rows = await requestOf<unknown[]>(() => tx.objectStore(FRAMES_STORE).getAll());
        const records: FrameRecord[] = [];
        for (const row of rows) {
          const record = recordOf(row);
          if (record === undefined || !keep.has(record.key)) continue;
          records.push(record);
        }
        records.sort((left, right) => right.savedAt - left.savedAt);
        return records;
      }, [] as readonly FrameRecord[]);
    },

    async write(records) {
      if (records.length === 0) return;
      await run(async (db) => {
        const tx = db.transaction([FRAMES_STORE, META_STORE], 'readwrite');
        const frames = tx.objectStore(FRAMES_STORE);
        const metas = tx.objectStore(META_STORE);
        for (const record of records) {
          const bytes = bytesOf(record);
          if (bytes > FRAME_DB_MAX_ENTRY_BYTES) continue;
          frames.put(record);
          metas.put({ key: record.key, bytes, savedAt: record.savedAt } satisfies FrameMetaRow);
        }
        await transactionDone(tx);
        await prune(db);
        return undefined;
      }, undefined);
    },

    async remove(keys) {
      if (keys.length === 0) return;
      await run(async (db) => {
        const tx = db.transaction([FRAMES_STORE, META_STORE], 'readwrite');
        for (const key of keys) {
          tx.objectStore(FRAMES_STORE).delete(key);
          tx.objectStore(META_STORE).delete(key);
        }
        await transactionDone(tx);
        return undefined;
      }, undefined);
    },

    async clear() {
      await run(async (db) => {
        const tx = db.transaction([FRAMES_STORE, META_STORE], 'readwrite');
        tx.objectStore(FRAMES_STORE).clear();
        tx.objectStore(META_STORE).clear();
        await transactionDone(tx);
        return undefined;
      }, undefined);
    },
  };
}
