# Executor Session Actions Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an executor-session view tab that shows the session's compose actions grouped by executor, the live `invest_action` catalog with definitions, and this session's ready client actions plus recent call traces.

**Architecture:** The core host exposes two read-only routes (`/dsh-invest/action-catalog`, `/dsh-invest/action-traces`) backed by the existing broker manifest, a shared `actionDetailOf` mapper, and a bounded in-memory trace ring recorded at the `invest_action` tool boundary. The `dsh-invest-executor-context` client plugin registers a second `ExecutorSessionTab` that fetches those routes, renders three cards, and keeps its own locale hub.

**Tech Stack:** TypeScript 7, Cordis host/client plugins, React 18, Vitest + jsdom, esbuild, pnpm workspaces.

**Spec:** `docs/superpowers/specs/2026-11-22-executor-actions-tab-design.md`

## Global Constraints

- Trace ring capacity **200**; default response limit **50**; max limit **200**; `argKeys` max **20** keys and **40** characters per key; **no argument values, result bodies, prompts, or persistence**.
- Confirmed exact values: routes `GET /dsh-invest/action-catalog` and `GET /dsh-invest/action-traces`; tab id `executor-context:actions`; tab order **17**; traces poll **5 s**; only the active tab is mounted (do not add cross-tab polling).
- `outcome` is whether the thing happened: business rejection (`ok:true` result body `{ok:false, code, message}`) is `rejected`, `ActionResult.ok === false` is `failed`, otherwise `ok`.
- Catalog data must be the **same manifest and the same `actionDetailOf`** the agent sees; do not add a second description/example source.
- No `sessionId` in `/action-catalog` means **host-only, never the broker's legacy bucket**.
- No execution from the UI; the only write is copying the example call to the clipboard.
- No new package, no nav page, no window; only `packages/dsh-invest-executor-context` gains a tab.
- All new UI copy goes in `src/client/i18nZh.ts` / `i18nEn.ts` under `executor.actions.*`; English must satisfy the `DictKey` record.
- Every top-level style selector starts with `.dsh-invest-executor-context`; responsiveness uses `@container` only; `@media` only `prefers-reduced-motion`.
- Tests assert behavior, not log text. Do not run the full repository suite; run the commands in each task.

## Review Focus

1. **Business rejection must not render as success** (risk/order-gate/session-not-running rejections arrive as successful tool calls) — pinned in Task 3 and Task 9.
2. **No-session catalog requests must not borrow another page's readiness** (broker legacy bucket) — pinned in Task 4 and Task 10.
3. **Argument values must never leak into traces** (only action-args top-level keys are recorded) — pinned in Task 1, Task 3, and Task 8.
4. **A restarted host must not claim "never called"** (trace response carries `since`) — pinned in Task 2, Task 5, and Task 10.
5. **Polling and stale responses must stop with the tab** (active-only mount, abort on unmount, ignore stale completions) — pinned in Task 10.

---

## File Structure

**Core host (`packages/dsh-invest`)**
- Create `src/shared/action-catalog.ts` — wire types, limits, `argKeysOf`.
- Create `src/host/actions/trace.ts` — bounded trace ring.
- Modify `src/host/actions/tool.ts` — `traceOutcomeOf`, `RegisterToolOptions.trace`, record at execute boundary.
- Create `src/host/actions/catalog-bridge.ts` — host/manifest/branch face + fallback.
- Create `src/host/actions/routes.ts` — `/action-catalog` and `/action-traces` handlers.
- Modify `src/index.ts` — create ring/bridge, wire extras and tool trace, dispatch the two routes.
- Tests: `tests/host/actions/action-catalog.spec.ts`, `trace.spec.ts`, `catalog-bridge.spec.ts`, `routes.spec.ts`; append to `tests/host/actions/tool.spec.ts`.

**Plugin (`packages/dsh-invest-executor-context`)**
- Create `src/client/action-catalog.ts` — wire types + fetch functions.
- Create `src/client/actions-model.ts` — pure grouping/search/filter.
- Create `src/client/components/compose-actions-card.tsx`.
- Create `src/client/components/catalog-browser.tsx`.
- Create `src/client/components/session-debug-card.tsx`.
- Create `src/client/components/actions-tab.tsx`.
- Modify `src/client/constants.ts`, `src/client/index.tsx`, `src/client/i18nZh.ts`, `src/client/i18nEn.ts`, `src/client/styles.ts`.
- Modify `tests/client/helpers.tsx` (add `actions` fixture), `tests/client/apply.spec.tsx`.
- Create `tests/client/action-catalog.spec.ts`, `actions-model.spec.ts`, `actions-tab.spec.tsx`.
- Docs: `README.md`, `CHANGELOG.md`; `AGENTS.md` package line.

---

### Task 1: Shared action-catalog contract

**Files:**
- Create: `packages/dsh-invest/src/shared/action-catalog.ts`
- Test: `packages/dsh-invest/tests/host/actions/action-catalog.spec.ts`

**Interfaces:**
- Consumes: `InvestActionInfo` from `./actions.ts`.
- Produces:
  - types `ActionTraceOutcome`, `ActionTrace`, `ActionCatalogClient`, `ActionCatalogEntry`, `ActionCatalogPayload`, `ActionTraceList`;
  - constants `ACTION_TRACE_CAPACITY = 200`, `ACTION_TRACE_DEFAULT_LIMIT = 50`, `ACTION_TRACE_MAX_LIMIT = 200`, `ACTION_ARG_KEY_LIMIT = 20`, `ACTION_ARG_KEY_MAX_LENGTH = 40`;
  - `argKeysOf(args: unknown): readonly string[]`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, test } from 'vitest';
