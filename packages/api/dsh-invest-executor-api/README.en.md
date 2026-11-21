# dsh-invest-executor-api

[中文](README.md) | English

The read surface of an executor session: it folds a session's header and event log into an
`ExecutorSessionView` (`executors` / `accounts` / `actions` / `inbox` / `portfolio` …), then projects
that into the three host routes under `/dsh-invest/executor-sessions/*` plus a `seq`-ordered SSE delta
stream; submission goes through the Bridge only. The host wiring
([`packages/dsh-invest`](../../dsh-invest)) and its browser half consume this view model only; neither
reads `session.v1.jsonl`.

## Responsibility

It owns three things.

**1. Wire types and a pure builder** (`src/view.ts`). The fields of `ExecutorSessionView` are defined
once here: `executors` / `accounts` / `actions` / `inbox` / `orders` / `fills` / `positions` /
`portfolio` / `approvals` / `reconcile` / `clock` / `activity`, plus `executorSessionId` / `asOfSeq` /
`status` / `title`. `createExecutorSessionView` is pure: it takes the header, an already-folded
projection, the Bridge action catalog and a `now`, and returns that structure. It only normalizes
shape — numbers become decimal strings, projections are read whether they are `Record<id, T>` or
arrays, missing values get defaults — and makes no aggregation decisions: no FX conversion, no account
merging, no invented schedule for a missing clock. An action whose `target` names an executor absent
from the header throws `foreign-action-target` instead of degrading silently.

**2. The read surface** (`src/api.ts`). `snapshot()` takes the header and all events from an
`ExecutorSessionSource`, folds the projection with `projectExecutorSession`, folds title and status
with `foldTitle` / `foldStatus`, takes the action catalog from `bridge.listActions()`, and hands the
result to the builder. `submit()` is a thin delegate to `bridge.submit()`. `eventStream()` replays the
same events incrementally by `seq`: the first frame is a `view/replace` carrying the whole view, then
each frame is a `view/patch` holding only the sections of `PATCH_SECTIONS[event group]` plus `asOfSeq`.

**3. The HTTP shape** (`src/routes.ts`). The single matcher for the three paths, body validation and
the SSE frame format. It translates a request into API calls; it does not duplicate business logic and
it offers no second submission path.

It does not own: log writes and recovery (`session-persistence*`), the projection fold
(`session-projection`), the title reducer (`session-title`), the event schema (`session-format`), the
action catalog and submission validation (`executor` and `bridge`), execution / risk / approval /
reconcile, provider protocols, account selection, or rendering. It does not import `dsh-invest` (the
core plugin), `integrations/*`, React or `node:*`; `tests/contract.spec.ts` pins that per file across
`src/**/*.ts`.

On failure it speaks only through the five codes of `ExecutorApiError`: `not-found` / `missing-target` /
`bad-body` / `foreign-action-target` / `bad-from-seq`. The route layer maps `not-found` to 404 and
everything else to 400, shaped as `{ ok: false, status, code, message }`; errors that are not
`ExecutorApiError` propagate and are turned into a 500 by the host
(`packages/dsh-invest/src/host/trading/executor-api-host.ts` does exactly that today).

## Place in the dependency graph

| Direction | Package | Notes |
|---|---|---|
| Upstream | [`dsh-invest-executor`](../../core/dsh-invest-executor) | `import type` only: `ActionCall`, `ActionListing`, `ActionTarget`, `ExecutorMode` |
| Upstream | [`dsh-invest-executor-session-format`](../../session/dsh-invest-executor-session-format) | `ExecutorSessionHeader`, `ExecutorEvent`, `ExecutorEventType` types, plus the runtime `groupOf` |
| Upstream | [`dsh-invest-executor-session-projection`](../../session/dsh-invest-executor-session-projection) | the runtime `projectExecutorSession`; the `ExecutorSessionSnapshot` type |
| Upstream | [`dsh-invest-executor-session-title`](../../session/dsh-invest-executor-session-title) | the runtime `latestTitle` |
| Upstream | [`dsh-invest-executor-bridge`](../dsh-invest-executor-bridge) | `import type` only: `ExecutorBridge`, `BridgeResult` |
| Downstream | [`packages/dsh-invest`](../../dsh-invest) | host mounts `createExecutorSessionApi` + `createExecutorSessionRoutes` under `/dsh-invest/executor-sessions/*`; the client half only `import type`s `ExecutorSessionView` / `ActionCall` |

