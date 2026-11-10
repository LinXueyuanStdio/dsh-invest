# FMP Manifest Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the last unmigrated market source, FMP US equities, from `investSources.register` to `ctx.invest.provideVenues`, without adding a credential port: the manifest closes over the provider's auth resolver and the live `intraday` config.

**Architecture:** `fmpManifests({ auth, intraday })` wraps the existing `createFmpVenue()` behavior: `history.fetch` delegates to `venue.bars` (which already does chunked EOD reads, weekly/monthly aggregation, intraday gating and window selection), `catalog.list` delegates to `venue.symbols`. Caps declare the full timeframe set once; whether intraday is allowed stays a **request-time** decision, so changing `intraday` never needs a manifest `replace`.

**Tech Stack:** TypeScript strict, vitest host project, existing `dsh-invest` type-only imports. No new dependencies.

**Spec:** `docs/mvp3/index.html` §05.3 (facets), §06.2 (validation), §12 M1; registration seam: `docs/superpowers/plans/2026-11-10-mvp3-registration-seam.md` (see its "Deferred: FMP" note, which this plan resolves).

## Global Constraints

- Providers must not value-import `dsh-invest`; only `import type`.
- No new runtime dependency; no credential port is added in this plan.
- API keys never enter manifests, logs, errors, or test snapshots.
- The `Config` schema and `readConfig` exports stay unchanged (volatile fields).
- Only `integrations/dsh-invest-provider-fmp/{src,tests}` and docs change.

## Review Focus

1. **`intraday:false` + a minute request** — the facet must reject with an upstream-error message that says how to enable it, exactly like the old venue; caps still list the minute timeframes (no restart required when config flips).
2. **Missing API key** — the facet rejects with a clear message; the key value never appears in it.
3. **Bar mapping** — `time` → `eventTime`, `quoteVolume` → `amount`, optional volume preserved; window order unchanged.
4. **Catalog 402 / 429** — classification preserved (`not-covered`/`rate-limited`), not collapsed into a generic error.
5. **No stream facet** — `capabilities.stream` stays false; no `stream` key appears in the manifest.

## File Structure

| File | Responsibility |
|---|---|
| `integrations/dsh-invest-provider-fmp/src/shared/manifest.ts` | `fmpManifests({auth, intraday, base?})`; history/catalog facets |
| `integrations/dsh-invest-provider-fmp/src/index.ts` | static `inject=['invest']`, provide manifests; keep lake/detail dynamic |
| `integrations/dsh-invest-provider-fmp/tests/manifest.spec.ts` | caps, market, no stream, facet behavior with fake venue/auth |
| `integrations/dsh-invest-provider-fmp/tests/index.spec.ts` | apply registers one manifest + lake/detail; log still hides the key |
| `integrations/dsh-invest-provider-fmp/tests/register.spec.ts` | remove source-face expectations (registerAll now gets lake/detail only) |
| `docs/mvp3/index.html`, `docs/websocket/index.html` | M1 status: FMP migrated |

---

### Task 1: `fmpManifests()` + facets

**Files:**
- Create: `integrations/dsh-invest-provider-fmp/src/shared/manifest.ts`
- Test: `integrations/dsh-invest-provider-fmp/tests/manifest.spec.ts`

**Interfaces:**
- Consumes: `createFmpVenue`, `FmpVenueOptions` (`{auth, intraday, base?}`), `fmpSymbolOf`, `SOURCE_*`, `US_HOLIDAYS` (via `venue.clock`), `MAX_LIMIT`, `ALL_TIMEFRAMES`.
- Produces: `fmpManifests(options: FmpVenueOptions): readonly VenueManifest[]` (exactly one manifest, id `fmp`).

- [ ] **Step 1: Write the failing test**

```ts
// integrations/dsh-invest-provider-fmp/tests/manifest.spec.ts
import { describe, expect, it, vi } from 'vitest';
import { fmpManifests } from '../src/shared/manifest.ts';
import type { FmpAuth } from '../src/host/auth.ts';

/** 只会 resolve 的凭据替身；不触网。 */
const auth = { resolve: vi.fn(async () => 'test-key') } as unknown as FmpAuth;

describe('fmpManifests', () => {
  it('一份 manifest，catalog + history，没有 stream', () => {
    const [manifest] = fmpManifests({ auth, intraday: () => true });
    expect(manifest!.id).toBe('fmp');
    expect(manifest!.assetClass).toBe('equity');
    expect(manifest!.marketType).toBe('stock');
    expect(manifest!.markets[0]!.family).toBe('stock');
    expect(manifest!.facets.catalog).toBeDefined();
    expect(manifest!.facets.history).toBeDefined();
    expect(manifest!.facets.stream).toBeUndefined();
  });

  it('周期表是全集，含 4h；adjust 只有 none', () => {
    const [manifest] = fmpManifests({ auth, intraday: () => false });
    const caps = manifest!.facets.history!.caps;
    expect(caps.timeframes).toEqual(['1m', '5m', '15m', '30m', '60m', '4h', '1d', '1w', '1M']);
    expect(caps.adjust).toEqual(['none']);
    expect(caps.pageSize).toBe(5000);
  });

  it('intraday 关闭时分钟请求在本地拒绝，且不触网', async () => {
    const [manifest] = fmpManifests({ auth, intraday: () => false });
    const fetchJson = vi.fn();
    await expect(manifest!.facets.history!.fetch({
      series: { venue: 'fmp', family: 'stock', symbol: 'AAPL', timeframe: '1m', adjust: 'none' },
    }, { fetchJson })).rejects.toThrow(/intraday|盘中/);
    expect(fetchJson).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-provider-fmp exec vitest run tests/manifest.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `fmpManifests`**

Build one venue via `createFmpVenue(options)`; the manifest uses `venue.clock` as the market clock and `fmpSymbolOf` for `symbols.matches`. `history.fetch`: map `Resolution` → Vela (local table `1m→1` … `4h→240`, `1d→D`, `1w→W`, `1M→M`), call `venue.bars({ticker: q.series.symbol, timeframe: vela, from: q.from ?? 0, to: q.to ?? Number.MAX_SAFE_INTEGER, limit: q.limit ?? venue.maxLimit}, { fetchJson: port.fetchJson })`, then map `FeedBar` → `Bar` (`eventTime`, `amount`). `catalog.list`: `venue.symbols({ fetchJson: port.fetchJson })` → `SymbolRow` (ticker/description/type/mintick). Copy `classifyError` when present.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-provider-fmp exec vitest run tests/manifest.spec.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-fmp/src/shared/manifest.ts integrations/dsh-invest-provider-fmp/tests/manifest.spec.ts
git commit -m "feat(fmp): build the manifest over the existing venue"
```

