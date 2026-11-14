# dsh-invest provider protocol — the map

> Code is the truth. The prose docs (`docs/architecture/06`, `17`, `AGENTS.md` in places)
> describe an older service surface: they still name `ctx.investSources` /
> `investExecutors` / `investExchanges` / `investLakeVenues`, and one section says the
> plugin `apply` does not import providers. Those registries were deleted; registration
> is `ctx.invest.provideVenues(manifest)` (M5). When a doc and this page disagree, read
> [`runtime.ts`](../../../../packages/dsh-invest/src/host/invest/runtime.ts),
> [`manifest.ts`](../../../../packages/dsh-invest/src/shared/invest/manifest.ts) and
> [`project.ts`](../../../../packages/dsh-invest/src/host/invest/project.ts).

Scope: this is the **provider-side** protocol — package shape, manifest/facets,
registration/lifecycle, the bars data path, chart discovery and packaging. The
backtest engine, indicator engine, action/tool registry and watchlist data service
have their own contracts; §6 only names their registration surfaces so you know they
exist and which one is not yours.

## 1. Package model

A provider is **one package per upstream source** under `integrations/`. It is normally
**host-only**:

```
integrations/dsh-invest-provider-<slug>/
├─ package.json          name, exports, dsh.bundle.patch, files, peerDependencies
├─ cordis.patch.yml      one insert row; id === name === package name
├─ tsconfig.json         paths["dsh-invest"] → core src/index.ts; all core imports are `import type`
├─ tsconfig.tests.json   adds node types
├─ vitest.config.ts      environment: 'node'
├─ scripts/build.mjs     esbuild → lib/index.js + product self-checks
├─ scripts/verify-pack.mjs
├─ locale/{zh,en}.json   plugin-page metadata
├─ src/index.ts          host entry (name / inject / apply)
├─ src/shared/**         descriptor literals, manifest, wire vocabulary
├─ src/host/**           facets, URL builders, parsers, symbol grammar
└─ tests/**              vitest (node)
```

- `package.json` must **not** have a runtime `dependencies` entry. Core goes in
  `peerDependencies` with `workspace:` (plain semver installs a second core, which means
  two registries and "the plugin registered but nothing shows up"). `verify-pack` checks
  both.
- `exports["."]` points at `lib/index.js`. If you add a browser half, also export
  `"./client"` and add `dsh.client.platform = "web"` (see `dsh-invest-watchlist`).
- `files` must include `lib/index.js`, `cordis.patch.yml`, `locale/*.json`, README,
  CHANGELOG, LICENSE, THIRD-PARTY-NOTICES; it must not include `*.map`, `src`, `tests`
  or `scripts`.
- Add the package to the root `build:all` / `check:all` filter lists, to
  `apps/dsh-invest-workbench` **both** `dependencies` and `cordis.patch.yml`, and to
  `scripts/e2e.mjs` if you add a story. `pnpm-workspace.yaml` already globs
  `integrations/*`; the lockfile still needs `pnpm install`.

## 2. Host entry

```ts
import type { InvestHostCtx } from 'dsh-invest';       // type-only
import { acmeManifests } from './shared/manifest.ts';

export const name = 'dsh-invest-provider-acme';
export const inject = ['invest'];                      // static: ctx.invest must be there

export function apply(ctx: InvestHostCtx): void {
  // Registration is a transaction. `provideVenues` returns the disposer.
  ctx.effect(() => ctx.invest.provideVenues(acmeManifests()), 'acme:venues');
}
```

- `InvestHostCtx` is a narrow seam: `provideVenue`, `provideVenues`, `venues`, `sources`,
  `features`, `provideDetail` ([`runtime.ts:94`](../../../../packages/dsh-invest/src/host/invest/runtime.ts)).
  It deliberately has no `dispose` or `stats`.
- `provideVenues` validates and projects the **whole batch first**, then commits; one bad
  manifest leaves nothing behind. It returns a disposer that removes the whole batch.
