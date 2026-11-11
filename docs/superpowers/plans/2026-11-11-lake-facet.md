# Lake Facet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the `lake` facet to manifests, project it into the existing lake-driver registry, and migrate FMP's lake driver onto it.

**Architecture:** First move the plain lake driver contracts (`BarSource`, `VenueDriver`, calendars, `InstrumentFile`) from `host/lake` into `shared/lake` so a shared manifest can name them without importing host code. Then `LakeFacet.create(port)` returns a `VenueDriver`; `projectLake()` adapts it to the legacy `(http) => driver` factory, the runtime exposes those factories, and `investLakeVenues` becomes a merged view of direct factories + manifest factories.

**Tech Stack:** TypeScript strict, vitest host project, no new dependencies.

**Spec:** `docs/mvp3/index.html` §05.3 (`LakeFacet`/`LakeCaps`), §05.4 (egress port), §12 M1/M5; `docs/websocket/index.html` §21.3.

## Global Constraints

- Providers must not value-import `dsh-invest`; only type imports.
- The lake's on-disk layout must not change: a driver's `id`/`marketTypes` are the lake keys (`binance` + `usdm`, etc.), independent of the manifest id.
- `LakeCaps.markets` uses canonical `MarketKey`; a driver's `marketTypes` keeps the provider's native vocabulary (`usdm`/`coinm`) — the mapping stays in the provider.
- `MarketCalendar` semantics stay explicit-weekend (no implicit Sat/Sun); do not reuse `VenueClock`.
- Directly registered lake drivers keep working throughout.

## Review Focus

1. **Lake key ≠ manifest id** — a `binancefutures` manifest whose driver is `id:'binance', marketTypes:['usdm']` still registers under `binance:usdm` and keeps existing files readable.
2. **Calendar semantics** — a daily market with weekend holidays is not marked missing; a calendar without weekend entries behaves 24×7.
3. **Merged registry lifecycle** — disposing a manifest removes its driver factory, but direct factories remain; duplicate `id:marketType` is rejected with a readable error.
4. **Late-bound http** — the projected factory receives the current workspace `FetchJson`, not a captured one.
5. **Caps honesty** — `caps.markets`/`kinds` must match what `create()` actually produces; a mismatch is a validation/conflict error, not a runtime surprise.

## File Structure

| File | Responsibility |
|---|---|
| `packages/dsh-invest/src/shared/lake/driver.ts` | plain driver contracts (moved) |
| `host/lake/types.ts`, `host/lake/venues/types.ts`, `host/lake/instrument.ts` | re-export moved types, keep store code |
| `shared/invest/manifest.ts` | `LakeFacet`/`LakeCaps` |
| `host/invest/lake.ts` | `projectLake()` |
| `host/invest/runtime.ts` | `lakeFactories()` |
| `host/lake/venues/merged.ts` | merged `InvestLakeVenues` |
| `integrations/dsh-invest-provider-fmp/src/shared/manifest.ts` | FMP lake facet |

---

### Task 1: Extract shared lake contracts

**Files:** create `shared/lake/driver.ts`; modify `host/lake/types.ts`, `host/lake/venues/types.ts`, `host/lake/instrument.ts`.

**Interfaces:** `DataKind`, lake `Timeframe`, `Bar`, `BarRequest`, `BarPage`, `FundingRecord/FundingPage/FundingSeriesKey/FundingSource`, `BarSource`, `VenueDriver`, `MarketSession/MarketCalendar`, `MarketMeta`, `InstrumentFile/InstrumentListing` move to `shared/lake/driver.ts`; host modules `export type { ... } from` it. No runtime code moves.

- [ ] **Step 1: Failing test** — a shared-only test imports `BarSource`/`VenueDriver`/`InstrumentFile` from `shared/lake/driver.ts`; a host test still imports the same names from `host/lake/venues/types.ts` and typechecks.
- [ ] **Step 2: Run fail** (module not found).
- [ ] **Step 3: Move the type declarations verbatim; leave host behavior untouched.**
- [ ] **Step 4: Run `pnpm --filter dsh-invest run typecheck` + lake tests; commit** — `refactor(lake): move driver contracts to shared`.

### Task 2: `LakeFacet` type + validation

**Files:** modify `manifest.ts`, `validation.ts`; tests `tests/shared/invest/validation.spec.ts`.

**Interfaces:**
- `LakeCaps { markets: readonly MarketKey[]; kinds: readonly DataKind[]; weightPerMinute: number; calendars?: Readonly<Record<MarketKey, MarketCalendar>> }`.
- `LakeFacet { caps: LakeCaps; create(port: EgressPort): VenueDriver }`.
- Validation: `lake` accepted; `caps.markets ⊆` declared; non-empty kinds; positive weight; calendar keys subset; `create` is a function.

- [ ] **Step 1: Failing test** — valid facet passes; empty kinds / non-positive weight / unknown calendar key → `invalid-manifest` or `capability-conflict`; `lake`-only manifest is valid.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Pass + commit** — `feat(invest): add the lake facet contract`.

### Task 3: `projectLake()` + runtime factories

**Files:** create `host/invest/lake.ts`; modify `runtime.ts`; tests `tests/host/invest/lake.spec.ts`, `runtime.spec.ts`.

**Interfaces:**
- `projectLake(manifest, facet): LakeDriverFactory` — returns `(http) => facet.create({ fetchJson: http })`; no captured http.
- `InvestRuntime.lakeFactories(): readonly LakeDriverFactory[]` (atomic with entries).

- [ ] **Step 1: Failing test** — projected factory calls `create` with the passed `http`; runtime exposes one factory per lake facet and drops it on replace/dispose.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Pass + commit** — `feat(invest): project manifest lake facets`.

### Task 4: Merged lake registry + FMP migration

**Files:** create `host/lake/venues/merged.ts`; modify `src/index.ts`, FMP manifest/index, tests.

**Interfaces:** `createMergedLakeVenues({ direct, extra }: { direct: InvestLakeVenues; extra: () => readonly LakeDriverFactory[] }): InvestLakeVenues` — `register` delegates; `list()` instantiates manifest factories with the current `http`; duplicate lake key (`id:marketType`) throws.

- [ ] **Step 1: Failing tests** — direct factory + manifest factory both visible; removing extra removes only its driver; duplicate key error names it; FMP manifest has `facets.lake` with `markets:['stock']`, `kinds:['trade']`, weight > 0.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement + wire index; remove FMP's direct `lakeDrivers` registration.**
- [ ] **Step 4: Run FMP full + core lake/invest tests + typecheck/build; commit.**

### Task 5: Docs

- [ ] Update M1/M5 status: `lake` facet exists, FMP first; note binance/ccxt/tencent still direct; HTML parse; commit.

## Self-Review

**Spec coverage:** §05.3 lake → Tasks 2/3; §05.4 port → Task 3; M5 coexistence → Task 4; key/calendar constraints → Review Focus + tests.

**Review Focus tests:** lake key ≠ manifest id → Task 4; calendar semantics → existing lake tests plus Task 2 caps; merged lifecycle/duplicate → Task 4; late-bound http → Task 3; caps honesty → Task 2/4.

**Type consistency:** `LakeFacet.create` returns the shared `VenueDriver`; `projectLake` produces the existing `LakeDriverFactory`; merged registry returns `InvestLakeVenues`.

**Proportion:** five tasks; only FMP wiring and type moves have real bodies.
