# Executor Session Projection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the pure, synchronous folds that turn an ordered executor-session event stream into inbox, orders, fills, positions, accounts, approvals, reconcile, clock, portfolio, and one `ExecutorSessionSnapshot` with `asOfSeq`.

**Architecture:** Every projection is a pure reducer `(state, event) => state` keyed by event type. A registry names reducers; `projectExecutorSession` folds each unit independently over the same immutable event array and composes one snapshot. Projections never write, never call a venue, never derive `compose.actions()` (that is a capability catalog owned by `dsh-invest-executor`), and never invent an event that is not in the log. The clock fold reads only `clock/*`: it records schedule and tick state, never materializes bars, and never reads `turn/*` or `market/*`.

**Tech Stack:** TypeScript 7, Vitest 3, `dsh-invest-executor-session-format` types only, Node `^22.19.0 || >=24.0.0`, no runtime dependency.

**Spec:** `docs/invest/index.html` §08.3/§11/§13.5.

**Spec delta:** §08.3 now includes the `clock` projection row with exactly the `ClockView` fields. This plan pins the fold-level semantics the spec leaves implicit: the idle initial state, `clock/started` resetting tick fields, the duplicate/late-tick rule, `clock/coalesced` touching only the count, and terminal `clock/stopped`. `docs/invest/index.html` is intentionally not edited in this round.

## Global Constraints

