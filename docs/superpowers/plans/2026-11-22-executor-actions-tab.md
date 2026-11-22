# Executor Session Actions Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an executor-session view tab that shows the session's compose actions grouped by executor, the live `invest_action` catalog with definitions, and this session's ready client actions plus recent call traces.

**Architecture:** The core host adds one small module (`src/host/actions/catalog.ts`) that owns the wire types, `argKeysOf`, the bounded trace ring, and a catalog source combining the host registry with the broker manifest. `createInvestHandler` exposes two inline read-only routes using that source; `invest_action` records one trace per call. The `dsh-invest-executor-context` client plugin registers a second tab that fetches both routes and renders three cards with its existing locale hub.

**Tech Stack:** TypeScript 7, Cordis host/client plugins, React 18, Vitest + jsdom, esbuild, pnpm workspaces.

**Spec:** `docs/superpowers/specs/2026-11-22-executor-actions-tab-design.md`

## Global Constraints

- Trace ring capacity **200**; default limit **50**; max **200**; `argKeys` max **20** keys and **40** characters each; no argument values, result bodies, prompts, or persistence.
- Routes: `GET /dsh-invest/action-catalog` and `GET /dsh-invest/action-traces`; tab id `executor-context:actions`; tab order **17**; traces poll **5 s**; only the active tab is mounted.
- `outcome` means the thing happened: business rejection (`ok:true` result body `{ok:false, code, message}`) → `rejected`; `ActionResult.ok === false` → `failed`; otherwise `ok`.
- Catalog entries must come from the same `broker.manifest` and the same `actionDetailOf` the agent sees; no second schema/example source.
- No `sessionId` on `/action-catalog` means **host-only**, never the broker legacy bucket.
- No execution from the UI; the only write is copying the example call to the clipboard.
- No new package, nav page, or window; only `packages/dsh-invest-executor-context` gains a tab. `view.actions` is the compose action source (the spec's UI action list).
- New UI copy goes in `src/client/i18nZh.ts` / `i18nEn.ts` under `executor.actions.*`; English must satisfy `DictKey`.
- Every top-level style selector starts with `.dsh-invest-executor-context`; `@container` only for responsiveness; `@media` only `prefers-reduced-motion`.
- Run only the commands in each task; do not run the full repository suite.

## Review Focus

1. **Business rejection is not success** (risk/order-gate rejections arrive as `ok:true` with a failure body) — tests in Task 2 and Task 5.
2. **No-session catalog never borrows another page's readiness** (broker legacy bucket) — tests in Task 1 and Task 3 and Task 5.
3. **Argument values never leak into traces** (only action-args top-level keys) — tests in Task 1, Task 2, Task 4.
4. **A restarted host does not claim "never called"** (`since` in the trace response) — tests in Task 1, Task 3, Task 5.
5. **Polling and stale responses stop with the tab** (active-only mount, abort, ignore stale completions) — tests in Task 5.

---

## File Structure

**Core host (`packages/dsh-invest`)**
- Create `src/host/actions/catalog.ts` — wire types, limits, `argKeysOf`, trace ring, `createActionCatalogSource`, `actionDetailOf` (moved here).
- Modify `src/host/actions/tool.ts` — import `actionDetailOf`/`argKeysOf`, add `traceOutcomeOf`, `RegisterToolOptions.trace`, record in `execute`.
- Modify `src/index.ts` — create the source, add two extras fields, inline the two GET routes, bind the broker manifest, pass the trace hook.
- Tests: `tests/host/actions/catalog.spec.ts` (new), `tests/host/actions/routes.spec.ts` (new), append to `tests/host/actions/tool.spec.ts`.

**Plugin (`packages/dsh-invest-executor-context`)**
- Create `src/client/action-catalog.ts` — wire types + two fetchers.
- Create `src/client/actions-model.ts` — compose groups, catalog groups/search, trace filter.
- Create `src/client/components/actions-tab.tsx` — three sections and the container (fetch, states, poll).
- Modify `src/client/constants.ts`, `src/client/index.tsx`, `src/client/i18nZh.ts`, `src/client/i18nEn.ts`, `src/client/styles.ts`.
- Modify `tests/client/helpers.tsx` (actions fixture), `tests/client/apply.spec.tsx`.
- Create `tests/client/action-catalog.spec.ts`, `actions-model.spec.ts`, `actions-tab.spec.tsx`.
- Docs: `README.md`, `CHANGELOG.md`, `AGENTS.md` package line.

---

### Task 1: Host action catalog source

**Files:**
- Create: `packages/dsh-invest/src/host/actions/catalog.ts`
- Test: `packages/dsh-invest/tests/host/actions/catalog.spec.ts`
- Move from `tool.ts`: `actionDetailOf`, `exampleArgsOf`, `placeholderOf` (re-export `actionDetailOf` from `tool.ts` so existing imports keep working).

**Interfaces:**
- Consumes: `InvestActionInfo` from `../../shared/actions.ts`, `ActionRegistry` from `../../shared/actions/registry.ts`, `ActionManifest` from `./broker.ts`.
- Produces:
  - `ActionTraceOutcome = 'ok' | 'rejected' | 'failed'`;
  - `ActionTrace { at: number; action: string; meta: boolean; outcome: ActionTraceOutcome; code?: string; ms: number; sessionId?: string; argKeys: readonly string[] }`;
  - `ActionTraceFilter { sessionId?: string; limit?: number }`;
  - `ActionTraceList { since: number; traces: readonly ActionTrace[]; total: number }`;
  - `ActionCatalogClient { connected: boolean; paths: readonly string[]; path?: string; sessionId?: string; workspace?: string }`;
  - `ActionCatalogEntry extends InvestActionInfo { example?: { name: string; args: Readonly<Record<string, unknown>> } }`;
  - `ActionCatalogPayload { client: ActionCatalogClient; actions: readonly ActionCatalogEntry[] }`;
  - constants `ACTION_TRACE_CAPACITY = 200`, `ACTION_TRACE_DEFAULT_LIMIT = 50`, `ACTION_TRACE_MAX_LIMIT = 200`, `ACTION_ARG_KEY_LIMIT = 20`, `ACTION_ARG_KEY_MAX_LENGTH = 40`;
  - `argKeysOf(args: unknown): readonly string[]`;
  - `actionDetailOf(action: InvestActionInfo): ActionCatalogEntry`;
  - `createActionCatalogSource(options: { hostActions: Pick<ActionRegistry, 'list'>; now?: () => number; detailOf?: (action: InvestActionInfo) => ActionCatalogEntry }): ActionCatalogSource` where `ActionCatalogSource = { catalog(sessionId?: string): ActionCatalogPayload; traces(filter?: ActionTraceFilter): ActionTraceList; trace(entry: ActionTrace): void; bindClientManifest(manifest: (sessionId: string) => ActionManifest): void }`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, test } from 'vitest';
