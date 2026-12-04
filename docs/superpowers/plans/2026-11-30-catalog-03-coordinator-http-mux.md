# 03 · Coordinator、HTTP、mux 与装配

> **For agentic workers:** 先读 00-index、01/02 的 Interfaces、设计文档 §7/§9。本计划把 Store 与 Source 接成活的 catalog plane；不迁移消费方（04 做）。

**Goal:** 单 Coordinator 驱动刷新；HTTP 只做查询/诊断/显式刷新；mux `catalog` kind 推送状态与版本；`src/index.ts` 完成装配。

**Architecture:** Coordinator 用 due 队列 + 租约 + 退避，不设 per-source 定时器；`CatalogService` 是 HTTP 与 lake/搜索共用的读面；事件经 `CatalogEventHub` 到 mux。

**Tech Stack:** 现有 `MuxPlanner`/`KindRegistry`、`EgressPort`、`AbortSignal`、vitest。

**Spec:** [`docs/catalog/index.html`](../../catalog/index.html)

## Global Constraints

- 客户端零轮询；进度/版本只走 mux `catalog`。
- 刷新必须持租约；租约丢失立刻停止写。
- 一次刷新最多 120s、并发 4、每 tick 8 个 slot 或 60s。
- 首跑不重建全部 slot；按 due / demand 分批。
- 失败是返回值；不能把读路径打穿。

## Review Focus

1. `ensureFresh` 等待时不能持 SQLite 写锁。
2. 两个 demand 同时到达同一个 slot，只能有一次上游读（single-flight）。
3. 冷库归档失败不能把 active 换掉。
4. mux 订阅在 slot 撤销后要收到 `state:'failed'` 或关闭，不能永远 live。
5. 后台刷新不能用请求的 workspace 之外凭据；首跑无 demand 时用最近一次 demand 的 workspace。

---

### Task 1: 行合并 / 校验 / 缺字段

**Files:**
- Create: `packages/dsh-invest/src/host/catalog/merge.ts`
- Test: `packages/dsh-invest/tests/host/catalog/merge.spec.ts`

**Interfaces:**
- Produces:
  - `interface CatalogContribution { readonly source: string; readonly rows: readonly CatalogRow[]; readonly asOf: number }`
  - `interface PreparedCatalog { readonly rows: readonly CatalogRow[]; readonly contributors: readonly CatalogContributor[]; readonly missing: readonly CatalogField[]; readonly bytes: number }`
  - `function prepareCatalog(slot: CatalogSlotDecl, contributions: readonly CatalogContribution[]): PreparedCatalog`
- 规则：
  - `contributions[0]` 是 primary，决定行集与 ticker。
  - `merge.mode === 'overlay'` 时，overlay 只补**空字段**；`fieldOrder[field]` 是 source id 顺序；`allowAdd !== true` 时 overlay 多出的 ticker 丢弃。
  - `missing` = `slot.needs` 中在最终所有行里至少一行缺失的字段（`name` 视为“有任一行非空即可”）。
  - `bytes` = `JSON.stringify(rows).length`（UTF-8 估算，Store 会再校验上限）。
  - 不改写 primary 的非空字段；overlay 源的行必须按 ticker 精确匹配。

- [ ] **Step 1: 写失败测试**
  - primary `sse` 有 name、无 status；overlay `lake` 有 status → 最终行有 name + status；
  - overlay 试图覆盖 name → 不生效；
  - overlay 多一个 ticker、`allowAdd:false` → 丢弃；
  - `needs:['ticker','assetClass','name']` 且 primary 无 name、无 overlay → `missing` 含 `name`；
  - contributor 顺序与 rows 数正确。
- [ ] **Step 2: 跑测试确认失败**；Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/merge.spec.ts`
- [ ] **Step 3: 实现**；空字段判据：`undefined`、`''`、`null`；`mintick/price` 用 `Number.isFinite`。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/merge.ts packages/dsh-invest/tests/host/catalog/merge.spec.ts
git commit -m "feat(catalog): merge and validate catalog contributions"
```

---

### Task 2: 事件 hub

**Files:**
- Create: `packages/dsh-invest/src/host/catalog/events.ts`
- Test: `packages/dsh-invest/tests/host/catalog/events.spec.ts`

