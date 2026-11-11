# CCXT Curated Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the five curated CCXT venues (coinbase, hyperliquid, okx, bybit, kraken) onto `ctx.invest` manifests with catalog + history, and give Hyperliquid a real `stream` facet using a per-series `connect()` driver. Long-tail discovery stays on the legacy path for this slice.

**Architecture:** `ccxtManifests()` maps each curated `CcxtSource` to one manifest, wrapping `ccxtVenue()`'s existing `bars`/`symbols`. A non-batch `connectCcxtStream()` driver (one socket per `venue#symbol#timeframe`) feeds Hyperliquid's existing `VenueStream` through the Hub. The index provides manifests via `ctx.invest` and keeps long-tail `registerAll` + lake/exchange/executor/detail on their old paths.

**Tech Stack:** TypeScript strict, vitest host project, existing `dsh-invest` type-only imports.

**Spec:** `docs/mvp3/index.html` §05.2 (seven facets), §07 (Hub), §12 M1/M3; `docs/websocket/index.html` §16, §21.2, §22.

## Current implementation vs spec (2026-11-11)

| Design area (spec) | Status | Gap |
|---|---|---|
| M0 identity/manifest/validation | done | — |
| M1 registration seam | SSE/SZSE/Tencent/Eastmoney/FMP/Binance sources | **CCXT curated + long-tail, Longbridge** still `registerAll` |
| Facets `catalog`/`history` | done | — |
| Facet `stream` | type + Hub + Binance | **Hyperliquid/Longbridge streams still old**; this plan does Hyperliquid |
| Facets `snapshot`/`lake`/`execution`/`detail` | **absent** | execution/lake/detail still old service faces in every provider |
| M2 Router `catalog`/`history` | done | `quote`/`coverage`/lake-gap missing |
| M3 Hub topics/slots/pump/reconnect | done | only Binance produces manifest streams |
| M4 Remote | deferred by decision | `/dsh-invest/stream` WS is the transport |
| M5 delete old tables | not started | blocked by the gaps above |
| Timeframe contract | 1m…4h, 1d/1w/1M | **ccxt exposes 2h/6h/8h/12h**; Coinbase declares `360` (6h) — not representable today |

**Scope rule:** this plan closes the *curated CCXT market sources + Hyperliquid stream* row. It does **not** pretend long-tail is migrated: `market: 'any'` cannot be honestly represented as a single `marketKey`, so long-tail stays legacy until multi-market manifests are designed.

## Global Constraints

- Providers must not value-import `dsh-invest`; only `import type`.
- No new dependencies.
- `Resolution` stays the single timeframe vocabulary; add only the four missing common intervals (2h/6h/8h/12h), each with a Vela spelling.
- Long-tail registration must keep working exactly as before (one bad venue isolated, discovery failure warn-only).
- Hub connections are per series for the non-batch driver (`connKey = venue#symbol#timeframe`); batching stays a Binance-only capability.

## Review Focus

1. **Coinbase 6h** — after adding `6h` the manifest must declare it, and `velaTimeframe('6h') === '360'`; dropping it silently would regress Coinbase.
2. **Long-tail still registers** — curated moving to `ctx.invest` must not remove `gate`/`mexc` legacy entries.
3. **Hyperliquid connKey** — two symbols or two timeframes must not share a socket; the same symbol+timeframe must reuse one.
4. **Non-batch driver** — subscribe frame is sent only after open; a message with no parse result must not break the stream.
5. **CCXT load failure** — curated manifests are registered synchronously and stay usable when `import('ccxt')` fails (only long-tail/lake/executors are absent).

## File Structure

| File | Responsibility |
|---|---|
| `packages/dsh-invest/src/shared/market/time.ts` | add `2h/6h/8h/12h` to `RESOLUTIONS` |
| `packages/dsh-invest/src/shared/invest/timeframe.ts` | add Vela `120/360/480/720` mappings |
| `integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts` | `ccxtMarketDecl()`, `ccxtManifests()` |
| `integrations/dsh-invest-provider-ccxt/src/host/stream-driver.ts` | `connectCcxtStream()` non-batch driver |
| `integrations/dsh-invest-provider-ccxt/src/index.ts` | curated via `ctx.invest`; long-tail unchanged |
| `integrations/dsh-invest-provider-ccxt/tests/manifest.spec.ts` | caps/market/stream facet tests |
| `integrations/dsh-invest-provider-ccxt/tests/stream-driver.spec.ts` | driver tests with a fake socket |
| `integrations/dsh-invest-provider-ccxt/tests/apply.spec.ts` | curated manifests + long-tail boundary |

