# 04 · 消费方、湖、旧路径清理

> **For agentic workers:** 先读 00-index、03 的 Service/Routes 接口、设计文档 §9/§11。本计划把搜索、图表、自选、票据、湖与 `/data/:venue/symbols` 切到 catalog，并删除旧实现。

**Goal:** 所有消费者读同一份 active generation；客户端零轮询；湖名录与 `/symbols` 不再各拉一遍上游；旧 warm/JSON 缓存/湖名录定时器退役。

**Architecture:** `CatalogService` 是唯一读面；`/data/:venue/symbols` 通过 HostFeed 注入的 `catalogSymbols` 走快照；湖的 `symbolsOfVenue` 优先 catalog，driver 只做兜底；客户端用 mux `catalog` 事件替代 `setInterval`。

**Tech Stack:** 现有 React 客户端、HostFeed、Lake、MuxClient。

**Spec:** [`docs/catalog/index.html`](../../catalog/index.html)

## Global Constraints

- 不新增客户端轮询；没有 mux 时就不推送，不退回定时器。
- `/data/:venue/symbols` 对 catalog-backed venue 不再读写 per-workspace JSON。
- 湖名录不再自己写 `instrument.json`；`instruments-refresh.ts` 与 24h 定时器删除。
- 旧 HTTP 路径保留兼容；旧内部模块删除。
- 只跑本 Task 的测试。

## Review Focus

1. 没有 catalog 的 venue（history-only/详情）不能因为切读面变成“永远空”。
2. `catalogSymbols` 返回的 `market` 轴必须保留；同一 venue 的 spot/perp 共用 ticker 时不能丢。
3. 搜索翻页期间换代：游标带 `revision`，不能重复行。
4. 自选弹窗首次打开时没有事件可等：先读一次 `/catalog/slots`，再订阅。
5. 湖下载拿到 `missing:['status']` 时必须拒绝，而不是把 unknown 当 trading。

---

### Task 1: HostFeed `catalogSymbols` 注入

**Files:**
- Modify: `packages/dsh-invest/src/host/feed/index.ts`（`HostFeedOptions` 加 `catalogSymbols?`；`symbolsOf` 首查）
- Modify: `packages/dsh-invest/src/host/settings/runtime.ts`（透传 `catalogSymbols`）
- Modify: `packages/dsh-invest/src/index.ts`（`catalogSymbols: async (venue) => { const result = await catalogService.catalogRowsForVenue(venue); if (result === undefined) return undefined; return { asOf: result.asOf, symbols: result.rows.map((row) => ({ ticker: row.ticker, market: row.market, ...(row.name === undefined ? {} : { description: row.name }), type: row.type, ...(row.mintick === undefined ? {} : { mintick: row.mintick }) })) }; }`）
- Test: `packages/dsh-invest/tests/host/feed/catalog-symbols.spec.ts`

**Interfaces:**
- `HostFeedOptions.catalogSymbols?: (venue: string) => Promise<FeedSymbolsResult | undefined>`
- `InvestRuntimeOptions.catalogSymbols?: (venue: string) => Promise<FeedSymbolsResult | undefined>`
- `symbolsOf(venue)`：先 `await catalogSymbols?.(venue)`；有值直接返回（不写内存/磁盘）；undefined 才走旧路径。
- `FeedSymbolsResult` 形状不变：`{ symbols: VenueSymbol[]; asOf: number }`，每行带 `market`。

- [ ] **Step 1: 写失败测试**
  - 注入 `catalogSymbols` 返回 2 行：`feed.symbols('sse')` 返回它们，且不触发 `symbolsRequest`/磁盘写；
  - 返回 undefined：旧路径照常（用假 fetch）；
  - 行 `market:'spot'`/`'perp'` 原样保留。
- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/feed/catalog-symbols.spec.ts`

- [ ] **Step 3: 实现**；`catalogSymbols` 放在 `symbolsOf` 最前面，早于 `venue` 查找/sdk 分支；错误不吞（让路由回答）。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/feed/index.ts packages/dsh-invest/src/host/settings/runtime.ts packages/dsh-invest/tests/host/feed/catalog-symbols.spec.ts
git commit -m "feat(feed): read symbols from catalog snapshot"
```

---

