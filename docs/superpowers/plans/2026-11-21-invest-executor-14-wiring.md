# Executor Wiring and Existing Provider Integration Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire the executor packages into the existing `packages/dsh-invest` plugin — one **clock** and one **loop** per Executor Session (the loop owns the `BarInbox` and the `MarketObservationPort`), a per-session `ComposeExecutor` whose pending inbox rows are rebuilt from the projection **by target**, one serialized session writer shared by `compose.append` and every executor worker — and adapt the existing Binance/Longbridge execution facets into worker-backed `Executor`s whose `pumpOne(authorize)` is driven inside the Compose clock turn, without a second provider protocol, without moving `packages/dsh-invest`, and without an executor-only integration package.

**Architecture:** Existing providers keep `ctx.invest.provideVenues(manifest)` and the `execution` facet. A host-side adapter maps `ExecutionFacet.create()/createIn()` → legacy `TradingExecutor` → **`createExecutorWorker`** (from plan 07) so the new `Executor` gets a real per-executor inbox, `claim`, queue-only `submit`, and a `pumpOne` that wraps the legacy `place`/`cancel`. The core plugin registers those factories into `ExecutorRegistry` (plan 07) and, per session, builds one `ComposeExecutor` from the header with each executor's own pending rows passed through `registry.create(..., restoreInboxItems(rows, target))`. One `createClock` (plan 08 clock) and one `createExecutorLoop` (plan 08 loop) per session drive the work: the loop starts the clock, the clock is the only turn trigger, a closed bar goes into the loop's `BarInbox` via `loop.onBar(bar)` and requests a `'bar'` tick, and the loop pumps **every** executor's own inbox with `executor.pumpOne(authorize)` — one item, one step. The host adapts `ExecutorSessionHandle` → `ExecutorSessionSource` → the API routes, and keeps the workbench runtime-free: the new packages are libraries bundled into `dsh-invest`, not bundle rows.

**Tech Stack:** TypeScript 7, Cordis host plugin, plan 07 `dsh-invest-executor` (`createExecutorWorker`, `createComposeExecutor`, `ExecutorRegistry`, `restoreInboxItems`), plan 08 clock `dsh-invest-executor-clock` (`createClock`), plan 08 loop `dsh-invest-executor-loop` (`createExecutorLoop`, `BarInbox`, `MarketObservationPort`), existing `TradingExecutor`/`ExecutionFacet`, existing bars cache (`BarsDiskCache.marks`), Vitest (host project) + one jsdom test for the browser surface.

**Spec:** `docs/invest/index.html` §06.1 (one clock per Executor Session, `header.clock.schedule`, `MarketObservationPort`, busy/pending/coalesced, restart catch-up), §13.0/§13.2/§13.3/§13.4, §07.4 (registries), §08.4 (own JSONL, not the agent format).

**Spec delta:** the spec has been updated for the 2026-11-21 grilling: the `BarInbox` lives inside the loop, each Executor owns its inbox, Compose also owns a compose-level inbox, `compose.inbox()` is the only aggregate read, and `executor.pumpOne(authorize)` drives one item per step. This plan implements that corrected shape.

## Global Constraints

- 示例 executorId 必须沿用现有 `<mode>:<venue>:<marketType>[:<timeframe>]` 范式：`paper:binance:usdm`、`paper:binance:spot`、`live:longbridge:stock`、`paper:huatai:stock`；不要用 `e1` / `exec-*` / `executor-*` 这类合成 id。
- `packages/dsh-invest` stays at `packages/dsh-invest`; no move, no rename, npm name `dsh-invest` unchanged.
- `ExecutionFacet` remains the **only** provider seam. Providers import `dsh-invest-executor/contract` only; they never import the executor runtime, loop, clock, session, projection, API, or client packages.
- No `integrations/dsh-invest-executor-*` package. Binance Perp/Spot and Longbridge HK stay inside their existing provider packages; `provider-huatai` remains conditional and out of scope.
- The worker-backed adapter is the only place a legacy `OrderIntent`/`TradingAccount` meets a new `ActionCall`. Never leak credentials into a receipt, a `venue/*` event, or a log line.
- `Executor.submit` is **queue-only**: it validates and inserts into that executor's inbox and returns `status:'queued'`. `Executor.pumpOne(authorize)` is the only execution path; the adapter never calls `trading.place` from `submit`.
- The runtime (Task 3) never pumps, claims, or submits. It creates the clock, creates the loop over that clock and the injected `MarketObservationPort`, and starts/stops the loop. Compose and the loop own everything else.
- The loop owns `clock/*`; the clock writes **no** events. `start` on the loop forwards `{ catchUp, lastTickAt }` to `clock.start`; only the loop writes `clock/started|tick|coalesced|stopped`.
- **One clock and one loop per Executor Session.** `header.clock.schedule` is the only schedule source; the host adds no default and reads no settings.
- `opened` starts with `catchUp: true` (re-opening a persisted session adds at most one `cause:'restart'` tick); `created` starts with `catchUp: false`. `lastTickAt` comes from the projection's clock fold; `tickSeq` continues from the last `turn/start.trigger.tickSeq`.
- **Inbox restart rebuild:** the runtime folds the log once, and the compose restores the projection's pending `action/call` rows by target — compose-target rows into the compose inbox, executor-target rows through `registry.create(..., restoreInboxItems(rows, { kind:'executor', executorId, accountId }))`. There is no inbox sidecar and no second log.
- **One serialized writer per session.** `createSessionCompose` allocates `seq`/`time` on one promise chain and hands the *same* function to `compose.append` and to every executor worker's `append` (through the execution-host binding). A `venue/*` event can therefore never interleave with a half-written turn.
- A bar never opens a turn by itself: `loop.onBar(bar)` validates and aggregates it in the loop's `BarInbox`, then calls `clock.requestTick('bar')`. The runtime keeps no bars.
- `release(id)` is `loop.stop('session-closed')` only (the loop stops the clock and writes `clock/stopped`); it is idempotent. Never stop the clock behind the loop's back, never stop it before the loop.
- Risk/approval stay above the Executor: the host may inject one `authorize` (or `risk`/`approval`) into `LoopDeps`; the loop passes it to `pumpOne`. `ask` leaves the item `claimed` and writes no `action/result`.
- The log vocabulary does not grow: 16 event groups / 52 first-class events, `turn/start.trigger = { kind:'clock', tickSeq }`, and `clock/tick` carries `{ at, scheduledAt, cause, coalescedCount, barCount }` — **no `tickSeq` on the tick**. No `inbox/*`, `approval/*`, `pump/*`, and no clock `pause`.
- `testnet` is rejected until explicitly supported; an unknown market/kind never produces a ghost executor.
- The workbench has no runtime code and gains no executor rows; its patch ↔ dependencies bijection stays intact.
- New workspace packages are `devDependencies` of `dsh-invest` (esbuild bundles them into `lib/`), so the published manifest gains no **workspace** runtime dependency and `files` stays unchanged. The one real runtime dependency is `@deepseek-ai/dsh-util-time@0.2.2-rc.3`, because the clock bundle keeps `@deepseek-ai/*` external; it must be added to `dependencies` (not `devDependencies`). This plan adds `dsh-invest-executor-clock` and `dsh-invest-executor-loop` (Task 3) and `dsh-invest-executor-session-persistence-jsonl` (Task 4) on top of Task 1's eleven.
- Package is `private: true`; cross-package imports use `workspace:*` and package names. `.ts` extensions and `import type` are mandatory.
- Do not commit; run only your own tests (`pnpm --filter dsh-invest exec vitest run <path>`), never the full suite. Run `pnpm install` from the repo root after each manifest change.

## Review Focus

- A provider that only implements `ExecutionFacet.create()` still produces a working executor: `submit` queues, `pumpOne` places, and `venue/*` events land on the session writer.
- A pending item restored from the projection must be claimable by its own executor and pumped exactly once; a settled projection row must not come back.
- `compose.inbox()` must show compose-owned and executor-owned restored rows in one list with `owner`/`target` intact; a later pump settles the executor row and leaves no ghost.
- `trading.place` throwing becomes an `unknown` receipt with a redacted message (a `venue/result`, not a thrown executor fault), never a host crash and never a leaked credential.
- `dsh-invest` must not import a provider package; registration remains service-based (`ctx.invest` / `executorSink`).
- `submit` still goes Compose → addressed inbox → loop → `pumpOne`; the adapter never bypasses the inbox and the runtime never calls `pumpOne`.
- A released session must not keep ticking: `release` stops the loop (which stops the clock); a leaked timer that keeps writing to a closed handle is a P0.
- Re-opening a persisted session must add exactly one catch-up tick, not one per missed interval; a bar arriving while a turn runs must not open a second turn (the clock coalesces).
- A tick with no bar must still close its turn (`heartbeat`), and a bar must be inside the loop's `BarInbox` before the tick it requests is delivered.
- An `authorize` returning `ask` must leave the item claimed, write no `action/result`, and let the next turn retry the same claimed item — never a hot loop.
- `clock/tick` must not carry a `tickSeq` and the clock must not own an `append`; `tickSeq` lives only in `turn/start.trigger`.
- The workbench must not add a second copy of `dsh-invest` or an executor row.

---

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `packages/dsh-invest/package.json` | add workspace `devDependencies` for the new packages (build-time only; esbuild inlines them) | — | — |
| `packages/dsh-invest/src/host/trading/executor-adapter.ts` | legacy `TradingExecutor` → `createExecutorWorker`: stable catalog, args→`OrderIntent`, receipt mapping, redaction, close | `dsh-invest-executor` (`createExecutorWorker`, contract types), `./executors.ts`, `../../shared/trading/index.ts` | `AdaptTradingExecutorInput`, `adaptTradingExecutor`, `redactMessage` |
| `packages/dsh-invest/src/host/trading/executor-host.ts` | legacy `ExecutorFactory[]` → new `ExecutorRegistry` (one registration per `pluginId/kind`), the per-session binding of writer + opened executor, skip testnet/unknown | `dsh-invest-executor` (`ExecutorRegistry`), `./executor-adapter.ts`, `./executors.ts` | `ExecutionKindRule`, `OpenedExecution`, `SessionExecutorBinding`, `ExecutionHost`, `ExecutorHostOptions`, `kindOfExecution`, `legacyFactoryOf`, `registerExecutionFactories` |
| `packages/dsh-invest/src/host/trading/executor-session-compose.ts` | fold the log once, restore pending rows by target, one serialized writer for compose + workers | `dsh-invest-executor` (`createComposeExecutor`, `restoreInboxItems`, `ExecutorRegistry`), `dsh-invest-executor-session`, `-session-projection`, `-session-format`, `./executor-host.ts` | `SessionSeed`, `sessionSeedOf`, `SessionComposeOptions`, `createSessionCompose` |
| `packages/dsh-invest/src/host/trading/executor-session-runtime.ts` | one clock + one loop per session; attach/onBar/release; injects `observation`, `series`, `authorize`/`risk`/`approval` into `LoopDeps` | `dsh-invest-executor-clock` (`createClock`), `-loop` (`createExecutorLoop`), `dsh-invest-executor` (contract), `-session`, `./executor-session-compose.ts` | `ExecutorSessionRuntimeOptions`, `ExecutorSessionRuntime`, `createExecutorSessionRuntime` |
| `packages/dsh-invest/src/host/trading/market-observation-host.ts` | `BarsDiskCache.marks` → `MarketObservationPort` (per-series quote, never throws) | `dsh-invest-executor-loop` (port types), `../feed/bars-cache.ts` | `MarketObservationHostOptions`, `createMarketObservationPort` |
| `packages/dsh-invest/src/host/trading/executor-session-service.ts` | create/open/close a session handle and drive `runtime.created/opened/release`; memoize the per-session compose | `./executor-session-runtime.ts`, `./executor-session-compose.ts`, `./executor-host.ts`, session, session-persistence | `ExecutorSessionServiceOptions`, `ExecutorSessionService`, `createExecutorSessionService` |
| `packages/dsh-invest/src/host/trading/executor-api-host.ts` | `ExecutorSessionHandle` → `ExecutorSessionSource`; adapt plan 10's route table + SSE to the host request/response | `dsh-invest-executor-session`, `dsh-invest-executor-api` | `executorSessionRecordOf`, `createExecutorSessionSource`, `ExecutorApiHostOptions`, `createExecutorRouteHandler` |
| `packages/dsh-invest/src/client/executor-session.tsx` | browser seam: inject the three stylesheets once, render `SessionShell` from props | `dsh-invest-executor-session-ui`, `-ticket`, `-action-ui` | `ExecutorSessionSurfaceProps`, `ExecutorSessionSurface` |
| `packages/dsh-invest/tests/host/trading/helpers/executor-session.ts` | shared fixtures: header, projected rows, events, handle, fake timers, legacy factory | all of the above | `EVERY_MINUTE`, `targetOf`, `event`, `projected`, `headerOf`, `handleOf`, `fakeTimers`, `flush`, `legacyFactory` |
| `packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts` | Task 1 | | |
| `packages/dsh-invest/tests/host/trading/executor-host.spec.ts` | Task 2 | | |
| `packages/dsh-invest/tests/host/trading/executor-session-compose.spec.ts` | Task 3 (seed, restore by target, single writer) | | |
| `packages/dsh-invest/tests/host/trading/executor-session-runtime.spec.ts` | Task 3 (clock/loop wiring, bar ordering, release) | | |
| `packages/dsh-invest/tests/host/trading/executor-session-pump.spec.ts` | Task 3 (`authorize` ask/allow through a real turn) | | |
| `packages/dsh-invest/tests/host/trading/market-observation-host.spec.ts` | Task 3 (port adapter) | | |
| `packages/dsh-invest/tests/host/trading/executor-api-host.spec.ts` | Task 4 | | |
| `packages/dsh-invest/tests/host/trading/executor-session-service.spec.ts` | Task 4 (create/open/close lifecycle + one compose per session) | | |
| `packages/dsh-invest/tests/client/executor-session-surface.spec.tsx` | Task 5 | | |
| `packages/dsh-invest/tests/build/executor-wiring.spec.ts` | Task 6 | | |

No file under `integrations/**` is modified by this plan. That is the point: the adapter, the clock, and the loop are host-side.

## Prerequisites this plan does not edit (reported to the plan owners)

The following four surfaces are already written; this plan codes against these names and never forks a local copy. Anything that contradicts them is reported at the end, not worked around.

From `dsh-invest-executor-session-format` (plan 01):

