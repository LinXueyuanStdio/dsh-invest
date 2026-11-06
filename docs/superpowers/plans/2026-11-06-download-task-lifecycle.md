# 下载任务生命周期与观察面 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 range/latest 下载补上 first-wins 的终态结算、运行/终止信息，并在任务列表里按进行中/已完成分组展示耗时与原因。

**Architecture:** 新增 `_meta/settlements.json` 作为唯一新增事实（只记 `done`），由调度器在目标窗口完整时写一次；`projectIntent`/`projectTasks` 把它与最近 attempt 投影成 `finishedAt/detail/lastAttempt`；UI 只消费投影，不自行猜完成。

**Tech Stack:** TypeScript、Node 22、React 18、Vitest、现有 lake 文件存储、官方 UI primitives。

**Spec:** `docs/superpowers/specs/2026-11-06-download-task-lifecycle-design.md`

## Global Constraints

- 湖的权威仍是 `_meta/intents.json`、part/tail、`_meta/attempts.jsonl`；settlement 只是派生终态，不复制执行状态。
- 不限制 Intent 的标的数/序列数（5222 个标的是合法输入）。
- settlement 只在持有写锁的 writer 上写；只读实例不写。
- 每次只跑本任务相关的 focused vitest；不跑全量测试。
- 直接改 `main`，不开 worktree；不碰其他 agent 的未提交改动。
- UI 只用官方 `Button`/`Tag`/`Pill`/`SegmentedTabs` 等 primitives；新增文案同时改 `i18nZh.ts` 与 `i18nEn.ts`。
- 不引入新依赖。

## Review Focus

1. 空的/不支持的窗口不能被结算成 done；测试必须覆盖 `seriesTotal=0` 与 `unsupported`。
2. 删除 Intent 后 settlement 不能复活；删除与结算并发时以文件锁为准。
3. 只读实例的 DELETE 不得删 Intent 或 settlement；路由 409 后两者都还在。
4. 一个 TaskView 里同时有 done 和 running Intent 时不能显示 `finishedAt`。
5. 重启后已结算的 `finishedAt` 必须不变，不能因 coverage 重新计算而移动。

---

## File Structure

- **Create** `packages/dsh-invest/src/host/lake/settlements.ts` — settlement 文件读写、first-wins、删除。
- **Create** `packages/dsh-invest/tests/host/lake/settlements.spec.ts` — 文件格式/首次胜出/损坏/删除。
- **Modify** `packages/dsh-invest/src/host/lake/scheduler.ts` — range/latest 完成时写 settlement。
- **Modify** `packages/dsh-invest/tests/host/lake/scheduler.spec.ts` — 结算/不结算/只读。
- **Modify** `packages/dsh-invest/src/host/lake/projections.ts` — `IntentView` 新字段。
- **Modify** `packages/dsh-invest/src/host/lake/routes.ts` — 读 settlement/attempt；删除时清 settlement。
- **Modify** `packages/dsh-invest/src/client/downloads-api.ts` — wire 类型新增字段。
- **Modify** `packages/dsh-invest/src/client/downloads-workspace.ts` — `TaskView` 聚合新字段。
- **Modify** `packages/dsh-invest/tests/client/downloads-page.spec.tsx` / `downloads-workspace.spec.ts` — 投影/UI。
- **Modify** `packages/dsh-invest/src/client/components/downloads/task-list.tsx` — 进行中/已完成分组、耗时、detail。
- **Modify** `packages/dsh-invest/src/client/components/downloads/task-detail.tsx` — 两段式删除。
- **Modify** `packages/dsh-invest/src/client/i18nZh.ts` / `i18nEn.ts` — 新文案。
- **Modify** `packages/dsh-invest/src/client/styles.ts` — 分组标题/耗时/确认态。
- **Modify** `e2e/download_historical_data/20-task-states.spec.ts` / `03-inspect.spec.ts` — 断言与截图。

---

### Task 1: Settlement 文件与 first-wins 写入

**Files:**
- Create: `packages/dsh-invest/src/host/lake/settlements.ts`
- Test: `packages/dsh-invest/tests/host/lake/settlements.spec.ts`

