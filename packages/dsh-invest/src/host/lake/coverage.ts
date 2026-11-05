/**
 * 序列覆盖：唯一覆盖规则。
 *
 * 两件事分开：
 * - {@link coverageOf} 是 `record.ts` / `read.ts` 用的**首尾摘要**，只看文件名与 tail。
 * - {@link resolveCoverage} 是 API 与调度器共用的**逐段覆盖**：先补索引（`indexSeries`），
 *   再取 `series_part` + `series_tail` 的真实段做段代数。
 *
 * 后者的判定顺序是「不知道 > 有数据 > 缺失」：读不出的 part 只能记 unknown，绝不因为
 * 旁边的 part 连续就算它连续 —— 补洞正是下载要做的事，把 unknown 折成 missing 会让
 * 它被当作可重取的空洞，把 unknown 折成 covered 会让它永远不重取。目录没读全时同理：
 * 索引里没有的区间只是「没看到」，整个查询区间都记 unknown。
 *
 * @module dsh-invest/host/lake/coverage
 */

import { seriesPathOf, type CheckRow } from './checks.ts';
import { indexSeries, type IndexerDeps } from './indexer.ts';
import { openRanges } from './market.ts';
import { listParts, seriesDir, seriesIdOf, tailPath } from './paths.ts';
import { clipSegments, mergeSegments, subtractSegments, type Segment } from './segments.ts';
import { tailFacts } from './tail.ts';
import type { SeriesKey } from './types.ts';
import type { MarketCalendar } from './venues/types.ts';

/** 一个序列的覆盖。 */
export interface SeriesCoverage {
  readonly firstTs: number;
  readonly lastTs: number;
  readonly parts: number;
  readonly tailRows: number;
  readonly bytes: number;
}

/**
 * 一段区间的状态。
 *
 * 判定顺序（唯一实现，见 {@link resolveCoverage}）：
 * `unknown` > `covered` > `verified-empty` > `closed` > `missing`。
 */
export type CoverageStatus = 'covered' | 'missing' | 'verified-empty' | 'closed' | 'unknown';

/** 覆盖解析的一段（两端闭）。 */
export interface CoverageSegment {
  readonly from: number;
  readonly to: number;
  readonly status: CoverageStatus;
  /** 供 UI 解释状态的一句话（`verified-empty` / `closed` 会带）。 */
  readonly reason?: string;
}

/**
 * 覆盖解析依赖：与索引器共用同一个形状（`warn` 报告补索引时的坏 part）。
 *
 * `checks` / `calendar` 可缺省：缺省时只判 `covered` / `unknown` / `missing`（补索引
 * 这类调用点不需要台账）。给了就把 `verified-empty` / `closed` 插进同一条优先级链，
 * 而不是让调用点自己再算一遍覆盖。
 */
export type CoverageDeps = Pick<IndexerDeps, 'root' | 'cache' | 'warn'> & {
  /** 该市场的有效日历（注册日历 + `calendar.csv` 覆盖）；缺省不判休市。 */
  readonly calendar?: MarketCalendar;
  /** 该市场的缺口台账（`readChecks` 的结果）；缺省不判已核对。 */
  readonly checks?: readonly CheckRow[];
};


/** 读覆盖摘要；两者都空返回 `undefined`。 */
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

