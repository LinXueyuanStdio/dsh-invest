# 行情湖下载管理（Intent / 覆盖 / 调度）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按 v4.1 设计把「静态下载 / 到最新 / 订阅」统一成不可变 Intent，用 SQLite 覆盖索引 + 追加式尝试日志驱动调度，并提供 `/lake/intents`、`/lake/series`、`/lake/markets` 等事实接口。

**Architecture:** 意图（Intent）、暂停（Suppression）、完成终点（Completion）、尝试（Attempt）是四类独立事实；覆盖由 part 的 `eventTime` 段算进 SQLite（可重建），不写任何旁文件；work 每 tick 从「意图 × 覆盖 × 尝试」派生，不落盘；状态与卡片是纯投影。

**Tech Stack:** Node 24 / TypeScript strict / vitest / `node:sqlite` / hyparquet / hyparquet-writer。

**Spec:** `docs/superpowers/specs/2026-11-01-lake-download-api-design.md`（v4.1）

## Global Constraints

- 直接在 `main` 工作；不开 worktree/分支；只提交本任务文件。
- TDD：每个任务先写失败测试，再实现；一个任务一个 commit。
- 只跑本任务测试：`pnpm --filter dsh-invest exec vitest run <file>`；不跑全量套件。
- 湖里**不允许**任何覆盖旁文件（无 `part-*.meta.json`、无 manifest）；part 只有 `.parquet` 与 `tail.jsonl`。
- part 命名保持 `part-<YYYYMMDDTHHMMSSmmm>_<....>.parquet`；文件名区间不参与覆盖判定。
- 索引里没有的 part = `unknown`，不是连续；按需读 parquet 补索引。
- API 时间一律 epoch ms；CSV 磁盘时间 ISO-8601；错误 `{code,message}`。
- 单写者；只读实例的写接口返回 `409 lake-read-only`。
- 不新增依赖；不修改 `packages/dsh-invest` 之外的包。

## Review Focus

- **崩溃窗口**：part 已 rename、索引未写 → 覆盖必须是 `unknown`，不能假装连续；Task 3/4 的测试钉住。
- **part 内有洞**：一个 part 的两段之间是 `missing`，不能被 part 首尾吞掉；Task 1/3/4 钉住。
- **latest 终态**：写 `Completion` 后新 bar 不能让任务复活；未写之前目标终点取 `lastClosedBar`；Task 9/10 钉住。
- **按标的暂停**：同一标的被多个 Intent 覆盖时，一条 symbol 级 Suppression 必须让所有 Intent 都不为它产生 work；Task 8/9 钉住。
- **事实回退**：删除 verified 缺口或改 calendar 后，`projectIntent` 必须把 `done` 回成 `running`；Task 11/14 钉住。

---

### Task 1: 段代数

**Files:**
- Create: `packages/dsh-invest/src/host/lake/segments.ts`
- Test: `packages/dsh-invest/tests/host/lake/segments.spec.ts`

**Interfaces:**
- Produces: `type Segment = readonly [from: number, to: number]`
- Produces: `segmentsOf(times: readonly number[], tfMs: number): Segment[]`
- Produces: `mergeSegments(segments: readonly Segment[]): Segment[]`
- Produces: `subtractSegments(base: readonly Segment[], cut: readonly Segment[]): Segment[]`
- Produces: `clipSegments(segments: readonly Segment[], range: { from: number; to: number }): Segment[]`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest';
import { clipSegments, mergeSegments, segmentsOf, subtractSegments } from '../../../src/host/lake/segments.ts';

const TF = 300_000;
const T0 = Date.UTC(2026, 9, 1);