**Interfaces:**
- Consumes: `withSeriesLock(path, fn)`（`src/host/lake/serial.ts`）。
- Produces:
  - `interface Settlement { readonly status: 'done'; readonly finishedAt: number; readonly detail?: string }`
  - `interface SettlementsFile { readonly version: 1; readonly revision: number; readonly items: Readonly<Record<string, Settlement>> }`
  - `settlementsPath(root: string): string` → `<root>/_meta/settlements.json`
  - `readSettlements(root: string): Promise<SettlementsFile>`
  - `settleOnce(root: string, intentId: string, finishedAt: number, detail?: string): Promise<{ readonly settlement: Settlement; readonly created: boolean; readonly revision: number }>`
  - `removeSettlement(root: string, intentId: string): Promise<{ readonly removed: boolean; readonly revision: number }>`
  - `class SettlementsCorruptError extends Error`

- [ ] **Step 1: Write the failing test**

```ts
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  readSettlements,
  removeSettlement,
  settleOnce,
  settlementsPath,
} from '../../../src/host/lake/settlements.ts';

let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

async function fresh(): Promise<string> {
  root = await mkdtemp(join(tmpdir(), 'lake-settlements-'));
  return root;
}

describe('lake settlements', () => {
  it('first write wins and keeps finishedAt stable', async () => {
    const at = await fresh();
    const first = await settleOnce(at, 'in_1', 1_000, 'all series complete');
    expect(first).toMatchObject({ created: true, settlement: { status: 'done', finishedAt: 1_000 } });
    const second = await settleOnce(at, 'in_1', 2_000, 'later');
    expect(second.created).toBe(false);
    expect(second.settlement.finishedAt).toBe(1_000);
    expect((await readSettlements(at)).items['in_1']).toEqual({ status: 'done', finishedAt: 1_000, detail: 'all series complete' });
  });

  it('removes one settlement without touching the others', async () => {
    const at = await fresh();
    await settleOnce(at, 'in_1', 1_000);
    await settleOnce(at, 'in_2', 2_000);
    expect((await removeSettlement(at, 'in_1')).removed).toBe(true);
    expect((await readSettlements(at)).items).toEqual({ in_2: { status: 'done', finishedAt: 2_000 } });
    expect((await removeSettlement(at, 'missing')).removed).toBe(false);
  });

  it('rejects a corrupt file instead of treating it as empty', async () => {
    const at = await fresh();
    await writeFile(settlementsPath(at), '{not json', 'utf8');
    await expect(readSettlements(at)).rejects.toThrow(/settlements/i);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/settlements.spec.ts`
Expected: FAIL with "Failed to resolve import .../settlements.ts".

- [ ] **Step 3: Implement `settlements.ts`**

Use the same ENOENT-empty + atomic `writeFile(tmp)` + `rename` + `withSeriesLock` pattern as `intents.ts` (`readIntents`/`writeIntentsUnlocked`). Validate:
- `version === 1`, `revision` non-negative integer, `items` object;
- each key non-empty, `status === 'done'`, `finishedAt` safe integer, optional `detail` string;
- unknown top-level keys rejected with `SettlementsCorruptError`.

`settleOnce` must do its read-check-write **inside one `withSeriesLock(settlementsPath(root), ...)`** and return the existing record unchanged when the intent already has one.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/settlements.spec.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/lake/settlements.ts packages/dsh-invest/tests/host/lake/settlements.spec.ts
git commit -m "feat(lake): add first-wins settlement facts"
```

---

### Task 2: Scheduler settles range/latest once

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/scheduler.ts`
- Modify: `packages/dsh-invest/tests/host/lake/scheduler.spec.ts`

**Interfaces:**
- Consumes: `readSettlements`, `settleOnce` from Task 1; existing `completeCoverage`, `completionOf`, `blockedWindows`, `targetEnd`.
- Produces: scheduler writes `_meta/settlements.json`; no public signature change.

- [ ] **Step 1: Write the failing tests**

Add to `scheduler.spec.ts` (it already has `root`, `T0`, `NOW`, `barsBetween`, `driverOf`, `intent`, `schedulerOf`; import `readSettlements` from `../../../src/host/lake/settlements.ts`):

