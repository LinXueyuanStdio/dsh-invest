# 调度服务与内置迁移 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 core 落 `ctx.investSchedule`（declare / define / 视图 / runtime），把插件从「调度提供方」改成「任务存储方」，并把现有三条内置声明迁到 core。

**Architecture:** `types.ts` 定义协议，`registry.ts` 存 declare/define 两张表，`time-source.ts` 持唯一 timer，`runtime.ts` 只驱动 define，`service.ts` 组合并暴露给宿主。插件的 `index.ts` 不再提供 `investSchedule`，改提供 `investScheduleTasks`；`/declared` 路由读 core 的视图。

**Tech Stack:** TypeScript、Node `setTimeout`、cordis 可选服务、vitest（host 项目）。

**Spec:** `docs/superpowers/specs/2026-11-30-schedule-dsh-design.md`

## Global Constraints

- 不新增运行时依赖；宿主 timer 形状探测（`ctx.timeout`）。
- 完整迁移，不带兼容层；旧的 `host/schedule-declaration.ts` 与插件的声明注册表一起删除。
- 每次只跑自己的测试文件；不跑全量 `check:all`。
- 测试命令：`pnpm --filter dsh-invest exec vitest run <file>`、`pnpm --filter dsh-invest-schedule exec vitest run <file>`。
- 类型具名导出，不写 `typeof import(...)` 内联查询。
- 注释精简。

## Review Focus

1. 插件仍提供 `investSchedule` 时与 core 的服务重名：boot 不能静默丢服务，测试要钉住「插件只提供 `investScheduleTasks`」。
2. 迁到 core 后，`/declared/:id` 的 children 仍要展开：`detail()` 不能只剩 `childrenCount`。
3. 迁移中间的提交里，页面「应用内置」分节不能消失：路由先读 core 视图，再删旧注册表。
4. lake 改成 5 分钟后，kick 与定时器都要更新 `lastTickAt`，否则页面「上次结果」停在旧值。
5. `declare` 的方法抛错只降级该字段，不能让整张列表 500。

---

### Task 1: 协议类型与注册表

**Files:**
- Create: `packages/dsh-invest/src/host/schedule/types.ts`
- Create: `packages/dsh-invest/src/host/schedule/registry.ts`
- Create: `packages/dsh-invest/tests/host/schedule/registry.spec.ts`

**Interfaces:**
- Consumes: `LocalizedText` from `src/shared/locale.ts`.
- Produces:
  - `ScheduleStatus`, `ScheduleScope`, `ScheduleOrigin`, `ScheduleRunView`, `ScheduleChild`, `ScheduleView`, `ScheduleDetail`
  - `ScheduleProjection`, `DrivenSchedule`, `ScheduleRunInput`, `ScheduleOutcome`, `ScheduleSettledInput`
  - `InvestScheduleService`
  - `ScheduleRegistry`, `createScheduleRegistry(options?: { warn?: (message: string) => void }): ScheduleRegistry`

- [ ] **Step 1: Write the failing test**

