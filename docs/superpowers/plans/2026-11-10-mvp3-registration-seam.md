# MVP3 Registration Seam Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land the first slice of the MVP3 architecture — a canonical identity/manifest model plus a single registration seam (`ctx.invest`) that projects `catalog` + `history` facets back into today's `investSources` registry — and migrate one real REST provider (SSE) onto it, with zero visible change for existing consumers.

**Architecture:** M0 adds pure types/functions under `src/shared/invest/` (`identity`, `timeframe`, `manifest`, `projection`, `validation`). M1 adds `src/host/invest/` — a runtime object provided as `ctx.invest` whose `provideVenue` / `provideVenues` methods validate a whole manifest, project it to the legacy `Venue` shape, and register it into `investSources`, unwinding everything on failure. Providers reach it through the service (never by value-importing the core), owning the returned disposer with their own `ctx.effect`.

**Tech Stack:** TypeScript (strict, `verbatimModuleSyntax`), Cordis plugin context (structural typing only — no `@deepseek-ai/cordis` import), Vitest, esbuild.

**Spec:** `docs/mvp3/index.html` (§04–§06, §10, §12 M0/M1, §15) and `docs/websocket/index.html` (§16, §22). Where this plan narrows the spec, the narrowing is called out in **Scope** below.

## Global Constraints

- **Facet scope is `catalog` + `history`.** A manifest declaring any other facet key (`stream`, `snapshot`, `lake`, `execution`, `detail`) is rejected at registration with code `unsupported-feature`. The other facets get their own plans.
- **One market per manifest in M1.** The legacy `Venue` has no market axis; projection refuses multi-market manifests (`unsupported-feature`) instead of silently picking `markets[0]`.
- **No new runtime dependencies.** `packages/dsh-invest/package.json` `dependencies` / `peerDependencies` stay byte-identical. Do not import `@deepseek-ai/cordis` (runtime *or* type); `InvestHostCtx` is structural.
- **Providers never value-import `dsh-invest`.** The integration build scripts reject any runtime `dsh-invest` import (`CORE_IMPORT` check in `integrations/*/scripts/build.mjs`). Registration goes through `ctx.invest`, and the returned disposer is wrapped in the provider's own `ctx.effect`.
- **Package identity is frozen.** npm name `dsh-invest`, existing `exports` keys, route prefix, and locale namespace do not change. New public surface is type-only on `.` (plus tests that import `src/**` directly).
- **Error codes are exact strings:** `invalid-manifest`, `duplicate-venue`, `capability-conflict`, `unsupported-feature`, `registration-disposed`.
- **TypeScript strictness:** `noUncheckedIndexedAccess`, `noImplicitOverride`, `verbatimModuleSyntax` (use `import type` for types, `.ts` extensions in relative imports). `exactOptionalPropertyTypes` is off.
- **Language:** module doc comments and inline comments in Chinese, matching the package; no free-standing backticks inside `styles.ts`-style template literals (not touched here).
- **Tests:** iterate with one file at a time — `pnpm --filter dsh-invest exec vitest run tests/shared/invest/identity.spec.ts`; providers with `pnpm --filter dsh-invest-provider-sse exec vitest run tests/index.spec.ts`. Do **not** run the full suite while iterating. Typecheck with `pnpm --filter dsh-invest run typecheck` (and the provider equivalent).

## Review Focus

These are the failure modes most likely to bite a user of this seam; each gets a test in the task that owns the code.

1. **Batch atomicity:** the second manifest in `provideVenues` is invalid → the first must not remain registered.
2. **Replace atomicity:** `handle.replace()` with an invalid manifest → the previous projection and registration stay exactly as they were.
3. **Forward-compat rejection:** a manifest carrying a facet key this core does not implement fails with `unsupported-feature`, rather than being silently ignored.
4. **No silent market collapse:** a two-market manifest is rejected, not projected as its first market.
5. **Identity normalization:** `' sse '` trims to `sse`; `'SSE'` is rejected by the id pattern (never rewritten); a `perp` without `contract` throws instead of producing the key `perp`.

---

## Scope

**In:** M0 model (`identity`, `timeframe`, `manifest`, `projection`, `validation`), M1 runtime (`provideVenue(s)`, read-through adapter into `investSources`, dispose/replace), core wiring (`ctx.invest`), SSE migration, doc snippet sync.

**Out (separate plans):** Hub / `stream` facet, Router, Remote streams, `lake` / `execution` / `detail` / `snapshot` facets, other providers (binance, ccxt, …), conformance kit package export, removal of `signature()`.

**Why not binance here:** its `stream` facet cannot be projected back to the legacy `VenueStream { url, subscribe, parse }`; it moves only when the Hub owns stream lifecycle. SSE is REST-only (`catalog` + `history`) and is the honest first provider.

## Redesign addendum (2026-11-10, user-directed): authority in `ctx.invest`

This supersedes the data path of Tasks 6–7 below. Task 5 (`projectSource`) still owns the manifest → legacy `SourceRegistration` projection; Tasks 1–4 are unchanged.

**Decision.** `ctx.invest` is the single source of truth for **migrated** plugin venues. The old `investSources` registry no longer receives registrations from those providers: it becomes a **read-through adapter** that merges the runtime projection into its `list()` / `venues()` / `streams()` / `signature()`.

**Migration boundary.** Seven providers (binance, ccxt, eastmoney, fmp, longbridge, szse, tencent-finance) still call `investSources.register` directly; until M5 the registry is the merge point for both paths. Consequence for the next plan: the M2 Hub must read the **merged** registry views (`list()/venues()/streams()`), or binance must migrate first — reading `runtime.venues()` alone would see only SSE.

**Runtime** (`createInvestRuntime`, no targets, no warn):

```ts
interface InvestRuntime {
  provideVenue(manifest): VenueHandle
  provideVenues(manifests): () => void
  venues(): readonly VenueInfo[]
  legacySources(): readonly SourceRegistration[]   // adapter reads this
  ids(): readonly string[]                          // adapter's register() checks this
  revision(): number                                // adapter's signature() includes this
  stats(): InvestStats
  readonly features: readonly string[]
  dispose(): void
}
createInvestRuntime(options?: { taken?: () => readonly string[] }): InvestRuntime
```

`taken` returns the ids/markets that were registered **directly** into the old registry (migration period), so `validateManifest` rejects cross-path collisions. `replace` validates and projects before swapping, so an invalid candidate leaves the old entry untouched; there is no external write to roll back.

**Registry** (`createSourceRegistry`):

```ts
interface SourceProjector {
  sources(): readonly SourceRegistration[]
  ids(): readonly string[]
  revision(): number
}
// added to InvestSourcesRegistry:
attach(projector: SourceProjector): void   // throws on id collision with direct entries
directEntries(): readonly string[]
```

`list()/venues()/streams()` = direct entries first, then projected sources; `signature()` = `` `${ownRevision}:${projector.revision()}` ``; `register()` throws if a projector id already exists; `attach()` throws if a direct entry already owns an id (no silent dedupe). Core wiring, in order: `createSourceRegistry()` → `createInvestRuntime({ taken: () => registry.directEntries() })` → `registry.attach({ sources, ids, revision })` → `provideSources` / `provideInvest`.