import {
  ACTION_ARG_KEY_LIMIT,
  ACTION_ARG_KEY_MAX_LENGTH,
  ACTION_TRACE_CAPACITY,
  ACTION_TRACE_DEFAULT_LIMIT,
  ACTION_TRACE_MAX_LIMIT,
  argKeysOf,
} from '../../../src/shared/action-catalog.ts';

describe('action-catalog contract', () => {
  test('limits are the documented values', () => {
    expect(ACTION_TRACE_CAPACITY).toBe(200);
    expect(ACTION_TRACE_DEFAULT_LIMIT).toBe(50);
    expect(ACTION_TRACE_MAX_LIMIT).toBe(200);
    expect(ACTION_ARG_KEY_LIMIT).toBe(20);
    expect(ACTION_ARG_KEY_MAX_LENGTH).toBe(40);
  });

  test('argKeysOf keeps sorted top-level keys only, never values', () => {
    expect(argKeysOf({ b: 'secret-value', a: 1 })).toEqual(['a', 'b']);
    expect(argKeysOf({ z: 1, a: 2, m: 3 })).toEqual(['a', 'm', 'z']);
    expect(argKeysOf(undefined)).toEqual([]);
    expect(argKeysOf(null)).toEqual([]);
    expect(argKeysOf('x')).toEqual([]);
    expect(argKeysOf(['a'])).toEqual([]);
    expect(JSON.stringify(argKeysOf({ apiKey: 'sk-live' }))).not.toContain('sk-live');
  });

  test('argKeysOf caps key count and key length after sorting', () => {
    const many = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`k${String(i).padStart(2, '0')}`, i]));
    expect(argKeysOf(many)).toHaveLength(ACTION_ARG_KEY_LIMIT);
    expect(argKeysOf(many)).toEqual(Array.from({ length: ACTION_ARG_KEY_LIMIT }, (_, i) => `k${String(i).padStart(2, '0')}`));
    expect(argKeysOf({ ['x'.repeat(80)]: 1 })[0]).toHaveLength(ACTION_ARG_KEY_MAX_LENGTH);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/action-catalog.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/shared/action-catalog.ts`**

Define the types above exactly as in the spec §8, and implement `argKeysOf` as: return `[]` unless `args` is a plain object; take `Object.keys`, filter empty, sort, slice to `ACTION_ARG_KEY_LIMIT`, map each to `key.slice(0, ACTION_ARG_KEY_MAX_LENGTH)`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/action-catalog.spec.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/action-catalog.ts packages/dsh-invest/tests/host/actions/action-catalog.spec.ts
git commit -m "feat(executor): add the action catalog and trace contract"
```

---

### Task 2: Bounded trace ring

**Files:**
- Create: `packages/dsh-invest/src/host/actions/trace.ts`
- Test: `packages/dsh-invest/tests/host/actions/trace.spec.ts`

**Interfaces:**
- Consumes: `ActionTrace`, limits from Task 1.
- Produces:
  - `ActionTraceFilter { sessionId?: string; limit?: number }`;
  - `ActionTraceRing { record(entry: ActionTrace): void; list(filter?: ActionTraceFilter): ActionTraceList }` (reuses the wire `ActionTraceList` from Task 1; no second listing type);
  - `createActionTraceRing(options?: { capacity?: number; now?: () => number }): ActionTraceRing`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, test } from 'vitest';
import { createActionTraceRing } from '../../../src/host/actions/trace.ts';

function trace(action: string, sessionId?: string) {
  return { at: 1, action, meta: false, outcome: 'ok' as const, ms: 1, ...(sessionId === undefined ? {} : { sessionId }), argKeys: [] };
}