`tests/host/schedule/registry.spec.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createScheduleRegistry } from '../../../src/host/schedule/registry.ts';
import type { ScheduleProjection } from '../../../src/host/schedule/types.ts';

const text = (zh: string) => ({ zh, en: zh });
const T = 1_000_000;

function projection(overrides: Partial<ScheduleProjection> = {}): ScheduleProjection {
  return {
    id: 'core:test',
    owner: 'dsh-invest',
    origin: 'built-in',
    title: text('测试'),
    cadence: text('每分钟'),
    status: () => 'active',
    nextAt: () => new Date(T + 60_000).toISOString(),
    ...overrides,
  };
}

describe('schedule registry', () => {
  it('declare 后 list/view/detail 给出摘要与子项', () => {
    const registry = createScheduleRegistry();
    registry.declare(projection({
      children: () => [{ id: 'slot', title: text('slot'), status: 'active', nextAt: new Date(T).toISOString() }],
    }));
    const [view] = registry.list();
    expect(view).toMatchObject({
      id: 'core:test', origin: 'built-in', status: 'active',
      nextAt: new Date(T + 60_000).toISOString(), childrenCount: 1,
      canPause: false, canRunNow: false,
    });
    expect(registry.detail('core:test')?.children.map((child) => child.id)).toEqual(['slot']);
  });

  it('重复 id 抛错；撤销按身份检查', () => {
    const registry = createScheduleRegistry();
    const first = projection();
    const dispose = registry.declare(first);
    expect(() => registry.declare(projection())).toThrow(/already/);
    dispose();
    expect(registry.list()).toEqual([]);
    registry.declare(first);
  });

  it('方法抛错只降级该字段', () => {
    const warn = vi.fn();
    const registry = createScheduleRegistry({ warn });
    registry.declare(projection({
      status: () => { throw new Error('boom'); },
      nextAt: () => { throw new Error('boom'); },
    }));
    expect(registry.list()).toEqual([expect.objectContaining({ status: 'error', nextAt: undefined })]);
    expect(warn).toHaveBeenCalled();
  });

  it('define 进 driven 表；list 里 origin/task 可见', () => {
    const registry = createScheduleRegistry();
    registry.define({
      id: 'task:1', owner: 'dsh-invest-schedule', origin: 'task',
      title: text('任务'), cadence: text('每天'),
      dueAt: () => T, run: async () => ({ ok: true }),
    });
    expect(registry.driven().map((one) => one.id)).toEqual(['task:1']);
    expect(registry.list()[0]).toMatchObject({ id: 'task:1', origin: 'task', canRunNow: true });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/schedule/registry.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `types.ts` and `registry.ts`**

`types.ts` is the spec §4/§7 shape, verbatim: `ScheduleProjection`, `DrivenSchedule`, `ScheduleRunInput` (`at`, `scheduledAt`, `cause`, `signal`), `ScheduleOutcome`, `ScheduleSettledInput`, `ScheduleView`, `ScheduleDetail`, `InvestScheduleService`.

`registry.ts`:

- two `Map<string, ...>` for projections and driven; duplicate id throws.
- `declare`/`define` validate id/owner/title/cadence, return idempotent disposer.
- `list()` maps all specs to views; `view(id)` any; `detail(id)` view + children (children throwing → empty list + `error` string, matching the old `detailOf`).
- view fields: `status` (catch → `'error'`, warn once per id), `nextAt` (projection `nextAt()`, driven `dueAt(now)` → ISO), `lastRun`, `childrenCount` (catch → undefined), `canPause`/`canRunNow`.
- `subscribe` notifies on register/dispose; listener errors isolated.
- `dispose` clears.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/schedule/registry.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/schedule/types.ts packages/dsh-invest/src/host/schedule/registry.ts packages/dsh-invest/tests/host/schedule/registry.spec.ts
git commit -m "feat(schedule): add the host schedule protocol and registry"
```

---

### Task 2: TimeSource

**Files:**
- Create: `packages/dsh-invest/src/host/schedule/time-source.ts`
- Create: `packages/dsh-invest/tests/host/schedule/helpers.ts`
- Create: `packages/dsh-invest/tests/host/schedule/time-source.spec.ts`

**Interfaces:**
- Produces: `ScheduleTimers`, `TimeSource`, `createTimeSource(options): TimeSource`, `hostTimersOf(ctx): ScheduleTimers`.

- [ ] **Step 1: Write the failing test**

Put the manual clock in `tests/host/schedule/helpers.ts` so the runtime spec can import it:

```ts
// helpers.ts
export function manualClock(start = 1_000_000) {
  let now = start;
  let seq = 0;
  const pending = new Map<number, { at: number; run: () => void }>();
  return {
    get now() { return now; },
    timers: {
      setTimer(run: () => void, delayMs: number) {
        const id = ++seq;
        pending.set(id, { at: now + delayMs, run });
        return id;
      },
      clearTimer(handle: unknown) { pending.delete(handle as number); },
    },
    advance(ms: number) {
      now += ms;
      for (const [id, entry] of [...pending]) {
        if (entry.at > now) continue;
        pending.delete(id);
        entry.run();
      }
    },
    pendingAt: () => [...pending.values()][0]?.at,
  };
}

export const flush = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });
```

