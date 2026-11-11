# Detail Facet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the `detail` facet to venue manifests, project it into the existing `DetailProvider` shape, merge manifest providers into `ctx.investDetails`, and migrate FMP's profile/news provider onto it.

**Architecture:** A detail facet mirrors `DetailProvider`'s section methods but takes only `EgressPort`; `projectDetail()` wraps it as a legacy provider with id `<venue>:detail`; `createMergedDetailRegistry()` unions the direct registry with the runtime's projected providers, preserving priority and registration order. FMP keeps its parsing code and merely exposes it through the facet.

**Tech Stack:** TypeScript strict, vitest host project, no new dependencies.

**Spec:** `docs/mvp3/index.html` §05.3 (`DetailFacet`), §05.4 (egress port), §12 M1/M5; `docs/websocket/index.html` §21.3 (facet ownership).

## Global Constraints

- Providers must not value-import `dsh-invest`; only type imports.
- `DetailProvider` remains the host-side shape until M5; this plan must not change detail HTTP routes or the client.
- A facet's `caps.sections` must match the methods it actually implements; no section may be advertised without a function.
- `accepts` is a pure function; a throw is `false` (same rule as the legacy registry).
- The merged registry's `signature()` must change when either source changes; detail caches depend on it.

## Review Focus

1. **Advertised vs implemented sections** — `caps.sections: ['news']` with no `news()` is rejected at validation.
2. **Detail-only manifest** — a manifest with only `detail` is valid (no catalog/history).
3. **Throw in accepts** — treated as false, never propagates into the detail service.
4. **Merged ordering** — direct and manifest providers sort by `priority`, then registration order; duplicate ids are rejected.
5. **Replace/rollback** — replacing a manifest removes its old projected detail provider in the same atomic step.

## File Structure

| File | Responsibility |
|---|---|
| `packages/dsh-invest/src/shared/invest/manifest.ts` | `DetailFacet` type |
| `packages/dsh-invest/src/shared/invest/validation.ts` | accept + validate `detail` |
| `packages/dsh-invest/src/host/invest/detail.ts` | `projectDetail()` |
| `packages/dsh-invest/src/host/invest/runtime.ts` | expose projected detail providers |
| `packages/dsh-invest/src/host/detail/merged.ts` | composite `InvestDetailsRegistry` |
| `packages/dsh-invest/src/index.ts` | provide the merged registry |
| `integrations/dsh-invest-provider-fmp/src/shared/manifest.ts` | FMP detail facet |
| `integrations/dsh-invest-provider-fmp/src/index.ts` | stop registering the direct detail provider |

---

### Task 1: `DetailFacet` type + validation

**Files:** modify `manifest.ts`, `validation.ts`; test `tests/shared/invest/validation.spec.ts`.

**Interfaces:**
- `DetailFacet` consumes `DetailQuery`, `DetailResult`, `NewsFeed`, `ProfileDocument`, `DepthSnapshot`, `DetailSection` from `shared/detail.ts`.
- `caps: { sections: readonly DetailSection[] }`; optional `priority`; `accepts(ref: InstrumentRef): boolean`; optional `news/profile/depth(q, port: EgressPort)`.

- [ ] **Step 1: Failing test** — a manifest with only `facets.detail` and `caps.sections:['profile']` + `profile()` passes; `sections:['news']` with no `news()` throws `invalid-manifest`; `sections:[]` throws.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement** the type + `SUPPORTED_FACETS` entry + the section↔method checks.
- [ ] **Step 4: Pass + commit** — `feat(invest): add the detail facet contract`.

### Task 2: `projectDetail()` + runtime exposure

**Files:** create `host/invest/detail.ts`; modify `runtime.ts`; tests `tests/host/invest/detail.spec.ts`, `runtime.spec.ts`.

**Interfaces:**
- `projectDetail(manifest: VenueManifest, facet: DetailFacet): DetailProvider`; id `${manifest.id}:detail`, label `manifest.display`, priority `facet.priority ?? 100`.
- `InvestRuntime.detailProviders(): readonly DetailProvider[]`.
- Runtime snapshots the projected array; `provideVenue(s)`/`replace`/`dispose` update it atomically with `legacySources()`.

- [ ] **Step 1: Failing tests** — a manifest with profile/news projects a provider whose `profile` delegates with `{fetchJson}` and whose `accepts` returns false on throw; runtime exposes one provider per manifest and removes it on replace.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Pass + commit** — `feat(invest): project manifest detail facets`.

### Task 3: Merged detail registry + wiring

**Files:** create `host/detail/merged.ts`; modify `src/index.ts`; tests `tests/host/detail/merged.spec.ts`.

**Interfaces:**
- `createMergedDetailRegistry({ direct, extra }: { direct: InvestDetailsRegistry; extra: () => readonly DetailProvider[] }): InvestDetailsRegistry`.
- `register()` delegates to `direct`; `list()/providers()/signature()` union direct + `extra()`, dedupe by id with a conflict throw.
- `src/index.ts` creates the `direct` registry as today, then provides the merged one whose `extra` reads the invest runtime.

- [ ] **Step 1: Failing test** — direct has `a:detail` priority 50, extra has `b:detail` priority 10; `providers()` returns `b` then `a`; `signature()` changes when `extra` changes; duplicate id throws at read time with a message naming it.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement + wire.**
- [ ] **Step 4: Pass + run `tests/host/detail` + handler tests; commit** — `feat(detail): merge manifest providers into investDetails`.

### Task 4: FMP detail facet + docs

**Files:** modify FMP `shared/manifest.ts`, `index.ts`, `tests/manifest.spec.ts`; `docs/mvp3/index.html`, `docs/websocket/index.html`.

- [ ] **Step 1: Failing test** — FMP manifest has `facets.detail` with `sections:['profile','news']`; projected provider's `accepts('AAPL')` is true; the index no longer registers `fmp:stock` directly.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement** `fmpDetailFacet()` by adapting the existing `fmpDetailProvider()` methods through an `EgressPort`→`DetailPorts` shim; remove `details: [fmpDetailProvider()]` from the index.
- [ ] **Step 4: Run FMP full suite + typecheck/build; commit** — `refactor(fmp): expose detail through the manifest facet`.
- [ ] **Step 5:** Update M1 status: detail facet exists for FMP; direct providers still coexist; HTML parse check; commit docs.

## Self-Review

**Spec coverage:** §05.3 detail facet → Tasks 1/2; §05.4 egress-only → Task 2; M5 coexistence → Task 3; migration → Task 4.

**Review Focus tests:** sections mismatch → Task 1; detail-only manifest → Task 1; accepts throw → Task 2; ordering/dedupe/signature → Task 3; replace rollback → Task 2.

**Type consistency:** `DetailFacet` used unchanged by Tasks 2/4; `DetailProvider` id format `<venue>:detail`; merged registry returns the existing `InvestDetailsRegistry` shape.

**Proportion:** four tasks; only FMP's shim has a real body choice.