**Interfaces:**
- Produces:
  - `type CatalogEvent = { type:'slot'; slot:string; state:CatalogState; generation?:number; asOf?:number; rows?:number; progress?:number; retryAt?:number|null; stale?:boolean; error?:CatalogError } | { type:'revision'; revision:number }`
  - `interface CatalogEventHub { publish(event: CatalogEvent): void; subscribe(listener: (event: CatalogEvent) => void): () => void; close(): void }`
  - `function createCatalogEventHub(options?: { warn?: (m:string)=>void }): CatalogEventHub`
- 订阅者抛错隔离；`close` 后 publish 是 no-op；subscribe 返回幂等 disposer。

- [ ] **Step 1: 写失败测试**；一个 listener 抛错不影响另一个；disposer 后不再收到；close 后 publish 不抛。
- [ ] **Step 2: 跑测试确认失败**；Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/events.spec.ts`
- [ ] **Step 3: 实现**；与 `shared/registry.ts` 的通知纪律一致（复制 listeners、逐个 try）。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/events.ts packages/dsh-invest/tests/host/catalog/events.spec.ts
git commit -m "feat(catalog): catalog event hub"
```

---

### Task 3: Coordinator

**Files:**
- Create: `packages/dsh-invest/src/host/catalog/coordinator.ts`
- Test: `packages/dsh-invest/tests/host/catalog/coordinator.spec.ts`

**Interfaces:**
- Consumes: `CatalogStore`（含 `claim/release/due/record/commit/schedule`）、`CatalogSourceRegistry`、`CatalogArbiter`、`CatalogEventHub`、`FetchJson`。
- Produces:
  - `interface CatalogCoordinatorOptions { store; registry; arbiter; events; fetchJsonFor: (hints:{workspace?:string}) => Promise<FetchJson>; now?:()=>number; warn?; concurrency?; budgetPerTick?; sourceTimeoutMs? }`
  - `interface CatalogRefreshAccepted { accepted: readonly string[]; skipped: readonly { slot:string; reason:string }[] }`
  - `interface CatalogCoordinator { start(): void; stop(): Promise<void>; refresh(slots, opts?): CatalogRefreshAccepted; ensureFresh(slot, { maxAgeMs, workspace?, signal? }): Promise<CatalogSnapshot>; status(): CatalogCoordinatorStatus }`
  - `function createCatalogCoordinator(options): CatalogCoordinator`
- 关键行为：
  - `refresh` 去重、过滤不存在 slot、`force` 只看 demand。
  - `run` 每次取 due + demand，`claim` 成功才读；并发 4；每 tick 最多 8 个或 60s。
  - `refreshOne`：`arbiter.order` → 依次 `read`，`AbortSignal.timeout(sourceTimeoutMs ?? 120_000)`，最多 3 次尝试；成功 `prepareCatalog` → `store.commit` → `store.schedule(nextAt)` → 发 `slot active` + `revision`；失败 `store.record`，全部失败发 `slot failed` 并 `schedule(backoff)`。
  - `ensureFresh`：当前 snapshot age ≤ maxAge 直接返回；否则入 demand，等 `slot active` 事件或 120s 超时；超时抛 `catalog-stale`。
  - 单飞：同一 slot 的 `ensureFresh` 共享一个 promise。
  - `start`：`setTimeout` 到 `store.nextDueAt()`；`refresh/ensureFresh` 调 `wake()` 清定时器重算。`unref()`。
  - `stop`：clear timer、abort 所有 in-flight、等待在当前 tick 结束。

- [ ] **Step 1: 写失败测试**（用假 store/registry/arbiter/events，不碰真 SQLite）
  - due slot 被 claim 后只读一次；
  - 两个 `ensureFresh` 同一 slot 只触发一次 `read`；
  - read 失败两次后第三次成功，`record` 有 error+ok；
  - `claim` false 时跳过；
  - 全部源失败 → `slot failed` + `schedule` 被调用；
  - 成功后 `nextRefreshAt` 按 cadence 计算（interval 6h → asOf+6h±10%）。
- [ ] **Step 2: 跑测试确认失败**；Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/coordinator.spec.ts`
- [ ] **Step 3: 实现**；`nextAt` 用 `jitter(now, 0.1)`；`daily` 用 `Intl.DateTimeFormat` 在 timezone 下找下一个 `close`（实现放 `coordinator.ts` 的小函数 `nextDailyAt`，测试固定时钟）。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/coordinator.ts packages/dsh-invest/tests/host/catalog/coordinator.spec.ts
git commit -m "feat(catalog): coordinator with due queue and ensureFresh"
```

---

### Task 4: Service facade