```ts
export type ClockSchedule =
  | { readonly kind: 'every'; readonly everyMs: number }
  | { readonly kind: 'cron'; readonly expression: string; readonly timeZone: string }
  | { readonly kind: 'rrule'; readonly rrule: string }
export interface ExecutorSessionClock { readonly schedule: ClockSchedule }
export interface ComposedExecutorRef {
  readonly executorId: string; readonly pluginId: string; readonly kind: string
  readonly mode: 'paper' | 'live'; readonly accountId: string
  readonly venue: string; readonly accountRef: string
}
export interface ExecutorSessionHeader {
  // …unchanged fields…
  readonly clock: ExecutorSessionClock
  readonly compose: { readonly executors: readonly ComposedExecutorRef[] }
}
export type ClockTickCause = 'schedule' | 'bar' | 'restart' | 'manual'
export interface ExecutorClockTick {
  readonly at: number; readonly scheduledAt: number; readonly cause: ClockTickCause
  readonly coalescedCount: number; readonly barCount: number
}
export interface ExecutorClockCoalesced {
  readonly at: number; readonly scheduledAt: number
  readonly cause: 'schedule' | 'bar'; readonly pendingCount: number
}
// 16 event groups / 52 first-class events, including clock/started|tick|coalesced|stopped.
// turn/start.trigger = { kind: 'clock', tickSeq }; the tick itself has no tickSeq.
// resolveSessionClock(undefined) -> default { kind:'every', everyMs: DEFAULT_CLOCK_EVERY_MS } (60000).
```

The header parser requires `clock`, so this plan reads `handle.header.clock.schedule` directly and owns no default.

From `dsh-invest-executor` (plan 07):

```ts
export interface Executor {
  readonly executorId: string; readonly pluginId: string; readonly kind: string
  readonly account: ExecutorAccount; readonly health?: 'ok' | 'degraded'
  actions(): readonly ActionDescriptor[]
  inbox(): readonly InboxItem[]
  claim(admission: ClaimableAdmission): readonly InboxItem[]
  submit(call: ActionCall): Promise<ExecutorReceipt>
  pumpOne(authorize?: PumpAuthorize): Promise<ExecutorReceipt | undefined>
  close(): Promise<void>
}
export interface ExecutorWorkerOptions {
  executorId: string; pluginId: string; kind: string; account: ExecutorAccount
  actions(): readonly ActionDescriptor[]
  execute(call: ActionCall): Promise<ExecutorReceipt>
  append?(event: PendingExecutorEvent): Promise<void>
  now?(): number
  restore?: readonly ProjectedInboxItem[]
}
export function createExecutorWorker(options: ExecutorWorkerOptions): Executor
export function restoreInboxItems(items: readonly ProjectedInboxItem[], owner: InboxOwner): readonly InboxItem[]
export function ownerOf(target: ActionTarget): ActionOwner
export function nextInboxItem(items: readonly InboxItem[]): InboxItem | undefined
export interface ExecutorFactory {
  readonly kind: string
  create(config: {
    executorId: string; mode: ExecutorMode; account: ExecutorAccount
    restore?: readonly ProjectedInboxItem[]
  }): Executor
}
export class ExecutorRegistry {
  register(registration: { pluginId: string; kind: string; factory: ExecutorFactory }): () => void
  create(
    executorId: string, pluginId: string, kind: string, mode: ExecutorMode,
    account: ExecutorAccount, restore?: readonly ProjectedInboxItem[],
  ): Executor
  list(): readonly string[]
  close(): Promise<void>
}
export interface ComposeExecutorOptions {
  ownActions: readonly OwnAction[]
  executors: readonly Executor[]
  append(event: PendingExecutorEvent): Promise<void>
  restore?: readonly ProjectedInboxItem[]
  now?: () => number
}
export interface ComposeExecutor {
  ownActions(): readonly ActionDescriptor[]
  actions(): readonly ActionListing[]
  executors(): readonly ExecutorSummary[]
  executorOf(target: ActionTarget): Executor | undefined
  inbox(): readonly InboxItem[]
  claim(admission: ClaimableAdmission): readonly InboxItem[]
  submit(call: ActionCall): Promise<{ actionId: string; status: 'queued' }>
  runOwn(call: ActionCall): Promise<OwnActionResult>
  recordResult(actionId: string, receipt: ExecutorReceipt, approval?: ApprovalStamp): Promise<void>
  append(event: PendingExecutorEvent): Promise<void>
  close(): Promise<void>
}
export function createComposeExecutor(options: ComposeExecutorOptions): ComposeExecutor
export function actionCallOf(item: InboxItem): ActionCall
```

From `dsh-invest-executor-clock` (plan 08-clock):

```ts
export interface ClockTimers { setTimer(run: () => void, delayMs: number): unknown; clearTimer(handle: unknown): void }
export interface ClockOptions { readonly now?: () => number; readonly timers?: ClockTimers; readonly maxTimerDelayMs?: number }
export interface ClockStartOptions { readonly catchUp?: boolean; readonly lastTickAt?: number }
export interface ClockHandlers {
  onTick(tick: ExecutorClockTick): void | Promise<void>
  onCoalesced?(event: ExecutorClockCoalesced): void | Promise<void>
}
export interface Clock {
  readonly status: 'idle' | 'running' | 'stopped'
  readonly nextAt: number | undefined
  readonly schedule: ClockSchedule | undefined
  start(schedule: ClockSchedule, handlers: ClockHandlers, options?: ClockStartOptions): void
  stop(): Promise<void>
  requestTick(cause?: 'bar' | 'manual'): void
}
export function createClock(options?: ClockOptions): Clock
```

The clock has **no** `append`, no `pause`, no `tickSeq`, and no event writing; `stop()` is idempotent and waits for the active tick; `start` defers every delivery asynchronously.

From `dsh-invest-executor-loop` (plan 08-loop):

```ts
export interface InboundBar {
  venue: string; instrument: string; timeframe: string; time: number
  open: number; high: number; low: number; close: number; volume?: number
}
export interface BarAggregate {
  key: string; venue: string; instrument: string; timeframe: string
  first: number; last: number; high: number; low: number
  count: number; volume: number; fromTime: number; toTime: number
}
export interface MarketSeries { venue: string; instrument: string; timeframe: string }
export interface MarketQuote extends MarketSeries { at: number; last: number; changePct?: number }
export interface MarketObservationPort {
  observe(series: readonly MarketSeries[]): Promise<readonly MarketQuote[]> | readonly MarketQuote[]
}
export interface LoopDeps {
  compose: ComposeExecutor; clock: Clock
  observation?: MarketObservationPort
  series?: () => readonly MarketSeries[]
  now?: () => number
  authorize?: PumpAuthorize
  risk?: RiskGate
  approval?: ApprovalGate
}
export interface LoopStartOptions { readonly catchUp?: boolean; readonly lastTickAt?: number; readonly tickSeq?: number }
export interface ExecutorLoop {
  readonly status: LoopStatus
  start(schedule: ClockSchedule, options?: LoopStartOptions): void
  onBar(bar: InboundBar): boolean
  inbox(): readonly BarAggregate[]
  stop(reason?: string): Promise<void>
}
export function createExecutorLoop(deps: LoopDeps): ExecutorLoop
```

The loop owns the `BarInbox`; `onBar` buffers then `clock.requestTick('bar')`; `start` starts the clock and writes `clock/started`; `stop` stops the clock and writes `clock/stopped`.

From `dsh-invest-executor-session` / `-session-projection` (plans 04/05):

```ts
export interface ExecutorSessionHandle {
  readonly id: string; readonly header: ExecutorSessionHeader; readonly lastSeq: number
  append(events: readonly ExecutorEvent[]): Promise<void>
  events(options?: { fromSeq?: number }): AsyncIterable<ExecutorEvent>
  flush(): Promise<void>; close(): Promise<void>
}
export function createExecutorSession(options: { header: ExecutorSessionHeader; persistence: ExecutorSessionPersistence }): Promise<ExecutorSessionHandle>
export function openExecutorSession(options: { executorSessionId: string; persistence: ExecutorSessionPersistence }): Promise<ExecutorSessionHandle>
export function projectExecutorSession(events: readonly ExecutorEvent[]): ExecutorSessionSnapshot
// ExecutorSessionSnapshot.inbox rows are `pending | settled`; `clock.lastTickAt` is `number | null`.
```

### Host seams this plan adds (not in 07/08/clock)

| Seam | Why it exists |
|---|---|
| `SessionExecutorBinding` + `ExecutionHost.bind` | Plan 07's `ExecutorFactory.create(config)` has **no** `append` field and no session id, so a provider-created worker cannot reach the session writer. The host binds `{ append, executorSessionId, opened }` per `executorId` before `registry.create`, and the registered factory passes it into `createExecutorWorker`. `bind` returns an unbind called immediately after `create`. |
| `OpenedExecution` + `openExecution(entry)` | The legacy `TradingExecutor` and its `TradingAccount` are resolved per session (accounts are an async store), while `ExecutorFactory.create` is synchronous. The host pre-resolves both and carries them on the binding. |
| `series(handle)` on the runtime | The v1 header carries no market-series list; the host injects the session's subscriptions into `LoopDeps.series`. Default is `[]`, so an empty tick still writes an observation step and closes the turn. |
| `sessionSeedOf(handle)` | One fold per attach yields the pending rows for restore, the clock's `lastTickAt`, and the last `tickSeq` — so compose and clock state come from the same read. |

**Known cross-plan gaps (reported, not fixed here):** a shared `ExecutorRegistry` keeps every created `executorId` in its instance map after `executor.close()`, so re-opening a session *in the same registry* trips `duplicate`; the service therefore expects a fresh registry per host lifetime (a host restart) to re-open a closed session. And `ExecutorHostOptions.factories` is a snapshot, so a provider registered after the first session needs the sink to re-register (the legacy lazy registry is not mirrored). Both are called out again at the end of this plan.

---

### Task 1: Worker-backed legacy `TradingExecutor` → `Executor` adapter

**Files:**
- Create: `packages/dsh-invest/src/host/trading/executor-adapter.ts`
- Modify: `packages/dsh-invest/package.json` (`devDependencies` += `dsh-invest-executor: workspace:*`, `dsh-invest-executor-api: workspace:*`, `dsh-invest-executor-session: workspace:*`, `dsh-invest-executor-session-format: workspace:*`, `dsh-invest-executor-session-persistence: workspace:*`, `dsh-invest-executor-session-projection: workspace:*`, `dsh-invest-executor-session-title: workspace:*`, `dsh-invest-executor-bridge: workspace:*`, `dsh-invest-executor-ticket: workspace:*`, `dsh-invest-executor-action-ui: workspace:*`, `dsh-invest-executor-session-ui: workspace:*`)
- Test: `packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts`

**Interfaces:**
- Consumes (values): `createExecutorWorker` from `dsh-invest-executor`. (Types:) `ActionCall`, `ActionDescriptor`, `Executor`, `ExecutorAccount`, `ExecutorReceipt`, `PendingExecutorEvent`, `PumpAuthorize`; `InboxItem as ProjectedInboxItem` from `dsh-invest-executor-session-projection`; `OrderIntent`, `TradingAccount` from `../../shared/trading/index.ts`; `TradingExecutor` from `./executors.ts`.
- Produces:

```ts
import type {
  ActionCall, ActionDescriptor, Executor, ExecutorAccount, ExecutorReceipt,
  PendingExecutorEvent, PumpAuthorize,
} from 'dsh-invest-executor'
import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection'
import type { OrderIntent, TradingAccount } from '../../shared/trading/index.ts'
import type { TradingExecutor } from './executors.ts'

export interface AdaptTradingExecutorInput {
  readonly executorId: string
  /** 旧执行器的 clientOrderId 前缀来源（session compose 提供）。 */
  readonly executorSessionId: string
  readonly pluginId: string
  readonly kind: string
  readonly mode: 'paper' | 'live'
  readonly account: ExecutorAccount
  readonly tradingAccount: TradingAccount
  readonly trading: TradingExecutor
  /** 会话的唯一串行 writer；worker 的 venue/* 走它。 */
  readonly append?: (event: PendingExecutorEvent) => Promise<void>
  readonly restore?: readonly ProjectedInboxItem[]
  /** 行情面 symbol → 交易面 instrumentId；缺省用 symbol 原样（provider 的映射由 host 注入）。 */
  readonly instrumentIdOf?: (symbol: string) => string
  readonly now?: () => number
  readonly onClose?: () => void
}
export function adaptTradingExecutor(input: AdaptTradingExecutorInput): Executor
export function redactMessage(message: string): string
```

Adapter contract:
- Built on `createExecutorWorker`; `actions()` is computed once and the same frozen array is returned every call. `order.place` always; `order.cancel` **only** when `typeof input.trading.cancel === 'function'` (`owner: 'executor'`, `riskClass: 'write'`). No `order.*` action is invented for a capability the executor lacks.
- `submit` is the worker's **queue-only** submit: target (`foreign-target`), name (`unknown-action`), admission (`bad-admission`), duplicate `actionId` (`duplicate`) are validated before insertion, and `trading.place` is never called. The caller gets `{ requestId: 'queued:<actionId>', status:'queued' }`.
- `pumpOne(authorize?)` is the only path that calls the venue. The worker claims one admissible item, calls `authorize`, then (only on `allow`) calls `execute`; it writes `venue/call` and `venue/result` through `append` (a thrown `execute` becomes `venue/error`, but this adapter catches venue faults itself, so a provider fault surfaces as a `venue/result` plus an `unknown` receipt). `deny` settles a rejected receipt with `data:{ code:'authorize-denied', reason }`; `ask` returns `status:'pending'` with `data:{ code:'awaiting-approval', pendingInteraction }` and leaves the item claimed.
- `execute(call)` (`order.place`) maps args → `OrderIntent`:
  - `instrument` (string, required) → `instrumentId` via `instrumentIdOf` (default identity);
  - `side` (`buy|sell`), `type` (`market|limit`), `qty` (positive decimal string), `price` (required and positive for limit), optional `stopPrice`, `reduceOnly`, `leverage`, `basis`, `clientOrderId`;
  - `clientOrderId` default `${executorSessionId}-${call.actionId}`; `accountId` = `tradingAccount.id`; `basis` = `args.basis ?? call.rationale ?? 'executor session action'`;
  - market orders use `referencePrice: Number(args.referencePrice ?? args.price ?? 0)` and must not carry `limitPrice`;
  - an invalid arg shape returns `{ requestId: call.actionId, status:'rejected', data:{ code:'bad-args', message } }` **without** calling `trading.place`.
