# 02 · Store：SQLite 热库 / 冷库

> **For agentic workers:** 先读 00-index、01 的契约、设计文档 §5/§6。本计划只做持久化，不接 HTTP/Coordinator。每个 Task 一次 commit。

**Goal:** 用两个 SQLite 文件实现 `CatalogStore`：热库 active + previous、冷库 retired generation、原子换指针、租约、GC、search/get/iterate/report。

**Architecture:** `catalog.sqlite` 热库（WAL，搜索索引，active + previous）；`catalog-archive.sqlite` 冷库（同构，主键 only）。提交前把 outgoing previous 复制进冷库，提交事务里 `active → previous`、新代 → active；冷库只做回滚/审计。

**Tech Stack:** `node:sqlite` `DatabaseSync`、`node:crypto` `createHash('sha256')`、`node:fs`。

**Spec:** [`docs/catalog/index.html`](../../catalog/index.html)

## Global Constraints

- 全部 SQLite；不引入 Parquet/NDJSON/文件快照。
- 热库只放 active + previous；冷库只放 retired。
- 搜索只读 active；`revision` 在同一个读事务里取。
- 失败返回 `boolean`/`undefined`/空页，不把读路径打穿。
- 注释中文、精简；核心不写 `console.*`。

## Review Focus

1. 提交事务失败时 active 与 previous 必须保持旧值；不能出现半份行。
2. 冷库复制成功、热库事务失败 → 冷库重复代；启动对账必须幂等删除。
3. `seq` 必须全局单调；游标用 `(rank, base_upper, seq)`，换代后旧游标不能重复行。
4. 两个进程同时 `claim` 同一 slot，只有一个成功。
5. 空目录提交必须被 `allowEmpty` 明确放行。

---

### Task 1: 热库开库、schema、slot 状态

**Files:**
- Create: `packages/dsh-invest/src/host/catalog/store.ts`
- Test: `packages/dsh-invest/tests/host/catalog/store.spec.ts`

**Interfaces:**
- Produces:
  - `interface CatalogStoreOptions { readonly file: string; readonly archiveFile: string; readonly now?: () => number; readonly warn?: (message: string) => void }`
  - `interface CatalogStore { available(): boolean; slot(id: string): CatalogSlotState | undefined; slots(): readonly CatalogSlotState[]; close(): void }`（本 Task 先只给这三个 + 构造）
  - `function createCatalogStore(options: CatalogStoreOptions): CatalogStore`
- 热库 DDL 按设计文档 §5.3：`slot`、`active_instrument`、`previous_instrument`、`staging_instrument`、`generation`、`source_sample`、`source_state`、`lease`、`override`、`meta`。
- `active_instrument` 加 `seq INTEGER NOT NULL`；索引 `active_base_seq(base_upper, seq)`、`active_ticker_upper`、`active_class_base`。
- `meta` 键：`revision`、`next_seq`、`schema`、`last_gc_at`。

- [ ] **Step 1: 写失败测试**

用 `mkdtempSync` 临时目录：
- 首次 `available()` 为 true；`slots()` 为空；
- 数据库文件被创建；`PRAGMA user_version` = 1；
- 写入一条 `slot` 行（测试直接 SQL？Store 还没有 commit，用 `openForTest` 或测试走 `commit` 不可行）——本 Task 先测 `available/close/reopen`；slot 读写放到 Task 2。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/store.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现开库**