`src/view.ts` has type imports only; runtime imports appear solely in `api.ts` / `source.ts` /
`snapshot-map.ts` (projection, title, `groupOf`).

`package.json` also declares `dsh-invest-executor-session`, but nothing in this package imports it: the
session handle contract is restated locally in `src/source.ts` as `ExecutorSessionSource` /
`ExecutorSessionRecord`, which need only a header and an async iterable of events.

This package is not a Cordis plugin, is not published and has no build output: `private: true`,
with `main` / `types` / `exports` all pointing at `./src/index.ts`.

## Public surface

`src/index.ts` is five `export *` lines and merges the exports of the five modules below. There are
exactly 14 **runtime values**, and `tests/contract.spec.ts` pins that list via `Object.keys(api)`:

| Name | Purpose |
|---|---|
| `createExecutorSessionView` | pure builder: header + projection + action catalog → `ExecutorSessionView` |
| `createExecutorSessionApi` | assembles `snapshot` / `submit` / `eventStream` |
| `createExecutorSessionRoutes` | dispatches a request into an API call and returns an `ExecutorRouteReply` |
| `registerExecutorSessionRoutes` | registers the same three paths on a `get` / `post` / `stream` registrar and returns one combined disposer |
| `toSseFrames` | encodes an `ExecutorViewEvent` stream as `id: <seq>\ndata: <json>\n\n` frames |
| `toProjectedSession` | projection snapshot → wire-normalized `ProjectedSession` (numbers to strings, `Record`s to arrays; optional `eventTimes` turns `asOfSeq` into order/fill times) |
| `readList` | reads either `Record<id, T>` or array projection shapes as one array |
| `decimalString` | number or undefined → decimal string, `''` for a non-finite value |
| `foldStatus` | event sequence → `ExecutorSessionStatus` (`stopped` is terminal) |
| `foldTitle` | event sequence → latest `title/title` text (`''` when there is none) |
| `pendingInboxOf` | filters the view's inbox to `status === 'pending'` |
| `PATCH_SECTIONS` | event group → the view sections that group's delta replaces |
| `EXECUTOR_SESSION_ROUTES` | string constants for the three paths (with an `:id` placeholder) |
| `ExecutorApiError` | typed error carrying a `code` (`instanceof`-checkable) |

**Type exports** fall into four groups: view layer (`ExecutorSessionView`, `ExecutorView`,
`AccountView`, `ActionView`, `InboxView`, `OrderView`, `FillView`, `PositionView`, `PortfolioView`,
`PortfolioSlice`, `ApprovalView`, `ReconcileView`, `ClockView`, `ClockScheduleKind`,
`ActivityEventView`, `ActionCapabilities`, `ActionListingWithCapabilities`, `ExecutorSessionStatus`,
`ActionActor`, `ActionAdmission`, `ExecutorSessionViewInput`), projection input (`ProjectedSession`
and the `Projected*` sub-structures, `ProjectedCollection`), read surface (`ExecutorSessionApi`,
`ExecutorApiOptions`, `ExecutorViewEvent`, `ExecutorSessionSource`, `ExecutorSessionRecord`), and
routes (`ExecutorRouteRequest`, `ExecutorRouteReply`, `ExecutorRouteRegistrar`). `view.ts` also
re-exports the `ActionCall` type so a downstream package does not need an extra import for one type.