**Files:**
- Create: `packages/dsh-invest/src/host/catalog/service.ts`
- Test: `packages/dsh-invest/tests/host/catalog/service.spec.ts`

**Interfaces:**
- Produces:
  - `interface CatalogServiceOptions { file; archiveFile; fetchJsonFor; lakeIndex?; now?; warn?; concurrency? }`
  - `interface CatalogService { available(): boolean; start(): void; close(): void; search(q): CatalogPage; get(key): CatalogHit|undefined; snapshot(slot): CatalogSnapshot|undefined; snapshotFor(venue, market?): CatalogSnapshot|undefined; catalogRowsForVenue(venue): Promise<{ rows: readonly CatalogRow[]; asOf: number } | undefined>; ensureFresh(slot, opts): Promise<CatalogSnapshot>; refresh(slots, opts?): CatalogRefreshAccepted; report(): CatalogReport; subscribe(fn): ()=>void; registerVenue(reg): ()=>void; slotForVenue(venue, market?): string|undefined }`
  - `function createCatalogService(options): CatalogService`
- `registerVenue` 调 registry；`slotForVenue` 精确 venue+market，market 缺省时只有一个 slot 才返回；`close` 停 coordinator、关 store、关 events。

- [ ] **Step 1: 写失败测试**：注册一个假 manifest → `slotForVenue('sse','etf')` 返回 `sse:etf`；未注册 venue 返回 undefined；`report()` 有 slots；`close` 幂等。
- [ ] **Step 2: 跑测试确认失败**；Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/service.spec.ts`
- [ ] **Step 3: 实现**；依赖组装：store + registry + arbiter + events + coordinator。`search/get/snapshot` 直接委托 store；`refresh/ensureFresh` 委托 coordinator。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/service.ts packages/dsh-invest/tests/host/catalog/service.spec.ts
git commit -m "feat(catalog): catalog service facade"
```

---

### Task 5: HTTP 路由（含兼容别名）

**Files:**
- Rewrite: `packages/dsh-invest/src/host/catalog/routes.ts`
- Test: `packages/dsh-invest/tests/host/catalog/routes.spec.ts`（重写旧用例）

**Interfaces:**
- `interface CatalogRouteDeps { readonly service: CatalogService }`
- `handleCatalogRoute(req,res,route,deps): Promise<boolean>`
- 路由：
  - `GET /catalog/search?q=&limit=&cursor=&venues=&classes=&offset=` → `{ok:true, ...page}`
  - `GET /catalog/instrument?venue=&market=&ticker=` → `{ok:true, ...hit}`；别名 `/catalog/symbol`
  - `GET /catalog/slots` → `{ok:true, revision, slots, sources}`；别名 `/catalog/status` 额外返回兼容 `index:{available,rows,venues:[{venue,rows,fetchedAt}]}` 与 `warming:{running, total, done, failed, pending, active, failures}`
  - `POST /catalog/refresh`（JSON body `{targets:[{venue,marketType?,market?,assetClass?}], force?}`；单目标也接受 `?venue=&marketType=&assetClass=&force=1`）→ 202 `{ok:true, accepted, skipped}`；`targets` 用结构化身份，宿主按 slot 声明解析，不收拼好的 slot id；别名 `/catalog/warm?venues=a,b&force=1` 接受 query 形式
  - `GET /catalog/alternatives?instrument=&timeframe=` → 旧形状 `{ok:true,name,candidates}`
- 参数校验沿用旧路由的 `VENUE_ID`、limit 上限（2000）、venues 上限（128）；`cursor` 非法 400 `bad-args`。

- [ ] **Step 1: 写失败测试**
  - search 返回 `revision`/`nextCursor`/`staleSlots`；
  - instrument 命中/404；
  - status 同时有 `slots` 与 `index/warming` 兼容字段；
  - refresh 202 + accepted；warm 别名同；
  - 非法参数 400；方法不对 405；未知 `/catalog/x` 404。
- [ ] **Step 2: 跑测试确认失败**；Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/routes.spec.ts`
- [ ] **Step 3: 实现**；所有响应 `cache-control: no-store`；不直接 open SQLite。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/routes.ts packages/dsh-invest/tests/host/catalog/routes.spec.ts
git commit -m "feat(catalog): http routes and compatibility aliases"
```

---

### Task 6: mux `catalog` kind

**Files:**
- Create: `packages/dsh-invest/src/host/mux/kinds/catalog.ts`
- Modify: `packages/dsh-invest/src/shared/mux/wire.ts:22-40`（`KIND_IDS` 加 `'catalog'`）
- Test: `packages/dsh-invest/tests/host/mux/catalog.spec.ts`

