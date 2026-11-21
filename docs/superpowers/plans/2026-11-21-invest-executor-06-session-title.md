# Executor Session Title Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Derive a deterministic session title from the immutable composition and append `title/title` only when the effective title changes.

**Architecture:** The title is a log-only projection. A pure `deriveExecutorSessionTitle(header, options?)` builds a readable line from an optional strategy label, the executor labels in header order, and the aggregate mode; a reducer keeps the latest `title/title`; `planTitleWrite` compares the derived line with the latest state and returns a pending event or `undefined`. No LLM, no sidecar, no header mutation.

**Tech Stack:** TypeScript 7, Vitest 3, `dsh-invest-executor-session-format` types only, Node `^22.19.0 || >=24.0.0`.

**Spec:** `docs/invest/index.html` §08/§09/§11.2 I1.

## Global Constraints

- 示例 executorId 必须沿用现有 `<mode>:<venue>:<marketType>[:<timeframe>]` 范式：`paper:binance:usdm`、`paper:binance:spot`、`live:longbridge:stock`、`paper:huatai:stock`；不要用 `e1` / `exec-*` / `executor-*` 这类合成 id。
- Title is a `title/title` event; there is no per-session title file and no header field.
- No LLM, no network, no model selection, no wall-clock input to the derivation.
- The header fixture includes the required `clock` field (`ExecutorSessionClock`, plan 01); the derivation deliberately ignores it and reads only `compose.executors`.
- The same header always produces the same title.
- A title update is append-only; never rewrite or delete an earlier `title/title` event.
- A paper/live composition renders `mixed`; it must not be labeled paper or live.
- A manual title is never overwritten by an automatic derivation.
- Maximum line length is 80 characters; only the strategy segment is truncated, never labels or mode.
- Package is `private: true`; cross-package imports use `workspace:*` and package names, not relative paths.
- All imports use `.ts` extensions and `import type` for types (`verbatimModuleSyntax`).
- Test command for every task: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/<file>.spec.ts`. Run `pnpm install` from the repo root after the first manifest change.
- This is a Node project: keep the plan-00 `vitest.config.ts` (`include: ['tests/**/*.spec.ts']`, no jsdom) and do not add a browser environment.

## Review Focus

- A mixed paper/live composition must render `mixed`, never `paper` or `live`.
- A header with no executors must be rejected by the header parser before this package; `derive` still fails closed with `missing-executors` instead of returning a partial title.
- Reopening a session must use the latest `title/title` event and must not regenerate over a manual title.
- A derived title equal to the current text must not append a duplicate event.
- Non-ASCII strategy names must survive unchanged, including when the strategy segment is truncated.

---

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `src/title.ts` | Pure derivation, reducer, dedupe planner, writer helper; no I/O | `ExecutorSessionHeader`, `ExecutorEvent` type from session-format | `TitleSource`, `TitleState`, `PendingTitleEvent`, `TitleError`, `DEFAULT_TITLE_STRATEGY`, `MAX_TITLE_LENGTH`, `deriveExecutorSessionTitle`, `titleReducer`, `titleEventIfChanged`, `latestTitle`, `planTitleWrite`, `appendSessionTitle` |
| `src/index.ts` | Package surface; no logic | `title.ts` | re-exports the names above |
| `tests/helpers/header.ts` | Header/event fixtures | session-format types | `headerWith`, `ev`, `PAPER_PERP`, `LIVE_HK` |
| `tests/title.spec.ts` | Derivation matrix (mode, order, dedupe, truncation, Unicode) | helpers | — |
| `tests/title-reducer.spec.ts` | Reducer + equal-title dedupe | helpers | — |
| `tests/title-replay.spec.ts` | Latest title, manual precedence, reopen behavior | helpers | — |
| `tests/title-writer.spec.ts` | `appendSessionTitle` appends at most once | helpers | — |
| `package.json` / `tsconfig.tests.json` | Workspace dependency and test-project inclusion (plan 00 owns the two tsconfigs) | — | — |

**Title state transitions pinned by this package**

| Current title | Derived/manual next | `planTitleWrite` result |
|---|---|---|
| none | any | `{ type:'title/title', data:{ text, source:'auto' } }` |
| `auto` | equal text | `undefined` |
| `auto` | different text | `{ type:'title/title', data:{ text, source:'auto' } }` |
| `manual` | equal text | `undefined` |
| `manual` | different text | `undefined` (manual wins; no overwrite) |

---

**Cross-package imports:** `dsh-invest-executor-api`'s `foldTitle` uses `titleReducer` (or `latestTitle`); this package imports only `dsh-invest-executor-session-format`.


### Task 1: Deterministic title derivation

**Files:**
- Create: `packages/session/dsh-invest-executor-session-title/src/title.ts`
- Create: `packages/session/dsh-invest-executor-session-title/tests/helpers/header.ts`
- Create: `packages/session/dsh-invest-executor-session-title/tests/title.spec.ts`
- Modify: `packages/session/dsh-invest-executor-session-title/package.json` (add `dependencies."dsh-invest-executor-session-format": "workspace:*"`)
- Modify: `packages/session/dsh-invest-executor-session-title/tsconfig.tests.json` only if the plan-00 skeleton does not already include `tests/**/*.ts` with `types: ["node"]`

**Interfaces:**
- Consumes: `ComposedExecutorRef`, `ExecutorSessionHeader` from `dsh-invest-executor-session-format`.
- Produces:
  - `const DEFAULT_TITLE_STRATEGY = '执行会话'`
  - `const MAX_TITLE_LENGTH = 80`
  - `class TitleError extends Error { readonly code: 'missing-executors' | 'invalid-title' }`
  - `deriveExecutorSessionTitle(header: ExecutorSessionHeader, options?: { strategyName?: string }): string`
- Format: `<strategy> · <labels joined by ' + '> · <mode>`.
  - `strategy` = `options.strategyName` when it is a non-empty string, otherwise `DEFAULT_TITLE_STRATEGY`.
  - `labels` = `${executor.pluginId}/${executor.kind}` in `header.compose.executors` order, deduplicated by exact label (first occurrence wins).
  - `mode` = `'paper'` if every executor is paper, `'live'` if every executor is live, otherwise `'mixed'`.
  - When the line exceeds 80, keep the ` · labels · mode` suffix intact and truncate only the strategy to `80 - suffix.length` characters, replacing the final retained character with `…` when truncation happens. If the suffix alone is at least 80, return the suffix without the leading ` · `.
- `derive` never mutates the header and never writes `strategyName` into it.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { DEFAULT_TITLE_STRATEGY, deriveExecutorSessionTitle, MAX_TITLE_LENGTH, TitleError } from '../src/title.ts';
import { headerWith, LIVE_HK, PAPER_PERP } from './helpers/header.ts';

it('marks a mixed session and keeps header order', () => {
  expect(deriveExecutorSessionTitle(headerWith([PAPER_PERP, LIVE_HK]), { strategyName: '多市场组合' }))
    .toBe('多市场组合 · binance/perp + longbridge/hk · mixed');
});

it('defaults to the fixed label and keeps non-ASCII unchanged', () => {
  expect(deriveExecutorSessionTitle(headerWith([PAPER_PERP])))
    .toBe(`${DEFAULT_TITLE_STRATEGY} · binance/perp · paper`);
});

it('deduplicates identical labels without reordering', () => {
  expect(deriveExecutorSessionTitle(headerWith([PAPER_PERP, { ...PAPER_PERP, executorId: 'live:longbridge:stock', accountId: 'a2' }]), { strategyName: '组合' }))
    .toBe('组合 · binance/perp · paper');
});

it('labels an all-live composition as live', () => {
  expect(deriveExecutorSessionTitle(headerWith([LIVE_HK]), { strategyName: '仅实盘' }))
    .toBe('仅实盘 · longbridge/hk · live');
});

it('truncates only the strategy segment to 80 characters', () => {
  const title = deriveExecutorSessionTitle(headerWith([PAPER_PERP, LIVE_HK]), { strategyName: '长'.repeat(100) });
  expect(title).toBe(`${'长'.repeat(40)}… · binance/perp + longbridge/hk · mixed`);
  expect(title.length).toBe(MAX_TITLE_LENGTH);
});

it('fails closed when the header has no executors', () => {
  expect(() => deriveExecutorSessionTitle(headerWith([]))).toThrow(TitleError);
});
```

