# dsh-invest-executor-session-projection

[中文](README.md) | English

The read-only projection layer for executor session logs: it folds an ordered stream of `ExecutorEvent` (ordered by `seq`) into inbox, orders / fills / positions, accounts / portfolio, approvals, reconcile and clock, then composes one `ExecutorSessionSnapshot` carrying `asOfSeq`. It only consumes an in-memory event array: no IO, and no state of its own. Its consumers are the executor core (which takes `InboxItem`), the api wire snapshot, and the core plugin's trading workspace (all read-only). It is not a Cordis plugin and is never published (`private: true`); it is a workspace-internal library exported straight from `src/index.ts`.

## Responsibility

It owns three things.

**The projection contract and registry**: the `(state, event) => state` shape of `Projection<T>`, `createProjectionRegistry` (a name-keyed registry that throws on a duplicate name and whose disposer only removes the same instance), the ordered `foldEvents`, and the single error type `ProjectionError` (`code` is only `duplicate` or `unknown`).

**Six pure folds plus one display-only aggregation**: inbox reads `action/call` / `action/result` / `action/rejected` and splits items into the `compose` bucket and `byExecutor`; trades reads `order/*` / `fill/fill` / `position/snapshot` into orders, fills and positions; accounts reads `account/snapshot`; approvals reads `risk/assess` (a row is created only for `verdict: 'ask'`) and `action/result.approval`; reconcile reads `reconcile/started|drift|assigned|resolved|failed`; clock reads `clock/*` only; `buildPortfolio` aggregates accounts + orders + approvals into per-currency display slices.