```ts
export interface ExecutorSessionApi {
  snapshot(executorSessionId: string): Promise<ExecutorSessionView>;
  submit(executorSessionId: string, call: ActionCall): Promise<BridgeResult>;
  eventStream(executorSessionId: string, fromSeq?: number): AsyncIterable<ExecutorViewEvent>;
}

export function createExecutorSessionApi(options: ExecutorApiOptions): ExecutorSessionApi;
export function createExecutorSessionRoutes(
  api: ExecutorSessionApi,
  options?: { newActionId?: () => string },
): (request: ExecutorRouteRequest) => Promise<ExecutorRouteReply>;
export function registerExecutorSessionRoutes(
  registrar: ExecutorRouteRegistrar,
  api: ExecutorSessionApi,
): () => void;
```

## Usage

```ts
import { createExecutorSessionApi, createExecutorSessionRoutes } from 'dsh-invest-executor-api';

// sessions is an ExecutorSessionSource: get(id) returns { id, header, events({ fromSeq }) } or undefined.
const api = createExecutorSessionApi({ bridge, sessions, now: () => Date.now() });
const routes = createExecutorSessionRoutes(api, { newActionId: () => crypto.randomUUID() });

const snapshot = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/es_1' });
// { ok: true, status: 200, body: ExecutorSessionView }

const submitted = await routes({
  method: 'POST',
  path: '/dsh-invest/executor-sessions/es_1/actions',
  body: {
    name: 'order.place',
    target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a-perp' },
    args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' },
    rationale: 'top up manually',
  },
});
// { ok: true, status: 200, body: BridgeResult } — a bridge-level ok:false is a 200 too, see below

const stream = await routes({ method: 'GET', path: '/dsh-invest/executor-sessions/es_1/stream?fromSeq=3' });
if (stream.ok && 'stream' in stream) {
  for await (const frame of stream.stream) {
    // 'id: 3\ndata: {"seq":3,"type":"view/replace","view":{...}}\n\n'
  }
}
```

Routes:

| Method | Path | Call | Success | Failure |
|---|---|---|---|---|
| `GET` | `/dsh-invest/executor-sessions/:id` | `api.snapshot(id)` | 200 + `ExecutorSessionView` | `not-found` → 404; any other `ExecutorApiError` → 400 |
| `GET` | `/dsh-invest/executor-sessions/:id/stream?fromSeq=N` | `api.eventStream(id, N)` | 200 + SSE frames | `bad-from-seq` → 400 |
| `POST` | `/dsh-invest/executor-sessions/:id/actions` | `api.submit(id, call)` | 200 + `BridgeResult` | `missing-target` / `bad-body` / `missing-action-id` → 400 |

An unknown path is 404 `unknown-route`; a wrong method on a known path is 405 `method-not-allowed`. The
`:id` in `EXECUTOR_SESSION_ROUTES` is a string constant for hosts that speak a registrar protocol:
`createExecutorSessionRoutes` matches concrete paths by splitting on `/` and does no placeholder
substitution.

The POST body contract: `target` is required (a missing key or a non-object body → `missing-target`,
returned before the Bridge is touched); `name` must be a non-empty string and `target` must be an
object (otherwise `bad-body`); `actionId` is optional and falls back to `options.newActionId()`, with
`missing-action-id` when no generator was injected; `actor` accepts only `human` / `agent` / `loop` /
`automation` and defaults to `human`; `admission` accepts only `immediate` / `next-turn` / `inject` and
defaults to `next-step`; `args` defaults to `{}`; `rationale` is attached only when it is a string. The
caller's body is never mutated.

## Invariants

- **`asOfSeq` never decreases.** Events with `event.seq < fromSeq` only build the baseline and are not
  yielded; events with `event.seq <= lastSeq` are skipped; every `view/patch` carries `asOfSeq`.
- **The first frame is `view/replace`; later frames can only be `view/patch`.** A patch holds only the
  sections from `PATCH_SECTIONS[event group]` plus `asOfSeq` and never smuggles in another section —
  the client relies on that to replace section by section.
- **`PATCH_SECTIONS` covers 9 groups only** (session / clock / title / action / order / fill / position /
  account / reconcile). When the log contains any other group (link / turn / step / market / risk /
  venue / error), `eventStream` throws `no patch sections for <type>` after it has already yielded some
  frames.