`tests/helpers/header.ts` is created in this step:

```ts
import type { ComposedExecutorRef, ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';

export const PAPER_PERP: ComposedExecutorRef = {
  executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', accountRef: 'vault:paper',
};

export const LIVE_HK: ComposedExecutorRef = {
  executorId: 'live:longbridge:stock', pluginId: 'longbridge', kind: 'hk', mode: 'live', accountId: 'a2', venue: 'longbridge', accountRef: 'vault:live',
};

export function headerWith(executors: readonly ComposedExecutorRef[]): ExecutorSessionHeader {
  return {
    type: 'executor-session',
    version: 1,
    executorSessionId: 'es_1',
    createdAt: 1_760_000_000_000,
    origin: 'agent',
    clock: { schedule: { kind: 'every', everyMs: 60_000 } },
    compose: { executors },
    risk: { mode: 'human-approval', limits: {} },
  };
}

export function ev(seq: number, type: string, data: unknown): ExecutorEvent {
  return { seq, time: 1_760_000_000_000 + seq, type: type as ExecutorEvent['type'], data };
}
```

`clock` is required on `ExecutorSessionHeader` (`ExecutorSessionClock`), so this typed literal must supply it or TypeScript rejects the fixture. `headerWith` is not parsed, and `deriveExecutorSessionTitle`/`planTitleWrite` read only `header.compose.executors` — never `header.clock` — so the schedule cannot influence the title.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/title.spec.ts`
Expected: FAIL — `../src/title.ts` cannot be resolved.

- [ ] **Step 3: Implement `deriveExecutorSessionTitle`**

Build labels with a `Set<string>`; compute mode with two booleans (`hasPaper`, `hasLive`). Build `suffix = \` · ${labels.join(' + ')} · ${mode}\``. If `labels.length === 0` throw `TitleError('missing-executors', ...)`. If `suffix.length >= MAX_TITLE_LENGTH` return `suffix.slice(3)`; otherwise `budget = MAX_TITLE_LENGTH - suffix.length`; if `strategy.length > budget` use `strategy.slice(0, budget - 1) + '…'`; return `${strategy}${suffix}`. Add the workspace dependency and test include, then `pnpm install` from the repo root.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/title.spec.ts`
Expected: PASS — 6 tests.

- [ ] **Step 5: Typecheck and commit**

Run: `pnpm --filter dsh-invest-executor-session-title run typecheck`
Expected: PASS.

```bash
git add packages/session/dsh-invest-executor-session-title
git commit -m "feat(executor): derive deterministic session title"
```

---

### Task 2: Title reducer and equal-title dedupe

**Files:**
- Modify: `packages/session/dsh-invest-executor-session-title/src/title.ts`
- Create: `packages/session/dsh-invest-executor-session-title/tests/title-reducer.spec.ts`

**Interfaces:**
- Produces:
  - `type TitleSource = 'auto' | 'manual'`
  - `interface TitleState { readonly text: string; readonly source: TitleSource }`
  - `type PendingTitleEvent = Omit<ExecutorEvent, 'seq' | 'time'>`
  - `titleReducer(state: TitleState, event: ExecutorEvent): TitleState` and `titleReducer(state: TitleState | undefined, event: ExecutorEvent): TitleState | undefined` — updates only on `title/title`; ignores every other type by returning the input state unchanged (same reference). The undefined overload returns `undefined` for a non-title event and a state for a title event.
  - `titleEventIfChanged(previous: TitleState | undefined, nextText: string, source?: TitleSource): PendingTitleEvent | undefined` — returns `undefined` when `nextText === previous?.text`; otherwise returns `{ type:'title/title', data:{ text: nextText, source: source ?? 'auto' } }` with no `seq`/`time`.
- A `title/title` data with non-string `text` throws `TitleError('invalid-title')`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { TitleError, titleEventIfChanged, titleReducer, type TitleState } from '../src/title.ts';
import { ev } from './helpers/header.ts';

const STATE: TitleState = { text: 'A · binance/perp · paper', source: 'auto' };

it('does not append an equal title', () => {
  expect(titleEventIfChanged(STATE, STATE.text)).toBeUndefined();
  expect(titleEventIfChanged(undefined, 'A')).toEqual({ type: 'title/title', data: { text: 'A', source: 'auto' } });
  expect(titleEventIfChanged(STATE, 'B', 'manual')).toEqual({ type: 'title/title', data: { text: 'B', source: 'manual' } });
});

it('emits a pending event without seq or time', () => {
  const event = titleEventIfChanged(undefined, 'A');
  expect(event).toBeDefined();
  expect('seq' in event!).toBe(false);
  expect('time' in event!).toBe(false);
});

it('updates only on title/title and keeps other events by reference', () => {
  expect(titleReducer(STATE, ev(1, 'title/title', { text: 'B', source: 'manual' }))).toEqual({ text: 'B', source: 'manual' });
  expect(titleReducer(STATE, ev(2, 'turn/start', { turn: 1 }))).toBe(STATE);
  expect(titleReducer(undefined, ev(3, 'title/title', { text: 'C' }))).toEqual({ text: 'C', source: 'auto' });
});

it('rejects a title event without text', () => {
  expect(() => titleReducer(STATE, ev(1, 'title/title', { source: 'auto' }))).toThrow(TitleError);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/title-reducer.spec.ts`