describe('action trace ring', () => {
  test('newest first, filtered by exact session, limit clamped, since fixed', () => {
    const ring = createActionTraceRing({ capacity: 3, now: () => 1234 });
    ring.record(trace('a.one', 's1'));
    ring.record(trace('a.two', 's2'));
    ring.record(trace('a.three', 's1'));
    expect(ring.list().since).toBe(1234);
    expect(ring.list().traces.map((entry) => entry.action)).toEqual(['a.three', 'a.two', 'a.one']);
    expect(ring.list({ sessionId: 's1' }).traces.map((entry) => entry.action)).toEqual(['a.three', 'a.one']);
    expect(ring.list({ sessionId: 's1' }).total).toBe(2);
    expect(ring.list({ limit: 1 }).traces).toHaveLength(1);
    expect(ring.list({ limit: 999 }).traces).toHaveLength(3);
    expect(ring.list({ limit: 0 }).traces).toHaveLength(1);
  });

  test('capacity drops the oldest entry', () => {
    const ring = createActionTraceRing({ capacity: 2, now: () => 1 });
    for (const name of ['a.one', 'a.two', 'a.three']) ring.record(trace(name));
    expect(ring.list().traces.map((entry) => entry.action)).toEqual(['a.three', 'a.two']);
    expect(ring.list().total).toBe(2);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/trace.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `createActionTraceRing`**

Store newest-first. Normalize capacity to an integer in `1..ACTION_TRACE_CAPACITY`, default `ACTION_TRACE_CAPACITY`. `since` is read once at creation via `options.now ?? Date.now`. `list` filters exact `sessionId` when provided, reports `total` as the filtered count, and clamps `limit` to `1..min(capacity, ACTION_TRACE_MAX_LIMIT)` with default `ACTION_TRACE_DEFAULT_LIMIT`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/trace.spec.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/actions/trace.ts packages/dsh-invest/tests/host/actions/trace.spec.ts
git commit -m "feat(executor): keep a bounded ring of invest_action calls"
```

---

### Task 3: Record outcome and trace at the tool boundary

**Files:**
- Modify: `packages/dsh-invest/src/host/actions/tool.ts` (around `RegisterToolOptions`, `businessFailureOf`, and `registerInvestActionTool.execute`)
- Test: `packages/dsh-invest/tests/host/actions/tool.spec.ts` (append a `describe`)

**Interfaces:**
- Consumes: `ActionTrace`, `argKeysOf` from Task 1.
- Produces:
  - `traceOutcomeOf(result: ActionResult): { outcome: ActionTraceOutcome; code?: string }`;
  - `RegisterToolOptions.trace?: (entry: ActionTrace) => void`;
  - every `execute` call invokes `trace` exactly once with `{ at, action, meta, outcome, code?, ms, sessionId?, argKeys }`.

- [ ] **Step 1: Write the failing test**

Append to `tests/host/actions/tool.spec.ts`:

```ts
import { traceOutcomeOf } from '../../../src/host/actions/tool.ts';
import type { ActionTrace } from '../../../src/shared/action-catalog.ts';

describe('invest_action traces', () => {
  test('outcome reflects the business result, not just the tool result', () => {
    expect(traceOutcomeOf({ ok: true, result: { done: true } })).toEqual({ outcome: 'ok' });
    expect(traceOutcomeOf({ ok: true, result: { ok: false, code: 'bad-args', message: 'no' } }))
      .toEqual({ outcome: 'rejected', code: 'bad-args' });
    expect(traceOutcomeOf({ ok: false, code: 'timeout', message: 'slow', retryable: false }))
      .toEqual({ outcome: 'failed', code: 'timeout' });
  });

  test('execute records action-args keys, meta flag, session and outcome', async () => {
    const traces: ActionTrace[] = [];
    const definitions: InvestActionToolDefinition[] = [];
    registerInvestActionTool(
      { register(tool) { definitions.push(tool); return () => undefined; } },
      makeBroker({ host: [hostAction('host.echo')] }),
      { trace: (entry) => traces.push(entry) },
    );
    const tool = definitions[0]!;
    await tool.execute({ name: 'host.echo', args: { b: 2, a: 1 } }, { agent: { session: { id: 's1' } } });
    expect(traces).toHaveLength(1);
    expect(traces[0]).toMatchObject({ action: 'host.echo', meta: false, outcome: 'ok', sessionId: 's1', argKeys: ['a', 'b'] });
    expect(JSON.stringify(traces[0])).not.toContain('\"a\":1');
  });

  test('meta and missing-name calls are traceable', async () => {
    const traces: ActionTrace[] = [];
    const definitions: InvestActionToolDefinition[] = [];
    registerInvestActionTool(
      { register(tool) { definitions.push(tool); return () => undefined; } },
      makeBroker(),
      { trace: (entry) => traces.push(entry) },
    );
    await definitions[0]!.execute({ name: 'list_actions', args: { query: 'chart' } });
    await definitions[0]!.execute({ name: '' });
    expect(traces[0]).toMatchObject({ action: 'list_actions', meta: true, outcome: 'ok', argKeys: ['query'] });
    expect(traces[1]).toMatchObject({ action: '(no name)', meta: false, outcome: 'failed', code: 'bad-args' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/tool.spec.ts`
Expected: FAIL — `traceOutcomeOf` is not exported.

- [ ] **Step 3: Implement `traceOutcomeOf` and the trace hook**

Export `traceOutcomeOf` using the existing `businessFailureOf` judgment. Add `trace?` to `RegisterToolOptions`. In `execute`, after screenshot materialization produces the final result and before returning, call `options.trace?.({ at: started, action: actionName === '' ? '(no name)' : actionName, meta: actionName === 'list_actions' || actionName === 'view_action', ...traceOutcomeOf(final), ms: Date.now() - started, ...(context.sessionId === undefined ? {} : { sessionId: context.sessionId }), argKeys: argKeysOf(record?.args) })`. `record.args` is the action args object from the tool payload, not the envelope.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/tool.spec.ts`
Expected: PASS (existing tests plus 3 new ones).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/actions/tool.ts packages/dsh-invest/tests/host/actions/tool.spec.ts
git commit -m "feat(executor): trace invest_action calls with their real outcome"
```

---

### Task 4: Catalog bridge (host-only, session-scoped, fallback)

**Files:**
- Create: `packages/dsh-invest/src/host/actions/catalog-bridge.ts`
- Test: `packages/dsh-invest/tests/host/actions/catalog-bridge.spec.ts`

**Interfaces:**
- Consumes: `ActionRegistry` (list), `ActionTraceRing` (Task 2), `actionDetailOf` and `ActionManifest` from `./tool.ts` / `./broker.ts`, contract types (Task 1).
- Produces:
  - `ActionCatalogBridge`:
    - `catalog(sessionId?: string): ActionCatalogPayload`;
    - `traces(filter?: ActionTraceFilter): ActionTraceList`;
    - `trace(entry: ActionTrace): void`;
    - `bindClientManifest(manifest: (sessionId: string) => ActionManifest): void`.
  - `createActionCatalogBridge(options: { hostActions: Pick<ActionRegistry, 'list'>; ring: ActionTraceRing; detailOf?: (action: InvestActionInfo) => ActionCatalogEntry }): ActionCatalogBridge`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, test } from 'vitest';
import { createActionRegistry } from '../../../src/shared/actions/registry.ts';
import { createActionTraceRing } from '../../../src/host/actions/trace.ts';
import { createActionCatalogBridge } from '../../../src/host/actions/catalog-bridge.ts';
import type { InvestAction } from '../../../src/shared/actions.ts';
import type { ActionManifest } from '../../../src/host/actions/broker.ts';

function hostAction(name: string): InvestAction {
  return { name, side: 'host', title: name, args: { type: 'object', required: ['q'], properties: { q: { type: 'string' } } }, idempotency: 'pure', run: async () => ({}) };
}

function manifestOf(actions: ActionManifest['actions']): ActionManifest {
  return { actions, client: { connected: true, paths: ['chart'], path: 'chart', sessionId: 's1' }, indicatorEngines: [] };
}

describe('action catalog bridge', () => {
  test('no session id is host-only even after binding a client manifest', () => {
    const registry = createActionRegistry();
    registry.register(hostAction('host.echo'));
    const ring = createActionTraceRing();
    const bridge = createActionCatalogBridge({ hostActions: registry, ring });
    bridge.bindClientManifest(() => manifestOf([
      { name: 'host.echo', side: 'host', title: 'echo', args: {}, idempotency: 'pure' },
      { name: 'chart.get_state', side: 'client', title: 'state', args: {}, idempotency: 'pure' },
    ]));
    const payload = bridge.catalog();
    expect(payload.client.connected).toBe(false);
    expect(payload.actions.map((action) => action.name)).toEqual(['host.echo']);
    expect(payload.actions[0]?.example).toEqual({ name: 'host.echo', args: { q: '<string>' } });
  });

  test('a session id uses the bound manifest unchanged', () => {
    const registry = createActionRegistry();
    registry.register(hostAction('host.echo'));
    const bridge = createActionCatalogBridge({ hostActions: registry, ring: createActionTraceRing() });
    bridge.bindClientManifest(() => manifestOf([
      { name: 'host.echo', side: 'host', title: 'echo', args: {}, idempotency: 'pure' },
      { name: 'chart.get_state', side: 'client', title: 'state', args: {}, idempotency: 'pure' },
    ]));
    const payload = bridge.catalog('s1');
    expect(payload.client).toMatchObject({ connected: true, path: 'chart' });
    expect(payload.actions.map((action) => action.name)).toEqual(['host.echo', 'chart.get_state']);
  });

  test('a throwing manifest falls back to host-only', () => {
    const registry = createActionRegistry();
    registry.register(hostAction('host.echo'));
    const bridge = createActionCatalogBridge({ hostActions: registry, ring: createActionTraceRing() });
    bridge.bindClientManifest(() => { throw new Error('no'); });
    expect(bridge.catalog('s1').actions.map((action) => action.name)).toEqual(['host.echo']);
    expect(bridge.catalog('s1').client.connected).toBe(false);
  });

  test('traces delegate to the ring', () => {
    const registry = createActionRegistry();
    const ring = createActionTraceRing({ now: () => 99 });
    const bridge = createActionCatalogBridge({ hostActions: registry, ring });
    bridge.trace({ at: 1, action: 'host.echo', meta: false, outcome: 'ok', ms: 2, argKeys: [] });
    expect(bridge.traces()).toMatchObject({ since: 99, total: 1 });
    expect(bridge.traces().traces[0]?.action).toBe('host.echo');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/catalog-bridge.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the bridge**

- `catalog(undefined)` always returns `{ client: { connected:false, paths: [] }, actions: hostActions.list().filter(side==='host').map(detailOf) }` and never calls the bound manifest.
- With a session id and a bound manifest: call it inside `try`; on success return its `client` and `actions.map(detailOf)`; on throw fall back to the host-only payload.
- Default `detailOf` is `actionDetailOf`.
- `traces` and `trace` delegate to the ring.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/catalog-bridge.spec.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/actions/catalog-bridge.ts packages/dsh-invest/tests/host/actions/catalog-bridge.spec.ts
git commit -m "feat(executor): project the action catalog with a host-only fallback"
```

---

### Task 5: Host read routes

**Files:**
- Create: `packages/dsh-invest/src/host/actions/routes.ts`
- Test: `packages/dsh-invest/tests/host/actions/routes.spec.ts`

**Interfaces:**
- Consumes: `ActionCatalogPayload`, `ActionTraceList`, `INVEST_API_VERSION` from `../../shared/actions.ts`.
- Produces:
  - `ActionRouteRequest { url?: string }`, `ActionRouteResponse { statusCode?: number; setHeader?(name: string, value: string): void; end?(body?: string): void }`;
  - `ActionRouteDeps { catalog(sessionId?: string): ActionCatalogPayload; traces(filter: { sessionId?: string; limit?: number }): ActionTraceList; host: { version: string; build: string }; now?: () => number }`;
  - `handleActionRoutes(req, res, path, method, deps): Promise<boolean>` — true only for `/action-catalog` and `/action-traces`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, test } from 'vitest';
import { handleActionRoutes } from '../../../src/host/actions/routes.ts';

function call(path: string, method = 'GET') {
  const res = { statusCode: 0, body: '', setHeader() {}, end(body?: string) { this.body = body ?? ''; } };
  const req = { url: `/dsh-invest${path}` };
  return { res, req };
}

const deps = {
  host: { version: '0.0.0', build: 'test' },
  now: () => 42,
  catalog: (sessionId?: string) => ({ client: { connected: sessionId !== undefined, paths: [] }, actions: [] }),
  traces: (filter: { sessionId?: string; limit?: number }) => ({ since: 7, traces: [], total: 0 }),
};

describe('action routes', () => {
  test('serves GET/HEAD and passes the trimmed session id', async () => {
    const { req, res } = call('/action-catalog?sessionId=%20s1%20');
    expect(await handleActionRoutes(req, res, '/action-catalog', 'GET', deps)).toBe(true);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body).toMatchObject({ ok: true, apiVersion: 1, generatedAt: 42, client: { connected: true } });
  });

  test('traces parses and clamps limit', async () => {
    let seen: { sessionId?: string; limit?: number } | undefined;
    const { req, res } = call('/action-traces?sessionId=s1&limit=999');
    await handleActionRoutes(req, res, '/action-traces', 'GET', { ...deps, traces: (filter) => { seen = filter; return { since: 7, traces: [], total: 0 }; } });
    expect(seen).toEqual({ sessionId: 's1', limit: 200 });
    expect(JSON.parse(res.body)).toMatchObject({ ok: true, since: 7, total: 0 });
    const bad = call('/action-traces?limit=-3');
    await handleActionRoutes(bad.req, bad.res, '/action-traces', 'GET', { ...deps, traces: (filter) => { seen = filter; return { since: 7, traces: [], total: 0 }; } });
    expect(seen?.limit).toBeUndefined();
  });

  test('rejects non-GET/HEAD and ignores other paths', async () => {
    const post = call('/action-catalog', 'POST');
    expect(await handleActionRoutes(post.req, post.res, '/action-catalog', 'POST', deps)).toBe(true);
    expect(post.res.statusCode).toBe(405);
    expect(await handleActionRoutes({ url: '/other' }, { end() {} }, '/other', 'GET', deps)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/routes.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `handleActionRoutes`**

Return false unless `path` is one of the two routes. Reject methods other than GET/HEAD with 405 `{ ok:false, code:'method-not-allowed', message }`. Parse query with `new URL(req.url ?? '', 'http://localhost')`; `sessionId` trimmed, empty → undefined; `limit` is an integer in `1..200`, otherwise undefined. `/action-catalog` responds `{ ok:true, apiVersion: INVEST_API_VERSION, generatedAt: now(), host, ...deps.catalog(sessionId) }`; `/action-traces` responds `{ ok:true, apiVersion, ...deps.traces({ sessionId, limit }) }` (omit undefined keys). Write JSON via `setHeader`/`end` with `content-type: application/json; charset=utf-8` when the response supports it.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/routes.spec.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/actions/routes.ts packages/dsh-invest/tests/host/actions/routes.spec.ts
git commit -m "feat(executor): serve action catalog and trace routes"
```

---

### Task 6: Wire the routes, bridge, and trace into `apply`

**Files:**
- Modify: `packages/dsh-invest/src/index.ts` (imports; after `const hostActions = createActionRegistry(...)`; extras at `webServer.register`; tools injection at `createBroker`; dispatch before the CLI `/actions` branch)

**Interfaces:**
- Consumes: `createActionTraceRing` (Task 2), `createActionCatalogBridge` (Task 4), `handleActionRoutes` (Task 5), `registerInvestActionTool` options (Task 3).
- Produces: `InvestHandlerExtras.actionCatalog?: (sessionId?: string) => ActionCatalogPayload` and `InvestHandlerExtras.actionTraces?: (filter: { sessionId?: string; limit?: number }) => ActionTraceList`.

- [ ] **Step 1: Write the failing test (typecheck-level)**

Add to `packages/dsh-invest/tests/host/actions/routes.spec.ts` a compile-time use of the new extras shape through `createInvestHandler`:

```ts
import { DEFAULT_PREFS } from '../../../src/shared/prefs.ts';
import { createInvestHandler } from '../../../src/index.ts';

test('the handler accepts the action faces', () => {
  const handler = createInvestHandler(DEFAULT_PREFS, undefined, {
    actionCatalog: () => ({ client: { connected: false, paths: [] }, actions: [] }),
    actionTraces: () => ({ since: 0, traces: [], total: 0 }),
  });
  expect(typeof handler).toBe('function');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.tests.json`
Expected: FAIL — `actionCatalog`/`actionTraces` are not in `InvestHandlerExtras`.

- [ ] **Step 3: Implement the wiring**

- Import `createActionTraceRing`, `createActionCatalogBridge`, `handleActionRoutes`, and the contract types.
- After `const hostActions = createActionRegistry(...)`, add `const actionTraceRing = createActionTraceRing();` and `const actionBridge = createActionCatalogBridge({ hostActions, ring: actionTraceRing });`.
- Add `actionCatalog: (sessionId) => actionBridge.catalog(sessionId)` and `actionTraces: (filter) => actionBridge.traces(filter)` to the extras object (next to `actions: actionFaceOf(hostActions)`). Use arrows so the bridge methods never depend on `this`.
- In the dispatch function, before the CLI `/actions` branch, call:
  ```ts
  if (await handleActionRoutes(req, res, route, method, {
    catalog: (sessionId) => extras?.actionCatalog?.(sessionId) ?? { client: { connected: false, paths: [] }, actions: [] },
    traces: (filter) => extras?.actionTraces?.(filter) ?? { since: Date.now(), traces: [], total: 0 },
    host: { version: PLUGIN_VERSION, build: BUILD_STAMP },
  })) return;
  ```
- In the `ctx.inject(['tools'])` callback after `const broker = createBroker(...)`, call `actionBridge.bindClientManifest((sessionId) => broker.manifest({ sessionId }));` and pass `trace: (entry) => actionBridge.trace(entry)` to `registerInvestActionTool`.

- [ ] **Step 4: Run tests and typecheck**

Run:
```
pnpm --filter dsh-invest exec vitest run tests/host/actions
pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.tests.json
```
Expected: action tests PASS; source typecheck PASS. (`tsconfig.tests.json` may still fail on unrelated host-test WIP; record the exact failures and ensure none name the files above.)

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/actions/routes.spec.ts
git commit -m "feat(executor): wire the action catalog and traces into the host"
```

---

### Task 7: Plugin wire client

**Files:**
- Create: `packages/dsh-invest-executor-context/src/client/action-catalog.ts`
- Test: `packages/dsh-invest-executor-context/tests/client/action-catalog.spec.ts`

**Interfaces:**
- Produces:
  - types `ActionTraceOutcome`, `ActionTrace`, `ActionCatalogClient`, `ActionCatalogEntry`, `ActionCatalogData`, `ActionTraceData`;
  - `FetchLike = (input: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>`;
  - `fetchActionCatalog(fetchImpl: FetchLike, sessionId: string | undefined, signal?: AbortSignal): Promise<{ ok: true; data: ActionCatalogData } | { ok: false; message: string }>`;
  - `fetchActionTraces(fetchImpl: FetchLike, sessionId: string | undefined, signal?: AbortSignal, limit?: number): Promise<{ ok: true; data: ActionTraceData } | { ok: false; message: string }>`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, test } from 'vitest';
import { fetchActionCatalog, fetchActionTraces } from '../../src/client/action-catalog.ts';

const catalog = { ok: true, apiVersion: 1, generatedAt: 1, host: { version: '1', build: 'b' }, client: { connected: true, paths: ['chart'], path: 'chart' }, actions: [] };
const traces = { ok: true, apiVersion: 1, since: 9, traces: [], total: 0 };

test('catalog URL carries the session id only when present', async () => {
  const urls: string[] = [];
  const fetchImpl = async (url: string) => { urls.push(url); return { ok: true, status: 200, json: async () => catalog }; };
  expect(await fetchActionCatalog(fetchImpl, 's 1')).toMatchObject({ ok: true });
  await fetchActionCatalog(fetchImpl, undefined);
  expect(urls[0]).toBe('/dsh-invest/action-catalog?sessionId=s%201');
  expect(urls[1]).toBe('/dsh-invest/action-catalog');
});

test('traces URL carries session and limit; malformed payloads are errors', async () => {
  const urls: string[] = [];
  const fetchImpl = async (url: string) => { urls.push(url); return { ok: true, status: 200, json: async () => traces }; };
  await fetchActionTraces(fetchImpl, 's1', undefined, 25);
  expect(urls[0]).toBe('/dsh-invest/action-traces?sessionId=s1&limit=25');
  const bad = await fetchActionCatalog(async () => ({ ok: true, status: 200, json: async () => ({ actions: 'x' }) }), undefined);
  expect(bad.ok).toBe(false);
  const http = await fetchActionCatalog(async () => ({ ok: false, status: 503, json: async () => ({}) }), undefined);
  expect(http).toMatchObject({ ok: false, message: expect.stringContaining('503') });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-context exec vitest run tests/client/action-catalog.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the two fetchers**

Use `encodeURIComponent` for the session id; include `limit` only when passed. Treat `!response.ok` as `{ ok:false, message: 'HTTP ' + status }`; catch JSON/parse errors into `{ ok:false, message }`. Validate only the top level: `catalog.client` is an object, `catalog.actions` is an array; traces `traces` is an array and `since` is a number.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-context exec vitest run tests/client/action-catalog.spec.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-executor-context/src/client/action-catalog.ts packages/dsh-invest-executor-context/tests/client/action-catalog.spec.ts
git commit -m "feat(executor): read action catalog and traces from the host"
```

---

### Task 8: Compose and catalog projections

**Files:**
- Create: `packages/dsh-invest-executor-context/src/client/actions-model.ts`
- Modify: `packages/dsh-invest-executor-context/tests/client/helpers.tsx` (add `actions` to `sessionView()`)
- Test: `packages/dsh-invest-executor-context/tests/client/actions-model.spec.ts`

**Interfaces:**
- Consumes: `ExecutorSessionView`, `ActionCatalogEntry`, `ActionTrace`.
- Produces:
  - `ComposeActionGroup { id: string; label: string; mode: string; available: number; total: number; rows: readonly ActionView[] }`;
  - `composeActionGroups(view: ExecutorSessionView): readonly ComposeActionGroup[]`;
  - `CatalogGroup { id: string; actions: readonly ActionCatalogEntry[] }`;
  - `catalogDomainOf(action: ActionCatalogEntry): string`;
  - `filterCatalog(actions, query, side: 'all'|'host'|'client'): readonly ActionCatalogEntry[]`;
  - `catalogGroups(actions): readonly CatalogGroup[]`;
  - `filterTraces(traces, filter: 'all'|'issues'): readonly ActionTrace[]`.

- [ ] **Step 1: Extend the fixture and write failing tests**

In `helpers.tsx`, add three actions to `sessionView().actions`: `order.place` for `HM` (available, write), `order.cancel` for `HK` (available, write), and `session.status` with `target: { kind: 'compose' }` (available, display). Then test:

```ts
import { composeActionGroups, catalogGroups, filterCatalog, filterTraces } from '../../src/client/actions-model.ts';
import { sessionView } from './helpers.tsx';

test('compose groups follow executor order and put compose last', () => {
  const groups = composeActionGroups(sessionView());
  expect(groups.map((group) => group.id)).toEqual(['paper:binance:usdm', 'live:longbridge:stock', 'compose']);
  expect(groups[0]).toMatchObject({ total: 1, available: 1 });
  expect(groups[2]?.rows[0]?.name).toBe('session.status');
});

test('catalog groups use the first name segment in first-appearance order', () => {
  const entries = [
    { name: 'chart.run_script', side: 'host', title: 'run', args: {}, idempotency: 'mutable' },
    { name: 'quote.get', side: 'host', title: 'quote', args: {}, idempotency: 'pure' },
    { name: 'chart.set_symbol', side: 'host', title: 'set', args: {}, idempotency: 'pure' },
    { name: 'list_actions', side: 'host', title: 'list', args: {}, idempotency: 'pure' },
  ] as const;
  expect(catalogGroups(entries).map((group) => group.id)).toEqual(['chart', 'quote', '']);
  expect(filterCatalog(entries, 'CHAR', 'all').map((entry) => entry.name)).toEqual(['chart.run_script', 'chart.set_symbol']);
  expect(filterCatalog(entries, '', 'client')).toEqual([]);
});

test('trace issues filter keeps rejected and failed', () => {
  const base = { at: 1, action: 'a', meta: false, ms: 1, argKeys: [] };
  expect(filterTraces([
    { ...base, outcome: 'ok' },
    { ...base, outcome: 'rejected', code: 'bad-args' },
    { ...base, outcome: 'failed', code: 'timeout' },
  ], 'issues').map((entry) => entry.outcome)).toEqual(['rejected', 'failed']);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-context exec vitest run tests/client/actions-model.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the projections**

`composeActionGroups`: group `target.kind === 'executor'` by `executorId` in `view.executors` order; composer target last as id `compose` with `label: ''`, `mode: ''`; label from the account with that `executorId` (`view.accounts`), falling back to `${venue}/${kind}`; `mode` from the executor; count `available` from `available !== false`; keep `view.actions` order within each group; unknown executor ids get their own group appended after known executors but before compose.

`catalogDomainOf` = substring before the first `.`; no dot → `''`. `filterCatalog` matches `name` or `title` case-insensitively and applies the side filter. `catalogGroups` preserves first appearance of each domain and the input order inside a group. `filterTraces` returns all for `all`, otherwise `outcome !== 'ok'`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-context exec vitest run tests/client/actions-model.spec.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-executor-context/src/client/actions-model.ts packages/dsh-invest-executor-context/tests/client/helpers.tsx packages/dsh-invest-executor-context/tests/client/actions-model.spec.ts
git commit -m "feat(executor): project compose actions and the action catalog"
```

---

### Task 9: Presentational cards and styles

**Files:**
- Create: `packages/dsh-invest-executor-context/src/client/components/compose-actions-card.tsx`
- Create: `packages/dsh-invest-executor-context/src/client/components/catalog-browser.tsx`
- Create: `packages/dsh-invest-executor-context/src/client/components/session-debug-card.tsx`
- Modify: `packages/dsh-invest-executor-context/src/client/i18nZh.ts` and `i18nEn.ts`
- Modify: `packages/dsh-invest-executor-context/src/client/styles.ts`
- Test: `packages/dsh-invest-executor-context/tests/client/actions-tab.spec.tsx` (render the three cards directly; the container follows in Task 10)

**Interfaces:**
- `ComposeActionsCardProps { groups: readonly ComposeActionGroup[]; t: Translate }`.
- `CatalogBrowserProps { actions: readonly ActionCatalogEntry[]; query: string; side: 'all'|'host'|'client'; selected: string | null; t: Translate; onQuery(value: string): void; onSide(value: 'all'|'host'|'client'): void; onSelect(name: string | null): void }`.
- `SessionDebugCardProps { link: ExecutorSessionLinkView; client: ActionCatalogClient | undefined; clientActions: readonly ActionCatalogEntry[]; traces: readonly ActionTrace[]; since: number | null; t: Translate; onRefresh(): void }`.
- All three render `<section className="dsh-invest-executor-context-actions-*">` cards with `data-*` hooks for tests.

- [ ] **Step 1: Write the failing tests**

Render each card with `createLocaleHub('zh')` and assert:
- Compose card: group titles (`Binance Perp`, `Longbridge`, `Compose`), available/total text, `[data-compose-action="order.place"]`, expanding it shows `data-compose-detail` containing `inputSchema`; empty groups render `data-empty="compose"` text `这个执行会话还没有注册动作`.
- Catalog browser: `[data-catalog-row="chart.run_script"]` after searching `CHAR`; side filter `client` shows only client rows; selecting a row renders `data-catalog-detail` with the `example` JSON; no match renders `没有匹配的动作`.
- Debug card: unlinked link renders `[data-debug-unlinked]`; linked + client renders `data-client-action` and `ready: chart`; traces render outcomes (`✓`, `未完成`, `失败`) and expanding shows `argKeys`; empty with `since` shows `本次宿主启动以来`; refresh button calls `onRefresh`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-context exec vitest run tests/client/actions-tab.spec.tsx`
Expected: FAIL — components not found.

- [ ] **Step 3: Implement the cards, copy, and CSS**

- Add every `executor.actions.*` key used by the cards to both dictionaries (tab title, section titles, group labels, side/class/idempotency labels, empty/error/loading/retry, buttons, trace outcomes and filters, copy feedback). `i18nEn.ts` must satisfy `Record<DictKey, string>`.
- Implement the three components as pure props renderers; details expand/collapse with local `useState`; the copy button calls `navigator.clipboard?.writeText` and shows a short copied state.
- Append CSS to `DYNAMICS_CSS` using `.dsh-invest-executor-context-actions*` selectors: card framing matching the trade dynamics tab, a two-column catalog layout at ≥1000px, one column below, KPI/group tightening at 720px and 520px, `@media (prefers-reduced-motion: reduce)` only.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-context exec vitest run tests/client/actions-tab.spec.tsx tests/client/styles.spec.ts`
Expected: PASS. The existing style test must still pass with the new selectors (prefix/container/media rules).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-executor-context/src/client/components packages/dsh-invest-executor-context/src/client/i18nZh.ts packages/dsh-invest-executor-context/src/client/i18nEn.ts packages/dsh-invest-executor-context/src/client/styles.ts packages/dsh-invest-executor-context/tests/client/actions-tab.spec.tsx
git commit -m "feat(executor): render the action catalog cards"
```

---

### Task 10: Actions tab container (fetch, states, polling)

**Files:**
- Create: `packages/dsh-invest-executor-context/src/client/components/actions-tab.tsx`
- Test: `packages/dsh-invest-executor-context/tests/client/actions-tab.spec.tsx` (append container tests)

**Interfaces:**
- `ActionsTabProps extends ExecutorSessionTabProps { hub: LocaleHub; fetchImpl?: FetchLike }`.
- Behaviour: catalog loads on mount / session change / refresh; traces load on mount / session change / refresh and poll every 5 s; abort in-flight requests and clear the interval on unmount; both keep last good data and show a stale/retry banner on failure; unlinked sessions request the catalog without `sessionId` and never fetch traces.

- [ ] **Step 1: Write the failing tests**

Use a fake `fetchImpl` that records URLs and resolves queued payloads; `vi.useFakeTimers()` for the interval.
- Mount with a linked view and wait: `[data-actions-tab]`, compose card, catalog rows, debug traces present; URLs include `sessionId=s-linked`.
- Unlinked view (`link: { status: 'none' }`): only `/action-catalog` (no query) is requested; `[data-debug-unlinked]` present; advancing 10 s makes no trace call.
- Failure: reject catalog once → `[data-actions-error]` with retry; click retry → success; old data stays visible when traces fail after a success.
- Unmount after 1 s, advance 20 s → no additional requests.
- `sessionId` change: rerender with a different linked session → URLs carry the new id.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-context exec vitest run tests/client/actions-tab.spec.tsx`
Expected: FAIL — `ActionsTab` not found.

- [ ] **Step 3: Implement `ActionsTab`**

Hold `catalog` and `traces` in `{ status, data?, message?, stale? }`; use `useEffect` with an `AbortController` per load; guard state updates by checking `signal.aborted` and a monotonically increasing load id. Use `useSyncExternalStore(hub.subscribe, hub.getSnapshot, hub.getSnapshot)` and `hub.t()`. Compose the header, `ComposeActionsCard`, `CatalogBrowser` (query/side/selected local state; reset selection when filtered out), and `SessionDebugCard` with `view.link`, `catalog.data.client`, client-side actions, trace data, and refresh. Render a loading line before first data, and a retry banner on error.

- [ ] **Step 4: Run tests and typecheck**

Run:
```
pnpm --filter dsh-invest-executor-context exec vitest run tests/client/actions-tab.spec.tsx
pnpm --filter dsh-invest-executor-context exec tsc --noEmit -p tsconfig.json
```
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-executor-context/src/client/components/actions-tab.tsx packages/dsh-invest-executor-context/tests/client/actions-tab.spec.tsx
git commit -m "feat(executor): load and poll the actions tab"
```

---

### Task 11: Register the second tab and finish docs

**Files:**
- Modify: `packages/dsh-invest-executor-context/src/client/constants.ts`
- Modify: `packages/dsh-invest-executor-context/src/client/index.tsx`
- Modify: `packages/dsh-invest-executor-context/tests/client/apply.spec.tsx`
- Modify: `packages/dsh-invest-executor-context/README.md`, `CHANGELOG.md`
- Modify: `AGENTS.md` (package line)

**Interfaces:**
- Produces: constants `ACTIONS_TAB_ID = 'executor-context:actions'`, `ACTIONS_TAB_ORDER = 17`; `apply` registers both tabs, re-registers both on locale change with stable component identities, and disposes both.

- [ ] **Step 1: Write the failing apply tests**

Extend `apply.spec.tsx`:
- after `apply`, both tab ids exist; orders 15 and 17; labels `交易动态` / `动作` with a zh face, `Trade dynamics` / `Actions` without one.
- locale switch updates both labels and keeps both component identities.
- `dispose` removes both; double `apply` does not duplicate; disposing the second does not remove the first.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-context exec vitest run tests/client/apply.spec.tsx`
Expected: FAIL — the actions tab is missing.

- [ ] **Step 3: Implement dual registration and docs**

- Create both stable components once (`DynamicsTab` and `ActionsTab` closed over the same `hub`), register a list of two contributions in `sync`, skip ids already present, and dispose all before re-registering.
- Add the tab title/README/CHANGELOG copy; update the `AGENTS.md` package line to mention「交易动态 + 动作」.
- Do not change the plugin's `package.json`, workbench patch, or dependencies.

- [ ] **Step 4: Run the full package and consumer checks**

Run:
```
pnpm --filter dsh-invest-executor-context run check:all
pnpm --filter dsh-invest-executor-ui exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest exec vitest run tests/host/actions
pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-workbench run check:all
```
Expected: all PASS. If `dsh-invest` test typecheck fails on unrelated WIP, record the failures and verify none names the files from Tasks 1–6.

- [ ] **Step 5: Manual preview and commit**

Render the tab in the existing `.preview` harness (or a throwaway `.tmp` harness) at 1200/860/360, open the screenshots, and confirm no horizontal overflow. Then:

```bash
git add packages/dsh-invest-executor-context/src/client/constants.ts packages/dsh-invest-executor-context/src/client/index.tsx packages/dsh-invest-executor-context/tests/client/apply.spec.tsx packages/dsh-invest-executor-context/README.md packages/dsh-invest-executor-context/CHANGELOG.md AGENTS.md
git commit -m "feat(executor): add the actions tab"
```

---

## Self-Review

- **Spec coverage:** §6 compose card → Tasks 8–9; §7 catalog route/UI → Tasks 1, 4–5, 7–9; §8 traces/debug → Tasks 2–5, 8–10; §9 host changes → Tasks 1–6; §10 client changes → Tasks 7–11; §11 acceptance → each task's tests plus Task 11's checks.
- **Step scan:** each task starts from one failing test (or a typecheck failure for wiring), implements one surface, and commits.
- **Type consistency:** `ActionTrace.outcome` is used by Tasks 1–5 and 7–10; `ActionCatalogEntry` is the only catalog item type; tab ids/orders come from constants in Task 11.
- **Review Focus mapping:** lines 1→Task 3/9 tests; 2→Task 4/10 tests; 3→Task 1/3/8 tests; 4→Task 2/5/10 tests; 5→Task 10 tests.
- **Proportion:** the plan pins interfaces, exact values, and test assertions; component bodies are left to the implementer.
