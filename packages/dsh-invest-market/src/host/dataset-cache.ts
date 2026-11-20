/**
 * 行情快照的宿主缓存：`$DSH_HOME/invest/market/datasets.sqlite`。
 *
 * 它不是读路径、不是调度器：只保存「上一次页面看到的那一帧」，让重新打开行情页时
 * 先有东西可画。真正的取数仍然只有 dataset 订阅一条路。
 *
 * 四条故障语义与首页卡片缓存同一条纪律：
 *
 * 1. **读不造东西。** 库文件/表缺失时给空表；读路径不 `mkdir`、不建表。
 * 2. **坏库只读成不可用。** 打不开 / 坏行 / JSON 不认时给 `unavailable` + 空表，
 *    页面退回「等推送」，而不是整页起不来。单条坏行只跳过它，不连坐整张缓存。
 * 3. **写是整批事务。** 一次写回的多条条目要么全落，要么全不落；裁剪与 upsert 同一
 *    事务里完成，不会留下「新数据但旧的还没删」的中间态。
 * 4. **有界。** 条目数、单条字节、年龄三个上限都在这里守；客户端只负责把帧送来。
 *
 * @module dsh-invest-market/host/dataset-cache
 */

import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  MARKET_CACHE_MAX_AGE_MS,
  MARKET_CACHE_MAX_ENTRIES,
  MARKET_CACHE_MAX_ENTRY_BYTES,
  MARKET_CACHE_MAX_TOTAL_BYTES,
  MARKET_CACHE_VERSION,
  MARKET_CACHE_WRITE_LIMIT,
  canonicalCacheParams,
  cacheBytesOf,
  isPlainParams,
  type MarketCacheRecord,
  type MarketCacheSnapshot,
  type MarketCacheWrite,
} from '../shared/dataset-cache.ts';

/** 宿主缓存面。写失败一律抛出，由路由折成 503。 */
export interface MarketCacheDb {
  /** 读整表；缺表给空表，坏库给 `unavailable` + 空表。 */
  read(): Promise<MarketCacheSnapshot>;
  /** 写入/覆盖一批条目；越界或非法条目抛 {@link BadMarketCacheArgsError}。 */
  write(entries: readonly MarketCacheWrite[]): Promise<{ readonly written: number }>;
  /** 关连接；**幂等**。之后读写抛错。 */
  dispose(): void;
}

/** 造缓存的选项。 */
export interface CreateMarketCacheDbOptions {
  /** 库文件绝对路径（`$DSH_HOME/invest/market/datasets.sqlite`）。 */
  readonly file: string;
  /** 时钟（测试注入）。 */
  readonly now?: () => number;
  /** 条目上限；缺省 {@link MARKET_CACHE_MAX_ENTRIES}。 */
  readonly maxEntries?: number;
  /** 年龄上限；缺省 {@link MARKET_CACHE_MAX_AGE_MS}。 */
  readonly maxAgeMs?: number;
  /** 诊断出口；缺省静默。 */
  readonly warn?: (message: string) => void;
}

/** 参数不合法；路由折成 400 / `bad-args`。 */
export class BadMarketCacheArgsError extends Error {
  readonly code = 'bad-args';

  constructor(message: string) {
    super(message);
    this.name = 'BadMarketCacheArgsError';
  }
}

const DDL = `CREATE TABLE IF NOT EXISTS dataset_cache (
  dataset   TEXT    NOT NULL,
  params    TEXT    NOT NULL,
  version   INTEGER NOT NULL,
  payload   TEXT    NOT NULL,
  as_of     INTEGER NOT NULL,
  cached_at INTEGER NOT NULL,
  PRIMARY KEY (dataset, params)
)`;

const DDL_INDEX = 'CREATE INDEX IF NOT EXISTS dataset_cache_cached_at ON dataset_cache (cached_at)';

const UPSERT = 'INSERT INTO dataset_cache (dataset, params, version, payload, as_of, cached_at)'
  + ' VALUES (?, ?, ?, ?, ?, ?)'
  + ' ON CONFLICT(dataset, params) DO UPDATE SET'
  + ' version = excluded.version, payload = excluded.payload,'
  + ' as_of = excluded.as_of, cached_at = excluded.cached_at';

const SELECT_ALL = 'SELECT dataset, params, payload, as_of, cached_at FROM dataset_cache'
  + ' WHERE version = ? ORDER BY cached_at DESC';

const READ_PRAGMAS = 'PRAGMA busy_timeout = 3000;';
const WRITE_PRAGMAS = 'PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;';

/** 把异常折成一句可读文本（不 value-import 核心的 describeError）。 */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 写锁被别的进程握着：等下一轮，绝不能把好库当坏库改名。 */
function isBusy(error: unknown): boolean {
  return /locked|busy|SQLITE_BUSY/i.test(describeError(error));
}

