# 自选表矩阵增量与单元格缓存 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让自选表按行/列/单元格接收增量帧并逐格更新，同时把行情单元格缓存到 localStorage，首屏先画表头与缓存。

**Architecture:** 现有 mux kind 增加 `delta: true` 订阅选项；宿主为每个订阅者挂一个 projector，把完整上游帧投影成首帧完整、后续增量的帧。客户端 store 应用文档/行情/组合增量，GridTable 用 Grid 数据表的 `setCell/setRow/deleteRows` 做增量。行情帧持久化到 localStorage，首屏用缓存画整张表。

**Tech Stack:** TypeScript、React 18、Cordis 插件、Vitest、Playwright、Highcharts Grid Lite。

**Status:** implemented（2026-12-03）

**Spec:** `docs/superpowers/specs/2026-12-03-watchlist-table-delta-design.md`

## Global Constraints

- 只改 `packages/dsh-invest`、`packages/dsh-invest-watchlist`、`packages/dsh-invest-asset` 与对应测试/e2e。
- 资产页继续收完整帧；只有自选客户端带 `delta: true`。
- 旧核心没有 `tableDelta` 能力时，客户端不发送 `delta`；客户端增量、渐进首屏、单元格缓存仍工作。
- 行序变化允许整表替换；只有行序稳定时做逐格/逐行增量。
- 行情缓存 30 分钟、最多 2,000 行；只持久化 `workspace:<路径>` 与 `global`。
- 不写解释性 UI 文案；新增状态文案先进 i18n 两份字典。
- 每个任务只跑自己的测试；提交只 `git add` 本任务文件。

## Review Focus

- 增量帧在 base/seq 不匹配时必须回完整帧或重订阅，不能把增量套到没收到过的状态上。
- `setCell` 后 formatter/style 必须重跑；不重跑时退化为 `setRow`。
- 行情增量不能把上游漏行当成删除；漏行保留上一份行情。
- 旧核心收到 `delta` key 会报 `bad-args`；客户端必须先探测 `tableDelta`。
- 4× CPU 降速下 10,000 行首屏不能因为逐格 diff 变成更长阻塞；行序变化直接整表替换。

---

### Task 1: 核心能力位与 key 归一

**Files:**
- Modify: `packages/dsh-invest/src/client/invest/service.ts`（`INVEST_FEATURES` 加 `tableDelta`）
- Modify: `packages/dsh-invest/src/host/mux/kinds/watchlist.ts`（key 允许 `delta`）
- Modify: `packages/dsh-invest/src/host/mux/kinds/quotes.ts`（key 允许 `delta`）
- Modify: `packages/dsh-invest/src/host/mux/kinds/portfolios.ts`（key 允许 `delta`）
- Modify: `packages/dsh-invest/src/client/mux/port.ts`（三个 need 类型加 `delta?`）
- Test: `packages/dsh-invest/tests/host/mux/kinds/watchlist.spec.ts`
- Test: `packages/dsh-invest/tests/host/mux/kinds/quotes.spec.ts`
- Test: `packages/dsh-invest/tests/host/mux/kinds/portfolios.spec.ts`

**Interfaces:**
- `normalizeWatchlistKey(raw)` 返回 `{ scope?, workspace?, delta?: true }`。
- `normalizeQuotesKey(raw)` 返回原字段 + `delta: boolean`。
- `normalizePortfoliosKey(raw)` 返回 `{ workspace?, delta?: true }`。
- 三个 identity 都不含 `delta`。

- [ ] **Step 1: 写 key 归一失败测试**：三个 spec 各加一例，`{delta:true}` 通过、`delta` 非 boolean 报错、同作用域不同 `delta` 的 identity 相等。
- [ ] **Step 2: 跑测试确认失败**：`pnpm --filter dsh-invest exec vitest run tests/host/mux/kinds/{watchlist,quotes,portfolios}.spec.ts -t "delta"`
- [ ] **Step 3: 改三个归一器与 `INVEST_FEATURES`**：允许 `delta`，identity 不拼接它。
- [ ] **Step 4: 跑测试确认通过**。
- [ ] **Step 5: 提交**：`git add` 上述源码与测试，`git commit -m "feat(mux): 增量订阅的 tableDelta 能力与 delta key"`。

### Task 2: 文档 projector 与字段目录

**Files:**
- Modify: `packages/dsh-invest/src/host/mux/kinds/watchlist.ts`
- Modify: `packages/dsh-invest/src/client/mux/port.ts`（`WatchlistDocumentFrame` 加 `delta?`/`fields?`；解析完整/增量）
- Modify: `packages/dsh-invest/src/client/watchlist-document-api.ts`（options 加 `delta?`）
- Modify: `packages/dsh-invest/src/index.ts:5739`（planner 注入 fields provider）
- Test: `packages/dsh-invest/tests/host/mux/kinds/watchlist.spec.ts`

**Interfaces:**
- `createWatchlistPlanner(options & { fields?: () => readonly WatchlistFieldDecl[] })`。
- `plan.project` 在 `key.delta` 时存在；首帧原样带 `fields`，后续 `{revision, source, delta, fields?}`。
- `WatchlistDocumentFrame = { revision, source, document?, delta?, fields? }`。