- Receipt mapping: `RestingOrder` (`resting === true`) → `accepted`; any other non-null return → `filled`; `null`/`undefined` → `unknown`; a thrown venue error is caught here and becomes `unknown` with `data:{ code:'venue-error', message: redactMessage(...) }` — the worker does not turn it into a `failure` receipt, so the loop records an `unknown` result instead of an executor fault.
- `order.cancel` maps `{ clientOrderId }` → `trading.cancel(tradingAccount, clientOrderId)`; `true` → `accepted` + `data:{ cancelled: true }`, `false` → `rejected`, a non-string id → `bad-args`.
- `close()` is idempotent, closes the worker once, and calls `onClose` at most once.
- `mode` is `paper|live`; a `testnet` value (possible from an old factory) throws `unsupported-mode` at construction.
- `restore` is forwarded to the worker unchanged; the worker filters it by target, so the adapter needs no second filter.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it, vi } from 'vitest'
import { adaptTradingExecutor, redactMessage } from '../../../src/host/trading/executor-adapter.ts'
import type { ActionCall, PendingExecutorEvent } from 'dsh-invest-executor'
import type { TradingAccount } from '../../../src/shared/trading/index.ts'
import type { TradingExecutor } from '../../../src/host/trading/executors.ts'

const account: TradingAccount = {
  id: 'acc-1', label: 'Paper', executorId: 'paper:binance:usdm', mode: 'paper',
  defaultRiskRuleId: 'full-access', createdAt: 0, updatedAt: 0,
}
const executorAccount = { accountId: 'acc-1', mode: 'paper' as const, venue: 'binance', accountRef: 'vault:binance-paper' }
const TARGET = { kind: 'executor' as const, executorId: 'paper:binance:usdm', accountId: 'acc-1' }

function legacy(overrides: Partial<TradingExecutor> = {}): TradingExecutor {
  return { id: 'paper:binance:usdm', modes: ['paper'], place: async () => ({ orderId: 'o-1' }), ...overrides } as TradingExecutor
}
function call(name: string, args: unknown, target = TARGET): ActionCall {
  return { actionId: 'act-1', name, actor: 'human', admission: 'next-step', target, args }
}
function adapt(trading: TradingExecutor, options: { mode?: 'paper' | 'live'; append?: (event: PendingExecutorEvent) => Promise<void>; onClose?: () => void } = {}) {
  return adaptTradingExecutor({
    executorId: 'paper:binance:usdm', executorSessionId: 'es_1', pluginId: 'binance', kind: 'perp',
    mode: options.mode ?? 'paper', account: executorAccount, tradingAccount: account, trading,
    ...(options.append === undefined ? {} : { append: options.append }),
    ...(options.onClose === undefined ? {} : { onClose: options.onClose }),
    now: () => 1,
  })
}

it('synthesizes one stable catalog and only invents cancel when the executor supports it', () => {
  const bare = adapt(legacy())
  expect(bare.actions().map((a: { name: string }) => a.name)).toEqual(['order.place'])
  expect(bare.actions()).toBe(bare.actions())
  const withCancel = adapt(legacy({ cancel: async () => true }))
  expect(withCancel.actions().map((a) => a.name)).toEqual(['order.place', 'order.cancel'])
})

it('queues a submit without placing and executes only on pumpOne', async () => {
  const place = vi.fn(async () => ({ orderId: 'o-1' }))
  const executor = adapt(legacy({ place }))
  await expect(executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' })))
    .resolves.toMatchObject({ status: 'queued' })
  expect(place).not.toHaveBeenCalled()
  expect(executor.inbox().map((item) => item.actionId)).toEqual(['act-1'])

  await expect(executor.pumpOne()).resolves.toMatchObject({ actionId: 'act-1', status: 'filled' })
  expect(place).toHaveBeenCalledOnce()
  expect(executor.inbox()).toEqual([])
})

it('maps a limit place to OrderIntent and a resting return to accepted', async () => {
  const placed: Array<{ intent: unknown; account: unknown }> = []
  const executor = adapt(legacy({
    place: async (intent, tradingAccount) => {
      placed.push({ intent, account: tradingAccount })
      return { resting: true, clientOrderId: 'c-1' }
    },
  }))
  await executor.submit(call('order.place', {
    instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', basis: '手动补仓',
  }))
  await expect(executor.pumpOne()).resolves.toMatchObject({ status: 'accepted' })
  expect(placed[0]!.intent).toMatchObject({
    clientOrderId: 'es_1-act-1', executorSessionId: 'es_1', accountId: 'acc-1', instrumentId: 'BTCUSDT',
    side: 'buy', type: 'limit', limitPrice: 68420, qty: 0.05, basis: '手动补仓',
  })
  expect(placed[0]!.account).toBe(account)
})

it('never places a bad arg or a price-less limit and rejects a foreign target at submit', async () => {
  const place = vi.fn()
  const executor = adapt(legacy({ place }))
  await executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1' }))
  await expect(executor.pumpOne()).resolves.toMatchObject({ status: 'rejected', data: { code: 'bad-args' } })

  await expect(executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1', price: '1' }, { kind: 'executor', executorId: 'other', accountId: 'acc-1' })))
    .rejects.toMatchObject({ code: 'foreign-target' })
  expect(place).not.toHaveBeenCalled()
})

it('maps a market price to referencePrice and never leaks a credential on throw', async () => {
  let intent: Record<string, unknown> | undefined
  const ok = adapt(legacy({ place: async (value) => { intent = value as Record<string, unknown>; return { orderId: 'o-2' } } }))
  await ok.submit(call('order.place', { instrument: 'BTCUSDT', side: 'sell', type: 'market', qty: '0.05', price: '68420' }))
  await expect(ok.pumpOne()).resolves.toMatchObject({ status: 'filled' })
  expect(intent).toMatchObject({ type: 'market', referencePrice: 68420 })
  expect(intent).not.toHaveProperty('limitPrice')

  const failing = adapt(legacy({ place: async () => { throw new Error('place failed apiKey=SECRET') } }))
  await failing.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '1' }))
  const receipt = await failing.pumpOne()
  expect(receipt).toMatchObject({ status: 'unknown', data: { code: 'venue-error' } })
  expect(JSON.stringify(receipt)).not.toContain('SECRET')
  expect(redactMessage('apiKey=SECRET token:abc')).not.toContain('SECRET')
})

it('stops before the venue when authorize denies or asks', async () => {
  const place = vi.fn()
  const executor = adapt(legacy({ place }))
  await executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1', price: '1' }))
  await expect(executor.pumpOne(() => ({ outcome: 'ask', request: { policy: 'human-approval', deadline: 1_000, summary: 'order.place BTCUSDT' } })))
    .resolves.toMatchObject({ status: 'pending', data: { code: 'awaiting-approval' } })
  expect(place).not.toHaveBeenCalled()
  expect(executor.inbox().map((item) => item.status)).toEqual(['claimed'])

  await expect(executor.pumpOne(() => ({ outcome: 'deny', reason: 'limit' })))
    .resolves.toMatchObject({ status: 'rejected', data: { code: 'authorize-denied', reason: 'limit' } })
  expect(place).not.toHaveBeenCalled()
})

it('writes venue events through the injected writer only when pumped', async () => {
  const appended: PendingExecutorEvent[] = []
  const executor = adapt(legacy(), { append: async (event) => { appended.push(event) } })
  await executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1', price: '1' }))
  expect(appended).toEqual([])
  await executor.pumpOne()
  expect(appended.map((event) => event.type)).toEqual(['venue/call', 'venue/result'])
  expect(appended[0]?.data).toMatchObject({ requestId: 'req-paper:binance:usdm-act-1', executorId: 'paper:binance:usdm', accountId: 'acc-1', mode: 'paper', actionId: 'act-1' })
})