Expected: FAIL — `titleReducer` is not exported.

- [ ] **Step 3: Implement reducer and planner**

`titleReducer` narrows `event.data` with a local object check; source defaults to `'auto'`. `titleEventIfChanged` trims nothing (whitespace is content) and compares exact text. The returned event contains only `type` and `data`; the session writer adds `seq`/`time`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/title-reducer.spec.ts`
Expected: PASS — 4 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-title/src/title.ts packages/session/dsh-invest-executor-session-title/tests/title-reducer.spec.ts
git commit -m "feat(executor): dedupe title events"
```

---

### Task 3: Latest title, manual precedence, and reopen behavior

**Files:**
- Modify: `packages/session/dsh-invest-executor-session-title/src/title.ts`
- Create: `packages/session/dsh-invest-executor-session-title/tests/title-replay.spec.ts`

**Interfaces:**
- Produces:
  - `latestTitle(events: readonly ExecutorEvent[]): TitleState | undefined`
  - `planTitleWrite(header: ExecutorSessionHeader, options: { strategyName?: string } | undefined, events: readonly ExecutorEvent[]): PendingTitleEvent | undefined`
- `planTitleWrite` decision order:
  1. `current = latestTitle(events)`; `derived = deriveExecutorSessionTitle(header, options)`.
  2. If `current === undefined` → auto event for `derived`.
  3. If `current.source === 'manual'` → `undefined` regardless of `derived`.
  4. If `current.text === derived` → `undefined`.
  5. Otherwise → auto event for `derived`.
