# Multi-Market Manifests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let one venue manifest declare several markets (spot + linear perp, etc.) and project them onto the single-market legacy `Venue` **without silent collapse**: an ambiguous ticker is a clear `bad-args`, catalog rows are merged per market, and the manifest projection remains the source of truth. Then migrate CCXT long-tail venues whose discovered market types are all expressible.

**Architecture:** `projectSource` builds one legacy `Venue` from N markets: `accepts` is the union, `bars` resolves the ticker to exactly one market (0 → `not-covered`, >1 → `bad-args`), `symbols` merges each market's catalog and dedupes by ticker, and `clock` survives only when every market declares the same clock. CCXT long-tail uses provider-local symbol matchers (spot `BTC/USDT`, perp `BTC/USDT:USDT`, future `BTC/USDT-250328`) so the markets are disjoint.

**Tech Stack:** TypeScript strict, vitest host project, no new dependencies.

**Spec:** `docs/mvp3/index.html` §05.1/§05.2 (markets/facets), §06.2 (caps ⊆ markets), §12.1 (legacy projection); `docs/websocket/index.html` §21.3 (market mapping rules).

## Global Constraints

- Do not weaken validation: `caps.markets ⊆ declared markets` stays.
- Legacy projection may be **lossy only where it is explicit**: clock omitted on disagreement, duplicate tickers in a merged catalog keep the first row, and ambiguous `bars` is an error (never a guess).
- Providers must not value-import `dsh-invest`.
- Long-tail venues whose discovered market types are not expressible (e.g. `linear` without a settle) stay on `registerAll`; no invented settle.
- Existing single-market manifests/tests must keep passing unchanged.

## Review Focus

1. **Ambiguous ticker** — two markets both accept `BTC/USDT` → `bars` rejects `bad-args`, not first-wins.
2. **Disjoint matchers** — long-tail spot/perp/future tickers resolve to exactly one market; no cross-matching.
3. **Clock disagreement** — markets with different `clock` → projected venue has no clock; one shared clock → kept.
4. **Merged catalog** — same ticker in two markets keeps the first row; per-row clock comes from the market that produced it.
5. **Partial expressibility** — a discovered venue with `linear` + `linear-usdt` either maps both or stays entirely legacy; it must not half-register.

## File Structure

| File | Responsibility |
|---|---|
| `packages/dsh-invest/src/host/invest/project.ts` | multi-market projection (accepts union, unique-market bars, merged catalog, clock rule) |
| `packages/dsh-invest/tests/host/invest/project.spec.ts` | ambiguity/clock/catalog tests |
| `integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts` | `ccxtSymbolGrammar(market)`; `ccxtLongTailManifests(infos)` |
| `integrations/dsh-invest-provider-ccxt/src/index.ts` | long-tail: manifest when all market types are expressible, legacy otherwise |
| `integrations/dsh-invest-provider-ccxt/tests/manifest.spec.ts` | long-tail manifest/skip tests |
| `integrations/dsh-invest-provider-ccxt/tests/apply.spec.ts` | split registration boundary |

---

### Task 1: `projectSource` accepts N markets

**Files:** modify `project.ts`; test `project.spec.ts`.

**Interfaces:**
- `projectSource(manifest): SourceRegistration` no longer throws on `markets.length > 1`.
- Helpers (local): `clockOfAll(markets): VenueClock | undefined` (deep equal), `marketOfTicker(markets, ticker): { kind:'one'; market } | { kind:'none' } | { kind:'many' }`.

- [ ] **Step 1: Failing test**

```ts
const twoMarkets = (): VenueManifest => {
  const base = sampleManifest();
  return sampleManifest({
    markets: [
      { ...base.markets[0]!, family: 'spot', symbols: { matches: (t) => t.includes('/') && !t.includes(':') } },
      { ...base.markets[0]!, family: 'perp', contract: { margin: 'linear', settle: 'USDT' },
        symbols: { matches: (t) => t.includes(':') } },
    ],
    facets: {
      catalog: { caps: {}, list: async () => [] },
      history: { ...base.facets.history!, caps: { timeframes: ['1m'], pageSize: 100, adjust: ['none'] } },
    },
  });
};

it('多市场：accepts 是并集，bars 按 ticker 选唯一市场', async () => {
  const seen: unknown[] = [];
  const base = sampleManifest();
  const manifest = sampleManifest({
    markets: [
      { ...base.markets[0]!, family: 'spot', symbols: { matches: (t) => !t.includes(':') } },
      { ...base.markets[0]!, family: 'perp', contract: { margin: 'linear', settle: 'USDT' },
        symbols: { matches: (t) => t.includes(':') } },
    ],
    facets: {
      ...base.facets,
      history: { ...base.facets.history!, fetch: async (q) => { seen.push(q.series); return { bars: [] }; } },
    },
  });
  const venue = projectSource(manifest).venue!;
  expect(venue.accepts!('BTC/USDT')).toBe(true);
  expect(venue.accepts!('BTC/USDT:USDT')).toBe(true);
  await venue.bars!({ ticker: 'BTC/USDT:USDT', timeframe: '1m', from: 0, to: 1, limit: 10 }, { fetchJson: port.fetchJson });
  expect((seen[0] as { family: string }).family).toBe('perp');
});

it('多市场：同一 ticker 被两个市场接受 → bad-args', async () => {
  const manifest = sampleManifest({
    markets: [
      { ...sampleManifest().markets[0]!, family: 'spot', symbols: { matches: () => true } },
      { ...sampleManifest().markets[0]!, family: 'perp', contract: { margin: 'linear', settle: 'USDT' }, symbols: { matches: () => true } },
    ],
  });
  const venue = projectSource(manifest).venue!;
  await expect(venue.bars!({ ticker: 'BTCUSDT', timeframe: '1m', from: 0, to: 1, limit: 10 }, { fetchJson: port.fetchJson }))
    .rejects.toMatchObject({ code: 'bad-args' });
});

it('时钟：全部一致才保留，否则省略', () => {
  const base = sampleManifest();
  const same = sampleManifest({ markets: [base.markets[0]!, { ...base.markets[0]!, family: 'perp', contract: { margin: 'linear', settle: 'USDT' } }] });
  expect(projectSource(same).venue?.clock).toBeDefined();
  const different = sampleManifest({ markets: [base.markets[0]!, { ...base.markets[0]!, family: 'perp', contract: { margin: 'linear', settle: 'USDT' }, clock: { timezone: 'UTC', sessions: [{ open: '00:00', close: '23:59' }] } }] });
  expect(projectSource(different).venue?.clock).toBeUndefined();
});
```

- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement** — `markets` may be any length ≥1; per-ticker resolution via each market's `matcherOf`; `timeframes`/`maxLimit`/`notCoveredStatus` from history caps; `catalog` merge deferred to Task 2 (keep single `catalog.list` of the **unique** market for now? No — see Task 2; in Task 1 use first market for catalog to keep a compilable step).
- [ ] **Step 4: Pass + commit** — `feat(invest): project multi-market manifests`.

### Task 2: Merged catalog for N markets

**Files:** modify `project.ts`; test `project.spec.ts`.

**Interfaces:** projected `symbols` loops over the markets covered by `catalog.caps.markets ?? all`, calls `catalog.list(marketKey, port)` for each, maps rows with that market's clock, dedupes by `ticker` (first wins).

- [ ] **Step 1: Failing test** — two markets, each returns `[{ticker:'X'}]`; projected symbols has one `X` with the first market's clock; a ticker only in the second market still appears.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement** the loop + dedupe.
- [ ] **Step 4: Pass + commit** — `feat(invest): merge multi-market catalogs`.

### Task 3: CCXT symbol grammars + long-tail manifests

**Files:** modify `ccxt/src/shared/manifest.ts`; tests `manifest.spec.ts`.

**Interfaces:**
- `ccxtSymbolGrammar(market: string): SymbolGrammar` — `spot` → `!contains ':' && !contains '-'`; `linear-*`/`inverse-*` → `contains ':'`; future/option (if supported) → `contains '-'`; unknown throws.
- `ccxtLongTailManifests(infos: readonly CcxtExchangeInfo[]): { manifests: readonly VenueManifest[]; legacy: readonly CcxtExchangeInfo[] }` — for each info, `resolvedMarketTypes(info.marketTypes)`; if **every** type maps via `ccxtMarketDecl` and grammars are pairwise disjoint → manifest with those markets; otherwise the whole info goes to `legacy`.

- [ ] **Step 1: Failing test**

```ts
it('spot/perp/future 的语法互斥', () => {
  expect(ccxtSymbolGrammar('spot')('BTC/USDT')).toBe(true);
  expect(ccxtSymbolGrammar('spot')('BTC/USDT:USDT')).toBe(false);
  expect(ccxtSymbolGrammar('linear-usdt')('BTC/USDT:USDT')).toBe(true);
  expect(ccxtSymbolGrammar('linear-usdt')('BTC/USDT')).toBe(false);
});
it('全部市场可表达才迁；否则整条留在 legacy', () => {
  const okInfo = { id: 'gate', marketTypes: ['spot', 'linear-usdt'], hasFetchOHLCV: true };
  const badInfo = { id: 'weird', marketTypes: ['linear'], hasFetchOHLCV: true };
  const { manifests, legacy } = ccxtLongTailManifests([okInfo, badInfo] as never);
  expect(manifests.map((one) => one.id)).toEqual(['gate']);
  expect(legacy.map((one) => one.id)).toEqual(['weird']);
});
```

- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Pass + commit** — `feat(ccxt): build long-tail manifests for expressible markets`.

### Task 4: Index split for long-tail

**Files:** modify `ccxt/src/index.ts`, `tests/apply.spec.ts`.

- [ ] **Step 1: Failing test** — discovery returns `gate` (spot+linear-usdt) and `weird` (linear); after flush, `manifests` contains `gate`, `sources` contains `weird` only; curated unaffected.
- [ ] **Step 2: Run fail.**
- [ ] **Step 3: Implement** — on discovery: `const { manifests, legacy } = ccxtLongTailManifests(infos)`; `ctx.inspect` … no — call `ctx.effect(() => ctx.invest.provideVenues(manifests), 'ccxt:longtail')` if non-empty; `registerAll` only `legacy.map(toSourceRegistration)`; lake/executors/exchange unchanged (all infos).
- [ ] **Step 4: Pass + full ccxt tests + build; commit.**

### Task 5: Docs

- [ ] Update mvp3 §12.1: legacy projection now supports N markets with explicit loss rules; update M1 status (long-tail expressible subset migrated).
- [ ] Merge-plan addendum in `2026-11-10-mvp3-registration-seam.md`; HTML parse check; commit.

## Self-Review

**Spec coverage:** §05.1 markets → Tasks 1–2; §06.2 caps ⊆ markets already validated; §12.1 projection → Task 1; websocket §21.3 mapping → Task 3; migration boundary → Task 4.

**Review Focus tests:** ambiguity → Task 1; disjoint grammar → Task 3; clock → Task 1; merged catalog → Task 2; partial expressibility → Tasks 3/4.

**Type consistency:** `ccxtSymbolGrammar` returns `SymbolGrammar`; `ccxtLongTailManifests` returns `{manifests, legacy}` and Task 4 consumes exactly that; `projectSource` signature unchanged.

**Proportion:** five tasks; only the rules the tests cannot infer are spelled out.