- 示例 executorId 必须沿用现有 `<mode>:<venue>:<marketType>[:<timeframe>]` 范式：`paper:binance:usdm`、`paper:binance:spot`、`live:longbridge:stock`、`paper:huatai:stock`；不要用 `e1` / `exec-*` / `executor-*` 这类合成 id。
- `compose.actions()` is a capability catalog, not a projection; never derive it here.
- Inbox is derived from `action/call` + `action/result` + `action/rejected`; claim is not an event. A cold fold therefore emits only `pending`/`settled`; `claimed` exists only as the ComposeExecutor runtime overlay.
- Orders are keyed by `clientOrderId`; fills by `fillId`. A duplicate key never creates a second row.
- Positions/accounts are keyed by `executorId|accountId|mode|instrument` / `executorId|accountId|mode`; paper and live never merge.
- Approval is derived from `risk/assess` with `verdict:'ask'` plus `action/result.approval`; there is no `approval/*` event.
- `order/unknown` stays `unknown` until `order/reconciled`; no later `order/filled` etc. may close it.
- `asOfSeq` is the last applied event `seq` or `0`; never wall-clock. Events must arrive in non-decreasing `seq` order.
- Clock state is derived only from `clock/*`. `clock/tick` is the sole source of `lastTickAt`, `lastCause`, `coalescedCount` and `barCount`; `turn/start.trigger.tickSeq` is never consulted here, and an unknown tick reference must not throw.
- The clock fold never projects bars and never reads `market/*`: `barCount` is a number carried by the tick, not a bar list. `market/observation` and `market/bar` keep their existing (non-clock) treatment.
- `nextAt` comes only from `clock/started`; the fold never evaluates a cron/rrule schedule and never derives the next occurrence.
- `clock/stopped` is terminal: every later clock event is ignored. A duplicate or late tick (`at <= lastTickAt`) is ignored, never double-counted.
- No FX conversion. Portfolio totals are additive only inside one currency.
- Package is `private: true`; cross-package imports use `workspace:*` and package names, not relative paths.
- All source/test imports use `.ts` extensions and `import type` where only types are used (`verbatimModuleSyntax`).
- Test command for every task: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/<file>.spec.ts`. Run `pnpm install` from the repo root after the first manifest change.
- This is a Node project: keep the plan-00 `vitest.config.ts` (`include: ['tests/**/*.spec.ts']`, no jsdom) and do not add a browser environment.

## Review Focus

- An action targeting executor `e1` must not appear under `e2`; a compose-target item must not appear under any executor bucket.
- A duplicate `fillId` must not double-count a position, and a duplicate `actionId` must not create a second inbox row.
- A paper account and a live account for the same instrument must remain separate in positions, accounts, and portfolio.
- A result without `approval` must not remove an unrelated pending approval.
- `order/filled` after `order/unknown` must not close the order; only `order/reconciled` does.
- A duplicate or late `clock/tick` must not move `lastTickAt` or change the counts; `clock/coalesced` must change only `coalescedCount`.
- A `clock/tick` after `clock/stopped` must be ignored, and so must a later `clock/started`: stopped is terminal.
- Replaying a prefix must produce exactly the same snapshot as folding that prefix directly, and `asOfSeq` must be that prefix's last seq.

---

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `src/types.ts` | Shared fold-state types; the one `InboxItem` shape used by core and API | `ActionTarget`, `ClockSchedule` types from session-format | `InboxItem`, `InboxStatus`, `InboxResult`, `InboxActor`, `InboxAdmission`, `OrderState`, `OrderStatus`, `FillState`, `PositionState`, `AccountState`, `ApprovalState`, `ReconcileState`, `ReconcileDiff`, `PortfolioState`, `PortfolioSlice`, `ClockStatus`, `ClockProjectionState` |
| `src/projection.ts` | Reducer contract, named registry, ordered fold, error vocabulary | — | `Projection<T>`, `ProjectionRegistry`, `ProjectionError`, `createProjectionRegistry`, `foldEvents` |
| `src/inbox.ts` | `action/call` + `action/result` + `action/rejected` → pending/settled inbox grouped by target | `types.ts`, `projection.ts` | `InboxProjectionState`, `inboxProjection`, `projectInbox` |
| `src/trades.ts` | `order/*`, `fill/*`, `position/snapshot` → orders/fills/positions | `types.ts`, `projection.ts` | `TradeProjectionState`, `tradeProjection`, `projectTrades` |
| `src/accounts.ts` | `account/snapshot` → accounts; accounts + orders + approvals → display-only portfolio | `types.ts`, `projection.ts` | `AccountProjectionState`, `accountProjection`, `projectAccounts`, `buildPortfolio` |
| `src/approvals.ts` | `risk/assess(ask)` + `action/result.approval` → approvals | `types.ts`, `projection.ts` | `approvalProjection`, `projectApprovals` |
| `src/reconcile.ts` | `reconcile/started|drift|assigned|resolved|failed` → reconcile threads | `types.ts`, `projection.ts` | `reconcileProjection`, `projectReconcile` |
| `src/clock.ts` | `clock/started|tick|coalesced|stopped` → clock schedule and tick state | `types.ts`, `projection.ts`, `dsh-invest-executor-session-format` payload types | `clockProjection`, `projectClock` |
| `src/snapshot.ts` | Compose all units into one readonly snapshot, validate seq order, set `asOfSeq` | all above | `ExecutorSessionSnapshot`, `projectExecutorSession` |
| `src/index.ts` | Package surface; no logic | all above | re-exports the names above |
| `tests/helpers/events.ts` | Event/header fixtures used by every task | session-format types | `ev`, `actionCall`, `clockStarted`, `clockTick`, `HEADER` |
| `package.json` / `tsconfig.tests.json` / `vitest.config.ts` | Workspace dependency, test-project and node-test inclusion (plan 00 owns the two tsconfigs) | — | — |

**State transitions pinned by this package**

| Unit | From | Event | To | Rule |
|---|---|---|---|---|
| inbox | `pending` | `action/result` | `settled` | only the matching `actionId`; result maps `accepted/filled → accepted` |
| inbox | `pending` | `action/rejected` | `settled/rejected` | creates the row if the call was never seen, so an unknown action is not lost |
| order | any | `order/*` | event suffix | `data.status` wins when present |
| order | `unknown` | anything except `order/reconciled` | unchanged | unknown is closed only by reconcile |
| order | any | `order/reconciled` | `reconciled` | keeps the last known diff in `OrderState.diff` |
| approval | `pending` | `action/result.approval` | `decided` | a result without `approval` leaves the row pending |
| reconcile | `drift` | `reconcile/assigned` (`sourceSeq` = drift seq) | `assigned` | taskId recorded for later `resolved` |
| reconcile | `assigned` | `reconcile/resolved` (`taskId`) | `resolved` | original diff is preserved when the resolved diff is empty |
| clock | `idle`/`running` | `clock/started` | `running` | schedule and `nextAt` from data; tick fields and counts reset |
| clock | `running` | `clock/tick` | `running` | apply only when `at > lastTickAt`; tick payload wins cause/counts |
| clock | `running` | `clock/coalesced` | `running` | only `coalescedCount = pendingCount`; no other field moves |
| clock | `running` | `clock/stopped` | `stopped` | `nextAt` becomes `null`; terminal, later events ignored |

---

**Cross-package imports:** `dsh-invest-executor` imports `InboxItem` from this package; `dsh-invest-executor-api` uses `ExecutorSessionSnapshot` and `projectExecutorSession`; `projectInbox` remains available when grouped inbox data is needed. This package imports only `dsh-invest-executor-session-format` and never imports core, API, or client.


### Task 1: Projection contract, registry, and ordered fold

**Files:**
- Create: `packages/session/dsh-invest-executor-session-projection/src/types.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/src/projection.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/tests/helpers/events.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/tests/projection.spec.ts`
- Modify: `packages/session/dsh-invest-executor-session-projection/package.json` (add `dependencies."dsh-invest-executor-session-format": "workspace:*"`)
- Modify: `packages/session/dsh-invest-executor-session-projection/tsconfig.tests.json` only if the plan-00 skeleton does not already include `tests/**/*.ts` with `types: ["node"]`

**Interfaces:**
- Consumes: `ExecutorEvent`, `ActionTarget`, `ClockSchedule`, `ClockTickCause` from `dsh-invest-executor-session-format`.
- Produces:
  - `interface Projection<T> { initialState(): T; apply(state: T, event: ExecutorEvent): T }`
  - `interface ProjectionRegistry { register<T>(name: string, projection: Projection<T>): () => void; list(): readonly string[] }`
  - `class ProjectionError extends Error { readonly code: 'duplicate' | 'unknown' }`
  - `createProjectionRegistry(): ProjectionRegistry` — insertion order; duplicate name throws; disposer deletes only the identical instance and is idempotent.
  - `foldEvents<T>(projection: Projection<T>, events: readonly ExecutorEvent[]): T` — one ordered pass; no input mutation.
  - `export type { ActionTarget }`, `export type { ClockSchedule, ClockTickCause }` so the rest of the package does not redefine those shapes.
- `InboxItem` is declared in `src/types.ts` in this task (shape below) so every later fold and `dsh-invest-executor` import the same type:
  ```ts
  export type InboxStatus = 'pending' | 'claimed' | 'settled'
  export type InboxResult = 'accepted' | 'rejected' | 'unknown'
  export type InboxActor = 'human' | 'agent' | 'loop' | 'automation'
  export type InboxAdmission = 'immediate' | 'next-step' | 'next-turn' | 'inject'
  export interface InboxItem {
    readonly actionId: string
    readonly name: string
    readonly target: ActionTarget
    readonly actor: InboxActor
    readonly admission: InboxAdmission
    readonly args: unknown
    readonly rationale?: string
    readonly status: InboxStatus
    readonly result?: InboxResult
    readonly seq: number
    readonly time: number
  }
  ```
  `args`/`rationale` are part of the item because the loop dispatches a claimed item without re-reading the log.
- `ClockStatus` and `ClockProjectionState` are also declared in `src/types.ts` in this task, so Task 6's fold and `dsh-invest-executor-api` read one shape:
  ```ts
  export type ClockStatus = 'idle' | 'running' | 'stopped'
  export interface ClockProjectionState {
    readonly status: ClockStatus
    readonly schedule: ClockSchedule | null
    readonly nextAt: number | null
    readonly lastTickAt: number | null
    readonly lastCause: ClockTickCause | null
    readonly coalescedCount: number
    readonly barCount: number
    readonly asOfSeq: number
  }
  ```

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { createProjectionRegistry, foldEvents, ProjectionError } from '../src/projection.ts';
import { ev } from './helpers/events.ts';

it('registers once and disposes idempotently', () => {
  const registry = createProjectionRegistry();
  const projection = { initialState: () => 0, apply: (state: number) => state + 1 };
  const dispose = registry.register('counter', projection);
  expect(registry.list()).toEqual(['counter']);
  expect(() => registry.register('counter', projection)).toThrow('duplicate');
  dispose();
  dispose();
  expect(registry.list()).toEqual([]);
  expect(registry.register('counter', projection)).toBeTypeOf('function');
});

it('folds every event in order and never mutates the input', () => {
  const events = [ev(1, 'title/title', { text: 'a' }), ev(2, 'title/title', { text: 'b' })];
  const seen: number[] = [];
  const count = foldEvents({
    initialState: () => 0,
    apply: (state, event) => {
      seen.push(event.seq);
      return state + 1;
    },
  }, events);
  expect(count).toBe(2);
  expect(seen).toEqual([1, 2]);
  expect(events.map((event) => event.seq)).toEqual([1, 2]);
});

it('carries a stable error code', () => {
  expect(new ProjectionError('duplicate', 'x')).toMatchObject({ code: 'duplicate', name: 'ProjectionError' });
});
```

