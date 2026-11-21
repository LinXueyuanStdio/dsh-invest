# dsh-invest-executor-session

[中文](README.md) | English

The **record layer** of one executor session: it holds the immutable header, the single `seq` counter, the session state machine folded from `session/*` events, and a replayable event stream. Host trading code in `packages/dsh-invest` uses it to create and reopen sessions; it records, it does not drive the loop and does not project orders.

## Responsibility

This package owns the whole `ExecutorSessionHandle` contract: `id`, `header`, `lastSeq`, `state`, and `append` / `flush` / `close` / `events`. `append` is the only write entry, and it validates three things in order before writing: the batch `seq` starts at `lastSeq + 1` and stays contiguous, every event target belongs to the fixed `compose.executors[]` in the header, and the six `session/*` events form a legal state transition. If any check fails nothing is persisted and both `lastSeq` and `state` keep their previous values.

`createExecutorSession` validates and freezes the caller's header through `parseExecutorSessionHeader`, then hands it to `persistence.create`. `openExecutorSession` goes the other way: it takes the writer and header from the backend, re-validates them, reads the log, checks `seq` continuity, folds the state, and continues at the persisted tail — it never rewrites `session/created`.

What it does not own is just as explicit: it does not drive turns/steps, does not evaluate clock schedules, does not project orders/positions/equity, does not produce `session/title`, does not write a second file or a sidecar, and does not lock (locking belongs to the persistence backend). `header.clock` is required input; this package never substitutes a default — a missing clock is `invalid-header`.

An executor session is 1:1 with a ComposeExecutor, but this package only holds the record: the ComposeExecutor is the driver in core/executor, created with the session and rebuilt from header + log, never persisted on its own.

## Place in the dependency graph

| Direction | Package | Notes |
|---|---|---|
| Upstream | `dsh-invest-executor-session-format` | `parseExecutorSessionHeader`, `assertEventSequence`, `assertActionCall`, `ExecutorEvent` / `ExecutorSessionHeader` |
| Upstream | `dsh-invest-executor-session-persistence` | `ExecutorSessionPersistence` / `ExecutorSessionWriter` / `PersistenceError` |
| Downstream | `src/host/trading/` in `packages/dsh-invest` | `createExecutorSession` / `openExecutorSession` / `ExecutorSessionHandle` |
| Downstream | `dsh-invest-executor-api` | declares a workspace dependency in `package.json`; its `src/` does not import this package today |

The only dependency edges are session → format and session → persistence. This package imports nothing from core/executor, loop, projection, client or provider. Production code must not use persistence's `./testing` subpath (`sampleHeader` is test-only). The public surface is reachable only through `src/index.ts`; do not deep import `src/*`.

## Public surface

Errors (`src/errors.ts`):

```ts
export type SessionLifecycleErrorCode =
  | 'invalid-header'
  | 'not-found'
  | 'sequence'
  | 'foreign-target'
  | 'invalid-target'
  | 'invalid-transition'
  | 'closed';

export class SessionLifecycleError extends Error {
  readonly code: SessionLifecycleErrorCode;

  constructor(code: SessionLifecycleErrorCode, detail: string, options?: ErrorOptions) {
    super(`${code}: ${detail}`, options);
    this.name = 'SessionLifecycleError';
    this.code = code;
  }
}
```

State machine (`src/state.ts`):

```ts
export type ExecutorSessionState = 'created' | 'running' | 'paused' | 'stopped' | 'interrupted' | 'failed';

export const EXECUTOR_SESSION_TRANSITIONS: Readonly<Record<ExecutorSessionState, readonly ExecutorSessionState[]>> = {
  created: ['created', 'running', 'stopped', 'failed'],
  running: ['running', 'paused', 'interrupted', 'stopped', 'failed'],
  paused: ['running', 'stopped', 'failed'],
  interrupted: ['running', 'stopped', 'failed'],
  failed: ['stopped'],
  stopped: [],
};

export function isSessionStateEvent(type: string): boolean;
export function stateAfter(state: ExecutorSessionState, type: string): ExecutorSessionState | undefined;
export function reduceExecutorSessionState(events: readonly ExecutorEvent[]): ExecutorSessionState;
```

Handle and entry points (`src/session.ts`):

```ts
export interface ExecutorSessionHandle {
  readonly id: string;
  readonly header: ExecutorSessionHeader;
  readonly lastSeq: number;
  readonly state: ExecutorSessionState;
  append(events: readonly ExecutorEvent[]): Promise<void>;
  flush(): Promise<void>;
  close(): Promise<void>;
  events(options?: { fromSeq?: number }): AsyncIterable<ExecutorEvent>;
}

export async function createExecutorSession(options: {
  header: ExecutorSessionHeader;
  persistence: ExecutorSessionPersistence;
}): Promise<ExecutorSessionHandle> { /* ... */ }

export async function openExecutorSession(options: {
  executorSessionId: string;
  persistence: ExecutorSessionPersistence;
}): Promise<ExecutorSessionHandle> { /* ... */ }
```

## Usage