it('rejects testnet and closes once', async () => {
  expect(() => adapt(legacy(), { mode: 'testnet' as never })).toThrow('unsupported-mode')
  const onClose = vi.fn()
  const executor = adapt(legacy(), { onClose })
  await executor.close(); await executor.close()
  expect(onClose).toHaveBeenCalledOnce()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-adapter.spec.ts`
Expected: FAIL — `executor-adapter.ts` does not exist and the workspace dependency is absent.

- [ ] **Step 3: Add the build-time dependencies and implement the adapter**

`package.json`: add the eleven `workspace:*` entries under `devDependencies`. They are bundled by `scripts/build.mjs` (`bundle: true`, external only `@deepseek-ai/*`/`ws`), so `files`/publish output do not change. Add `"@deepseek-ai/dsh-util-time": "0.2.2-rc.3"` under `dependencies` — the clock imports it and `@deepseek-ai/*` stays external, so this is a real runtime edge, not a bundle row. Run `pnpm install` so the isolated linker creates the symlinks; do **not** add the workspace packages to `peerDependencies` or `dependencies`.

Implement `createExecutorWorker`-backed exactly as listed. Build the catalog once:

```ts
const actions: readonly ActionDescriptor[] = Object.freeze([
  { name: 'order.place', owner: 'executor', inputSchema: {}, riskClass: 'write' },
  ...(typeof input.trading.cancel === 'function'
    ? [{ name: 'order.cancel', owner: 'executor' as const, inputSchema: {}, riskClass: 'write' as const }]
    : []),
])
const worker = createExecutorWorker({
  executorId: input.executorId, pluginId: input.pluginId, kind: input.kind, account: input.account,
  actions: () => actions, restore: input.restore, ...(input.now === undefined ? {} : { now: input.now }),
  ...(input.append === undefined ? {} : { append: input.append }),
  execute: (call) => execute(call),
})
```

Return an explicit delegating object (`actions`, `inbox`, `claim`, `submit`, `pumpOne`, `close`) rather than spreading the worker, so no closure is lost. Import core types with `import type` only. Do not import any `dsh-invest-executor-*` client package here.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-adapter.spec.ts`
Expected: PASS (8 tests).

- [ ] **Step 5: Typecheck the host half**

Run: `pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/src/host/trading/executor-adapter.ts packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts packages/dsh-invest/package.json pnpm-lock.yaml
git commit -m "feat(invest): adapt existing trading executors to the worker contract"
```

---

### Task 2: Register legacy factories into the executor registry and bind the session writer

**Files:**
- Create: `packages/dsh-invest/src/host/trading/executor-host.ts`
- Test: `packages/dsh-invest/tests/host/trading/executor-host.spec.ts`

**Interfaces:**
- Consumes: `ExecutorRegistry`, `PendingExecutorEvent` from `dsh-invest-executor`; `adaptTradingExecutor` from `./executor-adapter.ts`; legacy `ExecutorFactory`, `ExecutionMode`, `TradingAccount`, `TradingExecutor` from `./executors.ts`.
- Produces:

```ts
import type { ExecutorRegistry, PendingExecutorEvent } from 'dsh-invest-executor'
import type { ExecutionMode, TradingAccount } from '../../shared/trading/index.ts'
import type { ExecutorFactory as LegacyExecutorFactory, TradingExecutor } from './executors.ts'

export interface ExecutionKindRule {
  readonly pluginId: string
  /** 旧 executor id 的末段（`paper:binance:usdm` → `usdm`）；省略表示只按 pluginId 匹配。 */
  readonly marketType?: string
  readonly kind: string
}

export interface OpenedExecution {
  readonly trading: TradingExecutor
  readonly tradingAccount: TradingAccount
}

/** 本会话给一个 executorId 的绑定：串行 writer、session id、预算好的旧执行器。 */
export interface SessionExecutorBinding {
  readonly append: (event: PendingExecutorEvent) => Promise<void>
  readonly executorSessionId: string
  readonly opened: OpenedExecution
}

export interface ExecutionHost {
  /** 必须在 `registry.create` 之前调用；返回解绑（create 返回后立刻调用即可）。 */
  bind(executorId: string, binding: SessionExecutorBinding): () => void
  /** 移除本 host 加的全部 provider 注册；幂等，不碰别人的注册。 */
  dispose(): void
}

export interface ExecutorHostOptions {
  readonly registry: ExecutorRegistry
  /** 注册时的工厂快照（由 `src/index.ts` 从工作区 registry 的 `factories()` 取）。 */
  readonly factories: readonly LegacyExecutorFactory[]
  readonly rules: readonly ExecutionKindRule[]
  readonly instrumentIdOf?: (venue: string, symbol: string) => string
  readonly onUnsupported?: (factoryId: string, reason: 'unsupported-mode' | 'unknown-kind') => void
  readonly now?: () => number
}

export function marketTypeOf(factoryId: string): string | undefined
export function kindOfExecution(factory: LegacyExecutorFactory, rules: readonly ExecutionKindRule[]): string | undefined
export function legacyFactoryOf(
  factories: readonly LegacyExecutorFactory[],
  rules: readonly ExecutionKindRule[],
  entry: { readonly pluginId: string; readonly kind: string; readonly mode: ExecutionMode },
): LegacyExecutorFactory | undefined
export function registerExecutionFactories(options: ExecutorHostOptions): ExecutionHost
```

Rules:
- `marketTypeOf('paper:binance:usdm')` is `'usdm'` (the id's last segment); `kindOfExecution` matches `pluginId` (`factory.venue ?? factory.id.split(':')[1]`) and, when the rule has `marketType`, `marketTypeOf(factory.id)`. Two matching rules for the same `(pluginId, marketType)` (or two wildcard rules for the same `pluginId`) throw `duplicate-kind-rule` at registration time, before any registration is applied.
- Registration is **one provider registration per `(pluginId, kind)`**, because plan 07 keys the registry by `${pluginId}/${kind}` and a provider can ship both a paper and a live legacy factory for the same venue/market. Group with `kindOfExecution`, collect all groups first, then register.
- `factory.mode === 'testnet'`, a missing mode, or an id whose first segment is `testnet` → skipped with `onUnsupported(id, 'unsupported-mode')`; no rule → skipped with `'unknown-kind'`. No throw: a market-only or legacy package must not break the host.
- The registered factory's `create({ executorId, mode, account, restore })` reads `bindings.get(executorId)`; when absent it throws `Error('unbound-executor: <executorId> is not bound to a session writer')`. Otherwise it calls `adaptTradingExecutor` with `append: binding.append`, `executorSessionId: binding.executorSessionId`, `trading`/`tradingAccount` from `binding.opened`, the registry-provided `account`/`mode`, and `restore` untouched.
- `bind` keys by `executorId`; a second bind for the same id is `duplicate` (throw `Error('duplicate-binding: <executorId>')`); the returned unbind removes only the identical binding and is idempotent.
- `legacyFactoryOf` is the shared matcher for `openExecution` (Task 4): it keeps factories whose `kindOfExecution` equals `entry.kind` and whose mode (`factory.mode ?? factory.id.split(':')[0]`) equals `entry.mode`. It never infers a market from `TradingExecutor.market`.
- `dispose()` removes every registration it added, exactly once, and never a registration someone else made.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it, vi } from 'vitest'
import { ExecutorRegistry } from 'dsh-invest-executor'
import type { PendingExecutorEvent } from 'dsh-invest-executor'
import { kindOfExecution, legacyFactoryOf, registerExecutionFactories } from '../../../src/host/trading/executor-host.ts'
import type { TradingAccount } from '../../../src/shared/trading/index.ts'
import type { ExecutorFactory, TradingExecutor } from '../../../src/host/trading/executors.ts'

const account: TradingAccount = {
  id: 'acc-1', label: 'Paper', executorId: 'paper:binance:usdm', mode: 'paper',
  defaultRiskRuleId: 'full-access', createdAt: 0, updatedAt: 0,
}
const rules = [
  { pluginId: 'binance', marketType: 'usdm', kind: 'perp' },
  { pluginId: 'binance', marketType: 'spot', kind: 'spot' },
  { pluginId: 'longbridge', marketType: 'stock', kind: 'hk' },
]

function legacyFactory(id: string): ExecutorFactory {
  const trading = { id, modes: [id.split(':')[0] as 'paper'], place: async () => ({ orderId: 'o-1' }) } as TradingExecutor
  return { id, venue: id.split(':')[1], mode: id.split(':')[0] as 'paper', create: () => trading }
}

it('matches kinds by plugin and market segment only', () => {
  expect(kindOfExecution(legacyFactory('paper:binance:usdm'), rules)).toBe('perp')
  expect(kindOfExecution(legacyFactory('live:binance:spot'), rules)).toBe('spot')
  expect(kindOfExecution(legacyFactory('paper:mystery:thing'), rules)).toBeUndefined()
  expect(() => registerExecutionFactories({
    registry: new ExecutorRegistry(), factories: [], rules: [...rules, { pluginId: 'binance', marketType: 'usdm', kind: 'spot' }],
  })).toThrow('duplicate-kind-rule')
})

it('registers one kind per plugin/kind and reports testnet and unknown factories', () => {
  const registry = new ExecutorRegistry()
  const unsupported: string[] = []
  const host = registerExecutionFactories({
    registry,
    factories: [
      legacyFactory('paper:binance:usdm'),
      legacyFactory('live:binance:usdm'),
      legacyFactory('paper:binance:spot'),
      legacyFactory('testnet:binance:usdm'),
      legacyFactory('paper:mystery:thing'),
    ],
    rules,
    onUnsupported: (id, reason) => unsupported.push(`${id}:${reason}`),
  })
  expect(registry.list().sort()).toEqual(['binance/perp', 'binance/spot'])
  expect(unsupported).toEqual(['testnet:binance:usdm:unsupported-mode', 'paper:mystery:thing:unknown-kind'])
  expect(legacyFactoryOf([legacyFactory('paper:binance:usdm'), legacyFactory('live:binance:usdm')], rules, { pluginId: 'binance', kind: 'perp', mode: 'live' })?.id)
    .toBe('live:binance:usdm')
  host.dispose()
  expect(registry.list()).toEqual([])
})

it('creates a worker-backed executor only after the session writer is bound', async () => {
  const registry = new ExecutorRegistry()
  const place = vi.fn(async () => ({ orderId: 'o-9' }))
  const written: PendingExecutorEvent[] = []
  const host = registerExecutionFactories({ registry, factories: [legacyFactory('paper:binance:usdm')], rules })
  host.bind('paper:binance:usdm', {
    append: async (event) => { written.push(event) },
    executorSessionId: 'es_1',
    opened: { trading: { id: 'paper:binance:usdm', modes: ['paper'], place } as unknown as TradingExecutor, tradingAccount: account },
  })
  const executor = registry.create('paper:binance:usdm', 'binance', 'perp', 'paper', {
    accountId: 'acc-1', mode: 'paper', venue: 'binance', accountRef: 'vault:binance-paper',
  })
  await executor.submit({
    actionId: 'act-1', name: 'order.place', actor: 'human', admission: 'next-step',
    target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'acc-1' },
    args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' },
  })
  expect(place).not.toHaveBeenCalled()
  await expect(executor.pumpOne()).resolves.toMatchObject({ status: 'filled' })
  expect(place).toHaveBeenCalledOnce()
  expect(written.map((event) => event.type)).toEqual(['venue/call', 'venue/result'])

  expect(() => registry.create('e2', 'binance', 'perp', 'paper', { accountId: 'acc-2', mode: 'paper', venue: 'binance', accountRef: 'vault:acc-2' }))
    .toThrow('unbound-executor')
  host.dispose()
})

it('unbinds idempotently and refuses a duplicate binding', () => {
  const host = registerExecutionFactories({ registry: new ExecutorRegistry(), factories: [], rules })
  const binding = { append: async () => {}, executorSessionId: 'es_1', opened: { trading: legacyFactory('paper:binance:usdm').create({} as never), tradingAccount: account } }
  const unbind = host.bind('e1', binding)
  expect(() => host.bind('e1', binding)).toThrow('duplicate-binding')
  unbind(); unbind()
  expect(() => host.bind('e1', binding)).not.toThrow()
  host.dispose()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-host.spec.ts`
Expected: FAIL — `executor-host.ts` does not exist.

- [ ] **Step 3: Implement the registration and the binding**

Collect groups first (`kindOfExecution` → `Map<`${pluginId}/${kind}`, { pluginId, kind, factories[] }>`), validate the rule table before touching the registry, then register one factory per group. Keep `const bindings = new Map<string, SessionExecutorBinding>()` and `const disposers: Array<() => void> = []`.

`create` must not resolve a legacy factory itself: the `SessionExecutorBinding.opened` already carries the resolved `trading`/`tradingAccount` for *this* executorId (resolved by the service through `legacyFactoryOf`), which is what makes `create` synchronous while account lookup is not. Validate the identity from the legacy id — `<mode>:<venue>:<marketType>` — against the group's `(pluginId, marketType)` with the same rule table, and throw `bad-factory: <executorId> opened <id> for <pluginId>/<kind>` on a mismatch, so a mis-wired binding is loud instead of executing the wrong venue.

Do not import a provider package; the factories come in as data.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-host.spec.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/executor-host.ts packages/dsh-invest/tests/host/trading/executor-host.spec.ts
git commit -m "feat(invest): register executor facets and bind the session writer"
```

---

### Task 3: One clock, one loop, and one compose per session

**Files:**
- Create: `packages/dsh-invest/src/host/trading/executor-session-compose.ts`
- Create: `packages/dsh-invest/src/host/trading/executor-session-runtime.ts`
- Create: `packages/dsh-invest/src/host/trading/market-observation-host.ts`
- Create: `packages/dsh-invest/tests/host/trading/helpers/executor-session.ts`
- Create: `packages/dsh-invest/tests/host/trading/executor-session-compose.spec.ts`
- Create: `packages/dsh-invest/tests/host/trading/executor-session-runtime.spec.ts`
- Create: `packages/dsh-invest/tests/host/trading/executor-session-pump.spec.ts`
- Create: `packages/dsh-invest/tests/host/trading/market-observation-host.spec.ts`
- Modify: `packages/dsh-invest/package.json` (`devDependencies` += `dsh-invest-executor-clock: workspace:*`, `dsh-invest-executor-loop: workspace:*`)

**Interfaces:**
- Consumes: `createComposeExecutor`, `restoreInboxItems`, `ExecutorRegistry`, `ComposeExecutor`, `PendingExecutorEvent`, `PumpAuthorize` from `dsh-invest-executor`; `createClock`, `Clock`, `ClockTimers`, `ClockSchedule` from `dsh-invest-executor-clock`; `createExecutorLoop`, `ExecutorLoop`, `InboundBar`, `LoopDeps`, `MarketObservationPort`, `MarketQuote`, `MarketSeries`, `RiskGate`, `ApprovalGate` from `dsh-invest-executor-loop`; `ExecutorSessionHandle` from `dsh-invest-executor-session`; `projectExecutorSession` from `dsh-invest-executor-session-projection`; `ComposedExecutorRef`, `ExecutorEvent`, `ExecutorSessionHeader` from `dsh-invest-executor-session-format`; `ExecutionHost`, `SessionExecutorBinding`, `OpenedExecution` from `./executor-host.ts`; `CacheMark` from `../feed/bars-cache.ts`.
- Produces:

```ts
// executor-session-compose.ts
import type { ComposeExecutor, ExecutorRegistry, PendingExecutorEvent } from 'dsh-invest-executor'
import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection'
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session'
import type { ComposedExecutorRef } from 'dsh-invest-executor-session-format'
import type { OpenedExecution, SessionExecutorBinding } from './executor-host.ts'

export interface SessionSeed {
  /** projection 的 pending `action/call` 行；compose 与 executor 共一份，按 target 分发。 */
  readonly pending: readonly ProjectedInboxItem[]
  /** 计划 05 的 clock fold：最后一条 `clock/tick.at`；没有 tick 时 undefined。 */
  readonly lastTickAt: number | undefined
  /** 最后一条 `turn/start.trigger.tickSeq`；新会话 0。 */
  readonly tickSeq: number
}
export function sessionSeedOf(handle: ExecutorSessionHandle): Promise<SessionSeed>

export interface SessionComposeOptions {
  readonly registry: ExecutorRegistry
  readonly handle: ExecutorSessionHandle
  /** 每个 header executor 的旧执行器与账户（host 预算好；accounts 是异步存储）。 */
  openExecution(entry: ComposedExecutorRef): OpenedExecution | Promise<OpenedExecution>
  readonly restore?: readonly ProjectedInboxItem[]
  /** `ExecutionHost.bind`；在 registry.create 之前绑定、之后解绑。 */
  readonly bind?: (executorId: string, binding: SessionExecutorBinding) => () => void
  readonly now?: () => number
}
export function createSessionCompose(options: SessionComposeOptions): Promise<ComposeExecutor>

// executor-session-runtime.ts
import type { ComposeExecutor } from 'dsh-invest-executor'
import type { Clock, ClockTimers } from 'dsh-invest-executor-clock'
import type { ApprovalGate, ExecutorLoop, InboundBar, LoopDeps, MarketObservationPort, MarketSeries, RiskGate } from 'dsh-invest-executor-loop'
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session'
import type { PumpAuthorize } from 'dsh-invest-executor'
import type { SessionSeed } from './executor-session-compose.ts'

export interface ExecutorSessionRuntimeOptions {
  /** 每会话一份 compose；运行时折一次日志，把 seed 交给它（restore 与 clock 状态来自同一次读）。 */
  readonly composeOf: (handle: ExecutorSessionHandle, seed: SessionSeed) => ComposeExecutor | Promise<ComposeExecutor>
  readonly market: MarketObservationPort
  /** v1 header 不带行情序列；由 host 注入本会话订阅；缺省 `[]`。 */
  readonly series?: (handle: ExecutorSessionHandle) => readonly MarketSeries[]
  readonly authorize?: PumpAuthorize
  readonly risk?: RiskGate
  readonly approval?: ApprovalGate
  readonly now?: () => number
  readonly timers?: ClockTimers
  /** attach 阶段（composeOf / loop.start）失败时报告；tick 失败由 loop 写 error/error，不到这里。 */
  readonly onError?: (executorSessionId: string, error: unknown) => void
  /** 默认 `createExecutorLoop`；只换装配，不换生命周期。 */
  readonly createLoop?: (deps: LoopDeps) => ExecutorLoop
}
export interface ExecutorSessionRuntime {
  /** 新会话：`catchUp: false`。 */
  created(handle: ExecutorSessionHandle): Promise<void>
  /** 重开会话：`catchUp: true`（计划 08 的 clock 只补一个 `cause:'restart'`）。 */
  opened(handle: ExecutorSessionHandle): Promise<void>
  /** 一根收盘 bar：交给 loop（它聚合进 BarInbox 并 requestTick('bar')）；未知 id 返回 false。 */
  onBar(executorSessionId: string, bar: InboundBar): boolean
  /** 只停 loop（loop 会停 clock 并写 clock/stopped）；幂等。 */
  release(executorSessionId: string): Promise<void>
  readonly size: number
  clockOf(executorSessionId: string): Clock | undefined
  loopOf(executorSessionId: string): ExecutorLoop | undefined
}
export function createExecutorSessionRuntime(options: ExecutorSessionRuntimeOptions): ExecutorSessionRuntime

// market-observation-host.ts
import type { MarketObservationPort } from 'dsh-invest-executor-loop'
import type { CacheMark } from '../feed/bars-cache.ts'

export interface MarketObservationHostOptions {
  /** 一个标的的收盘价采样，按时间升序；`BarsDiskCache.marks` 就是这一层。 */
  readonly marks: (instrument: string) => Promise<readonly CacheMark[]>
}
export function createMarketObservationPort(options: MarketObservationHostOptions): MarketObservationPort
```

Rules:
- `sessionSeedOf` folds `handle.events()` **once** with `projectExecutorSession`; `pending` keeps only `status === 'pending'` rows, `lastTickAt = snapshot.clock.lastTickAt ?? undefined`, and `tickSeq` is the max `turn/start.trigger.tickSeq` seen in the same event array (0 when absent). It never writes and never defaults a schedule.
- `createSessionCompose` allocates `let nextSeq = handle.lastSeq + 1` and chains every append on one promise: the caller sees a rejection, the chain continues. Each event becomes `{ ...event, seq: nextSeq++, time: now() }` and is written with one `handle.append([...])` call. The **same** `append` function is passed to `createComposeExecutor` and into each `bind(executorId, { append, executorSessionId: handle.id, opened })`; the unbind is called immediately after `registry.create` returns.
- Per header entry it calls `registry.create(entry.executorId, entry.pluginId, entry.kind, entry.mode, { accountId, mode, venue, accountRef }, restoreInboxItems(restore, { kind: 'executor', executorId: entry.executorId, accountId: entry.accountId }))`. Compose receives the **whole** restore array and seeds only compose-target rows itself. A settled row never reaches an inbox.
- `createExecutorSessionRuntime` keeps `entries: Map<string, { clock: Clock; loop: ExecutorLoop }>` and `attaching: Map<string, Promise<void>>`. `attach(handle, catchUp)` returns early when the id is attached, reuses an in-flight attach, otherwise folds the seed, awaits `composeOf(handle, seed)`, creates `createClock({ now, timers })`, creates the loop (`options.createLoop ?? createExecutorLoop`) with `{ compose, clock, observation: options.market, series: () => options.series?.(handle) ?? [], now, authorize?, risk?, approval? }`, stores the entry, then calls `loop.start(handle.header.clock.schedule, { catchUp, lastTickAt: seed.lastTickAt, tickSeq: seed.tickSeq })`. A throw from `composeOf`/`createLoop`/`loop.start` deletes the entry, reports through `onError`, and rethrows.
- Start order is **loop only**: the runtime never calls `clock.start` and never calls `clock.stop`. The loop starts and stops the clock. `loop.start` must run after the entry is stored so a delay-0 catch-up tick can always resolve its session.
- `onBar(id, bar)` delegates to `entry.loop.onBar(bar)`; unknown/released id returns `false` without buffering.
- `release(id)` awaits an in-flight attach (ignoring its failure), deletes the entry, and `await entry.loop.stop('session-closed')`. A second call resolves without touching anything. A tick delivered after stop must open no turn (plan 08 already guards).
- `series` is injected, not derived from the header (v1 has no market-series list); `market` never throws (the port adapter catches per series).
- `createMarketObservationPort.observe(series)` maps each requested series to its newest mark with a finite `price`: `{ ...series, at: mark.at, last: mark.price }`. An empty list, a thrown `marks`, or a non-finite price drops **that** series and leaves the rest; `observe` never throws. `changePct` is left to the loop's merge.
- The clock's public surface has no `append`; this module must not construct one.

- [ ] **Step 1: Write the failing tests**

`tests/host/trading/helpers/executor-session.ts` is created in this step:

```ts
import type { ActionCall, PendingExecutorEvent } from 'dsh-invest-executor'
import type { InboxItem as ProjectedInboxItem } from 'dsh-invest-executor-session-projection'
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session'
import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format'
import type { ClockTimers } from 'dsh-invest-executor-clock'
import type { ExecutorFactory, TradingExecutor } from '../../../../src/host/trading/executors.ts'
import type { TradingAccount } from '../../../../src/shared/trading/index.ts'

export const EVERY_MINUTE = { kind: 'every', everyMs: 60_000 } as const
export const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
export const targetOf = (executorId: string, accountId: string) => ({ kind: 'executor' as const, executorId, accountId })

export function event(seq: number, type: string, data: unknown): ExecutorEvent {
  return { seq, time: seq, type, data } as ExecutorEvent
}
export function projected(actionId: string, target: ActionCall['target'], overrides: Partial<ProjectedInboxItem> = {}): ProjectedInboxItem {
  return { actionId, name: 'order.place', target, actor: 'human', admission: 'next-step', args: {}, status: 'pending', seq: 1, time: 1, ...overrides } as ProjectedInboxItem
}
export function headerOf(executors = [{ executorId: 'paper:binance:usdm', accountId: 'a1' }]): ExecutorSessionHeader {
  return {
    type: 'executor-session', version: 1, executorSessionId: 'es_1', createdAt: 1, origin: 'agent',
    clock: { schedule: EVERY_MINUTE },
    compose: { executors: executors.map(({ executorId, accountId }) => ({ executorId, pluginId: 'binance', kind: 'perp', mode: 'paper', accountId, venue: 'binance', accountRef: `vault:${accountId}` })) },
    risk: { mode: 'human-approval', limits: {} },
  } as ExecutorSessionHeader
}
export interface TestHandle { readonly handle: ExecutorSessionHandle; readonly appended: Array<PendingExecutorEvent & { seq: number; time: number }> }
export function handleOf(events: readonly ExecutorEvent[] = [], header = headerOf()): TestHandle {
  const appended: TestHandle['appended'] = []
  const handle = {
    id: header.executorSessionId, header, lastSeq: 0,
    async append(batch: TestHandle['appended']) { appended.push(...batch) },
    async *events() { for (const entry of events) yield entry },
    async flush() {}, async close() {},
  } as unknown as ExecutorSessionHandle
  return { handle, appended }
}
export const TRADING_ACCOUNT: TradingAccount = {
  id: 'a1', label: 'Paper', executorId: 'paper:binance:usdm', mode: 'paper',
  defaultRiskRuleId: 'full-access', createdAt: 0, updatedAt: 0,
}
export function legacyFactory(id = 'paper:binance:usdm'): ExecutorFactory {
  return { id, venue: 'binance', mode: 'paper', create: () => ({ id, modes: ['paper'], place: async () => ({ orderId: 'o-1' }) } as TradingExecutor) }
}
export function fakeTimers(start = 1_000_000) {
  let current = start
  let id = 0
  const jobs = new Map<number, { at: number; run: () => void }>()
  const timers: ClockTimers = {
    setTimer: (run, delay) => { const handle = ++id; jobs.set(handle, { at: current + delay, run }); return handle },
    clearTimer: (handle) => { jobs.delete(handle as number) },
  }
  const fire = async () => {
    for (;;) {
      const due = [...jobs.entries()].filter(([, job]) => job.at <= current).sort((left, right) => left[1].at - right[1].at)[0]
      if (due === undefined) break
      jobs.delete(due[0]); due[1].run(); await flush()
    }
    await flush()
  }
  return {
    now: () => current,
    timers,
    armed: () => [...jobs.values()].map((job) => job.at - current),
    fire,
    advance: async (ms: number) => { current += ms; await fire() },
  }
}
```

`executor-session-compose.spec.ts`:

```ts
import { expect, it } from 'vitest'
import { ExecutorRegistry } from 'dsh-invest-executor'
import { createSessionCompose, sessionSeedOf } from '../../../src/host/trading/executor-session-compose.ts'
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts'
import { EVERY_MINUTE, event, handleOf, legacyFactory, targetOf, TRADING_ACCOUNT } from './helpers/executor-session.ts'

const rules = [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }]
const E1 = targetOf('e1', 'a1')