- [ ] **Step 1: 写 projector 测试**：首帧完整、第二帧只有变化 item、删除 item、labels/view 变化、revision 回退发完整帧、fields 随首帧。
- [ ] **Step 2: 跑测试确认失败**。
- [ ] **Step 3: 实现 `createWatchlistDeltaProjector` 与 fields 注入**：变化行超过一半或首帧发完整。
- [ ] **Step 4: 改端口解析**：`watchlistFrameOf` 接受 `delta`/`fields`；options 透传 `delta`。
- [ ] **Step 5: 跑测试与 `tsc` 确认通过**。
- [ ] **Step 6: 提交**。

### Task 3: 行情 projector 与相等判据

**Files:**
- Modify: `packages/dsh-invest/src/host/mux/kinds/quotes.ts`
- Modify: `packages/dsh-invest/src/client/mux/port.ts`（`QuotesFrame`/`QuotesDelta`/`seq`/`base`，`onQuotesDelta?`）
- Modify: `packages/dsh-invest/src/host/quotes/subscription.ts`（`sameQuote` 改为表格字段判据）
- Test: `packages/dsh-invest/tests/host/mux/kinds/quotes.spec.ts`

**Interfaces:**
- `createQuotesDeltaProjector()`：首帧 `{quotes, seq:0}`，后续 `{delta:{upsert}, base, seq}`。
- `sameQuoteForTable(a,b)` 比较表格字段，排除 `fetchedAt`；`merge` 与 projector 共用。
- 端口 `subscribeRows` 的 need 带 `delta?`，handlers 带 `onQuotesDelta?`。

- [ ] **Step 1: 写 projector 测试**：首帧完整、第二帧只含价格变化行、spark/name 单独变化能发出、空增量、seq/base 递增。
- [ ] **Step 2: 跑测试确认失败**。
- [ ] **Step 3: 实现相等判据与 projector**；替换 `sameQuote`。
- [ ] **Step 4: 改端口解析与 type**。
- [ ] **Step 5: 跑测试与 `tsc`**。
- [ ] **Step 6: 提交**。

### Task 4: 组合 projector 与资产服务透传

**Files:**
- Modify: `packages/dsh-invest/src/host/mux/kinds/portfolios.ts`
- Modify: `packages/dsh-invest/src/client/portfolios-api.ts`（options `delta?`）
- Modify: `packages/dsh-invest/src/client/mux/port.ts`（PortfoliosFrame delta/seq/base，`onDelta?`）
- Modify: `packages/dsh-invest-asset/src/client/service.ts`（`delta?`、`onDelta?`、`InvestAssetDelta`）
- Modify: `packages/dsh-invest-asset/src/client/invest-asset.ts`（透传/映射 delta）
- Test: `packages/dsh-invest/tests/host/mux/kinds/portfolios.spec.ts`
- Test: `packages/dsh-invest-asset/tests/client/invest-asset.spec.ts`

**Interfaces:**
- `createPortfoliosDeltaProjector()`：首帧 `{portfolios, failures, seq:0}`，后续 `{delta:{upsert,remove}, failures, base, seq}`。
- `InvestAssetSubscribeOptions.delta?: boolean`；`InvestAssetHandlers.onDelta?(delta, meta)`。
- 资产页不传 `delta`，行为不变。

- [ ] **Step 1: 写 projector 与服务测试**（首帧、切片改、切片删、seq/base）。
- [ ] **Step 2: 跑测试确认失败**。
- [ ] **Step 3: 实现 projector 与端口解析**。
- [ ] **Step 4: 改资产服务透传并映射**。
- [ ] **Step 5: 跑测试与 `tsc`**。
- [ ] **Step 6: 提交**。

### Task 5: 自选 store 应用文档/行情增量

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/changes.ts`（帧回调 + fields）
- Modify: `packages/dsh-invest-watchlist/src/client/store.ts`（`applyDocumentFrame`、行情增量、seq 重订阅）
- Modify: `packages/dsh-invest-watchlist/src/client/quotes-window.ts`（`delta: true` 与新回调）
- Test: `packages/dsh-invest-watchlist/tests/client/store.spec.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/changes.spec.ts`（如不存在则新建）

**Interfaces:**
- `WatchlistStore.applyDocumentFrame(frame: WatchlistDocumentFrame): void`。
- `WatchlistQuotesStream` 回调接受 `{ quotes?: ..., delta?: ..., seq?, base? }`。
- 文档 delta 基准不匹配 → `refresh()`；行情 seq 不匹配 → 停订重订。

- [ ] **Step 1: 写测试**：文档 delta 应用且不发 HTTP；基准不匹配回读；行情 delta 合并保留未出现行；seq 不匹配重订；空增量只推进 lastUpdated。
- [ ] **Step 2: 跑测试确认失败**。
- [ ] **Step 3: 实现 `applyDocumentFrame` 与行情帧合并**。
- [ ] **Step 4: 改 changes/quotes-window**。
- [ ] **Step 5: 跑测试与 `tsc`**。
- [ ] **Step 6: 提交**。

### Task 6: 持仓增量应用

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/positions.ts`
- Modify: `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx`（传 `delta` 能力位）
- Test: `packages/dsh-invest-watchlist/tests/client/positions.spec.ts` 或 `surface.spec.tsx`

