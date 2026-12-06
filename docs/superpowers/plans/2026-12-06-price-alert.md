# Price Alert Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 schedule 插件里做出收盘价穿线的价格预警：持久化定义、列表/状态/增删改查页面、命中与 inbox/host 投递。

**Architecture:** 核心新增 host 面 `ctx.investMarketWatch`（read/supports/subscribe），复用现有 `liveSourceFor`/`liveRegistry`。`dsh-invest-schedule` 新增 `alerts`/`price_hits` 两张表与 `PriceAlertService`，长驻订阅按 bar 收盘判定；定义/用户意图落盘，运行时状态只在内存，页面可见时轮询。UI 是「我的 → 价格预警」独立二级页。

**Tech Stack:** TypeScript, zod, Cordis host/client, React, vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-price-alert-design.md`

**Status:** implemented (2026-12-06).

## Global Constraints

- 只用已收盘 K 线 close 穿线：`above = previous < level && current >= level`，`below = previous > level && current <= level`。
- 周期只做 `1m / 5m / 15m / 30m / 60m`；不做 `1d`、不做 tick。
- 一条预警一条规则；不做多规则/多标的。
- `alerts` 只存定义 + `enabled`；`lastBarAt/lastClose/lastError/attempts/retryAt/transport` 是内存状态，不落盘。
- `price_hits` 每 alert 保留最近 200 条；删除 alert 时删除 hits。
- arm 事务性：先 `read` 到播种 bar，否则 error + 退避，不订阅。
- 首轮历史帧不参与穿线：`time <= seedBarTime` 一律忽略。
- bar-close timer：交易日最后一根（11:30/15:00）用 timer 判定，不等下一交易日。
- `delivery` 复用 `inbox | host`、`hostPage`、`ctx.schedule.create`；host 必须是真实宿主任务。
- 运行时不落盘，列表/详情可见时每 10 秒轮询；定义/命中仍走 `domain/changed` SSE。
- 不新开一级 nav tab；入口是「我的 → 价格预警」。

## Review Focus

- 轮询源首轮 300 根历史 bar：必须不产生任何 hit（seed 后 `time <= seedBarTime` 全部忽略）。
- arm 时 `read` 没有已收盘 bar：必须 error + 退避且不订阅，不能拿历史播种。
- 11:30/15:00 最后一根：必须由 bar-close timer 触发，不能等下一交易日。
- 编辑 paused：必须保持 paused，不能因为保存悄悄恢复订阅。
- 每根 bar 的状态写：不得 bump alert 的 `updatedAt`/触发 CAS 冲突；状态只在内存。

---

### Task 1: Core `ctx.investMarketWatch`

**Files:**
- Create: `packages/dsh-invest/src/shared/invest/market-watch.ts`
- Create: `packages/dsh-invest/src/host/invest/market-watch.ts`
- Modify: `packages/dsh-invest/src/index.ts` (provide + export types)
- Test: `packages/dsh-invest/tests/host/market-watch.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export type MarketWatchTimeframe = '1m' | '5m' | '15m' | '30m' | '60m';
  export interface InvestMarketWatchSubject { venue: string; ticker: string; timeframe: MarketWatchTimeframe; session?: 'regular' | 'extended'; }
  export interface InvestMarketWatchBar { time: number; open: number; high: number; low: number; close: number; volume?: number; }
  export interface InvestMarketWatchEvent { subject: InvestMarketWatchSubject; bar: InvestMarketWatchBar; closed: boolean; transport: 'websocket' | 'polling' | 'connecting'; }
  export interface InvestMarketWatchHandle { stop(): void; transport(): 'websocket' | 'polling' | 'connecting'; }
  export interface InvestMarketWatch {
    read(subject, options?: { workspace?: string; limit?: number }): Promise<{ bars: readonly InvestMarketWatchBar[]; asOf: number }>;
    supports(subject, options?: { workspace?: string }): { ok: true } | { ok: false; code: 'bad-args' | 'not-covered'; message: string };
    subscribe(subject, onEvent, options?: { workspace?: string; signal?: AbortSignal }): InvestMarketWatchHandle;
  }
  ```
- `createInvestMarketWatch({ venues, read, subscribe })` where `read`/`subscribe` are structural ports supplied by `apply` (so the module is testable without the whole core).
- `apply` wires:
  - `venues: () => investRuntime.venues()`
  - `read: (subject, opts) => feed.bars({ venue, ticker, timeframe: velaTimeframe(subject.timeframe)!, limit: opts.limit ?? 2 })`
  - `subscribe: (subject, onEvent, root) => liveSourceFor(root).subscribe(...)`
- `supports` checks `velaTimeframe`, venue in `venues()`, and `caps.stream?.timeframes` or `caps.history?.timeframes` includes tf.

- [x] Step 1: Write failing tests for: timeframe translation (`1m`→`'1'`, `60m`→`'60'`), unsupported timeframe, unknown venue, read maps `feed.bars`, subscribe forwards `closed/transport` and stop.
- [x] Step 2: Run `pnpm --filter dsh-invest exec vitest run tests/host/market-watch.spec.ts`; expect fail.
- [x] Step 3: Implement types + factory; provide in `apply` after `liveSourceFor`; export types from `src/index.ts`.
- [x] Step 4: Run test + `pnpm --filter dsh-invest run typecheck`; expect pass.
- [x] Step 5: Commit.

### Task 2: Shared price-alert schema + domain tables

**Files:**
- Create: `packages/dsh-invest-schedule/src/shared/price-alert.ts`
- Modify: `packages/dsh-invest-schedule/src/host/domain.ts`
- Modify: `packages/dsh-invest-schedule/src/index.ts` (export types)
- Test: `packages/dsh-invest-schedule/tests/host/price-alert-domain.spec.ts`

**Interfaces:**
- `priceAlertRuleSchema`: `{ venue, ticker, timeframe: enum, direction: 'above'|'below', level: number > 0 }`.
- `priceAlertSpecSchema`: `{ title, rule, delivery: 'inbox'|'host', workspace?, sessionId?, locale? }`.
- `priceAlertRecordSchema`: spec fields + `{ id, enabled, createdAt, updatedAt }`.
- `priceHitSchema`: `{ id, alertId, occurrenceKey, barAt, price, level, direction, timeframe, delivery, deliveryRef?, deliveryError?, createdAt }`.
- `PriceAlertRecord`, `PriceHit`, `PriceAlertStatusView`, `PriceAlertView` types.
- `scheduleDomain.tables` adds `alerts`, `price_hits`; version stays 1.

- [x] Step 1: Failing test for schema reject/accept and domain table names.
- [x] Step 2: Run test; fail.
- [x] Step 3: Implement schema and tables.
- [x] Step 4: Run test + typecheck.
- [x] Step 5: Commit.

### Task 3: Shared host delivery

**Files:**
- Create: `packages/dsh-invest-schedule/src/host/alert-delivery.ts`
- Modify: `packages/dsh-invest-schedule/src/host/event/runtime.ts` (use it)
- Test: `packages/dsh-invest-schedule/tests/host/alert-delivery.spec.ts`

**Interfaces:**
- `deliverHostAlert({ title, prompt, sessionId?, at }, deps): Promise<{ delivery: 'host'; deliveryRef?: string } | { delivery: 'failed'; deliveryError: string }>`.
- `deps = { hostSchedule: () => HostScheduleLike; hostPage: () => boolean; now: () => number }`.
- Behavior identical to current `EventWatchRuntime.deliver` host branch.

- [x] Step 1: Failing tests: host task created with target/session and at; hostPage false and no schedule → failed.
- [x] Step 2: Run test; fail.
- [x] Step 3: Implement; refactor event runtime to call it.
- [x] Step 4: Run event tests + new test.
- [x] Step 5: Commit.

### Task 4: `PriceAlertService`

**Files:**
- Create: `packages/dsh-invest-schedule/src/host/price-alerts/service.ts`
- Test: `packages/dsh-invest-schedule/tests/host/price-alert-service.spec.ts`

**Interfaces:**
- `class PriceAlertService` constructor options:
  ```ts
  { domain: Domain<ScheduleDomain>; marketWatch: () => InvestMarketWatch | undefined; hostSchedule: () => HostScheduleLike | undefined; hostPage: () => boolean; now?; timers?: ScheduleTimers; randomId?; warn?; isWorkspaceAvailable? }
  ```
- Methods: `start`, `dispose`, `list(query?)`, `view(id)`, `create(input)`, `update(id, patch, expectedUpdatedAt?)`, `pause(id, expected?)`, `resume(id, expected?)`, `remove(id)`, `rearmAll()`.
- `list` returns `PriceAlertView[]` with `{ record, status, lastEvent? }`.
- `view` adds `hits`.
- Runtime state map as in spec §5.2/6.

- [x] Step 1: Failing tests:
  - `read` seed 99 then subscription emits 101 closed above 100 → 1 hit, delivery inbox;
  - first history batch frame `time <= seed` ignored;
  - timer fires last bar close without next bar;
  - no seed → error + retry, no subscribe;
  - pause/resume; edit paused stays paused; delete removes hits;
  - host delivery via fake ctx.schedule; hostPage false rejected at create.
- [x] Step 2: Run; fail.
- [x] Step 3: Implement service with timers/maps; reuse `deliverHostAlert`.
- [x] Step 4: Run tests.
- [x] Step 5: Commit.

### Task 5: Wire service, routes, actions

**Files:**
- Modify: `packages/dsh-invest-schedule/src/index.ts`
- Modify: `packages/dsh-invest-schedule/src/host/routes.ts`
- Modify: `packages/dsh-invest-schedule/src/host/actions.ts`
- Test: `packages/dsh-invest-schedule/tests/host/price-alert-routes.spec.ts`, `price-alert-actions.spec.ts`, `apply.spec.ts`

**Interfaces:**
- Routes under `/dsh-invest-schedule/alerts` (list/create/detail/update/delete/pause/resume).
- Actions `me.schedule.alert.list/create/update/pause/resume/remove/lastEvent`.
- `openService` constructs `PriceAlertService` with same domain; `ctx.inject(['investMarketWatch'])` rearm.
- `ctx.inject(['schedule'])` host delivery.

- [x] Step 1: Failing route/action tests (CRUD, CAS, filter, bad args).
- [x] Step 2: Run; fail.
- [x] Step 3: Implement routes/actions/wiring.
- [x] Step 4: Run schedule tests + typecheck.
- [x] Step 5: Commit.

### Task 6: Client API/store/pages

**Files:**
- Create: `packages/dsh-invest-schedule/src/client/price-alert-api.ts`
- Create: `packages/dsh-invest-schedule/src/client/price-alert-store.ts`
- Create: `packages/dsh-invest-schedule/src/client/components/price-alert-page.tsx`
- Create: `packages/dsh-invest-schedule/src/client/components/price-alert-editor-page.tsx`
- Create: `packages/dsh-invest-schedule/src/client/components/price-alert-detail-page.tsx`
- Modify: `packages/dsh-invest-schedule/src/client/index.tsx`
- Modify: `packages/dsh-invest-schedule/src/client/i18nZh.ts`, `i18nEn.ts`, `styles.ts`
- Test: `packages/dsh-invest-schedule/tests/client/price-alert-page.spec.tsx`, `price-alert-editor.spec.tsx`, `price-alert-detail.spec.tsx`

**Interfaces:**
- `createPriceAlertApi()`: list/view/create/update/remove/pause/resume.
- `PriceAlertStore`: snapshot `{status, alerts, revision}`, `refresh` polling 10s while subscribed, `dispose`.
- Page kinds: `invest:price-alerts`, `invest:price-alert-editor`, `invest:price-alert-detail`.
- New me entry: title「价格预警」/`Price alerts`, order 26, target page kind list.
- List rows status + actions; editor fields; detail hits.

- [x] Step 1: Failing client tests for list status/filters, editor validation/save, detail hits.
- [x] Step 2: Run; fail.
- [x] Step 3: Implement API/store/pages/entry/i18n/styles.
- [x] Step 4: Run client tests + build.
- [x] Step 5: Commit.

### Task 7: Docs + e2e

**Files:**
- Modify: `docs/architecture/05-data.md`
- Modify: `docs/schedule/index.html`
- Modify: `scripts/e2e.mjs`
- Create: `e2e/packages/schedule/05-price-alert.spec.ts`
- Create: `packages/dsh-invest-schedule/src/host/price-alerts/e2e.ts` (env-gated fake watch; only `DSH_E2E_PRICE_ALERT=1`)

- [x] Step 1: Add e2e fake `investMarketWatch` with `read/supports/subscribe`; set env in `scripts/e2e.mjs`.
- [x] Step 2: Write e2e story: open price alerts, create above 100, wait for 101, list/detail status + hit + host delivery, screenshots.
- [x] Step 3: Run the price-alert story `e2e/packages/schedule/05-price-alert.spec.ts` (with 02 dark/phone) and the watch template `e2e/journey/09-template-watch.spec.ts`; pass.
- [x] Step 4: Update docs sections.
- [x] Step 5: Run `pnpm --filter dsh-invest-schedule run check:all` + core typecheck/tests; commit.

## Self-Review

- Spec §4/§6 covered by Tasks 1/4/5.
- Spec §5 data model Task 2.
- Spec §6.4 delivery Task 3.
- Spec §8 UI Task 6.
- Spec §9 e2e/docs Task 7.
- Review Focus tests live in Tasks 4/7.