**Interfaces:**
- `createCatalogPlanner({ service, events }): MuxPlanner`
- key：`{ slot?: string }` 或 `{ all: true }`；缺省 all。
- `plan` 返回 `{ identity: 'catalog:<slot|all>', delivery:'latest', open(sink) { 发送初始 report；订阅 events；按 slot 过滤；return {stop} } }`。
- 初始帧：`{ type:'snapshot', revision, slots: CatalogSlotState[] }`；后续事件原样。
- slot 撤销/关闭：协调器发 `state:'failed'`；planner 只透传，不自己造。

- [ ] **Step 1: 写失败测试**：订阅 all 收到初始 snapshot；slot 过滤只收该 slot；stop 后不再收；非法 key 抛 `bad-args`。
- [ ] **Step 2: 跑测试确认失败**；Run: `pnpm --filter dsh-invest exec vitest run tests/host/mux/catalog.spec.ts`
- [ ] **Step 3: 实现**；使用 `MuxSink`，不改 broker。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/mux/kinds/catalog.ts packages/dsh-invest/src/shared/mux/wire.ts packages/dsh-invest/tests/host/mux/catalog.spec.ts
git commit -m "feat(mux): catalog kind"
```

---

### Task 7: 装配 `src/index.ts` + runtime `catalogSink`

**Files:**
- Modify: `packages/dsh-invest/src/host/invest/runtime.ts`（`catalogSink` 选项 + attach/detach）
- Modify: `packages/dsh-invest/src/index.ts`
- Test: `packages/dsh-invest/tests/host/catalog/wiring.spec.ts`

**Interfaces:**
- `InvestRuntimeOptions.catalogSink?: (registration: CatalogVenueRegistration) => () => void`
- `InvestHandlerExtras.catalog?: (hints) => CatalogRouteDeps | undefined`
- `createCatalogService` 在 `createInvestRuntime` 之前创建；`fetchJsonFor: (hints) => runtime.fetchJson(hints)` 用晚绑定闭包；`lakeIndex` 用 `() => lakeReader`。
- 在 mux kind registry 里加 `{ info: { id:'catalog', title:{zh:'标的目录',en:'Catalog'}, key:'params', delivery:'latest', version:1 }, plan: createCatalogPlanner(...) }`。
- 装配顺序：
  1. `let investRuntime!: InvestRuntime;`
  2. `const catalogService = createCatalogService({ file: join(globalCacheDir(),'catalog.sqlite'), archiveFile: join(globalCacheDir(),'catalog-archive.sqlite'), fetchJsonFor: (h) => investRuntime.fetchJson(h), lakeIndex: async (k) => lakeReader?.instruments?.(...), warn: ... });`
  3. `investRuntime = createInvestRuntime({ ..., catalogSink: (reg) => catalogService.registerVenue(reg) })`
  4. `catalogService.start()`（若 service 有 start；否则 coordinator start）；`disposers.push(() => catalogService.close())`
  5. `catalogFor = (hints) => ({ service: catalogService })`
- 不在 apply 期间打网络；`start` 只排 due。

- [ ] **Step 1: 写失败测试**：用假 webServer/mux 装配，注册一个 manifest 后 `/catalog/slots` 能看到 slot；`/catalog/search` 不触发上游；dispose 后 store 关闭。
- [ ] **Step 2: 跑测试确认失败**；Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/wiring.spec.ts`
- [ ] **Step 3: 实现**；`runtime.ts` 的 `removeEntry`/`replace` 里 detach catalog；`provideVenues` 失败回滚里 detach。
- [ ] **Step 4: 跑测试确认通过**；Run 同上。
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/invest/runtime.ts packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/catalog/wiring.spec.ts
git commit -m "feat(catalog): wire catalog service into host"
```

## 完成标准

- `pnpm --filter dsh-invest run typecheck` 通过。
- `pnpm --filter dsh-invest exec vitest run tests/host/catalog/merge.spec.ts tests/host/catalog/events.spec.ts tests/host/catalog/coordinator.spec.ts tests/host/catalog/service.spec.ts tests/host/catalog/routes.spec.ts tests/host/mux/catalog.spec.ts tests/host/catalog/wiring.spec.ts` 全绿。
- `/catalog/search`、`/catalog/symbol`、`/catalog/status`、`/catalog/warm` 旧调用方仍能工作。
