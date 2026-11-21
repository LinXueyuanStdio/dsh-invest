# dsh-invest-executor-session

[English](README.en.md) | 中文

一个 executor session 的**记录层**：持有不可变的 header、唯一的 `seq` 计数器、由 `session/*` 事件折叠出的会话状态机，以及一条可重放的事件流。`packages/dsh-invest` 的 host trading 代码用它创建与重开会话；它只记录，不驱动 loop，也不投影订单。

## 职责

本包拥有 `ExecutorSessionHandle` 的全部语义：`id`、`header`、`lastSeq`、`state`，以及 `append` / `flush` / `close` / `events`。`append` 是唯一写入口，写之前依次校验三件事：批次 `seq` 从 `lastSeq + 1` 起连续、每个事件的目标属于 header 里固定的 `compose.executors[]`、六个 `session/*` 事件构成合法状态转换。任何一项不通过都不落盘，`lastSeq` 与 `state` 都保持原值。

`createExecutorSession` 用 `parseExecutorSessionHeader` 校验并冻结调用方的 header，再交给 `persistence.create`；`openExecutorSession` 反过来：从 backend 取回 writer 与 header，重新校验、读日志、验 `seq` 连续、折叠状态，然后从持久化的尾部继续，绝不重写 `session/created`。

它不拥有的东西同样明确：不驱动 turn/step、不求值 clock 调度、不投影订单/持仓/权益、不产生 `session/title`、不写第二个文件或 sidecar、不做加锁（锁属于 persistence 后端）。`header.clock` 是必填输入，本包不补默认值 —— 缺失即 `invalid-header`。

一个 executor session 与一个 ComposeExecutor 1:1，但这个包只有记录：ComposeExecutor 是 core/executor 里的 driver，随 session 创建、从 header + 日志重建，不单独落盘。

## 在依赖图中的位置

| 方向 | 包 | 说明 |
|---|---|---|
| 上游 | `dsh-invest-executor-session-format` | `parseExecutorSessionHeader`、`assertEventSequence`、`assertActionCall`、`ExecutorEvent` / `ExecutorSessionHeader` |
| 上游 | `dsh-invest-executor-session-persistence` | `ExecutorSessionPersistence` / `ExecutorSessionWriter` / `PersistenceError` |
| 下游 | `packages/dsh-invest` 的 `src/host/trading/` | `createExecutorSession` / `openExecutorSession` / `ExecutorSessionHandle` |
| 下游 | `dsh-invest-executor-api` | `package.json` 里声明了 workspace 依赖；当前 `src/` 未直接 import |

依赖方向只有 session → format、persistence 两条边。本包不 import core/executor、loop、projection、client、provider 里的任何东西。生产代码不要用 persistence 的 `./testing` 子路径（`sampleHeader` 只给测试）。公共出口只从 `src/index.ts` 进，不要 deep import `src/*`。

## 公共出口

错误（`src/errors.ts`）：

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

状态机（`src/state.ts`）：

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

句柄与入口（`src/session.ts`）：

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