async function rig(events = [event(1, 'action/call', { actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', target: E1, args: {} })]) {
  const { handle, appended } = handleOf(events)
  const registry = new ExecutorRegistry()
  const calls: string[] = []
  const trading = legacyFactory().create({} as never)
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules })
  const seed = await sessionSeedOf(handle)
  const compose = await createSessionCompose({
    registry, handle, restore: seed.pending, bind: host.bind, now: () => 1_000,
    openExecution: () => ({ trading: { ...trading, place: async () => { calls.push('place'); return { orderId: 'o-1' } } }, tradingAccount: TRADING_ACCOUNT }),
  })
  return { handle, appended, compose, calls, host }
}

it('folds the log once into pending rows, lastTickAt, and tickSeq', async () => {
  const { handle } = handleOf([
    event(1, 'action/call', { actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', target: E1, args: {} }),
    event(2, 'clock/started', { schedule: EVERY_MINUTE, nextAt: 60_000 }),
    event(3, 'clock/tick', { at: 60_000, scheduledAt: 60_000, cause: 'schedule', coalescedCount: 0, barCount: 0 }),
    event(4, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 4 } }),
    event(5, 'action/result', { actionId: 'a', status: 'accepted' }),
  ])
  await expect(sessionSeedOf(handle)).resolves.toEqual({ pending: [], lastTickAt: 60_000, tickSeq: 4 })
})

it('restores executor rows to their own inbox and compose rows to the compose inbox', async () => {
  const executorRow = await rig()
  expect(executorRow.compose.inbox().map((item) => [item.actionId, item.owner, item.status])).toEqual([['a', 'executor', 'pending']])
  expect(executorRow.compose.executorOf(E1)?.inbox().map((item) => item.actionId)).toEqual(['a'])

  const composeRow = await rig([
    event(1, 'action/call', { actionId: 'p', name: 'compose.pause', actor: 'human', admission: 'next-step', target: { kind: 'compose' }, args: {} }),
  ])
  expect(composeRow.compose.inbox().map((item) => [item.actionId, item.owner])).toEqual([['p', 'compose']])
  expect(composeRow.compose.executorOf(E1)?.inbox()).toEqual([])
})

it('writes compose and worker events through one serial seq', async () => {
  const { compose, appended, calls } = await rig()
  await Promise.all([
    compose.append({ type: 'title/title', data: { text: '执行会话', source: 'auto' } }),
    compose.append({ type: 'session/running', data: { status: 'running' } }),
  ])
  await expect(compose.executorOf(E1)!.pumpOne(() => ({ outcome: 'allow' }))).resolves.toMatchObject({ status: 'accepted' })
  expect(calls).toEqual(['place'])
  expect(appended.map((entry) => entry.seq)).toEqual([1, 2, 3, 4])
  expect(appended.every((entry) => entry.time === 1_000)).toBe(true)
  expect(appended.filter((entry) => entry.type === 'venue/call')).toHaveLength(1)
})
```

`executor-session-runtime.spec.ts`:

```ts
import { expect, it } from 'vitest'
import { ExecutorRegistry } from 'dsh-invest-executor'
import type { ComposeExecutor } from 'dsh-invest-executor'
import type { ClockSchedule } from 'dsh-invest-executor-clock'
import type { ExecutorLoop, InboundBar, LoopStartOptions, LoopStatus } from 'dsh-invest-executor-loop'
import { createSessionCompose } from '../../../src/host/trading/executor-session-compose.ts'
import { createExecutorSessionRuntime } from '../../../src/host/trading/executor-session-runtime.ts'
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts'
import { EVERY_MINUTE, event, fakeTimers, flush, handleOf, legacyFactory, TRADING_ACCOUNT } from './helpers/executor-session.ts'

const BAR: InboundBar = { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', time: 60_000, open: 100, high: 103, low: 99, close: 102, volume: 2 }

function fakeLoop() {
  const state: { status: LoopStatus } = { status: 'idle' }
  const starts: Array<{ schedule: ClockSchedule; options: LoopStartOptions | undefined }> = []
  const bars: InboundBar[] = []
  const stops: string[] = []
  const loop: ExecutorLoop = {
    get status() { return state.status },
    start(schedule, options) { starts.push({ schedule, options }); state.status = 'running' },
    onBar(bar) { bars.push(bar); return true },
    inbox: () => [],
    async stop(reason) { stops.push(reason ?? 'stopped'); state.status = 'stopped' },
  }
  return { loop, starts, bars, stops }
}

async function rig(options: { events?: Parameters<typeof handleOf>[0]; useRealLoop?: boolean } = {}) {
  const { handle, appended } = handleOf(options.events ?? [])
  const registry = new ExecutorRegistry()
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }] })
  const openExecution = () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT })
  const compose = await createSessionCompose({ registry, handle, bind: host.bind, openExecution, now: () => 1_000 })
  const time = fakeTimers()
  const fake = fakeLoop()
  const runtime = createExecutorSessionRuntime({
    composeOf: () => compose as unknown as ComposeExecutor,
    market: { observe: async () => [] },
    now: time.now, timers: time.timers,
    ...(options.useRealLoop === true ? {} : { createLoop: () => fake.loop }),
  })
  return { runtime, handle, appended, compose, time, fake }
}

it('opens with the header schedule, catch-up, lastTickAt, and the projected tickSeq', async () => {
  const { runtime, handle, fake } = await rig({ events: [
    event(1, 'clock/started', { schedule: EVERY_MINUTE, nextAt: 60_000 }),
    event(2, 'clock/tick', { at: 60_000, scheduledAt: 60_000, cause: 'schedule', coalescedCount: 0, barCount: 0 }),
    event(3, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 3 } }),
  ] })
  await runtime.opened(handle)
  expect(fake.starts).toEqual([{ schedule: EVERY_MINUTE, options: { catchUp: true, lastTickAt: 60_000, tickSeq: 3 } }])
})

it('creates without catch-up and attaches one session per id', async () => {
  const { runtime, handle, fake } = await rig()
  await runtime.created(handle)
  await runtime.created(handle)
  expect(fake.starts).toHaveLength(1)
  expect(fake.starts[0]?.options).toEqual({ catchUp: false, lastTickAt: undefined, tickSeq: 0 })
  expect(runtime.size).toBe(1)
})

it('hands a bar to the loop and leaves the clock to the loop on release', async () => {
  const { runtime, handle, fake } = await rig()
  await runtime.opened(handle)
  const clock = runtime.clockOf('es_1')!
  expect(runtime.onBar('es_1', BAR)).toBe(true)
  expect(runtime.onBar('missing', BAR)).toBe(false)
  expect(fake.bars).toEqual([BAR])

  await runtime.release('es_1')
  await runtime.release('es_1')
  expect(fake.stops).toEqual(['session-closed'])
  expect(runtime.size).toBe(0)
  expect(runtime.clockOf('es_1')).toBeUndefined()
  expect(clock.status).toBe('idle')
})

it('lets the real loop write clock/started and one tick per catch-up', async () => {
  const { runtime, handle, appended, time } = await rig({ useRealLoop: true, events: [
    event(1, 'clock/started', { schedule: EVERY_MINUTE, nextAt: 60_000 }),
    event(2, 'clock/tick', { at: 59_000, scheduledAt: 59_000, cause: 'schedule', coalescedCount: 0, barCount: 0 }),
    event(3, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 1 } }),
  ] })
  await runtime.opened(handle)
  await flush()
  expect(appended.map((entry) => entry.type)).toEqual(['clock/started'])
  const clock = runtime.clockOf('es_1')!
  expect(clock.status).toBe('running')
  expect(clock.nextAt).toBe(119_000)
  expect((clock as unknown as { append?: unknown }).append).toBeUndefined()

  await time.fire()
  expect(appended.map((entry) => entry.type).slice(0, 3)).toEqual(['clock/started', 'clock/tick', 'turn/start'])
  expect(appended[1]?.data).toMatchObject({ cause: 'restart', scheduledAt: 119_000 })
  expect(appended[2]?.data).toEqual({ turn: 1, trigger: { kind: 'clock', tickSeq: 2 } })
  expect(appended.filter((entry) => entry.type === 'clock/tick')).toHaveLength(1)
})

