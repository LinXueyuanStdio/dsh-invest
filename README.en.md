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

<p align="center"><strong>One line, DeepSeek Harness scales returns.</strong></p>

**dsh-invest (大烧货投资)** is an investing plugin for [DSH (DeepSeek Harness)](https://github.com/deepseek-ai/deepseek-harness).

Built for individual traders:
1. **Freedom**: data stays local, you pick the model, plugins are optional.
2. **Openness**: watchlists, charts and strategies are shareable files, ready to back up or migrate at any time.
3. **Transparency**: strategy execution and model calls are traceable, and every action is recorded.
4. **Pluggable**: data sources, exchanges, executors and UI components all extend through plugins — install on demand and combine freely.

For the AI era we put one idea first — the "one line" principle:
- One line, and DSH screens, charts, analyses and reviews on its own, for a **wish-and-trade-together** experience.
- One line, and DSH watches the tape, tracks the market and runs your strategy around the clock — **capital never sleeps**.
- One line, and DSH iterates your trading strategy until it **earns more than the tokens cost**, closing a value-positive RSI loop.

We hope 大烧货投资 helps you keep iterating on your own trading strategy, so every trade is a little smarter and a little more efficient.

> 🛡️ Data storage, strategy execution and trading safety are designed and guarded on purpose. Memory and performance are tuned continuously so a strategy can keep running for a long time — in the background, without getting in the way of your games.

> ⚠️ Quotes, charts, accounts and trading are wired to real data and real APIs. This does not constitute investment advice.

## 📈 Charting: indicators, drawings, many charts

<p align="center">
  <img src="./assets/readme/chart.png" width="640"
       alt="A candlestick chart with BB, BOP and MACD indicators">
</p>

- **Indicators**: one Pine script and it is on the chart. The BB / BOP / MACD in the screenshot above came from exactly that — ask the agent, and it calls `chart.apply_script` to mount them.
- **Lines, channels, patterns and notes**: trend lines, Fibonacci levels, rectangles and text labels are drawn with the chart tools and stored under `drawings` in `chart.json` — backup and migration are just file copies, and anything a script draws renders alongside the indicators.
- **Many charts**: one `chart.json` per chart, as many as you like; import a `chart.json` someone shared with you, closing a tab keeps the file, and deleting it lands in the trash.

## 🔎 Research: from one line to a group of symbols

<p align="center">
  <img src="./assets/readme/watchlist.png" width="640"
       alt="Watchlist: five rows for BTC / ETH / SOL / BNB / XRP with last price, 24h turnover, change and a mini sparkline">
</p>

- **Screening in one line**: describe the condition ("top 20 by 24h turnover, up more than 2%"), and the watchlist asks the model you configured to pick from the real universe, then drops the result straight into a group.
- **Dynamic groups**: a group can refresh on a schedule — the model runs again, the list changes with the market, and you never maintain it by hand.
- **Plain groups still work**: add manually, batch-select, sort from the header, hide columns, open a row for overview and intraday; ten thousand rows still render fast.

## ⚡ Trading: from one line to a fill

**Auto-trading in one line.** Open a new session and say "trade for me". It asks for whatever configuration is missing, then creates the account, the strategy, the Executor Session and the first order in one go — you never touch settings, the strategy wizard or the order drawer.

**It proposes, you approve.** With the risk mode set to `human-approval`, an order stops in the pending queue first — the "approve" click is always yours. Set it to `full-access` and it executes on its own — you can still cut in, interrupt or cancel at any point.

<p align="center">
  <img src="./assets/readme/approval-strip.png" width="320"
       alt="An Executor Session page's approval card (waiting for approval: buy 0.001 BTC/USDT @ 10000, approve / reject), with the same order marked 'awaiting approval' in the log below">
</p>

**Every run is kept.** An Executor Session is a directory under `sessions/<slug>/`: checkpoint, fills and the result report all live there, ready to inspect, back up or re-run. Backtest replays history, paper trades live quotes against a virtual ledger, live hits a real exchange — one strategy, one contract, the only difference is matching and bookkeeping.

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
| Charting in one line | Say it, and the indicator script is written and mounted for you |
| Screening in one line | Describe a condition → dynamic group → refresh on a schedule |
| Auto-trading in one line | Account / strategy / Executor Session / order, all driven by `invest_action` |
| Human-in-the-loop | Strategy attached to the session; it proposes, you approve; the `kill switch` stops an Executor Session at any time |
| Backtest | The same strategy over history, results written to `result.json`; external backtest engines can be registered |
| Watching | Price / percentage triggers wake the Executor Session |
| Multi-market · multi-account · multi-strategy | They coexist in one workspace; an Executor Session binds several markets and accounts |
| Third-party data sources / exchanges / executors | Seven registries; Tencent A-shares ships as a working example |

## 📦 Install

You can install the workbench package directly:

```bash
# the bundle is dsh-invest-workbench, not dsh-invest (that one is the core)
dsh plugin --profile web add dsh-invest-workbench
```

After installing, **restart DSH and hard-reload the page**; an `投资` (Invest) tab appears in the right sidebar.

Data sources, proxies, accounts and preferences are all configured in the UI — or ask the agent to change them for you. No hand-editing files.

> 🖥️ **DSH Desktop**: the `desktop` profile is owned exclusively by the Electron app and cannot be changed from the CLI. Use the app's **Plugins** page → add plugin → enter `dsh-invest` or the absolute path of this **package directory**.

If you do not want the extra data-source plugins — say you only trade A-shares and not crypto — install the core plus the provider packages you need:

- Core (required): [`dsh-invest`](./packages/dsh-invest)
- Provider packages (optional): [`dsh-invest-provider-*`](./integrations)

Install the core:

```bash
# the npm package name is the unscoped dsh-invest
dsh plugin --profile web add dsh-invest

# local development: install the package directory, not the repo root
# (the root has no dsh metadata)
dsh plugin --profile web add /path/to/dsh-invest/packages/dsh-invest
```

Install provider packages:

Pick them from [**Data sources and exchanges the workbench supports**](#data-sources-and-exchanges-the-workbench-supports) below.

For example, dsh-invest-provider-ccxt:

```bash
dsh plugin --profile web add dsh-invest-provider-ccxt
# or
dsh plugin --profile web add /path/to/dsh-invest/integrations/dsh-invest-provider-ccxt
```

## Data sources and exchanges the workbench supports

### 🇨🇳 A-shares

| Name | Provider package | API KEY | What it provides |
| ---- | ---- | ---- | ---- |
| Tencent Finance | [dsh-invest-provider-tencent-finance](./integrations/dsh-invest-provider-tencent-finance) | Free | Shanghai, Shenzhen and Beijing A-shares, indices and ETFs: directory, minute-to-month candles, live quotes, order book and ticks; Hong Kong daily candles; the home "Turnover trend" card |
| Eastmoney | [dsh-invest-provider-eastmoney](./integrations/dsh-invest-provider-eastmoney) | Free | Shanghai, Shenzhen and Beijing stocks, ETFs, sectors, indices, Hong Kong, US and global indices; directory, minute-to-month candles, an intraday view in instrument details; 38 data tables including hot lists, fund flow, the dragon-tiger list, limit-up, convertible bonds and the financial calendar; home discovery cards |
| [Lixinger](https://www.lixinger.com/) | [dsh-invest-provider-lixinger](./integrations/dsh-invest-provider-lixinger) | [Get API KEY](https://www.lixinger.com/open/api/token) | Index valuation, constituents, candles and tracking funds; stock valuation, financials, dividends, filings and pledges; fund profiles, NAV and dividends; 15 data tables in total |
| [TuShare](https://tushare.pro) | [dsh-invest-provider-tushare](./integrations/dsh-invest-provider-tushare) | [Get API KEY](https://tushare.pro/user/token) | Shanghai, Shenzhen and Beijing quotes: directory, daily / weekly / monthly candles (forward / backward adjusted); 9 data tables for daily metrics, the three financial statements, financial indicators, fund flow, the dragon-tiger list, shareholder counts, dividends, index valuation and market breadth; requires 2,000 credits |
| THS | [dsh-invest-provider-ths](./integrations/dsh-invest-provider-ths) | Free | Popularity ranking, northbound minutes and limit-up reveals |

### 📈 On-exchange ETFs and indices

| Name | Provider package | API KEY | What it provides |
| ---- | ---- | ---- | ---- |
| SSE | [dsh-invest-provider-sse](./integrations/dsh-invest-provider-sse) | Free | Shanghai ETF directory, daily candles and intraday push |
| SZSE | [dsh-invest-provider-szse](./integrations/dsh-invest-provider-szse) | Free | Shenzhen ETF directory, daily candles and intraday push |
| [CSI / CNI](https://www.csindex.com.cn) | [dsh-invest-provider-cnindex](./integrations/dsh-invest-provider-cnindex) | Free | Official index constituents, weights and valuation |
| [Cboe](https://www.cboe.com/indices/) | [dsh-invest-provider-cboe](./integrations/dsh-invest-provider-cboe) | Free | Daily candles and the latest snapshot for VIX / VVIX / SKEW and other Cboe indices |

### 🇭🇰 Hong Kong

| Name | Provider package | API KEY | What it provides |
| ---- | ---- | ---- | ---- |
| [Longbridge](https://longbridge.com) | [dsh-invest-provider-longbridge](./integrations/dsh-invest-provider-longbridge) | [Get API KEY](https://open.longbridge.com/) | Hong Kong and US quotes, order book, news, profile, accounts and trading |
| [Infoway](https://docs.infoway.io) | [dsh-invest-provider-infoway](./integrations/dsh-invest-provider-infoway) | [Get API KEY](https://docs.infoway.io/getting-started/api-key-application) | Directory, multi-timeframe candles, order book and paper trading |
| [Futu](https://www.futunn.com) | [dsh-invest-provider-futu](./integrations/dsh-invest-provider-futu) | Free | Hong Kong, US, Shanghai and Shenzhen directory and minute-to-daily candles; requires a local FutuOpenD |

### 🇺🇸 US

| Name | Provider package | API KEY | What it provides |
| ---- | ---- | ---- | ---- |
| [Yahoo Finance](https://finance.yahoo.com) | [dsh-invest-provider-yahoo](./integrations/dsh-invest-provider-yahoo) | Free | US, Hong Kong and A-share directory and minute-to-daily candles; unofficial endpoint, unadjusted |
| [FMP](https://site.financialmodelingprep.com) | [dsh-invest-provider-fmp](./integrations/dsh-invest-provider-fmp) | [Get API KEY](https://site.financialmodelingprep.com/developer/docs) | Daily candles, directory, profile, news, ETF holdings, index constituents and movers |
| [Finnhub](https://finnhub.io) | [dsh-invest-provider-finnhub](./integrations/dsh-invest-provider-finnhub) | [Get API KEY](https://finnhub.io/register) | US, FX and crypto: directory, minute-to-monthly candles, live quotes, profile, news, trade stream; 107 data tables for earnings and estimates, shareholders, funds / ETFs, bonds, macro and alternative data; the free tier excludes candles |
| [Longbridge](https://longbridge.com) | [dsh-invest-provider-longbridge](./integrations/dsh-invest-provider-longbridge) | [Get API KEY](https://open.longbridge.com/) | Hong Kong and US quotes, order book, news, profile, accounts and trading |
| [Infoway](https://docs.infoway.io) | [dsh-invest-provider-infoway](./integrations/dsh-invest-provider-infoway) | [Get API KEY](https://docs.infoway.io/getting-started/api-key-application) | Directory, multi-timeframe candles, order book and paper trading |
| [Futu](https://www.futunn.com) | [dsh-invest-provider-futu](./integrations/dsh-invest-provider-futu) | Free | Hong Kong, US, Shanghai and Shenzhen directory and minute-to-daily candles; requires a local FutuOpenD |
| [Polygon](https://polygon.io) | [dsh-invest-provider-polygon](./integrations/dsh-invest-provider-polygon) | [Get API KEY](https://polygon.io/dashboard/api-keys) | Directory, minute-to-daily candles; free tier 5 requests/min and 2 years of history, unadjusted |
| [Twelve Data](https://twelvedata.com) | [dsh-invest-provider-twelvedata](./integrations/dsh-invest-provider-twelvedata) | [Get API KEY](https://twelvedata.com/account/api-keys) | Directory, minute-to-daily candles; free tier 8 requests/min, unadjusted |
| [Alpaca](https://alpaca.markets) | [dsh-invest-provider-alpaca](./integrations/dsh-invest-provider-alpaca) | [Get API KEY](https://app.alpaca.markets/signup) | Directory, minute-to-daily candles; free tier IEX, the last 15 minutes restricted |
| [Tiingo](https://www.tiingo.com) | [dsh-invest-provider-tiingo](./integrations/dsh-invest-provider-tiingo) | [Get API KEY](https://www.tiingo.com/account/api/token) | Directory, minute-to-daily candles; free tier 500 symbols/month, unadjusted |

### 🌍 Global multi-market

| Name | Provider package | API KEY | What it provides |
| ---- | ---- | ---- | ---- |
| [Infoway](https://docs.infoway.io) | [dsh-invest-provider-infoway](./integrations/dsh-invest-provider-infoway) | [Get API KEY](https://docs.infoway.io/getting-started/api-key-application) | US, Hong Kong, A-shares, Japan, India, Korea, Taiwan, crypto and FX: directory, multi-timeframe candles, order book, spot metals and paper trading |
| [Sina Finance](https://finance.sina.com.cn) | [dsh-invest-provider-sina](./integrations/dsh-invest-provider-sina) | Free | Global indices, futures, precious metals, convertible bonds, ETFs, A-share movers, Hong Kong, US, option chains and index constituents; futures daily candles |
| [OpenFIGI](https://www.openfigi.com) | [dsh-invest-provider-openfigi](./integrations/dsh-invest-provider-openfigi) | Free | Security identifier mapping: TICKER / ISIN / CUSIP / SEDOL → FIGI |

Infoway's nine markets are nine separate venues (`infoway.us` / `.hk` / `.cn` / `.jp` / `.in` /
`.kr` / `.tw` / `.crypto` / `.fx`), and tickers use the upstream native form (with the exchange
suffix, e.g. `AAPL.US`, `00700.HK`, `600519.SH`). The free tier allows one request per second,
about six months of minute history and only part of the universe; the package backs off on `429`.
FX has no weekly or monthly candles (the upstream returns two overlapping bars at the week/month
boundary, and picking one is a guess).

### 📊 Futures

| Name | Provider package | API KEY | What it provides |
| ---- | ---- | ---- | ---- |
| [World Bank](https://www.worldbank.org/en/research/commodity-markets) | [dsh-invest-provider-worldbank](./integrations/dsh-invest-provider-worldbank) | Free | Pink Sheet monthly commodity prices, 1960 onwards, 70+ commodities |
| [CFTC](https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm) | [dsh-invest-provider-cftc](./integrations/dsh-invest-provider-cftc) | Free | US futures positioning weekly report: commercial / non-commercial / managed-money longs, shorts and weekly changes; legacy, disaggregated and TFF reports |
| [CFFEX](http://www.cffex.com.cn) | [dsh-invest-provider-cffex](./integrations/dsh-invest-provider-cffex) | Free | Futures and options daily quotes (including Delta), top 20 member positions |
| [SHFE](https://www.shfe.com.cn) | [dsh-invest-provider-shfe](./integrations/dsh-invest-provider-shfe) | Free | Futures and options daily quotes (including Delta), top 20 member positions |
| [INE](https://www.ine.cn) | [dsh-invest-provider-ine](./integrations/dsh-invest-provider-ine) | Free | Daily quotes, options and position rankings for crude oil, fuel oil, TSR 20, international copper and the container shipping index |
| [CZCE](https://www.czce.com.cn) | [dsh-invest-provider-czce](./integrations/dsh-invest-provider-czce) | Free | Futures and options daily quotes (including Delta and implied volatility), product-level and contract-level position rankings |

### 🏛 Macro

| Name | Provider package | API KEY | What it provides |
| ---- | ---- | ---- | ---- |
| [Federal Reserve](https://www.federalreserve.gov/releases/h15/) | [dsh-invest-provider-federal-reserve](./integrations/dsh-invest-provider-federal-reserve) | Free | H.15 Treasury yield curve (1m–30y) and SOFR / EFFR |
| [European Central Bank](https://data.ecb.europa.eu) | [dsh-invest-provider-ecb](./integrations/dsh-invest-provider-ecb) | Free | Euro-area yield curve, key rates and HICP YoY; euro FX reference rates |
| [Bank for International Settlements](https://stats.bis.org) | [dsh-invest-provider-bis](./integrations/dsh-invest-provider-bis) | Free | Policy rates, credit gap, house prices and the real effective exchange rate |
| [Forex Factory](https://www.forexfactory.com/calendar) | [dsh-invest-provider-forex-factory](./integrations/dsh-invest-provider-forex-factory) | Free | This week's economic calendar: impact level, forecast and previous |

### 🔮 Prediction markets

Two prediction markets work out of the box, each from its own provider:

| Name | Provider package | API KEY | What it provides |
| ---- | ---- | ---- | ---- |
| [Polymarket](https://polymarket.com) | [dsh-invest-provider-polymarket](./integrations/dsh-invest-provider-polymarket) | Free | Directory, probability candles, snapshots, profile and paper trading |
| [Kalshi](https://kalshi.com) | [dsh-invest-provider-kalshi](./integrations/dsh-invest-provider-kalshi) | Free | Directory, 60-minute and daily probability candles, best bid/ask; read-only |

Polymarket's instruments are **event contracts** (outcomes such as `Yes` / `No`), and the price is
a probability between 0 and 1. Tickers look like `polymarket:<marketId>` or
`polymarket:<marketId>.<outcomeIndex>`; the directory takes the top 300 markets by 24h volume, and
probability candles are aggregated from CLOB points (there is no volume). This package does not
place live orders — that needs wallet signatures and is out of scope for this version; only paper
trading is available.

Polymarket's **perpetuals** site is a different product: the ccxt provider exposes it as venue
`ccxt.polymarket` (the upstream exchange id is still `polymarket`), settled in `PUSD`.

> ⚠️ CCXT also declares a `ccxt.prediction.*` namespace; this repository has not wired it. The
> prediction markets available here are Polymarket and Kalshi above.

### 📰 News · filings · community

| Name | Provider package | API KEY | What it provides |
| ---- | ---- | ---- | ---- |
| [SEC EDGAR](https://www.sec.gov/edgar) | [dsh-invest-provider-sec](./integrations/dsh-invest-provider-sec) | Free | US-listed company filings, company profile and XBRL financial metrics |
| CNINFO | [dsh-invest-provider-cninfo](./integrations/dsh-invest-provider-cninfo) | Free | Filings for Shanghai, Shenzhen and Beijing listed companies, searchable per instrument |
| [CoinDesk](https://www.coindesk.com) | [dsh-invest-provider-coindesk](./integrations/dsh-invest-provider-coindesk) | Free | Crypto news |
| [The Block](https://www.theblock.co) | [dsh-invest-provider-theblock](./integrations/dsh-invest-provider-theblock) | Free | Crypto news |
| [CoinGecko](https://www.coingecko.com) | [dsh-invest-provider-coingecko](./integrations/dsh-invest-provider-coingecko) | Free | Coin profiles, market data, links, market-cap ranking and global stats |
| [Viben](https://viben.com) | [dsh-invest-provider-viben](./integrations/dsh-invest-provider-viben) | Free | Home Following and Recommended, What to trade today; readable anonymously |

### 🪙 Crypto

| Name | Provider package | API KEY | What it provides |
| ---- | ---- | ---- | ---- |
| [DeFiLlama](https://defillama.com) | [dsh-invest-provider-defillama](./integrations/dsh-invest-provider-defillama) | Free | Chain TVL, single-chain history, stablecoin supply |
| [DexScreener](https://dexscreener.com) | [dsh-invest-provider-dexscreener](./integrations/dsh-invest-provider-dexscreener) | Free | DEX pair search and snapshots |
| [Alternative.me](https://alternative.me/crypto/fear-and-greed-index/) | [dsh-invest-provider-alternative-me](./integrations/dsh-invest-provider-alternative-me) | Free | Fear & Greed index |
| [Blockchain.com](https://www.blockchain.com/explorer) | [dsh-invest-provider-blockchain-com](./integrations/dsh-invest-provider-blockchain-com) | Free | BTC on-chain stats and charts |

`dsh-invest-workbench` reaches 104 crypto exchanges through ccxt (the ccxt 4.5.90 list). Venues
registered by the ccxt provider are always `ccxt.<upstream id>` (for example `CCXT.OKX`,
`CCXT.POLYMARKET`); Binance spot and perpetuals come from the native provider (`BINANCE`) and are
not registered as `ccxt.*`. Public market data needs no API key; accounts and trading need keys
issued by the exchange.

The full list of 104 exchanges, their API docs and integration status lives in
[ccxt's exchange list](https://github.com/ccxt/ccxt#supported-cryptocurrency-exchanges). This
repository wires them through [`dsh-invest-provider-ccxt`](./integrations/dsh-invest-provider-ccxt):
venues are registered from ccxt's exchange list at runtime, and the source picker shows what is
actually selectable.

ccxt is MIT licensed; its exchange table is not copied here, so this page cannot drift from upstream.



### 🎯 Prediction markets (CCXT reference)

CCXT also declares nine prediction markets (`ccxt.prediction.*`); this repository does not wire that
namespace. The prediction markets available here are Polymarket and Kalshi (see above).

## 🏗️ Architecture: a small core, everything else registers in

<p align="center">
  <img src="./assets/readme/layers.svg" width="100%"
       alt="Layer diagram: the DSH host provides the right sidebar and invest_action; the dsh-invest core splits into a host half and a client half; three sub-plugins attach through the ctx.invest service surface">
</p>

The core does two things: **data plumbing** (host half: routes, quotes, storage, the order gate, executors) and **window management** (client half: windows, charts, the workbench). Everything else is a plugin hanging off a registry:

| Registry | What it carries | Working example |
|---|---|---|
| `ctx.invest.provideVenue(s)` | One manifest (the seven facets: catalog / history / snapshot / stream / lake / execution / detail); pure news / coin-profile sources use a detail-only manifest (`markets: []`) | Tencent A-shares (`dsh-invest-provider-tencent-finance`), FMP US equities (`dsh-invest-provider-fmp`), Binance, CCXT, Longbridge; CoinDesk / The Block / CoinGecko / Eastmoney |
| `investRiskRules` | Risk rules | `full-access` / `human-approval` / custom rules from a DSH plugin |
| `investIndicatorEngines` | Indicator engines | Pine (`dsh-invest-pine`) |
| `investBacktestEngines` | Backtest engines | the deterministic engine built into the core; DSH plugins can register more |
| `investWatchlists` | Watchlist views | the main watchlist table (`dsh-invest-watchlist`) |

Exchange adapters, executors and lake drivers (and streaming connections) are no longer separate registries: they are the manifest's `execution.adapter`, `execution`, `lake` and `stream` facets, registered once per venue. An account is not a separate kind of thing — it is "executor × exchange": connecting an exchange derives a read-only account card and a data-source card at the same time. The provider itself writes the secret into the official DSH credential store (default `~/.dsh/.credentials.yaml`, `0600`); the core never stores exchange keys, and the environment / `.env` are only defaults.

Multi-market, multi-instrument, multi-account and multi-strategy are not seven switches — they are a few directories on the same workspace files: `accounts.json`, `strategies/<slug>/`, `charts/<slug>/`, `watchlist.json`. Dynamic groups are not a built-in rules engine either — they call the model you configured and re-run on schedule.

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
      │     ├─ transaction.csv    ← fills
      │     ├─ position.csv       ← positions
      │     ├─ protective-orders.json  ← take-profit / stop-loss
      │     ├─ approvals.json     ← orders waiting for your approval
      │     └─ session.log
      ├─ charts/                  ← one directory per chart
      │  ├─ index.json            ← open tabs and the active one
      │  └─ <slug>/chart.json     ← chart document (next to chart.json.bak)
      ├─ watchlist.json           ← this workspace's watchlist (next to .bak)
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
            └─ part-*.parquet     ← compacted data parts
```

**An Executor Session's state travels with the Executor Session.** Paper's **current** cash/positions/value live in
`checkpoint.json`; order and position **history** live in `transaction.csv` /
`position.csv`. Protective orders and pending approvals also stay under
`sessions/<slug>/`. A paper account belongs to its Executor Session: one account per Executor
Session, created with the Executor Session, so cash/positions never leak across Executor Sessions.
An Executor Session's orders, risk decisions and approvals are events in `session.sqlite`.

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
  instrument codes, account ids, or amounts. Trading facts remain in the Executor Session's own
  logs (`session.log` / `events.jsonl` / `session.sqlite`).

## ❓ FAQ

<details>
<summary>1. How is it different from another charting app?</summary>
It is a plugin inside DSH, not yet another standalone app — so the agent lives in the same interface: it sees what you see,
it can click what you can click, and you both edit the same workspace files.
</details>

<details>
<summary>2. Can I use it without a model?</summary>
Yes. Creating accounts, building strategies, drawing charts and placing orders are ordinary UI work; only "screening in one line" and "auto-trading in one line" call a model.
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
A failed write cannot corrupt it: writes are atomic, and a main file that fails to parse falls back to the previous backup instead of being overwritten. Migrating is copying the whole `.dsh/invest/` directory.
</details>

<details>
<summary>6. Which markets are supported?</summary>
Binance (spot / perpetuals / executor / exchange adapter) lives in `dsh-invest-provider-binance`; CCXT-backed exchanges in `dsh-invest-provider-ccxt`; Tencent A-shares / indices in `dsh-invest-provider-tencent-finance`; Longbridge HK/US quotes and trading in `dsh-invest-provider-longbridge`. The core is a microkernel: adding a market means writing one manifest and registering it through `ctx.invest.provideVenue(s)` (the executor / adapter / lake driver / stream are its facets), without touching the core.
</details>

## 🛠️ Development

```bash
pnpm install
pnpm run build:all      # all packages + five prebuild self-checks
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

## Changelog

See [CHANGELOG.md](./packages/dsh-invest/CHANGELOG.md).

## ⚖️ License

The repository root `LICENSE` is MIT; `NOTICE` lists the AGPL and third-party exceptions.

The core `dsh-invest` is MIT (use it freely, just credit the source); `dsh-invest-pine` is AGPL-3.0-only — the two packages are **shipped separately**, under different licenses.

- **The MIT core never bundles AGPL code.** Core artifact = MIT sources + Apache-2.0 `@luxalgo/vela` + its MIT dependencies; see [`THIRD-PARTY-NOTICES.md`](./packages/dsh-invest/THIRD-PARTY-NOTICES.md) for the itemised list.
- **AGPL travels only with pine.** `dsh-invest-pine` bundles the equally AGPL `pinets` and `@luxalgo/vela-pinets`; see [`THIRD-PARTY-NOTICES.md`](./packages/dsh-invest-pine/THIRD-PARTY-NOTICES.md).

Author: [LinXueyuanStdio](https://linxueyuan.online) · Email: linxy59@mail2.sysu.edu.cn

## Disclaimer

This project only provides data-access tooling and does not constitute investment advice. Markets carry risk; invest carefully.

See [Privacy](https://docs.dsh-invest.com/privacy) for telemetry and [Data sources & compliance](https://docs.dsh-invest.com/compliance) for upstream terms and regional restrictions.

<p align="center">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest"><strong>⭐ If it helps the way you chart or trade, a star is the best nudge you can give.</strong></a>
</p>
