# dsh-invest-executor-loop

[中文](README.md) | English

The turn/step loop of a single executor session: each clock tick opens one turn that first observes (merging bar aggregates with a market snapshot), then runs the compose's own actions, and finally pumps every executor inbox through `pumpOne(authorize)`. It decides nothing; it only moves already-submitted actions through risk/approval and out to the venue on the clock's rhythm.

## Responsibility

The package owns four things: the **turn/step brackets** (`clock/tick` → `turn/start` → a sequence of `step/start`/`step/end` → `turn/end`), the **BarInbox** (an in-memory inbox that aggregates by `venue|instrument|timeframe`), the **`MarketObservationPort` contract itself** (the host adapts it; the loop only calls it and filters its answers), and **dispatch** (who claims which item, in which order, and when `pumpOne` is called). It also owns the stop ordering and `LoopError`.

It does not own scheduling (timers, schedule resolution and busy coalescing live in `dsh-invest-executor-clock`), inbox/claim semantics (the `ComposeExecutor`/`Executor` contract in `dsh-invest-executor`), or `venue/*` events (only the executor worker knows when a venue call actually starts). It owns no provider protocol, no bar-close detection, no strategy decision and no LLM.

Every failure is contained where it happens and never escapes to the clock. A throwing market port writes `error/error { code: 'market-observe-error', retryable: true }`, keeps the aggregates already drained, closes the observe step as `error`, and still runs the turn's action steps. A throwing executor writes `error/error { code: 'executor-pump-error', retryable: true }` and ends that executor's pump. A `queued` receipt from `pumpOne` is a contract violation and writes `executor-not-pumped`. A business rejection is not an error: it writes `action/result` normally. The tick handler itself never rejects.

## Place in the dependency graph

| Direction | Package | Notes |
|---|---|---|
| Upstream | [`dsh-invest-executor`](../dsh-invest-executor) | `ComposeExecutor` / `Executor` contract, `InboxItem`, `PumpAuthorize`, `nextInboxItem`, `actionCallOf` |
| Upstream | [`dsh-invest-executor-clock`](../dsh-invest-executor-clock) | `Clock`, `ClockHandlers`, `ClockSchedule`, plus the tick/coalesced types it re-exports |
| Downstream | the host trading runtime in [`packages/dsh-invest`](../../dsh-invest) | Creates one clock and one loop per session (`src/host/trading/executor-session-runtime.ts`) and implements `MarketObservationPort` (`src/host/trading/market-observation-host.ts`) |

The package imports no provider, session, projection, API, client or LLM package. `MarketObservationPort` is defined here and adapted by the host — that is its only external data entry point.

## Public surface

`src/index.ts` is three `export *` lines and no logic.

State machine and assembly:

```ts
export type LoopStatus = 'idle' | 'running' | 'stopped';
export type TurnReason = 'completed' | 'heartbeat' | 'denied' | 'error' | 'pending' | 'interrupted';
export type StepStatus = 'ok' | 'denied' | 'error' | 'pending';
export function createExecutorLoop(deps: LoopDeps): ExecutorLoop;
export class LoopError extends Error {
  readonly code: 'stopped';
  constructor(code: 'stopped', detail: string);
}
```

The five members of `ExecutorLoop` plus `LoopStartOptions`:

```ts
export interface ExecutorLoop {
  readonly status: LoopStatus;
  start(schedule: ClockSchedule, options?: LoopStartOptions): void;
  onBar(bar: InboundBar): boolean;
  stop(reason?: string): Promise<void>;
  inbox(): readonly BarAggregate[];
}
export interface LoopStartOptions {
  readonly catchUp?: boolean;
  readonly lastTickAt?: number;
  readonly tickSeq?: number;
}
```

Gates: `RiskDecision`, `RiskGate`, `ApprovalGate`, and `LoopDeps` (`compose` and `clock` are required; `now` / `observation` / `series` / `authorize` / `risk` / `approval` are optional).

Bar aggregation: `InboundBar`, `BarAggregate`, `BarInbox`, `barKey`, `createBarInbox`.

Market observation: `MarketSeries`, `MarketQuote`, `MarketObservationPort`, `MarketObservation`, `observationKey`, `mergeObservation`.

⚠️ `InboxItem`, `ApprovalRequest`, `ApprovalStamp`, `AuthorizeDecision` and `ExecutorReceipt` appear in these signatures but are **not re-exported**; import them from `dsh-invest-executor` when writing `risk` / `approval` gates.

## Usage

