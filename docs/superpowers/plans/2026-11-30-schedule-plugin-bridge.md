# 插件任务引擎迁移到 core `define` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `dsh-invest-schedule` 的任务执行从插件自己的 timer/runtime 迁到 core 的 `ctx.investSchedule.define`，插件只保留域存储、CRUD、处理器、runs、路由与页面。

**Architecture:** `ScheduleService` 变成任务存储 + bridge：每条 active 任务 `define` 成 core 的 driven schedule，`run` 调处理器，`onSettled` 写 run 并推进/退避。插件不再有任务 timer，只保留一个 5 分钟的 workspace sweep。`workspace` 可选、sessionId、动作改名、客户端编辑属于后续计划。

**Tech Stack:** TypeScript、cordis 可选服务、vitest（host 项目）。

**Spec:** `docs/superpowers/specs/2026-11-30-schedule-dsh-design.md`（§4.2、§6、§8、§12 P2）

## Global Constraints

- 完整迁移：删除插件的任务 `setTimeout`/`drive`/`execute`/`invoke`/`commitOutcome`，不留并行路径。
- core 的 `ctx.investSchedule` 由 core 提供；插件通过 `ctx.inject(['investSchedule'])` 注入。
- 不新增运行时依赖。
- 每次只跑自己的测试文件；不跑全量。
- 测试命令：`pnpm --filter dsh-invest-schedule exec vitest run <file>`。
- 注释精简。

## Review Focus

1. 插件不再驱动任务 timer；同一个任务不能同时被两套 runtime 执行。
2. `onSettled` 的失败阶梯（failures / backoff / 5 次停用）与旧行为一致，包括 timeout。
3. 任务删除/停止时 core 的 `abort` 生效，`onSettled` 不再写一条已删除任务的 run。
4. `runNow` 不推进计划时点；`pause/resume` 通过 define 的 pause/resume 写记录。
5. 5 分钟 workspace sweep 仍会停用 `workspace-missing`，且不依赖任务 timer。

---

### Task 1: core 的 `onSettled` 带 cause

**Files:**
- Modify: `packages/dsh-invest/src/host/schedule/types.ts`
- Modify: `packages/dsh-invest/src/host/schedule/runtime.ts`
- Modify: `packages/dsh-invest/tests/host/schedule/runtime.spec.ts`

**Interfaces:**
- `ScheduleSettledInput` 增加 `cause: ScheduleRunInput['cause']`。
- `runtime` 调 `onSettled({ at, scheduledAt, cause, outcome })`。

- [ ] **Step 1: Write the failing test**

在 `runtime.spec.ts` 的 timeout 用例里让 `onSettled` 记录 input，断言 `cause === 'due'`；再加一个 manual 用例断言 `cause === 'manual'`。

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/schedule/runtime.spec.ts`
Expected: FAIL — `cause` undefined.

- [ ] **Step 3: Implement**

- `types.ts` 加 `cause`。
- `runtime.runOne` 的 `onSettled` 调用带上 `cause`（`runOne` 参数已有）。

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/schedule/runtime.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/schedule/types.ts packages/dsh-invest/src/host/schedule/runtime.ts packages/dsh-invest/tests/host/schedule/runtime.spec.ts
git commit -m "feat(schedule): pass the run cause to onSettled"
```

---

### Task 2: 插件任务服务接上 core `define`

**Files:**
- Modify: `packages/dsh-invest-schedule/src/host/service.ts`
- Modify: `packages/dsh-invest-schedule/tests/host/service.spec.ts`
- Create: `packages/dsh-invest-schedule/tests/host/fake-scheduler.ts`

**Interfaces:**
- `ScheduleServiceOptions` 增加 `scheduler?: InvestScheduleService` 与 `attachScheduler(scheduler)`。
- 新增私有 `definitionOf(task): DrivenSchedule`、`syncTask(id)`、`undefineTask(id)`、`invokeTask(id, input)`、`settleTask(id, input)`。
- `ScheduleService` 不再在 `scheduler` 存在时启动旧 timer（Task 3 删除旧 timer）。

- [ ] **Step 1: Write the failing test**

`fake-scheduler.ts`:

```ts
import type { InvestScheduleService, DrivenSchedule, ScheduleOutcome } from 'dsh-invest';

export function fakeScheduler() {
  const defined = new Map<string, DrivenSchedule>();
  const touched: string[] = [];
  return {
    defined, touched,
    service: {
      declare: () => () => {},
      define(spec: DrivenSchedule) { defined.set(spec.id, spec); return () => { defined.delete(spec.id); }; },
      list: () => [], view: () => undefined, detail: () => undefined,
      subscribe: () => () => {},
      pause: async (id: string) => { await defined.get(id)?.pause?.(); },
      resume: async (id: string) => { await defined.get(id)?.resume?.(); },
      runNow: async (id: string): Promise<ScheduleOutcome> => {
        const spec = defined.get(id);
        if (spec === undefined) return { ok: false, code: 'not-runnable' };
        const outcome = await spec.run({ at: 1_000_000, scheduledAt: 1_000_000, cause: 'manual', signal: new AbortController().signal });
        await spec.onSettled?.({ at: 1_000_000, scheduledAt: 1_000_000, cause: 'manual', outcome });
        return outcome;
      },
      touch: () => { touched.push('touch'); },
      dispose: async () => {},
    } satisfies InvestScheduleService,
  };
}
```

In `service.spec.ts` add a new describe that uses `fakeScheduler`, creates a service with `scheduler`, calls `start()`, creates a task, asserts the spec is defined with `id: 'task:...'`, then calls `spec.run` + `spec.onSettled` for a due cause and asserts a run row and advanced `scheduledAt`; call `service.runNow(id)` and assert the handler ran with `trigger: 'manual'`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-schedule exec vitest run tests/host/service.spec.ts`
Expected: FAIL — no scheduler option / no define.

- [ ] **Step 3: Implement the bridge**

- Add `scheduler` option, `attachScheduler`; start defines all active tasks.
- `definitionOf(task)`:
  - `id: `task:${task.id}``, `origin: 'task'`, `title: { zh: task.title, en: task.title }`, `cadence` from timing (helper `timingLabel`).
  - `dueAt(now)` reads the current task; active → `Date.parse(nextAttemptAt ?? scheduledAt)`, else undefined.
  - `run(input)` → `invokeTask(task.id, input)`.
  - `onSettled(input)` → `settleTask(task.id, input)`.
  - `status`/`lastRun` from the current record.
  - `pause/resume` write the record.
- `invokeTask`: read current task, handler lookup; missing → `{ ok:false, code:'handler-missing' }`; map cause to `ScheduleRunTrigger`; call handler with `{ task, occurrenceAt: new Date(input.scheduledAt).toISOString(), trigger, signal }`.
- `settleTask`: write run; on success advance `scheduledAt`/clear failures; on failure increment failures and either backoff (`nextAttemptAt`) or disable at max; `manual` does not advance; prune runs.
- `create/update/remove`: after the write, `syncTask(id)` / `undefineTask(id)`; `syncTask` defines when scheduler present and task is active, removes otherwise, then `scheduler.touch()`.
- `pause/resume`: if scheduler, call `scheduler.pause/resume`; the spec writes the record.
- `runNow`: if scheduler, `scheduler.runNow` + latest run; else old path until Task 3.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-schedule exec vitest run tests/host/service.spec.ts`
Expected: PASS (old tests still pass via the old path).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-schedule/src/host/service.ts packages/dsh-invest-schedule/tests/host/service.spec.ts packages/dsh-invest-schedule/tests/host/fake-scheduler.ts
git commit -m "feat(schedule): define plugin tasks on the core scheduler"
```

---

### Task 3: 删除插件的任务 timer，迁移 service 测试

**Files:**
- Modify: `packages/dsh-invest-schedule/src/host/service.ts`
- Modify: `packages/dsh-invest-schedule/tests/host/service.spec.ts`
- Modify: `packages/dsh-invest-schedule/src/index.ts`

**Interfaces:**
- 删除 `timer`/`driving`/`again`/`catchup`/`running`/`controllers` 的任务调度用途、`requestDrive`、`drive`、`execute`、`invoke`、`commitOutcome`。
- 保留一个 5 分钟 sweep timer；`start()` 定义任务并启动 sweep，`dispose()` 撤销定义并停 sweep。

- [ ] **Step 1: Rewrite the service tests**

把 `service.spec.ts` 中依赖 `start/requestDrive/whenIdle/FakeClock` 的用例改成 `fakeScheduler`：
- create/update 后断言 `defined` 里的 spec。
- 到期运行用 `spec.run` + `spec.onSettled({ cause: 'due' })`。
- 失败退避用多次 `run` + `onSettled`，断言 `nextAttemptAt` 递增、第 5 次 `disabled`。
- `runNow` 用 `service.runNow`，断言 handler 的 trigger `manual` 且 `scheduledAt` 不变。
- pause/resume 断言记录状态与 spec 的 pause/resume 被调用。
- workspace sweep 保留 `FakeClock`，只驱动 sweep timer。

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter dsh-invest-schedule exec vitest run tests/host/service.spec.ts`
Expected: FAIL — old timer still drives; duplicate runs or missing assertions.

- [ ] **Step 3: Remove the old runtime**

