# Executor API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expose the transport-neutral executor-session read model: one `ExecutorSessionView` snapshot (including its clock state), one `submit` entry, and one ordered `ExecutorViewEvent` stream — plus the host route adapter that maps them to HTTP/SSE.

**Architecture:** `view.ts` owns the wire types and a pure `createExecutorSessionView`; it maps the session header, the folded projection (including the clock state), and the Bridge action catalog into UI-facing models and never carries an `ExecutorEvent` through. `api.ts` composes a `Bridge`, an `ExecutorSessionSource`, and the projection/title folds into `snapshot`/`submit`/`eventStream`. `routes.ts` is the only HTTP shape: it dispatches three paths, emits SSE frames, and adds no second action path. The client reads this package and never reads `session.v1.jsonl`; it also never receives a `clock/*` event, only the derived `ClockView`.

**Tech Stack:** TypeScript 7, Vitest 3, `dsh-invest-executor` contract types, `dsh-invest-executor-session-format` events, `dsh-invest-executor-session-projection` fold, `dsh-invest-executor-session-title` title reducer, `dsh-invest-executor-bridge` adapter.

**Spec:** `docs/invest/index.html` §05.7/§07.4/§08.3/§08.6/§11.2 I9.

**Spec delta:** §08.3 now names `ClockView` with exactly these seven fields and keeps the schedule off the wire. This plan pins the builder defaults for a missing clock, the `ProjectedClock` mapping in `snapshot-map.ts`, the `clock` SSE patch section, and the serialized-wire guard. `docs/invest/index.html` is intentionally not edited in this round.

## Global Constraints

- 示例 executorId 必须沿用现有 `<mode>:<venue>:<marketType>[:<timeframe>]` 范式：`paper:binance:usdm`、`paper:binance:spot`、`live:longbridge:stock`、`paper:huatai:stock`；不要用 `e1` / `exec-*` / `executor-*` 这类合成 id。
- The client receives view models + deltas, never raw `session.v1.jsonl` envelopes. No `events`/`log`/`raw` field may appear on the wire, no route may return a persisted event, and no `clock/*` string may appear in a serialized view.
- `ExecutorSessionView` carries `asOfSeq`; every SSE frame's `asOfSeq` is strictly increasing. A duplicate or late `seq` is skipped, never applied backwards.
- A missing session is a typed `not-found`, never an empty snapshot.
- Every submission goes through `Bridge.submit`; `submit` does not fabricate an inbox row (the loop claims it and the log reflects it).
- Approval pending is `pendingInteraction`; the result lives in `action/result.approval`. There is no `approval/*` event.
- Clock state is display state: `ExecutorSessionView.clock` has exactly `status`, `scheduleKind`, `nextAt`, `lastTickAt`, `lastCause`, `coalescedCount`, `barCount`. The full `ClockSchedule` (cron expression / rrule) never crosses the wire, because the client must not evaluate recurrence.
- A missing clock projection is an idle clock (`null` schedule/timestamps/cause, `0` counts), never a fabricated `every` schedule and never a fabricated tick time.
- No FX conversion anywhere. Per-account currency and per-account portfolio slices are preserved; a mixed portfolio reports `currency: 'mixed'`.
- `view.ts` imports only types. No `node:` import, no filesystem, no DOM, no React in this package.
- Do not rename `ExecutionFacet`, `TradingExecutor`, `ActionCall`, `ActionListing`, `ExecutorEvent`, `ExecutorSessionSnapshot`, or any other core/API type. New fields are additive.

## Review Focus

- A view snapshot must include the executor/account/mode variant for every action and every inbox row.
- A submitted action must not disappear from the inbox until the loop claims it (and must not be invented by `submit`).
- A late/duplicate `seq` must not regress `asOfSeq` or replace a newer section.
- An approval result must replace the pending row for the same `actionId`, not append a second row.
- A paper account and a live account with the same instrument must stay separate in `positions` and `portfolio.byAccount`.
- A clock projection with no schedule must surface `scheduleKind: null`, never `'every'`; a stopped clock must stay stopped in the view.
- An empty clock tick followed by a later clock tick must still produce strictly increasing `asOfSeq`; each clock patch carries only `clock` + `asOfSeq`.
- `snapshot()` must survive both a `Record<id, T>` and an array projection shape (`orders`/`positions`/`accounts`/`inbox`/`approvals`/`reconcile`), because §08.3 keys projections by id while a cold read may hand back a list.

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `packages/api/dsh-invest-executor-api/package.json` | plan 00's skeleton manifest, plus `dependencies` on `dsh-invest-executor`, `dsh-invest-executor-session-format`, `dsh-invest-executor-session-projection`, `dsh-invest-executor-session-title`, `dsh-invest-executor-bridge`, `dsh-invest-executor-session` (`workspace:*`) | — | — |
| `.../tsconfig.json` / `tsconfig.tests.json` / `vitest.config.ts` | created by plan 00 (node project, `tests/**/*.spec.ts`); this plan does not recreate them | — | — |
| `src/view.ts` | wire types; `readList`; `createExecutorSessionView`; `pendingInboxOf`; `derivePortfolio` | `dsh-invest-executor` (types), `dsh-invest-executor-session-format` (header), nothing else | `ExecutorSessionView`, `ExecutorView`, `AccountView`, `ActionView`, `InboxView`, `OrderView`, `FillView`, `PositionView`, `PortfolioView`, `ApprovalView`, `ReconcileView`, `ClockView`, `ClockScheduleKind`, `ActionCapabilities`, `ProjectedSession` + `Projected*` read-model subset (including `ProjectedClock`), `ExecutorApiError`, `createExecutorSessionView`, `pendingInboxOf` |
| `src/source.ts` | `ExecutorSessionSource` / `ExecutorSessionRecord` contract + the event→status/title folds | `dsh-invest-executor-session-format`, `dsh-invest-executor-session-title` | `ExecutorSessionSource`, `ExecutorSessionRecord`, `ExecutorSessionStatus`, `foldStatus`, `foldTitle` |
| `src/snapshot-map.ts` | the one adapter from `ExecutorSessionSnapshot` (numbers, `Record`s, projection-only clock fields) to the wire-normalized `ProjectedSession` (decimal strings, lists) | `dsh-invest-executor-session-projection` (types), `src/view.ts` | `toProjectedSession`, `decimalString` |
| `src/api.ts` | `snapshot`/`submit`/`eventStream`; patch-section mapping; monotonic seq gate | `src/view.ts`, `src/source.ts`, `dsh-invest-executor-bridge`, `dsh-invest-executor-session-projection` | `ExecutorSessionApi`, `ExecutorViewEvent`, `ExecutorApiOptions`, `createExecutorSessionApi`, `PATCH_SECTIONS` |
| `src/routes.ts` | path matcher, body validation, `createExecutorSessionRoutes`, `registerExecutorSessionRoutes`, `toSseFrames` | `src/api.ts` | `ExecutorRouteRegistrar`, `ExecutorRouteRequest`, `ExecutorRouteReply`, `createExecutorSessionRoutes`, `registerExecutorSessionRoutes`, `toSseFrames` |
| `src/index.ts` | barrel: re-export the public names above, nothing else | all of the above | same names |
| `tests/fixtures.ts` | header, projection, listings, fake bridge/source, event helper | package names + `src/view.ts` | fixture helpers |
| `tests/view.spec.ts` | Task 1 | | |
| `tests/snapshot.spec.ts` | Task 2 | | |
| `tests/stream.spec.ts` | Task 3 | | |
| `tests/routes.spec.ts` | Task 4 | | |
| `tests/contract.spec.ts` | Task 5 | | |

`dsh-invest-executor-api` must not import `dsh-invest` (the core plugin), any `integrations/*`, React, or `node:*`.

---

### Task 1: Wire view model and pure builder