```ts
import type { ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { createExecutorSession, openExecutorSession } from 'dsh-invest-executor-session';

const header = {
  type: 'executor-session', version: 1, executorSessionId: 'es_1', createdAt: 1762596180000, origin: 'human',
  clock: { schedule: { kind: 'every', everyMs: 60_000 } },
  compose: { executors: [{
    executorId: 'paper:binance:spot', pluginId: 'binance', kind: 'perp', mode: 'paper',
    accountId: 'acc-1', venue: 'binance', accountRef: 'vault:binance-paper-01',
  }] },
  risk: { mode: 'human-approval', limits: {} },
} as const satisfies ExecutorSessionHeader;

const persistence = createMemoryExecutorSessionPersistence();
const handle = await createExecutorSession({ header, persistence });
await handle.append([{ seq: 1, time: 1762596180001, type: 'session/running', data: {} }]);
handle.lastSeq; // 1
handle.state;   // 'running'
await handle.close();

const reopened = await openExecutorSession({ executorSessionId: 'es_1', persistence });
reopened.lastSeq; // 1
reopened.state;   // 'running'
for await (const event of reopened.events({ fromSeq: 2 })) {
  // empty: the log tail is 1
}
await reopened.close();
```

`createMemoryExecutorSessionPersistence` is the no-I/O backend for tests and hosts that do not persist; durable storage comes from `dsh-invest-executor-session-persistence-jsonl`. When an `action/call` is written, `target` has exactly two legal shapes: `{ kind: 'compose' }`, or `{ kind: 'executor', executorId, accountId }` where both values hit the header.

## Invariants

- The header is immutable: `create` validates and freezes the caller's copy, `open` re-parses the persisted copy; neither side adds or changes fields. Title, status and link are events, not header fields.
- `seq` starts at 1, is contiguous within a batch, and across batches must equal `lastSeq + 1`. A violation throws `sequence` before the write; `lastSeq`, `state` and the log stay unchanged.
- Concurrent `append` calls are serialized through one promise chain per handle: the first caller wins the lower `seq`, producing `[1, 2]` rather than two `1`s.
- State advances only through the six `session/*` events; `session/policy` and any other event leave it unchanged; `stopped` is terminal; an illegal transition throws `invalid-transition` before persistence. `created` and `running` allow self-loops (a repeated `session/created` / `session/running` is legal), while repeating any other state against itself is illegal.
- Target ownership: `{ kind: 'compose' }` on `action/call` is always accepted; `{ kind: 'executor' }` requires `executorId` and `accountId` to both hit the header. Any event carrying a top-level string `executorId` (optionally with `accountId`) must hit the header too; an `accountId` alone requires exactly one matching entry. A miss throws `foreign-target`, a malformed shape throws `invalid-target`, and neither is persisted.
- `close` only releases the writer: it does not flush, does not write an event, and does not materialize a session that was never appended to (a closed empty session stays an empty log). A second `close` is a no-op; afterwards `append` / `flush` throw `closed`.
- `open` sets `lastSeq` from the last `seq` in the log, not from the event count; when opening fails it first calls `writer.close()` to release the writer, then rethrows.
- Failures map onto fixed codes, and callers branch on `code`:

| Failure | Thrown |
|---|---|
| `create`: invalid header | `SessionLifecycleError('invalid-header')`, nothing persisted |
| `create`: persistence throws `duplicate` / `io` | the `PersistenceError` propagates unchanged |
| `open`: `persistence.open` throws `not-found` / `duplicate` / `io` | the `PersistenceError` propagates unchanged |
| `open`: log `seq` gap | `SessionLifecycleError('sequence')` |
| `open`: any other recovery failure (including a read failure) | `SessionLifecycleError('invalid-header')` |
| `append`: non-contiguous `seq` | `sequence` |
| `append`: malformed `target` / target outside the header | `invalid-target` / `foreign-target` |
| `append`: illegal state transition | `invalid-transition` |
| `append` / `flush`: handle already closed | `closed` |

## Known limitations and deferred work

- `flush()` and `close()` do not queue behind `append`. To guarantee a batch is durable, `await append(...)` first and then `await flush()`; an `append` in flight while `close()` runs may hit the already-closed writer and end with `closed`, and a second `close` resolves immediately — it neither waits for the first release nor replays its failure.
- `events()` takes one full `read` snapshot per call and filters by `seq`, yielding `structuredClone`s. It is not a live subscription: events appended after the call do not appear in the same iteration.
- This package does not validate event envelopes or payload shapes: it never calls format's `parseExecutorEvent` / `assertExecutorEventData`. Bad events are rejected by the caller or the backend (the JSONL backend parses every line on read); `open` only checks `seq` and state transitions, and does not replay payload validation.
- When `action/rejected` carries a `target`, only its shape is checked, not its ownership — unlike `action/call`, a target outside the header is accepted.
- The `not-found` code in `SessionLifecycleErrorCode` has no producer today: a missing session on `open` is persistence's `PersistenceError('not-found')`.

## Development

```bash
pnpm --filter dsh-invest-executor-session exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-session exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-session exec vitest run
```

The suite is 20 cases across five files, all importing `src/**`; `sampleHeader` comes from `dsh-invest-executor-session-persistence/testing` and is test-only.

- Spec: [`docs/invest/index.html`](../../../docs/invest/index.html) §03 / §08 / §09 / §11
- Plan: [`2026-11-21-invest-executor-04-session.md`](../../../docs/superpowers/plans/2026-11-21-invest-executor-04-session.md)
- Neighbouring packages: [`dsh-invest-executor-session-format`](../dsh-invest-executor-session-format), [`dsh-invest-executor-session-persistence`](../dsh-invest-executor-session-persistence), [`dsh-invest-executor-session-persistence-jsonl`](../dsh-invest-executor-session-persistence-jsonl)