### Task 2: 湖 `symbolsOfVenue` 优先 catalog

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/index.ts`（`LakeRuntimeOptions.catalog?`；`symbolsOfVenue` 首查）
- Modify: `packages/dsh-invest/src/index.ts`（创建湖时传 `catalog: () => catalogService`）
- Test: `packages/dsh-invest/tests/host/lake/catalog-symbols.spec.ts`

**Interfaces:**
- `LakeRuntimeOptions.catalog?: () => { snapshotFor(venue: string, marketType: string): CatalogSnapshot | undefined }`
- `symbolsOfVenue(venue, marketType, driver)`：
  1. catalog snapshot 有行 → 过滤 `status === 'trading'`，返回 `symbols`；
  2. 没有 snapshot / 空 → 旧 `cache.instrumentsOf` → `driver.bars.listInstruments()`。
- `CatalogService.snapshotFor(venue, marketType)` 走 `slotForVenue` + `snapshot(slot)`（Task 4 的 service 补方法）。

- [ ] **Step 1: 写失败测试**：假 catalog 返回 2 行 trading + 1 行 halted → 只返回 trading；catalog 返回 undefined → driver 被调用；catalog 抛错 → 回落 driver（不阻断下载）。
- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/catalog-symbols.spec.ts`

- [ ] **Step 3: 实现**；`symbolsOfVenue` 加 catalog 分支；`marketOf`/`volumeOf` 不变。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/lake/index.ts packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/lake/catalog-symbols.spec.ts
git commit -m "feat(lake): read instrument symbols from catalog"
```

---

### Task 3: 图表标的搜索改游标

**Files:**
- Modify: `packages/dsh-invest/src/client/chart/symbol-search/catalog.ts`
- Test: `packages/dsh-invest/tests/client/chart/symbol-search/catalog.spec.ts`（新建或更新）

**Interfaces:**
- `readCatalog` 循环：`cursor` 优先；服务端返回 `nextCursor` 就继续；没有就停；最多 20 页/2000 行上限。
- 返回值新增 `revision?: number`、`stale?: boolean`、`asOf?: number`；`CatalogSnapshot` 形状保持 `{ rows, warming? }` 兼容。
- `/catalog/search` 请求参数：`venues`、`limit=2000`、`cursor`；不再发 `offset`（旧宿主不支持 cursor 时，响应没有 `nextCursor` 就停）。

- [ ] **Step 1: 写失败测试**：两次响应带 `nextCursor` → 请求第二次带 cursor；第三次 `nextCursor` 缺席 → 停；服务端 400 → 回退 `/data/:venue/symbols`。
- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/symbol-search/catalog.spec.ts`

- [ ] **Step 3: 实现**；保留 `warmingOf`/`rowsOf` 导出；新增 `revisionOf`。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/chart/symbol-search/catalog.ts packages/dsh-invest/tests/client/chart/symbol-search/catalog.spec.ts
git commit -m "feat(client): cursor pagination for catalog search"
```

---

### Task 4: 客户端 catalog 事件端口

**Files:**
- Create: `packages/dsh-invest/src/client/mux/catalog.ts`
- Create: `packages/dsh-invest/src/client/catalog-events.ts`
- Modify: `packages/dsh-invest/src/client/index.ts`（安装/卸载端口）
- Modify: `packages/dsh-invest/src/client/index.ts` 的公开导出（给 watchlist 用）
- Test: `packages/dsh-invest/tests/client/catalog-events.spec.ts`

**Interfaces:**
- `createMuxCatalogPort(mux: MuxClient): CatalogEventPort`
  - `subscribe({ slot?: string }, listener: (event: CatalogEvent) => void): () => void`
  - 使用 `mux.subscribe({ kind:'catalog', key:{ slot: slot ?? null } }, { onFrame })`。
- `catalog-events.ts`：
  - `installCatalogEventPort(port: CatalogEventPort | undefined): () => void`
  - `subscribeCatalogEvents(listener, slot?): () => void`（没有端口时 no-op）
- `client/index.ts`：`const removeCatalogPort = mux === undefined ? undefined : installCatalogEventPort(createMuxCatalogPort(mux));`；dispose 里 `removeCatalogPort?.()`。
- 从 `client/index.ts` 导出 `subscribeCatalogEvents` 与 `type CatalogEvent`（watchlist 包用）。

- [ ] **Step 1: 写失败测试**：安装假 port，`subscribeCatalogEvents` 收到事件；卸载后不再收；没有 port 时返回幂等 disposer。
- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/catalog-events.spec.ts`

