/**
 * 按需索引：把 part 与 tail 的**真实覆盖**读进缓存。
 *
 * 只读「还没有索引行」的 part：part 按覆盖区间命名，读一次就够；每次重扫全部 part 会让
 * 一次刷新变成 O(整条序列) 的磁盘读。目录里出现而索引里没有的 part 可能是崩溃窗口
 * （rename 成功、索引未写），所以每次都要补扫。
 *
 * 读不出的 part 返回**文件名区间**作为 `unknown`：不知道里面覆盖了什么，就绝不写索引
 * 假装连续。「未知」与「缺失」在下载端是两件事 —— 前者不该被当作可跳过的空洞。
 *
 * @module dsh-invest/host/lake/indexer
 */

import { stat } from 'node:fs/promises';
import { readPartBars } from './compact.ts';
import { listParts, listSeriesDirs, seriesDir, seriesIdOf, tailPath } from './paths.ts';
import { segmentsOf, type Segment } from './segments.ts';
import { readTail } from './tail.ts';
import { TF_MS, type LakeCache, type SeriesKey, type SeriesTailIndex } from './types.ts';

/** 索引器依赖。 */
export interface IndexerDeps {
  readonly root: string;
  readonly cache: LakeCache;
  readonly warn: (message: string) => void;
}

async function tailIndexOf(root: string, key: SeriesKey, tfMs: number): Promise<SeriesTailIndex> {
  const path = tailPath(root, key);
  const bars = await readTail(path);
  // 空 tail（含文件不存在）写全零：`segments: []` 表示「tail 已清空」，不是「还没索引过」。
  if (bars.length === 0) return { segments: [], rows: 0, bytes: 0, mtime: 0 };
  const info = await stat(path).catch(() => undefined);
  return {
    segments: segmentsOf(bars.map((value) => value.eventTime), tfMs),
    rows: bars.length,
    bytes: info?.size ?? 0,
    mtime: info?.mtimeMs ?? 0,
  };
}

/**
 * 索引一个序列。
 *
 * 顺序：补扫未索引 part → 删掉文件已不在的索引行 → 重算 tail 索引。
 * 索引行的存在性只由目录决定：文件不在了就删；读不出的新 part 没有行可删，只报 unknown。
 *
 * @returns `unknown` 是读不出的 part 的**文件名区间**（不写进覆盖索引）。
 */
export async function indexSeries(deps: IndexerDeps, key: SeriesKey): Promise<{ unknown: Segment[] }> {
  const seriesId = seriesIdOf(key);
  const parts = await listParts(seriesDir(deps.root, key));
  const indexed = new Map(deps.cache.partsOf(seriesId).map((part) => [part.file, part]));
  const present = new Set(parts.map((part) => part.name));
  const tfMs = TF_MS[key.tf];
  const unknown: Segment[] = [];

  for (const part of parts) {
    if (indexed.has(part.name)) continue;
    try {
      const bars = await readPartBars(part.path);
      deps.cache.putPart(seriesId, {
        file: part.name,
        segments: segmentsOf(bars.map((value) => value.eventTime), tfMs),
        rows: bars.length,
        bytes: part.bytes,
        indexedAt: Date.now(),
      });
    } catch (error) {
      unknown.push([part.firstTs, part.lastTs]);
      deps.warn(`[lake] part 读取失败，覆盖记为 unknown ${part.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  for (const file of indexed.keys()) {
    if (!present.has(file)) deps.cache.removePart(seriesId, file);
  }

  deps.cache.setTailIndex(seriesId, await tailIndexOf(deps.root, key, tfMs));
  return { unknown };
}

/**
 * 遍历湖里所有序列目录并逐个索引。
 *
 * @returns `indexed` 是走过的序列数（含只有 tail、没有 part 的序列）。
 */
export async function indexAll(deps: IndexerDeps): Promise<{ indexed: number }> {
  let indexed = 0;
  for await (const key of listSeriesDirs(deps.root)) {
    await indexSeries(deps, key);
    indexed += 1;
  }
  return { indexed };
}