- Delete the task timer fields/methods and the old `invoke`/`execute`/`commitOutcome`/`drive`/`requestDrive`/`whenIdle`.
- `start()` requires a scheduler; without it, tasks are listed but not driven (log once).
- `dispose()` undefines all tasks, stops the sweep timer.
- `domain/changed` in `src/index.ts` calls `service?.touch()` (which calls `scheduler.touch()`) instead of `requestDrive()`.
- `runNow`/`pause`/`resume` always go through the scheduler.

- [ ] **Step 4: Run tests to verify they pass**

Run:
```bash
pnpm --filter dsh-invest-schedule exec vitest run tests/host/service.spec.ts tests/host/apply.spec.ts tests/host/routes.spec.ts
```
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-schedule/src/host/service.ts packages/dsh-invest-schedule/src/index.ts packages/dsh-invest-schedule/tests/host/service.spec.ts
git commit -m "refactor(schedule): let the core runtime drive plugin tasks"
```

---

### Task 4: apply 装配、sweep 与四个兼容处理器

**Files:**
- Modify: `packages/dsh-invest-schedule/src/index.ts`
- Modify: `packages/dsh-invest-schedule/src/host/service.ts`
- Modify: `packages/dsh-invest-schedule/tests/host/apply.spec.ts`
- Modify: `packages/dsh-invest-schedule/tests/host/service.spec.ts`

**Interfaces:**
- `apply` 在 core `investSchedule` 到达时 `service.attachScheduler(scheduler)`；storage 先到时在 `openService` 里补。
- 四个兼容处理器在 service 创建时注册（`executor.tick` / `market.alert` / `review.judge` / `event.remind`），执行体 emit 现有事件；标注废弃。
- 5 分钟 sweep timer 在 `start()` 启动，`workspace-missing` 停用；`isWorkspaceAvailable` 只在有 workspace 时用（本计划先保持必填，P3 改可选）。

- [ ] **Step 1: Write the failing test**

在 `apply.spec.ts`：core `investSchedule` 注入后，`service` 的 tasks 被 define（用 fake core scheduler），`coreScheduler` 缺失时不抛；四个 handler 出现在 `handlersList()`。
在 `service.spec.ts`：`start()` 启动 sweep，`FakeClock` 前进 5 分钟后 workspace 消失的任务变 `disabled`。

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-schedule exec vitest run tests/host/apply.spec.ts tests/host/service.spec.ts`
Expected: FAIL — no attach/define, no sweep.

- [ ] **Step 3: Implement**

- `openService` 创建 service 后，如果 `coreScheduler` 已到，`attachScheduler`；core 注入回调里如果 service 已建，`attachScheduler`。
- service 构造函数注册四个 handler；删除 `BUILTIN_EVENTS`/`emitBuiltin` 特殊分支，`invokeTask` 只走 handler 注册表。
- `start()` 定义所有任务并启动 sweep；sweep 用 `timers` 端口，5 分钟。
- `dispose()` 撤销定义、清 sweep。

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter dsh-invest-schedule exec vitest run tests/host/apply.spec.ts tests/host/service.spec.ts tests/host/routes.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-schedule/src/index.ts packages/dsh-invest-schedule/src/host/service.ts packages/dsh-invest-schedule/tests/host/apply.spec.ts packages/dsh-invest-schedule/tests/host/service.spec.ts
git commit -m "feat(schedule): attach the core scheduler and keep the storage sweep"
```

---

### Task 5: 集成验收

- [ ] **Step 1: Run targeted suites**

```bash
pnpm --filter dsh-invest-schedule exec vitest run tests/host
pnpm --filter dsh-invest exec vitest run tests/host/schedule tests/host/apply.spec.ts
pnpm --filter dsh-invest run typecheck
pnpm --filter dsh-invest-schedule run typecheck
```
Expected: PASS / exit 0.

- [ ] **Step 2: Commit**

```bash
git add -A packages/dsh-invest-schedule/src packages/dsh-invest-schedule/tests
git commit -m "test(schedule): verify the define-driven task engine"
```

---

## Self-Review

**Spec coverage（P2）：**

| 设计段 | Task |
|---|---|
| `onSettled` 带 cause | 1 |
| 任务 `define` / run / onSettled / runNow / pause / resume | 2 |
| 删除插件任务 timer | 3 |
| apply 装配 + 5 分钟 sweep + 四个兼容 handler | 4 |

P3–P5（workspace 可选、sessionId、`me.schedule.*`、客户端编辑、文档）另起计划。

**Type consistency:** `ScheduleSettledInput.cause` 在 Task 1 定义；Task 2 的 `settleTask` 使用。`DrivenSchedule` / `InvestScheduleService` 来自 `dsh-invest` 的导出。

**Review Focus coverage:** 1 → Task 3；2 → Task 2/3；3 → Task 2 的 abort 测试（core runtime 已覆盖）；4 → Task 2；5 → Task 4。