**Files:**
- Modify: `packages/api/dsh-invest-executor-api/package.json` (workspace dependencies from plan 02–09; `scripts.test` stays `vitest run`)
- Modify: `packages/api/dsh-invest-executor-api/tsconfig*.json` only if plan 00's skeleton needs a path; the skeleton already has `strict`/`noEmit`/`moduleResolution: bundler`
- Create: `packages/api/dsh-invest-executor-api/src/view.ts`
- Create: `packages/api/dsh-invest-executor-api/src/index.ts`
- Create: `packages/api/dsh-invest-executor-api/tests/fixtures.ts`
- Test: `packages/api/dsh-invest-executor-api/tests/view.spec.ts`

**Interfaces:**
- Consumes (types only): `ExecutorSessionHeader` from `dsh-invest-executor-session-format`; `ActionListing`, `ActionCall`, `ActionTarget`, `ExecutorMode` from `dsh-invest-executor`.
- Produces:

```ts
import type { ActionCall, ActionListing, ActionTarget, ExecutorMode } from 'dsh-invest-executor'
import type { ExecutorSessionHeader } from 'dsh-invest-executor-session-format'

export type ExecutorSessionStatus = 'created' | 'running' | 'paused' | 'stopped' | 'interrupted' | 'failed'
export type ActionActor = ActionCall['actor']
export type ActionAdmission = ActionCall['admission']

export interface ActionCapabilities {
  readonly lotSize?: number
  readonly tickSize?: number
  readonly priceUnit?: string
  readonly quantityUnit?: 'coin' | 'quote' | 'share' | 'lot'
  readonly supportsTpSl?: boolean
  readonly orderTypes?: readonly ('market' | 'limit')[]
  readonly priceLimit?: { readonly up: string; readonly down: string }
  /** 可下标的标的。ticket 没有它时 fail closed，绝不编一个默认 symbol。 */
  readonly instruments?: readonly { readonly symbol: string; readonly label?: string }[]
}

/** 能力是 provider 的扩展字段：核心的 ActionListing 没有它，读不到就退回 ticket 的品种默认值。 */
export type ActionListingWithCapabilities = ActionListing & { readonly capabilities?: ActionCapabilities }

export interface ExecutorView {
  executorId: string; pluginId: string; kind: string; mode: ExecutorMode
  accountId: string; venue: string; health: 'ok' | 'degraded'
}
export interface AccountView {
  accountId: string; executorId: string; label: string; mode: ExecutorMode; venue: string
  /** null = 这个账户还没有 account/snapshot；界面显示「尚未读到」，绝不显示 0。 */
  equity: string | null
  currency: string | null
}
export interface ActionView extends ActionListingWithCapabilities {
  available: boolean; kind: string; pluginId: string; mode: ExecutorMode
}
export interface InboxView {
  actionId: string; name: string; target: ActionTarget
  status: 'pending' | 'claimed' | 'settled'
  result?: 'accepted' | 'rejected' | 'unknown'
  actor: ActionActor; admission: ActionAdmission
  mode: ExecutorMode; kind: string; pluginId: string
  executorId?: string; accountId?: string
  time: number; rationale?: string
}
export interface OrderView {
  clientOrderId: string; executorId: string; accountId: string; mode: ExecutorMode
  status: string; qty: string; price: string
  instrument?: string; time?: number; source?: 'session' | 'external' | 'reconciled'
}
export interface FillView {
  fillId: string; orderId?: string; executorId: string; accountId: string; mode: ExecutorMode
  qty: string; price: string; fee?: string
  source: 'session' | 'external' | 'reconciled'
  /** 墙钟时间；投影只有 seq 时缺省，聊天按 seq 排序。 */
  time?: number
  seq?: number
}
export interface PositionView {
  executorId: string; accountId: string; instrument: string; mode: ExecutorMode
  qty: string; avg: string
  mark?: string; unrealizedPnl?: string; notional?: string
}
export interface PortfolioSlice {
  executorId: string; accountId: string; currency: string | null
  equity: string | null; unrealizedPnl: string; exposure: string
}
export interface PortfolioView {
  asOfSeq: number
  /** 单币种时是该币种；多币种是 'mixed'；零个账户快照时是 ''。 */
  currency: string
  equity: string; unrealizedPnl: string; exposure: string
  openOrders: number; pendingApprovals: number
  byAccount: readonly PortfolioSlice[]
}
export interface ApprovalView {
  actionId: string; target: ActionTarget
  /** 都来自 action/call 的 args/rationale；投影不保留时缺省，UI 显示「详情见动作」，绝不编造。 */
  order?: string; notional?: string; reason?: string
  remainingMs: number; policy: string
  outcome?: 'approved' | 'rejected' | 'timeout'
  decidedBy?: string; decisionSource?: string
  deadline?: number
}
export interface ReconcileView {
  status: 'started' | 'drift' | 'assigned' | 'resolved' | 'failed'
  executorId: string; accountId: string
  diff: readonly { field: string; local: string; external: string }[]
  source?: 'session' | 'external' | 'reconciled'
  resolvedBy?: string
  /** 日志 seq；聊天排序用它，当没有墙钟时间时。 */
  seq?: number
}
export type ClockScheduleKind = 'every' | 'cron' | 'rrule'
export interface ClockView {
  /** idle = 日志里还没有 clock/started；stopped = 终态，之后的 tick 不再改它。 */
  status: 'idle' | 'running' | 'stopped'
  /** null = 投影没有 schedule；绝不编一个 'every'。cron/rrule 的原文不上 wire。 */
  scheduleKind: ClockScheduleKind | null
  nextAt: number | null
  lastTickAt: number | null
  lastCause: 'schedule' | 'bar' | 'restart' | 'manual' | null
  coalescedCount: number
  barCount: number
}
export interface ExecutorSessionView {
  executorSessionId: string; asOfSeq: number; status: ExecutorSessionStatus; title: string
  clock: ClockView
  accounts: readonly AccountView[]
  executors: readonly ExecutorView[]
  actions: readonly ActionView[]
  inbox: readonly InboxView[]
  orders: readonly OrderView[]
  fills: readonly FillView[]
  positions: readonly PositionView[]
  portfolio: PortfolioView
  approvals: readonly ApprovalView[]
  reconcile: readonly ReconcileView[]
}

/** 投影可能按 id 键,也可能按列表给;两种形状都读得出来。 */
export type ProjectedCollection<T> = readonly T[] | Readonly<Record<string, T>>

export interface ProjectedInboxItem {
  actionId: string; name: string; target: ActionTarget
  status: 'pending' | 'claimed' | 'settled'
  result?: 'accepted' | 'rejected' | 'unknown'
  actor: ActionActor; admission: ActionAdmission
  time?: number; rationale?: string
}
export interface ProjectedOrder { clientOrderId: string; executorId: string; accountId: string; mode: ExecutorMode; status: string; qty: string; price: string; instrument?: string; time?: number; source?: 'session' | 'external' | 'reconciled' }
export interface ProjectedFill { fillId: string; orderId?: string; executorId: string; accountId: string; mode: ExecutorMode; qty: string; price: string; fee?: string; source: 'session' | 'external' | 'reconciled'; time?: number; seq?: number }
export interface ProjectedPosition { executorId: string; accountId: string; instrument: string; mode: ExecutorMode; qty: string; avg: string; mark?: string; unrealizedPnl?: string; notional?: string }
export interface ProjectedAccount { executorId: string; accountId: string; mode: ExecutorMode; equity?: string; currency?: string; unrealizedPnl?: string; exposure?: string }
export interface ProjectedApproval { actionId: string; target: ActionTarget; deadline: number; policy: string; order?: string; notional?: string; reason?: string; outcome?: 'approved' | 'rejected' | 'timeout'; decidedBy?: string; decisionSource?: string }
export interface ProjectedReconcile { status: 'started' | 'drift' | 'assigned' | 'resolved' | 'failed'; executorId: string; accountId: string; diff: readonly { field: string; local: string; exchange?: string; external?: string }[]; source?: 'session' | 'external' | 'reconciled'; resolvedBy?: string; seq?: number }
export interface ProjectedPortfolio { currency?: string; equity?: string; unrealizedPnl?: string; exposure?: string }
/** 投影 clock 的 wire 形态；字段缺省由 builder 补 idle 默认值，绝不补 schedule。 */
export interface ProjectedClock {
  status: 'idle' | 'running' | 'stopped'
  scheduleKind?: ClockScheduleKind
  nextAt?: number
  lastTickAt?: number
  lastCause?: 'schedule' | 'bar' | 'restart' | 'manual'
  coalescedCount?: number
  barCount?: number
}

export interface ProjectedSession {
  asOfSeq: number
  clock?: ProjectedClock
  inbox: ProjectedCollection<ProjectedInboxItem>
  orders: ProjectedCollection<ProjectedOrder>
  fills?: ProjectedCollection<ProjectedFill>
  positions: ProjectedCollection<ProjectedPosition>
  accounts: ProjectedCollection<ProjectedAccount>
  approvals: ProjectedCollection<ProjectedApproval>
  reconcile: ProjectedCollection<ProjectedReconcile>
  portfolio?: ProjectedPortfolio
}

export interface ExecutorSessionViewInput {
  executorSessionId: string
  header: ExecutorSessionHeader
  title: string
  status: ExecutorSessionStatus
  asOfSeq: number
  actions: readonly ActionListingWithCapabilities[]
  snapshot: ProjectedSession
  /** 快照时刻；`ApprovalView.remainingMs` = max(0, deadline - now)。 */
  now: number
  labels?: Readonly<Record<string, string>>
  executorHealth?: Readonly<Record<string, 'ok' | 'degraded'>>
}

export class ExecutorApiError extends Error {
  constructor(readonly code: 'not-found' | 'missing-target' | 'bad-body' | 'foreign-action-target' | 'bad-from-seq', message: string)
}

export function readList<T>(collection: ProjectedCollection<T> | undefined): readonly T[]
export function createExecutorSessionView(input: ExecutorSessionViewInput): ExecutorSessionView
export function pendingInboxOf(view: ExecutorSessionView): readonly InboxView[]
```

