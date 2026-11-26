# dsh-invest

[简体中文](./README.md) | **English**

[![CI](https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg)](https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/dsh-invest?label=npm&color=4d6bfe)](https://www.npmjs.com/package/dsh-invest)
[![License: MIT](https://img.shields.io/badge/license-MIT-4d6bfe.svg)](./LICENSE)

> A DSH plugin: an **investment life-cycle** workbench in the sidebar.
> **This is the 0.1.0 preview** — a static interface plus a read-only stage model;
> no real investment data is wired up yet.

A dual-half plugin for [DSH (DeepSeek Harness)](https://github.com/deepseek-ai/deepseek-harness):
the node half registers read-only HTTP routes in the host process, and the browser half
registers an `invest` tab in the official right sidebar.

## What it is

An investment runs through three stages from lead to trade. This plugin puts those three
stages on one page in the right sidebar:

| # | Stage | The question it answers | Artifacts |
|---|---|---|---|
| 1 | 发现 `discover` | Which names deserve a place in the watchlist? | watchlist, lead sources, screening rules |
| 2 | 研究 `research` | What is the business, and what is it worth? | fundamentals notes, peer comparison, valuation range |
| 3 | 交易 `trade` | Buy or not, how much, at what price — and when do you admit you were wrong? | thesis and invalidation, target weight, tranche plan, fills and cost basis, tracking list, rebalancing log |

**There is deliberately no `review` stage** ([11 §1](../../docs/architecture/11-layering.md),
decision [D-14](../../docs/architecture/11-layering.md#d-14)): review is not a stage you enter, it is a kind of task the user does — and doing it
uses the actions and artifacts of the three stages above. Backtesting, paper trading and live
trading are all **execution modes inside the trade stage**, not sibling stages. (The 0.1.0 preview
shipped `review` as a fourth stage; it has since been withdrawn.)

Every stage lists both its **artifacts** and its **common mistakes**: without artifacts a
process decays into ritual, and without the mistakes the same loss repeats. The single
source of truth for the stage model is [`src/shared/stages.ts`](src/shared/stages.ts);
both halves import it, so the two sides cannot drift.

The `trade` stage is deliberately thicker than the other three: **deciding, entering and
holding are three moments of one act** — making the call, turning the call into a position,
and watching the position. Splitting them into three stages invites the belief that a new
stage means a fresh decision, which is exactly where unplanned chasing comes from. The
merged stage must carry the thesis, the invalidation condition and the tracking list inside
one stage, and nothing from the merged stages was dropped.

## Status (0.1.0)

| Capability | Status |
|---|---|
| Right-sidebar tab + static interface | ✅ |
| Stage model (shared by the route and the interface) | ✅ |
| Chinese / English UI (follows the DSH language setting) | ✅ |
| Preferences on the Plugins page (what a background session may do, whether to pin to the left sidebar) | ✅ |
| Quotes / positions / trade records | ❌ not wired up |
| Persistence / credentials / external commands | ❌ deliberately out of scope (the preview touches no user data) |

This release exists to **establish the npm package name `dsh-invest`** and to carry the
dual-half loading path, together with the language and settings seams, to the point where
they can be verified. It writes no user data, touches no credentials and runs no external
commands.

There is no data to read, so there are no loading or error branches either: when the host
routes are not registered the sidebar still renders the whole interface (no data shown
rather than a blank panel).

## Install

```bash
# From npm (the package name is the unscoped dsh-invest)
dsh plugin --profile <profile> add dsh-invest

# From a local directory (development; for the desktop profile use the in-app
# plugin manager instead, see below). This is the *package* directory, not the
# repository root:
dsh plugin --profile <profile> add /path/to/dsh-invest/packages/dsh-invest
```

Restart DSH and hard-refresh the page afterwards (the host half is a Node module and does
not reload with the page). A tab named `invest` appears in the right sidebar; if it does not
open by itself, pick it from the sidebar tab pills.

> **DSH Desktop users**: the `desktop` profile is owned exclusively by the Electron app, so
> `dsh plugin --profile desktop …` is refused (`profile "desktop" is managed exclusively by
> the Electron application`). Use the in-app **Plugins** page instead: **Add plugin** →
> paste the package name `dsh-invest` or the absolute path of the **package directory** →
> **Install** → **Enable now**.

> **Never install the repository root locally.** This repo is a pnpm workspace; the
> publishable package lives in `packages/dsh-invest`, while the root only holds a private
> aggregate manifest **without any `dsh` metadata**. If the host reads the root as the
> dependency target it reports
> `profile bundle "dsh-invest" declares no dsh.bundle in its package.json` and **skips the
> entire bundle**: no routes, no sidebar tab — indistinguishable from "not installed". If
> you already installed it that way, repoint the profile dependency at
> `packages/dsh-invest` and restart (or remove and reinstall from the package directory).

## Host version requirement

**This plugin requires DSH ≥ 0.2.0-rc.2** (the floor of its two host UI peers,
`@deepseek-ai/dsh-client-ui-primitives` and `@deepseek-ai/dsh-client-ui-dockkit`).

**On an older host the plugin does not load, silently**: it ships as a bundle, and an
unsatisfied peer makes the host skip the whole thing (`skippedBundles`) — the patch layer is
never loaded, not one line of this plugin runs, and nothing is printed. That is **the host
bundle path's behaviour, and not a degradation this plugin can compensate for**. Both ranges
are written as an **open-ended `>=`** (not `^`): a caret is blocked by the next minor, which
shows up as the plugin vanishing silently when the host takes one version step. Rationale,
evidence and the residual risk are in
[COMPATIBILITY.md §1](../../COMPATIBILITY.md).

## Language and settings

**The panel follows the DSH language setting** (`Settings → General → Language`).
Chinese and English ship with the package, so there is nothing extra to install.
Switching language re-renders the panel immediately — no page refresh.

**Preferences** live on the `Settings → Plugins → dsh-invest` card:

| Preference | Effect |
|---|---|
| When a background session wants the panel | `Switch` (the window moves to the requesting session) or `Ask me` (it stops and waits for approval) |
| Pin to the left sidebar | On by default: the left sidebar keeps an Invest entry that opens the workbench as a full page (DSH's native `sidebar.panellist` + `main` seats). The right-sidebar Invest tab is unchanged |

Preferences are **host-persisted** (not a private store of this plugin), so they follow
you across browsers. On a read-only connection the controls are disabled with an
explanation rather than silently doing nothing.

**Degradation**: without the locale plugin the panel renders in English; without the
settings surface it uses the defaults. Neither makes the tab disappear.

## HTTP seam (optional capability)

The host half registers two **read-only** routes on the shared webServer, **loopback only**
(anything else gets 403):

```bash
curl http://127.0.0.1:<port>/dsh-invest/health   # liveness + build stamp + stage count
curl http://127.0.0.1:<port>/dsh-invest/stages   # the full stage model as JSON
curl 'http://127.0.0.1:<port>/dsh-invest/telemetry?limit=200'  # recent logs/events + counters
```

The interface does **not** depend on these routes: when they are not registered the sidebar
still renders (no data is shown rather than a blank panel). This seam is where real data
will attach later.

### Logs and telemetry

The core no longer calls `console.*` directly: logs go through the host's `ctx.logger`
(falling back to `console` when absent). Host logs and structured events land in
`$DSH_HOME/invest/logs/host-<pid>.jsonl` and `telemetry-<pid>.jsonl` (8 MiB each plus a
`.1` rotation, mode 0600); browser `warn`/`error` records reach
`<workspace>/.dsh/invest/client.log` through `/client-log` (5 MiB plus `.1`).
`GET /telemetry?limit=N` (default 200, max 500) returns the recent in-memory records and
counters; `/health.observability` reports the switches and paths.

Sub-plugins record events through `ctx.investTelemetry` (a frozen narrow face with
`logger/event/snapshot/flush`) and log through the ambient `ctx.logger` — they never
value-import the core implementation. The deployment switches `logLevel` / `telemetry` /
`otlpEndpoint` are non-volatile `Config` fields (so they stay out of the Plugins form).
OTLP is off by default and degrades to local when the host has no `ctx.otel`. Redaction,
retention, and failure rules live in
[`docs/architecture/20-observability.md`](../../docs/architecture/20-observability.md).

## Session binding (the P0a boundary)

`invest_action` routes actions by **agent session**: the host reads
`session.id` / `session.header.cwd` from the tool context, and the browser page reports its
own `sessionId` / `workspace` (from `useSession`) in the `ready` frame. Client capabilities in
`list_actions`, the client-side screenshot action (`chart.screenshot`) and the `/chart` epoch
gate are all session-scoped — a page bound to session A never receives session B's actions.
Host-side actions, conversely, need no page at all (see the next section).

**There is still exactly one page-level shell**: one browser page = one **action-channel** WebSocket = one
`ready` (market data uses a separate `/stream` connection). Therefore

- **two browser pages** (two tabs/windows) have two shells, each bound to its own session, and
  route independently;
- **within one page**, switching sessions is **last binder wins**: the shell re-announces
  itself and the previous session no longer has a client executor in that page. Per-session
  shells are out of scope for P0a.

The `/chart` epoch gate compares per session: a new page for session A only advances A's high
water mark and cannot mark session B's write as stale.

## The three action classes (what actually needs a frontend)

An action's declared `class` answers "can it run with no page bound to this session?":

| class | examples | with no page |
|---|---|---|
| `render` | `chart.screenshot` | fails (`client-unavailable`): the result only exists in rendered pixels |
| `display` | `chart.set_symbol` / `set_timeframe` / `apply_script` | runs and persists; the UI is only its display surface, visible when the user opens the chart page |
| `headless` | accounts / strategies / runs / trading / settings, `chart.get_state` / `list` / `run_script` | runs normally; there is no UI surface |

So a **background session never needs to be brought to the foreground**: apart from
screenshots, `invest_action` calls neither require the panel to be open nor require the
window to be showing the calling session. `list_actions` still opens the panel as a
convenience, but that is a display suggestion — failing to open it only adds a `reminder` and
blocks nothing.

The frontend **subscribes** to those actions: after a `display` action succeeds the host sends a
`display` frame (action name only, no document) and the page re-reads **its own** chart,
applying the market and script studies — so an already-open chart follows a background change
live. With no page connected the notification is silently dropped and the state is still
persisted; on the next mount the page re-seeds the active cell's market from the document and
adds any script studies recorded at the document root.

The `display` notification is a **suggestion**: if the page's re-read fails it only shows a
readable notice and never turns a successful action into a failure.

⚠️ `chart.run_script` / `apply_script` take bars from the **host market surface** (the same
pipeline as the chart status line), which need not match the series on screen bar-for-bar;
the returned `bars` field makes that checkable.

## Development

```bash
pnpm install
pnpm run build          # lib/index.js (host, esm) + lib/client.js (browser, ModuleLoader wrapper)
pnpm run test           # vitest: host on node, browser half on jsdom with a real React renderer
pnpm run typecheck      # tsc --noEmit (src + tests; esbuild bundles but never type-checks)
pnpm run verify         # wiring of both **artifacts** against stand-in host contracts
pnpm run verify:plugin  # package usability (manifest / ModuleLoader id / externals / pack contents)
pnpm run check          # artifact syntax check (node --check)
pnpm run check:all      # the whole chain above — what prepublishOnly and CI run

pnpm run dev:watch      # esbuild watch for both halves; says whether to restart dsh or refresh
pnpm run dev:web        # restart dsh web (kills the old instance) and print the tokenized URL
pnpm run dev:register   # register this directory into a profile (web by default; DSH_PROFILE overrides)
```

See [CONTRIBUTING.md](../../CONTRIBUTING.md) and [AGENTS.md](../../AGENTS.md) (both Chinese).

### Three verification layers

| Command | Runs | Question it answers |
|---|---|---|
| `pnpm run test` | vitest + jsdom, importing `src/**` | **Is the behaviour right**: real rendering, service arrival order, both languages, preferences, error boundary |
| `pnpm run verify` | stand-in host over `lib/**` | **Is the artifact wired up**: banner id, seat keys, `apply` cleanup, routes and access gates |
| `pnpm run verify:plugin` | `pnpm pack` | **Can a user install it**: manifest consistency, declared externals, pack contents |

The `verify` stand-in **deliberately has no React renderer** (it provides only
`createElement`/`Component`), so rendering assertions belong to `test` — writing them in the
stand-in layer only produces assertions that pass unconditionally.

`pnpm run build` runs four **pre-build gates**, each of which catches a failure mode where
esbuild succeeds but the result breaks at runtime or degrades silently:

1. a stray backtick in the CSS template (it ends the template early and esbuild then parses
   the CSS as TS, reporting a syntax error that points nowhere near the cause);
2. duplicate top-level selectors (the later rule silently wins);
3. a theme token the host does **not** declare (the `var()` fails to compute and the whole
   declaration is dropped, so the interface quietly degrades);
4. a class name used in TSX with no rule in the stylesheet (the structure is there, the
   styling is not).

`pnpm run verify` treats both artifacts as plain artifacts and actually calls them against
stand-in host contracts: the host routes and their access gates, `apply`'s registration and
cleanup, the `Config` schema's settings metadata (defaults / volatile / loose), the client
`__ModuleLoader__` factory, all three seat registrations, the stage id sequence
(`discover → research → trade → review`, which is how the merge is proven), and the
**second-mount guard actually taking effect**. Static checks cannot catch a wrong banner id
or a wrong seat key; only calling the code can.

`pnpm run test` covers what that layer structurally cannot: real React rendering, an
already-rendered panel re-rendering when a late service arrives, preference toggles, the
error boundary and its retry, and the settings card staying absent while the namespace is
unserved.

Publishing runs the whole `check:all` chain first (build → types → artifact syntax →
artifact behaviour → behaviour tests → package usability), so what lands on npm
is always fresh and verified.

`prepublishOnly` runs `build` + `verify` + `check`, so whatever lands on npm is fresh and
verified.

### Layout

```
src/index.ts                 host half: read-only routes + apply
src/config.ts                entry config schema (source of the Plugins-page form)
src/shared/prefs.ts          runtime source of truth for preferences (fields/values/defaults)
src/shared/stages.ts         the stage model (bilingual, single source of truth for both halves)
src/shared/locale.ts         locale ids and the bilingual text type
src/client/index.ts          browser half: tab registration + language and settings wiring
src/client/components/       interface components (panel / tab root / settings card / boundary)
src/client/settings.ts       preference store (sync, optimistic echo, rollback)
src/client/styles.ts         scoped stylesheet (container queries)
src/client/types.ts          minimal restatement of the host contract
locale/{zh,en}.json          plugin display metadata (read by the plugin manager)
scripts/build.mjs            dual-entry build + four pre-build gates + artifact self-check
scripts/esbuild-config.mjs   the esbuild config shared by build and watch
scripts/verify.mjs           wiring verification of both artifacts
scripts/verify-plugin.mjs    package usability verification
scripts/{watch,web,register}.mjs  the development loop
tests/                       vitest (host on node, client half on jsdom)
cordis.patch.yml             the bundle patch that inserts the plugin row into a profile
```

## Design notes

- **`sidebarRightTabs` is reached through a dynamic `ctx.inject`, not the static `inject`
  array.** A cordis static `inject` only has one meaning — required — so declaring it means
  waiting for the service, and that wait blocks the entire client startup chain (the whole
  Web UI fails to come up). The sidebar service does arrive, just after `apply`; sampling it
  once with `ctx.get()` misses it (a late service then never registers and nothing reports
  it), so dynamic injection is the only shape that is right in both directions. `slots` is a
  core service of the shell, so it stays in the static `inject` and `ctx.slots` is a legal
  property access.
- **Every top-level stylesheet selector is a `.dsh-invest-*` class.** This is a panel inside
  the host interface, so a bare element selector or a colliding class would pollute all of
  DSH. Responsive rules use **container queries**, never viewport media queries: the panel is
  a sidebar column whose width follows collapse and drag, while the viewport does not move.
- **Two host UI peers, ranged `>=0.2.0-rc.2`.** Declaring them switches on the harness's
  plugin compatibility preflight — that is also the only way to express "do not install below
  0.2.0-rc.2", and the price is that an older host **skips the plugin silently** (see "Host
  version requirement" above). The service surfaces are still reached through optional seams
  and re-proved at the point of use; a primitive is value-imported only where it is genuinely
  used (today, the window's close icon), and that import **must be real** — declaring a peer
  without using it only makes the preflight read us in exchange for nothing. `dockkit`
  (`DockSurface`) is the next consumer; its acceptance checklist against the host's behaviour
  is architecture doc 04 §2.6.9.
- **`ctx.inject` never blocks on an optional capability.** `sidebarRightTabs`, `locale` and
  `configForms` are all deferred, and each is re-proved before use; a missing one degrades
  (no tab / English / default preferences) instead of leaving the fiber pending.
- **The interface issues no requests.** While the backend is not ready there is no point
  inventing loading/error branches, and it cannot go blank because a route is missing.
- **Both halves share one stage model.** Writing it twice does not cost a few extra lines; it
  costs drift that is visible in the interface and invisible in the code.

## License

[MIT](./LICENSE)