`tests/helpers/events.ts` is created in this step:

```ts
import type {
  ActionTarget,
  ClockSchedule,
  ExecutorEvent,
  ExecutorSessionHeader,
} from 'dsh-invest-executor-session-format';

export function ev(seq: number, type: string, data: unknown): ExecutorEvent {
  return { seq, time: 1_760_000_000_000 + seq, type: type as ExecutorEvent['type'], data };
}

export function actionCall(seq: number, actionId: string, target: ActionTarget, overrides: { admission?: string; name?: string } = {}): ExecutorEvent {
  return ev(seq, 'action/call', {
    actionId,
    name: overrides.name ?? 'order.place',
    actor: 'human',
    admission: overrides.admission ?? 'next-step',
    target,
    args: { qty: 1 },
    rationale: 'test',
  });
}

export const EVERY_MINUTE: ClockSchedule = { kind: 'every', everyMs: 60_000 };

export function clockStarted(seq: number, nextAt: number, schedule: ClockSchedule = EVERY_MINUTE): ExecutorEvent {
  return ev(seq, 'clock/started', { schedule, nextAt });
}

export function clockTick(
  seq: number,
  at: number,
  overrides: {
    scheduledAt?: number;
    cause?: 'schedule' | 'bar' | 'restart' | 'manual';
    coalescedCount?: number;
    barCount?: number;
  } = {},
): ExecutorEvent {
  return ev(seq, 'clock/tick', {
    at,
    scheduledAt: overrides.scheduledAt ?? at,
    cause: overrides.cause ?? 'schedule',
    coalescedCount: overrides.coalescedCount ?? 0,
    barCount: overrides.barCount ?? 0,
  });
}

export const HEADER: ExecutorSessionHeader = {
  type: 'executor-session',
  version: 1,
  executorSessionId: 'es_1',
  createdAt: 1_760_000_000_000,
  origin: 'agent',
  clock: { schedule: EVERY_MINUTE },
  compose: {
    executors: [
      { executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', accountRef: 'vault:paper' },
      { executorId: 'live:longbridge:stock', pluginId: 'longbridge', kind: 'hk', mode: 'live', accountId: 'a2', venue: 'longbridge', accountRef: 'vault:live' },
    ],
  },
  risk: { mode: 'human-approval', limits: {} },
};
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/projection.spec.ts`
Expected: FAIL — `../src/projection.ts` cannot be resolved.

- [ ] **Step 3: Implement `src/types.ts` and `src/projection.ts`**

In `projection.ts`, keep `Projection<T>` structural so tests and plugins pass object literals. Use `Map<string, Projection<unknown>>`; `register` throws `ProjectionError('duplicate', \`projection "${name}" is already registered\`)`; the disposer deletes only when `map.get(name) === projection as Projection<unknown>`. `ProjectionError` sets `this.name = 'ProjectionError'` and starts its message with the code. `foldEvents` is a `for (const event of events) state = projection.apply(state, event)` loop. Add the `dependencies` entry and test-project include, then run `pnpm install` from the repo root so the workspace link exists.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/projection.spec.ts`
Expected: PASS — 3 tests.

- [ ] **Step 5: Typecheck and commit**

Run: `pnpm --filter dsh-invest-executor-session-projection run typecheck`
Expected: PASS.

```bash
git add packages/session/dsh-invest-executor-session-projection
git commit -m "feat(executor): add projection registry and ordered fold"
```

---

### Task 2: Inbox fold, target grouping, and action identity

**Files:**
- Create: `packages/session/dsh-invest-executor-session-projection/src/inbox.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/tests/inbox.spec.ts`
- Modify: `packages/session/dsh-invest-executor-session-projection/src/index.ts` (export `inbox.ts`)

**Interfaces:**
- Consumes: `ActionTarget`, `InboxItem`, `ev`/`actionCall`.
- Produces:
  - `interface InboxProjectionState { items: readonly InboxItem[]; byExecutor: Readonly<Record<string, readonly InboxItem[]>>; compose: readonly InboxItem[] }`
  - `const inboxProjection: Projection<InboxProjectionState>`
  - `projectInbox(events: readonly ExecutorEvent[]): InboxProjectionState`
- `items` is ordered by `seq`. `compose[]` holds `{kind:'compose'}` targets; `byExecutor[executorId]` holds only executor targets. A duplicate `actionId` call is ignored (first call wins). `action/result` updates only its own `actionId`. `action/rejected` without a prior call creates a settled/rejected row with `seq` from the rejected event. A call with a missing/unknown target shape throws `ProjectionError('unknown', ...)`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { projectInbox } from '../src/inbox.ts';
import { ProjectionError } from '../src/projection.ts';
import { actionCall, ev } from './helpers/events.ts';

const E1 = { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } as const;
const E2 = { kind: 'executor', executorId: 'live:longbridge:stock', accountId: 'a2' } as const;

it('groups inbox by target and never invents a claim event', () => {
  const state = projectInbox([
    actionCall(1, 'a', E1),
    actionCall(2, 'b', E2),
    ev(3, 'action/result', { actionId: 'a', status: 'accepted' }),
  ]);
  expect(state.byExecutor.e1?.map((item) => item.actionId)).toEqual(['a']);
  expect(state.byExecutor.e2?.map((item) => item.actionId)).toEqual(['b']);
  expect(state.items.find((item) => item.actionId === 'a')).toMatchObject({ status: 'settled', result: 'accepted', args: { qty: 1 } });
  expect(state.items.find((item) => item.actionId === 'b')).toMatchObject({ status: 'pending' });
});

it('keeps compose actions out of executor buckets', () => {
  const state = projectInbox([actionCall(1, 'pause', { kind: 'compose' }, { name: 'compose.pause' })]);
  expect(state.compose.map((item) => item.actionId)).toEqual(['pause']);
  expect(state.byExecutor).toEqual({});
});

it('keeps a rejected unknown action instead of dropping it', () => {
  const state = projectInbox([ev(1, 'action/rejected', { actionId: 'x', name: 'order.place', target: E1, actor: 'agent', admission: 'next-step', args: {}, code: 'unknown-action' })]);
  expect(state.items[0]).toMatchObject({ actionId: 'x', status: 'settled', result: 'rejected', seq: 1 });
});

it('ignores a duplicate call and a result for an unknown action', () => {
  const state = projectInbox([actionCall(1, 'a', E1), actionCall(2, 'a', E1), ev(3, 'action/result', { actionId: 'missing', status: 'accepted' })]);
  expect(state.items).toHaveLength(1);
  expect(state.items[0]?.seq).toBe(1);
});

it('rejects an action call without a target', () => {
  expect(() => projectInbox([ev(1, 'action/call', { actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step', args: {} })]))
    .toThrow(ProjectionError);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/inbox.spec.ts`