import { createActionRegistry } from '../../../src/shared/actions/registry.ts';
import {
  ACTION_ARG_KEY_LIMIT,
  ACTION_TRACE_CAPACITY,
  argKeysOf,
  createActionCatalogSource,
  type ActionTrace,
} from '../../../src/host/actions/catalog.ts';
import type { ActionManifest } from '../../../src/host/actions/broker.ts';
import type { InvestAction } from '../../../src/shared/actions.ts';

function hostAction(name: string): InvestAction {
  return {
    name, side: 'host', title: name, idempotency: 'pure',
    args: { type: 'object', required: ['q'], properties: { q: { type: 'string' } } },
    run: async () => ({}),
  };
}

function manifestOf(actions: ActionManifest['actions']): ActionManifest {
  return { actions, client: { connected: true, paths: ['chart'], path: 'chart', sessionId: 's1' }, indicatorEngines: [] };
}

function trace(action: string, sessionId?: string): ActionTrace {
  return { at: 1, action, meta: false, outcome: 'ok', ms: 1, ...(sessionId === undefined ? {} : { sessionId }), argKeys: [] };
}

describe('action catalog source', () => {
  test('argKeysOf keeps sorted action-arg keys only', () => {
    expect(argKeysOf({ b: 'secret', a: 1 })).toEqual(['a', 'b']);
    expect(argKeysOf(undefined)).toEqual([]);
    expect(argKeysOf('x')).toEqual([]);
    expect(JSON.stringify(argKeysOf({ apiKey: 'sk-live' }))).not.toContain('sk-live');
    const many = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`k${String(i).padStart(2, '0')}`, i]));
    expect(argKeysOf(many)).toHaveLength(ACTION_ARG_KEY_LIMIT);
  });

  test('no session id is host-only even after binding a manifest', () => {
    const registry = createActionRegistry();
    registry.register(hostAction('host.echo'));
    const source = createActionCatalogSource({ hostActions: registry, now: () => 7 });
    source.bindClientManifest(() => manifestOf([
      { name: 'host.echo', side: 'host', title: 'echo', args: {}, idempotency: 'pure' },
      { name: 'chart.get_state', side: 'client', title: 'state', args: {}, idempotency: 'pure' },
    ]));
    const payload = source.catalog();
    expect(payload.client.connected).toBe(false);
    expect(payload.actions.map((action) => action.name)).toEqual(['host.echo']);
    expect(payload.actions[0]?.example).toEqual({ name: 'host.echo', args: { q: '<string>' } });
  });

  test('a session uses the bound manifest; a throw falls back host-only', () => {
    const registry = createActionRegistry();
    registry.register(hostAction('host.echo'));
    const source = createActionCatalogSource({ hostActions: registry });
    source.bindClientManifest(() => manifestOf([
      { name: 'host.echo', side: 'host', title: 'echo', args: {}, idempotency: 'pure' },
      { name: 'chart.get_state', side: 'client', title: 'state', args: {}, idempotency: 'pure' },
    ]));
    expect(source.catalog('s1').actions.map((action) => action.name)).toEqual(['host.echo', 'chart.get_state']);
    expect(source.catalog('s1').client).toMatchObject({ connected: true, path: 'chart' });
    source.bindClientManifest(() => { throw new Error('no'); });
    expect(source.catalog('s1').client.connected).toBe(false);
    expect(source.catalog('s1').actions.map((action) => action.name)).toEqual(['host.echo']);
  });

  test('traces are newest-first, bounded and session-filtered', () => {
    const registry = createActionRegistry();
    const source = createActionCatalogSource({ hostActions: registry, now: () => 99 });
    for (const name of ['a.one', 'a.two', 'a.three']) source.trace(trace(name, 's1'));
    source.trace(trace('b.one', 's2'));
    expect(source.traces().since).toBe(99);
    expect(source.traces().traces.map((entry) => entry.action)).toEqual(['b.one', 'a.three', 'a.two', 'a.one']);
    expect(source.traces({ sessionId: 's1' }).total).toBe(3);
    expect(source.traces({ limit: 1 }).traces).toHaveLength(1);
    for (let i = 0; i < ACTION_TRACE_CAPACITY + 5; i += 1) source.trace(trace(`x.${i}`));
    expect(source.traces().total).toBe(ACTION_TRACE_CAPACITY);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/catalog.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/host/actions/catalog.ts`**

Move `actionDetailOf`, `exampleArgsOf`, `placeholderOf` out of `tool.ts` unchanged (keep `export { actionDetailOf } from './catalog.ts'` in `tool.ts`). Implement `argKeysOf`: plain object only; keys sorted, empty filtered, capped at 20 and 40 chars each. Implement the source: ring newest-first with capacity 200 and `since = now()`; `catalog(undefined)` always host-only; `catalog(sessionId)` calls the bound manifest inside `try` and maps `detailOf`, falling back to host-only on throw or missing binding; `traces` filters exact session and clamps `limit` to `1..200` (default 50); `trace` delegates to the ring.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/catalog.spec.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/actions/catalog.ts packages/dsh-invest/src/host/actions/tool.ts packages/dsh-invest/tests/host/actions/catalog.spec.ts
git commit -m "feat(executor): add the action catalog source and trace ring"
```

---

### Task 2: Trace `invest_action` at the tool boundary

**Files:**
- Modify: `packages/dsh-invest/src/host/actions/tool.ts` (imports, `RegisterToolOptions`, `execute`)
- Test: `packages/dsh-invest/tests/host/actions/tool.spec.ts` (append)

**Interfaces:**
- Consumes: `ActionTrace`, `argKeysOf` from Task 1.
- Produces: `traceOutcomeOf(result: ActionResult): { outcome: ActionTraceOutcome; code?: string }`; `RegisterToolOptions.trace?: (entry: ActionTrace) => void`; exactly one trace per `execute` call.

- [ ] **Step 1: Write the failing test**

Append to `tests/host/actions/tool.spec.ts`:

```ts
import { traceOutcomeOf } from '../../../src/host/actions/tool.ts';
import type { ActionTrace } from '../../../src/host/actions/catalog.ts';

describe('invest_action traces', () => {
  test('outcome reflects the business result', () => {
    expect(traceOutcomeOf({ ok: true, result: { done: true } })).toEqual({ outcome: 'ok' });
    expect(traceOutcomeOf({ ok: true, result: { ok: false, code: 'bad-args', message: 'no' } }))
      .toEqual({ outcome: 'rejected', code: 'bad-args' });
    expect(traceOutcomeOf({ ok: false, code: 'timeout', message: 'slow', retryable: false }))
      .toEqual({ outcome: 'failed', code: 'timeout' });
  });

  test('execute records arg keys, meta, session and outcome', async () => {
    const traces: ActionTrace[] = [];
    const definitions: InvestActionToolDefinition[] = [];
    registerInvestActionTool(
      { register(tool) { definitions.push(tool); return () => undefined; } },
      makeBroker({ host: [hostAction('host.echo')] }),
      { trace: (entry) => traces.push(entry) },
    );
    await definitions[0]!.execute({ name: 'host.echo', args: { b: 2, a: 1 } }, { agent: { session: { id: 's1' } } });
    expect(traces[0]).toMatchObject({ action: 'host.echo', meta: false, outcome: 'ok', sessionId: 's1', argKeys: ['a', 'b'] });
    expect(JSON.stringify(traces[0])).not.toContain('"a":1');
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
    expect(traces[1]).toMatchObject({ action: '(no name)', outcome: 'failed', code: 'bad-args' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/tool.spec.ts`
Expected: FAIL — `traceOutcomeOf` is not exported.

- [ ] **Step 3: Implement**

Export `traceOutcomeOf` using the existing `businessFailureOf` judgment. In `execute`, after screenshot materialization produces the final result and immediately before returning, call `options.trace?.({ at: started, action: actionName === '' ? '(no name)' : actionName, meta: actionName === 'list_actions' || actionName === 'view_action', ...traceOutcomeOf(final), ms: Date.now() - started, ...(context.sessionId === undefined ? {} : { sessionId: context.sessionId }), argKeys: argKeysOf(record?.args) })`. `record.args` is the action args object from the tool payload, not the envelope.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/tool.spec.ts`
Expected: PASS (existing plus 3 new tests).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/actions/tool.ts packages/dsh-invest/tests/host/actions/tool.spec.ts
git commit -m "feat(executor): trace invest_action calls with their real outcome"
```

---

### Task 3: Host routes and wiring

**Files:**
- Modify: `packages/dsh-invest/src/index.ts` (extras interface; after `const hostActions`; extras object; inline dispatch; tools injection; imports)
- Test: `packages/dsh-invest/tests/host/actions/routes.spec.ts` (new)

**Interfaces:**
- Consumes: `createActionCatalogSource` (Task 1), `ActionTrace` (Task 1).
- Produces: `InvestHandlerExtras.actionCatalog?: (sessionId?: string) => ActionCatalogPayload`, `InvestHandlerExtras.actionTraces?: (filter: { sessionId?: string; limit?: number }) => ActionTraceList`; both routes handled inside `createInvestHandler`.

- [ ] **Step 1: Write the failing test**

Copy the `invoke`/fake-req/fake-res pattern from `packages/dsh-invest/tests/host/settings/routes.spec.ts` into the new file:

```ts
import { describe, expect, test } from 'vitest';
import { createInvestHandler } from '../../../src/index.ts';
import { DEFAULT_PREFS } from '../../../src/shared/prefs.ts';

function handler(overrides: Parameters<typeof createInvestHandler>[2] = {}) {
  return createInvestHandler(DEFAULT_PREFS, undefined, overrides) as unknown as
    (req: never, res: never) => void | Promise<void>;
}

async function call(path: string, method = 'GET') {
  const res = { statusCode: 0, headers: {} as Record<string, string>, body: '' };
  const response = {
    set statusCode(value: number) { res.statusCode = value; },
    get statusCode() { return res.statusCode; },
    setHeader(name: string, value: string) { res.headers[name] = value; },
    end(body?: string) { res.body = body ?? ''; },
  };
  await handler({
    actionCatalog: (sessionId) => ({ client: { connected: sessionId !== undefined, paths: [] }, actions: [] }),
    actionTraces: () => ({ since: 7, traces: [], total: 0 }),
  })({ url: `/dsh-invest${path}`, method, socket: { remoteAddress: '127.0.0.1' } } as never, response as never);
  return res;
}

describe('action read routes', () => {
  test('catalog serves GET and trims the session id', async () => {
    const res = await call('/action-catalog?sessionId=%20s1%20');
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ ok: true, client: { connected: true } });
  });

  test('traces clamps limit and returns since', async () => {
    let seen: { sessionId?: string; limit?: number } | undefined;
    const h = createInvestHandler(DEFAULT_PREFS, undefined, {
      actionTraces: (filter) => { seen = filter; return { since: 7, traces: [], total: 0 }; },
    }) as unknown as (req: never, res: never) => void | Promise<void>;
    const res = { statusCode: 0, body: '', setHeader() {}, end(body?: string) { this.body = body ?? ''; } };
    await h({ url: '/dsh-invest/action-traces?sessionId=s1&limit=999', method: 'GET', socket: { remoteAddress: '127.0.0.1' } } as never, res as never);
    expect(seen).toEqual({ sessionId: 's1', limit: 200 });
    expect(JSON.parse(res.body)).toMatchObject({ ok: true, since: 7 });
  });

  test('wrong method is 405 and missing faces fall back', async () => {
    const post = await call('/action-catalog', 'POST');
    expect(post.statusCode).toBe(405);
    const noFaces = createInvestHandler(DEFAULT_PREFS, undefined, {}) as unknown as (req: never, res: never) => void | Promise<void>;
    const res = { statusCode: 0, body: '', setHeader() {}, end(body?: string) { this.body = body ?? ''; } };
    await noFaces({ url: '/dsh-invest/action-catalog', method: 'GET', socket: { remoteAddress: '127.0.0.1' } } as never, res as never);
    expect(JSON.parse(res.body)).toMatchObject({ ok: true, client: { connected: false }, actions: [] });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/routes.spec.ts`
Expected: FAIL — 404/405 because the routes do not exist.

- [ ] **Step 3: Implement**

- Add the two optional extras fields with the types above.
- After `const hostActions = createActionRegistry(...)`, add `const actionSource = createActionCatalogSource({ hostActions });`.
- Add `actionCatalog: (sessionId) => actionSource.catalog(sessionId)` and `actionTraces: (filter) => actionSource.traces(filter)` to the extras object.
- In the dispatch function, before the CLI `/actions` branch, handle the two paths inline: only GET/HEAD (else 405 with the existing `sendError`); parse `sessionId` (trim, empty → undefined) and `limit` (integer `1..200`, else undefined) from `req.url`; respond 200 with `{ ok: true, apiVersion: INVEST_API_VERSION, generatedAt: Date.now(), host: { version: PLUGIN_VERSION, build: BUILD_STAMP }, ...catalog }` and `{ ok: true, apiVersion: INVEST_API_VERSION, ...traces }`; use the host-only/empty fallbacks when the extras are absent.
- In `ctx.inject(['tools'])`, after `createBroker`, call `actionSource.bindClientManifest((sessionId) => broker.manifest({ sessionId }))` and pass `trace: (entry) => actionSource.trace(entry)` to `registerInvestActionTool`.

- [ ] **Step 4: Run tests and typecheck**

Run:
```
pnpm --filter dsh-invest exec vitest run tests/host/actions
pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json
```
Expected: action tests PASS; source typecheck PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/actions/routes.spec.ts
git commit -m "feat(executor): serve the action catalog and traces from the host"
```

---

### Task 4: Plugin data layer

**Files:**
- Create: `packages/dsh-invest-executor-context/src/client/action-catalog.ts`
- Create: `packages/dsh-invest-executor-context/src/client/actions-model.ts`
- Modify: `packages/dsh-invest-executor-context/tests/client/helpers.tsx` (add actions to `sessionView()`)
- Test: `tests/client/action-catalog.spec.ts`, `tests/client/actions-model.spec.ts`

**Interfaces:**
- `action-catalog.ts`:
  - duplicated wire types `ActionTraceOutcome`, `ActionTrace`, `ActionCatalogClient`, `ActionCatalogEntry`, `ActionCatalogData`, `ActionTraceData`;
  - `FetchLike = (input: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>`;
  - `fetchActionCatalog(fetchImpl, sessionId, signal?): Promise<{ ok: true; data: ActionCatalogData } | { ok: false; message: string }>`;
  - `fetchActionTraces(fetchImpl, sessionId, signal?, limit?): Promise<{ ok: true; data: ActionTraceData } | { ok: false; message: string }>`.
- `actions-model.ts`:
  - `ComposeActionGroup { id; label; mode; available; total; rows: readonly ActionView[] }`;
  - `composeActionGroups(view): readonly ComposeActionGroup[]`;
  - `CatalogGroup { id; actions: readonly ActionCatalogEntry[] }`;
  - `catalogDomainOf(action): string`; `filterCatalog(actions, query, side: 'all'|'host'|'client')`; `catalogGroups(actions)`;
  - `filterTraces(traces, filter: 'all'|'issues')`.

- [ ] **Step 1: Write the failing tests**

For `action-catalog.spec.ts`: URL with/without session (`/dsh-invest/action-catalog?sessionId=s%201`, `/dsh-invest/action-catalog`), traces URL `?sessionId=s1&limit=25`, HTTP 503 → `{ok:false, message contains 503}`, malformed `{actions:'x'}` → error.

For `actions-model.spec.ts`: extend `sessionView()` with `order.place` (HM, available, write), `order.cancel` (HK, available, write), `session.status` (`target:{kind:'compose'}`, available, display). Assert:
- groups `['paper:binance:usdm','live:longbridge:stock','compose']`, counts, compose last;
- catalog groups `['chart','quote','']` for `chart.run_script`, `quote.get`, `chart.set_symbol`, `list_actions`;
- `filterCatalog(entries,'CHAR','all')` returns both chart actions; side `client` returns none;
- `filterTraces` issues keeps rejected/failed.

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter dsh-invest-executor-context exec vitest run tests/client/action-catalog.spec.ts tests/client/actions-model.spec.ts`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement**

`fetchActionCatalog`/`fetchActionTraces`: relative URLs, `encodeURIComponent` session, include limit only when passed, `!response.ok` → `HTTP <status>`, catch JSON/parse errors, validate top-level shapes. Model: group executor targets in `view.executors` order (label from the matching account label, fallback `${venue}/${kind}`; `mode` from the executor), unknown executor ids appended before compose, compose last; catalog domain before the first dot (`''` when absent), first-appearance group order and input order inside groups; search lower-cased `name`/`title`; trace issues = `outcome !== 'ok'`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter dsh-invest-executor-context exec vitest run tests/client/action-catalog.spec.ts tests/client/actions-model.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-executor-context/src/client/action-catalog.ts packages/dsh-invest-executor-context/src/client/actions-model.ts packages/dsh-invest-executor-context/tests/client/helpers.tsx packages/dsh-invest-executor-context/tests/client/action-catalog.spec.ts packages/dsh-invest-executor-context/tests/client/actions-model.spec.ts
git commit -m "feat(executor): read and project actions for the tab"
```

---

### Task 5: Actions tab UI and container

**Files:**
- Create: `packages/dsh-invest-executor-context/src/client/components/actions-tab.tsx` (three sections + container in one file)
- Modify: `packages/dsh-invest-executor-context/src/client/i18nZh.ts`, `i18nEn.ts`, `styles.ts`
- Test: `tests/client/actions-tab.spec.tsx`

**Interfaces:**
- `ActionsTabProps extends ExecutorSessionTabProps { hub: LocaleHub; fetchImpl?: FetchLike }`.
- Catalog state `{ status:'loading'|'ready'|'error'; data?; message?; stale? }`, traces state the same; local query/side/selected; refresh button; traces poll every 5 s; abort and ignore stale loads; unlinked sessions fetch catalog with no `sessionId` and never fetch traces.

- [ ] **Step 1: Write the failing tests**

Use the existing `mount`/`flush` helpers and a fake `fetchImpl` that records URLs and returns queued payloads; `vi.useFakeTimers()`:
- linked view: `[data-actions-tab]`; compose groups with `[data-compose-action="order.place"]`; expanding shows `data-compose-detail` with `inputSchema`; catalog search `CHAR` shows `[data-catalog-row="chart.run_script"]`; selecting shows `example`; debug shows ready path/client actions and trace rows with `✓`/`未完成`/`失败`; URLs include `sessionId=s-linked`.
- unlinked view: only `/action-catalog` (no query); `[data-debug-unlinked]`; advancing 10 s adds no trace call.
- error: first catalog call rejects → `[data-actions-error]` + retry; retry succeeds; stale traces failure keeps old rows + `[data-stale]`.
- unmount after 1 s, advance 20 s → no extra requests; session change → new session in URLs.
- assert Chinese copy with `createLocaleHub('zh')` (`动作`, `Compose 动作`, `invest_action 目录`, `本会话调试`, empty states).

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-context exec vitest run tests/client/actions-tab.spec.tsx`
Expected: FAIL — `ActionsTab` not found.

- [ ] **Step 3: Implement**

Build one file with internal `ComposeSection`, `CatalogSection`, and `DebugSection` plus the `ActionsTab` container. Use `useSyncExternalStore(hub.subscribe, hub.getSnapshot, hub.getSnapshot)`; local state for query/side/selected/expanded rows; fetch on mount/session change/refresh; trace interval 5 s; one `AbortController` per load and a load counter to drop stale completions; keep last good data with a stale banner; render loading/error/empty text with `data-*` hooks. Add all `executor.actions.*` keys to both dictionaries and the CSS (prefix, container queries, reduced-motion only). Copy uses `navigator.clipboard?.writeText` with a short copied state.

- [ ] **Step 4: Run tests and typecheck**

Run:
```
pnpm --filter dsh-invest-executor-context exec vitest run tests/client/actions-tab.spec.tsx tests/client/styles.spec.ts
pnpm --filter dsh-invest-executor-context exec tsc --noEmit -p tsconfig.json
```
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-executor-context/src/client/components/actions-tab.tsx packages/dsh-invest-executor-context/src/client/i18nZh.ts packages/dsh-invest-executor-context/src/client/i18nEn.ts packages/dsh-invest-executor-context/src/client/styles.ts packages/dsh-invest-executor-context/tests/client/actions-tab.spec.tsx
git commit -m "feat(executor): render the actions tab"
```

---

### Task 6: Register the second tab, docs, and final checks

**Files:**
- Modify: `packages/dsh-invest-executor-context/src/client/constants.ts`
- Modify: `packages/dsh-invest-executor-context/src/client/index.tsx`
- Modify: `packages/dsh-invest-executor-context/tests/client/apply.spec.tsx`
- Modify: `packages/dsh-invest-executor-context/README.md`, `CHANGELOG.md`, `AGENTS.md`

**Interfaces:**
- Produces: `ACTIONS_TAB_ID = 'executor-context:actions'`, `ACTIONS_TAB_ORDER = 17`; `apply` registers two tabs, re-registers both on locale change with stable component identities, and disposes both.

- [ ] **Step 1: Write the failing apply tests**

Extend `apply.spec.tsx`: after `apply`, both tab ids exist (orders 15/17); labels `交易动态`/`动作` with a zh face and `Trade dynamics`/`Actions` without; locale switch updates both and keeps component identities; dispose removes both; double apply does not duplicate; disposing the second does not remove the first.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-context exec vitest run tests/client/apply.spec.tsx`
Expected: FAIL — the actions tab is missing.

- [ ] **Step 3: Implement dual registration and docs**

Create both stable components once; register a list of two contributions in `sync`, skipping ids already present and disposing all before re-registering. Add the tab title, README section (what the tab shows, routes, manual/every-5s trace refresh), CHANGELOG entry, and the `AGENTS.md` package line「交易动态 + 动作」. Do not change `package.json`, workbench rows, or dependencies.

- [ ] **Step 4: Run the full package and consumer checks**

Run:
```
pnpm --filter dsh-invest-executor-context run check:all
pnpm --filter dsh-invest-executor-ui exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest exec vitest run tests/host/actions
pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-workbench run check:all
```
Expected: all PASS. If `dsh-invest` test typecheck fails on unrelated WIP, record the failures and verify none names the files above.

- [ ] **Step 5: Preview and commit**

Render the tab with a throwaway `.tmp` harness at 1200/860/360, open the screenshots, confirm no horizontal overflow. Then:

```bash
git add packages/dsh-invest-executor-context/src/client/constants.ts packages/dsh-invest-executor-context/src/client/index.tsx packages/dsh-invest-executor-context/tests/client/apply.spec.tsx packages/dsh-invest-executor-context/README.md packages/dsh-invest-executor-context/CHANGELOG.md AGENTS.md
git commit -m "feat(executor): add the actions tab"
```

---

## Self-Review

- **Spec coverage:** compose card → Task 4/5; catalog route/UI → Tasks 1/3/4/5; traces/debug → Tasks 1/2/3/5; host changes → Tasks 1–3; client changes → Tasks 4–6; acceptance → task tests plus Task 6 checks.
- **Step scan:** six tasks, each one failing test (or typecheck) → one implementation → pass → commit; no task leaves a function undefined or a step stalling.
- **Type consistency:** `ActionTrace`/`ActionCatalogEntry` are the only wire types; the source factory is the only catalog constructor; tab ids/orders come from constants.
- **Review Focus mapping:** 1→Task 2/5; 2→Task 1/3/5; 3→Task 1/2/4; 4→Task 1/3/5; 5→Task 5.
- **Proportion:** the plan pins interfaces, exact limits, tests and commit points; component bodies and visual tokens are left to the implementer.
