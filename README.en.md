<p align="center"><a href="./README.md">简体中文</a> | English</p>

<p align="center">
  <img src="./assets/readme/hero.png" width="100%"
       alt="dsh-invest (大烧货投资): on the left the project name, its Chinese name and a one-line pitch; on the right a real screenshot of the DSH right sidebar — BTC/USDT 1h with BB, BOP and MACD studies">
</p>

<p align="center">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://www.npmjs.com/package/dsh-invest"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest?label=npm&color=4d6bfe"></a>
  <a href="./packages/dsh-invest/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-4d6bfe.svg"></a>
</p>

<p align="center"><strong>Let DeepSeek Harness create wealth.</strong></p>

**dsh-invest (大烧货投资)** is a plugin for [DSH (DeepSeek Harness)](https://github.com/deepseek-ai/deepseek-harness): **charting, research and trading**, all inside the right sidebar.

It is a complete trading desk for individual traders — data stays local, you bring your own model, plugins are optional, and charts and strategies are plain files you can back up, share or move at any time.

We hope 大烧货投资 helps you keep iterating on your own trading strategy, so every trade is a little smarter and a little faster.

> 🛡️ Data storage, strategy execution and trading safety are designed and guarded on purpose. Memory and performance are tuned continuously so a strategy can keep running for a long time — in the background, without getting in the way of your games.

> ⚠️ Quotes, charts, accounts and trading are wired to real data and real APIs. This is not investment advice.

## 📈 Charting: indicators, drawings, many charts

- **Indicators**: one Pine script and it is on the chart. The BB / BOP / MACD in the screenshot above came from exactly that — ask the agent, and it calls `chart.apply_script` to mount them.
- **Lines, channels, patterns and notes**: trend lines, Fibonacci levels, rectangles and text labels are drawn with the chart tools and stored under `drawings` in `chart.json` — backup and migration are just file copies, and anything a script draws renders alongside the indicators.
- **Many charts**: one `chart.json` per chart, as many as you like; import a `chart.json` someone shared with you, closing a tab keeps the file, and deleting it lands in the trash.

## 🔎 Research: from one sentence to a group of symbols

<p align="center">
  <img src="./assets/readme/watchlist.png" width="640"
       alt="Watchlist: five rows for BTC / ETH / SOL / BNB / XRP with last price, 24h turnover, change and a mini sparkline">
</p>

- **Screening in one sentence**: describe the condition ("top 20 by 24h turnover, up more than 2%"), and the watchlist asks the model you configured to pick from the real universe, then drops the result straight into a group.
- **Dynamic groups**: a group can refresh on a schedule — the model runs again, the list changes with the market, and you never maintain it by hand.
- **Plain groups still work**: add manually, batch-select, sort from the header, hide columns, open a row for overview and intraday; ten thousand rows still render fast.

## ⚡ Trading: from one sentence to a fill

**Auto-trading in one sentence.** Open a new session and say "trade for me". It asks for whatever configuration is missing, then creates the account, the strategy, the Executor Session and the first order in one go — settings, the strategy wizard and the order drawer are all untouched by you.

**It proposes, you approve.** With the risk mode set to `human-approval`, an order stops in the pending queue first — the "approve" click is always yours. Set it to `full-access` and it executes on its own — you can still cut in, interrupt or cancel at any point.

<p align="center">
  <img src="./assets/readme/approval-strip.png" width="320"
       alt="An Executor Session page's approval card (waiting for approval: buy 0.001 BTC/USDT @ 10000, approve / reject), with the same order marked 'awaiting approval' in the log below">
</p>

**Every executor session is kept.** An Executor Session is a directory under `sessions/<slug>/`: checkpoint, fills and the result report all live there, ready to inspect, back up or re-run. Backtest replays history, paper trades live quotes against a virtual ledger, live hits a real exchange — one strategy, one contract, the only difference is matching and bookkeeping.

<p align="center">
  <img src="./assets/readme/strategy.png" width="100%"
       alt="Strategy page: two paper Executor Sessions of the BTC momentum strategy (interrupted, stopped) with status, P&L of +$17.42 and +$23.89, order and fill counts; below it the strategy.md body and the hard limits in About">
</p>

**Watching.** Add a price trigger to an Executor Session (crossing a level, a percentage move) and it wakes up on time — the page does not need to be open.

**You can also click it yourself.** Create an account in settings → build a strategy with the wizard → use the order drawer; it is the same set of actions.

<p align="center">
  <img src="./assets/readme/order-ticket.png" width="240"
       alt="Order panel: BTC/USDT spot, buy/sell, limit, market and conditional orders, available balance, price and quantity inputs, slider, TP/SL, GTC, plus liquidation price, margin and max-open figures">
</p>

## 🧩 Feature list

| Capability | How you use it |
|---|---|
| Financial charts | Candles, Pine indicators, multiple charts and layouts; one `chart.json` per chart |
| Watchlist | Live price / turnover / sparkline / details; batch add, sorting, columns, 10k rows |
| Charting in one sentence | Say it, and the indicator script is written and mounted for you |
| Screening in one sentence | Describe a condition → dynamic group → refresh on a schedule |
| Auto-trading in one sentence | Account / strategy / Executor Session / order, all driven by `invest_action` |
| Human-in-the-loop | Strategy attached to the session; it proposes, you approve; the `kill switch` stops an Executor Session at any time |
| Backtest | The same strategy over history, results written to `result.json`; external backtest engines can be registered |
| Watching | Price / percentage triggers wake the Executor Session |
| Multi-market · multi-account · multi-strategy | They coexist in one workspace; an Executor Session binds several markets and accounts |
| Third-party data sources / exchanges / executors | Seven registries; Tencent A-shares ships as a working example |

## 🔌 Integrations

The goal is **every market**. Split by asset class below; for each venue we answer three separate questions — **data**
(quotes are readable), **account** (you can connect, see balances and positions) and **trading** (you can place orders).
`✅ shipped` · `◻ planned` · `— not applicable`.

### 🪙 Crypto

| Venue | Instrument | Data | Account | Trading |
| :--- | :--- | :-: | :-: | :-: |
| Binance spot | Spot | ✅ | ✅ | ✅ |
| Binance futures | Perpetual | ✅ | ✅ | ✅ |
| Binance Testnet | Testnet | ✅ | ✅ | ✅ |
| Coinbase | Spot | ✅ | ◻ | ◻ |
| OKX | Spot / perpetual | ◻ | ◻ | ◻ |
| Bybit | Spot / perpetual | ◻ | ◻ | ◻ |
| Kraken | Spot | ◻ | ◻ | ◻ |
| Deribit | Options / perpetual | ◻ | ◻ | ◻ |
| AX Exchange | Derivatives | ◻ | ◻ | ◻ |
| Hyperliquid | Perpetual | ✅ | ◻ | ◻ |
| dYdX | Perpetual | ◻ | ◻ | ◻ |
| Derive | Options | ◻ | ◻ | ◻ |
| Lighter | Perpetual | ◻ | ◻ | ◻ |

### 🇨🇳 A-shares

| Venue | Data | Account | Trading |
| :--- | :-: | :-: | :-: |
| Tencent (A-shares / indices) | ✅ | ◻ | ◻ |
| Eastmoney (SH/SZ ETFs and stocks) | ✅ | ◻ | ◻ |
| THS (rankings / northbound / limit-up) | ✅ | ◻ | ◻ |
| [TuShare](https://tushare.pro) (SH / SZ / BJ) | ✅ | ◻ | ◻ |
| SSE (official ETF directory) | ✅ | ◻ | ◻ |
| SZSE (official ETF directory) | ✅ | ◻ | ◻ |
| CSI / CNI (index constituents and valuation) | ✅ | — | — |
| Sina (A-share / global index snapshots) | ✅ | — | — |
| AkShare | ◻ | ◻ | ◻ |

### 🇭🇰 Hong Kong

| Venue | Data | Account | Trading |
| :--- | :-: | :-: | :-: |
| Longbridge | ✅ | ✅ | ✅ |
| Infoway | ✅ | ◻ | ◻ |
| Eastmoney | ◻ | ◻ | ◻ |
| Futu | ◻ | ◻ | ◻ |
| Tiger Brokers | ◻ | ◻ | ◻ |
| AkShare | ◻ | ◻ | ◻ |

### 🇺🇸 US

| Venue | Data | Account | Trading |
| :--- | :-: | :-: | :-: |
| FMP (EOD) | ✅ | — | — |
| Longbridge | ✅ | ✅ | ✅ |
| Infoway | ✅ | ◻ | ◻ |
| Polygon | ◻ | — | — |
| Yahoo Finance | ◻ | — | — |
| Finnhub | ◻ | — | — |
| Alpaca | ◻ | ◻ | ◻ |
| AkShare | ◻ | ◻ | ◻ |

### 🏦 Multi-market brokers

| Venue | Coverage | Data | Account | Trading |
| :--- | :--- | :-: | :-: | :-: |
| Longbridge | HK / US | ✅ | ✅ | ✅ |
| Infoway | US / HK / CN / JP / IN / KR / TW / crypto / FX | ✅ | ◻ | ◻ |
| Interactive Brokers | A-shares / HK / US / futures | ◻ | ◻ | ◻ |

### 📊 Futures · options · FX · bonds · indices

| Instrument | Venue | Data | Account | Trading |
| :--- | :--- | :-: | :-: | :-: |
| Commodity / index futures | TBD | ◻ | ◻ | ◻ |
| Options | TBD | ◻ | ◻ | ◻ |
| FX | TBD | ◻ | ◻ | ◻ |
| Bonds | TBD | ◻ | ◻ | ◻ |
| Indices / ETFs / funds | TBD | ◻ | ◻ | ◻ |

`TBD` = no venue chosen yet.

### 🎯 Prediction markets · sports betting

| Venue | Instrument | Data | Account | Trading |
| :--- | :--- | :-: | :-: | :-: |
| Polymarket | Prediction market | ✅ | ◻ | ◻ |
| Kalshi | Prediction market | ◻ | ◻ | ◻ |
| Betfair | Sports betting | ◻ | ◻ | ◻ |

### 🛰️ Market-data services

| Venue | Coverage | Data | Account | Trading |
| :--- | :--- | :-: | :-: | :-: |
| Lixinger | Index/company valuation, constituents, financials, filings, fund NAV | ✅ | — | — |
| CNINFO | A-share filings | ✅ | — | — |
| CoinDesk | Crypto news | ✅ | — | — |
| The Block | Crypto news | ✅ | — | — |
| CoinGecko | Coin profiles | ✅ | — | — |
| Viben | Community sign-in (GitHub / Google / email) and following / recommendations / hot list home tabs (own routes; no invest data surface) | ◻ | — | — |
| Databento | US equities / futures | ◻ | — | — |
| Tardis | Crypto | ◻ | — | — |
| CoinAPI | Crypto | ◻ | — | — |
| FinFeed | Multi-market | ◻ | — | — |
| Blockchain | DeFi | ◻ | — | — |

Engines and rules that already work (they live on the same registries):

| Component | Status | Source |
| :--- | :--- | :--- |
| Executors | `paper` simulated ledger; `testnet` / `live` derived from exchange adapters | built in |
| Indicator engine | Pine scripts | [`dsh-invest-pine`](./packages/dsh-invest-pine) |
| Backtest engine | deterministic engine in the core; standalone `dsh-invest-backtest` plugin planned | built in |
| Risk rules | `full-access` / `human-approval`; plugins can register more | built in |
| Watchlist view | main table, groups and dynamic groups | [`dsh-invest-watchlist`](./packages/dsh-invest-watchlist) |
| Assets view | account/strategy portfolios: equity, cash, exposure, P&L and reconciliation | [`dsh-invest-asset`](./packages/dsh-invest-asset) |

**Venue** is the exchange, broker or data vendor; **instrument** is the `AssetClass`
(`crypto` / `equity` / `future` / `option` / `fx` / `bond` / `index` / `etf` / `fund`), which decides the normalisation rules
(adjustments, settlement, price limits, contract multipliers) — that is why it is a closed enum, not free text.
Tencent A-shares comes from [`dsh-invest-provider-tencent-finance`](./integrations/dsh-invest-provider-tencent-finance); Longbridge HK/US quotes, account and trading from [`dsh-invest-provider-longbridge`](./integrations/dsh-invest-provider-longbridge). Every provider is its own package under [`integrations/`](./integrations) — the full list (20 packages) is in the Chinese README's [「整合包支持的数据源和交易所」](./README.md#整合包支持的数据源和交易所); the provider segment of a chart symbol
such as `BINANCE:BTCUSDT` comes from the venue id (from the Binance plugin: `binance` / `binancefutures` / `binance-testnet`; from the CCXT plugin: `coinbase` / `hyperliquid` / `okx` / `bybit` / `kraken`; `tencent` for A-shares). The core ships no exchange implementation of its own.

## 📦 Install

```bash
# the npm package name is the unscoped dsh-invest
dsh plugin --profile web add dsh-invest

# local development: install the package directory, not the repo root
# (the root has no dsh metadata)
dsh plugin --profile web add /path/to/dsh-invest/packages/dsh-invest
```

After installing, **restart DSH and hard-reload the page** (the Node half is not reloaded by a page refresh). An `invest` tab shows up in the right sidebar. Data sources, proxies, accounts and preferences are all configured in the UI — no hand-editing files.

> 🖥️ **DSH Desktop**: the `desktop` profile is owned exclusively by the Electron app and cannot be changed from the CLI. Use the app's **Plugins** page → add plugin → enter `dsh-invest` or the absolute path of this **package directory**.

Exchange integrations are application plugins: Binance (market data / executors / exchange adapter) comes from `dsh-invest-provider-binance`. Tencent A-shares, Longbridge HK/US quotes and trading, Pine indicators, the watchlist table and the assets page live in the other packages (`dsh-invest-provider-binance`, `dsh-invest-provider-ccxt`, `dsh-invest-provider-tencent-finance`, `dsh-invest-provider-longbridge`, `dsh-invest-pine`, `dsh-invest-watchlist`, `dsh-invest-asset`) — install them into the same profile.

**Requires DSH ≥ 0.2.0-rc.2.** On older versions this plugin **fails to load silently** (the host skips the whole bundle with no hint in the UI) — rationale and residual risk in [COMPATIBILITY.md](./COMPATIBILITY.md) §1.

## 🗂️ Where your data lives

Investment data lives only in **plain files**: no host storage domain — the files on disk are the
authority, and the market cache is just derived data you can delete. Backup, migration and deletion are
just file operations.
(Window layout and chart favorites are local preferences kept in the browser's `localStorage`:
losing them only resets a default, never loses data.)

**Per workspace, inside the project directory:**

```text
<your project>/                   ← a workspace (Workspace in DSH)
└─ .dsh/                          ← DSH's workspace directory (the host uses it too: skills/ etc.)
   ├─ skills/                     ← project-level skills (read by DSH; we never write)
   └─ invest/                     ← ★ this plugin's data directory, travels with the project
      ├─ settings.json            ← data source / proxy / executor preferences
      ├─ accounts.json            ← accounts (configuration only, no secrets)
      ├─ strategies.json          ← strategy index
      ├─ allocations.json         ← position attribution (one position split across strategies)
      ├─ strategies/<slug>/       ← one directory per strategy
      │  ├─ strategy.md           ← human-readable strategy notes
      │  ├─ signal.pine           ← signal script (Pine)
      │  ├─ signal.json           ← signal script (JSON)
      │  └─ sessions/<slug>/      ← one directory per Executor Session; everything this Executor Session owns lives here
      │     ├─ checkpoint.json    ← checkpoint + current state (paper cash/positions/value)
      │     ├─ result.json        ← ending equity and summary
      │     ├─ events.jsonl       ← event log (append-only)
      │     ├─ audit.jsonl        ← this Executor Session's audit trail (append-only)
      │     ├─ transaction.csv    ← fills
      │     ├─ position.csv       ← positions
      │     ├─ protective-orders.json  ← take-profit / stop-loss
      │     ├─ approvals.json     ← orders waiting for your approval
      │     └─ session.log
      ├─ charts/                  ← one directory per chart
      │  ├─ index.json            ← open tabs and the active one
      │  └─ <slug>/chart.json     ← chart document (next to chart.json.bak)
      ├─ watchlist.json           ← this workspace's watchlist (next to .bak)
      ├─ audit.jsonl              ← workspace-level audit (accounts/strategies/secrets; Executor Session audits live in the Executor Session directories above)
      ├─ cache/                   ← on-disk market cache (delete freely; refetched upstream)
      │  ├─ <source>/<SYMBOL>/<SYMBOL>_<tf>.parquet
      │  ├─ <source>/<SYMBOL>/<SYMBOL>_info.json
      │  └─ symbols/              ← instrument catalog cache
      ├─ screenshots/             ← screenshots (delete freely)
      ├─ client.log               ← client diagnostics
      └─ lake/                    ← market lake: only used when this directory already exists
         ├─ _meta/                ← instrument index / subscriptions / schemas
         ├─ _cache/lake.sqlite    ← hot query cache (rebuildable)
         └─ <venue>/<market>/<symbol>/<kind>/<tf>/
            ├─ instrument.json
            ├─ tail.jsonl         ← hot tail
            └─ part-*.parquet        ← compacted data parts
```

**An Executor Session's state travels with the Executor Session.** Paper's **current** cash/positions/value live in
`checkpoint.json`; order and position **history** live in `transaction.csv` /
`position.csv`. Protective orders, pending approvals and the audit trail also stay under
`sessions/<slug>/`, not at the workspace root. A paper account belongs to its Executor Session: one
account per Executor Session, created with the Executor Session, so cash/positions never leak across Executor Sessions. There is no
`paper.json` and no `portfolios.json` at all — a portfolio is the **derived view**
returned by `GET /trading/portfolios`, with no file and no CRUD. `audit.jsonl` has two
levels for the same reason: account/strategy/secret events (which belong to no Executor Session) stay
at the workspace root, while an Executor Session's events live in that Executor Session's directory; the inbox
merges both when it reads.

**Shared across workspaces, under your home directory:**

```text
~/.dsh/                           ← the DSH home ($DSH_HOME can move it; owned by the host)
├─ sessions/                      ← session logs
├─ profiles/                      ← installed profiles
├─ skills/                        ← global skills
├─ storages/                      ← the host's storage domain (unused by this plugin)
├─ cache/                         ← host cache
└─ invest/
   ├─ lake/                       ← ★ default location of the market lake (shared across projects)
   │  └─ …                        ← same layout as .dsh/invest/lake above
   └─ logs/                       ← ★ diagnostic logs (safe to delete)
      ├─ host-<pid>.jsonl        ← process log (redacted, 8 MiB rotation)
      └─ telemetry-<pid>.jsonl   ← structured events (local by default)

~/.dsh/invest/                    ← ★ data shared across workspaces
├─ watchlist.json                 ← the global watchlist
└─ settings.json                  ← settings used to fetch quotes for it (optional)
```

**How the two namespaces split up:**

- **`.dsh/` belongs to the host**: `.dsh/skills/` in a project, `sessions/` and `profiles/` under the home
  are all DSH's. We only occupy the `.dsh/invest/` level inside a workspace — same directory, separate owners.
- **`.dsh/invest/` belongs to this plugin**: one per workspace, one under the home
  (`$DSH_HOME/invest/`, `~/.dsh/invest/` by default), same name. The workspace copy travels with the project
  (delete the project = delete the data; copy it = migrate); the home copy only holds things shared across
  workspaces (the watchlist and the settings used to fetch its quotes). Because it lives inside `.dsh/`,
  deleting all of `.dsh/` deletes the investment data too — delete only the host's pieces if that is what
  you mean (the lake is rebuildable anyway).
- **A workspace lake is used only when `.dsh/invest/lake` already exists** — "market data travels with the
  project" is something you opt into by creating that directory; we never create it just to open a file
  read-only, and the default always falls back to `$DSH_HOME/invest/lake/`.

**Three write rules:**

- **Atomic writes**: losing power halfway never leaves half a file, and a corrupt main file is
  **never overwritten** — it falls back to `.bak` and waits for you to fix it. `chart.json` and
  `watchlist.json` keep a backup chain; a corrupt `settings.json` simply falls back to defaults.
- **Secrets live only in the official DSH credential store** (default `~/.dsh/.credentials.yaml`, `0600`), and
  the API **never returns them**. Each provider writes into its own credential store when a connection/account is
  created, and environment variables / `.env` are defaults only; the Providers settings page (and the agent's
  `provider.configure`) can override them. Backing up the workspace never carries secrets — they were never there.
- These endpoints listen on **loopback only**; anything off-machine gets a `403`.

## 🩺 Diagnostics and telemetry

When something goes wrong, start with `GET /dsh-invest/telemetry` (recent logs/events and
counters) and `/health.observability` (whether capture is on, and where it writes). Both are
loopback routes.

```bash
curl 'http://127.0.0.1:<port>/dsh-invest/telemetry?limit=200' | jq .counters
curl http://127.0.0.1:<port>/dsh-invest/health | jq .observability
```

- Logs go through the host's `ctx.logger` (falling back to `console` when that service is
  absent). Secret-looking keys, `Bearer` headers, and URL query secrets are redacted; request
  bodies, response bodies, and credential values are never recorded.
- Host logs/events land in `~/.dsh/invest/logs/`; browser `warn`/`error` records land in the
  workspace's `.dsh/invest/client.log`. Both are disposable diagnostics, not recovery state.
- Three deployment switches (in `cordis.yml`, not UI settings): `logLevel` (default `info`),
  `telemetry` (default `local`; only `otlp` leaves the machine), and `otlpEndpoint`. OTLP is off
  by default and degrades to local when the host has no `ctx.otel`.
- Structured events carry low-cardinality facts only (action, venue, duration, bytes) — never
  instrument codes, account ids, or amounts. Trading facts remain in `session.log` /
  `events.jsonl` / `audit.jsonl`.

## 🏗️ Architecture: a small core, everything else registers in

<p align="center">
  <img src="./assets/readme/layers.svg" width="100%"
       alt="Layer diagram: the DSH host provides the right sidebar and invest_action; the dsh-invest core splits into a host half and a client half; three sub-plugins attach through the ctx.invest service surface">
</p>

The core does two things: **data plumbing** (host half: routes, quotes, storage, the order gate, executors) and **window management** (client half: windows, charts, the workbench). Everything else is a plugin hanging off a registry:

| Registry | What it carries | Working example |
|---|---|---|
| `ctx.invest.provideVenue(s)` | One manifest (the seven optional facets: catalog / history / snapshot / stream / lake / execution / detail). Pure news/coin-profile sources use a detail-only manifest (`markets: []`). | Tencent A-shares (`dsh-invest-provider-tencent-finance`), FMP US equities (`dsh-invest-provider-fmp`), Binance, CCXT, Longbridge; CoinDesk / The Block / CoinGecko / Eastmoney |
| `investRiskRules` | Risk rules | `full-access` / `human-approval` / custom rules from a DSH plugin |
| `investIndicatorEngines` | Indicator engines | Pine (`dsh-invest-pine`) |
| `investBacktestEngines` | Backtest engines | the deterministic engine built into the core |
| `investWatchlists` | Watchlist views | the main watchlist table (`dsh-invest-watchlist`) |

Exchange adapters, executors and lake drivers are no longer separate registries: they are the manifest's `execution.adapter`, `execution` and `lake` facets, registered once per venue. An account is not a separate kind of thing — it is "executor × exchange": connecting an exchange derives a read-only account card and a data-source card at the same time. The provider itself writes the secret into the official DSH credential store (default `~/.dsh/.credentials.yaml`, `0600`); the core never stores exchange keys, and the environment is only a default.

Multi-market, multi-instrument, multi-account and multi-strategy are not seven switches — they are a few directories on the same workspace files: `accounts.json`, `strategies/<slug>/`, `charts/<slug>/`, `watchlist.json`. Dynamic groups are not a built-in rules engine either — they call the model you configured and re-run on schedule.

These packages live in this repository:

| Package | Role | License |
|---|---|---|
| [`dsh-invest`](./packages/dsh-invest) | Core: routing / quotes / storage / order gate / executors + window manager / charts / workbench | MIT |
| [`dsh-invest-watchlist`](./packages/dsh-invest-watchlist) | Main watchlist table, groups and dynamic groups | MIT |
| [`dsh-invest-asset`](./packages/dsh-invest-asset) | Assets page: account/strategy portfolios, exposure, P&L and reconciliation | MIT |
| [`dsh-invest-pine`](./packages/dsh-invest-pine) | Pine script engine, shipped separately | AGPL-3.0-only |
| [`dsh-invest-provider-binance`](./integrations/dsh-invest-provider-binance) | Binance market data / executors / exchange adapter / lake driver / chart provider | MIT |
| [`dsh-invest-provider-ccxt`](./integrations/dsh-invest-provider-ccxt) | All CCXT exchanges (5 curated + runtime discovery) public candles | MIT |
| [`dsh-invest-provider-tencent-finance`](./integrations/dsh-invest-provider-tencent-finance) | Tencent A-shares / index candles | MIT |
| [`dsh-invest-provider-fmp`](./integrations/dsh-invest-provider-fmp) | FMP US-equity EOD candles (API key required; weekly/monthly aggregated) | MIT |
| [`dsh-invest-provider-longbridge`](./integrations/dsh-invest-provider-longbridge) | Longbridge HK/US market data, account and trading executor | MIT |

## ❓ FAQ

<details>
<summary>1. How is it different from another charting app?</summary>
It is a plugin inside DSH, not yet another standalone app — so the agent lives in the same interface: it sees what you see,
it can click what you can click, and you both edit the same workspace files.
</details>

<details>
<summary>2. Can I use it without a model?</summary>
Yes. Creating accounts, building strategies, drawing charts and placing orders are ordinary UI work; only "screening in one sentence" and "auto-trading in one sentence" call a model.
</details>

<details>
<summary>3. Can it move my money?</summary>
Paper needs no account: when creating an Executor Session, pick a paper executor and starting cash, and the host creates a paper account for that Executor Session only (a virtual ledger, hidden from the account page). Live trading requires you to connect an exchange key in settings; with the risk mode set to `human-approval`, every order waits for your "approve", on top of per-order / per-day / allowlist hard limits.
</details>

<details>
<summary>4. Where are the secrets stored?</summary>
In the official DSH credential store (default `~/.dsh/.credentials.yaml`, mode `0600`), and the API never returns it.
The provider (Binance / CCXT / Longbridge …) decides where and how to write it; environment variables are defaults only and can be overridden in Settings → Providers.
It is still a local file rather than the system keychain — anyone who can read your user directory can read it.
</details>

<details>
<summary>5. Can data be lost? Can I migrate?</summary>
A failed write cannot corrupt it: writes are atomic, and a main file that fails to parse falls back to the previous backup instead of being overwritten. Migrating is copying the whole `.dsh/invest/` directory. Upgrading from the old layout (`.dsh-invest/`) is a one-shot script: `node packages/dsh-invest/scripts/migrate-invest-dir.mjs <workspace...> --home --write` (prints the plan by default; same-named files on both sides are both kept).
</details>

<details>
<summary>6. Which markets are supported?</summary>
Binance (spot / futures / executors / exchange adapter / lake driver) lives in `dsh-invest-provider-binance`; CCXT-backed exchanges in `dsh-invest-provider-ccxt`; Tencent A-shares / indices in `dsh-invest-provider-tencent-finance`; Longbridge HK/US quotes, account and trading in `dsh-invest-provider-longbridge`. The core is a microkernel: adding a market means registering a data source (or executor / adapter / lake driver) with the registry, not editing the core.
</details>

## 🛠️ Development

```bash
pnpm install
pnpm run build:all      # four packages + five prebuild self-checks
pnpm run check:all      # build:all → core check:all → each sub-package
pnpm run dev:watch      # watch both halves, and say whether to restart dsh or reload the page
pnpm run dev:web        # restart dsh web (kills the old instance), print the tokenised URL
pnpm run dev:register   # register packages/dsh-invest into a profile (not the repo root)
pnpm run e2e            # Playwright end-to-end
```

## 🤝 Contributing

- Wrong behaviour, or a capability you want: [open an issue](https://github.com/LinXueyuanStdio/dsh-invest/issues/new/choose) — there are templates for bugs and features.
- Changing code: read [CONTRIBUTING.md](./CONTRIBUTING.md) first (environment, three easy-to-get-wrong conventions, gates and exit codes), then [AGENTS.md](./AGENTS.md).
- Security issues: use the [private advisory](https://github.com/LinXueyuanStdio/dsh-invest/security/advisories/new), not a public issue.

## 🙏 Credits

- Charts and indicators: `@luxalgo/vela` (Apache-2.0) and `PineTS` (bundled inside `dsh-invest-pine`).
- Quote cache: `hyparquet`.

## ⚖️ License

The core `dsh-invest` is MIT; `dsh-invest-pine` is AGPL-3.0-only — the two ship **separately**, under different licenses.

- **The MIT core never bundles AGPL code.** Core artifact = MIT sources + Apache-2.0 `@luxalgo/vela` + its MIT dependencies; see [`THIRD-PARTY-NOTICES.md`](./packages/dsh-invest/THIRD-PARTY-NOTICES.md) for the itemised list.
- **AGPL travels only with pine.** `dsh-invest-pine` bundles the equally AGPL `pinets` and `@luxalgo/vela-pinets`; see [`THIRD-PARTY-NOTICES.md`](./packages/dsh-invest-pine/THIRD-PARTY-NOTICES.md).
- **The two packages only meet at the service surface.** pine registers engines through `investIndicatorEngines`; the core never imports it, and pine only `import type`s the core's contract types. A profile without pine works exactly as well, minus Pine indicators.

<p align="center">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest"><strong>⭐ If it helps the way you chart or trade, a star is the best nudge you can give.</strong></a>
</p>