- [ ] **Step 3: 实现**；端口安装早于 `mountShell`（与 quotes/dataset 同层）；不新建 socket。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/mux/catalog.ts packages/dsh-invest/src/client/catalog-events.ts packages/dsh-invest/src/client/index.ts packages/dsh-invest/tests/client/catalog-events.spec.ts
git commit -m "feat(client): catalog event port"
```

---

### Task 5: 自选添加弹窗去轮询

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/components/add-symbol-dialog.tsx:768-795`（删除 `setInterval`）
- Modify: `packages/dsh-invest-watchlist/src/client/api.ts`（如需解析新 status 形状）
- Test: `packages/dsh-invest-watchlist/tests/client/surface.spec.tsx` / `api.spec.ts`

**Interfaces:**
- 打开弹窗：`catalogStatus()` 一次 → 订阅 `subscribeCatalogEvents`。
- 事件映射：
  - `slot.state === 'refreshing'` → 更新进度（`progress`/`pending`）；
  - `revision` → `refreshFirstPage()` / `refreshLoadedPages()`；
  - `slot.state === 'failed'` → 追加/更新失败源。
- 卸载/关闭：调用返回的 disposer；不保留 timer。
- `warming` 兼容字段仍可读；没有事件时只显示一次状态。

- [ ] **Step 1: 写失败测试**：mock `subscribeCatalogEvents` 捕获 listener；触发 `revision` 后 `catalogSearch` 被再次调用；组件卸载后 listener disposer 被调用；`vi.useFakeTimers` 下不再有 1200ms 轮询。
- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/surface.spec.tsx`

- [ ] **Step 3: 实现**；`useEffect` 里订阅；事件回调通过 ref 读最新 `mode`/`alive`，避免 stale closure。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-watchlist/src/client/components/add-symbol-dialog.tsx packages/dsh-invest-watchlist/src/client/api.ts packages/dsh-invest-watchlist/tests/client/surface.spec.tsx
git commit -m "feat(watchlist): subscribe catalog events instead of polling"
```

---

### Task 6: 票据 `openSymbolPicker` 去轮询

**Files:**
- Modify: `packages/dsh-invest/src/client/symbol-picker.ts:106-128`
- Test: `packages/dsh-invest/tests/client/symbol-picker.spec.ts`

**Interfaces:**
- 删除 `startPoll`/`stopPoll` 与 `setInterval`。
- `subscribeCatalogEvents(event => { if (event.type==='revision' || event.slot===slot) void load(); })`；`load` 仍读一次 `readCatalog`。
- `warming` 只在 `load` 时读一次；不再每秒问。
- 关闭时 disposer。

- [ ] **Step 1: 写失败测试**：`vi.useFakeTimers()` + 触发事件 → `load` 被调用；不再有 1500ms 定时器。
- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/symbol-picker.spec.ts`

- [ ] **Step 3: 实现**；`catalogOf` 仍用 `readCatalog`。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/symbol-picker.ts packages/dsh-invest/tests/client/symbol-picker.spec.ts
git commit -m "feat(client): symbol picker uses catalog events"
```

---

### Task 7: 首页搜索与详情/换源的 stale 语义

**Files:**
- Modify: `packages/dsh-invest-home/src/client/discover/search.ts:230-270`
- Modify: `packages/dsh-invest/src/client/catalog-api.ts`
- Test: `packages/dsh-invest-home/tests/client/discover/search.spec.tsx`、`packages/dsh-invest/tests/client/catalog-api.spec.ts`

**Interfaces:**
- 首页搜索：读 `revision`/`staleSlots`；空结果 + `staleSlots` 非空 → 仍显示空，不抛 `SearchUnavailable`；`warming` 兼容字段缺席时不再等待。
- `catalog-api.ts`：`/catalog/instrument` 优先，失败回落 `/catalog/symbol`；解析 `asOf/stale`。
- 换源建议：`get` 返回 `stale` 时仍可用，但候选列表条数不变。

