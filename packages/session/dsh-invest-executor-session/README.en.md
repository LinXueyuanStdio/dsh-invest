<p align="center">
  <img src="./icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-executor-session</h1>

<p align="center">
  <img alt="Private workspace package" src="https://img.shields.io/badge/workspace-private-64748b">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://spdx.org/licenses/MIT.html"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

<p align="center"><a href="./README.md">简体中文</a> · <strong>English</strong></p>

In-process session handle and state machine: one handle is the single writer of one log; only it advances `seq` / `at`.

## Public surface

```ts
createExecutorSession({ header, persistence }): Promise<ExecutorSessionHandle>;
openExecutorSession({ executorSessionId, persistence }): Promise<ExecutorSessionHandle | undefined>;

type ExecutorSessionState = 'created' | 'running' | 'stopped' | 'failed';
```

Pure helpers: `reduceExecutorSessionState`, `advanceExecutorSessionState`, `isTerminalSessionState`, `stateAfter`.

## State machine

```
created → running → stopped
                  ↘ failed
```

`session/recovered` is only legal while running and never moves the state. After `stopped` / `failed`, only `title/title` is appendable; anything else throws `invalid-transition`.

## Invariants

- `append` requires `lastSeq + 1` and a contiguous batch; the whole batch is validated before the writer sees it.
- The handle does not interpret business payloads: it checks envelope/ownership (target and executor/account ids must be in the header) and advances state.
- `open` replays the log to fold the state; it never rewrites the header or fabricates `session/created`.
- `close` is idempotent; later `append` / `flush` throw `closed`.