```ts
import { createClock } from 'dsh-invest-executor-clock';
import { createExecutorLoop } from 'dsh-invest-executor-loop';

// compose is assembled by dsh-invest-executor; its append and every executor worker's append
// must be the same serialized writer.
const clock = createClock();
const loop = createExecutorLoop({
  compose,
  clock,
  now: () => Date.now(),
  series: () => [{ venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m' }],
  observation: marketObservationPort,
  risk: () => ({ verdict: 'allow' }),
});

loop.start({ kind: 'every', everyMs: 60_000 }, { lastTickAt: projected.lastTickAt, tickSeq: projected.tickSeq });
loop.onBar({ venue: 'binance', instrument: 'BTCUSDT', timeframe: '1m', time: 60_000, open: 100, high: 103, low: 99, close: 102, volume: 2 });
// The next tick writes, in order: clock/tick → turn/start → step/start(1) → market/observation
// → step/end(1) → turn/end { turn: 1, reason: 'heartbeat' } (when there are no actions).
await loop.stop('session-closed');
```

`onBar` returns `true` when the bar was aggregated and a tick was requested from the clock. `inbox()` is a frozen, read-only snapshot of the aggregates not yet drained.

## Invariants

- **One tick, one turn.** `onBar` never opens a turn; it only calls `requestTick('bar')`. There is no bar-close listener and no timeframe dedupe.
- `clock/tick` copies the tick payload field by field (`at` / `scheduledAt` / `cause` / `coalescedCount` / `barCount`); `turn/start` carries only `{ turn, trigger: { kind: 'clock', tickSeq } }`, never the cause or the counts again.
- **A turn's first step is always observe**, and when a port is injected an empty tick still calls `observe(series)`. Only the aggregated `market/observation` is written; `market/bar` never is.
- The BarInbox is drained exactly once per tick. A malformed bar is dropped and not counted (time must be a non-negative safe integer, OHLC finite and > 0, `high >= low`, volume finite and ≥ 0). Bars and executor inboxes live in memory only.
- Only quotes for series the loop asked about are kept, and only when `last` is finite; every other quote is discarded.
- **Claim order is fixed**: within a turn, `compose.claim('next-turn')` first, then `claim('next-turn')` on every executor in header order; the compose's own `immediate` and `next-step` items run next; finally each executor is pumped in header order. An executor item is never claimed by `compose.claim`, and a `next-turn` item submitted during a turn is only claimable in the following turn.
- One item, one step, numbered after the observe step. `pumpOne` is called sequentially until it returns `undefined`; there is no cross-executor concurrency.
- Risk and approval stay above the executor: exactly **one** `authorize` is passed into `pumpOne`. `deny` closes the step `denied`; `ask` becomes a `timeout` stamp and is treated as a denial when there is no approval gate, the signal is already aborted, or the gate throws; while an `ask` is still awaiting a human, the item stays claimed, no `action/result` is written, and the turn is `pending`.
- Turn reason precedence: `error` > `denied` > `pending` > `interrupted` > `heartbeat` (no action item at all) > `completed`.
- Every write (`compose.append` and `compose.recordResult`) goes through one promise chain, so `seq` order equals the loop's order and `clock/coalesced` can never interleave with a half-written turn.
- `stop(reason)` is idempotent and returns one stable promise: it aborts the approval signal, calls `clock.stop()` (which waits for the active tick), lets the current turn close with `interrupted`, then writes `clock/stopped { reason }`, and only then becomes `stopped`. After that, `start` throws `LoopError`, `onBar` returns `false`, and a late tick opens no turn. Stopping an idle loop writes no events (it still calls `clock.stop()`).
- Event ownership: this package writes only `clock/*`, `turn/*`, `step/*`, `market/observation`, `risk/assess`, `error/error`, and `action/result` via `compose.recordResult()`. `venue/*` belongs to the executor worker; `approval/*` is never written here.

## Known limitations and deferred work

- Neither the BarInbox nor executor inboxes are persisted: a restart rebuilds from the projection's pending rows and loses unconsumed bars.
- A session has at most one active turn; bars arriving while it is busy are coalesced by the clock, so two ticks are never processed concurrently.
- There is no cross-executor concurrency by design: executors are pumped one after another in header order.
- `LoopError.code` only has the value `'stopped'`. `start()` also throws `LoopError { code: 'stopped' }` when the clock has no next occurrence, but the loop stays `idle` in that case; callers cannot rely on the code alone to know whether the loop has stopped.

No other known limitation affects callers.

## Development

```bash
pnpm --filter dsh-invest-executor-loop exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-loop exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-loop exec vitest run
```

The tests live in this package's `tests/` and import `src/**` directly (no build needed); `tests/helpers/fake-clock.ts` and `tests/helpers/fake-compose.ts` are doubles built on the real clock and ComposeExecutor.

Further reading: spec [§06 ComposeExecutor Loop](../../../docs/invest/index.html#loop); this package's plan is [`2026-11-21-invest-executor-08-core-executor-loop.md`](../../../docs/superpowers/plans/2026-11-21-invest-executor-08-core-executor-loop.md); sibling packages [`dsh-invest-executor`](../dsh-invest-executor) and [`dsh-invest-executor-clock`](../dsh-invest-executor-clock).
