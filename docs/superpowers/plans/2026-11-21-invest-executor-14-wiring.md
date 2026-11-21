# Executor Wiring and Existing Provider Integration Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire the new executor packages into the existing `packages/dsh-invest` plugin and the existing Binance/Longbridge provider execution facets without creating a parallel provider protocol.

**Architecture:** Existing providers keep `ctx.invest.provideVenues(manifest)` and the `execution` facet. A host-side adapter maps `ExecutionFacet.create()`/`createIn()` and `TradingExecutor` to the new Executor contract; `dsh-invest` registers those adapters into the core registry. `packages/dsh-invest` stays at its current path. The workbench only gains dependencies/patches.

**Tech Stack:** TypeScript 7, Cordis host plugin, existing `TradingExecutor`/`ExecutionFacet`, Vitest.

**Spec:** `docs/invest/index.html` §13.0/§13.2/§13.3/§13.4.

## Global Constraints

- `packages/dsh-invest` stays at `packages/dsh-invest`; no move.
- Providers may import `dsh-invest` exported contract types and `ctx.invest`; they must not import the new executor runtime/loop/session/client/api.
- `ExecutionFacet` remains the provider seam; do not add a second provider registration API.
- `ctx.executorPlugins` is host-internal; providers do not call it.
- Existing Binance/Longbridge provider packages stay; no `integrations/dsh-invest-executor-*`.
- No credential values in actions/events; account refs only.
- Workbench has no runtime code; only dependencies/patch.

## Review Focus

- A provider that only implements `ExecutionFacet.create()` still produces a working executor through the adapter.
- A provider that returns `undefined` for an unsupported market must not produce a ghost executor.
- A `TradingExecutor.place` error must become a receipt/error event, not crash the host.
- `dsh-invest` must not import a provider package; registration remains service-based.
- The workbench must not add a second copy of `dsh-invest` or a new host peer.

---

### Task 1: Existing executor adapter

**Files:**
- Create: `packages/dsh-invest/src/host/trading/executor-adapter.ts`
- Test: `packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts`
- Modify: `packages/dsh-invest/package.json` (workspace dependency on `dsh-invest-executor`)

**Interfaces:**
- Produces: `adaptTradingExecutor(input: { executorId; pluginId; kind; mode: 'paper'|'live'; account: ExecutorAccount; trading: TradingExecutor }): Executor`
- `actions()` returns `order.place` + `order.cancel` descriptors derived from `trading.orderTypes` (default `['limit']`); if a future provider supplies `trading.actions`, use those verbatim.
- `submit(call)` maps `order.place` args to `OrderIntent` and calls `trading.place(intent, account)`; maps `order.cancel` to `trading.cancel`; maps the return/throw to `ExecutorReceipt`.
- `close()` calls the executor's disposer if present; otherwise resolves.

- [ ] **Step 1: Write the failing test**

```ts
it('adapts an existing TradingExecutor and maps place to a receipt', async () => {
  const trading = fakeTradingExecutor({ orderTypes: ['limit'], place: async () => ({ orderId: 'o1' }) });
  const executor = adaptTradingExecutor({ executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper', account: account('a1'), trading });
  expect(executor.actions().map((a) => a.name)).toEqual(['order.place', 'order.cancel']);
  await expect(executor.submit(call('order.place'))).resolves.toMatchObject({ status: 'accepted' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-adapter.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the adapter**

Use `import type { Executor, ... } from 'dsh-invest-executor/contract'`. `actions` are synthesized at construction; `submit` validates `call.name`/target before calling `TradingExecutor`; never mutate `call.args`. Convert thrown errors to `{ status: 'unknown' }` + an error message in `data`, never leak credentials.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-adapter.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/executor-adapter.ts packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts packages/dsh-invest/package.json
git commit -m "feat(invest): adapt existing trading executors"
```

---

### Task 2: Register adapters from execution facets

**Files:**
- Create: `packages/dsh-invest/src/host/executor-host.ts`
- Test: `packages/dsh-invest/tests/host/executor-host.spec.ts`

**Interfaces:**
- Produces:
  - `interface ExecutorHostOptions { registry: ExecutorRegistry; provideVenues: (manifest: VenueManifest) => () => void }`
  - `registerExecutionFacets(options: ExecutorHostOptions): () => void` — walks the existing venue manifests, and for each `execution` facet registers a provider adapter keyed by manifest id and market.
  - `enumerateExecutors(manifest: VenueManifest): readonly { pluginId: string; kind: string; mode: 'paper'|'live' }[]` — no side effects; returns empty for market-only manifests.
- `mode` maps `paper|live`; `testnet` is rejected with `unsupported-mode` until explicitly added.

- [ ] **Step 1: Write the failing test**

```ts
it('registers only manifests with an execution facet', () => {
  const reg = new ExecutorRegistry();
  const dispose = registerExecutionFacets({ registry: reg, provideVenues: fakeProvideVenues([marketOnlyManifest(), binanceManifest()]) });
  expect(reg.list().sort()).toEqual(['binance/perp', 'binance/spot']);
  dispose();
  expect(reg.list()).toEqual([]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-host.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement registration**

Do not import Binance/Longbridge. Consume the existing `ctx.invest` manifest list/registration service. A missing `execution` facet is a normal market-only provider. `provideVenues` remains the only provider-side call.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/executor-host.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/executor-host.ts packages/dsh-invest/tests/host/executor-host.spec.ts
git commit -m "feat(invest): register executor facets"
```

---

### Task 3: Workbench dependencies and patch

**Files:**
- Modify: `apps/dsh-invest-workbench/package.json`
- Modify: `apps/dsh-invest-workbench/cordis.patch.yml`
- Test: `apps/dsh-invest-workbench/tests/executor-wiring.test.mjs` (Node built-in test runner; the app has no Vitest project)

**Interfaces:**
- Add workspace dependencies for `dsh-invest-executor`, `dsh-invest-executor-loop`, `dsh-invest-executor-session-ui`, and the API package; keep the existing `dsh-invest` entry.
- The patch loads only the existing provider plugins and the core plugin; no executor-only integration packages.

- [ ] **Step 1: Write the failing test**

```ts
it('loads dsh-invest and both existing providers without executor-only packages', async () => {
  const patch = await readFile('cordis.patch.yml', 'utf8');
  expect(patch).toContain('dsh-invest');
  expect(patch).toContain('provider-binance');
  expect(patch).toContain('provider-longbridge');
  expect(patch).not.toContain('executor-binance');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-workbench exec node --test tests/executor-wiring.test.mjs`.
Expected: FAIL.

- [ ] **Step 3: Implement dependency/patch wiring**

Add `workspace:*` dependencies; keep the app runtime-free. Update the patch's plugin order: core plugin before providers if the existing order already does that; do not introduce a new host peer. Do not edit provider source in this task.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-workbench exec node --test tests/executor-wiring.test.mjs`.
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/dsh-invest-workbench/package.json apps/dsh-invest-workbench/cordis.patch.yml apps/dsh-invest-workbench/tests/executor-wiring.test.mjs
git commit -m "chore(workbench): wire executor packages"
```