`time-source.spec.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createTimeSource, hostTimersOf } from '../../../src/host/schedule/time-source.ts';
import { flush, manualClock } from './helpers.ts';

describe('time source', () => {
  it('arm 到指定时刻并只跑一次', async () => {
    const h = manualClock();
    const onTime = vi.fn(async () => {});
    const source = createTimeSource({ now: () => h.now, timers: h.timers, onTime, reportFailure: vi.fn(), minScanGapMs: 0 });
    source.arm(h.now + 100);
    h.advance(99);
    await Promise.resolve();
    expect(onTime).not.toHaveBeenCalled();
    h.advance(1);
    await new Promise((r) => setImmediate(r));
    expect(onTime).toHaveBeenCalledTimes(1);
  });

  it('扫描期间的新请求合并成一次', async () => {
    const h = manualClock();
    let release: (() => void) | undefined;
    const onTime = vi.fn(() => new Promise<void>((resolve) => { release = resolve; }));
    const source = createTimeSource({ now: () => h.now, timers: h.timers, onTime, reportFailure: vi.fn(), minScanGapMs: 0 });
    source.arm(h.now);
    h.advance(0);
    await Promise.resolve();
    source.request();
    source.request();
    release?.();
    await new Promise((r) => setImmediate(r));
    expect(onTime).toHaveBeenCalledTimes(2);
  });

  it('两次扫描至少隔 minScanGapMs', async () => {
    const h = manualClock();
    const onTime = vi.fn(async () => {});
    const source = createTimeSource({ now: () => h.now, timers: h.timers, onTime, reportFailure: vi.fn(), minScanGapMs: 1_000 });
    source.request();
    h.advance(0);
    await new Promise((r) => setImmediate(r));
    source.request();
    expect(h.pendingAt()).toBe(h.now + 1_000);
  });

  it('dispose 取消 timer 并等当前扫描', async () => {
    const h = manualClock();
    const onTime = vi.fn(async () => {});
    const source = createTimeSource({ now: () => h.now, timers: h.timers, onTime, reportFailure: vi.fn() });
    source.arm(h.now + 1_000);
    await source.dispose();
    expect(h.pendingAt()).toBeUndefined();
  });

  it('hostTimersOf 优先用宿主 timeout', () => {
    const dispose = vi.fn();
    const timeout = vi.fn(() => dispose);
    const timers = hostTimersOf({ timeout });
    const handle = timers.setTimer(() => {}, 10);
    expect(timeout).toHaveBeenCalledWith(expect.any(Function), 10);
    timers.clearTimer(handle);
    expect(dispose).toHaveBeenCalled();
    expect(hostTimersOf({})).toBeDefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/schedule/time-source.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `time-source.ts`**

- `ScheduleTimers { setTimer, clearTimer }`; default `setTimeout` + `unref`.
- `createTimeSource({ now, timers, onTime, reportFailure, minScanGapMs = 1_000 })`.
- `request()`: if a scan is running, set `again`; otherwise record `lastScanAt`, run `onTime`, and on settle re-run once if `again`.
- `arm(at)`: clear; if `undefined` return; delay = max(0, min(at - now, 2^31-1, minScanGapMs floor)); set timer.
- A request within `minScanGapMs` of the last scan arms at `lastScanAt + minScanGapMs`, not 0.
- `hostTimersOf(ctx)`: if `typeof ctx.timeout === 'function'`, return `{ setTimer: (run, delay) => ctx.timeout(run, delay), clearTimer: (handle) => { if (typeof handle === 'function') handle(); } }`; otherwise `setTimeout` + `unref` / `clearTimeout`.
- `dispose()`: mark closed, clear timer, await the current scan.

Add one test for `hostTimersOf`: with a fake `ctx.timeout` spy, `setTimer` calls it and `clearTimer` calls the returned disposer; without it, the raw path is used.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/schedule/time-source.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/schedule/time-source.ts packages/dsh-invest/tests/host/schedule/time-source.spec.ts
git commit -m "feat(schedule): add the segmented time source"
```