Expected: FAIL — `projectInbox` is not exported.

- [ ] **Step 3: Implement `inboxProjection`**

Use `Map<string, InboxItem>` internally so duplicate `actionId` is O(1), then rebuild `items` sorted by `seq`. `byExecutor` and `compose` are rebuilt on every apply (immutable). `time` is the `action/call` event time, or the `action/rejected` event time when that event creates the row. For `action/result`, map `status` through `accepted|filled → accepted`, `rejected → rejected`, `unknown → unknown`; anything else throws `ProjectionError('unknown', ...)`. `action/rejected` sets `result:'rejected'` and `status:'settled'`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/inbox.spec.ts`
Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-projection/src/inbox.ts packages/session/dsh-invest-executor-session-projection/src/index.ts packages/session/dsh-invest-executor-session-projection/tests/inbox.spec.ts
git commit -m "feat(executor): project inbox from action events"
```

---

### Task 3: Orders, fills, and positions

**Files:**
- Create: `packages/session/dsh-invest-executor-session-projection/src/trades.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/tests/trades.spec.ts`

**Interfaces:**
- Consumes: `OrderState`, `FillState`, `PositionState`, `ev`, `actionCall`.
- Produces:
  - `interface TradeProjectionState { orders: Readonly<Record<string, OrderState>>; fills: Readonly<Record<string, FillState>>; positions: Readonly<Record<string, PositionState>> }`
  - `const tradeProjection: Projection<TradeProjectionState>`
  - `projectTrades(events: readonly ExecutorEvent[]): TradeProjectionState`
- `type OrderStatus = 'intent' | 'submitted' | 'ack' | 'partial' | 'filled' | 'canceled' | 'rejected' | 'expired' | 'unknown' | 'reconciled'`.
- `OrderState`: `clientOrderId, executorId, accountId, mode, status: OrderStatus, qty, price, filledQty, venueOrderId?, diff: readonly ReconcileDiff[], asOfSeq`.
- `FillState`: `fillId, clientOrderId, executorId, accountId, mode, instrument, side:'buy'|'sell', qty, price, fee, source:'session'|'external'|'reconciled', asOfSeq`.
- `PositionState`: `executorId, accountId, mode, instrument, qty, avg, source:'fill'|'snapshot', asOfSeq`.
- Position key is `${executorId}|${accountId}|${mode}|${instrument}`. A later `position/snapshot` replaces `qty/avg` and sets `source:'snapshot'`; a later fill applies the signed quantity to that snapshot.
- `order/reconciled` sets `status:'reconciled'` and stores `diff` (default `[]`); `unknown` ignores every other order event.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { projectTrades } from '../src/trades.ts';
import { ev } from './helpers/events.ts';