it('buffers a bar in the loop before the tick it requests is delivered', async () => {
  const { runtime, handle, appended, time } = await rig({ useRealLoop: true })
  await runtime.opened(handle)
  await flush()
  const loop = runtime.loopOf('es_1')!
  expect(runtime.clockOf('es_1')?.nextAt).toBe(1_060_000)

  expect(runtime.onBar('es_1', BAR)).toBe(true)
  expect(loop.inbox()).toHaveLength(1)
  await flush()

  expect(appended.find((entry) => entry.type === 'clock/tick')?.data).toMatchObject({ cause: 'bar', barCount: 1 })
  expect(appended.filter((entry) => entry.type === 'market/observation').map((entry) => entry.data)).toEqual([{
    venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', at: 1_000_000,
    first: 100, last: 102, high: 103, low: 99, count: 1, volume: 2,
  }])
  expect(appended.some((entry) => entry.type === 'market/bar')).toBe(false)

  await runtime.release('es_1')
  expect(appended.at(-1)?.type).toBe('clock/stopped')
  expect(appended.at(-1)?.data).toEqual({ reason: 'session-closed' })
  expect(runtime.clockOf('es_1')).toBeUndefined()
})
```

`executor-session-pump.spec.ts`:

```ts
import { expect, it } from 'vitest'
import { ExecutorRegistry } from 'dsh-invest-executor'
import type { AuthorizeDecision } from 'dsh-invest-executor'
import type { InboundBar } from 'dsh-invest-executor-loop'
import { createSessionCompose, sessionSeedOf } from '../../../src/host/trading/executor-session-compose.ts'
import { createExecutorSessionRuntime } from '../../../src/host/trading/executor-session-runtime.ts'
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts'
import { event, fakeTimers, flush, handleOf, legacyFactory, targetOf, TRADING_ACCOUNT } from './helpers/executor-session.ts'

const BAR: InboundBar = { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', time: 60_000, open: 100, high: 101, low: 99, close: 100.5, volume: 1 }
const REQUEST = { policy: 'human-approval', deadline: 1_000, summary: 'order.place BTCUSDT' }

it('leaves an ask claimed without executing, then pumps the same item on allow', async () => {
  const E1 = targetOf('e1', 'a1')
  const { handle, appended } = handleOf([
    event(1, 'action/call', {
      actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', target: E1,
      args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' },
    }),
  ])
  const registry = new ExecutorRegistry()
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }] })
  const placed: unknown[] = []
  const trading = { ...legacyFactory().create({} as never), place: async (intent: unknown) => { placed.push(intent); return { orderId: 'o-1' } } }
  const compose = await createSessionCompose({
    registry, handle, bind: host.bind, restore: (await sessionSeedOf(handle)).pending, now: () => 1_000,
    openExecution: () => ({ trading, tradingAccount: TRADING_ACCOUNT }),
  })
  let decision: AuthorizeDecision = { outcome: 'ask', request: REQUEST }
  const time = fakeTimers()
  const runtime = createExecutorSessionRuntime({
    composeOf: () => compose, market: { observe: async () => [] }, now: time.now, timers: time.timers,
    authorize: async () => decision,
  })
  await runtime.opened(handle)
  await flush()

  expect(runtime.onBar('es_1', BAR)).toBe(true)
  await flush()
  expect(placed).toEqual([])
  expect(compose.inbox().map((item) => [item.actionId, item.status])).toEqual([['a', 'claimed']])
  expect(appended.some((entry) => entry.type === 'action/result')).toBe(false)
  expect(appended.filter((entry) => entry.type === 'turn/end').at(-1)?.data).toMatchObject({ reason: 'pending' })

  decision = { outcome: 'allow' }
  await runtime.onBar('es_1', BAR)
  await flush()
  expect(placed).toHaveLength(1)
  expect(appended.filter((entry) => entry.type === 'action/result').at(-1)?.data).toMatchObject({ actionId: 'a', status: 'accepted' })
  await runtime.release('es_1')
})
```

`market-observation-host.spec.ts`:

```ts
import { expect, it } from 'vitest'
import { createMarketObservationPort } from '../../../src/host/trading/market-observation-host.ts'
import type { MarketSeries } from 'dsh-invest-executor-loop'