- [ ] **Step 1: 写失败测试**：首页响应 `{rows:[], revision:1, staleSlots:['sse:etf']}` → 返回空数组而不是 `warming` 异常；详情响应带 `stale:true` → 结果带 stale 标记。
- [ ] **Step 2: 跑测试确认失败**；差量命令：`pnpm --filter dsh-invest-home exec vitest run tests/client/discover/search.spec.tsx`，`pnpm --filter dsh-invest exec vitest run tests/client/catalog-api.spec.ts`。
- [ ] **Step 3: 实现**；保留 `SearchUnavailable` 只在 503 时抛。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-home/src/client/discover/search.ts packages/dsh-invest/src/client/catalog-api.ts packages/dsh-invest-home/tests/client/discover/search.spec.tsx packages/dsh-invest/tests/client/catalog-api.spec.ts
git commit -m "feat(client): stale-aware catalog reads"
```

---

### Task 8: 删除旧实现与迁移

**Files:**
- Delete: `packages/dsh-invest/src/host/catalog/warm.ts`
- Rewrite: `packages/dsh-invest/src/host/catalog/index.ts`（只做 barrel）
- Delete: `packages/dsh-invest/src/host/feed/symbols-cache.ts`
- Delete: `packages/dsh-invest/src/host/lake/instruments-refresh.ts`
- Modify: `packages/dsh-invest/src/index.ts`（去掉 `createCatalogIndex`/`createCatalogWarmer`/`symbolsDisk` 相关装配）
- Modify: `packages/dsh-invest/src/host/settings/runtime.ts`（去掉 `symbolsDisk`、`lakeIndex` 旧名录注入）
- Delete tests: `tests/host/catalog/index.spec.ts`、`tests/host/catalog/warm.spec.ts`、`tests/host/lake/instruments-refresh.spec.ts`
- Test: `tests/host/catalog/legacy-cleanup.spec.ts`

**Interfaces:**
- `src/host/catalog/index.ts`：
  ```ts
  export * from './slots.ts';
  export * from './sources.ts';
  export * from './arbiter.ts';
  export * from './merge.ts';
  export * from './store.ts';
  export * from './events.ts';
  export * from './coordinator.ts';
  export * from './service.ts';
  export * from './routes.ts';
  ```
- Store 开库时若 `user_version=0` 且存在旧 `symbol` 表：把文件 rename 成 `catalog.sqlite.legacy-<ts>`，重建新库（缓存允许丢）。
- 启动清理：删除 `<workspace>/.dsh/invest/cache/symbols/` 下的 `*.json`（只删这个已知目录，记一条日志）。
- `grep -R "createCatalogIndex\\|CatalogWarmer\\|symbolsDisk\\|instruments-refresh" packages/dsh-invest/src` 为空。

- [ ] **Step 1: 写失败测试**：旧 schema 文件（手工建 `symbol` 表）打开新 store → 文件被改名、新库可用；旧 JSON 目录在启动清理后不存在；barrel 导出可用。
- [ ] **Step 2: 跑测试确认失败**；Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/legacy-cleanup.spec.ts`
- [ ] **Step 3: 删除/改写**；`tests/host/catalog/routes.spec.ts` 已由 03 重写；旧 `index.spec.ts/warm.spec.ts` 删除。
- [ ] **Step 4: 跑测试确认通过**；Run 同上 + `pnpm --filter dsh-invest run typecheck`。
- [ ] **Step 5: Commit**

```bash
git add -A packages/dsh-invest/src/host/catalog packages/dsh-invest/src/host/feed packages/dsh-invest/src/host/lake packages/dsh-invest/src/index.ts packages/dsh-invest/src/host/settings/runtime.ts packages/dsh-invest/tests/host/catalog packages/dsh-invest/tests/host/lake
git commit -m "refactor(catalog): remove legacy warm and symbols cache"
```

## 完成标准

- `grep -R "setInterval" packages/dsh-invest-watchlist/src/client/components/add-symbol-dialog.tsx packages/dsh-invest/src/client/symbol-picker.ts` 无输出。
- `grep -R "/catalog/status" packages/dsh-invest*/src/client` 只剩一次性读取，没有定时器。
- 湖与 `/data/:venue/symbols` 都走 catalog；没有 catalog 的 venue 回落旧路径/`not-covered`。
- 相关测试全绿；`typecheck` 通过。
