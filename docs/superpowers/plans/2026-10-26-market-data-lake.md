# 行情湖（存储 + 采集 + 控制面）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `~/.dsh/invest/lake/` 落地「文件权威 + 每序列热尾 + 定期压实 + SQLite 热缓存/水位」，交付自动同步与 `/lake/*` 控制面。

**Architecture:** 每个 `(venue, marketType, symbol, kind, tf)` 序列一个目录：不可变 `part-*.parquet`（覆盖区间命名）+ 只追加的 `tail.jsonl`；压实只碰自己目录。SQLite 只做热行、水位、指标缓存。交易所协议隔离在 venue driver 里。

**Tech Stack:** TypeScript / Node ≥22.19、esbuild、vitest、`node:sqlite`、`hyparquet` / `hyparquet-writer`（SNAPPY）、`node:fs/promises`、宿主 `webServer` 前缀路由。

**Spec:** `docs/superpowers/specs/2026-10-26-market-data-lake-design.md`

## Global Constraints

- **文件唯一权威**；`_cache/` 可删，删了从文件重建（spec §9.1）。
- **不 spawn 进程、不 require 原生模块**；parquet 只用纯 JS 库。
- **SNAPPY**：`parquetWriteFile` 不传 `codec`（默认 SNAPPY）。
- **INT64 列写 `BigInt(x)`**、读 `Number(x)`（writer 只收 bigint，【实测】）。
- 时间用 `epochMs()`；身份用 `instrumentId()`；**不反解 id**。
- `eventTime` 是**唯一**的时间字段名（tail、parquet、SQLite 全一致）。
- 湖根：`process.env.DSH_HOME ?? ~/.dsh` + `/invest/lake`。
- SQLite：`<lakeRoot>/_cache/lake.sqlite`，`user_version=1`，`WAL/NORMAL/busy_timeout=5000/auto_vacuum=INCREMENTAL`。
- 写锁：`<lakeRoot>/.writer.lock`；抢不到 ⇒ **只读模式**（`readOnly: true` + `lastError`）。
- 保留：`HOT_BARS=500`、热表 ≤256 MB、指标 ≤128 MB（**只用** `page_count×page_size`）。
- 压实阈值：`rows≥2000` 或 `bytes≥1 MB` 或 `now-last_compacted_at>6h && rows>0`。
- **v1 不改** `host/feed/**`、`host/service/**`、`bars-cache.ts`。唯一改动的既有文件：
  `src/index.ts`、`tests/host/handler.spec.ts`、`scripts/verify.mjs`。
- 测试只跑自己那份：`pnpm --filter dsh-invest exec vitest run tests/host/lake/<file>.spec.ts`。
- 不开 worktree/分支，直接在 main 上做；每任务 commit。

## Review Focus

1. **半行**（T5）：崩溃留下无 `\n` 的尾行；**追加前必须截断**，否则下一行会被粘成坏行。
2. **重复压实**（T8）：part 已写、tail 未清时崩溃；重跑必须同名跳过，不写第二份、不丢数据。
3. **库落后于文件**（T12）：tail 已 fsync、事务未提交；对账以文件为准。
4. **429**（T18）：必须停下并记 `rateLimitedUntil`；恢复后从断点续拉。
5. **路径怪字符**（T2）：`../`、`/`、`\`、空串、控制字符不能进路径。

---

## 文件结构

```
src/host/lake/
  types.ts        # 常量、DataKind/Timeframe/TF_MS、SeriesKey、columnsFor/dataFor、bar/barFromJson/validateBar
  paths.ts        # 湖根、序列目录、part 命名、listParts、围栏
  scope.ts        # ScopeFile(revision)/sinceToMs/validateScope/read/write
  lock.ts         # 写锁
  init.ts         # ensureLake + schemas.json
  calendar.ts     # 只读、默认 alwaysOpen
  tail.ts         # 截断式追加 / 读 / facts / clear
  coverage.ts     # 覆盖 = parts ∪ tail
  read.ts         # 读服务（热行优先、区间、护栏）
  compact.ts      # compactSeries / mergeParts / thresholdReached
  sweep.ts        # 启动补压 + 定时扫描 + 合并
  cache.ts        # node:sqlite：DDL、recordBarsTx、水位、预算、损坏、重建
  reconcile.ts    # 对账（分片、删幽灵行）
  instrument.ts   # instrument.json（含 listings）+ 名录缓存
  record.ts       # recordBars + createBarStore
  planner.ts      # 订阅展开 + 前后向回填计划
  venues/types.ts / venues/registry.ts / venues/binance-usdm.ts
  sync.ts         # 通用同步循环
  http.ts         # 复用宿主 HttpRequestLike/HttpResponseLike
  routes.ts       # 10 个端点
  index.ts        # createLakeRuntime（锁/定时器/deps()/只读）
