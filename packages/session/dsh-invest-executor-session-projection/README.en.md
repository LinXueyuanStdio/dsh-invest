<p align="center">
  <img src="./icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-executor-session-projection</h1>

<p align="center">
  <img alt="Private workspace package" src="https://img.shields.io/badge/workspace-private-64748b">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://spdx.org/licenses/MIT.html"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

<p align="center"><a href="./README.md">简体中文</a> · <strong>English</strong></p>

Pure fold from the executor-session log to `ExecutorSessionSnapshot`. The log is the only authority; this package holds no state, writes no files and does no IO.

## Public surface

```ts
projectExecutorSession(events: readonly ExecutorEvent[]): ExecutorSessionSnapshot;
```

The snapshot is `{ asOfSeq, state, title?, agents, subscriptions, approvals, reconcile, orders, fills, book?, injects }`.

- `state` comes from `reduceExecutorSessionState` in `dsh-invest-executor-session`; the projection never assembles it.
- Every derived row carries its own `asOfSeq` — the last applied event's seq.
- `orders` / `fills` are plain objects at the boundary (internal `Map` → `Object.fromEntries`); ids such as `__proto__` stay own keys.

## Fold rules

| Group | Rule |
|---|---|
| `session/*` | state machine; terminal state never changes |
| `link/agent-*` | open set; `closed` removes one; `agents` only changes here |
| `action/call` | action facts; `subscribe` also opens a pending subscription row |
| `action/result` / `action/rejected` | accepted opens the subscription; failure rolls back the pending row |
| `approval/*` | one request, one decision, keyed by `approvalId` |
| `order/*` | merge by `clientOrderId`; later events only overwrite their own fields; `unknown` locks, only `adopted` unlocks |
| `fill/fill` | dedupe by `fillId` |
| `book/snapshot` | only `source:'venue'`; positions/balances are opaque JSON |
| `reconcile/*` | `drift` creates, `resolved` closes; `outstanding:true` is still unresolved |
| `inject/prepared` | creates; `sent`/`delivered`/`failed` update by `injectionId` |

## Invariants

Pure fold: never mutate inputs, never throw on unknown types, never call `Date.now()`. `asOfSeq` only moves forward, and replaying a prefix yields the same snapshot.