/**
 * 解析一个区间内的逐段覆盖。
 *
 * 先补索引再读索引：`unknown` 是这次补索引**读不出的 part** 的文件名区间，只用于本次
 * 判定，不写进覆盖索引。输出按时间排序，同状态相接的段已经并成一段；不同状态可以在
 * 端点相接（闭区间表示不了开区间）。
 *
 * 优先级是**一条链**（spec §4.3），后面的状态只能落在前面的状态没占住的区间上：
 * `unknown` → `covered` → `verified-empty`（台账里 `verified=true` 且覆盖该段）→
 * `closed`（日历休市）→ `missing`。于是「有数据」永远压过「应当为空」的断言，
 * 断言压过日历（用户核对过的不再被当成休市），而三者的并集就是整段查询区间。
 *
 * **NEVER CALL WHILE HOLDING THE SERIES LOCK.** `indexSeries` 会取
 * `withSeriesLock(seriesId)`，而锁**不可重入**：在 `recordBars` / `compactSeries` 的锁内
 * 调用本函数会永久等待。需要复用覆盖时，先在锁外解析，或拆分出不取锁的读侧。
 *
 * 目录没读全（`IndexResult.complete === false`）时整个查询区间返回 `unknown`：索引里没有
 * 的行可能只是没列出来，判成 `missing` 会让下载端去重取、同名覆盖写还会吃掉读不出的文件。
 *
 * @param deps - 湖根、缓存、告警出口，可选的有效日历与缺口台账。
 * @param key - 序列键。
 * @param range - 查询区间（两端闭）。
 * @returns 五种状态的段；`from > to` 返回空数组。
 */
export async function resolveCoverage(
  deps: CoverageDeps,
  key: SeriesKey,
  range: { from: number; to: number },
): Promise<CoverageSegment[]> {
  if (range.from > range.to) return [];

  const { unknown, complete } = await indexSeries(deps, key);
  if (!complete) return [{ from: range.from, to: range.to, status: 'unknown' }];

  const seriesId = seriesIdOf(key);
  const indexed = [
    ...deps.cache.partsOf(seriesId).flatMap((part) => part.segments),
    ...(deps.cache.tailIndex(seriesId)?.segments ?? []),
  ];

  // unknown 优先：它的文件名区间可能压到另一个 part 的覆盖上，而那块时间「我们不知道」。
  const unknownSegments = clipSegments(unknown, range);
  const covered = subtractSegments(clipSegments(indexed, range), unknownSegments);
  const whole: Segment[] = [[range.from, range.to]];
  const withData = mergeSegments([...covered, ...unknownSegments]);

  const rest = subtractSegments(whole, withData);
  const verifiedEmpty = deps.checks === undefined
    ? []
    : subtractSegments(
      clipSegments(checkSegmentsOf(deps.checks, key), range),
      withData,
    );
  const closed = deps.calendar === undefined
    ? []
    : subtractSegments(
      subtractSegments(whole, openRangesOf(deps.calendar, range)),
      mergeSegments([...withData, ...verifiedEmpty]),
    );
  const missing = subtractSegments(
    rest,
    mergeSegments([...verifiedEmpty, ...closed]),
  );

  const segments: CoverageSegment[] = [
    ...covered.map(([from, to]) => ({ from, to, status: 'covered' as const })),
    ...verifiedEmpty.map(([from, to]) => ({
      from,
      to,
      status: 'verified-empty' as const,
      reason: '缺口已核对',
    })),
    ...closed.map(([from, to]) => ({ from, to, status: 'closed' as const, reason: '日历休市' })),
    ...unknownSegments.map(([from, to]) => ({ from, to, status: 'unknown' as const })),
    ...missing.map(([from, to]) => ({ from, to, status: 'missing' as const })),
  ];
  return segments.sort((left, right) => left.from - right.from || left.to - right.to);
}

/**
 * 台账里对该序列已核对过的段。
 *
 * 只认 `verified=true`：`false` 的行是候选（「可能没有、还没核对」），拿它跳过下载
 * 就等于把没验证的猜测当成事实。系列身份按 `seriesPath`（缺省按目录口径补）比对，
 * 所以同一市场的另一个 kind/tf 不会被顺带标成已核对。
 */
function openRangesOf(calendar: MarketCalendar, range: { from: number; to: number }): Segment[] {
  return openRanges({ calendar }, range).map((open) => [open.from, open.to] as const);
}

function checkSegmentsOf(checks: readonly CheckRow[], key: SeriesKey): Segment[] {
  const expected = [key.venue, key.marketType, key.symbol, key.kind, key.tf].join('/');
  return mergeSegments(
    checks
      .filter((row) => row.verified
        && row.kind === key.kind
        && row.timeframe === key.tf
        && seriesPathOf(row) === expected)
      .map((row) => [row.from, row.to] as const),
  );
}