- [ ] **Step 1: Write the failing test**

Create `tests/fixtures.ts` first; every later spec reuses it:

```ts
import type { ExecutorSessionHeader } from 'dsh-invest-executor-session-format'
import type { ActionListingWithCapabilities, ProjectedSession } from '../src/view.ts'

export const header: ExecutorSessionHeader = {
  type: 'executor-session', version: 1, executorSessionId: 'es_1', createdAt: 1, origin: 'agent',
  clock: { schedule: { kind: 'every', everyMs: 60_000 } },
  compose: {
    executors: [
      { executorId: 'e-perp', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a-perp', venue: 'binance', accountRef: 'vault:binance-paper' },
      { executorId: 'e-hk', pluginId: 'longbridge', kind: 'hk', mode: 'live', accountId: 'a-hk', venue: 'longbridge', accountRef: 'vault:lb-hk' },
    ],
  },
  risk: { mode: 'human-approval', limits: { maxNotional: 30000 } },
}

export function listing(overrides: Partial<ActionListingWithCapabilities> = {}): ActionListingWithCapabilities {
  return {
    actionId: 'act-order-perp', name: 'order.place', owner: 'executor',
    inputSchema: { type: 'object' }, riskClass: 'write',
    target: { kind: 'executor', executorId: 'e-perp', accountId: 'a-perp' },
    executorId: 'e-perp', accountId: 'a-perp',
    ...overrides,
  }
}

export const projected: ProjectedSession = {
  asOfSeq: 3,
  inbox: [
    { actionId: 'act-1', name: 'order.place', actor: 'human', admission: 'next-step', target: { kind: 'executor', executorId: 'e-perp', accountId: 'a-perp' }, status: 'settled', result: 'accepted', time: 2 },
    { actionId: 'act-2', name: 'order.place', actor: 'agent', admission: 'next-step', target: { kind: 'executor', executorId: 'e-hk', accountId: 'a-hk' }, status: 'pending', time: 3 },
  ],
  orders: [
    { clientOrderId: 'c1', executorId: 'e-perp', accountId: 'a-perp', mode: 'paper', status: 'ack', qty: '0.05', price: '68420', instrument: 'BTCUSDT', time: 2 },
    { clientOrderId: 'c2', executorId: 'e-hk', accountId: 'a-hk', mode: 'live', status: 'partial', qty: '100', price: '380.20', instrument: '0700.HK', time: 3 },
    { clientOrderId: 'c3', executorId: 'e-hk', accountId: 'a-hk', mode: 'live', status: 'filled', qty: '100', price: '380.20', instrument: '0700.HK', time: 3 },
  ],
  fills: [
    { fillId: 'f1', orderId: 'c3', executorId: 'e-hk', accountId: 'a-hk', mode: 'live', qty: '100', price: '380.20', fee: '5', source: 'session', time: 3 },
  ],
  positions: [
    { executorId: 'e-hk', accountId: 'a-hk', instrument: '0700.HK', mode: 'live', qty: '100', avg: '380.20', mark: '381', unrealizedPnl: '80', notional: '38100' },
  ],
  accounts: [
    { executorId: 'e-perp', accountId: 'a-perp', mode: 'paper', equity: '10842.20', currency: 'USDT' },
    { executorId: 'e-hk', accountId: 'a-hk', mode: 'live', equity: '42500', currency: 'HKD' },
  ],
  approvals: [
    { actionId: 'act-2', target: { kind: 'executor', executorId: 'e-hk', accountId: 'a-hk' }, order: 'BUY 100 0700.HK · limit 380.20', notional: 'HK$38,020', reason: '超过本会话单笔上限 HK$30,000', deadline: 1_300, policy: 'human-approval' },
    { actionId: 'act-1', target: { kind: 'executor', executorId: 'e-perp', accountId: 'a-perp' }, order: 'BUY 0.05 BTCUSDT', notional: '3,421', reason: '手动补仓', deadline: 500, policy: 'human-approval', outcome: 'approved', decidedBy: 'human', decisionSource: 'human' },
  ],
  reconcile: [],
  portfolio: { equity: '233292', unrealizedPnl: '104.56', exposure: '3421' },
  clock: {
    status: 'running', scheduleKind: 'every', nextAt: 60_000,
    lastTickAt: 59_000, lastCause: 'bar', coalescedCount: 1, barCount: 2,
  },
}

```