---

### Task 3: Runtime（只驱动 define）

**Files:**
- Create: `packages/dsh-invest/src/host/schedule/runtime.ts`
- Create: `packages/dsh-invest/tests/host/schedule/runtime.spec.ts`

**Interfaces:**
- Consumes: `ScheduleRegistry`, `TimeSource`.
- Produces: `createScheduleRuntime(options): ScheduleRuntime` with `start`, `request`, `runNow`, `whenIdle`, `dispose`.

- [ ] **Step 1: Write the failing tests**

Cover:

- `start()` marks driven specs whose `dueAt(now) <= now` as catchup; first `run` cause is `catchup`.
- due order: two specs, only the earlier runs at its time.
- `maxConcurrent` 1: two due specs run sequentially (use promises and a `running` counter).
- single instance: `wake` during a run does not start a second; after settle, one more run.
- timeout: `timeoutMs: 1_000`, run ignores signal; at +1s `signal.aborted`, `onSettled` gets `{ ok: false, code: 'timeout' }`; `lastRun` written after settle.
- `runNow` cause `manual`, does not move `dueAt`.
- `dispose` aborts and waits for settled outcomes.

Import `manualClock` / `flush` from `./helpers.ts`; use a registry from Task 1. Keep test code compact.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/schedule/runtime.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `runtime.ts`**

- Reads `registry.driven()`; `start()` sets `catchup` for `dueAt(now) <= now`, then `request()`.
- `request()` calls `time.request()`; the scan:
  - `due = driven.filter(spec => spec.dueAt(now) <= now && !running.has(id))`, sorted `(due, id)`.
  - chunk by `maxConcurrent` (default 8), `await` each chunk.
  - each `runOne`: clear wake; `AbortController`; watchdog timer (same `timers`); `Promise.race` run vs watchdog; on timeout abort and resolve `{ ok:false, code:'timeout' }` without awaiting the run; `onSettled`; store `lastRun` fact; `minArmAt = now+1000`.
  - after every chunk, `time.arm(nextDueAt())`.
