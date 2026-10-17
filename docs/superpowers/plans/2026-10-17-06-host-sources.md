# 06 · 宿主数据源与客户端适配器实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: 用 `superpowers:subagent-driven-development` 逐 Task 执行。

**Goal:** 宿主自己连三个交易所，把数据以 `BINANCE.HOST:` 这类前缀喂进画布；第一版**不落盘**。

**Architecture:** 宿主侧一个通用 `HostFeed`（内存 LRU + 拉取），三个 venue 只是配置；客户端一个通用 `DataProvider` 适配器，按 venue id 泛化。

**Tech Stack:** TypeScript、`fetch` + `ws`（宿主）、`@luxalgo/vela` 的 `DataProvider` 类型（客户端）、vitest。

**Spec:** [`docs/mvp/index.html`](../../mvp/index.html) §5（三条数据路径）、§8.2 之外见 §17。

## Global Constraints

- 前缀：`BINANCE.HOST:BTCUSDT` / `COINBASE.HOST:…` / `HYPERLIQUID.HOST:…`；provider 名只允许 `[A-Za-z0-9_.]`。
- 缓存键 `(venue, ticker, timeframe)`；容量 256 条序列、LRU 淘汰；**进程重启即失**。
- 客户端适配器**不实现 `subscribe`**，让 Vela 轮询 `getBars`。
- 新鲜度必须可见：`info()` 里带 `asOf`，状态行显示「宿主缓存」。
- 错误映射：`not-covered`/`rate-limited`/`upstream-error` 原样透传成 `DataProvider` 的 reject message。

## Review Focus

- 同一 key 连续请求只打一次上游。
- 缓存满时淘汰最久未用，不是最旧。
- 上游 429 时返回 `rate-limited` 而不是静默空数组。
- 前缀写错（`BINANCE.HOSTX:`）时 Vela 解析不到 provider，画布给出可读错误。
- 宿主数据与直连数据**不会同时**喂给同一张图（状态行只显示一个来源）。

---

### Task 1: 内存 LRU

**Files:**
- Create: `src/host/feed/lru.ts`
- Test: `tests/host/feed/lru.spec.ts`

**Interfaces:**
- Produces: `createLru<K, V>({ capacity })` → `{ get(k): V | undefined; set(k, v): void; size(): number }`。

- [ ] **Step 1: 写失败测试**：容量 2 时插入 3 条，最久未用的被淘汰；`get` 会刷新顺序。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现**（`Map` 的顺序特性即可）。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat(feed): lru cache"`

---

### Task 2: HostFeed 与三个 venue

**Files:**
- Create: `src/host/feed/index.ts`, `src/host/feed/venues.ts`
- Test: `tests/host/feed/feed.spec.ts`（stub `fetch`）

**Interfaces:**
- Produces: `createHostFeed({ fetchJson, venues })` → `{ bars({ venue, ticker, timeframe, from, to, limit }): Promise<{ bars: Bar[]; asOf: EpochMs }> }`；`venues` 导出 `BINANCE` / `COINBASE` / `HYPERLIQUID` 的 `{ id, barsUrl(p) }`。

- [ ] **Step 1: 写失败测试**：同 key 两次调用只有一次 `fetchJson`；429 映射成 `rate-limited`；时间框架不支持时 `not-covered`。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现**：单飞（同 key 并发共享一个 Promise）+ LRU。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat(feed): host feed with three venues"`

---

### Task 3: `/data/:venue/bars` 路由

**Files:**
- Modify: `src/index.ts`
- Create: `src/host/feed/route.ts`
- Test: `tests/host/feed/route.spec.ts`

**Interfaces:**
- Produces: `GET /dsh-invest/data/:venue/bars?ticker&timeframe&from&to&limit` → `{ bars, asOf }`；失败 `{ code, message }` + 4xx/5xx。

- [ ] **Step 1: 写失败测试**：未知 venue → 404 `not-covered`；正常 → 200 且 `asOf` 是数字。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现**：参数上限（limit ≤ 5000），`ctx.effect` 包裹注册。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat(feed): bars route"`

---

### Task 4: 客户端 provider 适配器

**Files:**
- Create: `src/client/chart/host-provider.ts`
- Test: `tests/client/chart/host-provider.spec.ts`

**Interfaces:**
- Produces: `createHostProvider(venueId, fetchImpl): DataProvider`，`getBars(ticker, timeframe, range)` 打 `/dsh-invest/data/<id>/bars`；`listSymbols` 可选，第一版不实现。

- [ ] **Step 1: 写失败测试**：拼出的 URL 参数正确；4xx 时 reject 且 message 含 code；`info().capabilities.stream === false`。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现**：`time` 用秒? 否 —— Vela 要毫秒，转换在此处做一次。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat(chart): host-backed data provider"`

---

### Task 5: 注册与来源显示

**Files:**
- Modify: `src/client/chart/vela-controller.ts`、`src/client/components/chart-page.tsx`
- Test: `tests/client/chart/source-badge.spec.tsx`

**Interfaces:**
- Produces: `VelaWorkspace` 的 `providers` 选项注入三个 host provider；状态行显示 `直连` 或 `宿主缓存 · asOf`。

- [ ] **Step 1: 写失败测试**：`symbol` 以 `.HOST:` 结尾时状态行显示「宿主缓存」；否则显示「直连」。
- [ ] **Step 2: 运行确认失败**
- [ ] **Step 3: 实现**：从 symbol 前缀判定来源，不猜。
- [ ] **Step 4: 运行确认通过**
- [ ] **Step 5: 提交** `git commit -m "feat(chart): show data source"`

## 完成定义

- `pnpm --filter dsh-invest exec vitest run tests/host/feed tests/client/chart` 全绿。
- 手工：`BINANCE.HOST:BTCUSDT` 与 `BINANCE:BTCUSDT` 两条都能出图，状态行分别显示来源。