- Reopening a session reads `latestTitle`; it never derives first and never rewrites an earlier title.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { latestTitle, planTitleWrite } from '../src/title.ts';
import { ev, headerWith, PAPER_PERP } from './helpers/header.ts';

const HEADER = headerWith([PAPER_PERP]);

it('reopens at the latest title and never regenerates over a manual one', () => {
  const events = [ev(1, 'title/title', { text: '手动标题', source: 'manual' })];
  expect(latestTitle(events)?.text).toBe('手动标题');
  expect(planTitleWrite(HEADER, { strategyName: '新组合' }, events)).toBeUndefined();
  expect(latestTitle([...events, ev(2, 'title/title', { text: '更新', source: 'manual' })])?.text).toBe('更新');
});

it('appends an automatic title when none exists', () => {
  expect(planTitleWrite(HEADER, { strategyName: '组合' }, [])).toEqual({
    type: 'title/title',
    data: { text: '组合 · binance/perp · paper', source: 'auto' },
  });
});

it('does not append when the derived title equals the latest automatic title', () => {
  const events = [ev(1, 'title/title', { text: '组合 · binance/perp · paper', source: 'auto' })];
  expect(planTitleWrite(HEADER, { strategyName: '组合' }, events)).toBeUndefined();
});

it('replaces a changed automatic title with a new automatic event', () => {
  const events = [ev(1, 'title/title', { text: '旧组合 · binance/perp · paper', source: 'auto' })];
  expect(planTitleWrite(HEADER, { strategyName: '新组合' }, events)).toMatchObject({ data: { text: '新组合 · binance/perp · paper', source: 'auto' } });
});

