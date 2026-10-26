/**
 * 序列覆盖：part 文件名区间 ∪ tail 首尾。
 *
 * **不打开 parquet**：part 的覆盖写在文件名里，这正是「覆盖真源 = 文件名」的用处。
 *
 * @module dsh-invest/host/lake/coverage
 */

import { listParts, tailPath, seriesDir } from './paths.ts';
import { tailFacts } from './tail.ts';
import type { SeriesKey } from './types.ts';

/** 一个序列的覆盖。 */
export interface SeriesCoverage {
  readonly firstTs: number;
  readonly lastTs: number;
  readonly parts: number;
  readonly tailRows: number;
  readonly bytes: number;
}

/** 读覆盖；两者都空返回 `undefined`。 */
export async function coverageOf(root: string, key: SeriesKey): Promise<SeriesCoverage | undefined> {
  const parts = await listParts(seriesDir(root, key));
  const facts = await tailFacts(tailPath(root, key));
  const hasTail = facts !== undefined && facts.rows > 0;
  if (parts.length === 0 && !hasTail) return undefined;

  const firstTs = parts.length > 0 ? parts[0]!.firstTs : facts!.first;
  const lastTs = hasTail ? facts!.last : parts[parts.length - 1]!.lastTs;
  return {
    firstTs,
    lastTs,
    parts: parts.length,
    tailRows: hasTail ? facts!.rows : 0,
    bytes: parts.reduce((sum, part) => sum + part.bytes, 0) + (facts?.bytes ?? 0),
  };
}