**Acceptance tests.** `tests/host/invest/runtime.spec.ts` (no `targets`: `legacySources/ids/revision`, `taken` collision, transactionality), `tests/host/sources/registry.spec.ts` (merge, signature, both collision directions, `directEntries`), `tests/host/invest/adapter.spec.ts` (manifest → registry visibility, replace, cancellation, cross-path collision). SSE provider is unchanged (`ctx.effect(() => ctx.invest.provideVenues(...))`).

**Provider migrations (2026-11-10).** SSE, SZSE, Tencent, Eastmoney and the three Binance market sources now register through `ctx.invest`. Binance uses `stream` (via `connectBinanceStream`) and keeps executors/exchange/lake/detail on the old dynamic paths; Tencent/Eastmoney keep lake/detail there too.

**FMP (resolved 2026-11-10).** FMP now registers through `ctx.invest` without a credential port: `fmpManifests({ auth, intraday })` closes over the provider's resolver and the volatile intraday flag, so caps declare the full timeframe set and config changes need no `replace`. The 4h gap was closed earlier (`Resolution` has `4h`). All market sources are on `ctx.invest`; lake/execution/detail faces of Tencent, Eastmoney and FMP still use their dynamic inject paths.

**CCXT curated (2026-11-11).** Coinbase/Hyperliquid/OKX/Bybit/Kraken register through `ctx.invest` (`ccxtManifests()`); Hyperliquid also has a `stream` facet (`connectCcxtStream`, one socket per `venue#symbol#timeframe`). Long-tail discovery still uses `registerAll`: its `market: 'any'` cannot be represented by one `marketKey`, so multi-market manifests are a prerequisite for migrating it. Lake drivers, exchange adapters, executors and the depth detail provider stay on their dynamic paths.

**Multi-market manifests (2026-11-11).** `projectSource` now accepts N markets: accepts is the union, `bars` requires a unique matching market (0 → not-covered, >1 → bad-args), the catalog merges per market with first-ticker-wins, and clock survives only on full agreement. CCXT long-tail venues whose discovered market types are all expressible register through `ctx.invest` one manifest at a time; inexpressible ones (e.g. `linear` without settle) stay on `registerAll`.

**Longbridge (2026-11-11).** The last market source registers through `ctx.invest`: one stock market + a history facet; no catalog or stream (upstream has neither). Executor/exchange/detail stay on `registerAll`.

**Docs updated:** mvp3 §5.5/§12.1 and websocket §20/§22 now say "`ctx.invest` authoritative; old tables are read-through adapters", not "projected at commit".

## File Structure

| File | Responsibility |
|---|---|
| `packages/dsh-invest/src/shared/invest/identity.ts` | venue id rules, market family, contract terms, `marketKey()`, `parseInstrument()` |
| `packages/dsh-invest/src/shared/invest/timeframe.ts` | canonical `Timeframe` (= contract `Resolution`) ↔ Vela spellings |
| `packages/dsh-invest/src/shared/invest/manifest.ts` | `VenueManifest`, `MarketDecl`, the two M1 facets + caps, `EgressPort`, wire-safe `VenueInfo`/`VenueCaps` types |
| `packages/dsh-invest/src/shared/invest/projection.ts` | pure `projectVenueInfo()` / `supports()` |
| `packages/dsh-invest/src/shared/invest/validation.ts` | pure manifest validation (V1–V4 + M1 shape rules) |
| `packages/dsh-invest/src/shared/invest/errors.ts` | `InvestError` + `InvestErrorCode` |
| `packages/dsh-invest/src/shared/invest/index.ts` | barrel for the model layer |
| `packages/dsh-invest/src/host/invest/project.ts` | manifest → legacy `SourceRegistration` (`Venue` + descriptor) for `catalog`/`history` |
| `packages/dsh-invest/src/host/invest/runtime.ts` | `InvestRuntime`: atomic provide/replace/dispose, `venues()`, `stats()` |
| `packages/dsh-invest/src/host/invest/index.ts` | `provideInvest()` helper + runtime exports |
| `packages/dsh-invest/src/index.ts` (modify) | create/provide `ctx.invest`; export the new types |
| `integrations/dsh-invest-provider-sse/src/host/facets.ts` (rename of `venue.ts`) | `sseCatalogFacet()` / `sseHistoryFacet()` / `sseMarkets()` |
| `integrations/dsh-invest-provider-sse/src/shared/manifest.ts` (create) | `sseManifests()` |
| `integrations/dsh-invest-provider-sse/src/index.ts` (modify) | static `inject = ['invest']`; one-line registration |
| `integrations/dsh-invest-provider-sse/src/shared/register.ts` (delete) | replaced by the service seam |

Tests live beside existing conventions: `tests/shared/invest/*.spec.ts`, `tests/host/invest/*.spec.ts`, and the SSE package's `tests/*.spec.ts`.

---

### Task 1: Identity model

**Files:**
- Create: `packages/dsh-invest/src/shared/invest/identity.ts`
- Test: `packages/dsh-invest/tests/shared/invest/identity.spec.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `type VenueId = string`; `const MARKET_FAMILIES`; `type MarketFamily`; `interface ContractSpec`; `type Adjust`; `interface InstrumentRef`; `type SeriesKind`; `interface SeriesKey`; `type MarketKey = string`; `marketKey(family: MarketFamily, contract?: ContractSpec): MarketKey`; `parseInstrument(text: string): { venue: VenueId; symbol: string } | undefined`; `venueId(raw: string): VenueId`.

- [ ] **Step 1: Write the failing test**

```ts
// packages/dsh-invest/tests/shared/invest/identity.spec.ts
import { describe, expect, it } from 'vitest';
import { marketKey, parseInstrument, venueId } from '../../../src/shared/invest/identity.ts';

describe('marketKey', () => {
  it('现货/股票等只用 family', () => {
    expect(marketKey('spot')).toBe('spot');
    expect(marketKey('etf')).toBe('etf');
  });
  it('永续带 margin 与 settle', () => {
    expect(marketKey('perp', { margin: 'linear', settle: 'USDT' })).toBe('linear-usdt');
    expect(marketKey('perp', { margin: 'inverse', settle: 'BTC' })).toBe('inverse-btc');
  });
  it('交割多一个 UTC 到期日', () => {
    expect(marketKey('future', { margin: 'linear', settle: 'USDT', expiry: Date.UTC(2025, 2, 28) }))
      .toBe('future-linear-usdt-20250328');
  });
  it('期权带行权价与方向', () => {
    expect(marketKey('option', {
      margin: 'inverse', settle: 'BTC', expiry: Date.UTC(2024, 11, 27), strike: 100000, right: 'call',
    })).toBe('option-inverse-btc-20241227-100000-C');
  });
  it('perp 缺合约条款直接抛', () => {
    expect(() => marketKey('perp')).toThrow(/contract/i);
  });
  it('非合约族给了 contract 也抛，不静默忽略', () => {
    expect(() => marketKey('spot', { margin: 'linear', settle: 'USDT' })).toThrow(/contract/i);
  });
});