tests/host/lake/*.spec.ts（与上面一一对应）
```

**不在本计划**：界面切读（spec §12.4）、feed/service 重构（spec §12.3）。

---

### Task 1: 常量、类型与列定义

**Files:** `src/host/lake/types.ts`；`tests/host/lake/types.spec.ts`

**接口**

```ts
import type { Bar, RangeSpec } from '../../shared/market/series.ts';

export const LAKE_SCHEMA_VERSION = 1 as const;
export const HOT_BARS = 500 as const;
export const HOT_CACHE_LIMIT_BYTES = 256 * 1024 * 1024;
export const INDICATOR_CACHE_LIMIT_BYTES = 128 * 1024 * 1024;

export const DATA_KINDS = ['trade','markPrice','indexPrice','premiumIndex'] as const;
export type DataKind = (typeof DATA_KINDS)[number];
export const TIMEFRAMES = ['1m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d'] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];
export const TF_MS: Readonly<Record<Timeframe, number>>;   // 1m=60_000 … 1d=86_400_000

export interface SeriesKey { readonly venue: string; readonly marketType: string;
  readonly symbol: string; readonly kind: DataKind; readonly tf: Timeframe }

export interface ColumnSpec { readonly name: string; readonly type: 'INT64'|'DOUBLE'|'STRING' }
export function columnsFor(kind: DataKind): readonly ColumnSpec[];  // eventTime,o,h,l,c,volume,amount,openInterest
export const COMMON_COLUMNS: readonly ColumnSpec[];                 // instrumentId:STRING, rev:INT64, kt:INT64
export function dataFor(kind: DataKind, rows: readonly Bar[], instrumentId: string):
  { name: string; type: ColumnSpec['type']; data: unknown[] }[];    // INT64 → BigInt
export function bar(eventTime: number, open: number, high: number, low: number,
  close: number, volume?: number, amount?: number, openInterest?: number): Bar;   // 内调 epochMs()
export function barFromJson(raw: unknown): Bar | undefined;         // 坏行 → undefined，不抛
export function validateBar(value: unknown): string | undefined;    // 必填/多余字段/有限数
```

- `dataFor`：`eventTime`/`rev`/`kt` 用 `BigInt`；缺席可选字段写 `NaN`；`instrumentId` 整列同值。
- `barFromJson`：必须是对象、`eventTime` 有限、去掉未知键；任何不合规返回 `undefined`。

- [ ] **Step 1: 写失败测试**：`TF_MS` 覆盖 11 个 tf；`dataFor` 的 `eventTime` 是 bigint；`barFromJson('{"eventTime":1}')` 为 `undefined`；`validateBar` 拒绝多余字段与缺 `close`
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 类型与列定义`

---

### Task 2: 路径、围栏与 part 命名

**Files:** `src/host/lake/paths.ts`；`tests/host/lake/paths.spec.ts`

**接口**

```ts
export function lakeRoot(): string;
export function seriesIdOf(key: SeriesKey): string;      // 恒 5 段
export function parseSeriesId(id: string): SeriesKey;    // split(':') 必须 5 段
export function seriesDir(root: string, key: SeriesKey): string;
export function tailPath(root: string, key: SeriesKey): string;
export function instrumentKeyOf(key: SeriesKey): string; // `${venue}:${marketType}:${symbol}`（不反解）
export function partName(firstTs: number, lastTs: number, id8: string): string;
export function parsePartName(name: string): { firstTs: number; lastTs: number; id8: string } | undefined;
export async function listParts(dir: string): Promise<PartFile[]>;
export interface PartFile { path: string; name: string; firstTs: number; lastTs: number; id8: string; bytes: number }
```

- `assertSegment`：拒绝 `''`、`.`、`..`、含 `/`/`\`/控制字符（`/\p{Cc}/u`）。
- `parseSeriesId`：5 段；第 4 段查 `DATA_KINDS`、第 5 段查 `TIMEFRAMES`；不合法抛 `TypeError`。
- `partName`：`YYYYMMDDTHHMM` UTC；`listParts` 只收普通文件、坏名跳过、按 `firstTs` 升序。

- [ ] **Step 1: 写失败测试**：`../`/空串被拒；中文 venue 通过；5 段往返；4 段抛错；part 名往返；`listParts` 排序与坏名跳过
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 路径`

---

### Task 3: 订阅文件（revision / since）

**Files:** `src/host/lake/scope.ts`；`tests/host/lake/scope.spec.ts`

**接口**

```ts
export interface ScopeEntry { venue: string; marketType: string; symbols: readonly string[] | '*';
  kinds: readonly DataKind[]; tf: readonly Timeframe[]; since: string; order?: 'quoteVolume' }
export interface ScopeFile { version: 1; revision: number; subscriptions: readonly ScopeEntry[] }
export const DEFAULT_SCOPE: ScopeFile;   // trade / 5m+1h / '*' / -90d / revision 1
export function sinceToMs(since: string, now: number): number | undefined;
export function validateScope(value: unknown): ScopeFile | undefined;
export async function readScope(root: string): Promise<ScopeFile>;
export async function writeScope(root: string, scope: ScopeFile, expectedRevision?: number): Promise<ScopeFile>;
```

- `writeScope`：`expectedRevision` 不匹配 ⇒ 抛 `ScopeConflictError`（T19 映射 409）；成功后 `revision+1`，tmp+rename。

- [ ] **Step 1: 写失败测试**：`-90d` 换算；非法 since → undefined；revision 冲突抛错；成功写后 revision+1；坏文件回落默认
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 订阅`

---

### Task 4: 自举与写锁

**Files:** `src/host/lake/lock.ts`、`src/host/lake/init.ts`；`tests/host/lake/init.spec.ts`

**接口**

```ts
export interface WriterLock { release(): Promise<void> }
export async function acquireWriterLock(root: string, now?: () => number): Promise<WriterLock | undefined>;
export async function ensureLake(root: string): Promise<{ created: boolean; scope: ScopeFile }>;
```

- 锁：`open(...,'wx')` 写 `{pid,at}`；`EEXIST` 时 `kill(pid,0)` 抛 `ESRCH` ⇒ 陈旧，删掉重试一次；`release` 仅删自己的。
- `ensureLake`：建 `_meta`/`_cache`；缺才写订阅与 `schemas.json`（`{schemaVersion, kinds: {k: columnsFor(k)}}`）。

- [ ] **Step 1: 写失败测试**：幂等；不覆盖用户订阅；第二次抢锁 `undefined`；陈旧锁可接管；`schemas.json` 含四种 kind
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 自举与锁`

---

### Task 5: 热尾（截断式追加）

**Files:** `src/host/lake/tail.ts`；`tests/host/lake/tail.spec.ts`

**接口**

```ts
export async function appendTail(path: string, bars: readonly Bar[]): Promise<void>;  // 先截断半行
export async function readTail(path: string): Promise<Bar[]>;                         // barFromJson
export async function tailFacts(path: string): Promise<{ first: number; last: number; rows: number; bytes: number; mtimeMs: number } | undefined>;
export async function clearTail(path: string): Promise<void>;
```

- 追加：若文件末尾不是 `\n`，先 `ftruncate` 到最后一个 `\n`；再整批一次 `write` → `fsync` → `close`。空数组直接返回。
- 读：按 `\n` 切；最后一段无 `\n` 丢；`barFromJson` 失败丢该行；按 `eventTime` 去重升序。

- [ ] **Step 1: 写失败测试**（Review Focus 1）：半行被截断、之后追加两行可读回两行；坏 JSON 丢行；重复 `eventTime` 去重；`appendTail([])` 不建文件
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 热尾`

---

### Task 6: 覆盖与日历

**Files:** `src/host/lake/coverage.ts`、`src/host/lake/calendar.ts`；`tests/host/lake/coverage.spec.ts`

**接口**

```ts
export interface SeriesCoverage { firstTs: number; lastTs: number; parts: number; tailRows: number; bytes: number }
export async function coverageOf(root: string, key: SeriesKey): Promise<SeriesCoverage | undefined>;
export interface VenueCalendar { alwaysOpen: boolean; holidays: readonly string[] }
export async function readCalendar(root: string, venue: string): Promise<VenueCalendar>;   // 缺失 ⇒ alwaysOpen
export function isExpectedOpen(cal: VenueCalendar, at: number): boolean;
```

- 覆盖 = part 区间 ∪ tail 首尾；`bytes` = part bytes 之和 + tail bytes；不打开 parquet。
- 日历路径 `_meta/calendars/<venue>.json`；v1 **不写**；`holidays` 是 `YYYY-MM-DD` UTC。

- [ ] **Step 1: 写失败测试**：只有 tail / 只有 parts / 都没有；`bytes` 求和；缺失日历 ⇒ alwaysOpen；节日命中 false
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 覆盖与日历`

---

### Task 7: 读服务

**Files:** `src/host/lake/read.ts`；`tests/host/lake/read.spec.ts`

**接口**

```ts
export interface ReadDeps { root: string; cache?: LakeCache }   // range 用契约层 RangeSpec
export async function readSeries(deps: ReadDeps, key: SeriesKey, range: RangeSpec): Promise<readonly Bar[]>;
export class LakeRangeError extends Error {}
```

- 先查 `cache.readBars`（`last` 场景），miss 再读 part+tail；读回后**回填**热表。
- 选 part：逆序累加直到覆盖 `from` 或满足 `last`；最多 64 个文件。
- 护栏：`last > 10001`、候选 > 64、行数 > 5000 万、耗时 > 30 s ⇒ `LakeRangeError`。
- 读 part：`row.eventTime`（不是 `row.t`），`epochMs(Number(...))`，BigInt 列转 number。

- [ ] **Step 1: 写失败测试**：`last` 跨 part+tail 去重；`from/to` 闭区间；热表命中不读盘（spy）；`last:10002` 抛；超时抛
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 读服务`

---

### Task 8: 压实（tail → part）

**Files:** `src/host/lake/compact.ts`；`tests/host/lake/compact.spec.ts`

**接口**

```ts
export interface CompactIO { writeParquet(file: string, cols: unknown[]): void; syncFile(file: string): Promise<void>; rename(a: string, b: string): Promise<void>; unlink(f: string): Promise<void> }
export function thresholdReached(facts: { rows: number; bytes: number }, lastCompactedAt: number, now: number): boolean;
export async function compactSeries(deps: { root: string; now: () => number; io?: CompactIO }, key: SeriesKey): Promise<PartFile | null>;
```

- 阈值：`rows>=2000 || bytes>=1048576 || (now-lastCompactedAt>21_600_000 && rows>0)`。
- 流程：读 tail → 去重 → `id8=sha256(tail bytes).slice(0,8)` → 写 `.tmp`（`dataFor`，BigInt）→ `syncFile` → `rename` → 读回校验 → `clearTail` → 返回 part。
- `final` 已存在 ⇒ 跳过写，但仍校验后清 tail。
- 失败：删 tmp、不清 tail、抛。

- [ ] **Step 1: 写失败测试**（Review Focus 2）：压出 part + tail 清空；重跑 `null` 且不重复写；写失败（注入 io）tail 原样；三种阈值；`dataFor` 的 bigint 写入可读回
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 压实`

---

### Task 9: 合并

**Files:** `src/host/lake/compact.ts`（改）；`tests/host/lake/merge.spec.ts`

**接口**：`export async function mergeParts(deps, key, options?: { maxParts?: number }): Promise<readonly PartFile[]>;`

- `id8 = sha256(输入文件名排序后 + "\0" + seriesId)`；取 bytes 最小的相邻对；写 → fsync → rename → 校验 → unlink；校验失败保留旧。

- [ ] **Step 1: 写失败测试**：13→12 且行数不变；10 不触发；新 part 覆盖两段；旧文件删除；id8 稳定
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 合并`

---

### Task 10: 压实扫描（启动补压 + 定时）

**Files:** `src/host/lake/sweep.ts`；`tests/host/lake/sweep.spec.ts`

**接口**

```ts
export async function sweepCompaction(deps: { root: string; cache: LakeCache; now: () => number; warn: (m: string) => void }):
  Promise<{ compacted: number; merged: number }>;
```

- 遍历所有 `tail.jsonl`（跳过 `_meta`/`_cache`）：`tailFacts` → `thresholdReached`（用 `series_state.last_compacted_at`）→ `compactSeries` → `mergeParts`；单序列失败 `warn` 后继续；成功更新 `last_compacted_at`。

- [ ] **Step 1: 写失败测试**：满阈值被压；未满跳过；启动补压不要求阈值（`force` 参数）；单序列失败不影响其他；压实后合并
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 压实扫描`

---

### Task 11: SQLite 基础

**Files:** `src/host/lake/cache.ts`；`tests/host/lake/cache.spec.ts`

**接口**

```ts
export function openLakeCache(o: { path: string; lakeRoot: string; now: () => number; warn: (m: string) => void }): LakeCache;
export interface LakeCache { quickCheck(): boolean; meta(k: string): string | undefined; dbBytes(): number; seriesCount(): number;
  seriesState(id: string): SeriesState | undefined; allSeries(): SeriesState[];
  recordBarsTx(id: string, bars: readonly Bar[], facts: SeriesFacts): void;
  readBars(id: string, r: { from?: number; to?: number; last?: number }): Bar[];
  deleteSeries(id: string): void; evict(limit: number): number; close(): void }
```

- 打开：`mkdir` → `DatabaseSync` → pragma → 读 `user_version`；`0` 建表并 `PRAGMA user_version = 1`；`≠1`、`lake_root` 不符、`quick_check≠ok` ⇒ 改名 `.corrupt-<ts>` 重建。
- DDL **逐字照 spec §9.2**（`meta` / `series_state`（含 `last_compacted_at`）/ `hot_bars` / `indicator_cache` + 索引）。
- `recordBarsTx`：单事务 `INSERT OR REPLACE` → 裁剪 → `UPDATE series_state`；失败 `ROLLBACK` + `warn`，不抛。
- `dbBytes = page_count × page_size`（**不加** freelist）；`evict` 按 `touched_at` 清热行 + `incremental_vacuum`。
- `close`：`wal_checkpoint(TRUNCATE)` → `optimize` → `close`。

- [ ] **Step 1: 写失败测试**：新库 `user_version=1`；`lake_root` 不符重建；`quick_check` 失败改名；`recordBarsTx` 后 `hot_rows/last_ts` 正确；600 根只留 500；`dbBytes` 不含 freelist；`close` 后能重开
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): SQLite 基础`

---

### Task 12: 对账与重建

**Files:** `src/host/lake/reconcile.ts`；`tests/host/lake/reconcile.spec.ts`

**接口**

```ts
export async function reconcileAll(deps: { root: string; cache: LakeCache; warn: (m: string) => void }):
  Promise<{ checked: number; dirty: number; added: number; removed: number }>;
export async function rebuildCache(deps: { root: string; cachePath: string; warn: (m: string) => void }): Promise<void>;
export function listSeries(cache: LakeCache, q: { venue?: string; symbol?: string }): Promise<SeriesSummary[]>;
```

- 遍历目录（跳过 `_meta`/`_cache`/`.` 开头），只认白名单 kind/tf。
- 比较 `last_ts/tail_bytes/tail_mtime/tail_rows`；不一致 ⇒ `setFacts` + 重灌最近 `HOT_BARS`；目录没了 ⇒ **删 `series_state` + `hot_bars`**。
- 每序列 `await new Promise(setImmediate)` 让出。
- `rebuildCache`：关旧库 → 改名 `.rebuild-<ts>` → 新建 → `reconcileAll`。
- `listSeries` 从 `cache.allSeries()` 过滤（缓存是推导副本；覆盖仍以 `coverageOf` 为准）。

- [ ] **Step 1: 写失败测试**（Review Focus 3）：库落后以文件为准；新增/删除序列；`removed` 后 `allSeries()` 不含它；重建后覆盖相同
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 对账与重建`

---

### Task 13: 合约元数据与名录缓存

**Files:** `src/host/lake/instrument.ts`；`tests/host/lake/instrument.spec.ts`

**接口**

```ts
export interface InstrumentFile { schemaVersion: 1; instrumentId: string; venue: string; marketType: string; symbol: string;
  status: string; tickSize?: number; stepSize?: number; minQty?: number; minNotional?: number;
  pricePrecision?: number; quantityPrecision?: number; listedAt?: number;
  listings: readonly { validFrom: number; validTo?: number }[]; adjustments?: readonly Record<string, unknown>[] }
export function instrumentFileOf(raw: unknown): InstrumentFile | undefined;
export async function readInstrument(root: string, key: SeriesKey): Promise<InstrumentFile | undefined>;
export async function writeInstrument(root: string, file: InstrumentFile): Promise<void>;
export async function readIndex(root: string): Promise<{ fetchedAt: number; instruments: InstrumentFile[] } | undefined>;
export async function writeIndex(root: string, index: { fetchedAt: number; instruments: InstrumentFile[] }): Promise<void>;
```

- `listings` 默认一条 `{validFrom: listedAt ?? 0}`；写用 tmp+rename。

- [ ] **Step 1: 写失败测试**：写入可读回；缺 `listings` 的旧结构被拒；索引 TTL 判断（`now - fetchedAt > 24h`）
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 合约元数据`

---

### Task 14: 写入编排与 `BarStore`

**Files:** `src/host/lake/record.ts`；`tests/host/lake/record.spec.ts`

**接口**

```ts
export interface RecordDeps { root: string; cache: LakeCache; warn: (m: string) => void;
  now: () => number; append?: typeof appendTail }   // append 可注入，供失败用例
export async function recordBars(deps: RecordDeps, key: SeriesKey, bars: readonly Bar[]): Promise<{ accepted: number }>;
export interface BarStore { read(k: SeriesKey, r: RangeSpec): Promise<readonly Bar[]>;
  append(k: SeriesKey, b: readonly Bar[]): Promise<{ accepted: number }>;
  coverage(k: SeriesKey): Promise<SeriesCoverage | undefined> }
export function createBarStore(deps: RecordDeps): BarStore;
```

- 顺序：校验/去重 → `append`（fsync 后继续）→ 重新 `tailFacts` + `coverageOf` 得 facts → `recordBarsTx`。
- 空或全非法 ⇒ `{accepted:0}`，不建文件。
- `append` 抛 ⇒ 上抛；库失败不抛。

- [ ] **Step 1: 写失败测试**：非法过滤；重复 `eventTime` 去重；tail 与热行都到位；注入会抛的 `append` ⇒ `recordBars` 抛；`createBarStore` 三方法走通
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 写入编排`

---

### Task 15: 订阅展开与前后向回填

**Files:** `src/host/lake/planner.ts`；`tests/host/lake/planner.spec.ts`

**接口**

```ts
export interface Universe { venue: string; marketType: string; symbols: readonly string[] }
export interface PlannedSeries { key: SeriesKey; from: number; to: number; direction: 'forward' | 'backward' }
export function expandScope(scope: ScopeFile, universeOf: (v: string, m: string) => Universe | undefined): { series: SeriesKey[]; warnings: string[] };
export function planBackfill(a: { keys: readonly SeriesKey[]; coverage: (k: SeriesKey) => SeriesCoverage | undefined;
  sinceMs: number; now: number; windowMs?: number }): PlannedSeries[];
```

- `expandScope`：`'*'` 用 `universeOf`；kind×tf 笛卡尔积；未知代码 warning。
- `planBackfill`：forward = `lastTs+1→now`；backward = `max(since, firstTs-window) → firstTs-1`；默认窗口 90 天；先 forward。

- [ ] **Step 1: 写失败测试**：`*` 展开；未知代码 warning；有覆盖只出 forward；无覆盖出 forward(90d)+backward；backward 到 since 为止；`windowMs` 生效
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 回填计划`

---

### Task 16: venue 驱动契约与注册表

**Files:** `src/host/lake/venues/types.ts`、`venues/registry.ts`；`tests/host/lake/venues.spec.ts`

**接口**

```ts
export interface BarRequest { venue: string; marketType: string; symbol: string; kind: DataKind; tf: Timeframe; from: number; to: number; limit: number }
export interface BarPage { records: readonly Bar[]; nextFrom?: number }
export type VenueErrorKind = { kind: 'rate-limit'|'transient'|'fatal'; retryAfterMs?: number };
export interface BarSource { id: string; marketTypes: readonly string[]; kinds: readonly DataKind[];
  limits: { weightPerMinute: number; cost(r: BarRequest): number };
  listInstruments(): Promise<readonly InstrumentFile[]>; fetchBars(r: BarRequest): Promise<BarPage>;
  classifyError(e: unknown): VenueErrorKind }
export interface VenueRegistry { register(d: BarSource): void; get(v: string, m: string): BarSource | undefined; list(): readonly BarSource[] }
```

- 重复注册抛错；`kinds`/`marketTypes` 非空；契约里不出现交易所字段名。

- [ ] **Step 1: 写失败测试**：注册/查询/列表；重复抛错；未知返回 undefined
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): venue 驱动契约`

---

### Task 17: Binance USDT-M 驱动

**Files:** `src/host/lake/venues/binance-usdm.ts`；`tests/host/lake/binance-usdm.spec.ts`

**接口**

```ts
import type { FetchJson } from '../../feed/index.ts';
export function createBinanceUsdmDriver(http: FetchJson): BarSource;
export function klinesUrl(symbol: string, tf: Timeframe, startTime: number, limit: number): string;
export function toBar(row: readonly unknown[]): Bar | undefined;                // 12 列 → bar(...)
export function fromExchangeInfo(item: unknown): InstrumentFile | undefined;
export function classifyBinanceError(e: unknown): VenueErrorKind;               // 读 e.status
```

- 基址 `https://fapi.binance.com`；`limit ≤ 1500`。
- `limits`：`weightPerMinute = 2400`；`cost = limit ≤ 100 ? 1 : limit ≤ 500 ? 2 : limit ≤ 1000 ? 5 : 10`。
- `listInstruments`：`exchangeInfo` 过滤 `contractType==='PERPETUAL' && quoteAsset==='USDT'`；映射 tick/step/min/精度/onboardDate；`listings = [{validFrom: listedAt ?? 0}]`。
- `fetchBars`：只返回 `eventTime + TF_MS[tf] <= now`；`nextFrom = 最后一条 + TF_MS[tf]`；`kind !== 'trade'` 抛 `TypeError`。
- `classifyError`：`status===429||418` ⇒ rate-limit（60 s）；`>=500` 或网络 ⇒ transient；其余 fatal。

- [ ] **Step 1: 写失败测试**：URL/截断；12 列→`Bar`；11 列 undefined；未收线丢弃；429→rate-limit；exchangeInfo 过滤；`cost` 分档
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): binance 驱动`

---

### Task 18: 同步循环

**Files:** `src/host/lake/sync.ts`；`tests/host/lake/sync.spec.ts`

**接口**

```ts
export interface SyncStatus { state: 'idle'|'backfilling'|'live'|'paused'|'error'; readOnly: boolean;
  lastClosedBar?: number; lagMs?: number; pendingJobs: number; rateLimitedUntil?: number; lastError?: string }
export function createSyncer(o: { root: string; cache: LakeCache; registry: VenueRegistry; warn: (m: string) => void;
  now?: () => number; record?: typeof recordBars; perTick?: number }): { tick(): Promise<void>;
  status(venue?: string, marketType?: string): SyncStatus; pause(v?: string): void; resume(v?: string): void;
  enqueue(r: { seriesIds: readonly string[]; from: number; to: number }): number; cancel(id: number): boolean };
```

- 每 tick：读 scope → `registry.get`（未知 ⇒ warn 一次）→ 名录（TTL 24h）→ `expandScope` → `planBackfill` → 取 `perTick ?? 3` 个；weight 令牌桶（`weightPerMinute`）不足就停；`fetchBars` → 过滤未收线 → `recordBars`。
- 429 ⇒ `rateLimitedUntil=now+60000`、`state='error'`、本轮停；fatal ⇒ `lastError` 跳过；transient ⇒ 下轮重试。
- `enqueue/cancel` 维护 FIFO + cancelled set；「回填队列」状态进 `pendingJobs`。

- [ ] **Step 1: 写失败测试**：未知 venue 只 warn；429 只请求一次；未收线丢弃；成功一页 `state='live'`；令牌不足停；enqueue/cancel 生效
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 同步`

---

### Task 19: 控制面路由

**Files:** `src/host/lake/http.ts`、`routes.ts`；`tests/host/lake/routes.spec.ts`

**接口**

```ts
import type { HttpRequestLike, HttpResponseLike } from '../../index.ts';
export interface LakeRouteDeps { root: string; cache: LakeCache; registry: VenueRegistry;
  syncer: { status(...): SyncStatus; pause; resume; enqueue; cancel };
  readScope(): Promise<ScopeFile>; writeScope(s: ScopeFile, expected?: number): Promise<ScopeFile>;
  rebuildCache(): Promise<void>; listSeries(q: { venue?: string; symbol?: string }): Promise<SeriesSummary[]> }
export async function handleLakeRoute(req: HttpRequestLike, res: HttpResponseLike, route: string, deps: LakeRouteDeps): Promise<boolean>;
```

- 10 个端点按 spec §12.2；错误扁平 `{code,message}`；体上限 256 KB（413）；JSON 坏 400；未知路径 `false`。
- `PUT` 冲突 → 409；`pause/resume` → 200；`rebuild-cache` → 202。

- [ ] **Step 1: 写失败测试**：status 形状；venues；series；GET/PUT 订阅与 409；backfill + cancel；pause/resume；rebuild 202；未知路径 false；413
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过**
- [ ] **Step 5: Commit** `feat(lake): 控制面`

---

### Task 20: 接入 apply

**Files:** `src/host/lake/index.ts`（新建）；`src/index.ts`、`tests/host/handler.spec.ts`、`scripts/verify.mjs`（改）；`tests/host/lake/wiring.spec.ts`

**接口**

```ts
export function createLakeRuntime(o: { root?: string; http: FetchJson; now?: () => number; warn?: (m: string) => void }): {
  start(): Promise<void>; stop(): Promise<void>; deps(): LakeRouteDeps;
  handle(req: HttpRequestLike, res: HttpResponseLike, route: string): Promise<boolean>;
  status(): SyncStatus };
```

- `start()`：`ensureLake` → 抢锁；失败 ⇒ `readOnly=true`，**仍打开缓存**（只读），不抛。
- 定时器：60 s 同步、5 min 压实扫描、60 min 预算；全部 `unref()`，`stop()` 清。
- `src/index.ts`：**导出** `HttpRequestLike`/`HttpResponseLike`；`InvestHandlerExtras.lake?`；`/lake` 分派；**404 路由清单加 `/lake/*`**；`sendError` 扁平名单加 `/lake`。
- `handler.spec.ts` 的 `routes` 断言与 `verify.mjs` 的 `routes.length` 同步更新。
- `http` 由 `apply` 用 `createFetchJsonFor(settings, { warn })` 构造（代理/超时与 feed 同源）。

- [ ] **Step 1: 写失败测试**：抢不到锁 `readOnly` 且不抛；`stop()` 清定时器；`handle('/lake/status')` 走通；未接 lake 503；注入两个假 driver `/lake/venues` 两个
- [ ] **Step 2: 跑失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑通过** + `vitest run tests/host/handler.spec.ts` + `pnpm --filter dsh-invest run verify`
- [ ] **Step 5: Commit** `feat(lake): 接入 apply`

---

## Self-Review

**Spec 覆盖：**

| spec | 任务 |
|---|---|
| §4 目录/身份/命名 | T1 T2 T4 |
| §5 文件类型 | T3 T4 T5 T11 T13 |
| §6 写路径/锁/幂等 | T5 T11 T14 T20 |
| §7 压实/合并/触发/幂等键 | T8 T9 T10 |
| §8 读取/护栏 | T7 |
| §9 SQLite 全部 | T11 T12 |
| §10 订阅/水位/出站/回填 | T3 T15 T17 T18 |
| §11 驱动/元数据/日历 | T6 T13 T16 T17 |
| §12 自举/控制面/接缝 | T4 T14 T19 T20 |
| §13 失败模式 | T5 T8 T11 T12 T18 |
| §14 容量 | T1 T11 |
| §15 范围 | 全部 |

**顺序依赖：** T7→T8→T9→T10；T11→T12；T14 依赖 T5/T7/T11；T15 依赖 T3；T16→T17→T18；T19 依赖 T11/T16/T18；T20 依赖全部。

**类型一致性：** `SeriesKey`/`Bar`/`PartFile` 只在 T1/T2 定义；`LakeCache` 只在 T11；`BarSource` 只在 T16；`recordBars` 只在 T14；`SyncStatus` 只在 T18。

**Review Focus 对应：** T5 半行、T8 重复压实、T12 库落后、T18 429、T2 路径围栏。

**已知偏离 spec 的项：** 无（T7 的 30 s 预算在 `readSeries` 内用 `Date.now()` 检查，不用 `AbortSignal`）。