- `runNow(id)`: if no spec/run → `{ ok:false, code:'not-runnable' }`; else run with `manual`.
- `dispose()`: abort running, clear watchdog, `await` settled chunks.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/schedule/runtime.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/schedule/runtime.ts packages/dsh-invest/tests/host/schedule/runtime.spec.ts
git commit -m "feat(schedule): drive define schedules with one runtime"
```

---

### Task 4: core 提供 `ctx.investSchedule`

**Files:**
- Create: `packages/dsh-invest/src/host/schedule/service.ts`
- Create: `packages/dsh-invest/src/host/schedule/index.ts`
- Modify: `packages/dsh-invest/src/index.ts`（`HostCtx` 加 `timeout?`；在 `disposers` 后创建并 `provide`）
- Modify: `packages/dsh-invest/tests/host/apply.spec.ts`

**Interfaces:**
- Produces: `createInvestSchedule(options?): InvestScheduleService`; `ctx.investSchedule`.

- [ ] **Step 1: Write the failing test**

In `tests/host/apply.spec.ts`:

```ts
it('provides investSchedule with list/detail', () => {
  const fake = fakeCtx(false);
  apply(fake as never);
  expect(fake.provided).toContain('investSchedule');
  const scheduler = fake.services.get('investSchedule') as { list(): unknown[]; detail(id: string): unknown };
  expect(scheduler.list()).toEqual([]);
  expect(scheduler.detail('missing')).toBeUndefined();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/apply.spec.ts`
Expected: FAIL — not provided.

- [ ] **Step 3: Implement service and wiring**

- `service.ts`: compose registry + time source + runtime; expose `declare`, `define`, `list`, `view`, `detail`, `subscribe`, `pause`, `resume`, `runNow`, `touch`, `dispose`.
  - `pause/resume` call the spec method when present; otherwise throw `not-pausable`.
  - `runNow` delegates to runtime; projections with `runNow` call it.
  - `touch` re-arms the time source.
- `index.ts` barrel.
- `src/index.ts`:
  - add `timeout?(run, delay): () => void` to `HostCtx` (near `provide`).
  - create:
    ```ts
    const scheduler = createInvestSchedule({
      now: () => Date.now(),
      timers: hostTimersOf(ctx),
      warn: (message) => log.warn(message),
    });
    try { ctx.provide?.('investSchedule', scheduler); } catch (error) {
      log.warn(`investSchedule 未提供(可能已被提供):${describeError(error)}`);
    }
    disposers.push(() => { void scheduler.dispose(); });
    ```
  - `hostTimersOf` comes from `time-source.ts`; add `timeout?` to `HostCtx`.
- Do not register any built-in yet; Task 6 does.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/apply.spec.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck**

Run: `pnpm --filter dsh-invest run typecheck`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/src/host/schedule packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/apply.spec.ts
git commit -m "feat(schedule): provide the core scheduling service"
```

---

### Task 5: 插件只提供 `investScheduleTasks`

**Files:**
- Modify: `packages/dsh-invest-schedule/src/index.ts`
- Modify: `packages/dsh-invest-schedule/src/host/routes.ts`
- Modify: `packages/dsh-invest-schedule/src/host/declared.ts`（删除）
- Modify: `packages/dsh-invest-schedule/src/shared/declared.ts`（只留 wire 类型）
- Modify: `packages/dsh-invest-schedule/tests/host/{apply,routes,declared}.spec.ts`

**Interfaces:**
- Consumes: `ctx.investSchedule` (`InvestScheduleService` from `dsh-invest`).
- Produces: `ctx.investScheduleTasks` with the task CRUD/handler surface (no `declare`).

- [ ] **Step 1: Write the failing test**

In `tests/host/apply.spec.ts`, assert:
- `provided` contains `investScheduleTasks`;
- `provided` does not contain `investSchedule`（core 提供，插件不重复）；
- the provided seam has `registerHandler`, `create`, `list`, no `declare`/`declarations`.

In `tests/host/routes.spec.ts`, add a fake core `investSchedule` with one view and assert `/tasks` returns it under `declared`, and `/declared/:id` returns its children.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter dsh-invest-schedule exec vitest run tests/host/apply.spec.ts tests/host/routes.spec.ts`
Expected: FAIL — still provides `investSchedule`, no `declared` from core.

- [ ] **Step 3: Split the seam and route dependency**

- In `src/index.ts`:
  - remove `ctx.provide?.('investSchedule', ...)` and the declaration registry import/creation.
  - add `ctx.inject(['investSchedule'], (injected) => { coreScheduler = injected.get('investSchedule') as InvestScheduleService | undefined; return () => { coreScheduler = undefined; }; })`.
  - provide `investScheduleTasks` with `ready`, `registerHandler`, `handlers`, `list`, `view`, `create`, `update`, `runNow`, `pause`, `resume`, `remove`, `runs`, `subscribe`.
  - keep `storageDomain`/`webServer`/`investActions` injections.
- In `host/routes.ts`:
  - `ScheduleRouteDeps.declared?: () => readonly ScheduleView[]` and `declaredDetail?: (id: string) => ScheduleDetail | undefined`.
  - `/tasks` maps core views to the existing `DeclaredScheduleSummary` wire shape (title/cadence/status/nextAt/lastRun/childrenCount).
  - `/declared/:id` calls `declaredDetail`.
- In `src/index.ts` routes wiring, pass `declared: () => coreScheduler?.list() ?? []`, `declaredDetail: (id) => coreScheduler?.detail(id)`.
- In `routes.ts`, move the `service === undefined` 503 gate **after** `/tasks` and `/declared/:id`: `GET /tasks` returns `{ tasks: [], handlers: [], declared, storage: false }` when the task service is not ready; `/declared/:id` still resolves from core. The page's built-in section must not depend on task storage.
- Add a route test: with `service: () => undefined` and a fake core view, `/tasks` returns the declared row and `storage: false`.
- Delete `host/declared.ts`; keep `shared/declared.ts` wire types only (rename to `shared/declared-view.ts` if clearer).
- Update `tests/host/declared.spec.ts`: delete registry tests; keep projection mapping tests if any.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter dsh-invest-schedule exec vitest run tests/host/apply.spec.ts tests/host/routes.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-schedule/src packages/dsh-invest-schedule/tests/host
git commit -m "refactor(schedule): consume the core scheduler and provide tasks separately"
```

---

### Task 6: 三条内置改为 core `declare`

**Files:**
- Modify: `packages/dsh-invest/src/host/catalog/schedule.ts`
- Modify: `packages/dsh-invest/src/host/lake/schedule.ts`
- Modify: `packages/dsh-invest/src/host/trading/executor-schedule.ts`
- Delete: `packages/dsh-invest/src/host/schedule-declaration.ts`
- Modify: `packages/dsh-invest/src/index.ts`
- Modify: `packages/dsh-invest/tests/host/{catalog-schedule,schedule-declarations}.spec.ts`

**Interfaces:**
- Consumes: `ScheduleProjection` from `host/schedule/types.ts`.
- Produces: the three factories return `ScheduleProjection`.

- [ ] **Step 1: Write the failing test**

Update `tests/host/schedule-declarations.spec.ts` to import `ScheduleProjection`; assert the three factories still give `status/nextAt/lastRun/children`. Add one apply-level test: after `apply(fake)`, `scheduler.list()` contains `core:catalog:refresh`, `core:lake:sync`, `core:executor-schedules`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/schedule-declarations.spec.ts tests/host/apply.spec.ts`
Expected: FAIL — core apply has no built-ins.

- [ ] **Step 3: Convert the factories and register directly**

- Replace `ScheduleDeclarationLike`/`ScheduleDeclarationChild`/`...Run` imports with `ScheduleProjection`/`ScheduleChild`/`ScheduleRunView` from `host/schedule/types.ts`.
- Keep `instantOf` as a local helper or move it to `host/schedule/types.ts`; update imports.
- In `src/index.ts`, remove the `ctx.inject(['investSchedule'], ...)` block and register directly after the scheduler is created and the three owners are in scope:
  ```ts
  scheduler.declare(catalogScheduleDeclaration(service));
  scheduler.declare(lakeScheduleDeclaration(() => lakeRuntime));
  scheduler.declare(executorSchedulesDeclaration(() => executorStacks));
  ```
  The `service` (catalog) and `executorStacks` are in scope at the old block location; `lakeRuntime` is a late-bound closure.
- Delete `host/schedule-declaration.ts` and its imports.
- Update `tests/host/catalog-schedule.spec.ts` types if needed.

- [ ] **Step 4: Run tests to verify they pass**

Run:
```bash
pnpm --filter dsh-invest exec vitest run tests/host/schedule-declarations.spec.ts tests/host/catalog-schedule.spec.ts tests/host/apply.spec.ts
```
Expected: PASS; `scheduler.list()` has the three built-ins.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src packages/dsh-invest/tests/host
git commit -m "refactor(schedule): declare the built-ins on the core scheduler"
```

---

### Task 7: lake 改成 5 分钟兜底 + kick 走 runTick

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/index.ts`
- Modify: `packages/dsh-invest/src/host/lake/schedule.ts`
- Modify: `packages/dsh-invest/src/host/lake/routes.ts`（如有必要）
- Modify: `packages/dsh-invest/tests/host/lake/*.spec.ts`

**Interfaces:**
- Consumes: existing `runTick`/`kickScheduler`.
- Produces: `TICK_MS = 300_000`; `schedule().nextAt` uses it; `deps.scheduler.tick` runs `runTick`.

- [ ] **Step 1: Write the failing tests**

- `lake.schedule()` after a tick returns `nextAt = lastTickAt + 300_000`.
- A kick (routes create) updates `lastTickAt` / `lastTickOk` (the face's `scheduler.tick` calls `runTick`).
- `start()` runs one tick immediately (assert `lastTickAt` set after start with a fake scheduler).

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake`
Expected: FAIL on 60s expectations / missing kick update.

- [ ] **Step 3: Implement**

- `TICK_MS = 300_000`.
- In `start()`, after `startedAt`/timers, `void runTick()`.
- In `index.ts` face: `scheduler: { tick: async () => { if (lock === undefined) return; await runTick(); } }`.
- `lake/schedule.ts` cadence text:
  - zh: `新 Intent / 重试立即触发，5 分钟兜底`
  - en: `Kicked by new intents and retries; 5-minute fallback`
- Update tests that advance 60s to 300s.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/lake packages/dsh-invest/tests/host/lake
git commit -m "feat(lake): kick on demand and fall back every five minutes"
```

---

### Task 8: 集成验收与导出

**Files:**
- Modify: `packages/dsh-invest/src/host/schedule/index.ts`（导出全部类型）
- Modify: `packages/dsh-invest/src/index.ts`（导出 `InvestScheduleService` 类型）
- Modify: `packages/dsh-invest-schedule/src/index.ts`（导出 `InvestScheduleTasks` 类型）

- [ ] **Step 1: Export the protocol**

- `host/schedule/index.ts` exports `createInvestSchedule`, `createScheduleRegistry`, `createTimeSource`, `createScheduleRuntime`, and all types.
- `src/index.ts` adds `export type { InvestScheduleService, ScheduleView, ScheduleDetail } from './host/schedule/index.ts';`
- The plugin exports its tasks seam type for feature packages.

- [ ] **Step 2: Run targeted suites**

```bash
pnpm --filter dsh-invest exec vitest run tests/host/schedule tests/host/apply.spec.ts tests/host/schedule-declarations.spec.ts tests/host/catalog-schedule.spec.ts tests/host/lake
pnpm --filter dsh-invest-schedule exec vitest run tests/host/apply.spec.ts tests/host/routes.spec.ts
pnpm --filter dsh-invest run typecheck
pnpm --filter dsh-invest-schedule run typecheck
```
Expected: PASS / exit 0.

- [ ] **Step 3: Commit**

```bash
git add packages/dsh-invest/src packages/dsh-invest-schedule/src
git commit -m "feat(schedule): export the host scheduling protocol"
```

---

## Self-Review

**Spec coverage（本计划覆盖 P0–P1 与湖）：**

| 设计段 | Task |
|---|---|
| 协议、视图、`detail()` | 1 |
| TimeSource、`minScanGapMs` | 2 |
| runtime、define、timeout、catchup | 3 |
| core 提供 `ctx.investSchedule` | 4 |
| 插件只提供 `investScheduleTasks`、路由读 core | 5 |
| 三条内置 `declare`、删旧注册表 | 6 |
| 湖 5 分钟 + kick | 7 |

P2–P5（插件任务引擎改 `define`、workspace 可选、`me.schedule.*`、session、页面/文档）另起一份计划，避免一份计划跨两个运行时重写。

**Type consistency:** `ScheduleProjection` / `DrivenSchedule` / `ScheduleView` 在 Task 1 定义一次；Task 3–7 只引用。`ScheduleDetail` 带 `children`，`ScheduleView` 只带 `childrenCount`。

**Review Focus coverage:** 1 → Task 5 测试；2 → Task 1/5；3 → Task 5/6 的 apply 测试；4 → Task 7；5 → Task 1 的抛错降级测试。