---

### Task 2: Wire the index

**Files:**
- Modify: `integrations/dsh-invest-provider-fmp/src/index.ts`
- Modify: `integrations/dsh-invest-provider-fmp/tests/index.spec.ts`
- Modify: `integrations/dsh-invest-provider-fmp/tests/register.spec.ts`

**Interfaces:**
- Consumes: `fmpManifests` (Task 1), `InvestHostCtx`.
- Produces: `export const inject = ['invest']`; `apply(ctx: InvestHostCtx & CtxLike, config?: ConfigInput)` registers one manifest + lake driver + detail provider.

- [ ] **Step 1: Write the failing test** (replace the source assertions in `index.spec.ts`)

```ts
it('注册一份 fmp manifest，并保留湖驱动与详情 provider', () => {
  vi.spyOn(console, 'info').mockImplementation(() => {});
  const { ctx, manifests, drivers, details } = harness();
  apply(ctx);
  expect(manifests).toHaveLength(1);
  expect(manifests[0]!.id).toBe('fmp');
  expect(Object.keys(manifests[0]!.facets).sort()).toEqual(['catalog', 'history']);
  expect(drivers).toHaveLength(1);
  expect(details).toHaveLength(1);
});
```

The harness gains `manifests: VenueManifest[]` and `invest: { provideVenues }` like the binance test; the injected fake services no longer include `investSources`.

- [ ] **Step 2: Run fail**

Run: `pnpm --filter dsh-invest-provider-fmp exec vitest run tests/index.spec.ts`
Expected: FAIL — `apply` still calls `registerAll({sources})`.

- [ ] **Step 3: Implement**

`apply` keeps `readConfig`/`createFmpAuth`/info log; replaces the `sources` array with:

```ts
ctx.effect(() => ctx.invest.provideVenues(fmpManifests({ auth, intraday: () => readConfig(config).intraday })), 'fmp:venues');
registerAll(ctx, { lakeDrivers: [(http) => createFmpDriver(http, { auth })], details: [fmpDetailProvider({ auth })] });
```

`register.spec.ts`: `registerAll` tests keep working (it still supports `sources`), but `apply`-level tests must not expect an `investSources` registration.

- [ ] **Step 4: Pass + typecheck + commit**

Run: `pnpm --filter dsh-invest-provider-fmp exec vitest run && pnpm --filter dsh-invest-provider-fmp run typecheck && pnpm --filter dsh-invest-provider-fmp run build`
Expected: all PASS; `lib/index.js` has no runtime `dsh-invest` import.

```bash
git add integrations/dsh-invest-provider-fmp
git commit -m "refactor(fmp): register through ctx.invest manifest seam"
```

---

### Task 3: Docs

**Files:**
- Modify: `docs/mvp3/index.html` (M1 row / migration status)
- Modify: `docs/websocket/index.html` (M1 row)
- Modify: `docs/superpowers/plans/2026-11-10-mvp3-registration-seam.md` (remove "Deferred: FMP")

- [ ] **Step 1:** Replace the "FMP 待凭据轴" status with "FMP 已迁（凭据/`intraday` 由 provider 闭包持有）"; delete the deferral paragraph and say all market sources are on `ctx.invest`.
- [ ] **Step 2:** Verify HTML parses:

Run: `python3 -c "from html.parser import HTMLParser; HTMLParser().feed(open('docs/mvp3/index.html').read()); HTMLParser().feed(open('docs/websocket/index.html').read()); print('ok')"`
Expected: `ok`.

- [ ] **Step 3: Commit**

```bash
git add docs/mvp3/index.html docs/websocket/index.html docs/superpowers/plans/2026-11-10-mvp3-registration-seam.md
git commit -m "docs: FMP is on ctx.invest; all market sources migrated"
```

## Self-Review

**Spec coverage:** facet contract §05.3 → Task 1; registration validation (caps, no stream) is already pinned by core tests; M1 status → Task 3. The credential/intraday decision is documented in Architecture and does not add a port.

**Review Focus tests:** intraday off → Task 1 test; missing key (message only) → Task 1's auth fake can be extended to reject; bar mapping → Task 1 implementation + a fixture assertion; catalog classification → the existing `venue.spec.ts`/`catalog.spec.ts` still cover it because facets delegate; no stream → Task 1 test.

**Type consistency:** `fmpManifests(options: FmpVenueOptions)`; `facets.history.fetch` matches `HistoryFacet`; `caps.timeframes` uses the contract `Resolution` values (`1m`…`4h`).

**Proportion:** three tasks; code blocks are signatures and assertions, not bodies.