**Interfaces:**
- `PositionsReadOptions.delta: boolean`。
- `usePositions` 对 `onDelta` 按 portfolio id upsert/remove，写缓存；seq 不匹配 `attempt+1`。

- [ ] **Step 1: 写测试**：首帧后 delta 改一个切片、删一个切片、seq 不匹配重订。
- [ ] **Step 2: 跑测试确认失败**。
- [ ] **Step 3: 实现增量合并与重订**。
- [ ] **Step 4: 跑测试**。
- [ ] **Step 5: 提交**。

### Task 7: 行情单元格持久化

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/cache.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/cache.spec.ts`

**Interfaces:**
- `quotesTtlMs` 默认 30 min。
- `quotes(key)` 先内存后 localStorage；`rememberQuotes` 写两者；只持久化 `workspace:`/`global`；最多 2,000 行。
- 坏 JSON/坏形状丢弃。

- [ ] **Step 1: 写测试**：新 cache 实例读到上一实例写的行情；TTL 过期；坏数据丢弃；裸 `workspace` 不落盘；2000 行上限。
- [ ] **Step 2: 跑测试确认失败**。
- [ ] **Step 3: 实现持久化与校验**。
- [ ] **Step 4: 跑测试**。
- [ ] **Step 5: 提交**。

### Task 8: GridTable 逐格/逐行增量

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/components/grid-table.tsx`
- Modify: `packages/dsh-invest-watchlist/vendor/grid-lite.d.ts`（`setCell`/`setRow` 签名）
- Test: `packages/dsh-invest-watchlist/tests/client/grid-table.spec.tsx`

**Interfaces:**
- Grid 数据表新增 `setCell(columnId, rowIndex, value)`、`setRow(row, index, insert?)`。
- `pushData` 拆成 `applyPayload`：列结构/行序变化 → 全量；否则逐格 `setCell`；末尾增删行 → `setRow`/`deleteRows`。
- 新增 `frameAt?: number` prop，进入 payload memo 的 `now`。

- [ ] **Step 1: 写测试**：同序价格变化只调用 `setCell`；追加行调用 `setRow`；删行调用 `deleteRows`；列变化重建；空增量只推进 `frameAt`。
- [ ] **Step 2: 跑测试确认失败**。
- [ ] **Step 3: 实现 diff 与 vendor 类型**。
- [ ] **Step 4: 跑测试**。
- [ ] **Step 5: 提交**。

### Task 9: 首屏渐进与字段目录接线

**Files:**
- Modify: `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx`
- Modify: `packages/dsh-invest-watchlist/src/client/i18nZh.ts` / `i18nEn.ts`（如需新文案）
- Test: `packages/dsh-invest-watchlist/tests/client/surface.spec.tsx`

**Interfaces:**
- 文档未到也渲染工具栏/分组/表头；`state.status === 'loading' && document === undefined` 不再整页返回。
- 表格 `emptyText` 接收 `surface.loading` / `positions.loading`。
- `changesStream` 的 `fields` 更新 `fieldCatalog`；`delta` 按 `tableDelta` 能力位传。
- `frameAt={state.lastUpdated}` 传给 GridTable。

- [ ] **Step 1: 写测试**：文档未到时 `watchlist-grid` 存在且空数据文案是 loading；缓存命中时行/价格先出现；fields 帧追加列。
- [ ] **Step 2: 跑测试确认失败**。
- [ ] **Step 3: 实现首屏与接线**。
- [ ] **Step 4: 跑测试**。
- [ ] **Step 5: 提交**。

### Task 10: e2e 缓存单元格与增量

**Files:**
- Modify: `e2e/asset/helpers.ts`（`mockQuotes` 或扩展 `mockPortfolios`）
- Create: `e2e/watchlist/23-table-delta.spec.ts`
- Test: `e2e/watchlist/23-table-delta.spec.ts`

**Interfaces:**
- 拦截 `quotes` 订阅并延迟首帧；播种文档/持仓/行情缓存；断言价格单元格首帧前已有值。
- 首帧后推文档/行情增量；断言单元格/行更新。

- [ ] **Step 1: 写 e2e 用例**。
- [ ] **Step 2: 构建并跑**：`DSH_E2E_PATH=e2e/watchlist/23-table-delta.spec.ts node scripts/e2e.mjs`
- [ ] **Step 3: 看截图确认**。
- [ ] **Step 4: 提交**。

### Task 11: 收尾验证与提交

- [ ] **Step 1: `pnpm --filter dsh-invest-watchlist run check`**
- [ ] **Step 2: `pnpm --filter dsh-invest-watchlist run verify`**
- [ ] **Step 3: `pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json`（或包脚本）**
- [ ] **Step 4: 跑本任务相关的 vitest 文件**
- [ ] **Step 5: `git status` 确认没有别人的改动；提交自己的文件**