describe('venueId / parseInstrument', () => {
  it('trim 后校验小写 id 规则', () => {
    expect(venueId(' sse ')).toBe('sse');
    expect(() => venueId('SSE')).toThrow(/venue id/i);
    expect(() => venueId('  ')).toThrow(/venue id/i);
  });
  it('只拆 venue 与 symbol，不猜 family', () => {
    expect(parseInstrument(' BINANCE:BTCUSDT ')).toEqual({ venue: 'binance', symbol: 'BTCUSDT' });
    expect(parseInstrument('btcusdt')).toBeUndefined();
    expect(parseInstrument(':BTCUSDT')).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/invest/identity.spec.ts`
Expected: FAIL — `Cannot find module .../src/shared/invest/identity.ts`.

- [ ] **Step 3: Implement `identity.ts`**

Header comment in Chinese explaining: market identity is `venue + family + contract + symbol`; `marketKey()` is the only place a key is spelled; `venueId` trims but never rewrites case; `parseInstrument` returns only the legacy pair (family is supplied by the manifest).

Exact signatures:

```ts
export type VenueId = string;
export const MARKET_FAMILIES = ['spot', 'margin', 'perp', 'future', 'option', 'stock', 'etf', 'fund', 'fx'] as const;
export type MarketFamily = (typeof MARKET_FAMILIES)[number];
export interface ContractSpec {
  readonly settle: string;
  readonly margin: 'linear' | 'inverse';
  readonly expiry?: number;
  readonly strike?: number;
  readonly right?: 'call' | 'put';
}
export type Adjust = 'none' | 'qfq' | 'hfq';
export interface InstrumentRef {
  readonly venue: VenueId;
  readonly family: MarketFamily;
  readonly contract?: ContractSpec;
  readonly symbol: string;
}
export type SeriesKind = 'trade';
export interface SeriesKey extends InstrumentRef {
  readonly timeframe: Timeframe;
  readonly adjust?: Adjust;
  readonly kind?: SeriesKind;
}
export type MarketKey = string;
export function venueId(raw: string): VenueId;
export function marketKey(family: MarketFamily, contract?: ContractSpec): MarketKey;
export function parseInstrument(text: string): { venue: VenueId; symbol: string } | undefined;
```

Rules to encode: id pattern `/^[a-z][a-z0-9_-]{0,31}$/`; contract-required families are `perp`/`future`/`option`, and contract-taking families are exactly those three (else throw); `perp` requires `margin`+`settle`; `future` adds `expiry`; `option` adds `expiry`+`strike`+`right`; expiry formatted `YYYYMMDD` in UTC; option right `call→C`, `put→P`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/invest/identity.spec.ts`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/invest/identity.ts packages/dsh-invest/tests/shared/invest/identity.spec.ts
git commit -m "feat(invest): add market identity and marketKey"
```

---

### Task 2: Timeframe translation

**Files:**
- Create: `packages/dsh-invest/src/shared/invest/timeframe.ts`
- Test: `packages/dsh-invest/tests/shared/invest/timeframe.spec.ts`

**Interfaces:**
- Consumes: `Resolution` from `../../market/time.ts`.
- Produces: `type Timeframe = Resolution`; `velaTimeframe(tf: Timeframe): string | undefined`; `timeframeOfVela(vela: string): Timeframe | undefined`.

- [ ] **Step 1: Write the failing test**

```ts
// packages/dsh-invest/tests/shared/invest/timeframe.spec.ts
import { describe, expect, it } from 'vitest';
import { timeframeOfVela, velaTimeframe } from '../../../src/shared/invest/timeframe.ts';

describe('velaTimeframe', () => {
  it('分钟用数字，日/周/月用大写字母', () => {
    expect(velaTimeframe('1m')).toBe('1');
    expect(velaTimeframe('60m')).toBe('60');
    expect(velaTimeframe('1d')).toBe('D');
    expect(velaTimeframe('1w')).toBe('W');
    expect(velaTimeframe('1M')).toBe('M');
  });
  it('契约层有、Vela 没有的档位返回 undefined（不猜近似值）', () => {
    expect(velaTimeframe('tick')).toBeUndefined();
    expect(velaTimeframe('1q')).toBeUndefined();
    expect(velaTimeframe('1y')).toBeUndefined();
  });
});

describe('timeframeOfVela', () => {
  it('是 velaTimeframe 的反函数（在支持的子集上）', () => {
    for (const tf of ['1m', '5m', '15m', '30m', '60m', '1d', '1w', '1M'] as const) {
      expect(timeframeOfVela(velaTimeframe(tf)!)).toBe(tf);
    }
  });
  it('Vela 的 240（4h）当前没有契约层写法，返回 undefined', () => {
    expect(timeframeOfVela('240')).toBeUndefined();
  });
  it('大小写敏感：D 与 d 不是一回事', () => {
    expect(timeframeOfVela('D')).toBe('1d');
    expect(timeframeOfVela('d')).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/invest/timeframe.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `timeframe.ts`**

Two frozen maps keyed by exact strings; no parsing of suffixes. Header comment: the contract layer's `Resolution` is canonical; Vela's spellings exist only at the chart boundary; `'1m'` vs `'1M'` must stay case-sensitive.

```ts
export type Timeframe = Resolution;
export function velaTimeframe(tf: Timeframe): string | undefined;
export function timeframeOfVela(vela: string): Timeframe | undefined;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/invest/timeframe.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/invest/timeframe.ts packages/dsh-invest/tests/shared/invest/timeframe.spec.ts
git commit -m "feat(invest): add Resolution <-> Vela timeframe translation"
```

---

### Task 3: Manifest types + read-only projection

**Files:**
- Create: `packages/dsh-invest/src/shared/invest/manifest.ts`
- Create: `packages/dsh-invest/src/shared/invest/projection.ts`
- Test: `packages/dsh-invest/tests/shared/invest/projection.spec.ts`
- Test helper: `packages/dsh-invest/tests/shared/invest/helpers.ts`

**Interfaces:**
- Consumes: Task 1 (`MarketFamily`, `ContractSpec`, `MarketKey`, `SeriesKey`, `Adjust`), Task 2 (`Timeframe`), `LocalizedText` (`../locale.ts`), `VenueClock` (`../venue-clock.ts`), `Bar` (`../market/series.ts`), `PluginIcon`/`PluginLink` (`../sources.ts`).
- Produces: `interface VenueManifest`; `interface MarketDecl`; `interface SymbolGrammar`; `interface SymbolRow`; `interface CatalogCaps`; `interface HistoryCaps`; `interface CatalogFacet`; `interface HistoryFacet`; `interface Facets`; `interface EgressPort`; `interface HistoryQuery`; `interface BarPage`; `interface VenueInfo`; `interface MarketInfo`; `interface VenueCaps`; `interface CapabilityQuery`; `projectVenueInfo(manifest: VenueManifest): VenueInfo`; `supports(caps: VenueCaps, q: CapabilityQuery): boolean`.

- [ ] **Step 1: Write the failing test (and the shared fixture)**

```ts
// packages/dsh-invest/tests/shared/invest/helpers.ts
import type { VenueManifest } from '../../../src/shared/invest/manifest.ts';

export function sampleManifest(over: Partial<VenueManifest> = {}): VenueManifest {
  return {
    id: 'sse',
    display: { zh: '上交所 ETF', en: 'SSE ETFs' },
    markets: [{
      family: 'etf',
      display: { zh: '沪市 ETF', en: 'SSE ETF' },
      symbols: { matches: (s) => s.startsWith('5') },
      clock: { timezone: 'Asia/Shanghai', sessions: [{ open: '09:30', close: '15:00' }] },
    }],
    facets: {
      catalog: { caps: {}, list: async () => [] },
      history: {
        caps: { timeframes: ['1d', '1w', '1M'], pageSize: 5000, adjust: ['none'] },
        fetch: async () => ({ bars: [] }),
      },
    },
    ...over,
  };
}
```

```ts
// packages/dsh-invest/tests/shared/invest/projection.spec.ts
import { describe, expect, it } from 'vitest';
import { projectVenueInfo, supports } from '../../../src/shared/invest/projection.ts';
import { sampleManifest } from './helpers.ts';

describe('projectVenueInfo', () => {
  it('把 markets 折成规范市场键，并把省略的 caps.markets 补成全部市场', () => {
    const info = projectVenueInfo(sampleManifest());
    expect(info.id).toBe('sse');
    expect(info.markets).toEqual([{
      market: 'etf',
      family: 'etf',
      display: { zh: '沪市 ETF', en: 'SSE ETF' },
      clock: { timezone: 'Asia/Shanghai', sessions: [{ open: '09:30', close: '15:00' }] },
    }]);
    expect(info.caps.catalog).toEqual({ markets: ['etf'] });
    expect(info.caps.history?.markets).toEqual(['etf']);
    expect(info.caps.history?.timeframes).toEqual(['1d', '1w', '1M']);
  });
});

describe('supports', () => {
  const caps = projectVenueInfo(sampleManifest()).caps;
  it('history 按市场 + 周期判断', () => {
    expect(supports(caps, { kind: 'history', market: 'etf', timeframe: '1d' })).toBe(true);
    expect(supports(caps, { kind: 'history', market: 'etf', timeframe: '60m' })).toBe(false);
    expect(supports(caps, { kind: 'history', market: 'spot', timeframe: '1d' })).toBe(false);
  });
  it('catalog 按市场判断，缺 caps 即不支持', () => {
    expect(supports(caps, { kind: 'catalog', market: 'etf' })).toBe(true);
    expect(supports({}, { kind: 'catalog' })).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/invest/projection.spec.ts`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement `manifest.ts` and `projection.ts`**

`manifest.ts` header: one manifest = one identity + optional facets; M1 deliberately types only `catalog` + `history`; the other five are **not** declared yet so a provider cannot accidentally rely on them. `MarketDecl.symbols` is either an explicit list or `{ matches }` (a pure predicate). `EgressPort` is structural so `shared/` does not import `host/`.

Exact shapes:

```ts
export interface SymbolRow {
  readonly ticker: string;
  readonly description?: string;
  readonly type?: string;
  readonly mintick?: number;
}
export type SymbolGrammar = readonly string[] | { readonly matches: (symbol: string) => boolean };
export interface MarketDecl {
  readonly family: MarketFamily;
  readonly contract?: ContractSpec;
  readonly display: LocalizedText;
  readonly symbols: SymbolGrammar;
  readonly clock?: VenueClock;
}
export interface EgressPort {
  readonly fetchJson: (url: string, init?: {
    readonly method?: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
  }) => Promise<{ readonly status: number; readonly body: unknown }>;
}
export interface CatalogCaps { readonly markets?: readonly MarketKey[] }
export interface HistoryCaps {
  readonly markets?: readonly MarketKey[];
  readonly timeframes: readonly Timeframe[];
  readonly pageSize: number;
  readonly adjust: readonly Adjust[];
  readonly notCoveredStatus?: readonly number[];
}
export interface CatalogFacet {
  readonly caps: CatalogCaps;
  list(market: MarketKey, port: EgressPort): Promise<readonly SymbolRow[]>;
}
export interface HistoryQuery {
  readonly series: SeriesKey;
  readonly from?: number;
  readonly to?: number;
  readonly limit?: number;
}
export interface BarPage { readonly bars: readonly Bar[] }
export interface HistoryFacet {
  readonly caps: HistoryCaps;
  fetch(q: HistoryQuery, port: EgressPort): Promise<BarPage>;
  classifyError?(error: unknown): 'rate-limited' | 'not-covered' | 'upstream-error' | undefined;
}
export interface Facets {
  readonly catalog?: CatalogFacet;
  readonly history?: HistoryFacet;
}
export interface VenueManifest {
  readonly id: VenueId;
  readonly display: LocalizedText;
  readonly description?: LocalizedText;
  readonly icon?: PluginIcon;
  readonly links?: readonly PluginLink[];
  readonly assetClass?: 'crypto' | 'equity' | 'etf' | 'fund' | 'index' | 'bond'
    | 'convertible' | 'future' | 'option' | 'fx' | 'macro';
  readonly marketType?: 'spot' | 'perp' | 'future' | 'option' | 'stock' | 'fx';
  readonly order?: number;
  readonly dynamicScreen?: boolean;
  readonly defaultInstrument?: string;
  readonly aliases?: readonly string[];
  readonly markets: readonly MarketDecl[];
  readonly facets: Facets;
}
```

`projection.ts`: `MarketInfo { market, family, contract?, display, clock? }`; `VenueCaps { catalog?: CatalogCaps; history?: HistoryCaps }`; `VenueInfo { id, display, description?, markets, caps }`; `CapabilityQuery` is a discriminated union `{ kind: 'history'; market: MarketKey; timeframe: Timeframe } | { kind: 'catalog'; market?: MarketKey }`. `projectVenueInfo` computes `market` via `marketKey(family, contract)` and fills an omitted `caps.markets` with **all** manifest market keys (so a `supports()` call can never widen beyond the declared markets). `supports` for history: caps present, `timeframes.includes(q.timeframe)`, and `(caps.markets ?? []).includes(q.market)`; for catalog: caps present and `(caps.markets ?? []).includes(q.market)` when a market is given.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/invest/projection.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/invest/manifest.ts packages/dsh-invest/src/shared/invest/projection.ts packages/dsh-invest/tests/shared/invest/projection.spec.ts
git commit -m "feat(invest): add venue manifest types and read-only projection"
```

---

### Task 4: Manifest validation

**Files:**
- Create: `packages/dsh-invest/src/shared/invest/errors.ts`
- Create: `packages/dsh-invest/src/shared/invest/validation.ts`
- Test: `packages/dsh-invest/tests/shared/invest/validation.spec.ts`

**Interfaces:**
- Consumes: Task 1 (`marketKey`), Task 2 (`velaTimeframe`), Task 3 (`VenueManifest`).
- Produces: `type InvestErrorCode`; `class InvestError extends Error { readonly code: InvestErrorCode }`; `interface ExistingVenue { readonly id: string; readonly markets: readonly MarketKey[] }`; `interface ValidatedManifest { readonly manifest: VenueManifest; readonly marketKeys: readonly MarketKey[] }`; `validateManifest(manifest: VenueManifest, existing?: readonly ExistingVenue[]): ValidatedManifest`.

- [ ] **Step 1: Write the failing test**

```ts
// packages/dsh-invest/tests/shared/invest/validation.spec.ts
import { describe, expect, it } from 'vitest';
import { InvestError } from '../../../src/shared/invest/errors.ts';
import { validateManifest } from '../../../src/shared/invest/validation.ts';
import type { HistoryCaps, VenueManifest } from '../../../src/shared/invest/manifest.ts';
import { sampleManifest } from './helpers.ts';

const codeOf = (fn: () => unknown): string => {
  try { fn(); return '(no error)'; } catch (error) { return error instanceof InvestError ? error.code : '(wrong type)'; }
};

describe('validateManifest', () => {
  it('合法 manifest 返回市场键', () => {
    const manifest = sampleManifest();
    expect(validateManifest(manifest)).toEqual({ manifest, marketKeys: ['etf'] });
  });
  it('id 形状：空、大写、连字符开头都拒绝', () => {
    expect(codeOf(() => validateManifest(sampleManifest({ id: ' ' })))).toBe('invalid-manifest');
    expect(codeOf(() => validateManifest(sampleManifest({ id: 'SSE' })))).toBe('invalid-manifest');
    expect(codeOf(() => validateManifest(sampleManifest({ id: '-sse' })))).toBe('invalid-manifest');
  });
  it('label 必须双语且非空', () => {
    expect(codeOf(() => validateManifest(sampleManifest({ display: { zh: 'x', en: '' } })))).toBe('invalid-manifest');
  });
  it('markets 不能为空，marketKey 不能重复', () => {
    expect(codeOf(() => validateManifest(sampleManifest({ markets: [] })))).toBe('invalid-manifest');
    const dup = sampleManifest().markets[0]!;
    expect(codeOf(() => validateManifest(sampleManifest({ markets: [dup, dup] })))).toBe('invalid-manifest');
  });
  const withHistoryCaps = (caps: Partial<HistoryCaps>): VenueManifest => {
    const base = sampleManifest();
    return sampleManifest({ facets: { ...base.facets, history: { ...base.facets.history!, caps: { ...base.facets.history!.caps, ...caps } } } });
  };
  it('caps.markets 必须是 markets 的子集', () => {
    expect(codeOf(() => validateManifest(withHistoryCaps({ markets: ['spot'] })))).toBe('capability-conflict');
  });
  it('history 周期必须非空且都能翻成 Vela', () => {
    expect(codeOf(() => validateManifest(withHistoryCaps({ timeframes: [] })))).toBe('capability-conflict');
    expect(codeOf(() => validateManifest(withHistoryCaps({ timeframes: ['1q'] as never })))).toBe('capability-conflict');
  });
  it('pageSize 必须是正整数', () => {
    expect(codeOf(() => validateManifest(withHistoryCaps({ pageSize: 0 })))).toBe('invalid-manifest');
  });
  it('未知切面键 → unsupported-feature（不静默忽略）', () => {
    const bad = sampleManifest({ facets: { ...sampleManifest().facets, stream: {} } as never });
    expect(codeOf(() => validateManifest(bad))).toBe('unsupported-feature');
  });
  it('与已注册的 venue 撞 id → duplicate-venue', () => {
    expect(codeOf(() => validateManifest(sampleManifest(), [{ id: 'sse', markets: ['etf'] }]))).toBe('duplicate-venue');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/invest/validation.spec.ts`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement `errors.ts` and `validation.ts`**

`errors.ts`:

```ts
export type InvestErrorCode =
  | 'invalid-manifest' | 'duplicate-venue' | 'capability-conflict'
  | 'unsupported-feature' | 'registration-disposed';
export class InvestError extends Error {
  constructor(message: string, readonly code: InvestErrorCode) {
    super(message); this.name = 'InvestError';
  }
}
```

`validation.ts` rules, in order, each throwing `InvestError` with a message naming the field: id pattern; bilingual label; `markets.length > 0`; each `marketKey` unique; `facets` keys ⊆ `['catalog', 'history']`; per-facet `caps.markets ?: all` ⊆ market keys (`capability-conflict`); history `timeframes` non-empty and each `velaTimeframe` defined (`capability-conflict`); `pageSize` positive integer; `adjust` non-empty; catalog caps subset. Existing-venue id collision → `duplicate-venue`. Return `{ manifest, marketKeys }`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/invest/validation.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/invest/errors.ts packages/dsh-invest/src/shared/invest/validation.ts packages/dsh-invest/tests/shared/invest/validation.spec.ts
git commit -m "feat(invest): validate venue manifests at registration time"
```

---

### Task 5: Reverse projection to the legacy `Venue`

**Files:**
- Create: `packages/dsh-invest/src/host/invest/project.ts`
- Test: `packages/dsh-invest/tests/host/invest/project.spec.ts`

**Interfaces:**
- Consumes: Task 1–4; `SourceRegistration` (`../../host/sources/registry.ts`), `Venue`/`VenueSymbol`/`FeedBar`/`FeedError`/`FetchJson` (`../../host/feed/index.ts`).
- Produces: `projectSource(manifest: VenueManifest): SourceRegistration`.

- [ ] **Step 1: Write the failing test**

```ts
// packages/dsh-invest/tests/host/invest/project.spec.ts
import { describe, expect, it } from 'vitest';
import { projectSource } from '../../../src/host/invest/project.ts';
import { InvestError } from '../../../src/shared/invest/errors.ts';
import { sampleManifest } from '../../shared/invest/helpers.ts';
import type { HistoryFacet } from '../../../src/shared/invest/manifest.ts';

const port = { fetchJson: async () => ({ status: 200, body: {} }) };

/** 换掉 history 的一个字段，同时不动 readonly 的 manifest。 */
function withHistory(patch: Partial<HistoryFacet>): ReturnType<typeof sampleManifest> {
  const base = sampleManifest();
  return sampleManifest({ facets: { ...base.facets, history: { ...base.facets.history!, ...patch } } });
}

describe('projectSource', () => {
  it('descriptor 来自 manifest，venue 的周期翻回 Vela', () => {
    const reg = projectSource(sampleManifest());
    expect(reg.descriptor.id).toBe('sse');
    expect(reg.descriptor.label).toEqual({ zh: '上交所 ETF', en: 'SSE ETFs' });
    expect(reg.venue?.id).toBe('sse');
    expect(reg.venue?.timeframes).toEqual(['D', 'W', 'M']);
    expect(reg.venue?.accepts?.('510050')).toBe(true);
    expect(reg.venue?.accepts?.('000001')).toBe(false);
  });
  it('bars 适配器把 FeedQuery 翻成 HistoryQuery，再把 Bar 翻回 FeedBar', async () => {
    const seen: unknown[] = [];
    const m = withHistory({
      fetch: async (q) => {
        seen.push(q);
        return { bars: [{ eventTime: 1000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 7 }] };
      },
    });
    const bars = await projectSource(m).venue!.bars!(
      { venue: 'sse', ticker: '510050', timeframe: 'D', from: 0, to: 2000, limit: 10 },
      { fetchJson: port.fetchJson },
    );
    expect(seen).toEqual([{
      series: { venue: 'sse', family: 'etf', symbol: '510050', timeframe: '1d', adjust: 'none' },
      from: 0, to: 2000, limit: 10,
    }]);
    expect(bars).toEqual([{ time: 1000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 7 }]);
  });
  it('目录行翻成 VenueSymbol（clock 随市场带上）', async () => {
    const base = sampleManifest();
    const m = sampleManifest({
      facets: { ...base.facets, catalog: { caps: {}, list: async () => [{ ticker: '510050', description: '50ETF', type: 'etf' }] } },
    });
    const rows = await projectSource(m).venue!.symbols!({ fetchJson: port.fetchJson });
    expect(rows[0]).toMatchObject({ ticker: '510050', description: '50ETF', type: 'etf' });
    expect(rows[0]!.clock).toEqual(m.markets[0]!.clock);
  });
  it('分类器来自切面', () => {
    const m = withHistory({ classifyError: () => 'rate-limited' });
    expect(projectSource(m).venue!.classifyError!(new Error('429'))).toBe('rate-limited');
  });
  it('多市场 manifest 拒绝，而不是挑第一个', () => {
    const base = sampleManifest();
    const m = sampleManifest({ markets: [base.markets[0]!, { ...base.markets[0]!, family: 'stock' }] });
    expect(() => projectSource(m)).toThrow(InvestError);
    expect((() => { try { projectSource(m); } catch (error) { return (error as InvestError).code; } })()).toBe('unsupported-feature');
  });
  it('未知切面键拒绝', () => {
    const base = sampleManifest();
    expect(() => projectSource(sampleManifest({ facets: { ...base.facets, detail: {} } as never }))).toThrow(/unsupported/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/invest/project.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `project.ts`**

Rules: reject `Object.keys(manifest.facets)` outside `catalog|history` and `manifest.markets.length !== 1` with `InvestError('unsupported-feature', …)`; build `descriptor` by copying the manifest display fields that exist; build `Venue` with `id`/`provider` = manifest id, `timeframes` = history caps mapped by `velaTimeframe` (skip undefined — validation already rejected them), `maxLimit` = `pageSize`, `notCoveredStatus` = caps value ?? `[]`, `clock` = market clock, `accepts` from `symbols` (array → `includes`, matcher → `matches`), `bars` adapter, `symbols` adapter, `classifyError` preferring history then catalog (M1 has only history classification).

The `bars` adapter converts `FeedQuery`: unknown Vela timeframe → `throw new FeedError('bad-args', …)`; builds `SeriesKey` with `venue`, `family`, `contract`, `symbol: q.ticker`, `timeframe`, `adjust: 'none'`; calls `history.fetch({...}, { fetchJson: ports.fetchJson })`; maps `Bar.eventTime → FeedBar.time`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/invest/project.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/invest/project.ts packages/dsh-invest/tests/host/invest/project.spec.ts
git commit -m "feat(invest): project manifests onto the legacy venue shape"
```

---

### Task 6: Registration runtime

**Files:**
- Create: `packages/dsh-invest/src/host/invest/runtime.ts`
- Test: `packages/dsh-invest/tests/host/invest/runtime.spec.ts`

**Interfaces:**
- Consumes: Task 3 (`VenueInfo`), Task 4 (`validateManifest`, `InvestError`), Task 5 (`projectSource`).
- Produces: `interface InvestStats { readonly venues: number; readonly facets: { readonly catalog: number; readonly history: number } }`; `interface VenueHandle { (): void; replace(manifest: VenueManifest): void }`; `interface InvestRuntime { provideVenue(manifest: VenueManifest): VenueHandle; provideVenues(manifests: readonly VenueManifest[]): () => void; venues(): readonly VenueInfo[]; stats(): InvestStats; readonly features: readonly string[]; dispose(): void }`; `type InvestSeam = Pick<InvestRuntime, 'provideVenue' | 'provideVenues' | 'venues' | 'features'>` (provider-facing view — no `stats`/`dispose`); `interface InvestHostCtx { readonly invest: InvestSeam; effect(fn: () => (() => void) | void, label?: string): unknown }`; `interface InvestTargets { register(source: SourceRegistration): () => void }`; `createInvestRuntime(options: { targets: InvestTargets; warn: (message: string) => void }): InvestRuntime`.

- [ ] **Step 1: Write the failing test**

```ts
// packages/dsh-invest/tests/host/invest/runtime.spec.ts
import { describe, expect, it, vi } from 'vitest';
import { createInvestRuntime } from '../../../src/host/invest/runtime.ts';
import { InvestError } from '../../../src/shared/invest/errors.ts';
import { sampleManifest } from '../../shared/invest/helpers.ts';
import type { SourceRegistration } from '../../../src/host/sources/registry.ts';

function harness() {
  const registered: SourceRegistration[] = [];
  const targets = {
    register(source: SourceRegistration) {
      if (registered.some((one) => one.descriptor.id === source.descriptor.id)) throw new Error('duplicate');
      registered.push(source);
      return () => {
        const i = registered.findIndex((one) => one.descriptor.id === source.descriptor.id);
        if (i >= 0) registered.splice(i, 1);
      };
    },
  };
  const runtime = createInvestRuntime({ targets, warn: vi.fn() });
  return { runtime, registered };
}
const codeOf = (fn: () => unknown): string => {
  try { fn(); return '(no error)'; } catch (error) { return error instanceof InvestError ? error.code : '(wrong type)'; }
};

describe('provideVenue(s)', () => {
  it('注册后 venues() 有投影，dispose 后清空', () => {
    const { runtime, registered } = harness();
    const handle = runtime.provideVenue(sampleManifest());
    expect(registered.map((r) => r.descriptor.id)).toEqual(['sse']);
    expect(runtime.venues().map((v) => v.id)).toEqual(['sse']);
    expect(runtime.stats()).toEqual({ venues: 1, facets: { catalog: 1, history: 1 } });
    handle();
    expect(registered).toEqual([]);
    expect(runtime.venues()).toEqual([]);
  });
  it('批量中第二条非法 → 第一条也不留（事务性）', () => {
    const { runtime, registered } = harness();
    const bad = sampleManifest({ id: 'SSE' });
    expect(codeOf(() => runtime.provideVenues([sampleManifest(), bad]))).toBe('invalid-manifest');
    expect(registered).toEqual([]);
  });
  it('批量内部撞 id → duplicate-venue，且一条都不注册', () => {
    const { runtime, registered } = harness();
    expect(codeOf(() => runtime.provideVenues([sampleManifest(), sampleManifest()]))).toBe('duplicate-venue');
    expect(registered).toEqual([]);
  });
  it('replace 候选非法 → 旧注册原样', () => {
    const { runtime, registered } = harness();
    const handle = runtime.provideVenue(sampleManifest());
    expect(codeOf(() => handle.replace(sampleManifest({ id: 'SSE' })))).toBe('invalid-manifest');
    expect(registered.map((r) => r.descriptor.id)).toEqual(['sse']);
    expect(runtime.venues().map((v) => v.id)).toEqual(['sse']);
  });
  it('replace 成功 → 旧条目先撤、新条目在', () => {
    const { runtime, registered } = harness();
    const handle = runtime.provideVenue(sampleManifest());
    handle.replace(sampleManifest({ display: { zh: '新', en: 'new' } }));
    expect(registered).toHaveLength(1);
    expect(runtime.venues()[0]!.display).toEqual({ zh: '新', en: 'new' });
  });
  it('dispose 后 provide 抛 registration-disposed', () => {
    const { runtime } = harness();
    runtime.dispose();
    expect(codeOf(() => runtime.provideVenue(sampleManifest()))).toBe('registration-disposed');
  });
  it('features 是单调清单', () => {
    expect(harness().runtime.features).toEqual(['manifest', 'provideVenue', 'provideVenues', 'catalog', 'history']);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/invest/runtime.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `runtime.ts`**

Rules: entries map id → `{ manifest, marketKeys, dispose }`; `provideVenues` validates the whole batch against existing + already-seen batch ids, projects all first, then registers sequentially and rolls back already-registered ones on any throw; `provideVenue` delegates to `provideVenues([m])` and adds `replace`: validate against existing minus self, project the next manifest **before touching the old entry**, reject an id change (`invalid-manifest`), then dispose the old projection and register the new one; if that register throws (registry-level surprise), re-register the old projection and rethrow — `investSources` has no atomic replace API, so this compensation is the atomicity we can offer (the invalid-candidate case never reaches it); `dispose()` idempotent, clears entries; `venues()` maps `projectVenueInfo`; `stats()` counts; `warn` on rollback failure but never throws from cleanup.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/invest/runtime.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/invest/runtime.ts packages/dsh-invest/tests/host/invest/runtime.spec.ts
git commit -m "feat(invest): add atomic registration runtime"
```

---

### Task 7: Wire `ctx.invest` into the core

**Files:**
- Create: `packages/dsh-invest/src/shared/invest/index.ts`
- Create: `packages/dsh-invest/src/host/invest/index.ts`
- Modify: `packages/dsh-invest/src/index.ts` (provide after `provideSources`; export types)
- Test: `packages/dsh-invest/tests/host/apply.spec.ts` (extend harness + one case)

**Interfaces:**
- Consumes: Task 6 (`InvestRuntime`, `createInvestRuntime`), `SourceRegistry`.
- Produces: `provideInvest(ctx: HostCtx, runtime: InvestRuntime): void`; public type exports from `dsh-invest`, including `InvestHostCtx` (its `invest` is the narrow `InvestSeam`, not the full runtime).

- [ ] **Step 1: Write the failing test**

In `tests/host/apply.spec.ts`, change `fakeCtx`'s `provide` from a no-op to a recorder and expose it on the returned object (`provided: string[]`), then add:

```ts
it('apply 提供 invest 注册面', () => {
  const fake = fakeCtx(true);
  apply(fake as never);
  expect(fake.provided).toContain('invest');
  fake.disposeAll();
});
```

Run: `pnpm --filter dsh-invest exec vitest run tests/host/apply.spec.ts -t "invest"`
Expected: FAIL — `provided` does not contain `invest`.

- [ ] **Step 2: Implement `provideInvest` + wiring**

`src/host/invest/index.ts`:

```ts
import { describeError } from '../../shared/errors.ts';
import type { InvestRuntime } from './runtime.ts';

export * from './runtime.ts';

interface HostCtxLike {
  provide?(name: string, value: unknown): unknown;
  effect(fn: () => (() => void) | void, label?: string): unknown;
}

export function provideInvest(ctx: HostCtxLike, runtime: InvestRuntime): void {
  if (typeof ctx.provide !== 'function') {
    console.warn('[dsh-invest] ctx.provide 不可用,invest 未提供(插件数据源无法注册)。');
    return;
  }
  try {
    ctx.provide('invest', runtime);
    ctx.effect(() => () => runtime.dispose(), 'invest:runtime');
  } catch (error) {
    console.warn(`[dsh-invest] invest 未提供(可能已被提供):${describeError(error)}`);
  }
}
```

`src/index.ts`, immediately after `provideSources(ctx, sourceRegistry)`:

```ts
const investRuntime = createInvestRuntime({
  targets: { register: (source) => sourceRegistry.register(source) },
  warn: (message) => console.warn(`[dsh-invest] ${message}`),
});
provideInvest(ctx, investRuntime);
```

Add to the `export type` block:

```ts
export type {
  VenueManifest, MarketDecl, Facets, CatalogFacet, HistoryFacet,
  CatalogCaps, HistoryCaps, HistoryQuery, BarPage as InvestBarPage,
  SymbolRow, SymbolGrammar, EgressPort, VenueInfo, MarketInfo, VenueCaps, CapabilityQuery,
  VenueId, MarketFamily, ContractSpec, InstrumentRef, SeriesKey, MarketKey,
} from './shared/invest/index.ts';
export type { InvestRuntime, InvestSeam, InvestStats, VenueHandle, InvestHostCtx } from './host/invest/runtime.ts';
export type { InvestErrorCode } from './shared/invest/errors.ts';
```

`src/shared/invest/index.ts` re-exports the model layer. `runtime.ts` declares `InvestSeam` and `InvestHostCtx`; `src/host/invest/index.ts` re-exports the runtime module so both live at the package boundary.

- [ ] **Step 3: Verify**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/apply.spec.ts -t "invest"` → PASS.
Run: `pnpm --filter dsh-invest run typecheck` → PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/dsh-invest/src/index.ts packages/dsh-invest/src/host/invest packages/dsh-invest/src/shared/invest/index.ts packages/dsh-invest/tests/host/apply.spec.ts
git commit -m "feat(invest): provide ctx.invest registration seam"
```

---

### Task 8: Migrate the SSE provider

**Files:**
- Rename: `integrations/dsh-invest-provider-sse/src/host/venue.ts` → `src/host/facets.ts` (rewrite `sseVenue` into facet builders)
- Create: `integrations/dsh-invest-provider-sse/src/shared/manifest.ts`
- Modify: `integrations/dsh-invest-provider-sse/src/index.ts`
- Delete: `integrations/dsh-invest-provider-sse/src/shared/register.ts`
- Rename/Modify tests: `tests/venue.spec.ts` → `tests/facets.spec.ts`; `tests/index.spec.ts`

**Interfaces:**
- Consumes: `VenueManifest`, `VenueId`, `HistoryFacet`, `CatalogFacet`, `InvestHostCtx` (type-only from `dsh-invest`).
- Produces: `sseMarkets(): readonly MarketDecl[]`; `sseCatalogFacet(): CatalogFacet`; `sseHistoryFacet(): HistoryFacet`; `sseManifests(): readonly VenueManifest[]`; `apply(ctx: InvestHostCtx): void` with `export const inject = ['invest']`.

- [ ] **Step 1: Write the failing test**

`tests/index.spec.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InvestHostCtx, VenueManifest } from 'dsh-invest';
import { apply, inject } from '../src/index.ts';

afterEach(() => { vi.restoreAllMocks(); });

it('注入 invest 并用一个 effect 注册整批 manifest', () => {
  const manifests: VenueManifest[] = [];
  const effects: Array<() => void> = [];
  const ctx = {
    effect(run: () => (() => void) | void) { const d = run(); effects.push(typeof d === 'function' ? d : () => {}); },
    invest: {
      provideVenues(batch: readonly VenueManifest[]) {
        manifests.push(...batch);
        return () => { manifests.splice(0, manifests.length); };
      },
    },
  } as unknown as InvestHostCtx;
  expect(inject).toEqual(['invest']);
  apply(ctx);
  expect(manifests).toHaveLength(1);
  expect(manifests[0]!.id).toBe('sse');
  expect(Object.keys(manifests[0]!.facets).sort()).toEqual(['catalog', 'history']);
  effects.forEach((dispose) => dispose());
  expect(manifests).toEqual([]);
});
```

Run: `pnpm --filter dsh-invest-provider-sse exec vitest run tests/index.spec.ts`
Expected: FAIL — current `apply` uses dynamic inject / `registerSource`.

- [ ] **Step 2: Refactor `venue.ts` into `facets.ts`**

```bash
git mv integrations/dsh-invest-provider-sse/src/host/venue.ts integrations/dsh-invest-provider-sse/src/host/facets.ts
git mv integrations/dsh-invest-provider-sse/tests/venue.spec.ts integrations/dsh-invest-provider-sse/tests/facets.spec.ts
```

Keep every upstream-specific helper (URL, parsing, aggregation, window selection, error classification) untouched. Replace `sseVenue()` with:

```ts
export function sseMarkets(): readonly MarketDecl[];      // family 'etf', symbols matcher sseCodeOf, clock
export function sseCatalogFacet(): CatalogFacet;           // caps {}, list() → SymbolRow[] from fetchCatalog/venueSymbolOf
export function sseHistoryFacet(): HistoryFacet;           // caps { timeframes: ['1d','1w','1M'], pageSize: MAX_LIMIT, adjust: ['none'], notCoveredStatus: [] }
```

`history.fetch({ series, from, to, limit }, port)` maps `series.timeframe` through a **local** `const VELA = { '1d': 'D', '1w': 'W', '1M': 'M' } as const` (unknown → throw); it must not import the core's `velaTimeframe`, because that would be a value import of `dsh-invest`. Then it reuses the existing fetch/parse/aggregate/select logic and returns `{ bars: daily.map(b => ({ eventTime: b.time, ... })) }`. `classifyError` reuses `statusOf` exactly as before. `catalog.list()` maps `venueSymbolOf` rows to `SymbolRow`.

- [ ] **Step 3: Add `shared/manifest.ts` and rewrite `index.ts`**

```ts
// src/shared/manifest.ts
import type { VenueManifest } from 'dsh-invest';
import { sseCatalogFacet, sseHistoryFacet, sseMarkets } from '../host/facets.ts';
import { SOURCE_DESCRIPTION, SOURCE_ID, SOURCE_LABEL } from './descriptor.ts';

export function sseManifests(): readonly VenueManifest[] {
  return [{
    id: SOURCE_ID,
    display: SOURCE_LABEL,
    description: SOURCE_DESCRIPTION,
    assetClass: 'etf',
    marketType: 'stock',
    order: 30,
    markets: sseMarkets(),
    facets: { catalog: sseCatalogFacet(), history: sseHistoryFacet() },
  }];
}
```

```ts
// src/index.ts
import type { InvestHostCtx } from 'dsh-invest';
import { sseManifests } from './shared/manifest.ts';

export const name = 'dsh-invest-provider-sse';
export const inject = ['invest'];

export function apply(ctx: InvestHostCtx): void {
  ctx.effect(() => ctx.invest.provideVenues(sseManifests()), 'sse:venues');
}
```

Delete `src/shared/register.ts`. The old `CtxLike`/`isRegistry`/`wire` code disappears with it.

- [ ] **Step 4: Update the facet tests**

The renamed spec has nine `sseVenue()` call sites (current lines 68, 121, 135, 163, 191, 214, 234, 263, 275). For each, change only the accessor and keep the assertion values; `bars` results now expose `eventTime` instead of `time`. Replace `sseVenue().bars!({ ticker, timeframe: 'D', from, to, limit }, ports)` with `sseHistoryFacet().fetch({ series: { venue: 'sse', family: 'etf', symbol: ticker, timeframe: '1d', adjust: 'none' }, from, to, limit }, { fetchJson })`; translate the original Vela argument in place (`D→1d`, `W→1w`, `M→1M`) so the weekly/monthly aggregation cases keep testing the same thing. Replace `sseVenue().symbols!` with `sseCatalogFacet().list('etf', { fetchJson })`, and the clock assertion with `sseMarkets()[0].clock`.

Run: `pnpm --filter dsh-invest-provider-sse exec vitest run tests/index.spec.ts tests/facets.spec.ts`
Expected: PASS.

Then remove the now-dead `TIMEFRAMES` from `src/shared/descriptor.ts` (the caps own the list) and confirm nothing references it:

```bash
grep -rn "TIMEFRAMES" integrations/dsh-invest-provider-sse/src integrations/dsh-invest-provider-sse/tests
```
Expected: no output.

- [ ] **Step 5: Typecheck + build check**

Run: `pnpm --filter dsh-invest-provider-sse run typecheck`
Run: `pnpm --filter dsh-invest-provider-sse run build`
Expected: both PASS; `lib/index.js` contains no runtime `dsh-invest` import.

- [ ] **Step 6: Commit**

```bash
git add -A integrations/dsh-invest-provider-sse
git commit -m "refactor(sse): register through ctx.invest manifest seam"
```

---

### Task 9: Sync the two design docs to the service-based registration call

**Files:**
- Modify: `docs/mvp3/index.html` (§5.5, §12.1 pseudo-code, §22 sample, Fig 1 label)
- Modify: `docs/websocket/index.html` (§22 sample, Fig 7 label)

**Interfaces:** none (documentation only).

- [ ] **Step 1: Replace the provider call samples**

In both docs, **every** occurrence of the call form — code samples, table cells, prose — `provideVenues(ctx, …)` becomes the service method. Bare `provideVenues` that names the method stays. Also replace the §5.5 function block in `docs/mvp3/index.html` (`export function provideVenues(ctx, manifests)…`) with the `InvestRuntime` interface (`provideVenue`, `provideVenues`, `venues`, `stats`, `features`) and state that `provideVenue(s)` return disposers. The provider sample becomes:

```ts
ctx.effect(() => ctx.invest.provideVenues(binanceManifests()), 'binance:venues')
```

and the §5.5 “why this line works” paragraph in `docs/mvp3` becomes: providers cannot value-import the core, so registration goes through `ctx.invest.provideVenues`, which returns a disposer the provider owns via its own `ctx.effect`; `InvestHostCtx` is structural.

- [ ] **Step 2: Verify no stale call form remains**

Run: `grep -rn "provideVenues(ctx" docs/mvp3/index.html docs/websocket/index.html`
Expected: no output (all call-form occurrences, including table cells and prose, were rewritten).

Run: `grep -rn "ctx.invest.provideVenues" docs/mvp3/index.html docs/websocket/index.html`
Expected: at least the four updated samples.

- [ ] **Step 3: Commit**

```bash
git add docs/mvp3/index.html docs/websocket/index.html
git commit -m "docs: registration goes through ctx.invest.provideVenues"
```

---

## Self-Review

**Spec coverage:** identity (§15.1 marketKey, contract axes) → T1; timeframe decision (§15, D-10) → T2; manifest + seven-facet scope narrowed to two (§5.2/§5.3, §16) → T3 (and called out in Scope); capability projection (§06/§16.1) → T3; registration validation V1–V4 + unsupported facets (§06.2, §10) → T4; reverse projection / M1 «old interfaces unchanged» (§12.1) → T5; atomicity, replace, dispose, features (§05, §10) → T6; seam wiring + type exports (§5.5, §7) → T7; first real provider (§12 M1) → T8; doc call form (the one deviation forced by the no-value-import rule) → T9. Out-of-scope items are listed in Scope and map to later plans.

**Type consistency:** `provideVenue` singular / `provideVenues` plural are used consistently in T6–T9; `InvestHostCtx.invest` is the full `InvestRuntime`; `Bar` (shared) is converted to `FeedBar` (host) only at the projection boundary; `VenueId` stays a plain string alias so providers need no value import.

**Review Focus tests:** batch atomicity → T6; replace atomicity → T6; forward-compat rejection → T4/T5; no silent market collapse → T5; identity normalization → T1/T5.

**Proportion:** nine tasks, each with one deliverable and a one-command verification; no task reproduces a body the signature and tests already determine.
