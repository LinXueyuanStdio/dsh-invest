# Executor Session Title Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Derive a deterministic session title from the immutable composition and append `title/title` only when the title changes.

**Architecture:** The title is a log-only projection. A pure `deriveExecutorSessionTitle(header, options?)` builds a readable title from an optional strategy label, executor kinds, and mode; the title reducer keeps the latest `title/title`. No LLM call, no sidecar, no header mutation.

**Tech Stack:** TypeScript 7, Vitest 3, session-format types.

**Spec:** `docs/invest/index.html` §08/§09.

## Global Constraints

- Title is a `title/title` event; no per-session title file.
- No LLM; no network; no model selection.
- Same header always produces the same title.
- A title update is append-only; never rewrite an earlier title event.
- Paper/live mixed must be visible in the title (`mixed`), not hidden.

## Review Focus

- A mixed paper/live composition must not be labeled paper or live.
- A title with no executors must be rejected by the header parser before this package.
- Reopening a session must use the latest title event, not regenerate and overwrite.
- A title update equal to the current text must not append a duplicate event.
- Non-ASCII strategy names must survive unchanged.

---

### Task 1: Deterministic title

**Files:**
- Create: `packages/session/dsh-invest-executor-session-title/src/title.ts`
- Create: `packages/session/dsh-invest-executor-session-title/src/index.ts`
- Test: `packages/session/dsh-invest-executor-session-title/tests/title.spec.ts`

**Interfaces:**
- Produces: `deriveExecutorSessionTitle(header: ExecutorSessionHeader, options?: { strategyName?: string }): string`
- Rule: `<strategyName ?? '执行会话'> · <executor labels> · <mode>`; `mode` is `paper`, `live`, or `mixed`; labels are `pluginId/kind` in header order; maximum 80 characters, truncating only the strategy segment. It never mutates the header; no `strategyName` is added to the wire header.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { deriveExecutorSessionTitle } from '../src/title.ts';

it('marks a mixed session and keeps header order', () => {
  expect(deriveExecutorSessionTitle(headerWith([
    { pluginId: 'binance', kind: 'perp', mode: 'paper' },
    { pluginId: 'longbridge', kind: 'hk', mode: 'live' },
  ]), { strategyName: '多市场组合' })).toBe('多市场组合 · binance/perp + longbridge/hk · mixed');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/title.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `deriveExecutorSessionTitle`**

Read `options.strategyName` when provided; otherwise use `执行会话`. Use `header.compose.executors` labels only; do not add a field to the header. Deduplicate labels; join with ` + `; compute mode from executor modes; truncate the strategy segment to keep the full line ≤ 80 chars.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/title.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-title
git commit -m "feat(executor): derive deterministic session title"
```

---

### Task 2: Title reducer and dedupe

**Files:**
- Modify: `packages/session/dsh-invest-executor-session-title/src/title.ts`
- Test: `packages/session/dsh-invest-executor-session-title/tests/title-reducer.spec.ts`

**Interfaces:**
- Produces:
  - `interface TitleState { text: string; source: 'auto'|'manual' }`
  - `titleReducer(state: TitleState, event: ExecutorEvent): TitleState` — updates only on `title/title`.
  - `type PendingTitleEvent = Omit<ExecutorEvent, 'seq' | 'time'>`
  - `titleEventIfChanged(previous: TitleState | undefined, nextText: string): PendingTitleEvent | undefined` — returns an event only when changed; returns undefined for equal text.

- [ ] **Step 1: Write the failing test**

```ts
it('does not append an equal title', () => {
  const state = { text: 'A · b/perp · paper', source: 'auto' as const };
  expect(titleEventIfChanged(state, state.text)).toBeUndefined();
  expect(titleReducer(state, titleEvent('B', 'manual')).text).toBe('B');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/title-reducer.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement reducer/dedupe**

`titleEventIfChanged` creates `{ type: 'title/title', data: { text, source: 'auto' } }` with no seq/time (the session writer assigns them). Reducer ignores other event types.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-title exec vitest run tests/title-reducer.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-title/src/title.ts packages/session/dsh-invest-executor-session-title/tests/title-reducer.spec.ts
git commit -m "feat(executor): dedupe title events"
```