```ts
it('settles a complete range Intent once', async () => {
  const scheduler = schedulerOf(driverOf({ fetchBars: async (request) => barsBetween(request) }), fileOf(intent()));
  await scheduler.tick();
  await scheduler.tick();
  const first = (await readSettlements(root)).items['in_1'];
  expect(first).toMatchObject({ status: 'done', finishedAt: NOW });
  await scheduler.tick();
  expect((await readSettlements(root)).items['in_1']?.finishedAt).toBe(NOW);
});

it('does not settle a range Intent with missing coverage', async () => {
  const scheduler = schedulerOf(driverOf({ fetchBars: async () => ({ records: [] }) }), fileOf(intent()));
  await scheduler.tick();
  await scheduler.tick();
  expect((await readSettlements(root)).items['in_1']).toBeUndefined();
});

it('does not settle a pruned range Intent', async () => {
  const scheduler = schedulerOf(
    driverOf({ fetchBars: async (request) => barsBetween(request) }),
    fileOf(intent({ kinds: ['trade', 'markPrice'] })),
  );
  await scheduler.tick();
  await scheduler.tick();
  expect((await readSettlements(root)).items['in_1']).toBeUndefined();
});

it('does not settle a follow Intent', async () => {
  const scheduler = schedulerOf(
    driverOf({ fetchBars: async (request) => barsBetween(request) }),
    fileOf(intent({ target: { kind: 'follow', from: T0 } })),
  );
  await scheduler.tick();
  await scheduler.tick();
  expect((await readSettlements(root)).items['in_1']).toBeUndefined();
});
```

Use real `readSettlements`; do not mock `settleOnce`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/scheduler.spec.ts -t "settle"`
Expected: FAIL because no settlement file is written.

- [ ] **Step 3: Implement settlement in the tick**

Modify `completeLatest` into a helper that also handles `range`:

- At tick start read `settlements` alongside intents/attempts.
- The existing `completionTargets` list is the set with no left work in this rotation; pass it to the helper.
- For `latest`: after `setCompletion(...)`, call `settleOnce(root, intent.id, at)`.
- For `range`: if `Object.hasOwn(settlements.items, intent.id)` or `pruned.has(intent.id)`, skip. Otherwise use `targetStart(intent, tf)` / `targetEnd(intent, market, undefined, at, tf)` as the interval, and for every symbol × kind × tf:
  - not-ready if `from > endpoint`;
  - not-ready if `intent.target.to >= lastClosedBar(market, tf, at) + TF_MS[tf]` (a requested bar is still open);
  - not-ready if `blockedWindows(attempts, seriesId, sinceRetry)` is non-empty;
  - require `await completeCoverage(key, from, endpoint)`.
  If all ready, `settleOnce(root, intent.id, at)` with no detail (no UI copy in the fact store).
- `follow` stays untouched.
- Do not settle when `seriesTotal` is 0 / no supported kind or tf; the same `prepared`/market checks must reject it before the loop.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/scheduler.spec.ts`
Expected: PASS, including existing scheduler tests.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/lake/scheduler.ts packages/dsh-invest/tests/host/lake/scheduler.spec.ts
git commit -m "feat(lake): settle range and latest Intents once"
```

---

### Task 3: Project lifecycle fields into IntentView/TaskView

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/projections.ts`
- Modify: `packages/dsh-invest/src/host/lake/routes.ts`
- Modify: `packages/dsh-invest/src/client/downloads-api.ts`
- Modify: `packages/dsh-invest/src/client/downloads-workspace.ts`
- Test: `packages/dsh-invest/tests/client/downloads-workspace.spec.ts`, `packages/dsh-invest/tests/client/downloads-page.spec.tsx`

**Interfaces:**
- Consumes: `Settlement`, `SettlementsFile`, `readSettlements`, `removeSettlement`; `AttemptRecord`.
- Produces:
```ts
interface AttemptSummary {
  readonly at: number
  readonly outcome: 'bars' | 'empty' | 'error'
  readonly code?: string
  readonly message?: string
}

interface IntentView {
  // existing fields…
  readonly startedAt: number
  readonly finishedAt?: number
  readonly detail?: string
  readonly lastAttempt?: AttemptSummary
}

interface TaskView {
  // existing fields…
  readonly startedAt: number
  readonly finishedAt?: number
  readonly detail?: string
  readonly lastAttempt?: AttemptSummary
}
```

- [ ] **Step 1: Write the failing projection test**

In `downloads-workspace.spec.ts` add:

```ts
it('keeps finishedAt only when every member Intent is done', () => {
  const tasks = projectTasks([
    intentOf({ id: 'a', state: 'done', finishedAt: 200, startedAt: 10 }),
    intentOf({ id: 'b', state: 'running', startedAt: 20 }),
  ], [seriesOf('BTCUSDT', 'a'), seriesOf('BTCUSDT', 'b')], []);
  expect(tasks[0]?.finishedAt).toBeUndefined();
  expect(tasks[0]?.startedAt).toBe(10);
  expect(tasks[0]?.lastAttempt).toMatchObject({ at: 300, outcome: 'error' });
});
```