- `provideVenue` returns a `VenueHandle`: call it to remove, or `.replace(manifest)` to
  swap atomically. Use `replace` only when **caps** change; for mutable runtime values
  (base URL, auth, "intraday enabled") read them inside the facet, not from the manifest.
- The manifest is **snapshotted** (display, markets, caps arrays) but facet functions are
  kept by reference. After registration, changing your own arrays does not update the
  projection; call `replace`.
- A venue-less detail provider (news/RSS) uses `ctx.invest.provideDetail(provider)` instead
  of a fake venue.
- Static `inject` is only for `invest` here. If a provider also needs an optional host
  service, use `ctx.inject([...], cb)` and re-check the shape; never block startup on it.

## 3. The manifest

`VenueManifest` ([`manifest.ts`](../../../../packages/dsh-invest/src/shared/invest/manifest.ts)) is
one identity + optional facets:

```ts
{
  id: 'acme',                                // core regex ^[a-z][a-z0-9_-]{0,31}$
  display: { zh: '…', en: '…' },             // both non-empty
  description: { zh: '…', en: '…' },         // optional
  assetClass: 'equity', marketType: 'stock',
  order: 16, dynamicScreen: false,
  markets: [{
    family: 'stock',
    display: { zh: '美股', en: 'US equities' },
    symbols: { matches: (s) => acmeSymbolOf(s) !== undefined },  // pure, no network
    clock: { timezone: 'America/New_York', sessions: [{ open: '09:30', close: '16:00' }], holidays: [...] },
  }],
  facets: { catalog, history, snapshot?, stream?, detail?, lake?, execution? },
}
```

| Facet | What it powers | Caps you must get right |
|---|---|---|
| `catalog` | symbol selector / `/router/catalog`, `/data/:venue/symbols` | `markets?` ⊆ declared markets |
| `history` | chart bars, watchlist quotes, backtest | `timeframes` (contract), `pageSize`, `adjust`, `notCoveredStatus?` |
| `snapshot` | 24h tickers, watchlist columns | `markets?` |
| `stream` | hub push instead of polling | `channels`, `timeframes?`, `markets?`, `connKey`, `unwatch`, `maxSymbolsPerConn?` |
| `detail` | news / profile / depth panel | `sections` must match implemented methods 1:1 |
| `lake` | historical backfill / read-through | `markets` (market keys), `kinds`, `weightPerMinute`, `calendars?`, `backfillOnly?` |
| `execution` | accounts, orders, positions | `modes`, `markets`, `methods`, `credential`, `create`/`createIn` |

Registration-time validation ([`validation.ts`](../../../../packages/dsh-invest/src/shared/invest/validation.ts))
rejects: bad id, non-bilingual/empty display, zero markets, duplicate market keys, unknown
facet names, no facets, `caps.markets` outside declared markets, empty/non-Vela-mappable
history timeframes, non-positive-integer `pageSize`, empty `adjust`, detail section/implementation
mismatch, lake V7 (readable market without `history`, unless `backfillOnly`), unknown stream
channels, empty `connKey`, empty execution modes/methods, and `perMarket` without `createIn`.
It does **not** check the semantics of your `fetch`; tests must.

### 3.1 One market per chart venue

The manifest can declare several markets, but the legacy `Venue` projection has **one**
`accepts` and **one** `timeframes` list. If a ticker matches more than one declared market,
`bars` returns `bad-args` rather than guessing. For chart-visible sources, use one venue
per market/family (the Binance package uses `binance`, `binancefutures`, `binancecoinm`).
Multiple markets in one manifest are for venues whose tickers are unambiguous (e.g. a
per-symbol-clock broker); test the ambiguity.

## 4. Projection: what the rest of the app sees

`projectSource` ([`project.ts`](../../../../packages/dsh-invest/src/host/invest/project.ts)) turns
each manifest into:

- a `SourceRegistration` (descriptor + `Venue`) for `/data/*`, HostFeed and `/router/*`;
- a `/sources` wire row with `venue.timeframes` (Vela spelling), `maxLimit` (= `pageSize`),
  `clock`, `capabilities` (`enumerate`, `stream`, `symbolInfo`), `displayName`, `icon`,
  `requiresApiKey`, `defaultInstrument`, `dynamicScreen`.

`/sources` is how the browser discovers a provider. A host-only provider needs no client
code: `chart-page` reads `/sources`, registers the venue, and creates a generic
`host-provider` that calls `/router/history` (regular) or `/data/:venue/bars` (legacy).

`capabilities.symbolInfo` is inferred: `catalog` exists **or** a venue/clockOf is present.
For a stock source, declare the clock; for a 24/7 source, a missing clock is fine.

## 5. The bars data path

```
Vela
  → host-provider.getBars(ticker, timeframe, {from,to,limit,session})
  → GET /dsh-invest/router/history?instrument=VENUE:TICKER&timeframe=1d&from&to&limit
      (or legacy /data/:venue/bars?ticker=&timeframe=D&from&to&limit)
  → router.history → directory.resolveHistory → feed.bars
  → shared-feed (lake / live / cache / single-flight / disk)
  → your manifest history.fetch(q, port)
  → egress port (proxy, timeout, meter, guard) → upstream
```

### 5.1 Window normalization (done by the core, before you)

- `limit` = `min(5000, venue.maxLimit, max(1, floor(limit)))`; default
  `min(300, venue.maxLimit)`.
- With no `to`: `to = end of the current bar` (`bucket(now) + barMs - 1`), so the forming
  bar is included.
- With no `from`: `from = to - limit * barMs`.
- Explicit `from`/`to` pass through; `from > to` → `bad-args`.
- By the time your facet runs, `from`/`to` are finite and inclusive; `limit` is already
  clamped to `pageSize`.

### 5.2 The page contract (P0)

