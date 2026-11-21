# dsh-invest-executor-session-persistence-jsonl

[English](README.en.md) | 中文

executor session 的落盘 backend：一个会话一份 append-only 的 `session.vN.jsonl`（header 占第一行），加一把独占的 `session.lock`，向上实现 [`dsh-invest-executor-session-persistence`](../dsh-invest-executor-session-persistence) 的 `ExecutorSessionPersistence`。`dsh-invest` 核心的 host 侧交易服务就是它的调用方；它是 `private: true` 的工作区内联库，不发布、不是 Cordis 插件、没有 profile 挂载行。

## 职责

它拥有文件系统这一侧的全部事实：root / project / session 三段路径的布局与转义、`session.vN.jsonl` 的 generation 扫描与最高代选择、`session.lock` 的跨进程独占与陈旧锁回收、首次 `append` / `flush` 时的实体化（header + 批量事件 + fsync）、撕裂尾部的丢弃与 `open` 时的截断修复，以及只读的 `list()` 扫描。

它不拥有这些：事件信封与载荷规则（`dsh-invest-executor-session-format` 校验 header、信封与 `seq`；本包**不**调载荷 guard，所以 guard 变严不会让历史日志读不出来）、接口与错误码（`dsh-invest-executor-session-persistence`）、投影与 fold、root 的取值（调用方给绝对路径）。除 `session.vN.jsonl` 与 `session.lock` 外不写任何东西：没有 checkpoint、CSV、sidecar、索引。

失败分两类。致命的一律是 `PersistenceError`，码只用 `not-found` / `closed` / `duplicate` / `io` 四个；`SessionPathError` 只在直接调用 `paths.ts` 的辅助函数时抛出，backend 的四个方法会把它折成 `io`。唯一的例外是 `create(header)`：它先跑 format 的 `parseExecutorSessionHeader`，非法 header 抛的是 `SessionFormatError`，原样传出、不折成 `PersistenceError`。非致命的是 `onWarning` 回调：`torn-tail`（丢掉一行没有换行的尾部）与 `unreadable-session`（`list()` 扫到坏会话，跳过它、不影响其余会话）。

## 在依赖图中的位置

| 方向 | 包 | 说明 |
|---|---|---|
| 上游 | [`dsh-invest-executor-session-format`](../dsh-invest-executor-session-format) | 值导入 `parseExecutorSessionHeader`、`parseExecutorEvent`、`assertEventSequence`；类型取 `ExecutorSessionHeader` / `ExecutorEvent` |
| 上游 | [`dsh-invest-executor-session-persistence`](../dsh-invest-executor-session-persistence) | 实现 `ExecutorSessionPersistence` / `ExecutorSessionWriter`，用 `PersistenceError` 报错，返回 `ExecutorSessionSummary` |
| 下游 | `dsh-invest`（核心，`packages/dsh-invest/src/index.ts`） | host 侧交易服务与旧会话迁移都用它做真实落盘：root 由核心决定，`project` 传 `null` |
| 下游 | 新 backend 的参照 | 本包是 persistence 契约的一个实现，`tests/contract.spec.ts` 用 `./testing` 的套件自证 |

两条 import 规则：下游一律从包名取，`exports` 只有 `"."`，不要 deep import `src/*`；本包不 import 核心、React、projection 或任何 provider——核心反过来 import 本包（`packages/dsh-invest/src/index.ts` 的 `createJsonlExecutorSessionPersistence`），反向依赖会成环。运行时依赖只有两个 workspace 包；其余是 Node 内置（`node:fs/promises`、`node:path`、`node:os`、`node:crypto`）。

## 公共出口

`"."`（`src/index.ts` → `types.ts` + `paths.ts` + `lock.ts` + `jsonl.ts` + `reader.ts`）：