Also add `intentOf` defaults for `startedAt` and an optional `lastAttempt` in that test fixture.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-workspace.spec.ts -t "finishedAt"`
Expected: FAIL because `finishedAt`/`lastAttempt` do not exist.

- [ ] **Step 3: Implement projection**

- In `projections.ts`, extend `ProjectIntentArgs` with `settlement?: Settlement` and `lastAttempt?: AttemptSummary`; set `startedAt: intent.createdAt`, `finishedAt: settlement?.finishedAt`, `detail: settlement?.detail ?? lastAttempt?.message`, `lastAttempt`.
- In `routes.ts` `viewsOf`, read settlements once alongside attempts; filter attempts by `type === 'attempt'` and pick the last per Intent; pass both to `projectIntent`.
- In `downloads-api.ts`, add the four optional/required fields to `IntentView`.
- In `downloads-workspace.ts`, add fields to `TaskView` and aggregate:
  - `startedAt = Math.min(...intents.startedAt)`;
  - `finishedAt` only if every member state is `done` and every `finishedAt` defined, then `Math.max`;
  - `lastAttempt` with max `at`;
  - `detail` from the first settled Intent, else the max `lastAttempt.message`.
- Do not compute `finishedAt` from coverage.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-workspace.spec.ts tests/client/downloads-page.spec.tsx tests/host/lake/projections.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/lake/projections.ts packages/dsh-invest/src/host/lake/routes.ts packages/dsh-invest/src/client/downloads-api.ts packages/dsh-invest/src/client/downloads-workspace.ts packages/dsh-invest/tests/client/downloads-workspace.spec.ts packages/dsh-invest/tests/client/downloads-page.spec.tsx
git commit -m "feat(downloads): project settle time and last attempt"
```

---

### Task 4: UI sections, elapsed time, and detail

**Files:**
- Modify: `packages/dsh-invest/src/client/components/downloads/task-list.tsx`
- Modify: `packages/dsh-invest/src/client/i18nZh.ts`, `packages/dsh-invest/src/client/i18nEn.ts`
- Modify: `packages/dsh-invest/src/client/styles.ts`
- Test: `packages/dsh-invest/tests/client/downloads-page.spec.tsx`
- E2E: `e2e/download_historical_data/20-task-states.spec.ts`

**Interfaces:**
- Consumes: `TaskView.startedAt/finishedAt/detail/lastAttempt`; `formatDuration` from `downloads-workspace.ts`.
- Produces: task list renders two sections with `data-testid="downloads-task-live"` and `data-testid="downloads-task-settled"`.

- [ ] **Step 1: Write the failing UI test**

```ts
it('groups live and settled tasks and shows duration/detail', async () => {
  const view = await openDownloads(makeApi({
    intents: [
      intentOf({ id: 'in_done', state: 'done', startedAt: T0, finishedAt: T0 + 90_000, detail: 'all series complete' }),
      intentOf({ id: 'in_live', state: 'running', startedAt: T0, lastAttempt: { at: T0 + 30_000, outcome: 'error', message: '429 too many requests' } }),
    ],
    series: [/* one row per Intent, same symbol */],
  }).api);
  expect(view.query('[data-testid="downloads-task-live"]')).not.toBeNull();
  expect(view.query('[data-testid="downloads-task-settled"]')).not.toBeNull();
  expect(view.text()).toContain(DICT_ZH['downloads.task.elapsed']);
  expect(view.text()).toContain('429 too many requests');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-page.spec.tsx -t "groups live and settled"`
Expected: FAIL because sections do not exist.

- [ ] **Step 3: Implement the list**

- In `TaskList`, split `visible` into `live` (`state !== 'done'`) and `settled` (`state === 'done'`), preserving existing sort order inside each.
- Render:
  - `<section data-testid="downloads-task-live">` with heading `t('downloads.task.live', {count})`;
  - `<section data-testid="downloads-task-settled">` with heading `t('downloads.task.settled', {count})`; only when non-empty.
