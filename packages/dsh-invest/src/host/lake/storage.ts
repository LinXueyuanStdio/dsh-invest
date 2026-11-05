/**
 * 存储面的事实汇总：`GET /lake/storage` 的唯一实现。
 *
 * 只走库与盘上的真实文件：`listSeriesDirs` 遍历序列目录、`listParts` 统计 part、
 * `stat` 统计 tail、缓存给 `dbBytes`。**不统计 `_meta` 旁车文件** —— 湖没有每序列
 * 的旁车（覆盖索引在 SQLite 的 `series_part` / `series_tail` 里），把 `_meta` 目录
 * 算进「序列占用」会让用户以为删序列能腾出那部分空间。`_meta` 自己的字节在
 * `bytes.meta` 里如实写 0，保留这个桶是为了 wire 形状不随版本漂移。
 *
 * `unknown` 的口径是「part 在盘上、但覆盖索引里没有与它一致的行」（缺行、或
 * bytes/mtime 已过期）。这正是 `POST /lake/reindex` 能消掉的未知：索引补上之后
 * 这些 part 才有可信的覆盖。`unindexed` 是整条序列一行索引都没有。
 *
 * @module dsh-invest/host/lake/storage
 */

import { stat, statfs } from 'node:fs/promises';
import { thresholdReached } from './compact.ts';
import { listParts, listSeriesDirs, seriesDir, seriesIdOf, tailPath } from './paths.ts';
import { tailFacts } from './tail.ts';
import type { LakeCache, SeriesKey } from './types.ts';

/** 存储汇总依赖。 */
export interface StorageDeps {
  readonly root: string;
  readonly cache: LakeCache;
  readonly now?: () => number;
}

/** 字节分解。 */
export interface StorageBytes {
  readonly parts: number;
  readonly tail: number;
  readonly cache: number;
  /** 恒 0：没有每序列旁车文件（见模块注释）。 */
  readonly meta: number;
  readonly total: number;
}

/** 一个市场的占用。 */
export interface MarketStorage {
  readonly venue: string;
  readonly marketType: string;
  readonly series: number;
  readonly bytes: { readonly parts: number; readonly tail: number; readonly total: number };
  /** 盘上存在、但索引行缺失或过期的 part 数（reindex 可消）。 */
  readonly unknownParts: number;
  readonly unindexedSeries: number;
}

/** 一条待压实候选。 */
export interface CompactionCandidate {
  readonly seriesId: string;
  readonly tailRows: number;
  readonly tailBytes: number;
  readonly lastCompactedAt: number;
}

/** `GET /lake/storage` 的数据部分。 */
export interface StorageSnapshot {
  readonly bytes: StorageBytes;
  readonly markets: readonly MarketStorage[];
  readonly compaction: {
    readonly candidates: readonly CompactionCandidate[];
    readonly count: number;
    readonly tailBytes: number;
  };
  readonly cache: { readonly bytes: number; readonly series: number };
  readonly series: {
    readonly total: number;
    readonly indexed: number;
    readonly unindexed: number;
    readonly unknown: number;
  };
  /** 湖根所在卷的可用字节；取不到（卷/权限/平台）时为 `null`。 */
  readonly freeBytes: number | null;
}