it('returns undefined for an empty log with no title only through latestTitle', () => {
  expect(latestTitle([])).toBeUndefined();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/title-replay.spec.ts`
Expected: FAIL — `latestTitle`/`planTitleWrite` are not exported.

- [ ] **Step 3: Implement latest/planner**

`latestTitle` folds with `titleReducer` starting from `undefined`. `planTitleWrite` implements the five-branch order exactly; it derives before the manual check only because the derivation is pure and cheap — the manual branch still returns `undefined`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/title-replay.spec.ts`
Expected: PASS — 5 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-title/src/title.ts packages/session/dsh-invest-executor-session-title/tests/title-replay.spec.ts
git commit -m "feat(executor): plan title writes from the latest event"
```

---

### Task 4: Writer helper and package surface

**Files:**
- Modify: `packages/session/dsh-invest-executor-session-title/src/title.ts`
- Create: `packages/session/dsh-invest-executor-session-title/src/index.ts`
- Create: `packages/session/dsh-invest-executor-session-title/tests/title-writer.spec.ts`

**Interfaces:**
- Produces:
  - `appendSessionTitle(options: { header: ExecutorSessionHeader; events: readonly ExecutorEvent[]; append: (event: PendingTitleEvent) => Promise<void>; strategyName?: string }): Promise<string | undefined>`
- `appendSessionTitle` computes `planTitleWrite`; when an event is planned it awaits `append(event)` once and returns the planned text; when nothing is planned it returns the latest title text (`latestTitle(events)?.text`) or `undefined` for an empty log with no title. It performs no I/O of its own.
- `src/index.ts` re-exports all public names (values and types) from `title.ts`.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import * as title from '../src/index.ts';
import { appendSessionTitle, type PendingTitleEvent } from '../src/title.ts';
import { ev, headerWith, PAPER_PERP } from './helpers/header.ts';

const HEADER = headerWith([PAPER_PERP]);

it('appends exactly one event across repeated calls and returns the effective text', async () => {
  const events: PendingTitleEvent[] = [];
  const append = async (event: PendingTitleEvent) => {
    events.push(event);
  };

  const first = await appendSessionTitle({ header: HEADER, events: [], append });
  expect(first).toBe('执行会话 · binance/perp · paper');
  expect(events).toHaveLength(1);

  const typedEvents = events.map((event, index) => ({ ...event, seq: index + 1, time: index + 1 }));
  const second = await appendSessionTitle({ header: HEADER, events: typedEvents, append });
  expect(second).toBe(first);
  expect(events).toHaveLength(1);
});

it('keeps a manual title and appends nothing', async () => {
  const events = [ev(1, 'title/title', { text: '手动标题', source: 'manual' })];
  const appended: unknown[] = [];
  const text = await appendSessionTitle({ header: HEADER, events, append: async (event) => { appended.push(event); } });
  expect(text).toBe('手动标题');
  expect(appended).toEqual([]);
});

it('exports the package surface', () => {
  expect(title.deriveExecutorSessionTitle).toBeTypeOf('function');
  expect(title.titleReducer).toBeTypeOf('function');
  expect(title.planTitleWrite).toBeTypeOf('function');
  expect(title.appendSessionTitle).toBeTypeOf('function');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/title-writer.spec.ts`
Expected: FAIL — `appendSessionTitle` is not exported.

- [ ] **Step 3: Implement the helper and export surface**

`appendSessionTitle` calls `planTitleWrite(header, { strategyName }, events)`. If `planned` exists, await `append(planned)` and return `planned.data.text`; otherwise return `latestTitle(events)?.text`. Type the `append` callback as `(event: PendingTitleEvent) => Promise<void>`. `src/index.ts` uses `export { ... }` and `export type { ... }`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/title-writer.spec.ts`
Expected: PASS — 3 tests.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-title/src/title.ts packages/session/dsh-invest-executor-session-title/src/index.ts packages/session/dsh-invest-executor-session-title/tests/title-writer.spec.ts
git commit -m "feat(executor): append titles only when changed"
```