---

### Task 1: Timeframe contract — 2h/6h/8h/12h

**Files:**
- Modify: `packages/dsh-invest/src/shared/market/time.ts` (`RESOLUTIONS`)
- Modify: `packages/dsh-invest/src/shared/invest/timeframe.ts` (`TO_VELA`)
- Test: `packages/dsh-invest/tests/shared/invest/timeframe.spec.ts`

**Interfaces:** `Resolution` gains `'2h' | '6h' | '8h' | '12h'`; `velaTimeframe` maps them to `'120' | '360' | '480' | '720'` and back.

- [ ] **Step 1: Failing test** — assert `velaTimeframe('6h') === '360'`, `timeframeOfVela('360') === '6h'`, and round-trip for all four.
- [ ] **Step 2: Run fail** — `pnpm --filter dsh-invest exec vitest run tests/shared/invest/timeframe.spec.ts`
- [ ] **Step 3: Implement** — add to `RESOLUTIONS` after `4h`; extend the frozen `TO_VELA` map (the reverse map derives from it).
- [ ] **Step 4: Pass + typecheck.**
- [ ] **Step 5: Commit** — `feat(invest): add 2h/6h/8h/12h resolutions`.

### Task 2: `ccxtMarketDecl()` + `ccxtManifests()`

**Files:**
- Create: `integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts`
- Test: `integrations/dsh-invest-provider-ccxt/tests/manifest.spec.ts`

**Interfaces:**
- `ccxtMarketDecl(market: string): MarketDecl` — `spot` → `family:'spot'`; `linear-<settle>` / `inverse-<settle>` → `family:'perp'` + `contract:{margin, settle: settle.toUpperCase()}`; unknown/`any` → throw.
- `ccxtManifests(sources?: readonly CcxtSource[]): readonly VenueManifest[]` — default `SOURCES`; one manifest per source; id/label/description/order/assetClass `'crypto'`; `market: [ccxtMarketDecl(source.market)]`; `catalog`/`history` wrap `ccxtVenue()`'s `symbols`/`bars`; `stream` is added in Task 3.
- History caps: `timeframes` mapped from `source.timeframes ?? Object.keys(CCXT_TIMEFRAMES)` via a Vela→Resolution table; `pageSize = source.maxLimit ?? 1000`; `adjust:['none']`; `notCoveredStatus:[]`.

- [ ] **Step 1: Failing test**

```ts
import { describe, expect, it } from 'vitest';
import { ccxtManifests, ccxtMarketDecl } from '../src/shared/manifest.ts';

describe('ccxtMarketDecl', () => {
  it('spot / linear / inverse', () => {
    expect(ccxtMarketDecl('spot')).toMatchObject({ family: 'spot' });
    expect(ccxtMarketDecl('linear-usdc')).toMatchObject({
      family: 'perp', contract: { margin: 'linear', settle: 'USDC' },
    });
    expect(ccxtMarketDecl('inverse-btc')).toMatchObject({
      family: 'perp', contract: { margin: 'inverse', settle: 'BTC' },
    });
    expect(() => ccxtMarketDecl('any')).toThrow(/market/i);
  });
});

describe('ccxtManifests', () => {
  it('五条 curated：id 与市场身份', () => {
    const manifests = ccxtManifests();
    expect(manifests.map((one) => one.id)).toEqual(['coinbase', 'hyperliquid', 'okx', 'bybit', 'kraken']);
    expect(manifests[1]!.markets[0]).toMatchObject({ family: 'perp', contract: { margin: 'linear', settle: 'USDC' } });
  });

  it('Coinbase 的 360（6h）进入 caps，不被静默丢掉', () => {
    const coinbase = ccxtManifests().find((one) => one.id === 'coinbase')!;
    expect(coinbase.facets.history!.caps.timeframes).toContain('6h');
  });
});
```