Then write `tests/view.spec.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { createExecutorSessionView, pendingInboxOf, readList } from '../src/view.ts'
import { header, listing, projected } from './fixtures.ts'

function view() {
  return createExecutorSessionView({
    executorSessionId: header.executorSessionId,
    header,
    title: '多市场组合 · binance/perp + longbridge/hk · mixed',
    status: 'running',
    asOfSeq: projected.asOfSeq,
    actions: [
      listing(),
      listing({
        actionId: 'act-order-hk', name: 'order.place',
        target: { kind: 'executor', executorId: 'e-hk', accountId: 'a-hk' },
        executorId: 'e-hk', accountId: 'a-hk',
        capabilities: { lotSize: 100, priceUnit: 'HKD', quantityUnit: 'share' },
      }),
    ],
    snapshot: projected,
    now: 1_000,
    executorHealth: { 'e-hk': 'degraded' },
  })
}

describe('executor session view', () => {
  it('keeps executor/account/mode on every action and derives open counts', () => {
    const v = view()
    expect(v.actions.map((a) => [a.name, a.executorId, a.accountId, a.mode])).toEqual([
      ['order.place', 'e-perp', 'a-perp', 'paper'],
      ['order.place', 'e-hk', 'a-hk', 'live'],
    ])
    expect(v.asOfSeq).toBe(3)
    expect(v.clock).toEqual({
      status: 'running', scheduleKind: 'every', nextAt: 60_000,
      lastTickAt: 59_000, lastCause: 'bar', coalescedCount: 1, barCount: 2,
    })
    expect(v.portfolio).toMatchObject({ openOrders: 2, pendingApprovals: 1, currency: 'mixed' })
    expect(v.portfolio.byAccount.map((s) => [s.accountId, s.currency, s.equity])).toEqual([
      ['a-perp', 'USDT', '10842.20'],
      ['a-hk', 'HKD', '42500'],
    ])
    expect(v.executors.map((e) => [e.executorId, e.health])).toEqual([['e-perp', 'ok'], ['e-hk', 'degraded']])
  })

  it('defaults a missing clock projection to idle instead of inventing a schedule', () => {
    const v = createExecutorSessionView({
      executorSessionId: header.executorSessionId, header, title: 't', status: 'created', asOfSeq: 0,
      actions: [], now: 0,
      snapshot: { ...projected, asOfSeq: 0, clock: undefined },
    })
    expect(v.clock).toEqual({
      status: 'idle', scheduleKind: null, nextAt: null,
      lastTickAt: null, lastCause: null, coalescedCount: 0, barCount: 0,
    })
  })

  it('never invents an equity or a currency for an account without a snapshot', () => {
    const v = createExecutorSessionView({
      executorSessionId: header.executorSessionId, header, title: 't', status: 'created', asOfSeq: 0,
      actions: [], now: 0,
      snapshot: { ...projected, asOfSeq: 0, accounts: [], inbox: [], orders: [], fills: [], positions: [], approvals: [], reconcile: [], portfolio: undefined },
    })
    expect(v.accounts.map((a) => [a.equity, a.currency])).toEqual([[null, null], [null, null]])
    expect(v.portfolio.currency).toBe('')
    expect(v.executors.map((e) => e.health)).toEqual(['ok', 'ok'])
  })

  it('reads projections keyed by id and projections given as arrays', () => {
    const keyed = { ...projected, orders: Object.fromEntries(projected.orders.map((o) => [o.clientOrderId, o])) }
    expect(readList(keyed.orders).map((o) => o.clientOrderId)).toEqual(['c1', 'c2', 'c3'])
    expect(readList(projected.orders)).toHaveLength(3)
  })

  it('keeps one approval per action, counts only pending ones, and freezes a decided countdown', () => {
    const v = view()
    const pending = v.approvals.find((a) => a.actionId === 'act-2')
    expect(pending).toMatchObject({ outcome: undefined, remainingMs: 300 })
    expect(v.approvals.find((a) => a.actionId === 'act-1')).toMatchObject({ outcome: 'approved', remainingMs: 0 })
    expect(v.approvals).toHaveLength(2)
    expect(pendingInboxOf(v).map((i) => i.actionId)).toEqual(['act-2'])

    /*
     * 同一 actionId 再来一条带结果的行时，只允许替换：长度不变、结果取后者。
     * 这是「审批线程不重复」的 API 侧保证，UI 侧只消费一次。
     */
    const withLateResult = createExecutorSessionView({
      executorSessionId: header.executorSessionId, header, title: 't', status: 'running',
      asOfSeq: projected.asOfSeq, actions: [listing()], now: 1_000,
      snapshot: {
        ...projected,
        approvals: [
          ...projected.approvals,
          { ...projected.approvals[0]!, outcome: 'rejected', decidedBy: 'u-1', decisionSource: 'human' },
        ],
      },
    })
    expect(withLateResult.approvals.filter((a) => a.actionId === 'act-2')).toHaveLength(1)
    expect(withLateResult.approvals.find((a) => a.actionId === 'act-2')).toMatchObject({ outcome: 'rejected' })
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/view.spec.ts`
Expected: FAIL — `src/view.ts` and the manifest do not exist.

- [ ] **Step 3: Implement the manifest, tsconfig, vitest config, and `createExecutorSessionView`**

Plan 00 already created the manifest, both tsconfigs, and the node Vitest project. Add only the `"dependencies"` entries (six `workspace:*` packages: executor, session, session-format, session-projection, session-title, bridge) and run `pnpm install` from the repo root so the isolated linker creates the symlinks. Do not create a second `vitest.config.ts`.

Builder rules (each is pinned by the test above):
1. `executors` come from `header.compose.executors` in header order; `kind` and `mode` are the ref's; `health` is `executorHealth[executorId] ?? 'ok'`.
2. `accounts` are one per `ComposedExecutorRef`; `label` is `labels[executorId] ?? `${pluginId}/${kind}``; `equity`/`currency` come from the newest `ProjectedAccount` with the same `executorId`+`accountId`; absent means `null` (never `'0'`).
3. `actions` map each listing through `toActionView`: `mode`/`kind`/`pluginId` from the referenced header executor; `available` is false when an executor-target does not resolve (never throw for an availability miss); `capabilities` is copied as-is when present.
4. `inbox` rows resolve mode/kind/pluginId the same way; `time` defaults to `0`; `status`/`result` pass through. Keep the projection order.
5. `approvals`: one row per `actionId` — a later projection row for the same action replaces the earlier one (this is where "result replaces, never appends" is enforced). A pending row's `remainingMs = Math.max(0, deadline - now)`; a decided row's is `0` (the countdown is over, and a re-render must not appear to bring it back).
6. `portfolio`: `openOrders` = orders whose status is in `OPEN_ORDER_STATUSES = ['new','intent','submitted','ack','partial']`; `pendingApprovals` = approvals without `outcome`; `currency` derived from account currencies (`''`/single/`'mixed'`); `byAccount` is one slice per header executor, never summed and never converted.
7. `reconcile`: `external` = `external ?? exchange ?? ''` and the original diff array is preserved (resolved keeps it).
8. Reject a listing whose executor target is not in the header with `ExecutorApiError('foreign-action-target', ...)`: a view must never show an action it cannot attribute.
9. `clock`: `status` defaults `'idle'`; `scheduleKind` is `snapshot.clock?.scheduleKind ?? null` (never a default `'every'`); `nextAt`/`lastTickAt`/`lastCause` default `null`; `coalescedCount`/`barCount` default `0`. The builder copies the projection's clock values and never derives a tick time, a schedule kind, or a next occurrence. The full `ClockSchedule` is not part of `ClockView` and must not be read here.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/view.spec.ts`
Expected: PASS.

- [ ] **Step 5: Export the surface and typecheck**

`src/index.ts` re-exports `view.ts` (types + `readList`/`createExecutorSessionView`/`pendingInboxOf`/`ExecutorApiError`). Run:
`pnpm --filter dsh-invest-executor-api run typecheck`
Expected: PASS (both the src and tests projects).

- [ ] **Step 6: Commit**

```bash
git add packages/api/dsh-invest-executor-api
git commit -m "feat(executor): expose the executor session view model"
```

---

### Task 2: Snapshot from a session source

**Files:**
- Create: `packages/api/dsh-invest-executor-api/src/source.ts`
- Create: `packages/api/dsh-invest-executor-api/src/api.ts`
- Test: `packages/api/dsh-invest-executor-api/tests/snapshot.spec.ts`

**Interfaces:**
- Produces:

```ts
import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format'
import type { BridgeResult, ExecutorBridge } from 'dsh-invest-executor-bridge'
import type { ActionCall, ActionListing } from 'dsh-invest-executor'
import type { ExecutorSessionStatus, ExecutorSessionView } from './view.ts'

export interface ExecutorSessionRecord {
  readonly id: string
  readonly header: ExecutorSessionHeader
  events(options?: { fromSeq?: number }): AsyncIterable<ExecutorEvent>
}
export interface ExecutorSessionSource {
  get(executorSessionId: string): Promise<ExecutorSessionRecord | undefined>
}
export function foldStatus(events: readonly ExecutorEvent[]): ExecutorSessionStatus
export function foldTitle(events: readonly ExecutorEvent[]): string

/** Task 2 owns snapshot/submit; Task 3 adds eventStream to this same interface. */
export interface ExecutorSessionApi {
  snapshot(executorSessionId: string): Promise<ExecutorSessionView>
  submit(executorSessionId: string, call: ActionCall): Promise<BridgeResult>
}
export interface ExecutorApiOptions {
  bridge: ExecutorBridge
  sessions: ExecutorSessionSource
  now?: () => number
}
export function createExecutorSessionApi(options: ExecutorApiOptions): ExecutorSessionApi
export function buildSessionView(input: {
  header: ExecutorSessionHeader
  events: readonly ExecutorEvent[]
  actions: readonly ActionListingWithCapabilities[]
  now: number
}): ExecutorSessionView
```

`src/snapshot-map.ts` (Task 2 also creates it) is the only adapter between plan 05's projection records and the wire-normalized `ProjectedSession`. It exists because the projection stores numbers and `Record`s and does not carry every presentation field:

```ts
import type { ExecutorSessionSnapshot } from 'dsh-invest-executor-session-projection'
import type { ExecutorSessionHeader } from 'dsh-invest-executor-session-format'
import type { ProjectedSession } from './view.ts'

export function decimalString(value: number | undefined): string
export function toProjectedSession(snapshot: ExecutorSessionSnapshot, header: ExecutorSessionHeader): ProjectedSession
```