- Add `useNow` inside `TaskList`: `setInterval(1000)` only while `live.length > 0`; pass `now` to cards.
- Card:
  - show `formatDuration((finishedAt ?? now) - startedAt)` with `data-testid="downloads-card-duration"`;
  - show `downloads.task.progress` `seriesDone/seriesTotal` (existing text is fine);
  - if `detail` present, render `<p data-testid="downloads-card-detail">{detail}</p>`;
  - do not show Pause/Retry for `done` (already state-driven).
- Add i18n keys in both dictionaries:
  - `downloads.task.live`: `进行中 {count}` / `Live {count}`
  - `downloads.task.settled`: `已完成 {count}` / `Done {count}`
  - `downloads.task.elapsed`: `耗时 {duration}` / `Elapsed {duration}`
- Add styles for `.dsh-invest-downloads-task-section`, `.dsh-invest-downloads-task-heading`, `.dsh-invest-downloads-card-detail`.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-page.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Run the focused E2E**

Run:
```bash
DSH_E2E_PATH=e2e/download_historical_data/20-task-states.spec.ts node scripts/e2e.mjs
```
Expected: PASS; update `s5-states.png`.

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/src/client/components/downloads/task-list.tsx packages/dsh-invest/src/client/i18nZh.ts packages/dsh-invest/src/client/i18nEn.ts packages/dsh-invest/src/client/styles.ts packages/dsh-invest/tests/client/downloads-page.spec.tsx e2e/download_historical_data/20-task-states.spec.ts e2e/download_historical_data/screenshots/s5-states.png
git commit -m "feat(downloads): group tasks and show elapsed/detail"
```

---

### Task 5: Two-step delete and settlement cleanup

**Files:**
- Modify: `packages/dsh-invest/src/client/components/downloads/task-detail.tsx`
- Modify: `packages/dsh-invest/src/host/lake/routes.ts`
- Modify: `packages/dsh-invest/src/host/lake/projections.ts` (only if delete needs settlement read)
- Test: `packages/dsh-invest/tests/client/downloads-page.spec.tsx`, `packages/dsh-invest/tests/host/lake/routes.spec.ts`

**Interfaces:**
- Consumes: `removeSettlement` from Task 1.
- Produces: delete button has `data-armed="true|false"`; route `DELETE /lake/intents/:id` removes settlement after intent removal.

- [ ] **Step 1: Write failing tests**

Client test:

```ts
it('requires a second press to delete a task', async () => {
  const view = await openDownloads(makeApi({ intents: [intentOf({ id: 'in_del', state: 'done' })], series: [/* row */] }).api);
  await click(view, '[data-action="detail"]');
  await clickDialog('button[data-action="delete"]');
  expect(trace.deleteIntent).not.toHaveBeenCalled();
  expect(dialogQuery('button[data-action="delete"]')?.getAttribute('data-armed')).toBe('true');
  await clickDialog('button[data-action="delete"]');
  expect(trace.deleteIntent).toHaveBeenCalledWith('in_del');
});
```

Routes tests (import `readSettlements`/`settleOnce` from `src/host/lake/settlements.ts`):

```ts
it('deleting an Intent removes its settlement', async () => {
  const root = await freshRoot();
  const cache = openCache(root);
  const created = fakeRes();
  await handleLakeRoute(req('POST', '/lake/downloads/static', JSON.stringify(createBody())), created, '/lake/downloads/static', lakeDeps(root, cache));
  const id = JSON.parse(created.body).intent.id as string;
  await settleOnce(root, id, NOW);
  const res = fakeRes();
  await handleLakeRoute(req('DELETE', `/lake/intents/${id}`), res, `/lake/intents/${id}`, lakeDeps(root, cache));
  expect(res.status).toBe(200);
  expect((await readSettlements(root)).items[id]).toBeUndefined();
});

