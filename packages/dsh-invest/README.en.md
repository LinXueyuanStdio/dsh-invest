<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/packages/dsh-invest/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

<p align="center"><a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/README.md">简体中文</a> · <strong>English</strong></p>

**`dsh-invest` is the core of the investment workbench for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness).**
Install it on its own to open Chart and Strategy. You can write a strategy first, then add a market data provider to chart instruments, run backtests and try paper trading.

> **Want Home, Markets, Watchlist, Assets and the bundled providers?** Install [`dsh-invest-workbench`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-workbench) instead. It includes the core. Choose one installation method per profile to keep component switches editable.

![Charts comparing candles across markets after connecting data providers](https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/assets/readme/chart-multiples.png)

[Documentation](https://docs.dsh-invest.com) · [Providers](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations) · [Changelog](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/CHANGELOG.md) · [Issues](https://github.com/LinXueyuanStdio/dsh-invest/issues)

## 📦 Install

**DSH Web** users can install the core with the following command. Use the same profile for any plugins you add later.

```bash
dsh plugin --profile web add dsh-invest
```

**DSH Desktop** manages its own profile. In the app, open **Plugins → Add plugin**, enter `dsh-invest`, install it and enable it.

Restart DSH and refresh the page. Open **Invest** in the right sidebar or use the left sidebar to open the full-page workbench. With the core alone, the navigation shows **Chart** and **Strategy**.

### First steps

1. **Save a strategy.** Create a document in **Strategy**. If you have no market data yet, select **Next** at the data source step and save the document.
2. **Add market data.** In **Chart → Open Plugins → Add plugin**, enter a provider name. For Chinese A-shares, install and enable `dsh-invest-provider-tencent-finance`. On Web, you can also use the command below.
3. **Open a chart.** Restart or refresh as prompted and return to **Chart**. An empty library gets its first chart from an available provider’s default symbol. If no provider declares one, search for an instrument to create a chart.

```bash
dsh plugin --profile web add dsh-invest-provider-tencent-finance
```

For local development, point DSH at each package directory. The repository root is a private pnpm workspace without a DSH bundle manifest.

```bash
dsh plugin --profile web add /path/to/dsh-invest/packages/dsh-invest
dsh plugin --profile web add /path/to/dsh-invest/integrations/dsh-invest-provider-tencent-finance
```

## 🧩 Core and optional features

| Task | Included in the core | Add as needed |
| --- | --- | --- |
| Chart instruments | Chart library, drawings, multi-chart layouts, instrument views and source selection | [Providers](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations) supply prices, catalogs and instrument data |
| Use indicators | Chart extension APIs | `dsh-invest-indicator` for the library and `dsh-invest-pine` for Pine scripts |
| Follow markets | Watchlist files, quote services and data subscriptions | `dsh-invest-home`, `dsh-invest-market` and `dsh-invest-watchlist` for their respective pages |
| Test and run strategies | Strategy documents, backtests, paper trading, executor sessions and risk checks | A trading-enabled broker or exchange plugin for live orders and `dsh-invest-asset` for Assets |
| Work in DSH chat | The `invest_action` tool and actions such as `data.read_quotes` and `data.list_catalogs` | `dsh-invest-schedule` for scheduled tasks |

The host registers `/dsh-invest/*` routes. The browser provides the workbench and manages its windows. Plugins register providers, executors and UI components through `ctx.invest`. The host selects data sources for subscriptions from the UI. See the [core source](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest/src) and the [CLI](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/apps/dsh-invest-cli).

## 📈 From discovery to trading

The host and browser share a [three-stage model](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/src/shared/stages.ts). Discovery records candidates and filters. Research collects fundamentals, peer comparisons and valuations. Trading tracks the thesis, exit conditions, position sizes and fills. Backtesting, paper trading and live trading are execution modes within this stage.

> **Risk notice** — Quotes may be delayed or incomplete. AI analysis and backtests are for information only and offer no investment advice or guarantee of returns. Live orders reach a broker or exchange and can cause financial loss. Verify the account, environment and order before submitting.

### Automated trading

In a running executor session, open **Trading → Automated trading** and choose an account and instrument.
Eligible instruments include spot, stocks, ETFs and contracts whose executors support order sizing,
previews and position snapshots. Connect a live account from Assets and open the live session.
For contracts, select long or short, leverage and a notional budget. Check the quantity unit, limit,
notional and estimated margin before starting. Inverse contracts use face value per contract and show
the reserve in settlement currency. A known leverage mismatch with an existing position blocks the order.

In a DSH investment chat, try “Preview a paper short grid on BTC/USDT perpetuals. Ask for missing
parameters and wait before starting.” Use `invest_action` with `executor.automation.preview` and the
related `start`, `list` and `stop` actions. Link the chat to the session before starting or stopping.
Live starts from chat require human approval mode and explicit confirmation in the host. Each order
still requires approval. For single orders via `executor.submit`, check the order and fill records.

Within a session only one plan can run per account and instrument. The host tracks budgets per account,
including stopped plans with resting orders, and checks available funds. Estimates exclude fees.
This local accounting does not segregate or lock funds on the exchange.

- **Finite grid** buys first for spot and longs, and sells first for shorts. A full entry leads to an
  exit one level away. Contract exits are reduce-only. The next cycle waits for the full exit.
- **Price crossing** submits one limit order when consecutive one-minute closes cross the threshold.
  The first close after startup or a gap sets a baseline. This local trigger requires a minute feed.
- **Recurring orders and TWAP** use a fixed quantity per slice. **VWAP** uses a total quantity split
  in whole lots by recent closed-bar volumes at the selected interval. The split is fixed at start.
- Each scheduled limit order waits for the previous
  fill and the minimum interval. Approvals and resting orders can extend the schedule. Missed intervals
  do not cause a burst of catch-up orders.

Keep the host online. After a restart, execution resumes when the host reattaches and reconciles the session.
Every order goes through the session's risk and approval checks. Review orders and fills if an order is rejected,
canceled or unresolved. **Stopping a plan leaves existing exchange orders open. Cancel them separately.**

## Host version requirement

The three host UI dependencies require **DSH ≥ 0.2.2-rc.1**. If Invest is missing after installation, check the host version and `skippedBundles`. The host may skip the bundle when dependencies are incompatible. See the [compatibility notes](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/COMPATIBILITY.md) for tested versions and Node.js requirements.

## Language and settings

The panel follows the DSH language setting (`Settings → General → Language`). Chinese and
English ship with the package; switching language re-renders immediately.

Preferences live on the `Settings → Plugins → dsh-invest` card:

| Preference | Effect |
|---|---|
| When a background session wants the panel | `Switch` or `Ask me` |
| Pin to the left sidebar | On by default: an Invest entry opens the workbench as a full page (native `sidebar.panellist` + `main` seats) |

Preferences are host-persisted. On a read-only connection the controls are disabled with an
explanation. Without the locale or settings services the panel falls back to English and
the default preferences; the tab still appears.

## 🗂️ Local data and backups

| Location | Contents |
| --- | --- |
| Workspace `.dsh/invest/` | Charts, strategies, workspace watchlist, backtests, executor sessions and proxy settings in `settings.json` |
| Global `$DSH_HOME/invest/` (default `~/.dsh/invest/`) | Provider and exchange settings, account configuration, global watchlist, live session and shared market data |

Stop affected sessions and back up both directories before migrating. Configure credentials stored by DSH separately. Order, approval and risk events live in the executor session’s `session.sqlite` file.

## HTTP API

Use an authenticated local session to access the host’s `/dsh-invest/*` routes. See the [route manifest](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/scripts/http-routes.mjs) for the complete list.

| Method and path after `/dsh-invest` | Purpose |
| --- | --- |
| `GET /health`, `GET /stages` | Check runtime status and inspect the stage model |
| `GET /charts`, `GET /charts/:slug` | List charts or read a chart document |
| `GET /catalog/search?q=BTCUSDT&limit=5`, `GET /catalog/status` | Search instruments across providers and check indexing |
| `GET /data/:venue/bars`, `GET /datasets` | Fetch candles from a registered provider or list datasets |
| `GET /settings`, `PUT /settings` | Read or update settings |
| `GET /telemetry?limit=200` | Inspect recent logs, events and counters |
| `GET /update-check` | Check the selected `latest` or `next` release channel. Results are cached for 24 hours per channel. |

### Logs and telemetry

Logs use the host’s `ctx.logger` with a console fallback. Host logs and events go to `$DSH_HOME/invest/logs/host-<pid>.jsonl` and `telemetry-<pid>.jsonl` (8 MiB each, one rotation). Browser warnings and errors go to `<workspace>/.dsh/invest/client.log` (5 MiB, one rotation). Check the `observability` field of `GET /health` for paths and settings.

Plugins record events through `ctx.investTelemetry` and browser code uses `ctx.invest.report(event, fields)`. The host configuration controls `logLevel`, `telemetry` and `otlpEndpoint`. The core’s OTLP exporter is off by default.

The workbench bundle also installs [`dsh-invest-telemetry`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest-telemetry). The experience improvement program is enabled by default. Turn off **Join the experience improvement program** in plugin details to stop reporting events and provider request traces. Local logs remain available. See the [privacy guide](https://docs.dsh-invest.com/privacy).

## Watchlist

The core stores watchlists in `<workspace>/.dsh/invest/watchlist.json` or globally in
`$DSH_HOME/invest/watchlist.json`. The table UI belongs to `dsh-invest-watchlist`.
In `schemaVersion: 3`, each group identifies an item by `venue`, optional `market` and
`ticker`. The item can also carry a display `name`. Prices never enter the document.

On first read, the core backs up a valid v2 file byte for byte as **`watchlist.json.v2.bak`**
in the same directory, then atomically replaces the original with v3. It fills missing
fields from `instrumentId`, copies names from `labels` and preserves the revision and
timestamps. If validation or backup fails, the original stays intact. If a different
migration backup already exists, move it aside before retrying. The core leaves v1 and
versions newer than v3 untouched. Regular saves check the revision and rotate only
`.bak` before replacing the file.

The browser half contributes columns, row actions and detail tabs through
`ctx.invest.watchlist`; ids are `<plugin>:<local>` and a duplicate id throws.

## Datasets and scenes

A dataset is a named, parameterized JSON read (rankings, breadth, fund flow, news, home
layout). The core owns caching, single-flight, timeout, payload limits and the `dataset`
WS frame; providers implement `read` and optionally `subscribe`. Pages subscribe and never
call upstream directly.

A scene is an application-declared semantic slot. Providers advertise that they can serve a
scene version; the host scores them by latency, success rate and failure code, applies a
probe quota and falls back in order. Selection happens on the host; the client subscribes
to the scene id and sees the actual `source` in each frame.

## Provider conformance suite

```ts
import { describeVenue } from 'dsh-invest/testing';

for (const check of describeVenue(manifest, { existing })) it(check.name, check.run);
```

The suite runs 12 offline checks (registration, market keys, caps, history periods, stream
`connKey`/`unwatch`, detail sections, lake ⊆ history, execution adapters, icon sanitize,
pure-data caps, bilingual labels). It builds no connections, hits no network and starts no
timers.

## Action classes

| `class` | Example | Without a page |
|---|---|---|
| `render` | `chart.screenshot` | fails with `client-unavailable` |
| `display` | `chart.set_instrument` / `set_timeframe` / `apply_script` | runs and persists; the page catches up |
| `headless` | accounts / strategies / executor sessions / trading / `data.read_quotes` / `data.list_catalogs` | runs without a page |

Background sessions therefore do not need the panel open. `list_actions` may open the panel
as a display suggestion; failing to do so never blocks an action.

## Development

```bash
pnpm install
pnpm run build          # lib/index.js (host) + lib/client.js (browser)
pnpm run test           # vitest: node for host, jsdom + real React for the browser half
pnpm run typecheck      # tsc --noEmit (src + tests)
pnpm run verify         # product wiring against a stand-in host
pnpm run verify:plugin  # package usability (manifest / loader id / contents)
pnpm run check:all      # everything above
```

See [CONTRIBUTING.md](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/CONTRIBUTING.md)
and [AGENTS.md](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/AGENTS.md) (both in
Chinese). The full reference is in the Chinese README and at
[docs.dsh-invest.com](https://docs.dsh-invest.com/).

## ⚖️ License

The core uses the [MIT license](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/LICENSE). See the [third-party notices](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/packages/dsh-invest/THIRD-PARTY-NOTICES.md). The optional [`dsh-invest-pine`](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/packages/dsh-invest-pine) engine ships separately under AGPL-3.0-only.