```ts
export type SessionPathErrorCode = 'invalid-root' | 'invalid-id' | 'invalid-generation' | 'escape';

export class SessionPathError extends Error {
  readonly code: SessionPathErrorCode;
  constructor(code: SessionPathErrorCode, detail: string);
}

export function encodePathSegment(value: string): string;
export function projectDirectory(root: string, project: string | null): string;
export function sessionDirectory(root: string, project: string | null, executorSessionId: string): string;
export function sessionFile(directory: string, generation: number): string;
export function listGenerations(directory: string): Promise<number[]>;

export interface SessionLock {
  readonly path: string;
  release(): Promise<void>;
}
export function acquireSessionLock(directory: string): Promise<SessionLock>;

export interface ExecutorSessionWarning {
  readonly code: 'torn-tail' | 'unreadable-session';
  readonly file: string;
  readonly detail?: string;
}
export type WarningSink = (warning: ExecutorSessionWarning) => void;

export interface LoadedSession {
  readonly header: ExecutorSessionHeader;
  readonly events: readonly ExecutorEvent[];
  readonly validBytes: number;
}
export function readSessionLog(
  file: string,
  options?: { onWarning?: (warning: ExecutorSessionWarning) => void },
): Promise<LoadedSession>;
export function listSessionSummaries(
  projectDirectory: string,
  options?: { onWarning?: (warning: ExecutorSessionWarning) => void },
): Promise<readonly ExecutorSessionSummary[]>;

export interface JsonlExecutorSessionPersistenceOptions {
  root: string;
  project: string | null;
  onWarning?: WarningSink;
}
export function createJsonlExecutorSessionPersistence(
  options: JsonlExecutorSessionPersistenceOptions,
): ExecutorSessionPersistence;
```

`ExecutorSessionHeader` / `ExecutorEvent` 来自 format 包，`ExecutorSessionSummary` / `ExecutorSessionPersistence` 来自 persistence 包——本包只再导出自己的符号，不转手它们的类型。

## 使用

```ts
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJsonlExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence-jsonl';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';

const root = await mkdtemp(join(tmpdir(), 'executor-jsonl-'));
const persistence = createJsonlExecutorSessionPersistence({
  root,
  project: 'p',
  onWarning: (warning) => console.warn(warning.code, warning.file),
});

const writer = await persistence.create(sampleHeader('es_1'));
// 此刻只有目录与 session.lock；session.v1.jsonl 还不存在。
await writer.append([{ seq: 1, time: 1762596180001, type: 'order/ack', data: {} }]);

await writer.flush();
expect(await persistence.list()).toEqual([
  { executorSessionId: 'es_1', createdAt: 1762596180000, lastSeq: 1 },
]);
expect((await persistence.read('es_1')).map((event) => event.seq)).toEqual([1]);
await writer.close(); // 释放锁；此后才能重新取得写者

const reopened = await persistence.open('es_1');
await reopened.append([{ seq: 2, time: 1762596180002, type: 'order/ack', data: {} }]);
await reopened.close();
```

`seq` 由调用方给：新建会话从 `1` 起，重开的会话从日志尾部的 `seq + 1` 起，整批必须连续。自己实现一个 backend 时，用同一套契约自证：

```ts
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeExecutorSessionPersistenceContract } from 'dsh-invest-executor-session-persistence/testing';
import { createJsonlExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence-jsonl';

describeExecutorSessionPersistenceContract({
  label: 'jsonl',
  setup: async () => {
    const root = await mkdtemp(join(tmpdir(), 'executor-contract-'));
    return {
      persistence: createJsonlExecutorSessionPersistence({ root, project: 'p' }),
      dispose: async () => {
        await rm(root, { recursive: true, force: true });
      },
    };
  },
});
```

## 不变量