`createCatalogStore` 懒开：`mkdirSync(dirname(file))`；`DatabaseSync`；`PRAGMA journal_mode=WAL; synchronous=NORMAL; busy_timeout=5000; auto_vacuum=INCREMENTAL;`；`user_version=0` 时执行 DDL 并设 1；版本不匹配时 `renameSync` 到 `.stale-<ts>` 重建（缓存允许丢）；`quick_check` 不通过时 `.corrupt-<ts>` 重建。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/store.ts packages/dsh-invest/tests/host/catalog/store.spec.ts
git commit -m "feat(catalog): open hot catalog sqlite"
```

---

### Task 2: staging、commit、previous 交换、digest

**Files:**
- Modify: `packages/dsh-invest/src/host/catalog/store.ts`
- Test: `packages/dsh-invest/tests/host/catalog/store.spec.ts`

**Interfaces:**
- Produces:
  - `interface CatalogCommitInput { slot: CatalogSlotDecl; owner: string; source: string; contributors: readonly CatalogContributor[]; asOf: number; rows: readonly CatalogRow[]; missing?: readonly CatalogField[] }`
  - `interface CatalogCommitResult { generation: number; rows: number; digest: string; bytes: number }`
  - `commit(input): CatalogCommitResult`（失败抛 `CatalogStoreError`，code `lease-lost` / `empty` / `too-many-rows` / `too-large` / `bad-row`）
- 规则：
  - `rows` 为空且 `slot.limits.allowEmpty !== true` → `empty`。
  - 行数 > `maxRows` → `too-many-rows`；`JSON.stringify` 估算字节 > `maxBytes` → `too-large`。
  - `ticker` 空/重复、`assetClass` 非白名单、`mintick` 非有限正数（若存在）、`price` 不在 0..1（若存在）→ `bad-row`。
  - `digest` = sha256(JSON.stringify(rows 按 ticker 排序)) 的前 16 位 hex。
  - `seq` 从 `meta.next_seq` 起逐行 +1，写回。
  - 事务：校验 lease owner；`staging` 插入；`generation` 插入；`DELETE previous`/`INSERT previous SELECT active`；`DELETE active`/`INSERT active SELECT staging`；更新 `slot`、`meta.revision`、`meta.next_seq`。
  - 成功返回新 generation。

- [ ] **Step 1: 写失败测试**

- 第一次 commit：`slot()` 的 `generation=1`、`previousGeneration` undefined、`rows` 正确、`state='active'`；
- 第二次 commit：`generation=2`、`previousGeneration=1`；`active` 2 行、`previous` 1 行；
- 空目录（allowEmpty false）抛 `empty`，active 不变；
- 重复 ticker 抛 `bad-row`；
- lease 不属于 owner 时抛 `lease-lost`；
- 两次 commit 的 `digest` 不同；同样 rows 重开 store 后 digest 相同。

- [ ] **Step 2: 跑测试确认失败**；Run 同上。
- [ ] **Step 3: 实现 commit**；`crypto.createHash('sha256')`；`DatabaseSync.prepare` 复用；事务 `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/store.ts packages/dsh-invest/tests/host/catalog/store.spec.ts
git commit -m "feat(catalog): commit generations into hot store"
```

---

### Task 3: 冷库、搬代、崩溃对账

**Files:**
- Modify: `packages/dsh-invest/src/host/catalog/store.ts`
- Create: `packages/dsh-invest/src/host/catalog/rotate.ts`
- Test: `packages/dsh-invest/tests/host/catalog/rotate.spec.ts`

**Interfaces:**
- Produces:
  - `interface CatalogRotator { archivePrevious(slot: string): boolean; gc(now: number, retention: CatalogRetention): CatalogGcReport; reconcile(): void; }`
  - `createCatalogRotator({ hot, archiveFile, warn }): CatalogRotator`
  - `CatalogStore.gc(now: number): CatalogGcReport`（内部用默认 retention；可后续传 slot retention）
- 冷库 DDL 按设计文档 §5.4：`generation_cold`、`instrument_cold`、`generation_cold_retired`。
- `archivePrevious`：`ATTACH DATABASE archiveFile AS cold` 一次；`INSERT OR REPLACE INTO cold.generation_cold SELECT ... FROM generation WHERE state='previous'`；`INSERT OR REPLACE INTO cold.instrument_cold SELECT ... FROM previous_instrument`；不删热库。
- `reconcile`：删除冷库里仍存在于热库 `previous_instrument` 的同一代（重复）；删除热库里既非 active 也非 previous 的 generation。
- `gc`：冷库按 `(retired_at, keepGenerations)` 删除；`incremental_vacuum`；返回 `{generations, rows, bytes}`。

- [ ] **Step 1: 写失败测试**

- 三次 commit 后：冷库有 gen1，热库 previous=gen2、active=gen3；
- 冷库文件存在且能独立打开查询 gen1 行；
- 模拟“冷库已写、热库事务失败”：手动复制 gen2 到冷库后不换指针，`reconcile()` 删除冷库重复；
- `gc` 后 cold 只剩最近 keepGenerations 代。

- [ ] **Step 2: 跑测试确认失败**；Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/rotate.spec.ts`
- [ ] **Step 3: 实现冷库 + 搬代 + 对账**；跨库复制用两条语句（先 cold generation，再 cold instruments），失败回滚 cold 事务，不影响 hot。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/store.ts packages/dsh-invest/src/host/catalog/rotate.ts packages/dsh-invest/tests/host/catalog/rotate.spec.ts
git commit -m "feat(catalog): archive retired generations into cold sqlite"
```

---

### Task 4: search / get / iterate / snapshot

**Files:**
- Modify: `packages/dsh-invest/src/host/catalog/store.ts`
- Test: `packages/dsh-invest/tests/host/catalog/search.spec.ts`

**Interfaces:**
- `search(q: CatalogSearchQuery): CatalogPage`
- `get(key: CatalogLookup): CatalogHit | undefined`
- `snapshot(slot: string): CatalogSnapshot | undefined`
- `iterate(slot: string, filter?: CatalogFilter): AsyncIterable<readonly CatalogRow[]>`
- 游标：`encodeCatalogCursor({ revision, rank, baseUpper, seq })` / `decodeCatalogCursor(text)`；base64url JSON；非法游标 → `bad-args`（路由层 400，store 返回空页并带 `resync: true`？本 Task 让 store 抛 `CatalogStoreError('bad-cursor')`）。
- `search` 返回 `{ q, rows, total, limit, revision, nextCursor?, staleSlots, asOf }`；`staleSlots` 由 `slot.state==='stale'` 或 `age > hardTtl` 得出。

排序：
- `q` 空：`rank=0`，`ORDER BY base_upper, seq`。
- `q` 非空：`rank = CASE WHEN ticker_upper=? THEN 0 WHEN base_upper=? THEN 1 WHEN ticker_upper LIKE ? THEN 2 WHEN base_upper LIKE ? THEN 3 ELSE 4 END`，`ORDER BY rank, base_upper, seq`。
- 游标条件：`rank > ? OR (rank = ? AND (base_upper > ? OR (base_upper = ? AND seq > ?)))`。

- [ ] **Step 1: 写失败测试**

- 提交 3 个 slot 的 active 行（`BTCUSDT`、`ETHUSDT`、`000001`），搜 `BTC` 命中且有 `revision`；
- `limit=1` 翻两页无重复；`nextCursor` 解码后 `revision` 一致；
- 换代后旧游标仍能返回不重复的后续行（或 `revisionChanged: true`，二选一并在计划里钉死：**返回 `revision` 字段，客户端自行判断**）；
- `get` 按 `(venue,ticker,market)` 命中；
- `snapshot(slot).iterate({status:'trading'})` 只返回 trading 行；
- `stale` slot 出现在 `staleSlots`。

- [ ] **Step 2: 跑测试确认失败**；Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/search.spec.ts`
- [ ] **Step 3: 实现**；搜索结果用子查询算 `rank`；`total` 用同一 WHERE 的 `COUNT(*)`；`iterate` 按 `seq` 分批 512 行。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/store.ts packages/dsh-invest/tests/host/catalog/search.spec.ts
git commit -m "feat(catalog): search and snapshot reads"
```

---

### Task 5: lease / due / samples / overrides

**Files:**
- Modify: `packages/dsh-invest/src/host/catalog/store.ts`
- Test: `packages/dsh-invest/tests/host/catalog/lease.spec.ts`

**Interfaces:**
- `claim(slot, owner, ttlMs, now): boolean`
- `release(slot, owner): void`
- `due(now): readonly CatalogSlotState[]`
- `nextDueAt(): number | undefined`
- `record(slot, source, sample, retryAfterMs?): void`
- `samples(slot, source): readonly SceneSample[]`
- `stateOf(slot, source): { breakerUntil?: number; demoteUntil?: number; probation?: boolean }`
- `sources(slot): readonly CatalogSourceReport[]`
- `lastRows(slot, source): number | undefined`
- `schedule(slot, next: { nextRefreshAt?: number; state?: CatalogSlotState['state']; error?: CatalogError }): void`
- `setOverride(slot, source, mode: 'pin'|'exclude'|null): void`
- `overrides(): ReadonlyMap<string, 'pin'|'exclude'>`

- [ ] **Step 1: 写失败测试**
  - 两个 owner 同时 claim 同一 slot：第一个 true，第二个 false；
  - 过期后第二个能 claim；
  - `record` 两次失败后 `breakerUntil > now`（5m 起），成功一次清零；
  - `due` 只返回 `next_refresh_at <= now` 且没有有效 lease 的 slot；
  - `setOverride` 后 `overrides()` 有值，`null` 删除。
- [ ] **Step 2: 跑测试确认失败**；Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/lease.spec.ts`
- [ ] **Step 3: 实现**；`source_state` 表存 failures/cooldown/breaker_until/demote_until/last_rows；`record` 中性码不增加 failures（复用 `isNeutralSceneCode`）。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/store.ts packages/dsh-invest/tests/host/catalog/lease.spec.ts
git commit -m "feat(catalog): leases, due slots and source samples"
```

---

### Task 6: GC / report / close

**Files:**
- Modify: `packages/dsh-invest/src/host/catalog/store.ts`
- Test: `packages/dsh-invest/tests/host/catalog/gc.spec.ts`

**Interfaces:**
- `gc(now: number): CatalogGcReport`（GC 节流：`last_gc_at` < 1h 时直接返回 0）
- `schedule(slot, next)` 更新 `next_refresh_at`/`state`/`last_error`，不触碰行。
- `report(): CatalogReport`（revision、slots、sources；不读冷库）
- `close(): void`（先 detach cold，再 close hot）

- [ ] **Step 1: 写失败测试**
  - staging 超过 1h 被删；
  - 冷库超过 retention 的代被删；
  - `report` 包含 `revision/slots/sources`，不抛；
  - close 后 `available()` false，重复 close 不抛。
- [ ] **Step 2: 跑测试确认失败**；Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/gc.spec.ts`
- [ ] **Step 3: 实现**；`PRAGMA incremental_vacuum(256)`；删除 `generation_cold` 时先删 `instrument_cold`。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/store.ts packages/dsh-invest/tests/host/catalog/gc.spec.ts
git commit -m "feat(catalog): gc and store report"
```

## 完成标准

- `pnpm --filter dsh-invest run typecheck` 通过。
- `pnpm --filter dsh-invest exec vitest run tests/host/catalog/store.spec.ts tests/host/catalog/rotate.spec.ts tests/host/catalog/search.spec.ts tests/host/catalog/lease.spec.ts tests/host/catalog/gc.spec.ts` 全绿。
