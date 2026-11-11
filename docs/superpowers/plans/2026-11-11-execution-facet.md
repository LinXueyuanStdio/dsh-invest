# Execution Facet Implementation Plan (first slice: executor factories)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the `execution` facet to manifests and migrate Longbridge's executor factories onto it. Exchange adapters, `probe`/`accounts`, and paper executors remain on the old registry in this slice.

**Architecture:** `ExecutionFacet` declares `caps {modes, markets, methods}` and one `create(mode, scope)`; `projectExecution()` derives one `ExecutorFactory` per mode (`id = <mode>:<venue>:<marketKey>`), the runtime syncs those factories into the real `investExecutors` registry through a sink (same pattern as lake), and Longbridge's two `testnet|live` factories come from the facet. The exchange adapter stays direct because its cards/probe shape is a separate sub-project.

**Tech Stack:** TypeScript strict, vitest host project, no new dependencies.

**Spec:** `docs/mvp3/index.html` §05.3 (`ExecutionFacet`), §06.2 V6 (executor id closure), §12 M1/M5; `docs/websocket/index.html` §21.3.

## Global Constraints

- Providers must not value-import `dsh-invest`; only type imports.
- Executor ids must stay `<mode>:<venue>:<marketType>`; Longbridge's existing ids (`testnet:longbridge:stock`, `live:longbridge:stock`) must not change.
- The exchange adapter, detail provider, and paper executors are out of scope and stay direct.
- A facet's `create(mode, scope)` must return an executor whose `id`, `mode`, `modes` agree with the factory that wraps it.
- Registering a manifest must not leave half its mode factories behind when one mode's `create` throws.

## Review Focus

1. **Id closure** — a `stock` market produces `testnet:longbridge:stock`, not `testnet:longbridge:stock` vs `spot` drift.
2. **Mode isolation** — one facet yields two factories; removing the manifest removes both.
3. **Scope forwarding** — `egress`/`now`/`connect`/`paper` reach `create` unchanged (no captured workspace).
4. **Failure rollback** — if `create` throws for the second mode at registration, the first factory is not left registered.
5. **Out-of-scope honesty** — after migration the exchange adapter is still registered directly; docs must say so.

## File Structure

| File | Responsibility |
|---|---|
| `shared/invest/manifest.ts` | `ExecutionFacet`/`ExecutionCaps` |
| `shared/invest/validation.ts` | accept + validate `execution` |
| `host/invest/execution.ts` | `projectExecution()` |
| `host/invest/runtime.ts` | `executionFactories()` + sink |
| `host/trading/executors.ts` | registry exposes `registerFactory` (already does) |
| `src/index.ts` | wire the sink to `investExecutors` |
| `integrations/dsh-invest-provider-longbridge/src/shared/manifest.ts` | execution facet |
| `integrations/dsh-invest-provider-longbridge/src/index.ts` | stop direct executor registration |

---

### Task 1: `ExecutionFacet` type + validation

**Interfaces:**
- `ExecutionCaps { modes: readonly ExecutionMode[]; markets: readonly MarketKey[]; methods: readonly ExecutionMethod[] }`.
- `ExecutionFacet { caps; credential: readonly ExchangeCredentialField[]; create(mode: ExecutionMode, scope: ExecutorScope): TradingExecutor }`.

- [ ] **Step 1: Failing test** — valid facet passes; empty modes/methods, non-subset markets, missing `create` rejected; execution-only manifest valid.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement** types + `SUPPORTED_FACETS` + checks.
- [ ] **Step 4: Pass + commit** — `feat(invest): add the execution facet contract`.

### Task 2: `projectExecution()` + runtime sink

**Files:** create `host/invest/execution.ts`; modify `runtime.ts`; tests.

**Interfaces:**
- `projectExecution(manifest, facet): readonly ExecutorFactory[]` — one per mode; id `${mode}:${manifest.id}:${marketKey(manifest.markets[0])}`; `create(scope)` calls `facet.create(mode, scope)`.
- `InvestRuntime.executorFactories(): readonly ExecutorFactory[]`.
- `InvestRuntimeOptions.executorSink?: (factory) => () => void`.

- [ ] **Step 1: Failing test** — two modes → two factories with expected ids; `create(scope)` forwards scope; replace/dispose removes both; a throwing sink on the second mode rolls back the first.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Pass + commit** — `feat(invest): project execution facets into executor factories`.

### Task 3: Wire the sink + Longbridge migration

**Files:** modify `src/index.ts`, Longbridge manifest/index, tests.

- [ ] **Step 1: Failing test** — after `apply`, `investExecutors` has the two factories with Longbridge ids; `investExchanges` still has the adapter; Longbridge's direct executor registration is gone.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement** — runtime sink → `executorRegistry.registerFactory`; Longbridge manifest gains `execution` built from its existing `createLongbridgeExecutor` + `fetchOf`; index drops `executorFactories`.
- [ ] **Step 4: Longbridge full + core trading/invest tests + typecheck/build; commit.**

### Task 4: Docs

- [ ] Update M1 status: `execution` facet exists for Longbridge executors; exchange adapters/paper still direct; HTML parse; commit.

## Self-Review

**Spec coverage:** §05.3 execution → Tasks 1/2; V6 id closure → Task 2; M5 coexistence → Task 3.

**Review Focus tests:** id closure → Task 2; mode isolation → Task 2; scope forwarding → Task 2; rollback → Task 2; adapter honesty → Task 3/docs.

**Type consistency:** `ExecutionFacet.create(mode, scope)` used by Tasks 2/3; `ExecutorFactory` ids match existing Longbridge ids; `executorFactories()` mirrors `lakeFactories()`.

**Proportion:** four tasks; Longbridge wiring is the only sizeable body.