- **The clock is display state with exactly seven fields**: `status` / `scheduleKind` / `nextAt` /
  `lastTickAt` / `lastCause` / `coalescedCount` / `barCount`. A missing projection is an idle clock
  (`null` timestamps, `0` counts), and schedule parameters (cron, rrule, everyMs) never reach the wire.
- **No FX conversion anywhere.** Each account keeps its own currency, `portfolio.byAccount` has one row
  per account, and `portfolio.currency` is `'mixed'` for a mixed portfolio, the single currency when
  there is exactly one, and `''` when there is none.
- **Amounts and quantities are always decimal strings.** `decimalString` folds non-finite values to
  `''`, so `'0'` and `''` are not interchangeable.
- **Approvals are keyed by `actionId`, one row each.** A later result overwrites the same row instead of
  appending; a decided approval has `remainingMs: 0`, an undecided one has
  `max(0, deadline - now)`.
- **A missing session is `not-found`, never an empty snapshot.** Both `snapshot` and `eventStream` look
  the session up first; `submit` does not (it ignores `executorSessionId`, is a thin delegate to
  `bridge.submit`, writes no inbox row and does not touch the projection).
- **The header is the only source of executors / accounts.** When an action's executor target is not in
  the header the builder throws `foreign-action-target`; inbox rows skip that check and fall back to
  `kind: 'compose'` / `mode: 'paper'`.
- **One matcher, three paths.** `snapshot` and `stream` accept GET only, `actions` accepts POST only, and
  body validation order is fixed at `missing-target` → `bad-body` → `missing-action-id`.
- **The public name list is pinned by tests.** Adding or removing a runtime export requires updating the
  `Object.keys(api)` assertion in `tests/contract.spec.ts`.

## Known limitations and deferred work

- **`eventStream` is a replay, not a subscription.** It reads all of the source's events before emitting
  the first frame; when the source iterator ends, the stream ends. It does not tail files, poll, or send
  heartbeat frames, so resuming means reconnecting with `fromSeq`.
- **Every read replays the whole log.** `snapshot()` and `eventStream()` are O(events) with no cache and
  no checkpoint read.
- **Only 9 of the 16 event groups have a delta mapping.** See the third invariant: any real log carrying
  `risk/*`, `venue/*`, `market/*`, `turn/*`, `step/*`, `link/*` or `error/*` breaks the stream.
- **`activity` is the only wire field that carries raw event fields.** It copies `seq` / `time` /
  `type` / `data` per event, so it grows linearly with the log; the browser half renders its chat stream
  from it.
- **`submit` validates no session.** A POST to a non-existent session still reaches the Bridge; codes
  such as `missing-target` come from the Bridge side, not from a pre-check here.
- **The GET / stream handlers of `registerExecutorSessionRoutes` call the api directly** (only POST goes
  through `createExecutorSessionRoutes`), so a missing session throws an `ExecutorApiError` there instead
  of producing a 404 reply. The host currently uses the dispatcher (`createExecutorSessionRoutes`), which
  is the path that yields 404.
- **A Bridge `ok: false` is a 200 body.** The route's failure statuses cover this package's own
  validation errors only; a rejected submission is still HTTP 200 with the error inside `BridgeResult`.

## Development

```bash
pnpm --filter dsh-invest-executor-api exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-api exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-api exec vitest run
```

- spec: `docs/invest/index.html` §05.7 (`#ui-implementation`), §07.4, §08.3, §08.6
- plan: [`2026-11-21-invest-executor-10-api.md`](../../../docs/superpowers/plans/2026-11-21-invest-executor-10-api.md)
- neighbouring packages: [bridge](../dsh-invest-executor-bridge/README.en.md),
  [session-format](../../session/dsh-invest-executor-session-format/README.en.md),
  [session-projection](../../session/dsh-invest-executor-session-projection/README.en.md),
  [session-title](../../session/dsh-invest-executor-session-title/README.en.md)
- package rules: [AGENTS.md](AGENTS.md)