## 使用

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
  // 空：日志尾巴是 1
}
await reopened.close();
```

`createMemoryExecutorSessionPersistence` 是无 I/O 的后端，适合测试与不落盘的宿主；持久化要接 `dsh-invest-executor-session-persistence-jsonl`。写入 `action/call` 时 `target` 只有两种合法形状：`{ kind: 'compose' }`，或 `{ kind: 'executor', executorId, accountId }` 且两者都命中 header。

## 不变量

- header 不可变：`create` 校验并冻结调用方的那一份，`open` 重新解析持久化的那一份；两侧都不补字段、不改字段。标题、状态、link 都是事件，不是 header 字段。
- `seq` 1 起始、批内连续、跨批必须 `seq === lastSeq + 1`。违反在写之前抛 `sequence`，`lastSeq`、`state` 与日志都不变。
- 并发 `append` 经每个句柄一条 promise 链串行：先发起的调用先拿到 `seq`，结果是 `[1, 2]` 而不是两个 `1`。
- 状态只能由六个 `session/*` 事件推进，`session/policy` 与其它事件不改状态；`stopped` 是终态；非法转换在落盘前抛 `invalid-transition`。`created` 与 `running` 允许自环（重复的 `session/created` / `session/running` 合法），其余状态重复自身会被判非法。
- 目标归属：`action/call` 的 `{ kind: 'compose' }` 总是可以；`{ kind: 'executor' }` 必须 `executorId` 与 `accountId` 同时命中 header。任何顶层带字符串 `executorId`（可带 `accountId`）的事件同样要命中；只有 `accountId` 时要求 header 里恰好一项匹配。不命中抛 `foreign-target`，`target` 形状不对抛 `invalid-target`，两者都不落盘。
- `close` 只释放 writer：不 flush、不写事件、不物化从未 append 过的会话（空会话关闭后仍是空日志）；第二次 `close` 是 no-op；之后 `append` / `flush` 抛 `closed`。
- `open` 的 `lastSeq` 是日志里的最后一个 `seq`，不是事件条数；打开失败会先 `writer.close()` 释放 writer，再抛错。
- 失败与错误码一一对应，调用方按 `code` 分支：

| 失败点 | 抛什么 |
|---|---|
| `create`：header 不合法 | `SessionLifecycleError('invalid-header')`，不落盘 |
| `create`：persistence 抛 `duplicate` / `io` | `PersistenceError` 原样冒泡 |
| `open`：`persistence.open` 抛 `not-found` / `duplicate` / `io` | `PersistenceError` 原样冒泡 |
| `open`：日志 seq 断档 | `SessionLifecycleError('sequence')` |
| `open`：其余恢复失败（含读取失败） | `SessionLifecycleError('invalid-header')` |
| `append`：seq 不连续 | `sequence` |
| `append`：target 形状不对 / 不属于 header | `invalid-target` / `foreign-target` |
| `append`：非法状态转换 | `invalid-transition` |
| `append` / `flush`：句柄已 close | `closed` |

## 已知限制与后续

- `flush()` 与 `close()` 不排在 `append` 队列后面。要保证某批落盘，先 `await append(...)` 再 `await flush()`；`close()` 期间在途的 `append` 可能在写入时撞上已关闭的 writer，并以 `closed` 结束，且第二次 `close` 会立刻 resolve，不会等待第一次释放完成或重放它的失败。
- `events()` 每次调用做一次全量 `read` 快照并按 `seq` 过滤（逐条返回 `structuredClone`），不是实时订阅：调用之后新追加的事件不会出现在同一次迭代里。
- 本包不校验事件信封与 payload 形状：不调用 format 的 `parseExecutorEvent` / `assertExecutorEventData`。坏事件由调用方或 backend 拒绝（JSONL backend 读取时逐行解析）；`open` 也只验 `seq` 与状态转换，不重放 payload 校验。
- `action/rejected` 若带 `target`，只校验形状，不校验归属 —— 与 `action/call` 不同，指向 header 之外的 target 会被接受。
- `SessionLifecycleErrorCode` 里的 `not-found` 当前没有产生点：`open` 的缺失会话是 persistence 抛的 `PersistenceError('not-found')`。

## 开发

```bash
pnpm --filter dsh-invest-executor-session exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-session exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-session exec vitest run
```

测试共五个文件 20 条用例，一律 import `src/**`；`sampleHeader` 来自 `dsh-invest-executor-session-persistence/testing`，只给测试用。

- spec：[`docs/invest/index.html`](../../../docs/invest/index.html) §03 / §08 / §09 / §11
- plan：[`2026-11-21-invest-executor-04-session.md`](../../../docs/superpowers/plans/2026-11-21-invest-executor-04-session.md)
- 相邻包：[`dsh-invest-executor-session-format`](../dsh-invest-executor-session-format)、[`dsh-invest-executor-session-persistence`](../dsh-invest-executor-session-persistence)、[`dsh-invest-executor-session-persistence-jsonl`](../dsh-invest-executor-session-persistence-jsonl)