/** 坏缓存不是用户数据：改名留一份现场后重建，不必让用户手动删。 */
function moveAside(file: string): void {
  const target = `${file}.corrupt-${Date.now()}`;
  try {
    renameSync(file, target);
  } catch {
    return;
  }
  for (const suffix of ['-wal', '-shm']) {
    try {
      renameSync(`${file}${suffix}`, `${target}${suffix}`);
    } catch {
      // 没有 sidecar 是常态。
    }
  }
}

function closeQuietly(db: DatabaseSync): void {
  try {
    db.close();
  } catch {
    // 已经关掉，或者坏到关不上 —— 都不影响结论。
  }
}

/** 一条待写条目的已校验形状。 */
interface PreparedWrite {
  readonly dataset: string;
  readonly params: string;
  readonly payload: string;
  readonly asOf: number;
  readonly cachedAt: number;
}

/** 校验一条写回；不合法整批拒绝，不做部分落库。 */
function prepare(entry: unknown, index: number, now: number): PreparedWrite {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    throw new BadMarketCacheArgsError(`entries[${index}] 必须是对象`);
  }
  const record = entry as Record<string, unknown>;
  const dataset = record['dataset'];
  if (typeof dataset !== 'string' || dataset === '') {
    throw new BadMarketCacheArgsError(`entries[${index}].dataset 必须是非空字符串`);
  }
  const rawParams = record['params'];
  if (rawParams !== undefined && rawParams !== null && !isPlainParams(rawParams)) {
    throw new BadMarketCacheArgsError(`entries[${index}].params 必须是普通对象`);
  }
  const asOf = record['asOf'];
  if (typeof asOf !== 'number' || !Number.isFinite(asOf) || asOf < 0) {
    throw new BadMarketCacheArgsError(`entries[${index}].asOf 必须是非负有限数`);
  }
  const data = record['data'];
  if (data === null || data === undefined) {
    throw new BadMarketCacheArgsError(`entries[${index}].data 不能为空`);
  }
  const bytes = cacheBytesOf(data);
  if (bytes === undefined) {
    throw new BadMarketCacheArgsError(`entries[${index}].data 不能序列化成 JSON`);
  }
  if (bytes > MARKET_CACHE_MAX_ENTRY_BYTES) {
    throw new BadMarketCacheArgsError(
      `entries[${index}].data 超过单条上限 ${MARKET_CACHE_MAX_ENTRY_BYTES} 字节`,
    );
  }
  let payload: string;
  try {
    payload = JSON.stringify(data);
  } catch (error) {
    throw new BadMarketCacheArgsError(`entries[${index}].data 序列化失败(${describeError(error)})`);
  }
  return {
    dataset,
    params: canonicalCacheParams(rawParams),
    payload,
    asOf: Math.trunc(asOf),
    cachedAt: now,
  };
}

/** 读一行；形状不认就跳过（单条坏行不连坐整张缓存）。 */
function recordOf(row: Record<string, unknown>): MarketCacheRecord | undefined {
  const dataset = row['dataset'];
  const rawParams = row['params'];
  const payload = row['payload'];
  const asOf = Number(row['as_of']);
  const cachedAt = Number(row['cached_at']);
  if (typeof dataset !== 'string' || dataset === '') return undefined;
  if (typeof rawParams !== 'string' || typeof payload !== 'string') return undefined;
  if (!Number.isFinite(asOf) || !Number.isFinite(cachedAt)) return undefined;
  let params: unknown;
  let data: unknown;
  try {
    params = JSON.parse(rawParams);
    data = JSON.parse(payload);
  } catch {
    return undefined;
  }
  if (params === null || typeof params !== 'object' || Array.isArray(params)) return undefined;
  if (data === null || data === undefined) return undefined;
  return {
    dataset,
    params: params as Readonly<Record<string, unknown>>,
    data,
    asOf,
    cachedAt,
  };
}

/**
 * 造一个行情快照缓存。
 * @param options - 库路径、上限、时钟与诊断出口。
 * @returns 缓存面。
 */