const ORDER = { clientOrderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', instrument: 'BTCUSDT', qty: 1, price: 100 } as const;

function fill(seq: number, fillId: string, overrides: { mode?: 'paper' | 'live'; accountId?: string; qty?: number; side?: 'buy' | 'sell' } = {}) {
  return ev(seq, 'fill/fill', {
    fillId,
    clientOrderId: 'c1',
    executorId: 'paper:binance:usdm',
    accountId: overrides.accountId ?? 'a1',
    mode: overrides.mode ?? 'paper',
    instrument: 'BTCUSDT',
    side: overrides.side ?? 'buy',
    qty: overrides.qty ?? 0.4,
    price: 100,
    fee: 0.04,
    source: 'session',
  });
}

it('keeps unknown open until order/reconciled and dedupes fills', () => {
  const events = [
    ev(1, 'order/intent', { ...ORDER, status: 'unknown' }),
    ev(2, 'order/filled', ORDER),
    fill(3, 'f1'),
    fill(4, 'f1'),
  ];
  const state = projectTrades(events);
  expect(state.orders.c1).toMatchObject({ status: 'unknown', filledQty: 0 });
  expect(Object.keys(state.fills)).toEqual(['f1']);
  expect(state.positions['e1|a1|paper|BTCUSDT']).toMatchObject({ qty: 0.4, avg: 100, source: 'fill' });

  const closed = projectTrades([...events, ev(5, 'order/reconciled', { clientOrderId: 'c1', diff: [{ field: 'qty', local: '0', external: '0.4' }], resolvedBy: 'agent' })]);
  expect(closed.orders.c1).toMatchObject({ status: 'reconciled', diff: [{ field: 'qty', local: '0', external: '0.4' }] });
});

it('keeps paper and live positions separate', () => {
  const state = projectTrades([fill(1, 'f1'), fill(2, 'f2', { mode: 'live', accountId: 'a2', qty: 0.2 })]);
  expect(Object.keys(state.positions).sort()).toEqual(['e1|a1|paper|BTCUSDT', 'e1|a2|live|BTCUSDT']);
  expect(state.positions['e1|a2|live|BTCUSDT']?.qty).toBe(0.2);
});

it('lets a position snapshot replace a fill-derived position, then accumulates later fills', () => {
  const state = projectTrades([
    fill(1, 'f1', { qty: 0.4 }),
    ev(2, 'position/snapshot', { executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', instrument: 'BTCUSDT', qty: 2, avg: 110 }),
    fill(3, 'f2', { qty: 0.5 }),
  ]);
  expect(state.positions['e1|a1|paper|BTCUSDT']).toMatchObject({ qty: 2.5, avg: 110, source: 'snapshot' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/trades.spec.ts`
Expected: FAIL — `projectTrades` is not exported.

- [ ] **Step 3: Implement the trade fold**

Read the event type suffix (`type.slice('order/'.length)`) and use `data.status` when it is a string. For `order/reconciled`, keep `diff` from data. For fills, return the previous state unchanged if `fillId` already exists. Position math: `signed = side === 'sell' ? -qty : qty`; `nextQty = prevQty + signed`; when `nextQty === 0` set `avg = 0`; when the sign changes, reset `avg` to the fill price; otherwise `avg = (prevQty * prevAvg + signed * price) / nextQty`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/trades.spec.ts`
Expected: PASS — 3 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-projection/src/trades.ts packages/session/dsh-invest-executor-session-projection/tests/trades.spec.ts
git commit -m "feat(executor): project orders, fills, and positions"
```

---

### Task 4: Accounts and display-only portfolio

**Files:**
- Create: `packages/session/dsh-invest-executor-session-projection/src/accounts.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/tests/accounts.spec.ts`

**Interfaces:**
- Consumes: `AccountState`, `PortfolioState`, `PortfolioSlice`, `OrderState`, `ApprovalState`, `ev`.
- Produces:
  - `interface AccountProjectionState { accounts: Readonly<Record<string, AccountState>> }`
  - `const accountProjection: Projection<AccountProjectionState>`
  - `projectAccounts(events: readonly ExecutorEvent[]): AccountProjectionState`
  - `buildPortfolio(input: { accounts: Readonly<Record<string, AccountState>>; orders: Readonly<Record<string, OrderState>>; approvals: readonly ApprovalState[] }): PortfolioState`
- `AccountState`: `executorId, accountId, mode, venue, currency, equity, cash, balances: Readonly<Record<string, number>>, asOfSeq`.
- Account key is `${executorId}|${accountId}|${mode}`. `account/snapshot` requires `executorId/accountId/mode/venue/currency/equity`; a missing required field throws `ProjectionError('unknown', ...)`.
- `PortfolioState`: `asOfSeq, currency, equity, mixedCurrency, totals: Readonly<Record<string, number>>, slices: readonly PortfolioSlice[]`.
- `buildPortfolio` never converts currency: `totals[currency] += equity`; `currency` is the first slice's currency in account-key order; `equity = totals[currency] ?? 0`; `mixedCurrency = Object.keys(totals).length > 1`. `openOrders` counts orders whose status is not `filled|canceled|rejected|expired|reconciled`; `pendingApprovals` counts approvals with `status:'pending'`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { buildPortfolio, projectAccounts } from '../src/accounts.ts';
import { ProjectionError } from '../src/projection.ts';
import { ev } from './helpers/events.ts';

const PAPER = { executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', venue: 'binance', currency: 'USDT', equity: 1000, cash: 800, balances: { BTC: 0.1 } } as const;
const LIVE = { executorId: 'paper:binance:usdm', accountId: 'a2', mode: 'live', venue: 'binance', currency: 'USDT', equity: 500, cash: 500, balances: {} } as const;
const HK = { executorId: 'live:longbridge:stock', accountId: 'a3', mode: 'live', venue: 'longbridge', currency: 'HKD', equity: 700, cash: 700, balances: {} } as const;

it('keeps paper and live accounts separate and adds only inside one currency', () => {
  const { accounts } = projectAccounts([ev(1, 'account/snapshot', PAPER), ev(2, 'account/snapshot', LIVE), ev(3, 'account/snapshot', HK)]);
  expect(Object.keys(accounts)).toEqual(['e1|a1|paper', 'e1|a2|live', 'e2|a3|live']);

  const portfolio = buildPortfolio({ accounts, orders: {}, approvals: [] });
  expect(portfolio.totals).toEqual({ USDT: 1500, HKD: 700 });
  expect(portfolio.equity).toBe(1500);
  expect(portfolio.currency).toBe('USDT');
  expect(portfolio.mixedCurrency).toBe(true);
  expect(portfolio.slices.find((slice) => slice.accountId === 'a3')).toMatchObject({ currency: 'HKD', equity: 700 });
});

it('counts open orders and pending approvals without merging accounts', () => {
  const { accounts } = projectAccounts([ev(1, 'account/snapshot', PAPER)]);
  const portfolio = buildPortfolio({
    accounts,
    orders: {
      c1: { clientOrderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', status: 'ack', qty: 1, price: 100, filledQty: 0, diff: [], asOfSeq: 2 },
      c2: { clientOrderId: 'c2', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', status: 'filled', qty: 1, price: 100, filledQty: 1, diff: [], asOfSeq: 3 },
    },
    approvals: [{ actionId: 'a', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' }, name: 'order.place', actor: 'human', admission: 'next-step', policy: 'human-approval', deadline: 1, status: 'pending', seq: 4 }],
  });
  expect(portfolio.slices[0]).toMatchObject({ openOrders: 1, pendingApprovals: 1, equity: 1000 });
});

it('rejects an account snapshot without a mode', () => {
  expect(() => projectAccounts([ev(1, 'account/snapshot', { executorId: 'paper:binance:usdm', accountId: 'a1', venue: 'binance', currency: 'USDT', equity: 1 })])).toThrow(ProjectionError);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/accounts.spec.ts`
Expected: FAIL — `projectAccounts` is not exported.

- [ ] **Step 3: Implement accounts and portfolio**

`accountProjection` replaces the whole account record per snapshot (snapshots are authoritative; no partial merge). `buildPortfolio` iterates account keys in insertion order, builds one slice per account, groups orders by `executorId|accountId|mode`, and groups approvals by executor target (`compose` approval is not attached to an account slice).

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/accounts.spec.ts`
Expected: PASS — 3 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-projection/src/accounts.ts packages/session/dsh-invest-executor-session-projection/tests/accounts.spec.ts
git commit -m "feat(executor): project accounts and portfolio without FX"
```

---

### Task 5: Approvals and reconcile threads

**Files:**
- Create: `packages/session/dsh-invest-executor-session-projection/src/approvals.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/src/reconcile.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/tests/approvals-reconcile.spec.ts`

**Interfaces:**
- Consumes: `ApprovalState`, `ReconcileState`, `ReconcileDiff`, `actionCall`, `ev`.
- Produces:
  - `const approvalProjection: Projection<readonly ApprovalState[]>`
  - `projectApprovals(events: readonly ExecutorEvent[]): readonly ApprovalState[]`
  - `const reconcileProjection: Projection<readonly ReconcileState[]>`
  - `projectReconcile(events: readonly ExecutorEvent[]): readonly ReconcileState[]`
- `ApprovalState`: `actionId, target, name, actor, admission, policy, deadline, status:'pending'|'decided', outcome?: 'approved'|'rejected'|'timeout', decidedBy?, decidedAt?, decisionSource?: 'human'|'agent'|'timeout'|'policy', seq`.
  - `risk/assess` with `verdict:'ask'` creates one pending row per `actionId`; duplicate asks update `policy/deadline` only while pending.
  - `action/result` with an `approval` field decides only its own `actionId`; a result without `approval` leaves the row pending.
  - A decision is never overwritten by a later decision (`decided` wins silently).
- `ReconcileState`: `key, status: 'started'|'drift'|'assigned'|'resolved'|'failed', executorId, accountId, instrument?, diff: readonly ReconcileDiff[], source?, severity?, requiresAgent?, taskId?, resolvedBy?, asOfSeq`.
  - `reconcile/drift|started|failed` opens a row keyed `${executorId}|${accountId}|${instrument ?? '*'}|${seq}`.
  - `reconcile/assigned` finds the row whose `seq === data.sourceSeq`; records `taskId`, sets `assigned`.
  - `reconcile/resolved` finds the row by `taskId`; sets `resolved`, preserves the original `diff` when the resolved event's `diff` is empty.
- No `approval/*` event type is read or produced.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { projectApprovals } from '../src/approvals.ts';
import { projectReconcile } from '../src/reconcile.ts';
import { actionCall, ev } from './helpers/events.ts';

const E1 = { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } as const;
const ASK = { actionId: 'a', verdict: 'ask', policy: 'human-approval', deadline: 1000 } as const;

it('leaves a pending approval alone when a result has no approval field', () => {
  const approvals = projectApprovals([actionCall(1, 'a', E1), ev(2, 'risk/assess', ASK), ev(3, 'action/result', { actionId: 'a', status: 'accepted' })]);
  expect(approvals).toHaveLength(1);
  expect(approvals[0]).toMatchObject({ actionId: 'a', status: 'pending', policy: 'human-approval' });
});

it('decides the approval from action/result.approval, never from an approval event', () => {
  const approval = { outcome: 'rejected', decidedBy: 'u1', decidedAt: 900, decisionSource: 'human', policy: 'human-approval', deadline: 1000 } as const;
  const events = [actionCall(1, 'a', E1), ev(2, 'risk/assess', ASK), ev(3, 'action/result', { actionId: 'a', status: 'rejected', approval })];
  expect(projectApprovals(events)[0]).toMatchObject({ actionId: 'a', status: 'decided', outcome: 'rejected', decidedBy: 'u1' });
  const later = projectApprovals([...events, ev(4, 'action/result', { actionId: 'a', status: 'accepted', approval: { ...approval, outcome: 'approved' } })]);
  expect(later[0]).toMatchObject({ outcome: 'rejected' });
});

it('records timeout as a decision source with outcome timeout', () => {
  const approvals = projectApprovals([actionCall(1, 'a', E1), ev(2, 'risk/assess', ASK), ev(3, 'action/result', { actionId: 'a', status: 'rejected', approval: { outcome: 'timeout', decidedBy: 'policy', decidedAt: 1000, decisionSource: 'timeout', policy: 'human-approval', deadline: 1000 } })]);
  expect(approvals[0]).toMatchObject({ outcome: 'timeout', decisionSource: 'timeout' });
});

it('never invents an approval from a bare result', () => {
  expect(projectApprovals([actionCall(1, 'a', E1), ev(2, 'action/result', { actionId: 'a', status: 'accepted' })])).toEqual([]);
});

it('keeps the original reconcile diff through assigned and resolved', () => {
  const drift = ev(1, 'reconcile/drift', {
    executorId: 'paper:binance:usdm', accountId: 'a1', instrument: 'BTCUSDT', trigger: 'periodic', source: 'external', severity: 'high', requiresAgent: true,
    diff: [{ field: 'qty', local: '1', external: '2' }],
  });
  const assigned = ev(2, 'reconcile/assigned', { taskId: 't1', sessionId: 's1', sourceSeq: 1, slaMs: 2000 });
  const resolved = ev(3, 'reconcile/resolved', { taskId: 't1', resolvedBy: 'agent', diff: [], repair: {} });
  const threads = projectReconcile([drift, assigned, resolved]);
  expect(threads).toHaveLength(1);
  expect(threads[0]).toMatchObject({
    status: 'resolved', taskId: 't1', resolvedBy: 'agent',
    diff: [{ field: 'qty', local: '1', external: '2' }],
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/approvals-reconcile.spec.ts`
Expected: FAIL — both modules are missing.

- [ ] **Step 3: Implement the two folds**

Approvals: `action/result` without `approval` returns state unchanged even if a pending row exists. Decision mapping: `approval.outcome` is one of `approved|rejected|timeout`; `decisionSource` defaults to `human`. Reconcile: a row's `seq` is the opening event's seq; `assigned` updates the row with `sourceSeq`; `resolved` updates by `taskId`; `failed` updates by `taskId` or opens a failed row. Preserve `diff` if the incoming diff is empty.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/approvals-reconcile.spec.ts`
Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-projection/src/approvals.ts packages/session/dsh-invest-executor-session-projection/src/reconcile.ts packages/session/dsh-invest-executor-session-projection/tests/approvals-reconcile.spec.ts
git commit -m "feat(executor): project approvals and reconcile threads"
```

---

### Task 6: Clock fold, aggregate snapshot, replay determinism, and package surface

**Files:**
- Create: `packages/session/dsh-invest-executor-session-projection/src/clock.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/tests/clock.spec.ts`
- Create: `packages/session/dsh-invest-executor-session-projection/src/snapshot.ts`
- Modify: `packages/session/dsh-invest-executor-session-projection/src/index.ts` (re-export everything)
- Create: `packages/session/dsh-invest-executor-session-projection/tests/snapshot.spec.ts`

**Interfaces:**
- Consumes: every unit above, plus `ClockProjectionState` from `types.ts` and `ExecutorClockStarted`/`ExecutorClockTick`/`ExecutorClockCoalesced` from session-format.
- Produces:
  - `const clockProjection: Projection<ClockProjectionState>`
  - `projectClock(events: readonly ExecutorEvent[]): ClockProjectionState`
  - `interface ExecutorSessionSnapshot { asOfSeq: number; clock: ClockProjectionState; inbox: readonly InboxItem[]; orders: Readonly<Record<string, OrderState>>; fills: Readonly<Record<string, FillState>>; positions: Readonly<Record<string, PositionState>>; accounts: Readonly<Record<string, AccountState>>; approvals: readonly ApprovalState[]; reconcile: readonly ReconcileState[]; portfolio: PortfolioState }`
  - `projectExecutorSession(events: readonly ExecutorEvent[]): ExecutorSessionSnapshot`
- `projectExecutorSession` throws `ProjectionError('unknown', ...)` when a `seq` is not strictly greater than the previous one; empty input yields `asOfSeq: 0`, `clock` at its idle initial state, and empty units. `portfolio` is built from the folded accounts, orders, and approvals.
- `snapshot.inbox` is the flat item list (the shape the API reads); use `projectInbox(events)` when the executor grouping or the compose bucket is needed.
- The clock fold applies exactly four transitions; every other event type returns the state unchanged:
  1. `clock/started` → `status:'running'`, `schedule`/`nextAt` from the payload, tick fields `null`, counts `0`.
  2. `clock/tick` while running and `at > lastTickAt` → `lastTickAt:at`, `lastCause:cause`, `coalescedCount`, `barCount` from the payload; `schedule`/`nextAt` untouched.
  3. `clock/coalesced` while running → only `coalescedCount = pendingCount`.
  4. `clock/stopped` → `status:'stopped'`, `nextAt:null`, last tick and counts preserved.
  A stopped clock ignores every later clock event, including `clock/started`; a tick while `idle` is ignored. `asOfSeq` moves only when the fold actually applies an event.

- [ ] **Step 1: Write the failing clock test**

```ts
import { expect, it } from 'vitest';
import { clockProjection, projectClock } from '../src/clock.ts';
import { projectExecutorSession } from '../src/snapshot.ts';
import { clockStarted, clockTick, ev } from './helpers/events.ts';

it('starts idle and folds a started clock', () => {
  expect(clockProjection.initialState()).toEqual({
    status: 'idle',
    schedule: null,
    nextAt: null,
    lastTickAt: null,
    lastCause: null,
    coalescedCount: 0,
    barCount: 0,
    asOfSeq: 0,
  });

  const state = projectClock([clockStarted(1, 60_000)]);
  expect(state).toMatchObject({
    status: 'running',
    nextAt: 60_000,
    lastTickAt: null,
    lastCause: null,
    coalescedCount: 0,
    barCount: 0,
    asOfSeq: 1,
  });
  expect(state.schedule).toEqual({ kind: 'every', everyMs: 60_000 });
});

it('takes lastTickAt, cause and counts from the tick only', () => {
  const state = projectClock([
    clockStarted(1, 60_000),
    clockTick(2, 60_000, { cause: 'schedule', coalescedCount: 0, barCount: 0 }),
    clockTick(3, 120_000, { cause: 'bar', coalescedCount: 1, barCount: 2 }),
  ]);
  expect(state).toMatchObject({
    status: 'running',
    nextAt: 60_000,
    lastTickAt: 120_000,
    lastCause: 'bar',
    coalescedCount: 1,
    barCount: 2,
    asOfSeq: 3,
  });
});

it('ignores a duplicate or late tick instead of double counting', () => {
  const first = projectClock([
    clockStarted(1, 60_000),
    clockTick(2, 60_000, { barCount: 1 }),
  ]);
  expect(first).toMatchObject({ lastTickAt: 60_000, barCount: 1, asOfSeq: 2 });

  const duplicate = projectClock([
    clockStarted(1, 60_000),
    clockTick(2, 60_000, { barCount: 1 }),
    clockTick(3, 60_000, { barCount: 9 }),
  ]);
  expect(duplicate).toEqual(first);

  const late = projectClock([
    clockStarted(1, 60_000),
    clockTick(2, 120_000, { barCount: 2 }),
    clockTick(3, 60_000, { barCount: 9 }),
  ]);
  expect(late).toMatchObject({ lastTickAt: 120_000, barCount: 2, asOfSeq: 2 });
});

it('lets a coalesced event update only the count', () => {
  const state = projectClock([
    clockStarted(1, 60_000),
    clockTick(2, 60_000, { cause: 'bar', barCount: 1 }),
    ev(3, 'clock/coalesced', { at: 90_000, scheduledAt: 90_000, cause: 'schedule', pendingCount: 3 }),
  ]);
  expect(state).toMatchObject({
    status: 'running',
    nextAt: 60_000,
    lastTickAt: 60_000,
    lastCause: 'bar',
    coalescedCount: 3,
    barCount: 1,
    asOfSeq: 3,
  });

  const afterTick = projectClock([
    clockStarted(1, 60_000),
    clockTick(2, 60_000, { cause: 'bar', barCount: 1 }),
    ev(3, 'clock/coalesced', { at: 90_000, scheduledAt: 90_000, cause: 'schedule', pendingCount: 3 }),
    clockTick(4, 120_000, { cause: 'schedule', coalescedCount: 2, barCount: 0 }),
  ]);
  expect(afterTick).toMatchObject({ coalescedCount: 2, barCount: 0, lastTickAt: 120_000, asOfSeq: 4 });
});

it('treats stopped as terminal', () => {
  const stopped = projectClock([
    clockStarted(1, 60_000),
    clockTick(2, 60_000, { barCount: 1 }),
    ev(3, 'clock/stopped', { reason: 'session-stopped' }),
  ]);
  expect(stopped).toMatchObject({
    status: 'stopped',
    nextAt: null,
    lastTickAt: 60_000,
    barCount: 1,
    asOfSeq: 3,
  });

  const later = projectClock([
    clockStarted(1, 60_000),
    clockTick(2, 60_000, { barCount: 1 }),
    ev(3, 'clock/stopped', { reason: 'session-stopped' }),
    clockTick(4, 120_000, { barCount: 9 }),
    clockStarted(5, 180_000),
    ev(6, 'clock/coalesced', { at: 1, scheduledAt: 1, cause: 'schedule', pendingCount: 1 }),
  ]);
  expect(later).toEqual(stopped);
});

it('ignores a turn that references a tick the clock never emitted', () => {
  const state = projectClock([
    clockStarted(1, 60_000),
    ev(2, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 99 } }),
  ]);
  expect(state).toMatchObject({ status: 'running', asOfSeq: 1, lastTickAt: null });

  const snapshot = projectExecutorSession([
    clockStarted(1, 60_000),
    ev(2, 'turn/start', { turn: 1, trigger: { kind: 'clock', tickSeq: 99 } }),
  ]);
  expect(snapshot.asOfSeq).toBe(2);
  expect(snapshot.clock).toMatchObject({ status: 'running', lastTickAt: null, barCount: 0, asOfSeq: 1 });
});

it('never turns market events into clock counts', () => {
  const state = projectClock([
    clockStarted(1, 60_000),
    ev(2, 'market/bar', {
      venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', closeTime: 1, price: 2,
    }),
    ev(3, 'market/observation', {
      venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', price: 2,
    }),
  ]);
  expect(state).toMatchObject({
    lastTickAt: null,
    lastCause: null,
    coalescedCount: 0,
    barCount: 0,
    asOfSeq: 1,
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/clock.spec.ts`
Expected: FAIL — `../src/clock.ts` cannot be resolved.

- [ ] **Step 3: Write the failing snapshot test**

Create `tests/snapshot.spec.ts` with the clock section; it must keep the five existing cases and add one:

```ts
import { expect, it } from 'vitest';
import * as projection from '../src/index.ts';
import { ProjectionError } from '../src/projection.ts';
import { projectExecutorSession } from '../src/snapshot.ts';
import { actionCall, clockStarted, clockTick, ev } from './helpers/events.ts';

const E1 = { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } as const;

const EVENTS = [
  actionCall(1, 'a', E1),
  ev(2, 'risk/assess', { actionId: 'a', verdict: 'ask', policy: 'human-approval', deadline: 1000 }),
  ev(3, 'action/result', { actionId: 'a', status: 'rejected', approval: { outcome: 'rejected', decidedBy: 'u', decidedAt: 3, decisionSource: 'human', policy: 'human-approval', deadline: 1000 } }),
  ev(4, 'order/intent', { clientOrderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', instrument: 'BTCUSDT', qty: 1, price: 100, status: 'unknown' }),
  ev(5, 'account/snapshot', { executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', venue: 'binance', currency: 'USDT', equity: 1000, cash: 1000, balances: {} }),
  clockStarted(6, 60_000),
  clockTick(7, 60_000, { cause: 'schedule', coalescedCount: 0, barCount: 1 }),
];

it('composes every section with the last seq', () => {
  const snapshot = projectExecutorSession(EVENTS);
  expect(snapshot.asOfSeq).toBe(7);
  expect(snapshot.inbox).toHaveLength(1);
  expect(snapshot.orders.c1?.status).toBe('unknown');
  expect(snapshot.approvals[0]?.outcome).toBe('rejected');
  expect(snapshot.accounts['e1|a1|paper']?.equity).toBe(1000);
  expect(snapshot.portfolio.equity).toBe(1000);
});

it('keeps the clock in the snapshot without projecting bars', () => {
  const snapshot = projectExecutorSession(EVENTS);
  expect(snapshot.clock).toMatchObject({
    status: 'running', nextAt: 60_000, lastTickAt: 60_000, lastCause: 'schedule',
    coalescedCount: 0, barCount: 1, asOfSeq: 7,
  });
  expect(snapshot.clock.schedule).toEqual({ kind: 'every', everyMs: 60_000 });
  expect(snapshot).not.toHaveProperty('bars');
});

it('is deterministic and a prefix has that prefix last seq', () => {
  expect(projectExecutorSession([...EVENTS])).toEqual(projectExecutorSession(EVENTS));
  const prefix = projectExecutorSession(EVENTS.slice(0, 3));
  expect(prefix.asOfSeq).toBe(3);
  expect(prefix.inbox[0]).toMatchObject({ status: 'settled', result: 'rejected' });
  expect(prefix.orders).toEqual({});
  expect(prefix.clock).toMatchObject({ status: 'idle', asOfSeq: 0 });
  expect(projection.projectInbox(EVENTS).items).toEqual(projectExecutorSession(EVENTS).inbox);
});

it('rejects out-of-order or duplicate seq', () => {
  expect(() => projectExecutorSession([ev(2, 'title/title', {}), ev(1, 'title/title', {})])).toThrow(ProjectionError);
  expect(() => projectExecutorSession([ev(1, 'title/title', {}), ev(1, 'title/title', {})])).toThrow(ProjectionError);
});

it('returns an empty snapshot for an empty log', () => {
  expect(projectExecutorSession([])).toMatchObject({ asOfSeq: 0, orders: {}, fills: {}, positions: {}, accounts: {} });
  expect(projectExecutorSession([]).inbox).toEqual([]);
  expect(projectExecutorSession([]).clock).toMatchObject({ status: 'idle', nextAt: null, asOfSeq: 0 });
});

it('exports the package surface', () => {
  expect(projection.createProjectionRegistry).toBeTypeOf('function');
  expect(projection.projectInbox).toBeTypeOf('function');
  expect(projection.projectTrades).toBeTypeOf('function');
  expect(projection.projectAccounts).toBeTypeOf('function');
  expect(projection.projectApprovals).toBeTypeOf('function');
  expect(projection.projectReconcile).toBeTypeOf('function');
  expect(projection.projectClock).toBeTypeOf('function');
  expect(projection.clockProjection).toBeTypeOf('object');
});
```

- [ ] **Step 4: Run both test files to verify they fail**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/clock.spec.ts tests/snapshot.spec.ts`
Expected: FAIL — `../src/clock.ts` and `../src/snapshot.ts` cannot be resolved.

- [ ] **Step 5: Implement the clock fold and extend the snapshot, then run both files**

`clock.ts` compares `if (state.status === 'stopped') return state` before the switch, so terminality is one guard rather than a per-case rule. Cast `event.data` to the session-format payload interfaces; the projection does not re-validate a log (the JSONL reader already validated the envelope). Return new objects on every applied event and the previous object on skips, so `asOfSeq` cannot advance on an ignored tick.

`snapshot.ts` folds `clockProjection` in the same pass as the other five units and puts the result in `snapshot.clock`. An empty log gets `clock: clockProjection.initialState()`. `src/index.ts` re-exports all public names from `types.ts`, `projection.ts`, `inbox.ts`, `trades.ts`, `accounts.ts`, `approvals.ts`, `reconcile.ts`, `clock.ts`, `snapshot.ts` using `export type` for types and `export` for values.

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/clock.spec.ts tests/snapshot.spec.ts`
Expected: PASS — 13 tests (7 clock + 6 snapshot).

Then run the package's full suite and typecheck:

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run`
Expected: PASS (32 tests across seven files).

Run: `pnpm --filter dsh-invest-executor-session-projection run typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/session/dsh-invest-executor-session-projection/src/clock.ts packages/session/dsh-invest-executor-session-projection/src/snapshot.ts packages/session/dsh-invest-executor-session-projection/src/index.ts packages/session/dsh-invest-executor-session-projection/tests/clock.spec.ts packages/session/dsh-invest-executor-session-projection/tests/snapshot.spec.ts
git commit -m "feat(executor): project clock state into the session snapshot"
```