const SERIES: MarketSeries = { venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m' }

it('maps every requested series to its newest finite mark', async () => {
  const port = createMarketObservationPort({
    marks: async (instrument) => instrument === 'BTCUSDT'
      ? [{ at: 1_000, price: 68_420.5 }, { at: 2_000, price: 68_500 }]
      : [{ at: 2_000, price: Number.NaN }],
  })
  await expect(port.observe([SERIES, { venue: 'binance', instrument: 'ETHUSDT', timeframe: '1m' }])).resolves.toEqual([
    { ...SERIES, at: 2_000, last: 68_500 },
  ])
})

it('never throws: an empty or failing read drops only that series', async () => {
  const empty = createMarketObservationPort({ marks: async () => [] })
  expect(await empty.observe([SERIES])).toEqual([])

  const failing = createMarketObservationPort({
    marks: async (instrument) => { if (instrument === 'ETHUSDT') throw new Error('bars.sqlite unavailable'); return [{ at: 2_000, price: 3_000 }] },
  })
  await expect(failing.observe([SERIES, { venue: 'binance', instrument: 'ETHUSDT', timeframe: '1m' }]))
    .resolves.toEqual([{ ...SERIES, at: 2_000, last: 3_000 }])
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-session-compose.spec.ts tests/host/trading/executor-session-runtime.spec.ts tests/host/trading/executor-session-pump.spec.ts tests/host/trading/market-observation-host.spec.ts`
Expected: FAIL — none of the three modules or the helper resolves, and the two workspace dependencies are absent.

- [ ] **Step 3: Add the dependencies and implement the compose, the runtime, and the port**

`package.json`: add the two `workspace:*` entries under `devDependencies` and run `pnpm install` from the repository root (isolated linker: the imports do not resolve before it). Do **not** add them to `dependencies` or `peerDependencies`; `scripts/build.mjs` bundles them into `lib/`.

Implement exactly the rules above. Keep these boundaries visible in code:

```ts
// executor-session-runtime.ts — the loop owns bars and clock/*, the runtime owns neither.
const loop = (options.createLoop ?? createExecutorLoop)({
  compose, clock,
  observation: options.market,
  series: () => options.series?.(handle) ?? [],
  ...(options.now === undefined ? {} : { now: options.now }),
  ...(options.authorize === undefined ? {} : { authorize: options.authorize }),
  ...(options.risk === undefined ? {} : { risk: options.risk }),
  ...(options.approval === undefined ? {} : { approval: options.approval }),
})
entries.set(handle.id, { clock, loop })
loop.start(handle.header.clock.schedule, { catchUp, lastTickAt: seed.lastTickAt, tickSeq: seed.tickSeq })
```

The runtime must not contain `BarInbox`, `createBarInbox`, `requestTick`, `clock.start`, `clock.stop`, `claim(`, or `pumpOne(`. If a name is missing from `dsh-invest-executor-loop`/`-clock` (for example `onBar` or `LoopStartOptions.tickSeq`), stop and report it to plan 08 rather than forking a local type.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-session-compose.spec.ts tests/host/trading/executor-session-runtime.spec.ts tests/host/trading/executor-session-pump.spec.ts tests/host/trading/market-observation-host.spec.ts`
Expected: PASS (3 + 5 + 1 + 2 = 11 tests across 4 files).

- [ ] **Step 5: Typecheck the host half**

Run: `pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/src/host/trading/executor-session-compose.ts packages/dsh-invest/src/host/trading/executor-session-runtime.ts packages/dsh-invest/src/host/trading/market-observation-host.ts packages/dsh-invest/tests/host/trading/helpers/executor-session.ts packages/dsh-invest/tests/host/trading/executor-session-compose.spec.ts packages/dsh-invest/tests/host/trading/executor-session-runtime.spec.ts packages/dsh-invest/tests/host/trading/executor-session-pump.spec.ts packages/dsh-invest/tests/host/trading/market-observation-host.spec.ts packages/dsh-invest/package.json pnpm-lock.yaml
git commit -m "feat(invest): run one clock and one loop per executor session"
```

---

### Task 4: Session service, host API source, and route dispatch

**Files:**
- Create: `packages/dsh-invest/src/host/trading/executor-session-service.ts`
- Create: `packages/dsh-invest/src/host/trading/executor-api-host.ts`
- Modify: `packages/dsh-invest/src/index.ts` (per-root service + API, executor routes before `/trading`)
- Modify: `packages/dsh-invest/package.json` (`devDependencies` += `dsh-invest-executor-session-persistence-jsonl: workspace:*`)
- Test: `packages/dsh-invest/tests/host/trading/executor-api-host.spec.ts`
- Test: `packages/dsh-invest/tests/host/trading/executor-session-service.spec.ts`

**Interfaces:**
- Consumes: Task 3's `ExecutorSessionRuntime` / `createExecutorSessionRuntime` / `createSessionCompose`; `ExecutorSessionHandle`, `createExecutorSession`, `openExecutorSession` from `dsh-invest-executor-session`; `PersistenceError`, `ExecutorSessionPersistence` from `-session-persistence`; `ExecutorRegistry`, `ComposeExecutor`, `PumpAuthorize` from `dsh-invest-executor`; `ApprovalGate`, `MarketObservationPort`, `MarketSeries`, `RiskGate` from `dsh-invest-executor-loop`; `ClockTimers` from `dsh-invest-executor-clock`; `ComposedExecutorRef` from `-session-format`; `ExecutorSessionApi`, `ExecutorSessionSource`, `ExecutorSessionRecord`, `createExecutorSessionRoutes`, `ExecutorRouteReply` from `dsh-invest-executor-api`; `ExecutionHost`, `OpenedExecution` from `./executor-host.ts`.
- Produces:

```ts
import type { ComposeExecutor, ExecutorRegistry, PumpAuthorize } from 'dsh-invest-executor'
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session'
import type { ExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence'
import type { ComposedExecutorRef, ExecutorSessionHeader } from 'dsh-invest-executor-session-format'
import type { ClockTimers } from 'dsh-invest-executor-clock'
import type { ApprovalGate, MarketObservationPort, MarketSeries, RiskGate } from 'dsh-invest-executor-loop'
import type { ExecutorSessionApi, ExecutorSessionRecord, ExecutorSessionSource } from 'dsh-invest-executor-api'
import type { ExecutionHost, OpenedExecution } from './executor-host.ts'
import type { ExecutorSessionRuntime, ExecutorSessionRuntimeOptions } from './executor-session-runtime.ts'

export interface ExecutorSessionServiceOptions {
  readonly persistence: ExecutorSessionPersistence
  readonly registry: ExecutorRegistry
  readonly market: MarketObservationPort
  /** 每个 header executor 的旧执行器 + TradingAccount；由 `src/index.ts` 用 legacyFactoryOf 解析。 */
  openExecution(entry: ComposedExecutorRef): OpenedExecution | Promise<OpenedExecution>
  readonly bind?: ExecutionHost['bind']
  readonly series?: (handle: ExecutorSessionHandle) => readonly MarketSeries[]
  readonly authorize?: PumpAuthorize
  readonly risk?: RiskGate
  readonly approval?: ApprovalGate
  readonly now?: () => number
  readonly timers?: ClockTimers
  readonly onError?: (executorSessionId: string, error: unknown) => void
  /** 默认 `createExecutorSessionRuntime`；只换运行时装配，不换生命周期。 */
  readonly createRuntime?: (options: ExecutorSessionRuntimeOptions) => ExecutorSessionRuntime
}
export interface ExecutorSessionService {
  create(header: ExecutorSessionHeader): Promise<ExecutorSessionHandle>
  /** 已 attach 的会话返回同一个 handle（不启动第二个 clock）；找不到返回 `undefined`。 */
  open(executorSessionId: string): Promise<ExecutorSessionHandle | undefined>
  /** 先 `runtime.release`（停 loop、停 clock），再关 compose（关 executors），最后关 handle。 */
  close(executorSessionId: string): Promise<void>
  /** 该会话唯一的 compose；bridge 与路由层只能拿这一份。 */
  composeOf(executorSessionId: string): ComposeExecutor | undefined
  readonly runtime: ExecutorSessionRuntime
  readonly size: number
}
export function createExecutorSessionService(options: ExecutorSessionServiceOptions): ExecutorSessionService

export function executorSessionRecordOf(handle: ExecutorSessionHandle): ExecutorSessionRecord
export function createExecutorSessionSource(options: {
  open(executorSessionId: string): Promise<ExecutorSessionHandle | undefined>
}): ExecutorSessionSource

export interface HostRequestLike {
  readonly method?: string
  readonly url?: string
  readonly headers?: Readonly<Record<string, string | string[] | undefined>>
  on?(event: string, listener: (...args: unknown[]) => void): unknown
  destroy?(): void
}
export interface HostResponseLike {
  statusCode: number
  setHeader(name: string, value: string): void
  write(chunk: string): void
  end(body?: string): void
  destroy?(): void
}
export interface ExecutorApiHostOptions {
  readonly api: ExecutorSessionApi
  /** Defaults to `/executor-sessions`; the caller already stripped `/dsh-invest`. */
  readonly prefix?: string
  /** POST body；调用方在第一个 await 之前就注册好读取（与 `/charts` 同一条理由）。 */
  readonly body?: () => Promise<unknown>
  readonly newActionId?: () => string
}
export function createExecutorRouteHandler(
  options: ExecutorApiHostOptions,
): (req: HostRequestLike, res: HostResponseLike, route: string) => Promise<boolean>
```

Rules:
- `create` calls `createExecutorSession({ header, persistence })`, stores the handle, and `await runtime.created(handle)`; a runtime failure deletes the stored handle and rejects. A persistence `duplicate` propagates unchanged.
- `open` returns the stored handle when already attached (no second `openExecutorSession`, no second clock). Otherwise it calls `openExecutorSession`, maps `PersistenceError.code === 'not-found'` to `undefined`, stores the handle, `await runtime.opened(handle)`, and maps every other failure through unchanged.
- `close` deletes the handle first, then `await runtime.release(id)`, then `await composeOf(id)?.close()` when a compose was ever built, then `await handle.close()`, then drops the compose memo. A second `close` resolves without touching anything. `composeOf` reads the memo only; it never builds a compose a second time.
- The runtime is built once with `composeOf: async (handle, seed) => memo ??= await createSessionCompose({ registry, handle, restore: seed.pending, openExecution, bind, now })`, forwarding `market`/`series`/`authorize`/`risk`/`approval`/`now`/`timers`/`onError`.
- `executorSessionRecordOf` wraps the handle without copying events; `events(options)` delegates to `handle.events(options)`. The header must be the handle's immutable header (no title/status synthesis).
- `createExecutorSessionSource.open` returning `undefined` becomes `undefined` for `ExecutorSessionSource.get`; a rejected `open` propagates.
- `createExecutorRouteHandler` matches only `${prefix}` / `${prefix}/…`; on a mismatch it returns `false` without touching the API or the body. Otherwise it delegates to plan 10's `createExecutorSessionRoutes(api, { newActionId })` with `{ method, path: '/dsh-invest' + route, body: await options.body?.() }`, so plan 10's route table stays the only path matcher and the only body validator. Then it maps `ExecutorRouteReply`: `ok + body` → 200 JSON; `ok + stream` → `text/event-stream` headers (`cache-control: no-store`, `connection: keep-alive`), write every frame, `end()`; `ok:false` → its status with `{ code, message }`. An unhandled throw becomes 500 `{ code:'internal' }` (log at the call site, not here). It never reads/writes the log file and never imports a provider.
- `src/index.ts` wiring, per workspace root, next to `tradingRuntimeFor(root)`:

```ts
// 新执行器包只做库；每 root 一份 registry + binding 层，绝不进 workbench 的 bundle 行。
const executorPackageFor = (root: string) => {
  // memo per root: { registry: CoreExecutorRegistry, host: ExecutionHost }
  const registry = new CoreExecutorRegistry() // 与旧 tradingExecutors 同名不同物，别名导入
  const host = registerExecutionFactories({
    registry,
    factories: executorsForRoot(root).factories(),
    rules: EXECUTION_KIND_RULES,
    instrumentIdOf: (venue, symbol) => extras?.instrumentIdOf?.(symbol) ?? symbol,
    onUnsupported: (id, reason) => log.warn(`executor factory ${id} skipped:${reason}`),
  })
  return { registry, host }
}
const service = createExecutorSessionService({
  persistence: createJsonlExecutorSessionPersistence({
    root: join(root, '.dsh/invest', 'executor-sessions'), project: null, onWarning: (message) => log.warn(message),
  }),
  registry: executorPackageFor(root).registry,
  bind: executorPackageFor(root).host.bind,
  market: createMarketObservationPort({ marks: (instrument) => barsCacheFor(root).marks(tickerOf(instrument)) }),
  openExecution: async (entry) => {
    const factory = legacyFactoryOf(executorsForRoot(root).factories(), EXECUTION_KIND_RULES, entry)
    const trading = factory === undefined ? undefined : executorsForRoot(root).get(factory.id)
    const { items } = await tradingRuntimeFor(root).accounts.read()
    const tradingAccount = items.find((one) => one.id === entry.accountId)
    if (trading === undefined || tradingAccount === undefined) throw new Error(`executor-missing: ${entry.executorId}`)
    return { trading, tradingAccount }
  },
  now,
  onError: (id, error) => log.warn(`executor session ${id} attach 失败:${describeError(error)}`),
})
```

Expose the API through `extras` exactly like `extras.trading`: add `executorSessions?: (hint) => Promise<ExecutorSessionApi | undefined>` and resolve it from the same per-root cache, with one Bridge per session (`bridge` wraps `service.composeOf(id)`; it must never build a second Compose or wrap an executor). In the dispatcher, before the `/trading` branch:

```ts
if (route === '/executor-sessions' || route.startsWith('/executor-sessions/')) {
  const bodyPromise = method === 'POST' ? readBody(req) : undefined
  const api = extras?.executorSessions === undefined ? undefined : await extras.executorSessions(sessionHintOf(req))
  if (api === undefined) { sendError(res, route, 503, 'not-implemented', '这个部署没有接执行会话。'); return }
  const handled = await createExecutorRouteHandler({
    api,
    ...(bodyPromise === undefined ? {} : { body: () => bodyPromise }),
    newActionId: () => randomUUID(),
  })(req, res, route)
  if (!handled) sendError(res, route, 404, 'not-found', '未知的执行会话路由。')
  return
}
```

Because the clock starts inside `service.open`, **the first HTTP read of a session is what starts its clock**. That is the intended v1 shape: the session log already exists on disk, and `opened` is the only place with an immutable header to read the schedule from. A session that is never opened is never ticked, and `close` is the only thing that stops it. Cache the service and the API in a `Map` keyed by the workspace root so two requests never build two clocks for the same session, and so a page refresh cannot restart a session's clock.

Add the `dsh-invest-executor-session-persistence-jsonl` `workspace:*` devDependency and run `pnpm install` from the repository root.

- [ ] **Step 1: Write the failing tests**

`packages/dsh-invest/tests/host/trading/executor-api-host.spec.ts`:

```ts
import { expect, it } from 'vitest'
import { createExecutorSession } from 'dsh-invest-executor-session'
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence'
import { createExecutorSessionApi } from 'dsh-invest-executor-api'
import { createExecutorRouteHandler, createExecutorSessionSource } from '../../../src/host/trading/executor-api-host.ts'
import { headerOf } from './helpers/executor-session.ts'

const bridge = {
  listActions: () => [],
  inbox: () => [],
  submit: async (call: { actionId: string }) => ({ ok: true as const, actionId: call.actionId, status: 'queued' as const }),
}

async function realApi() {
  const persistence = createMemoryExecutorSessionPersistence()
  const handle = await createExecutorSession({ header: headerOf(), persistence })
  await handle.append([
    { seq: 1, time: 1, type: 'session/created', data: { status: 'created' } },
    { seq: 2, time: 2, type: 'title/title', data: { text: '执行会话 · binance/perp · paper', source: 'auto' } },
  ])
  const source = createExecutorSessionSource({ open: async (id) => (id === 'es_1' ? handle : undefined) })
  return createExecutorSessionApi({ bridge, sessions: source, now: () => 10 })
}

function response() {
  const out = { statusCode: 0, headers: {} as Record<string, string>, body: '' }
  return {
    out,
    res: {
      get statusCode() { return out.statusCode },
      set statusCode(value: number) { out.statusCode = value },
      setHeader(name: string, value: string) { out.headers[name] = value },
      write(chunk: string) { out.body += chunk },
      end(body?: string) { out.body += body ?? '' },
    },
  }
}

it('adapts a real session handle so the API can fold title/status', async () => {
  const api = await realApi()
  const view = await api.snapshot('es_1')
  expect(view).toMatchObject({ executorSessionId: 'es_1', status: 'created', title: '执行会话 · binance/perp · paper', asOfSeq: 2 })
  await expect(api.snapshot('missing')).rejects.toMatchObject({ code: 'not-found' })
})

it('serves snapshot JSON and ignores routes outside the prefix', async () => {
  const api = await realApi()
  const handled = createExecutorRouteHandler({ api })
  const { out, res } = response()
  expect(await handled({ method: 'GET', headers: {} }, res, '/executor-sessions/es_1')).toBe(true)
  expect(out.statusCode).toBe(200)
  expect(JSON.parse(out.body)).toMatchObject({ executorSessionId: 'es_1' })

  const untouched = { statusCode: 0, setHeader() {}, write() {}, end() {} }
  expect(await handled({ method: 'GET', headers: {} }, untouched, '/charts')).toBe(false)
  expect(untouched.statusCode).toBe(0)
})

it('maps not-found to 404 and streams SSE frames with ids', async () => {
  const api = await realApi()
  const handled = createExecutorRouteHandler({ api })
  const { out, res } = response()
  await handled({ method: 'GET', headers: {} }, res, '/executor-sessions/missing')
  expect(out.statusCode).toBe(404)
  expect(JSON.parse(out.body)).toMatchObject({ code: 'not-found' })

  const stream = response()
  await handled({ method: 'GET', headers: {} }, stream.res, '/executor-sessions/es_1/stream')
  expect(stream.out.headers['content-type']).toBe('text/event-stream')
  expect(stream.out.body).toMatch(/^id: 1\ndata: /)
  expect(stream.out.body).toContain('"type":"view/replace"')
})
```

`packages/dsh-invest/tests/host/trading/executor-session-service.spec.ts`:

```ts
import { expect, it } from 'vitest'
import { ExecutorRegistry } from 'dsh-invest-executor'
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence'
import { createExecutorSessionService } from '../../../src/host/trading/executor-session-service.ts'
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts'
import type { ExecutorSessionRuntime, ExecutorSessionRuntimeOptions } from '../../../src/host/trading/executor-session-runtime.ts'
import { headerOf, legacyFactory, TRADING_ACCOUNT } from './helpers/executor-session.ts'

function fakeRuntime(calls: string[]): ExecutorSessionRuntime {
  return {
    async created(handle) { calls.push(`created:${handle.id}`) },
    async opened(handle) { calls.push(`opened:${handle.id}`) },
    onBar() { return false },
    async release(id) { calls.push(`release:${id}`) },
    size: 0,
    clockOf: () => undefined,
    loopOf: () => undefined,
  }
}

function rig(calls: string[], captured: { options?: ExecutorSessionRuntimeOptions } = {}) {
  const registry = new ExecutorRegistry()
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }] })
  return createExecutorSessionService({
    persistence: createMemoryExecutorSessionPersistence(),
    registry,
    bind: host.bind,
    market: { observe: async () => [] },
    openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
    createRuntime: (options) => { captured.options = options; return fakeRuntime(calls) },
    now: () => 1,
  })
}

it('attaches one runtime per session and reuses the handle it already has', async () => {
  const calls: string[] = []
  const service = rig(calls)
  const handle = await service.create(headerOf())
  expect(calls).toEqual(['created:es_1'])
  expect(await service.open('es_1')).toBe(handle)
  expect(calls).toEqual(['created:es_1'])

  await service.close('es_1')
  await service.close('es_1')
  expect(calls).toEqual(['created:es_1', 'release:es_1'])
  expect(service.size).toBe(0)
  expect(await service.open('missing')).toBeUndefined()
})

it('re-opens a persisted session in a fresh registry and builds one compose', async () => {
  const persistence = createMemoryExecutorSessionPersistence()
  const options = {
    persistence,
    market: { observe: async () => [] },
    openExecution: () => ({ trading: legacyFactory().create({} as never), tradingAccount: TRADING_ACCOUNT }),
  }
  const first = createExecutorSessionService({
    ...options,
    registry: new ExecutorRegistry(),
    createRuntime: () => fakeRuntime([]),
    now: () => 1,
  })
  await first.create(headerOf())
  await first.close('es_1')

  // 07 的 registry 在 executor.close() 后仍保留 executorId；重开必须换一份 registry（宿主重启的形状）。
  const registry = new ExecutorRegistry()
  const host = registerExecutionFactories({ registry, factories: [legacyFactory()], rules: [{ pluginId: 'binance', marketType: 'usdm', kind: 'perp' }] })
  const captured: { options?: ExecutorSessionRuntimeOptions } = {}
  const second = createExecutorSessionService({
    ...options, registry, bind: host.bind,
    createRuntime: (runtimeOptions) => { captured.options = runtimeOptions; return fakeRuntime([]) },
    now: () => 1,
  })
  const reopened = await second.open('es_1')
  expect(reopened?.id).toBe('es_1')
  const compose = await captured.options!.composeOf(reopened!, { pending: [], lastTickAt: undefined, tickSeq: 0 })
  expect(second.composeOf('es_1')).toBe(compose)
  expect(compose.executors().map((entry) => `${entry.pluginId}/${entry.kind}/${entry.accountId}`)).toEqual(['binance/perp/a1'])
  await second.close('es_1')
  await expect(compose.submit({ actionId: 'x', name: 'order.place', actor: 'human', admission: 'next-step', target: { kind: 'compose' }, args: {} }))
    .rejects.toMatchObject({ code: 'closed' })
})
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-api-host.spec.ts tests/host/trading/executor-session-service.spec.ts`
Expected: FAIL — neither module resolves and `dsh-invest-executor-session-persistence-jsonl` is not a devDependency yet.

- [ ] **Step 3: Implement the service, the source, the route handler, and the `src/index.ts` wiring**

Read the POST body with the same `MAX_BODY`/`destroy` pattern as `src/host/trading/routes.ts` (do not import that module's private helpers) and register it before any await. Do not register a route inside the handler; the host dispatcher owns the prefix. Use plan 10's `createExecutorSessionRoutes` instead of hand-matching paths — it already validates the `POST .../actions` body and produces `ExecutorRouteReply`/SSE frames.

In `src/index.ts`, keep the new `ExecutorRegistry` aliased (`CoreExecutorRegistry`) so it never collides with the legacy `ExecutorRegistry` already imported there, and do not import a provider.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-api-host.spec.ts tests/host/trading/executor-session-service.spec.ts`
Expected: PASS (5 tests across 2 files).

- [ ] **Step 5: Typecheck the host half**

Run: `pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/src/host/trading/executor-session-service.ts packages/dsh-invest/src/host/trading/executor-api-host.ts packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/trading/executor-api-host.spec.ts packages/dsh-invest/tests/host/trading/executor-session-service.spec.ts packages/dsh-invest/package.json pnpm-lock.yaml
git commit -m "feat(invest): serve executor session views over the host route"
```

---

### Task 5: Browser seam for the client packages

**Files:**
- Create: `packages/dsh-invest/src/client/executor-session.tsx`
- Test: `packages/dsh-invest/tests/client/executor-session-surface.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { ActionCall, ExecutorSessionView } from 'dsh-invest-executor-api'
import type { SessionUiAction, SessionUiState } from 'dsh-invest-executor-session-ui'

export interface ExecutorSessionSurfaceProps {
  readonly view: ExecutorSessionView
  readonly ui: SessionUiState
  readonly onUi(action: SessionUiAction): void
  readonly onDecideApproval?(actionId: string, outcome: 'approved' | 'rejected'): void
  readonly onSubmitTicket?(call: ActionCall): void
  readonly busy?: boolean
  readonly now?: () => number
}
export function ExecutorSessionSurface(props: ExecutorSessionSurfaceProps): React.ReactElement
```

`ExecutorSessionSurface` calls `ensureSessionUiStyles()`, `ensureTicketStyles()`, and `ensureActionUiStyles()` once per document (module-level flag) and returns `<SessionShell {...props} />`. It owns no state and does no fetch; the future client surface passes the view/state from the API.

- [ ] **Step 1: Write the failing test**

The view fixture **must carry `clock`** (`ExecutorSessionView.clock` is required since plan 10 and plan 13's helper includes it):

```tsx
import { expect, it } from 'vitest'
import { ExecutorSessionSurface } from '../../src/client/executor-session.tsx'
import { createSessionUiState } from 'dsh-invest-executor-session-ui'
import { mount } from './helpers/kit.ts'

const view = {
  executorSessionId: 'es_1', asOfSeq: 2, status: 'running', title: '多市场组合',
  clock: { status: 'running', scheduleKind: 'every', nextAt: 60_000, lastTickAt: 59_000, lastCause: 'bar', coalescedCount: 1, barCount: 2 },
  executors: [{ executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok' }],
  accounts: [{ accountId: 'a1', executorId: 'paper:binance:usdm', label: 'Binance Perp', mode: 'paper', venue: 'binance', equity: '1000', currency: 'USDT' }],
  actions: [], inbox: [], orders: [], fills: [], positions: [],
  portfolio: { asOfSeq: 2, currency: 'USDT', equity: '1000', unrealizedPnl: '0', exposure: '0', openOrders: 0, pendingApprovals: 0, byAccount: [] },
  approvals: [], reconcile: [],
} as never

it('renders the five-tab shell and injects the three stylesheets once', () => {
  const ui = createSessionUiState({ executorIds: ['e1'], accountIds: ['a1'] })
  const surface = mount(<ExecutorSessionSurface view={view} ui={ui} onUi={() => {}} />)
  for (const label of ['对话', '轨迹', '交易详情', '订单历史', '成交历史']) expect(surface.text()).toContain(label)
  expect(surface.query('[data-session-header]')).not.toBeNull()
  expect(document.querySelectorAll('style[data-dsh-invest-executor="ticket"]')).toHaveLength(1)
  expect(document.querySelectorAll('style[data-dsh-invest-executor="action-ui"]')).toHaveLength(1)
  expect(document.querySelectorAll('style[data-dsh-invest-executor="session-ui"]')).toHaveLength(1)
  surface.rerender(<ExecutorSessionSurface view={view} ui={ui} onUi={() => {}} />)
  expect(document.querySelectorAll('style[data-dsh-invest-executor="session-ui"]')).toHaveLength(1)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/executor-session-surface.spec.tsx`
Expected: FAIL — `executor-session.tsx` does not exist.

- [ ] **Step 3: Implement the surface**

Import only the three client packages (by package name) plus React. The style-injection guard is a module-level boolean; the three `ensure*` functions are already idempotent per document, so the boolean only avoids repeat calls, it does not replace them. Do not import `dsh-invest-executor-api` at runtime (types only) in the browser half, and do not import the clock or the loop here — both are host-only.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/executor-session-surface.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/executor-session.tsx packages/dsh-invest/tests/client/executor-session-surface.spec.tsx
git commit -m "feat(invest): expose the executor session browser surface"
```

---

### Task 6: Workbench, provider direction, and wiring guardrails

**Files:**
- Create: `packages/dsh-invest/tests/build/executor-wiring.spec.ts`
- Test: `packages/dsh-invest/tests/build/executor-wiring.spec.ts`

**Interfaces:**
- Produces: no runtime code; static guardrails only. Every assertion names the drift it catches, so a failure is a wiring decision, not a formatting diff.

- [ ] **Step 1: Write the failing test**

```ts
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '../../../..')

async function filesUnder(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await filesUnder(path))
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(path)
  }
  return out
}

describe('executor wiring guardrails', () => {
  it('keeps the executor packages out of the workbench bundle rows', async () => {
    const pkg = JSON.parse(await readFile(join(root, 'apps/dsh-invest-workbench/package.json'), 'utf8')) as {
      dependencies: Record<string, string>
    }
    const patch = await readFile(join(root, 'apps/dsh-invest-workbench/cordis.patch.yml'), 'utf8')
    for (const name of Object.keys(pkg.dependencies)) expect(name.startsWith('dsh-invest-executor')).toBe(false)
    expect(patch).not.toContain('dsh-invest-executor')
    expect(pkg.dependencies['dsh-invest']).toBe('workspace:^')
    expect(patch).toContain('name: dsh-invest')
  })

  it('does not create an executor-only integration package', async () => {
    const entries = await readdir(join(root, 'integrations'), { withFileTypes: true })
    expect(entries.filter((e) => e.isDirectory() && e.name.startsWith('dsh-invest-executor'))).toEqual([])
  })

  it('lets providers import only the contract entrypoint of the new packages', async () => {
    const integrations = join(root, 'integrations')
    for (const dir of await readdir(integrations, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue
      for (const file of await filesUnder(join(integrations, dir.name, 'src'))) {
        const text = await readFile(file, 'utf8')
        for (const match of text.matchAll(/from ['"](dsh-invest-executor[^'"]*)['"]/g)) {
          expect(match[1], file).toBe('dsh-invest-executor/contract')
        }
        expect(text, file).not.toMatch(/from ['"]dsh-invest\/src\//)
      }
    }
  })

  it('keeps packages/dsh-invest at its flat path', async () => {
    const pkg = JSON.parse(await readFile(join(root, 'packages/dsh-invest/package.json'), 'utf8')) as { name: string }
    expect(pkg.name).toBe('dsh-invest')
    await expect(readFile(join(root, 'packages/core/dsh-invest/package.json'), 'utf8')).rejects.toThrow()
  })

  it('keeps workspace packages out of dependencies and keeps util-time as the one runtime edge', async () => {
    const pkg = JSON.parse(await readFile(join(root, 'packages/dsh-invest/package.json'), 'utf8')) as {
      devDependencies: Record<string, string>
      dependencies: Record<string, string>
      files: string[]
    }
    expect(pkg.dependencies['@deepseek-ai/dsh-util-time']).toBe('0.2.2-rc.3')
    const names = [
      'dsh-invest-executor',
      'dsh-invest-executor-api',
      'dsh-invest-executor-bridge',
      'dsh-invest-executor-clock',
      'dsh-invest-executor-loop',
      'dsh-invest-executor-session',
      'dsh-invest-executor-session-format',
      'dsh-invest-executor-session-persistence',
      'dsh-invest-executor-session-persistence-jsonl',
      'dsh-invest-executor-session-projection',
      'dsh-invest-executor-session-title',
      'dsh-invest-executor-ticket',
      'dsh-invest-executor-action-ui',
      'dsh-invest-executor-session-ui',
    ]
    for (const name of names) {
      expect(pkg.devDependencies[name]).toBe('workspace:*')
      expect(pkg.dependencies[name]).toBeUndefined()
    }
    expect(pkg.files).not.toContain('node_modules')
    const esbuild = await readFile(join(root, 'packages/dsh-invest/scripts/esbuild-config.mjs'), 'utf8')
    expect(esbuild).not.toContain('dsh-invest-executor')
  })

  it('keeps the clock and the loop in the host half and out of the runtime', async () => {
    const client = join(root, 'packages/dsh-invest/src/client')
    for (const file of await filesUnder(client)) {
      const text = await readFile(file, 'utf8')
      expect(text, file).not.toMatch(/from ['"]dsh-invest-executor-(clock|loop|session-persistence)/)
    }

    const host = join(root, 'packages/dsh-invest/src/host/trading')
    const runtime = await readFile(join(host, 'executor-session-runtime.ts'), 'utf8')
    expect(runtime).toContain("from 'dsh-invest-executor-clock'")
    expect(runtime).toContain("from 'dsh-invest-executor-loop'")
    expect(runtime).toContain('createClock(')
    expect(runtime).toContain('createExecutorLoop')
    // 回归：clock 不是 runtime 自造的，也不能被 runtime 暂停/停止。
    expect(runtime).not.toContain('createExecutorClock')
    expect(runtime).not.toMatch(/\.pause\(|clock\.stop\(|clock\.start\(/)
    // 回归：BarInbox 归 loop，runtime 不再自持；pump/claim 只发生在 loop 的 turn 里。
    expect(runtime).not.toMatch(/\bBarInbox\b|createBarInbox|\.requestTick\(/)
    expect(runtime).not.toMatch(/\.pumpOne\(|\.claim\(|compose\.submit\(/)

    const compose = await readFile(join(host, 'executor-session-compose.ts'), 'utf8')
    expect(compose).toContain('createComposeExecutor')
    expect(compose).toContain('restoreInboxItems')
    expect(compose).toContain('handle.lastSeq')

    const adapter = await readFile(join(host, 'executor-adapter.ts'), 'utf8')
    expect(adapter).toContain('createExecutorWorker')
  })
})
```

- [ ] **Step 2: Run the guardrails**

Run: `pnpm --filter dsh-invest exec vitest run tests/build/executor-wiring.spec.ts`
Expected: PASS when Tasks 1–5 were done in order. `devDependencies` now carries fourteen `workspace:*` executor entries (Task 1's eleven plus clock, loop, and the JSONL persistence backend from Tasks 3–4). This is a guardrail task, not a TDD red: any FAIL here means drift, and Step 3 names the drifts it can only be. Run it once **before** Task 1 to see the intended red (`devDependencies` absent).

- [ ] **Step 3: Fix any drift the test finds**

If the workbench patch or dependencies gained an executor row, remove it: these are libraries, not bundles. If a provider imports a runtime package, change that import to `dsh-invest-executor/contract` and move the runtime use into the host adapter. If `packages/core/dsh-invest` exists, that is a move — revert it. If `src/client/**` imports the clock, the loop, or a persistence backend, that is drift too: all three are host-only, and the browser half talks to the API. If `executor-session-runtime.ts` grew a `BarInbox`, a `requestTick`, a `clock.start/stop`, or a `pumpOne`/`claim`, the ownership regressed: the loop owns all five. If `executor-adapter.ts` stopped using `createExecutorWorker`, the executor lost its own inbox and queue-only `submit`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/build/executor-wiring.spec.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Run the affected suites only**

Run:
```bash
pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-adapter.spec.ts tests/host/trading/executor-host.spec.ts tests/host/trading/executor-session-compose.spec.ts tests/host/trading/executor-session-runtime.spec.ts tests/host/trading/executor-session-pump.spec.ts tests/host/trading/market-observation-host.spec.ts tests/host/trading/executor-api-host.spec.ts tests/host/trading/executor-session-service.spec.ts tests/client/executor-session-surface.spec.tsx tests/build/executor-wiring.spec.ts
```
Expected: PASS (10 files). Do **not** run `pnpm run check:all` for this plan; the repo rule is to run only your own tests.

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/tests/build/executor-wiring.spec.ts
git commit -m "test(invest): guard executor wiring ownership"
```

---

## Cross-plan Dependencies (this plan does not modify them)

| Plan | Requirement |
|---|---|
| 00 workspace | The fourteen new package skeletons exist; `packages/dsh-invest/package.json` gains the fourteen `workspace:*` `devDependencies`, and the lockfile gains the links plus `@deepseek-ai/dsh-util-time@0.2.2-rc.3` (clock's dependency). |
| 01 session-format | Supplies `ClockSchedule`, `ComposedExecutorRef`, `ExecutorSessionHeader.clock`, `ExecutorClockTick`/`ExecutorClockCoalesced`, and the 16-group/52-type registry. `clock/tick` has no `tickSeq`; `turn/start.trigger` is `{ kind:'clock', tickSeq }`. The host must not synthesize either. |
| 02/03/04 session + persistence | `createExecutorSession`/`openExecutorSession`/`ExecutorSessionHandle` exactly as used here; JSONL persistence's `open` lock means the service must cache attached handles instead of re-opening them per request. |
| 05 projection | `projectExecutorSession(...).inbox` yields `pending|settled` rows; `projectExecutorSession(...).clock.lastTickAt` is `number | null`; those two reads are the restore/seed source. `InboxItem` should eventually gain `owner` itself (07 extends it locally). |
| 06 title | The API folds the title; this plan never synthesizes one. |
| 07 core-executor | `createExecutorWorker`, `createComposeExecutor`, `ExecutorRegistry`, `restoreInboxItems`, `nextInboxItem`, `actionCallOf`, and the queue-only `submit`/`pumpOne` split exactly as used here. Two host seams compensate for its surface: `ExecutorFactory.create` has no `append`/session id (bound through `SessionExecutorBinding`), and its registry never prunes a closed `executorId` (a closed session re-opened against the same registry throws `duplicate`). |
| 08 clock | `createClock`, `Clock`, `ClockTimers`, `start(schedule, handlers, { catchUp, lastTickAt })`, `stop`, `requestTick('bar'|'manual')`, `nextAt`, and the no-`append`/no-`pause` surface. The runtime must not stop the clock behind the loop's back. |
| 08 loop | `createExecutorLoop`, `LoopDeps` (`compose`, `clock`, `observation`, `series`, `authorize`, `risk`, `approval`), `ExecutorLoop.start(schedule, { catchUp, lastTickAt, tickSeq })`/`onBar`/`inbox`/`stop`, `InboundBar`, `MarketSeries`/`MarketQuote`/`MarketObservationPort`. The loop owns `clock/*`, `BarInbox`, and `pumpOne`. |
| 09 bridge | One Bridge per session over `service.composeOf(id)`; `listActions`/`submit`/`inbox` only. The host never hands a Bridge an executor. |
| 10 api | `createExecutorSessionApi`, `createExecutorSessionSource`-shaped `ExecutorSessionSource`, `ExecutorSessionView.clock`, `ExecutorRouteReply`, and `createExecutorSessionRoutes`. This plan's host adapter delegates path matching/SSE/body validation to it instead of duplicating them. |
| 11/12/13 client | `SessionShell` props (`view`, `ui`, `onUi`, `onDecideApproval`, `onSubmitTicket`, `busy`, `now`) and the three idempotent `ensure*Styles()` helpers. |

## Out of Scope

- A second execution path: `submit` queues, `pumpOne` executes; the runtime neither pumps nor claims.
- A per-executor clock, a per-executor loop, or a bar-close turn trigger: one session clock, one session loop, ticks only.
- Persisting bars or inboxes: the `BarInbox` is memory-only; restart rebuilds inboxes from the projection's pending `action/call` rows by target.
- A second event writer: compose and every worker share one serialized writer; a `venue/*` fact is never duplicated into `turn/*`.
- Clock `pause`/`resume`, clock-written events, and `tickSeq` on `clock/tick`.
- Provider protocol knowledge in the core: registration stays `ExecutionFacet`, and no `integrations/dsh-invest-executor-*` package is created.