- [ ] **Step 2: Run fail** — module not found.
- [ ] **Step 3: Implement** — per-source `ccxtVenue({id, market, ...(timeframes), ...(maxLimit)})`; `history.fetch` maps `Resolution→Vela`, calls `venue.bars`, maps `FeedBar→Bar`; `catalog.list` calls `venue.symbols`.
- [ ] **Step 4: Pass + typecheck.**
- [ ] **Step 5: Commit** — `feat(ccxt): build curated manifests`.

### Task 3: Hyperliquid non-batch stream driver

**Files:**
- Create: `integrations/dsh-invest-provider-ccxt/src/host/stream-driver.ts`
- Modify: `integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts` (attach stream for `hyperliquid`)
- Test: `integrations/dsh-invest-provider-ccxt/tests/stream-driver.spec.ts`

**Interfaces:**
- `connectCcxtStream(stream: VenueStream, velaOf: (tf: string) => string | undefined): (init: ConnectionInit) => Promise<ConnectionDriver>`.
- `connKey` for Hyperliquid: `` `${venue}#${spec.series.symbol}#${velaOf(...) ?? ''}` `` (one socket per series).
- Driver: `url = stream.url(query)`; `openSocket` required; `ready` on open; on open send `JSON.stringify(stream.subscribe(query))` if present; each message → `stream.parse(payload)` → `{kind:'frame', key: init.specs[0].key, payload: item.bar, closed?}`; `subscribe` sends the new query's subscribe frame; `close` idempotent.

- [ ] **Step 1: Failing test** — fake socket: assert URL, subscribe sent only after `fireOpen`, frame maps to the spec key, close closes.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Pass + commit** — `feat(ccxt): stream Hyperliquid through a connect driver`.

### Task 4: Index — curated via `ctx.invest`, long-tail unchanged

**Files:**
- Modify: `integrations/dsh-invest-provider-ccxt/src/index.ts`
- Modify: `integrations/dsh-invest-provider-ccxt/tests/apply.spec.ts`

**Interfaces:** `export const inject = ['invest']`; `apply(ctx: InvestHostCtx & CtxLike)` / `applyWith(ctx: InvestHostCtx & CtxLike, options)`; curated `ctx.effect(() => ctx.invest.provideVenues(ccxtManifests()), 'ccxt:curated')`; remove `registerAll(ctx, curatedSources())`; keep `registerDetails`, discovery, long-tail `registerAll`, lake/exchange/executor registrations.

- [ ] **Step 1: Update failing test** — harness gains `manifests` + `invest`; curated manifests captured synchronously; after discovery `sources.entries` contains only long-tail ids (no curated); detail provider still sees curated ids.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement** — keep `knownExchanges` seeded with `CURATED_IDS`; long-tail unchanged.
- [ ] **Step 4: Pass + full ccxt tests + typecheck + build.**
- [ ] **Step 5: Commit** — `refactor(ccxt): register curated venues through ctx.invest`.

### Task 5: Docs / status

**Files:** `docs/mvp3/index.html`, `docs/websocket/index.html`, plan addendum in `docs/superpowers/plans/2026-11-10-mvp3-registration-seam.md`.

- [ ] **Step 1:** Update M1 status: curated CCXT migrated; long-tail + Longbridge still legacy; Hyperliquid stream on Hub.
- [ ] **Step 2:** Record the multi-market/long-tail boundary (market `any` cannot be one `marketKey`) as an explicit open item for the next plan.
- [ ] **Step 3:** HTML parse check + commit.

## Self-Review

**Spec coverage:** §05.2 facets → Task 2/3; §07 Hub boundary → Task 3; §12 M1/M3 → Task 4; timeframe vocabulary → Task 1; status → Task 5.

**Review Focus tests:** Coinbase 6h → Task 2; long-tail → Task 4; connKey per series → Task 3; subscribe-after-open → Task 3; load failure → Task 4 (existing test updated).

**Type consistency:** `MarketDecl`/`VenueManifest` from `dsh-invest`; `Resolution` values in caps; `ccxtManifests()` used unchanged by Task 4; `connectCcxtStream` signature matches `StreamFacet.connect`.

**Proportion:** five tasks; bodies only where the signature/tests leave a real choice.