/** 汇总一次。 */
export async function storageSnapshot(deps: StorageDeps): Promise<StorageSnapshot> {
  const now = deps.now ?? Date.now;
  const markets = new Map<string, { venue: string; marketType: string; series: number; parts: number; tail: number; unknownParts: number; unindexedSeries: number }>();
  const candidates: CompactionCandidate[] = [];
  let partBytes = 0;
  let tailBytes = 0;
  let total = 0;
  let indexed = 0;
  let unindexed = 0;
  let unknown = 0;

  for await (const key of listSeriesDirs(deps.root)) {
    total += 1;
    const seriesId = seriesIdOf(key);
    const parts = await listParts(seriesDir(deps.root, key));
    const tail = await tailInfo(deps, key);
    const cacheRows = new Map(deps.cache.partsOf(seriesId).map((row) => [row.file, row]));
    let seriesUnknown = 0;
    for (const part of parts) {
      const row = cacheRows.get(part.name);
      if (row === undefined || row.bytes !== part.bytes || row.mtime !== part.mtimeMs) {
        seriesUnknown += 1;
      }
    }
    const hasIndex = cacheRows.size > 0 || deps.cache.tailIndex(seriesId) !== undefined;
    if (hasIndex) indexed += 1; else unindexed += 1;
    unknown += seriesUnknown;

    const partsOfSeries = parts.reduce((sum, part) => sum + part.bytes, 0);
    partBytes += partsOfSeries;
    tailBytes += tail.bytes;
    const bucketKey = `${key.venue}:${key.marketType}`;
    const bucket = markets.get(bucketKey) ?? {
      venue: key.venue,
      marketType: key.marketType,
      series: 0,
      parts: 0,
      tail: 0,
      unknownParts: 0,
      unindexedSeries: 0,
    };
    bucket.series += 1;
    bucket.parts += partsOfSeries;
    bucket.tail += tail.bytes;
    bucket.unknownParts += seriesUnknown;
    if (!hasIndex) bucket.unindexedSeries += 1;
    markets.set(bucketKey, bucket);

    if (tail.rows > 0) {
      const state = deps.cache.seriesState(seriesId);
      const lastCompactedAt = state?.lastCompactedAt ?? 0;
      if (thresholdReached({ rows: tail.rows, bytes: tail.bytes }, lastCompactedAt, now())) {
        candidates.push({ seriesId, tailRows: tail.rows, tailBytes: tail.bytes, lastCompactedAt });
      }
    }
  }

  candidates.sort((left, right) =>
    right.tailBytes - left.tailBytes || compareText(left.seriesId, right.seriesId));
  const cacheBytes = deps.cache.dbBytes();
  const marketList = [...markets.values()]
    .sort((left, right) => compareText(left.venue, right.venue) || compareText(left.marketType, right.marketType))
    .map((bucket) => ({
      venue: bucket.venue,
      marketType: bucket.marketType,
      series: bucket.series,
      bytes: { parts: bucket.parts, tail: bucket.tail, total: bucket.parts + bucket.tail },
      unknownParts: bucket.unknownParts,
      unindexedSeries: bucket.unindexedSeries,
    }));

  return {
    bytes: { parts: partBytes, tail: tailBytes, cache: cacheBytes, meta: 0, total: partBytes + tailBytes + cacheBytes },
    markets: marketList,
    compaction: {
      candidates,
      count: candidates.length,
      tailBytes: candidates.reduce((sum, candidate) => sum + candidate.tailBytes, 0),
    },
    cache: { bytes: cacheBytes, series: deps.cache.seriesCount() },
    series: { total, indexed, unindexed, unknown },
    freeBytes: await freeBytesOf(deps.root),
  };
}

/** tail 的字节与行数；缓存水位与文件一致时不再解析整份 JSONL。 */
async function tailInfo(deps: StorageDeps, key: SeriesKey): Promise<{ bytes: number; rows: number }> {
  const path = tailPath(deps.root, key);
  const info = await stat(path).catch(() => undefined);
  if (info === undefined || info.size === 0) return { bytes: 0, rows: 0 };
  const state = deps.cache.seriesState(seriesIdOf(key));
  if (state !== undefined && state.tailBytes === info.size && state.tailMtime === info.mtimeMs) {
    return { bytes: info.size, rows: state.tailRows };
  }
  const facts = await tailFacts(path);
  return { bytes: info.size, rows: facts?.rows ?? 0 };
}

async function freeBytesOf(root: string): Promise<number | null> {
  try {
    const info = await statfs(root);
    return info.bavail * info.bsize;
  } catch {
    return null;
  }
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