**One aggregate snapshot**: `projectExecutorSession` first validates that `seq` is strictly increasing, folds each unit independently, and composes `ExecutorSessionSnapshot` (`asOfSeq` is the last event's `seq`).

What it does not own: event schemas and payload validation (`session-format`; this package imports its types only); persistence, locking and torn-tail recovery (`session-persistence*`); claim, dispatch and execution (the runtime overlay in `dsh-invest-executor`); the `compose.actions()` capability catalog (owned by core/executor — this package derives no action catalog); the UI wire view model (that is `snapshot-map.ts` / `view.ts` in `dsh-invest-executor-api`, which flattens `clock.schedule` into `scheduleKind` and stringifies amounts); cron / rrule evaluation (this package stores `schedule` verbatim in `ClockProjectionState`).

How it fails: every malformed payload throws `ProjectionError`, and `message` starts with the `code` (`duplicate: …` / `unknown: …`), so assertions like `toThrow('duplicate')` are stable. An unrecognised `type` is not a failure: the fold returns the previous state unchanged, because historical logs legitimately contain events from other groups.

## Place in the dependency graph

| Direction | Package | Notes |
|---|---|---|
| Upstream | `dsh-invest-executor-session-format` | Event-schema types: `ExecutorEvent`, `ExecutorEventV2`, `ActionTarget`, `ClockSchedule`, `ClockTickCause`, all `import type` |
| Upstream | `dsh-invest-executor-session` | The single value import: the v2 state machine `reduceExecutorSessionStateV2` (the v2 snapshot's `state`) |
| Downstream | `dsh-invest-executor` | `InboxItem as ProjectedInboxItem`, in `src/contract.ts`, `compose.ts`, `executor-inbox.ts`, `registry.ts` |
| Downstream | `dsh-invest-executor-api` | `projectExecutorSession` (`api.ts`) and `ExecutorSessionSnapshot` (`snapshot-map.ts`) |
| Downstream | `dsh-invest` (core plugin) | `src/host/trading/executor-session-compose.ts` uses `projectExecutorSession`; `executor-adapter.ts` uses `ProjectedInboxItem` |

There is exactly one runtime import: `reduceExecutorSessionStateV2` from `dsh-invest-executor-session`; every import from `session-format` is a type and disappears after compilation. The reverse direction does not exist — this package imports neither core, api, client nor any host module.

## Public surface

### Projection contract

```ts
export interface Projection<T> {
  initialState(): T;
  apply(state: T, event: ExecutorEvent): T;
}

export interface ProjectionRegistry {
  register<T>(name: string, projection: Projection<T>): () => void;
  list(): readonly string[];
}

export class ProjectionError extends Error {
  readonly code: 'duplicate' | 'unknown';
  constructor(code: 'duplicate' | 'unknown', detail: string);
}

export function createProjectionRegistry(): ProjectionRegistry;
export function foldEvents<T>(projection: Projection<T>, events: readonly ExecutorEvent[]): T;
```

### State and view types

Everything exported from `src/types.ts` is `readonly`: `InboxItem`, `InboxStatus` (`pending` / `claimed` / `settled`), `InboxResult`, `InboxActor`, `InboxAdmission`, `InboxProjectionState`, `OrderState`, `OrderStatus`, `FillState`, `PositionState`, `TradeProjectionState`, `AccountState`, `PortfolioSlice`, `PortfolioState`, `ApprovalState`, `ReconcileState`, `ReconcileDiff`, `ClockStatus`, `ClockProjectionState`. It also re-exports format's `ActionTarget`, `ClockSchedule` and `ClockTickCause` unchanged. `InboxItem` additionally has the alias `ProjectedInboxItem` — downstream imports use that name, so do not delete it.

### Per-unit folds

```ts
export const inboxProjection: Projection<InboxProjectionState>;
export function projectInbox(events: readonly ExecutorEvent[]): InboxProjectionState;

export const tradeProjection: Projection<TradeProjectionState>;
export function projectTrades(events: readonly ExecutorEvent[]): TradeProjectionState;

export interface AccountProjectionState {
  readonly accounts: Readonly<Record<string, AccountState>>;
}
export const accountProjection: Projection<AccountProjectionState>;
export function projectAccounts(events: readonly ExecutorEvent[]): AccountProjectionState;

export const approvalProjection: Projection<readonly ApprovalState[]>;
export function projectApprovals(events: readonly ExecutorEvent[]): readonly ApprovalState[];

export const reconcileProjection: Projection<readonly ReconcileState[]>;
export function projectReconcile(events: readonly ExecutorEvent[]): readonly ReconcileState[];

export const clockProjection: Projection<ClockProjectionState>;
export function projectClock(events: readonly ExecutorEvent[]): ClockProjectionState;
```

`InboxProjectionState` is `{ items, compose, byExecutor }`: `items` is sorted by `seq`, `compose` holds compose-target items, and `byExecutor` is keyed by `executorId`. `TradeProjectionState` is three records: `{ orders, fills, positions }`.

### Aggregation

```ts
export interface ExecutorSessionSnapshot {
  readonly asOfSeq: number;
  readonly clock: ClockProjectionState;
  readonly inbox: readonly InboxItem[];
  readonly orders: Readonly<Record<string, OrderState>>;
  readonly fills: Readonly<Record<string, FillState>>;
  readonly positions: Readonly<Record<string, PositionState>>;
  readonly accounts: Readonly<Record<string, AccountState>>;
  readonly approvals: readonly ApprovalState[];
  readonly reconcile: readonly ReconcileState[];
  readonly portfolio: PortfolioState;
}

export function projectExecutorSession(events: readonly ExecutorEvent[]): ExecutorSessionSnapshot;
export function buildPortfolio(input: {
  accounts: Readonly<Record<string, AccountState>>;
  orders: Readonly<Record<string, OrderState>>;
  approvals: readonly ApprovalState[];
}): PortfolioState;
export const accountKey: (executorId: string, accountId: string, m: 'paper' | 'live') => string;
```

`snapshot.inbox` is the flat list (this is what the api reads); use `projectInbox` only when the per-owner grouping is needed. `buildPortfolio` and `accountKey` are both exported on their own: `accountKey` is exactly the key builder `buildPortfolio` uses to group accounts and orders.

### v2 projection

v2 logs use a separate entry point and do not reuse the v1 folds above:

```ts
export function projectExecutorSessionV2(
  events: readonly ExecutorEventV2[],
): ExecutorSessionSnapshotV2;
```

`ExecutorSessionSnapshotV2` is `{ asOfSeq, state, title?, agents, subscriptions, approvals, reconcile, orders, fills, book?, injects }`; the unit types live in `src/v2/types.ts`. `state` is folded by `reduceExecutorSessionStateV2` from `dsh-invest-executor-session` (invalid transitions still throw `SessionLifecycleError`) — the only runtime value import in this package. Do not copy the state machine into `src/v2/` to get back to "zero dependencies".

The per-unit rules live at the top of `src/v2/snapshot.ts` and in AGENTS. The ones most easily broken by a reader-side change:

- a pending subscribe row is rolled back entirely on `action/rejected` or a `rejected|unknown` result; open rows are untouched, and `agent-closed` / a terminal session close rows so a late accepted result cannot revive them;
- `order/unknown` is a lock; only `order/adopted` may change it, and every other order event is ignored wholesale;
- `orders` / `fills` are built from `Map`s via `Object.fromEntries`, so `__proto__` is just an ordinary own key.

## Usage

This is trimmed from the case in `tests/snapshot.spec.ts` (down to two events). The input is plain event objects and the output is directly readable:

```ts
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';

const events = [
  { seq: 1, time: 1_760_000_000_001, type: 'action/call', data: {
    actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step',
    target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' }, args: { qty: 1 },
  } },
  { seq: 2, time: 1_760_000_000_002, type: 'account/snapshot', data: {
    executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper',
    venue: 'binance', currency: 'USDT', equity: 1000, cash: 1000, balances: {},
  } },
] as const satisfies readonly ExecutorEvent[];

const snapshot = projectExecutorSession(events);
snapshot.asOfSeq;                                  // 2
snapshot.inbox[0]?.status;                         // 'pending'
snapshot.accounts['paper:binance:usdm|a1|paper']?.equity; // 1000
snapshot.portfolio.equity;                         // 1000
```

For a grouped inbox:

```ts
import { projectInbox } from 'dsh-invest-executor-session-projection';

const { items, compose, byExecutor } = projectInbox(events);
byExecutor['paper:binance:usdm']; // that executor's items; compose targets are never here
```

`projectExecutorSession` throws `ProjectionError` when `seq` repeats or goes backwards; an empty array yields `asOfSeq: 0` and an idle clock.

## Invariants

- **Pure folds**: `apply` never mutates the input state or the event array; replaying the same events yields a deeply equal snapshot, and folding a prefix equals folding that prefix directly (see "is deterministic…" in `tests/snapshot.spec.ts`).
- **Strictly increasing `seq`**: `projectExecutorSession` throws `ProjectionError('unknown', …)` for `seq <= previous`; an empty log yields `asOfSeq: 0`, the idle clock initial state and empty units.
- **`asOfSeq` is not wall-clock**: the snapshot's `asOfSeq` is the last event's `seq`; each unit's own `asOfSeq` advances only when it actually applies an event. A `clock/tick` arriving while idle is ignored and does not move `clock.asOfSeq`.
- **An unknown `type` is not an error**: the fold returns the previous state unchanged — no throw, no row.
- **Inbox**: one row per `actionId`; a duplicate `action/call` adds no row; `action/result` settles only its own `actionId` (both `accepted` and `filled` map to `accepted`); `action/rejected` creates a `settled/rejected` row even if the call was never seen, so an unknown action is never dropped; compose-target items never enter `byExecutor`. A cold fold emits only `pending` / `settled` — claim is not an event, and `claimed` exists only in core's runtime overlay.
- **Keys**: orders are keyed by `clientOrderId`, fills by `fillId`; a duplicate `fillId` is ignored outright and never double-counts a position or `filledQty`. The account key is `executorId|accountId|mode` and the position key is `executorId|accountId|mode|instrument`; `paper` and `live` never merge.
- **Order state machine**: `order/unknown` is closed only by `order/reconciled`; every other `order/*` in between returns the previous state. `order/reconciled` sets `status: 'reconciled'` and keeps `diff` in `OrderState.diff`; missing fields carry over from the existing row (`qty` / `price` / `filledQty` become 0 when neither side has them, while a missing `executorId` / `accountId` / `mode` throws).
- **Position average**: the average goes to zero when `nextQty === 0`; it keeps the snapshot average while the sign is unchanged and the source is `snapshot`; it resets to the fill price on a sign change or from a zero base; otherwise it is volume-weighted. A `position/snapshot` replaces `qty` / `avg` and sets `source: 'snapshot'`; later fills keep accumulating on top.
- **Approvals have no event of their own**: they are derived only from `risk/assess` (`verdict: 'ask'`) and `action/result.approval`; a `decided` row is never overwritten by a later result; a result without `approval` moves nothing and invents nothing.
- **Clock reads `clock/*` only**: `clock/started` resets the tick fields and counts; `clock/tick` applies only when `at > lastTickAt` (duplicate or late ticks are ignored); `clock/coalesced` changes only `coalescedCount`; `clock/stopped` is terminal, and every later clock event (including `clock/started`) is ignored. `nextAt` starts from `clock/started`; each `clock/tick` then advances it to `at + everyMs` for an `every` schedule (matching the live clock's `nextAfter(max(at, due))`), while cron / rrule still use the `clock/started` value; `barCount` is a number carried by the tick — no bar is materialised and `market/*` is never read.
- **Portfolio is display-only**: `totals` accumulates per currency and never sums across currencies; `currency` is the first slice's currency, `equity = totals[currency] ?? 0`, and `mixedCurrency` means more than one currency appeared. `openOrders` counts non-terminal statuses and `pendingApprovals` counts `status: 'pending'`. With no accounts the portfolio is empty with `asOfSeq: 0`.
- **The error code is a contract**: `ProjectionError.code` is only ever `duplicate` or `unknown`, and `message` starts with it.
- **v2 `state` comes from the state machine only**: `projectExecutorSessionV2` never assembles it; pending subscribe rows are rolled back on failure, `order/unknown` is unlocked only by `order/adopted`, and `orders` / `fills` keys (including `__proto__`) are ordinary own properties.

## Known limitations and deferred work

- **A fill cannot produce a position on its own**: the authoritative `fill/fill` payload has no `instrument` / `side` (see `FILL_KEYS` in `session-format`), so the projection records `FillState.instrument` as `''` and derives no position from such a fill — otherwise an empty instrument would be recorded as a real one. Positions come from `position/snapshot`; only fixtures that bypass format validation (the current `tests/trades.spec.ts` is one) carry `instrument` / `side`.
- **`approvalProjection` cannot fold a whole log**: this `Projection<readonly ApprovalState[]>` shape rebuilds its internal `calls` map on every `apply`, while `risk/assess` needs `calls[actionId]` left behind by a previous `action/call`. So `foldEvents(approvalProjection, events)` always returns an empty array; use `projectApprovals` for a full rebuild.
- **`reconcile/failed` always opens a new row**: it takes the same append branch as `started` / `drift`, so it does not update an existing row in place even when the payload carries `taskId`; only `assigned` / `resolved` update by `sourceSeq` / `taskId`.
- **No equity-curve projection**: the package has only two scalars — `PortfolioState.equity` (current aggregate) and `AccountState.equity` (account snapshot) — and no time series.
- **No protective projection**: `order/*` payloads may carry `kind: 'protective'` (see `ORDER_KEYS` in `session-format`), but `OrderState` has no `kind`, so protective orders are indistinguishable from ordinary ones here.

## Development

```bash
pnpm --filter dsh-invest-executor-session-projection exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-session-projection exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-session-projection exec vitest run
```

- spec: [`docs/invest/index.html`](../../../docs/invest/index.html) §08.3 (projections and cold reads), §11 (object ownership and cardinality)
- plan: [`2026-11-21-invest-executor-05-session-projection.md`](../../../docs/superpowers/plans/2026-11-21-invest-executor-05-session-projection.md)
- Neighbouring packages: `dsh-invest-executor-session-format` ([directory](../dsh-invest-executor-session-format)), `dsh-invest-executor-session-persistence-jsonl` ([directory](../dsh-invest-executor-session-persistence-jsonl)), `dsh-invest-executor` ([directory](../../core/dsh-invest-executor)), `dsh-invest-executor-api` ([directory](../../api/dsh-invest-executor-api))