it('a read-only instance deletes neither Intent nor settlement', async () => {
  const root = await freshRoot();
  const cache = openCache(root);
  await settleOnce(root, 'in_1', NOW);
  const res = fakeRes();
  await handleLakeRoute(req('DELETE', '/lake/intents/in_1'), res, '/lake/intents/in_1', lakeDeps(root, cache, { readOnly: () => true }));
  expect(res.status).toBe(409);
  expect((await readSettlements(root)).items['in_1']).toBeDefined();
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-page.spec.tsx tests/host/lake/routes.spec.ts -t "delete"`
Expected: FAIL (first press deletes; settlement remains).

- [ ] **Step 3: Implement**

- `TaskDetail`: add `const [armed, setArmed] = useState(false)` and a 3s timer reset; first click sets armed, second calls `onDelete`. Reset on `onClose`/unmount. Button label `t('downloads.detail.deleteConfirm')` when armed, `data-armed={armed}`.
- `routes.ts` DELETE handler: after `deps.completions.remove(id)`, call `await removeSettlement(deps.root, id)` (ignore missing); keep `removed` response.
- Add i18n `downloads.detail.deleteConfirm` in both dictionaries.
- Styles: `.dsh-invest-downloads-danger[data-armed='true']` uses error fill/border.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-page.spec.tsx tests/host/lake/routes.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/components/downloads/task-detail.tsx packages/dsh-invest/src/host/lake/routes.ts packages/dsh-invest/src/client/i18nZh.ts packages/dsh-invest/src/client/i18nEn.ts packages/dsh-invest/src/client/styles.ts packages/dsh-invest/tests/client/downloads-page.spec.tsx packages/dsh-invest/tests/host/lake/routes.spec.ts
git commit -m "feat(downloads): confirm delete and clear settlement"
```

---

### Task 6: Update docs, feature matrix, and final verification

**Files:**
- Modify: `e2e/download_historical_data/feature-matrix.md`
- Modify: `e2e/download_historical_data/RESULTS.md`
- Modify: `e2e/download_historical_data/screenshots/*` (only changed screenshots)
- Modify: `e2e/download_historical_data/03-inspect.spec.ts` (two-step delete)
- Modify: `e2e/download_historical_data/{06,08,09,11,13,16,23,24,25}-*.spec.ts` (add `startedAt` to route-injected Intent fixtures)
- Test: full focused suites listed below.

- [ ] **Step 1: Fix E2E fixtures for the new wire fields**

- Add `startedAt: T0` to every route-injected Intent object in specs 06/08/09/11/13/16/23/24/25 that lacks it. Do not add it to prose or non-Intent objects.
- In `03-inspect.spec.ts`, the delete is now two-step: click `button[data-action="delete"]` once, assert `data-armed="true"`, click again, then assert the card count is zero. Refresh `s6-delete.png`.

- [ ] **Step 2: Update the matrix**

Add rows:
- `E12` 终态结算：range 完整后 `finishedAt` 稳定，删除后消失。
- `E13` 运行/终止信息：卡片显示耗时、`seriesDone/total`、`detail`。
- `E14` 分组：`downloads-task-live` / `downloads-task-settled`。
- `E15` 两段删除：第一次 `data-armed=true`，第二次才发 DELETE。

- [ ] **Step 3: Run focused tests**

```bash
pnpm --filter dsh-invest exec vitest run tests/host/lake/settlements.spec.ts tests/host/lake/scheduler.spec.ts tests/host/lake/routes.spec.ts tests/host/lake/projections.spec.ts tests/client/downloads-workspace.spec.ts tests/client/downloads-page.spec.tsx tests/client/i18n.spec.ts tests/client/styles.spec.ts
pnpm --filter dsh-invest exec tsc -p tsconfig.json --noEmit
pnpm --filter dsh-invest run build
```
Expected: all pass.

- [ ] **Step 4: Run the focused E2E**

```bash
DSH_E2E_PATH=e2e/download_historical_data/03-inspect.spec.ts,e2e/download_historical_data/20-task-states.spec.ts node scripts/e2e.mjs
```
Expected: PASS; refresh screenshots.

- [ ] **Step 5: Commit**

```bash
git add e2e/download_historical_data
git commit -m "test(e2e): cover task settlement and grouped rows"
```

---

## Self-Review

- Spec coverage: settlement fact (Task 1), range/latest settle (Task 2), projection fields (Task 3), UI grouping/duration/detail (Task 4), two-step delete + cleanup (Task 5), docs/E2E (Task 6).
- Excluded by spec: event stream, attempts retention, admission queue — separate plans.
- Type consistency: `Settlement`, `SettlementsFile`, `settleOnce`, `removeSettlement`, `AttemptSummary`, `startedAt/finishedAt/detail/lastAttempt` are defined once and reused with the same names.
- Review Focus tests: Task 1 corrupt file; Task 2 incomplete/pruned/follow; Task 3 mixed group; Task 4 detail/duration; Task 5 delete cleanup + read-only 409; Task 2 and Task 5 together cover first-wins.