1. Request upstream using `limit` (your upstream's honest cap).
2. Parse, sort ascending, dedupe by `eventTime` (keep the last occurrence).
3. Filter to `eventTime >= from && <= to`.
4. If more than `limit`, keep the **tail** (`slice(length - limit)`) — the bars nearest
   `to`, not the first bars of the window.

This is what makes progressive loading work: the chart starts with the newest page, then
asks for `to = oldest - 1`, page by page. Returning the first N of a wide window creates a
hole; returning the newest N again (ignoring `to`) makes the next page add nothing and the
chart stops at one page.

### 5.3 Empty is a page (P0)

- Upstream `[]` for a pre-listing / holiday / no-trading-day window is a **success**:
  return `{ bars: [] }`; the route answers 200 and the client stops cleanly.
- Do **not** throw, do **not** return `not-covered`, do **not** widen the window to "the
  latest N anyway" on a historical request.
- A shape-valid ticker that does not exist and a valid ticker with no data may both be
  `[]`; only turn it into an error when you have a reliable signal (404, an empty quote
  row, a metadata probe). If you cannot tell, an empty chart is better than a 502 that
  kills backfill (see `01-data-source.md`).
- The host does not clip fresh upstream bars to `[from,to]`; if you return out-of-window
  bars, they are served as-is. Filter.

### 5.4 Timestamps (P0)

- `Bar.eventTime` is epoch **milliseconds of the bar's open**.
- Daily = `00:00 UTC` of the trading date — for **all** markets, including US equities.
  This is the repo convention (core day bucketing and watchlist day alignment are UTC);
  the chart's display timezone is a separate concern. Do not switch daily bars to
  market-local midnight: it makes the chart one day off in the other direction and breaks
  "previous trading day" logic.
- Intraday = bar-open instant in the exchange's timezone, converted to epoch ms with the
  real DST rule (US: second Sunday in March / first Sunday in November). Never
  `Date.parse` a naive local string in the host process timezone.
- Weekly/monthly = the period start at `00:00 UTC` (Monday / the 1st), or the exact
  convention you document and test; keep it stable across requests.
- Reject `NaN`/empty fields by throwing; `0` is a real price/volume and must not be used
  as "missing".

### 5.5 Error mapping

If you implement `history.fetch` (SDK style), HTTP status never reaches the core; the core
catches what you throw and calls your `classifyError`:

| Condition | Return / throw |
|---|---|
| 429 | throw + `classifyError` → `'rate-limited'` |
| 404 / upstream says unknown symbol | throw + `classifyError` → `'not-covered'` |
| 5xx, timeout, network, parse error | throw + `classifyError` → `'upstream-error'` (or omit) |
| 200 + no bars in window | `{ bars: [] }` |

`notCoveredStatus` is only consulted on the `request`/`parse` path, so it does nothing for
a manifest `fetch`; map statuses inside your error. `classifyError` must return one of the
closed codes or `undefined`. Never let a 429 become a generic 502.

### 5.6 Sessions and clocks

- `q.session` defaults to `regular`. The core does not filter bars by session; if your
  upstream mixes pre/post bars, you filter using the same boundaries as `clock`.
- Declare `clock.extended` only if pre/post bars really exist. An unverified shading is
  worse than none.
- Holidays: feed clocks assume weekends are closed and list extra holidays; the lake's
  `MarketCalendar` needs weekends listed explicitly. Do not copy one list into the other
  without checking.
- `clock` also drives `getCalendar`, the session bands, and the "is the market open"
  status. A wrong clock makes a live chart look stale.

### 5.7 Latest-bar polling

Without a `stream` facet the chart polls `getBars({limit: 2})` every 3 s (only when the
page is visible). The core computes a 2-bar window ending at the current bar's end. Return
the forming bar if the upstream has it; return `[]` on a weekend. If you return only
closed bars, the last candle looks frozen.

### 5.8 Caching / lake interaction

The host owns memory LRU, single-flight, disk bars, lake read-through and the live
registry. Do not add a bar cache in the provider: it will ignore `asOf`, `from/to/limit`
and the stale flag. A token cache is fine if scoped to the token, not to bars. If you
declare `lake`, the lake reads/writes the same series; the timestamps and units must match
history exactly, or the merge duplicates/gaps.

## 6. Client surface (only if you need UI)

A data-source provider needs **no browser half**. The registration surfaces are:

| Half | Service | What it registers |
|---|---|---|
| host | `ctx.invest` | venue manifests (`provideVenue`/`provideVenues`), venue-less detail (`provideDetail`) |
| host | `ctx.investActions` | agent/CLI actions (`register(action)`) |
| host | `ctx.investWatchlists` | the watchlist data service (the watchlist plugin owns this; don't become a second owner) |
| client | `ctx.invest` | workbench windows/widgets/data views + `charts`/`chart`/`watchlist`/`features` |
| client | `ctx.invest.charts` | browser-direct chart providers and their timeframe table |
| client | `ctx.invest.chart` | 14 chart contribution kinds (panel/action/icon/…) |
| client | `ctx.invest.watchlist` | watchlist columns/row actions/detail tabs/panel views |
| client | `ctx.investIndicatorEngines` | script indicator engines |

If you do add a browser half:

| Surface | Use for |
|---|---|
| `ctx.invest.registerWindowType` / `registerWidget` / `registerDataView` | workbench windows/widgets/data views |
| `ctx.invest.charts.register` | browser-direct provider (rare; prefer host route) + timeframe table |
| `ctx.invest.chart.panel` / `action` / `icon` / `rank` / `state` / `chartType` / `nativeIndicator` / `layer` / `layout` / `legendAction` / `legendCallout` / `defaultEngine` / `attachment` / `keybinding` | chart contributions; all return disposers |
| `ctx.invest.watchlist` | watchlist columns/row actions/detail tabs, not data |

Rules: static `inject = ['slots']` only (shell core); everything else dynamic
`ctx.inject` + shape re-check; registrations inside `ctx.effect`; use `entrySeated` to
avoid double registration on HMR; `visible === false` must stop polling/animations; no
value import of core or Vela. See `03-chart-client.md`.

## 7. Other facets (short)

- **snapshot**: `read(port) → {tickers, asOf}`; `price` numeric, `changePct` percent
  (`1.5` = +1.5%), `quoteVolume` in quote currency. Host caches 60 s; do not fetch per
  symbol.
- **detail**: `caps.sections` ↔ methods; `accepts` pure; `news/profile/depth` return
  `DataResult` (not throw); `live` returns a `DetailLive` with stop, only while visible.
  `priority` lower wins when several providers accept.
- **stream**: `caps.connKey(spec)` non-empty for every channel × market; `unwatch`
  truthful; `connect(init)` returns a driver, the Hub owns lifecycle/reconnect. Without
  it, the chart polls.
- **execution**: `modes`, `markets`, `methods`, `credential` (field descriptions, not
  values); `create` or `createIn` per market. Unknown order status, reconciliation and
  "log before send" are hard requirements for live brokers; never log secrets; never
  place real orders in tests.
- **actions**: `ctx.investActions.register(action)` exposes an agent/CLI action. This is a
  separate surface from data providers; read `shared/actions.ts` if you need it.

## 8. Naming

| Thing | Rule |
|---|---|
| package | `dsh-invest-provider-<slug>` |
| venue / provider id | core: `^[a-z][a-z0-9_-]{0,31}$`; **chart-visible: use only `[a-z0-9]`** — Vela parses `VENUE:TICKER` with `[A-Za-z0-9_.]+`, so `-`/`_`/`.` in the provider segment break the symbol |
| chart symbol | `VENUE:TICKER` (bare, written back); legacy `VENUE.HOST:TICKER` is normalized on read; do not create a second provider key |
| market key | `marketKey(family, contract)` → `stock`, `linear-usdt`, `future-linear-usdt-20261231`, …; contract only for perp/future/option |
| ticker | the same spelling in `accepts`, catalog rows and upstream requests; trim; case-insensitive grammar; URL-encode when interpolating |
| patch row / loader name | both equal the package name; row `id` === `name` |
| display | bilingual and non-empty; `assetClass`/`marketType` drive the selector and icons |

## 9. Verification chain

| Layer | Command | Answers |
|---|---|---|
| package unit | `pnpm --filter dsh-invest-provider-<slug> run check:all` | build, typecheck, manifest/pack, facet tests |
| root chain | `pnpm run check:all` (it runs `build:all` first) | every package still builds together |
| real page | `DSH_E2E_PATH=e2e/providers/<story> pnpm run e2e` | catalog → click → bars → screenshot |
| release order | `pnpm run release:order` | who must be published first |

For a data source, the e2e must assert **more than HTTP 200**: parse the response and
assert `bars.length > 1` (or a first/last time span). The current provider helper only
asserts 200; that is exactly how a one-candle regression passes CI. Add the count
assertion in the story or the helper when you touch it.

## 10. Do not copy these stale names

- `ctx.investSources`, `ctx.investExecutors`, `ctx.investExchanges`,
  `ctx.investLakeVenues` — deleted; use manifest facets.
- `ctx.invest.register*` (host) — deleted; use `provideVenues`.
- `investLakeVenues` / `lake.register` in old comments — lake is `manifest.facets.lake`.
- The "apply 目前不 import host/providers" paragraph in `AGENTS.md` — historical; the
  current `src/index.ts` wires the manifest runtime, HostFeed, Router and lake.
- `docs/architecture/17` §5.1's "provider 还没有接进 apply" — historical; check
  `packages/dsh-invest/src/index.ts` for the current wiring.