- **header 是不可变的第一行**。它只在首次实体化时写入，之后任何代码都不会改写它；`create()` 与 `append([])` 一个字节都不落（`create()` 只建目录与锁），从未实体化的 `close()` 也不该留下 `session.v1.jsonl`。
- **seq 连续，先校验后写**。`append` 要求整批 `seq` 从当前尾部 +1 起逐个递增；不连续就抛 `duplicate` 且文件不变，之后连续的批次仍能成功。失败回滚靠写入前记下的 `sizeBefore`：`0` 时 `unlink`，否则 `truncate` 回去。
- **持久性在 resolve 之前**。`append` / `flush` 都 `fsync` 后才 resolve；`flush` 是屏障，并且会把只有 header 的会话实体化（`read` 得 `[]`，`list` 得 `lastSeq: 0`）。
- **单写者靠锁文件**。`session.lock` 以 `open(path, 'wx')` 创建并写入 `{ token, pid, host, createdAt }`；同机、记录可解析、pid 已死的锁会被回收一次，其它情况（外部主机、损坏、活进程）一律 `duplicate`。
- **撕裂尾部只丢最后一行**。判据只有「文件不以 `\n` 结束」：这时丢掉最后一行并报 `torn-tail`；中间行损坏、最后一行完整但非法、`seq` 缺口都是 `io`，绝不跳过坏行继续读。`open` 在持锁期间把文件截到 `validBytes`，之后才允许下一次 `append`。
- **路径不能逃出 root**。root 必须是绝对路径；id 先拒绝空串与含 `/`、`\`、NUL、`..` 的值，再经 `encodeURIComponent` 变成单个路径段；`project === null` 映射到 `_no-cwd`，否则是 `--<encoded>--`；解析结果必须落在 `resolve(root) + sep` 之下。
- **读不拿锁**。`read()` / `list()` 从不创建 writer、不建目录、不建文件；`list()` 跳过未实体化的会话，坏会话只报 `unreadable-session` 不拖垮其余会话，结果按 `createdAt` 升序、同刻按 `localeCompare` 比较 id。
- **generation 取数值最高**。同目录多代共存时选 `v10` 而不是 `v2`，更老的代只读不改；`create()` 在目录里已有任何 generation 时抛 `duplicate`，且总是从 v1 开始。
- **`read()` 返回副本**。事件经 `structuredClone` 返回，改返回值不会影响下一次读。

## 已知限制与后续

- **generation 不会自己递增**：本包没有 rollover / compaction / 压缩 API，`create()` 永远写 v1。`v2+` 只能由外部写者放到同目录；读侧会正确地选最高代。
- **锁不是 `flock` 或 Windows 命名信号量**：它是真实的 `session.lock` 文件，所以「已 create、尚未实体化」的会话在磁盘上仍有这一把锁（`close` 后消失）。陈旧锁只在本机、记录可解析、pid 确认已死的条件下回收一次；损坏或来自外部主机的锁会一直挡住 `duplicate`，这是刻意的「不删无法归属的锁」。
- **目录项没有 fsync**：`append` / `flush` 同步的是文件内容，不含父目录；新建文件的名字在崩溃后的持久性交给文件系统。
- **`list()` 是 O(总字节数)**：为算 `lastSeq` 它会读完整份日志，没有索引或增量扫描。
- **0 字节文件不可恢复**：空的 `session.vN.jsonl` 与中间行损坏一样是 `io`——`read()` / `open()` 直接失败，`list()` 跳过并报 `unreadable-session`。
- **`close()` 与在途 `append` 并发**：已入队但尚未开始的 `append` 会在队列内的第二次 `closed` 检查处失败；正常「await 每个 append 再 close」的用法不会碰到。
- **没有 Windows 专用原语**：跨进程互斥依赖 `open(..., 'wx')` 的原子创建语义。

## 开发

```bash
pnpm --filter dsh-invest-executor-session-persistence-jsonl exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-session-persistence-jsonl exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-session-persistence-jsonl exec vitest run
```

相关文档：

- spec：[`docs/invest/index.html`](../../../docs/invest/index.html) §08.4（为什么 executor 自己实现 JSONL，而不是复用 `ctx.sessionPersistence`）、§09 / §09.1（两棵目录树与逐路径表）
- plan：[`2026-11-21-invest-executor-03-session-persistence-jsonl.md`](../../../docs/superpowers/plans/2026-11-21-invest-executor-03-session-persistence-jsonl.md)
- 上游接口：[`../dsh-invest-executor-session-persistence`](../dsh-invest-executor-session-persistence)
- 上游格式：[`../dsh-invest-executor-session-format`](../dsh-invest-executor-session-format)
- 相邻包：[`../dsh-invest-executor-session`](../dsh-invest-executor-session)（session id / header / 状态机）、[`../dsh-invest-executor-session-projection`](../dsh-invest-executor-session-projection)（日志的纯 fold）