export function createMarketCacheDb(options: CreateMarketCacheDbOptions): MarketCacheDb {
  const { file } = options;
  const now = options.now ?? (() => Date.now());
  const maxEntries = Math.max(1, options.maxEntries ?? MARKET_CACHE_MAX_ENTRIES);
  const maxAgeMs = Math.max(0, options.maxAgeMs ?? MARKET_CACHE_MAX_AGE_MS);
  const warn = options.warn ?? (() => {});

  let connection: DatabaseSync | undefined;
  let disposed = false;

  function open(mode: 'read' | 'write'): DatabaseSync {
    // 只有写路径能建目录。读一个不存在的路径必须是空表，不能顺手建出来。
    if (mode === 'write') mkdirSync(dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    try {
      db.exec(mode === 'write' ? WRITE_PRAGMAS : READ_PRAGMAS);
      const check = db.prepare('PRAGMA quick_check').get();
      const verdict = String(check?.['quick_check'] ?? '');
      if (verdict !== 'ok') throw new Error(`quick_check 未通过(${verdict || '空结果'})`);
      if (mode === 'write') {
        db.exec(DDL);
        db.exec(DDL_INDEX);
      }
      return db;
    } catch (error) {
      closeQuietly(db);
      throw error;
    }
  }

  function connectionFor(mode: 'read' | 'write'): DatabaseSync {
    if (connection !== undefined) {
      if (mode === 'write') {
        connection.exec(WRITE_PRAGMAS);
        connection.exec(DDL);
        connection.exec(DDL_INDEX);
      }
      return connection;
    }
    const db = open(mode);
    connection = db;
    return db;
  }

  function dropConnection(): void {
    if (connection === undefined) return;
    closeQuietly(connection);
    connection = undefined;
  }

  function assertOpen(): void {
    if (disposed) throw new Error('market dataset cache: DB 已释放');
  }

  return {
    async read() {
      assertOpen();
      if (!existsSync(file)) return { status: 'ready', entries: [] };
      try {
        const db = connectionFor('read');
        const table = db.prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'dataset_cache'",
        ).get();
        if (table === undefined) return { status: 'ready', entries: [] };
        const rows = db.prepare(SELECT_ALL).all(MARKET_CACHE_VERSION) as Record<string, unknown>[];
        const nowAt = now();
        const entries: MarketCacheRecord[] = [];
        let skipped = 0;
        let bytes = 0;
        const encoder = new TextEncoder();
        for (const row of rows) {
          const record = recordOf(row);
          if (record === undefined) {
            skipped += 1;
            continue;
          }
          if (nowAt - record.cachedAt > maxAgeMs) continue;
          const size = typeof row['payload'] === 'string'
            ? encoder.encode(row['payload']).byteLength
            : 0;
          if (bytes + size > MARKET_CACHE_MAX_TOTAL_BYTES) break;
          bytes += size;
          entries.push(record);
        }
        if (skipped > 0) warn(`market dataset cache: 跳过了 ${skipped} 条坏行`);
        return { status: 'ready', entries };
      } catch (error) {
        // 坏库/坏行：给空表与不可用，原文件一个字节都不动。
        dropConnection();
        return { status: 'unavailable', entries: [], detail: describeError(error) };
      }
    },

    async write(input) {
      assertOpen();
      if (!Array.isArray(input)) throw new BadMarketCacheArgsError('entries 必须是数组');
      if (input.length > MARKET_CACHE_WRITE_LIMIT) {
        throw new BadMarketCacheArgsError(`一次最多写 ${MARKET_CACHE_WRITE_LIMIT} 条`);
      }
      const at = now();
      const entries = input.map((entry, index) => prepare(entry, index, at));
      let db: DatabaseSync;
      try {
        db = connectionFor('write');
      } catch (error) {
        // 被锁不是坏库：等下一次。真的打不开才保留现场后重建。
        if (isBusy(error)) throw error;
        dropConnection();
        moveAside(file);
        db = connectionFor('write');
      }
      db.exec('BEGIN IMMEDIATE');
      let committed = false;
      try {
        const statement = db.prepare(UPSERT);
        for (const entry of entries) {
          statement.run(
            entry.dataset,
            entry.params,
            MARKET_CACHE_VERSION,
            entry.payload,
            entry.asOf,
            entry.cachedAt,
          );
        }
        // 旧版本行不再有读者；过期行与超出条目上限的旧行一并裁掉。
        db.prepare('DELETE FROM dataset_cache WHERE version <> ?').run(MARKET_CACHE_VERSION);
        db.prepare('DELETE FROM dataset_cache WHERE cached_at < ?').run(at - maxAgeMs);
        const count = Number(
          (db.prepare('SELECT COUNT(*) AS n FROM dataset_cache').get() as { n?: number } | undefined)?.n ?? 0,
        );
        if (count > maxEntries) {
          db.prepare(
            'DELETE FROM dataset_cache WHERE rowid IN'
            + ' (SELECT rowid FROM dataset_cache ORDER BY cached_at ASC LIMIT ?)',
          ).run(count - maxEntries);
        }
        // 单条有上限不等于整表有界：按写入时间从新到旧累计字节，超出总上限的旧行删掉。
        const sized = db.prepare(
          'SELECT rowid AS rid, LENGTH(CAST(payload AS BLOB)) AS bytes FROM dataset_cache'
          + ' ORDER BY cached_at DESC',
        ).all() as { rid?: number; bytes?: number }[];
        let total = 0;
        const overflow: number[] = [];
        for (const row of sized) {
          total += Number(row.bytes ?? 0);
          if (total > MARKET_CACHE_MAX_TOTAL_BYTES && typeof row.rid === 'number') overflow.push(row.rid);
        }
        if (overflow.length > 0) {
          db.prepare(
            `DELETE FROM dataset_cache WHERE rowid IN (${overflow.map(() => '?').join(', ')})`,
          ).run(...overflow);
        }
        db.exec('COMMIT');
        committed = true;
        return { written: entries.length };
      } finally {
        if (!committed) {
          try {
            db.exec('ROLLBACK');
          } catch {
            // 事务可能已经因为错误自己回滚了。
          }
        }
      }
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      dropConnection();
    },
  };
}