Mapping rules (each is deliberate; Step 1's projection test pins accounts/orders/fills/approvals/portfolio):
- `decimalString` is `Number.isFinite(value) ? String(value) : ''` — never `'NaN'`, never `'0'` for a missing value.
- `orders`: `qty`/`price` via `decimalString`; **no `instrument` and no `time`** (the projection's `OrderState` has neither — do not synthesize them).
- `fills`: `orderId` = `clientOrderId`; `qty`/`price`/`fee` via `decimalString`; `seq` = `asOfSeq` (the projection has no wall clock).
- `positions`: `qty`/`avg` via `decimalString`; `mark`/`unrealizedPnl`/`notional` omitted (not in `PositionState`).
- `accounts`: `equity` via `decimalString`; `unrealizedPnl`/`exposure` are `''` (the projection does not compute them; the UI must show the data-state, not a fabricated 0).
- `approvals`: join `snapshot.inbox` by `actionId`; `order` = `formatOrderArgs(item.args)`, `reason` = `item.rationale`, `notional` = `''`; these are optional in `ApprovalView` because `ApprovalState` does not retain the risk assessment's reason.
- `reconcile`: `diff` maps `{ field, local, external: exchange ?? external ?? '' }`; `seq` = `asOfSeq`; the diff array is never emptied by `resolved`.
- `portfolio`: `currency` = `mixedCurrency ? 'mixed' : currency`; `equity` via `decimalString`; `unrealizedPnl`/`exposure` are `''`. `byAccount` is derived later by `createExecutorSessionView` from `accounts`, not from the projection's slices.
- `clock`: map `snapshot.clock.status`; `scheduleKind` = `snapshot.clock.schedule?.kind` (omit when `schedule` is `null`); `nextAt`/`lastTickAt`/`lastCause` copied only when the projection has them; `coalescedCount`/`barCount` are numbers (default `0`). Never map the schedule object itself, and never derive `nextAt` from `everyMs`. An empty log yields `{ status: 'idle', coalescedCount: 0, barCount: 0 }` and nothing else.

`formatOrderArgs(args)` returns `'<side> <qty> <instrument> · <type> <price>'` (omitting absent parts) for an object arg and `undefined` otherwise. It is display formatting only; it never converts a unit or a currency.

- `snapshot` reads the record once, folds `projectExecutorSession(events)` → `toProjectedSession` → `createExecutorSessionView` with `bridge.listActions()`. Missing record (or `.get` returning `undefined`) throws `ExecutorApiError('not-found')`.
- `foldTitle` is `latestTitle(events)?.text ?? ''` (plan 06 exports `latestTitle`; the API must not re-implement the reducer or derive a title); `foldStatus` takes the last `session/*` suffix that is one of the six statuses, default `'created'`; `stopped` is terminal, so a later `session/running` after `stopped` is ignored.
- `submit` is a thin delegate: `return this.options.bridge.submit(call)`; it does not read or mutate the projection.

- [ ] **Step 1: Write the failing test**

Append the session/bridge helpers to `tests/fixtures.ts` (Task 1's file; the new types live in the files this task creates):

```ts
import type { ExecutorEvent } from 'dsh-invest-executor-session-format'
import type { BridgeResult, ExecutorBridge } from 'dsh-invest-executor-bridge'
import type { ActionCall, ActionListing } from 'dsh-invest-executor'
import type { ExecutorSessionRecord, ExecutorSessionSource } from '../src/source.ts'

export function event(seq: number, type: string, data: unknown): ExecutorEvent {
  return { seq, time: seq, type: type as ExecutorEvent['type'], data }
}

export function recordOf(events: readonly ExecutorEvent[]): ExecutorSessionRecord {
  return {
    id: header.executorSessionId,
    header,
    events(options) {
      const fromSeq = options?.fromSeq ?? 1
      return (async function* replay() {
        for (const item of events) if (item.seq >= fromSeq) yield item
      })()
    },
  }
}

export function sourceWith(record: ExecutorSessionRecord): ExecutorSessionSource {
  return { get: async (id) => (id === record.id ? record : undefined) }
}

export function bridgeOf(
  actions: readonly ActionListing[],
  result?: BridgeResult,
): ExecutorBridge & { submits: ActionCall[] } {
  const submits: ActionCall[] = []
  return {
    submits,
    listActions: () => actions,
    inbox: () => [],
    submit: async (call: ActionCall): Promise<BridgeResult> => {
      submits.push(call)
      return result ?? { ok: true, actionId: call.actionId, status: 'queued' }
    },
  }
}
```

Then write `tests/snapshot.spec.ts`:

```ts
import { expect, it } from 'vitest'
import { createExecutorSessionApi } from '../src/api.ts'
import { toProjectedSession } from '../src/snapshot-map.ts'
import { ExecutorApiError } from '../src/view.ts'
import { projectExecutorSession } from 'dsh-invest-executor-session-projection'
import { ExecutorApiError } from '../src/view.ts'
import { bridgeOf, event, header, listing, recordOf, sourceWith } from './fixtures.ts'

it('folds title/status from the log and returns a typed not-found', async () => {
  const api = createExecutorSessionApi({
    bridge: bridgeOf([listing()]),
    sessions: sourceWith(recordOf([
      event(1, 'session/created', { status: 'created' }),
      event(2, 'title/title', { text: '执行会话 · binance/perp · paper', source: 'auto' }),
      event(3, 'session/running', { status: 'running' }),
      event(4, 'session/stopped', { status: 'stopped' }),
      event(5, 'session/running', { status: 'running' }),
    ])),
    now: () => 1_000,
  })
  const view = await api.snapshot(header.executorSessionId)
  expect(view.title).toBe('执行会话 · binance/perp · paper')
  expect(view.status).toBe('stopped')
  expect(view.asOfSeq).toBe(5)
  expect(view.actions).toHaveLength(1)
  expect(view.clock).toEqual({
    status: 'idle', scheduleKind: null, nextAt: null,
    lastTickAt: null, lastCause: null, coalescedCount: 0, barCount: 0,
  })

  await expect(api.snapshot('es_missing')).rejects.toMatchObject({ code: 'not-found' })
  await expect(api.snapshot('es_missing')).rejects.toBeInstanceOf(ExecutorApiError)
})

it('maps the real projection into wire-normalized records without inventing fields', () => {
  const events = [
    event(1, 'action/call', { actionId: 'act-1', name: 'order.place', actor: 'human', admission: 'next-step', target: { kind: 'executor', executorId: 'e-perp', accountId: 'a-perp' }, args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' }, rationale: '手动补仓' }),
    event(2, 'account/snapshot', { executorId: 'e-perp', accountId: 'a-perp', mode: 'paper', venue: 'binance', currency: 'USDT', equity: 10842.2, cash: 1000, balances: { BTC: 0.1 } }),
    event(3, 'order/intent', { clientOrderId: 'c1', executorId: 'e-perp', accountId: 'a-perp', mode: 'paper', instrument: 'BTCUSDT', qty: 0.05, price: 68420, status: 'intent' }),
    event(4, 'fill/fill', { fillId: 'f1', clientOrderId: 'c1', executorId: 'e-perp', accountId: 'a-perp', mode: 'paper', instrument: 'BTCUSDT', side: 'buy', qty: 0.05, price: 68420, fee: 1.71, source: 'session' }),
    event(5, 'risk/assess', { actionId: 'act-1', verdict: 'ask', policy: 'human-approval', deadline: 600000 }),
    event(6, 'clock/started', { schedule: { kind: 'every', everyMs: 60_000 }, nextAt: 60_000 }),
    event(7, 'clock/tick', { at: 60_000, scheduledAt: 60_000, cause: 'schedule', coalescedCount: 0, barCount: 1 }),
  ]
  const mapped = toProjectedSession(projectExecutorSession(events), header)
  expect(mapped.accounts).toEqual([
    { executorId: 'e-perp', accountId: 'a-perp', mode: 'paper', equity: '10842.2', currency: 'USDT', unrealizedPnl: '', exposure: '' },
  ])
  expect(mapped.orders[0]).toMatchObject({ clientOrderId: 'c1', qty: '0.05', price: '68420' })
  expect(mapped.orders[0]).not.toHaveProperty('instrument')
  expect(mapped.fills[0]).toMatchObject({ fillId: 'f1', orderId: 'c1', qty: '0.05', fee: '1.71', source: 'session', seq: 4 })
  expect(mapped.approvals[0]).toMatchObject({
    actionId: 'act-1', policy: 'human-approval', deadline: 600000,
    order: 'buy 0.05 BTCUSDT · limit 68420', reason: '手动补仓', notional: '',
  })
  expect(mapped.portfolio).toMatchObject({ currency: 'USDT', equity: '10842.2', unrealizedPnl: '', exposure: '' })
  expect(mapped.clock).toEqual({
    status: 'running', scheduleKind: 'every', nextAt: 60_000,
    lastTickAt: 60_000, lastCause: 'schedule', coalescedCount: 0, barCount: 1,
  })
  expect(mapped.clock).not.toHaveProperty('schedule')
})

it('maps a stopped clock without synthesizing the next occurrence', () => {
  const events = [
    event(1, 'clock/started', { schedule: { kind: 'every', everyMs: 60_000 }, nextAt: 60_000 }),
    event(2, 'clock/tick', { at: 60_000, scheduledAt: 60_000, cause: 'bar', coalescedCount: 1, barCount: 2 }),
    event(3, 'clock/stopped', { reason: 'session-stopped' }),
  ]
  const mapped = toProjectedSession(projectExecutorSession(events), header)
  expect(mapped.clock).toMatchObject({
    status: 'stopped', scheduleKind: 'every', lastTickAt: 60_000,
    lastCause: 'bar', coalescedCount: 1, barCount: 2,
  })
  expect(mapped.clock).not.toHaveProperty('nextAt')
})

it('does not invent an inbox row on submit', async () => {
  const bridge = bridgeOf([listing()])
  const api = createExecutorSessionApi({ bridge, sessions: sourceWith(recordOf([])), now: () => 0 })
  const before = await api.snapshot(header.executorSessionId)
  const result = await api.submit(header.executorSessionId, {
    actionId: 'act-9', name: 'order.place', actor: 'human', admission: 'next-step',
    target: { kind: 'executor', executorId: 'e-perp', accountId: 'a-perp' },
    args: { symbol: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' },
  })
  expect(result).toEqual({ ok: true, actionId: 'act-9', status: 'queued' })
  expect(bridge.submits).toHaveLength(1)
  expect((await api.snapshot(header.executorSessionId)).inbox).toHaveLength(before.inbox.length)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/snapshot.spec.ts`
Expected: FAIL — `src/api.ts`/`src/source.ts` do not exist.

- [ ] **Step 3: Implement `source.ts` and `api.ts`**

`buildSessionView` is shared by Task 3, so it takes the already-materialized events and does no I/O. Collect `events({ fromSeq: 1 })` into an array once; do not iterate twice. `projectExecutorSession` is called once, then `toProjectedSession` normalizes it; `readList` handles both `Record` and array containers. The `title/*` fold uses the package reducer so a reopened session keeps the latest title; never regenerate a title here. `snapshot()` must not call `projectExecutorSession` a second time for the same snapshot.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/snapshot.spec.ts`
Expected: PASS.

- [ ] **Step 5: Run the previous suite to prove no regression**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/view.spec.ts tests/snapshot.spec.ts`
Expected: PASS (2 files).

- [ ] **Step 6: Commit**

```bash
git add packages/api/dsh-invest-executor-api/src/api.ts packages/api/dsh-invest-executor-api/src/source.ts packages/api/dsh-invest-executor-api/tests/snapshot.spec.ts
git commit -m "feat(executor): add snapshot and submit api"
```

---

### Task 3: Monotonic view event stream

**Files:**
- Modify: `packages/api/dsh-invest-executor-api/src/api.ts`
- Test: `packages/api/dsh-invest-executor-api/tests/stream.spec.ts`

**Interfaces:**
- Produces:

```ts
export type ExecutorViewEvent =
  | { readonly seq: number; readonly type: 'view/replace'; readonly view: ExecutorSessionView }
  | { readonly seq: number; readonly type: 'view/patch'; readonly patch: Partial<ExecutorSessionView> }

/** 事件组 → 受影响的 view 段。补丁只含这些段 + asOfSeq。 */
export const PATCH_SECTIONS: Readonly<Record<string, readonly (keyof ExecutorSessionView)[]>>

/** Extends Task 2's interface; snapshot/submit are unchanged. */
export interface ExecutorSessionApi {
  snapshot(executorSessionId: string): Promise<ExecutorSessionView>
  submit(executorSessionId: string, call: ActionCall): Promise<BridgeResult>
  eventStream(executorSessionId: string, fromSeq?: number): AsyncIterable<ExecutorViewEvent>
}
```

`PATCH_SECTIONS` is exactly:

```ts
{
  session: ['status'],
  clock: ['clock'],
  title: ['title'],
  action: ['actions', 'inbox', 'approvals'],
  order: ['orders', 'portfolio'],
  fill: ['fills', 'orders', 'positions', 'portfolio'],
  position: ['positions', 'portfolio'],
  account: ['accounts', 'portfolio'],
  reconcile: ['reconcile'],
}
```

A clock patch is therefore `{ asOfSeq, clock }` and nothing else: the client replaces its clock display without touching accounts, orders, or the chat.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest'
import { PATCH_SECTIONS, createExecutorSessionApi } from '../src/api.ts'
import { bridgeOf, event, header, listing, recordOf, sourceWith } from './fixtures.ts'

const actionCall = (seq: number) => event(seq, 'action/call', {
  actionId: 'act-2', name: 'order.place', actor: 'human', admission: 'next-step',
  target: { kind: 'executor', executorId: 'e-perp', accountId: 'a-perp' }, args: {},
})

it('emits one replace then strictly increasing patches and skips late/duplicate seqs', async () => {
  const api = createExecutorSessionApi({
    bridge: bridgeOf([listing()]),
    sessions: sourceWith(recordOf([
      event(1, 'session/created', { status: 'created' }),
      event(2, 'title/title', { text: '会话', source: 'auto' }),
      actionCall(3),
      actionCall(3),
      event(2, 'title/title', { text: '迟到的标题', source: 'auto' }),
      event(4, 'clock/started', { schedule: { kind: 'every', everyMs: 60_000 }, nextAt: 60_000 }),
      event(5, 'clock/tick', { at: 60_000, scheduledAt: 60_000, cause: 'schedule', coalescedCount: 0, barCount: 0 }),
      event(6, 'clock/tick', { at: 120_000, scheduledAt: 120_000, cause: 'bar', coalescedCount: 1, barCount: 2 }),
    ])),
    now: () => 0,
  })
  const seen: Array<{ seq: number; type: string }> = []
  const patches: Array<Partial<Record<string, unknown>>> = []
  for await (const frame of api.eventStream(header.executorSessionId)) {
    seen.push({ seq: frame.seq, type: frame.type })
    if (frame.type === 'view/patch') patches.push(frame.patch)
  }
  expect(seen).toEqual([
    { seq: 1, type: 'view/replace' },
    { seq: 2, type: 'view/patch' },
    { seq: 3, type: 'view/patch' },
    { seq: 4, type: 'view/patch' },
    { seq: 5, type: 'view/patch' },
    { seq: 6, type: 'view/patch' },
  ])
  expect(patches[0]).toMatchObject({ title: '会话', asOfSeq: 2 })
  expect(patches[1]!.asOfSeq).toBe(3)
  expect(Object.keys(patches[1]!).sort()).toEqual(['actions', 'approvals', 'asOfSeq', 'inbox'])
  expect((patches[1] as { title?: string }).title).toBeUndefined()

  // 两个 clock patch 都只带 clock + asOfSeq：空 tick 之后 asOfSeq 仍然单调。
  expect(patches.map((patch) => patch.asOfSeq)).toEqual([2, 3, 4, 5, 6])
  expect(patches[2]).toMatchObject({
    asOfSeq: 4,
    clock: { status: 'running', scheduleKind: 'every', nextAt: 60_000, lastTickAt: null },
  })
  expect(patches[3]).toMatchObject({
    asOfSeq: 5,
    clock: { lastTickAt: 60_000, lastCause: 'schedule', coalescedCount: 0, barCount: 0 },
  })
  expect(patches[4]).toMatchObject({
    asOfSeq: 6,
    clock: { lastTickAt: 120_000, lastCause: 'bar', coalescedCount: 1, barCount: 2 },
  })
  expect(Object.keys(patches[4]!).sort()).toEqual(['asOfSeq', 'clock'])
})

it('rejects a malformed fromSeq and a missing session', async () => {
  const api = createExecutorSessionApi({ bridge: bridgeOf([]), sessions: sourceWith(recordOf([])), now: () => 0 })
  const iterate = async () => { for await (const _ of api.eventStream(header.executorSessionId, -1)) { /* drain */ } }
  await expect(iterate()).rejects.toMatchObject({ code: 'bad-from-seq' })
  const missing = async () => { for await (const _ of api.eventStream('es_missing')) { /* drain */ } }
  await expect(missing()).rejects.toMatchObject({ code: 'not-found' })
})

it('maps every event group to a section list', () => {
  expect(Object.keys(PATCH_SECTIONS).sort()).toEqual(
    ['account', 'action', 'clock', 'fill', 'order', 'position', 'reconcile', 'session', 'title'],
  )
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/stream.spec.ts`
Expected: FAIL — `eventStream` and `PATCH_SECTIONS` do not exist.

- [ ] **Step 3: Implement the stream**

Read the record's events once (inclusive `fromSeq`, default `1`). Maintain `lastSeq = fromSeq - 1` and a growing `applied` array. For each event with `seq > lastSeq`: push it to `applied`, rebuild the view via `buildSessionView` (a re-fold is the only way to guarantee a section is internally consistent), then emit `view/replace` for the first frame and `view/patch` afterwards. A patch is `{ asOfSeq: seq, ...pick(PATCH_SECTIONS[groupOf(type)] ?? []) }`; an unknown first-class group throws (the format reader already rejects unknown types, so this is a programming error). `seq <= lastSeq` and duplicate `seq` are skipped before any fold. `fromSeq` that is not a non-negative integer → `bad-from-seq` before reading.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/stream.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-api/src/api.ts packages/api/dsh-invest-executor-api/tests/stream.spec.ts
git commit -m "feat(executor): stream ordered view deltas"
```

---

### Task 4: Host route adapter and SSE frames

**Files:**
- Create: `packages/api/dsh-invest-executor-api/src/routes.ts`
- Test: `packages/api/dsh-invest-executor-api/tests/routes.spec.ts`

**Interfaces:**
- Produces:

```ts
export interface ExecutorRouteRequest { readonly method: string; readonly path: string; readonly body?: unknown }
export type ExecutorRouteReply =
  | { readonly ok: true; readonly status: 200; readonly body: unknown }
  | { readonly ok: true; readonly status: 200; readonly stream: AsyncIterable<string> }
  | { readonly ok: false; readonly status: 400 | 404 | 405; readonly code: string; readonly message: string }

export interface ExecutorRouteRegistrar {
  get(path: string, handler: (request: { params: Readonly<Record<string, string>> }) => Promise<unknown>): () => void
  post(path: string, handler: (request: { params: Readonly<Record<string, string>>; body: unknown }) => Promise<unknown>): () => void
  stream(path: string, handler: (request: { params: Readonly<Record<string, string>>; fromSeq?: number }) => AsyncIterable<string>): () => void
}

export const EXECUTOR_SESSION_ROUTES: {
  readonly snapshot: '/dsh-invest/executor-sessions/:id'
  readonly actions: '/dsh-invest/executor-sessions/:id/actions'
  readonly stream: '/dsh-invest/executor-sessions/:id/stream'
}
export function createExecutorSessionRoutes(
  api: ExecutorSessionApi,
  options?: { newActionId?: () => string },
): (request: ExecutorRouteRequest) => Promise<ExecutorRouteReply>
export function registerExecutorSessionRoutes(registrar: ExecutorRouteRegistrar, api: ExecutorSessionApi): () => void
export function toSseFrames(events: AsyncIterable<ExecutorViewEvent>): AsyncIterable<string>
```

- Body contract for `POST .../actions`: required `name` (string) and `target` (object); optional `args` (default `{}`), `actor` (default `'human'`), `admission` (default `'next-step'`), `actionId` (default `options.newActionId()`), `rationale`. `missing-target` wins over every other body error (the reviewer's first invariant); then `bad-body` for a non-string name or non-object target; then `missing-action-id` when no generator was injected. Never mutate the caller's body.
- `toSseFrames` yields `id: <seq>\ndata: <json>\n\n` per frame and stops with the inner iterable. It does not buffer more than one frame.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest'
import { createExecutorSessionRoutes, registerExecutorSessionRoutes, toSseFrames } from '../src/routes.ts'
import { createExecutorSessionApi } from '../src/api.ts'
import { bridgeOf, event, header, listing, recordOf, sourceWith } from './fixtures.ts'

function api() {
  return createExecutorSessionApi({
    bridge: bridgeOf([listing()]),
    sessions: sourceWith(recordOf([
      event(1, 'session/created', { status: 'created' }),
      event(2, 'action/call', { actionId: 'act-2', name: 'order.place', actor: 'agent', admission: 'next-step', target: { kind: 'executor', executorId: 'e-perp', accountId: 'a-perp' }, args: {} }),
    ])),
    now: () => 0,
  })
}

it('rejects a body without a target before touching the bridge', async () => {
  const bridge = bridgeOf([listing()])
  const routes = createExecutorSessionRoutes(
    createExecutorSessionApi({ bridge, sessions: sourceWith(recordOf([])), now: () => 0 }),
    { newActionId: () => 'act-new' },
  )
  const reply = await routes({ method: 'POST', path: '/dsh-invest/executor-sessions/es_1/actions', body: { name: 'order.place' } })
  expect(reply).toMatchObject({ ok: false, status: 400, code: 'missing-target' })
  expect(bridge.submits).toHaveLength(0)
})

it('dispatches snapshot, submit, and stream', async () => {
  const bridge = bridgeOf([listing()])
  const routes = createExecutorSessionRoutes(
    createExecutorSessionApi({ bridge, sessions: sourceWith(recordOf([event(1, 'session/created', { status: 'created' })])), now: () => 0 }),
    { newActionId: () => 'act-new' },
  )
  const snapshot = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/es_1' })
  expect(snapshot).toMatchObject({ ok: true, status: 200, body: { executorSessionId: 'es_1' } })

  const submitted = await routes({
    method: 'POST', path: '/dsh-invest/executor-sessions/es_1/actions',
    body: { name: 'order.place', target: { kind: 'executor', executorId: 'e-perp', accountId: 'a-perp' }, args: { symbol: 'BTCUSDT' } },
  })
  expect(submitted).toMatchObject({ ok: true, status: 200, body: { ok: true, actionId: 'act-new' } })
  expect(bridge.submits[0]).toMatchObject({ actor: 'human', admission: 'next-step' })

  const stream = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/es_1/stream?fromSeq=1' })
  if (!stream.ok || !('stream' in stream)) throw new Error('stream expected')
  const frames: string[] = []
  for await (const frame of stream.stream) frames.push(frame)
  expect(frames).toHaveLength(1)
  expect(frames[0]).toMatch(/^id: 1\ndata: \{.*"type":"view\/replace".*\}\n\n$/s)
  expect(JSON.parse(frames[0]!.split('\n')[1]!.slice('data: '.length))).toMatchObject({ seq: 1, type: 'view/replace' })
})

it('registers only the three documented paths and disposes them', async () => {
  const registrar = { paths: [] as string[], disposers: [] as Array<() => void>,
    get(path: string) { this.paths.push(`GET ${path}`); return () => {} },
    post(path: string) { this.paths.push(`POST ${path}`); return () => {} },
    stream(path: string) { this.paths.push(`STREAM ${path}`); return () => {} } }
  const dispose = registerExecutorSessionRoutes(registrar, api())
  expect(registrar.paths).toEqual([
    'GET /dsh-invest/executor-sessions/:id',
    'POST /dsh-invest/executor-sessions/:id/actions',
    'STREAM /dsh-invest/executor-sessions/:id/stream',
  ])
  dispose()
  const unknown = await createExecutorSessionRoutes(api())({
    method: 'GET', path: '/dsh-invest/executor-sessions/es_1/unknown',
  })
  expect(unknown).toMatchObject({ ok: false, status: 404 })
})

it('frames the same events it receives', async () => {
  async function* one() {
    yield { seq: 7, type: 'view/patch' as const, patch: { asOfSeq: 7 } }
  }
  const frames: string[] = []
  for await (const frame of toSseFrames(one())) frames.push(frame)
  expect(frames).toEqual(['id: 7\ndata: {"seq":7,"type":"view/patch","patch":{"asOfSeq":7}}\n\n'])
})
```

The 404 assertion goes through a fresh `createExecutorSessionRoutes` call so it tests the dispatcher, not the registrar.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/routes.spec.ts`
Expected: FAIL — `src/routes.ts` does not exist.

- [ ] **Step 3: Implement the adapter**

Match on `:id` by splitting the path (no regex with nested groups). Query parsing is `URLSearchParams` over the substring after `?`; a non-integer/negative `fromSeq` → 400 `bad-from-seq`. Map `ExecutorApiError.code` to 404 (`not-found`) or 400 (everything else); unknown route → 404 `unknown-route`; wrong method on a known path → 405 `method-not-allowed`. The reply body is the `await api.snapshot(...)` / `await api.submit(...)` value unchanged, so the shape stays the API's. `registerExecutorSessionRoutes` builds the handlers by calling `createExecutorSessionRoutes` and extracting `body`/`stream`; it must return a single disposer that calls all three component disposers, and must not swallow a registrar throw.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/routes.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-api/src/routes.ts packages/api/dsh-invest-executor-api/tests/routes.spec.ts
git commit -m "feat(executor): add host route adapter"
```

---

### Task 5: Wire-format and import-boundary guard

**Files:**
- Create: `packages/api/dsh-invest-executor-api/tests/contract.spec.ts`
- Modify: `packages/api/dsh-invest-executor-api/src/index.ts`

**Interfaces:**
- Produces: no runtime export; the test pins the boundary.

- [ ] **Step 1: Write the failing test**

```ts
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as api from '../src/index.ts'
import { createExecutorSessionView } from '../src/view.ts'
import { header, listing, projected } from './fixtures.ts'

const src = join(import.meta.dirname, '..', 'src')

async function sources(): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(src, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.ts')) out.push(join(src, entry.name))
  }
  return out
}

describe('executor api boundary', () => {
  it('exposes exactly the snapshot wire keys and no event/log field', () => {
    const view = createExecutorSessionView({
      executorSessionId: header.executorSessionId, header, title: 't', status: 'running',
      asOfSeq: 3, actions: [listing()], snapshot: projected, now: 0,
    })
    expect(Object.keys(view).sort()).toEqual([
      'accounts', 'actions', 'approvals', 'asOfSeq', 'clock',
      'executorSessionId', 'executors', 'fills',
      'inbox', 'orders', 'portfolio', 'positions', 'reconcile',
      'status', 'title',
    ])
    const wire = JSON.stringify(view)
    expect(wire).not.toContain('"ignorable"')
    expect(wire).not.toContain('"type":"action/call"')
    expect(wire).not.toContain('"clock/')
    expect(wire).not.toContain('"expression"')
    expect(wire).not.toContain('"rrule"')
    expect((view as unknown as Record<string, unknown>)['events']).toBeUndefined()
    expect((view as unknown as Record<string, unknown>)['log']).toBeUndefined()
  })

  it('serializes without functions, Map, Set, or undefined holes', () => {
    const view = createExecutorSessionView({
      executorSessionId: header.executorSessionId, header, title: 't', status: 'running',
      asOfSeq: 3, actions: [listing()], snapshot: projected, now: 0,
    })
    expect(JSON.parse(JSON.stringify(view))).toEqual(view)
  })

  it('never imports node builtins or the core plugin', async () => {
    for (const file of await sources()) {
      const text = await readFile(file, 'utf8')
      expect(text, file).not.toMatch(/from 'node:/)
      expect(text, file).not.toMatch(/from 'dsh-invest'/)
      expect(text, file).not.toMatch(/from 'react/)
    }
  })

  it('exports the documented public names', () => {
    expect(Object.keys(api).sort()).toEqual([
      'EXECUTOR_SESSION_ROUTES', 'ExecutorApiError', 'PATCH_SECTIONS',
      'createExecutorSessionApi', 'createExecutorSessionRoutes', 'createExecutorSessionView',
      'decimalString', 'foldStatus', 'foldTitle', 'pendingInboxOf', 'readList',
      'registerExecutorSessionRoutes', 'toProjectedSession', 'toSseFrames',
    ].sort())
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/contract.spec.ts`
Expected: FAIL — `src/index.ts` does not yet export everything.

- [ ] **Step 3: Finish the barrel and remove accidental exports**

`src/index.ts` re-exports only the names in the assertion (including `toProjectedSession` and `decimalString`, which the host wiring uses to prove the projection contract at compile time). Keep runtime exports and type exports separate (`export type { ... }`) so the object-key assertion is stable. Fix any source that imports a Node builtin.

- [ ] **Step 4: Run the whole package**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run`
Expected: PASS (5 files). Then `pnpm --filter dsh-invest-executor-api run typecheck` → PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-api
git commit -m "test(executor): pin the api wire and import boundary"
```
