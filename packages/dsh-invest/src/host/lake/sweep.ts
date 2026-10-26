/**
 * 压实扫描：启动补压 + 定时扫描。
 *
 * 遍历湖里所有序列目录，对非空 tail 按阈值压实、再合并过碎的 part。单序列失败只
 * `warn`，不打断其它序列——一个坏文件不该让整个湖停止压实。
 *
 * @module dsh-invest/host/lake/sweep
 */

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { compactSeries, mergeParts, thresholdReached, type CompactIO } from './compact.ts';
import { coverageOf } from './coverage.ts';
import { listParts, seriesDir, seriesIdOf, tailPath } from './paths.ts';
import { tailFacts } from './tail.ts';
import { DATA_KINDS, TIMEFRAMES, type LakeCache, type SeriesKey } from './types.ts';

/** 扫描依赖。 */
export interface SweepDeps {
  readonly root: string;
  readonly cache: LakeCache;
  readonly now?: () => number;
  readonly warn: (message: string) => void;
  /** 启动补压：忽略阈值。 */
  readonly force?: boolean;
  readonly io?: CompactIO;
  /** 测试注入。 */
  readonly compact?: typeof compactSeries;
}

interface Candidate {
  readonly key: SeriesKey;
}

async function dirs(path: string): Promise<string[]> {
  const entries = await readdir(path, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('_')).map((entry) => entry.name);
}

async function* walk(root: string): AsyncGenerator<Candidate> {
  for (const venue of await dirs(root)) {
    for (const marketType of await dirs(join(root, venue))) {
      for (const symbol of await dirs(join(root, venue, marketType))) {
        for (const kind of DATA_KINDS) {
          for (const tf of TIMEFRAMES) {
            const key: SeriesKey = { venue, marketType, symbol, kind, tf };
            const entries = await readdir(seriesDir(root, key)).catch(() => undefined);
            if (entries !== undefined) yield { key };
          }
        }
      }
    }
  }
}

/** 扫一遍。 */
export async function sweepCompaction(deps: SweepDeps): Promise<{ compacted: number; merged: number }> {
  const now = deps.now ?? Date.now;
  const compact = deps.compact ?? compactSeries;
  let compacted = 0;
  let merged = 0;
  for await (const { key } of walk(deps.root)) {
    try {
      const facts = await tailFacts(tailPath(deps.root, key));
      if (facts === undefined || facts.rows === 0) continue;
      const state = deps.cache.seriesState(seriesIdOf(key));
      const lastCompactedAt = state?.lastCompactedAt ?? 0;
      if (!deps.force && !thresholdReached({ rows: facts.rows, bytes: facts.bytes }, lastCompactedAt, now())) continue;

      const part = await compact({ root: deps.root, now, ...(deps.io === undefined ? {} : { io: deps.io }) }, key);
      if (part === null) continue;
      compacted += 1;
      const coverage = await coverageOf(deps.root, key);
      if (coverage !== undefined) {
        deps.cache.setFacts(seriesIdOf(key), {
          firstTs: coverage.firstTs,
          lastTs: coverage.lastTs,
          parts: coverage.parts,
          tailRows: coverage.tailRows,
          tailBytes: 0,
          tailMtime: 0,
        });
      }
      deps.cache.markCompacted(seriesIdOf(key), now());

      const countBefore = (await listParts(seriesDir(deps.root, key))).length;
      const parts = await mergeParts({ root: deps.root, ...(deps.io === undefined ? {} : { io: deps.io }) }, key);
      if (parts.length < countBefore) merged += 1;
    } catch (error) {
      deps.warn(`[lake] 压实失败 ${seriesIdOf(key)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { compacted, merged };
}