describe('segments', () => {
  it('相邻 bar 合成一段，洞断成两段', () => {
    expect(segmentsOf([T0, T0 + TF, T0 + 2 * TF], TF)).toEqual([[T0, T0 + 2 * TF]]);
    expect(segmentsOf([T0, T0 + 2 * TF], TF)).toEqual([[T0, T0], [T0 + 2 * TF, T0 + 2 * TF]]);
  });
  it('合并重叠/相接段', () => {
    expect(mergeSegments([[T0, T0 + TF], [T0 + TF, T0 + 2 * TF]])).toEqual([[T0, T0 + 2 * TF]]);
  });
  it('减去缺口与裁剪', () => {
    expect(subtractSegments([[T0, T0 + 10 * TF]], [[T0 + 2 * TF, T0 + 3 * TF]]))
      .toEqual([[T0, T0 + 2 * TF], [T0 + 3 * TF, T0 + 10 * TF]]);
    expect(clipSegments([[T0, T0 + 10 * TF]], { from: T0 + TF, to: T0 + 5 * TF }))
      .toEqual([[T0 + TF, T0 + 5 * TF]]);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/segments.spec.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `segments.ts`**

`segmentsOf` 排序去重后按 `next - prev <= tfMs` 切段；`mergeSegments` 排序后合并 `next.from <= cur.to + tfMs`；`subtractSegments` 逐段切割；`clipSegments` 求交。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/segments.ts packages/dsh-invest/tests/host/lake/segments.spec.ts
git commit -m "feat(lake): 覆盖段代数"
```

---

### Task 2: SQLite part / tail 索引

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/types.ts`
- Modify: `packages/dsh-invest/src/host/lake/cache.ts`
- Test: `packages/dsh-invest/tests/host/lake/cache.spec.ts`

**Interfaces:**
- Produces: `interface SeriesPart { file: string; segments: Segment[]; rows: number; bytes: number; indexedAt: number }`
- Produces: `interface SeriesTailIndex { segments: Segment[]; rows: number; bytes: number; mtime: number }`
- Produces on `LakeCache`: `putPart(seriesId, part): void`、`partsOf(seriesId): SeriesPart[]`、`removePart(seriesId, file): void`、`tailIndex(seriesId): SeriesTailIndex | undefined`、`setTailIndex(seriesId, tail): void`

- [ ] **Step 1: 写失败测试**

```ts
it('part 与 tail 索引可写可读可删', () => {
  const cache = openLakeCache({ path, lakeRoot: root, now });
  cache.putPart('binance:usdm:BTCUSDT:trade:5m', {
    file: 'part-20261001T000000000_20261001T001500000.parquet',
    segments: [[T0, T0 + 900_000]], rows: 4, bytes: 100, indexedAt: T0,
  });
  expect(cache.partsOf('binance:usdm:BTCUSDT:trade:5m')[0]?.segments).toEqual([[T0, T0 + 900_000]]);
  cache.setTailIndex('binance:usdm:BTCUSDT:trade:5m', { segments: [[T0 + 900_000, T0 + 1_200_000]], rows: 1, bytes: 10, mtime: T0 });
  expect(cache.tailIndex('binance:usdm:BTCUSDT:trade:5m')?.rows).toBe(1);
  cache.removePart('binance:usdm:BTCUSDT:trade:5m', 'part-20261001T000000000_20261001T001500000.parquet');
  expect(cache.partsOf('binance:usdm:BTCUSDT:trade:5m')).toEqual([]);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/cache.spec.ts`
Expected: FAIL（方法不存在）

- [ ] **Step 3: 加 DDL 与方法**

`cache.ts` 的 `ddl()` 增加：

```sql
CREATE TABLE IF NOT EXISTS series_part(
  series_id TEXT NOT NULL, file TEXT NOT NULL, segments TEXT NOT NULL,
  rows INTEGER NOT NULL, bytes INTEGER NOT NULL, indexed_at INTEGER NOT NULL,
  PRIMARY KEY(series_id, file)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS series_tail(
  series_id TEXT PRIMARY KEY, segments TEXT NOT NULL, rows INTEGER NOT NULL,
  bytes INTEGER NOT NULL, mtime INTEGER NOT NULL) WITHOUT ROWID;
```

`segments` 用 `JSON.stringify` 存、`JSON.parse` 读。`putPart` 用 `INSERT OR REPLACE`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/types.ts packages/dsh-invest/src/host/lake/cache.ts packages/dsh-invest/tests/host/lake/cache.spec.ts
git commit -m "feat(lake): part/tail 覆盖索引"
```

---

### Task 3: 按需索引器

**Files:**
- Create: `packages/dsh-invest/src/host/lake/indexer.ts`
- Test: `packages/dsh-invest/tests/host/lake/indexer.spec.ts`

**Interfaces:**
- Consumes: `segmentsOf`、`LakeCache.putPart/partsOf/removePart/setTailIndex`、`listParts`、`readPartBars`、`readTail`
- Produces: `indexSeries(deps: { root: string; cache: LakeCache; warn: (m: string) => void }, key: SeriesKey): Promise<{ unknown: Segment[] }>`（读不出的 part 以文件名区间返回）
- Produces: `indexAll(deps): Promise<{ indexed: number }>`（遍历 `listSeriesDirs`）

- [ ] **Step 1: 写失败测试**

```ts
it('一个带洞的 part 索引成两段；未索引的 part 会被补扫', async () => {
  // 写 part：bars T0、T0+2TF（中间缺一根）
  // cache 为空
  await indexSeries({ root, cache, warn: () => {} }, key);
  const part = cache.partsOf(seriesIdOf(key))[0]!;
  expect(part.segments).toEqual([[T0, T0], [T0 + 2 * TF, T0 + 2 * TF]]);
});

it('文件被删除后索引行也删除', async () => {
  // 先索引，再 unlink part，再 indexSeries
  expect(cache.partsOf(seriesIdOf(key))).toEqual([]);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/indexer.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `indexSeries`**

读 part bars → `segmentsOf(bars.map(b => b.eventTime), TF_MS[key.tf])` → `putPart`；读完目录后删除不在文件列表里的索引行；读 tail → `setTailIndex`（空 tail 写 `{segments:[],rows:0,bytes:0,mtime}`）。读 parquet 失败的 part 不写索引，收集其 `[parsePartName(file).firstTs, lastTs]` 到返回的 `unknown`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/indexer.ts packages/dsh-invest/tests/host/lake/indexer.spec.ts
git commit -m "feat(lake): 按需索引 part/tail 覆盖"
```

---

### Task 4: 覆盖解析器

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/coverage.ts`
- Modify: `packages/dsh-invest/src/host/lake/types.ts`（如需要 `CoverageStatus`）
- Test: `packages/dsh-invest/tests/host/lake/coverage.spec.ts`

**Interfaces:**
- Produces: `type CoverageStatus = 'covered' | 'missing' | 'verified-empty' | 'closed' | 'unknown'`
- Produces: `interface CoverageSegment { from: number; to: number; status: CoverageStatus; reason?: string }`
- Produces: `resolveCoverage(deps: { root: string; cache: LakeCache; warn: (m: string) => void }, key: SeriesKey, range: { from: number; to: number }): Promise<CoverageSegment[]>`
- Keeps: `SeriesCoverage`、`coverageOf(root, key)`（供 `record.ts` 使用）

- [ ] **Step 1: 写失败测试**

```ts
it('索引覆盖的段是 covered，中间洞是 missing', async () => {
  const segs = await resolveCoverage(deps, key, { from: T0, to: T0 + 4 * TF });
  expect(segs.map((s) => s.status)).toEqual(['covered', 'missing', 'covered']);
});

it('读不出 parquet 的 part 是 unknown 而不是连续', async () => {
  // 写一个损坏的 .parquet，indexSeries 读失败；resolveCoverage 返回 unknown
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/coverage.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

先 `const { unknown } = await indexSeries(...)`；取 `partsOf` + `tailIndex` 的段 → `mergeSegments`；`covered = 交集(range, 覆盖)`；`unknownSegments = 交集(range, unknown)`；`missing = subtract(range, merge(covered ∪ unknownSegments))`；按时间排序输出 `covered/unknown/missing` 三类段。本任务不接 listings/CSV/calendar（Task 14 加）。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/coverage.ts packages/dsh-invest/src/host/lake/types.ts packages/dsh-invest/tests/host/lake/coverage.spec.ts
git commit -m "feat(lake): 覆盖解析器（covered/missing/unknown）"
```

---

### Task 5: 压实/合并/写入维护索引

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/compact.ts`
- Modify: `packages/dsh-invest/src/host/lake/record.ts`
- Test: `packages/dsh-invest/tests/host/lake/compact.spec.ts`、`tests/host/lake/merge.spec.ts`、`tests/host/lake/record.spec.ts`

**Interfaces:**
- Changes: `compactSeries(deps: { root; now?; io?; cache?: LakeCache }, key)`；有 cache 时写/删 `series_part`
- Changes: `mergeParts(deps: { root; maxParts?; io?; cache?: LakeCache }, key)`
- Changes: `recordBars` 在 tail 追加后调用 `cache.setTailIndex`（段由 tail bars 计算）

- [ ] **Step 1: 写失败测试**

```ts
it('压实后 part 索引有精确段，tail 索引清空', async () => {
  await compactSeries({ root, cache }, key);
  expect(cache.partsOf(seriesIdOf(key))[0]?.segments).toEqual([[T0, T0 + 2 * TF]]);
  expect(cache.tailIndex(seriesIdOf(key))?.rows).toBe(0);
});
it('合并后旧 part 索引删除、新 part 索引是并集', async () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/compact.spec.ts tests/host/lake/merge.spec.ts tests/host/lake/record.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

- `compactUnlocked` 写完/校验 part 后：`cache?.putPart(seriesId, {file: name, segments: segmentsOf(mergedBars.map(b=>b.eventTime), TF_MS[key.tf]), rows, bytes, indexedAt: now()})`；清 tail 后 `cache?.setTailIndex(seriesId, empty)`。
- `mergeParts` 删除旧 part 时 `cache?.removePart`，写新 part 后 `putPart`。
- `recordBars` 追加后读 tail（`readTail`）算段并 `setTailIndex`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/compact.ts packages/dsh-invest/src/host/lake/record.ts packages/dsh-invest/tests/host/lake/{compact,merge,record}.spec.ts
git commit -m "feat(lake): 压实/合并/写入维护覆盖索引"
```

---

### Task 6: Market 归一化与市场时钟

**Files:**
- Create: `packages/dsh-invest/src/host/lake/market.ts`
- Modify: `packages/dsh-invest/src/host/lake/venues/types.ts`（增加可选 `MarketMeta` / `VenueDriver`）
- Test: `packages/dsh-invest/tests/host/lake/market.spec.ts`

**Interfaces:**
- Produces: `interface Market { venue; marketType; label; kinds; timeframes; calendar: { timezone: string; sessions: { open: string; close: string }[]; holidays: readonly string[] }; volumeOf?: (symbol: string) => Promise<number | undefined> }`
- Produces: `createMarket(input: MarketInput): Market`
- Produces: `marketOfDriver(driver: VenueDriver, marketType: string): Market`（用 `driver.label/timeframes/calendar`，缺省补全）
- Produces: `type VenueDriver = BarSource & Partial<MarketMeta>`
- Produces: `lastClosedBar(market: Market, tf: Timeframe, now: number): number`
- Produces: `openRanges(market: Market, range: { from: number; to: number }): { from: number; to: number }[]`

- [ ] **Step 1: 写失败测试**

```ts
it('24x7 的 lastClosedBar 是 UTC floor 减一根', () => {
  const market = createMarket({ venue: 'binance', marketType: 'usdm', kinds: ['trade'] });
  expect(lastClosedBar(market, '5m', Date.UTC(2026, 9, 1, 0, 7))).toBe(Date.UTC(2026, 9, 1, 0, 0));
});
it('A 股 15:00 收盘后最后一根是 14:55', () => {
  const market = createMarket({ venue: 'sse', marketType: 'etf', kinds: ['trade'],
    calendar: { timezone: 'Asia/Shanghai', sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }], holidays: [] } });
  expect(lastClosedBar(market, '5m', Date.UTC(2026, 9, 1, 7, 30))).toBe(Date.UTC(2026, 9, 1, 6, 55));
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/market.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`lastClosedBar` 用 `Intl.DateTimeFormat` 按 `timezone` 取当地分钟；落在 session 内按 `tf` 向下取整；`openRanges` 按日展开 sessions，跳过 holidays；24x7 直接 `[{from,to}]`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/market.ts packages/dsh-invest/tests/host/lake/market.spec.ts
git commit -m "feat(lake): 市场归一化与市场时钟纯函数"
```

---

### Task 7: Intent 存储

**Files:**
- Create: `packages/dsh-invest/src/host/lake/intents.ts`
- Test: `packages/dsh-invest/tests/host/lake/intents.spec.ts`

**Interfaces:**
- Produces: `type Target = { kind:'range'; from; to } | { kind:'latest'; from } | { kind:'follow'; from }`
- Produces: `interface Selector { kind:'list'|'all'|'rank'; symbols: readonly string[]; rank?: number; frozen: boolean; resolvedAt?: number }`
- Produces: `interface Intent { id; requestId?; venue; marketType; target; selector; kinds; tfs; createdAt }`
- Produces: `interface IntentsFile { version: 1; revision: number; intents: Intent[] }`
- Produces: `readIntents(root): Promise<IntentsFile>`、`writeIntents(root, file, expectedRevision?): Promise<IntentsFile>`
- Produces: `createIntent(root, input: Omit<Intent,'id'|'createdAt'>, now: number): Promise<{ intent: Intent; revision: number }>`
- Produces: `class IntentConflictError extends Error`

- [ ] **Step 1: 写失败测试**

```ts
it('写入 revision+1，CAS 冲突抛错', async () => {
  const first = await writeIntents(root, { version: 1, revision: 0, intents: [] }, 0);
  expect(first.revision).toBe(1);
  await expect(writeIntents(root, { version: 1, revision: 0, intents: [] }, 0)).rejects.toBeInstanceOf(IntentConflictError);
});
it('相同 requestId 返回同一 Intent', async () => {
  const input = { target: { kind: 'range', from: T0, to: T0 + TF }, selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true }, kinds: ['trade'], tfs: ['5m'], requestId: 'r1' } as const;
  const a = await createIntent(root, input, T0);
  const b = await createIntent(root, input, T0 + 1);
  expect(b.intent.id).toBe(a.intent.id);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/intents.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

照 `scope.ts` 的原子写（tmp → fsync → rename）；`createIntent` 在互斥链里读-改-写；`requestId` 命中返回已有；`id = "in_" + randomUUID()`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/intents.ts packages/dsh-invest/tests/host/lake/intents.spec.ts
git commit -m "feat(lake): 不可变 Intent 存储"
```

---

### Task 8: Suppression / Completion / Attempt 存储

**Files:**
- Create: `packages/dsh-invest/src/host/lake/suppressions.ts`
- Create: `packages/dsh-invest/src/host/lake/completions.ts`
- Create: `packages/dsh-invest/src/host/lake/attempts.ts`
- Test: `packages/dsh-invest/tests/host/lake/state-stores.spec.ts`

**Interfaces:**
- `SuppressionScope` = intent / symbol / series；`setSuppression(root, scope, paused, now)`、`readSuppressions(root)`、`isSuppressed(file, { intentId?, seriesId?, venue?, marketType?, symbol? }): boolean`
- `setCompletion(root, intentId, resolvedTo, at)`、`readCompletions(root)`、`completionOf(file, intentId)`
- `appendAttempt(root, { intentId, seriesId, from, to, at, outcome:'bars'|'empty'|'error', code? })`、`appendRetry(root, intentId, at)`、`readAttempts(root)`
- `blockedWindows(attempts, seriesId, sinceRetry): Segment[]`（empty×3 或 fatal×1）

- [ ] **Step 1: 写失败测试**

```ts
it('symbol 级暂停命中所有 Intent', () => {
  const file = { version: 1, items: [{ scope: { kind: 'symbol', venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT' }, pausedAt: T0 }] };
  expect(isSuppressed(file, { venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT' })).toBe(true);
});
it('empty 三次或 fatal 一次后该窗口 blocked；retry 重置', () => {
  const attempts = [empty(T0, T0 + TF), empty(...), empty(...), { type: 'retry', intentId: 'i', at: T0 + 10 }];
  expect(blockedWindows(attempts, seriesId, T0 + 10)).toEqual([]);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/state-stores.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

Suppressions/Completions 用 JSON 原子写；Attempts 用 `appendFile`（每行 JSON + `\n`）；`blockedWindows` 只看 `at >= sinceRetry` 的事件。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/{suppressions,completions,attempts}.ts packages/dsh-invest/tests/host/lake/state-stores.spec.ts
git commit -m "feat(lake): 暂停/完成/尝试事实存储"
```

---

### Task 9: Work 规划器

**Files:**
- Create: `packages/dsh-invest/src/host/lake/work.ts`
- Test: `packages/dsh-invest/tests/host/lake/work.spec.ts`

**Interfaces:**
- Produces: `interface WorkItem { intentId: string; key: SeriesKey; from: number; to: number }`
- Produces: `targetEnd(intent, market, completion, now, tf): number`
- Produces: `planWork(deps: { intents; suppressions; completions; attempts; markets: Map<string, Market>; now; symbolsOf(intent); coverage(key, range): Promise<CoverageSegment[]>; maxWindowMs? }): Promise<WorkItem[]>`
- Markets are keyed by `marketKeyOf(venue, marketType)`; same symbol in two markets is distinct.

- [ ] **Step 1: 写失败测试**

```ts
it('static 只排 missing，窗口不超过 90 天，newest first', async () => {
  const work = await planWork({ /* 200 天 range，中间一段 covered */ });
  expect(work[0]!.from).toBeGreaterThan(work[1]!.from);
  expect(work.every((w) => w.to - w.from <= 90 * 86400000)).toBe(true);
});
it('symbol 暂停后没有 work', async () => { /* ... */ });
it('latest 用 completion.resolvedTo 作为终点', async () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/work.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

按 Intent 解析 selector（follow 重新解析，once 用冻结）；目标区间由 `targetEnd`；`resolveCoverage` 取 `missing`；`subtractSegments` 去掉 `blockedWindows`；切窗口、排序。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/work.ts packages/dsh-invest/tests/host/lake/work.spec.ts
git commit -m "feat(lake): 从意图/覆盖/尝试派生 work"
```

---

### Task 10: 调度器（无队列）

**Files:**
- Create: `packages/dsh-invest/src/host/lake/scheduler.ts`
- Test: `packages/dsh-invest/tests/host/lake/scheduler.spec.ts`

**Interfaces:**
- Produces: `createScheduler(options: { root; cache; registry; intents; suppressions; completions; attempts; record?; now; perTick?; maxWindowMs? }): { tick(): Promise<void> }`

- [ ] **Step 1: 写失败测试**

```ts
it('一次 tick 执行 missing 窗口，落 attempt，下一 tick 不重复', async () => {
  const scheduler = createScheduler({ root, cache, registry, intents: intentsFile, ... });
  await scheduler.tick();
  expect(fetchBars).toHaveBeenCalledTimes(1);
  expect(record).toHaveBeenCalledTimes(1);
  await scheduler.tick();
  expect(fetchBars).toHaveBeenCalledTimes(1);
});
it('429 只停该市场本轮；latest 追平后写 completion', async () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/scheduler.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`tick`：读 stores → 构建 `markets`（key=`marketKeyOf`）→ `planWork` → 每项按市场 weight 桶执行 → `driver.fetchBars` → `recordBars` → `appendAttempt`；异常按 `classifyError` 记 attempt/退避；末尾对 once latest 覆盖为 0 时 `setCompletion`。不写队列。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/scheduler.ts packages/dsh-invest/tests/host/lake/scheduler.spec.ts
git commit -m "feat(lake): 无队列调度器"
```

---

### Task 11: 纯投影（Intent / Task）

**Files:**
- Create: `packages/dsh-invest/src/host/lake/projections.ts`
- Test: `packages/dsh-invest/tests/host/lake/projections.spec.ts`

**Interfaces:**
- Produces: `interface IntentView { id; target; selector; kinds; tfs; createdAt; state; reason?; degraded; seriesTotal; seriesDone; coveragePct; resolvedTo? }`
- Produces: `projectIntent(args: { intent; series: readonly SeriesView[]; market: Market; suppressions; completion?; now }): IntentView`
- Produces: `interface TaskView { taskId; venue; marketType; symbol; state; intentIds; kinds; tfs; from; to; seriesTotal; seriesDone; coveragePct }`
- Produces: `projectTasks(args: { intents: readonly IntentView[]; series: readonly SeriesView[] }): TaskView[]`

- [ ] **Step 1: 写失败测试**

```ts
it('全部 once done 且无 follow → task done；任一 follow → live', () => { /* ... */ });
it('存在 unknown 段 → blocked(indexing)', () => { /* ... */ });
it('删除 verified 后 coverage 回退 → state 回 running', () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/projections.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

状态优先级：paused > blocked(venue-unavailable) > blocked(indexing) > failed > running > done；`done` 仅当所有 once 的 `missing=0` 且没有 follow；`projectTasks` 以 `task:${venue}:${marketType}:${symbol}` 聚合，保留 `intentIds` 排序。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/projections.ts packages/dsh-invest/tests/host/lake/projections.spec.ts
git commit -m "feat(lake): Intent/Task 纯投影"
```

---

### Task 12: 三个业务入口与 Intent 控制路由

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/routes.ts`
- Modify: `packages/dsh-invest/src/host/lake/index.ts`
- Test: `packages/dsh-invest/tests/host/lake/routes.spec.ts`、`tests/host/lake/wiring.spec.ts`

**Interfaces:**
- `LakeRouteDeps` 增加：`intents: { read; create; remove }`、`suppressions`、`completions`、`attempts`、`scheduler`、`resolveSeries`
- Routes：
  - `POST /lake/downloads/static`（body 必须有 `to`）
  - `POST /lake/downloads/latest`（body 禁止 `to`）
  - `POST /lake/subscriptions`（follow，禁止 `to`）
  - `GET /lake/intents`、`GET /lake/intents/:id`、`GET /lake/suppressions`
  - `POST /lake/intents/:id/pause|resume|retry`、`POST /lake/intents/:id/extend`（新建 Intent + 暂停旧）、`DELETE /lake/intents/:id`
  - `POST /lake/symbols/:venue/:marketType/:symbol/pause|resume`
- `index.ts` 用 `createScheduler` 替换 `createSyncer`；60s tick 改为 `scheduler.tick()`。

- [ ] **Step 1: 写失败测试**

```ts
it('static 缺 to 400；latest 带 to 400；合法请求 202 且 revision+1', async () => { /* ... */ });
it('pause intent 写 Suppression，GET /intents 显示 paused', async () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/routes.spec.ts tests/host/lake/wiring.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

路由只做校验/归一/转发；`selector.all/rank` 由 `MarketService` 解析；响应带统一信封；写接口只读时 `409 lake-read-only`。`index.ts` 组装 stores/scheduler，`start()` 不再加载队列。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/{routes,index}.ts packages/dsh-invest/tests/host/lake/{routes,wiring}.spec.ts
git commit -m "feat(lake): Intent 入口与运行时接线"
```

---

### Task 13: 事实读接口（series / markets / symbols / storage）

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/routes.ts`
- Create: `packages/dsh-invest/src/host/lake/storage.ts`
- Test: `tests/host/lake/routes.spec.ts`、`tests/host/lake/storage.spec.ts`

**Interfaces:**
- `GET /lake/series?intentId=&venue=&marketType=&symbol=&kind=&tf=&from=&to=&limit=&cursor=` → `{ series: SeriesView[]; nextCursor }`，每行含 `segments` 与 `wantedBy`；带 `intentId` 时按该 Intent 的 selector 展开、按 symbol 分页
- `GET /lake/coverage?seriesId=…` → 单序列 `segments`
- `GET /lake/markets` → `{ markets: MarketView[] }`（`marketOfDriver` + `readIndex` 的标的数 + `health/rate`）
- `GET /lake/markets/:venue/:marketType/symbols?q=&order=symbol|volume&limit=&cursor=`
- `GET /lake/storage` → `{ bytes, markets, compaction, cache, freeBytes }`
- `POST /lake/reindex?seriesId=`、`POST /lake/compact`

- [ ] **Step 1: 写失败测试**

```ts
it('series 按 intent 展开并分页，返回每个 kind/tf 的 segments 与 wantedBy', async () => {
  // intent 覆盖 3 个 symbol、2 个 tf；limit=2 时第一页 2 个 symbol，nextCursor 非空
  expect(body.series.length).toBe(4);
  expect(body.series[0].segments[0].status).toBe('covered');
  expect(body.nextCursor).not.toBeNull();
});
it('storage 汇总 part/tail/cache；reindex 后 unknown 变 covered', async () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/routes.spec.ts tests/host/lake/storage.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`series` 复用 `resolveCoverage`；`wantedBy` 来自 Intent（once 冻结 + follow 实时 selector）；`storage` 遍历 `listSeriesDirs` + `listParts` + cache；`reindex` 对单序列 `indexSeries`，无参时后台按市场分片推进。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/{routes,storage}.ts packages/dsh-invest/tests/host/lake/{routes,storage}.spec.ts
git commit -m "feat(lake): series/markets/symbols/storage 读接口"
```

---

### Task 14: CSV 缺口核对与日历

**Files:**
- Create: `packages/dsh-invest/src/host/lake/checks.ts`
- Create: `packages/dsh-invest/src/host/lake/calendar.ts`
- Modify: `packages/dsh-invest/src/host/lake/coverage.ts`
- Test: `tests/host/lake/checks.spec.ts`、`tests/host/lake/calendar.spec.ts`、`tests/host/lake/coverage.spec.ts`

**Interfaces:**
- `readChecks(root, market): Promise<CheckRow[]>`、`upsertCheck(root, row): Promise<void>`（保留无法解析行）
- `GET /lake/missing-checks`、`POST /lake/missing-checks`、`GET /lake/calendar`、`PUT /lake/calendar` 路由（Task 12 的 deps 上加）
- `readCalendar(root, market): Promise<MarketCalendar>`、`writeCalendar(root, market, rows): Promise<void>`
- `resolveCoverage` 增加 `verified-empty` / `closed` 状态

- [ ] **Step 1: 写失败测试**

```ts
it('verified 行把 missing 变成 verified-empty；非 verified 不变', async () => { /* ... */ });
it('日历休市段是 closed；重写保留无法解析的行', async () => {
  // 先手写一行 "garbage"，upsert 后文件里仍有 "garbage"
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/checks.spec.ts tests/host/lake/calendar.spec.ts tests/host/lake/coverage.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

CSV 用逗号 + 引号的最小解析/序列化；`from/to` 解析 ISO；`upsertCheck` 按 `(seriesPath,kind,timeframe,from,to)` 替换，其他行原样保留；`calendar` 解析 `date,isOpen,openTime,closeTime,timezone,note`；`resolveCoverage` 在 covered 之后、missing 之前插入 `verified-empty`/`closed`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add packages/dsh-invest/src/host/lake/{checks,calendar,coverage}.ts packages/dsh-invest/tests/host/lake/{checks,calendar,coverage}.spec.ts
git commit -m "feat(lake): 缺口核对 CSV 与交易日历"
```

---

### Task 15: 迁移与旧路径下线

**Files:**
- Create: `packages/dsh-invest/src/host/lake/migrate.ts`
- Modify: `packages/dsh-invest/src/host/lake/index.ts`
- Delete: `packages/dsh-invest/src/host/lake/sync.ts`、`planner.ts`、`tests/host/lake/sync.spec.ts`、`planner.spec.ts`
- Modify: `routes.ts`（旧 `/backfill` 变兼容别名）
- Test: `tests/host/lake/migrate.spec.ts`

**Interfaces:**
- `migrateSubscriptions(root): Promise<{ intents: Intent[]; migrated: boolean }>`
- `migrateLegacyQueue(root): Promise<{ removed: boolean }>`
- `index.ts` 启动时调用两者；`POST /lake/backfill` 转成 `latest` Intent 并返回 `202 {intentId}`

- [ ] **Step 1: 写失败测试**

```ts
it('subscriptions.json 迁成 follow Intent，且只迁一次', async () => { /* ... */ });
it('旧 backfill.queue.json 被删除；/backfill 仍返回 202', async () => { /* ... */ });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/migrate.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

迁移在锁内执行；`*` 保留为 `selector{kind:'all',frozen:false}`；旧 queue 只 unlink；删除 `sync/planner` 及其测试，修复引用。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上 + `tsc -p tsconfig.json --noEmit`。Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add -A packages/dsh-invest/src/host/lake packages/dsh-invest/tests/host/lake
git commit -m "feat(lake): 迁移订阅/丢弃队列，下线旧同步路径"
```

---

## Self-Review

- **Spec coverage:** §3 Intent→Task 7；§3.1 Suppression→8；§3.2 Completion→8/10；§3.3 Attempt→8/9；§4 覆盖→1–5/14；§5 Market→6；§6 组件→9/10/12/13；§7 接口→12/13/14；§8 投影→11；§9 调度→9/10；§10 一致性→2/3/12；§11 迁移→15。
- **Type consistency:** `Segment`（1）被 2/3/4/8 复用；`Intent`（7）被 9/10/11/12 复用；`Market`（6）被 9/10/13 复用；`CoverageSegment`（4）被 9/11/14 复用。
- **Review Focus tests:** 崩溃窗口→3；part 洞→1/3/4；latest 终态→9/10；symbol 暂停→8/9；事实回退→11/14。
