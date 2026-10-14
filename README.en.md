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

An investment runs through four stages from lead to review. This plugin puts those four
stages on one page in the right sidebar:

| # | Stage | The question it answers | Artifacts |
|---|---|---|---|
| 1 | 发现 `discover` | Which names deserve a place in the watchlist? | watchlist, lead sources, screening rules |
| 2 | 研究 `research` | What is the business, and what is it worth? | fundamentals notes, peer comparison, valuation range |
| 3 | 交易 `trade` | Buy or not, how much, at what price — and when do you admit you were wrong? | thesis and invalidation, target weight, tranche plan, fills and cost basis, tracking list, rebalancing log |
| 4 | 复盘 `review` | Did the P&L come from judgement or luck? What changes next time? | attribution log, mistake list, revised rules |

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
| Preferences on the Plugins page (artifacts / mistakes / density) | ✅ |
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
# plugin manager instead, see below)
dsh plugin --profile <profile> add /path/to/dsh-invest
```

Restart DSH and hard-refresh the page afterwards (the host half is a Node module and does
not reload with the page). A tab named `invest` appears in the right sidebar; if it does not
open by itself, pick it from the sidebar tab pills.

> **DSH Desktop users**: the `desktop` profile is owned exclusively by the Electron app, so
> `dsh plugin --profile desktop …` is refused (`profile "desktop" is managed exclusively by
> the Electron application`). Use the in-app **Plugins** page instead: **Add plugin** →
> paste the package name `dsh-invest` or a local absolute path → **Install** → **Enable now**.

## Language and settings

**The panel follows the DSH language setting** (`Settings → General → Language`).
Chinese and English ship with the package, so there is nothing extra to install.
Switching language re-renders the panel immediately — no page refresh.

**Preferences** live on the `Settings → Plugins → dsh-invest` card:

| Preference | Effect |
|---|---|
| Artifacts | Whether each stage lists what it must produce |
| Common mistakes | Whether each stage lists what it most often gets wrong |
| Density | Comfortable / compact (compact tightens spacing so more stages fit) |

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
```

The interface does **not** depend on these routes: when they are not registered the sidebar
still renders (no data is shown rather than a blank panel). This seam is where real data
will attach later.

## Development

```bash
npm install
npm run build          # lib/index.js (host, esm) + lib/client.js (browser, ModuleLoader wrapper)
npm run test           # vitest: host on node, browser half on jsdom with a real React renderer
npm run coverage       # the same, plus the coverage ratchet (100% statements/lines)
npm run typecheck      # tsc --noEmit (src + tests; esbuild bundles but never type-checks)
npm run verify         # wiring of both **artifacts** against stand-in host contracts
npm run verify:plugin  # package usability (manifest / ModuleLoader id / externals / pack contents)
npm run check          # artifact syntax check (node --check)
npm run check:all      # the whole chain above — what prepublishOnly and CI run

npm run dev:watch      # esbuild watch for both halves; says whether to restart dsh or refresh
npm run dev:web        # restart dsh web (kills the old instance) and print the tokenized URL
npm run dev:register   # register this directory into a profile (web by default; DSH_PROFILE overrides)
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) and [AGENTS.md](./AGENTS.md) (both Chinese).

### Three verification layers

| Command | Runs | Question it answers |
|---|---|---|
| `npm run test` | vitest + jsdom, importing `src/**` | **Is the behaviour right**: real rendering, service arrival order, both languages, preferences, error boundary |
| `npm run verify` | stand-in host over `lib/**` | **Is the artifact wired up**: banner id, seat keys, `apply` cleanup, routes and access gates |
| `npm run verify:plugin` | `npm pack` | **Can a user install it**: manifest consistency, declared externals, pack contents |

The `verify` stand-in **deliberately has no React renderer** (it provides only
`createElement`/`Component`), so rendering assertions belong to `test` — writing them in the
stand-in layer only produces assertions that pass unconditionally.

`npm run build` runs four **pre-build gates**, each of which catches a failure mode where
esbuild succeeds but the result breaks at runtime or degrades silently:

1. a stray backtick in the CSS template (it ends the template early and esbuild then parses
   the CSS as TS, reporting a syntax error that points nowhere near the cause);
2. duplicate top-level selectors (the later rule silently wins);
3. a theme token the host does **not** declare (the `var()` fails to compute and the whole
   declaration is dropped, so the interface quietly degrades);
4. a class name used in TSX with no rule in the stylesheet (the structure is there, the
   styling is not).

`npm run verify` treats both artifacts as plain artifacts and actually calls them against
stand-in host contracts: the host routes and their access gates, `apply`'s registration and
cleanup, the `Config` schema's settings metadata (defaults / volatile / loose), the client
`__ModuleLoader__` factory, all three seat registrations, the stage id sequence
(`discover → research → trade → review`, which is how the merge is proven), and the
**second-mount guard actually taking effect**. Static checks cannot catch a wrong banner id
or a wrong seat key; only calling the code can.

`npm run test` covers what that layer structurally cannot: real React rendering, an
already-rendered panel re-rendering when a late service arrives, preference toggles, the
error boundary and its retry, and the settings card staying absent while the namespace is
unserved.

Publishing runs the whole `check:all` chain first (build → types → artifact syntax →
artifact behaviour → behaviour tests + coverage → package usability), so what lands on npm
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
- **No `@deepseek-ai/dsh-*` dependency.** Depending on one would switch on the harness's
  plugin compatibility preflight, which reviews only that family of peers — and the plugin
  would stop being loadable on every dsh version. The services are reached through the
  optional seams and re-proved at the point of use instead. See
  [COMPATIBILITY.md](./COMPATIBILITY.md).
- **`ctx.inject` never blocks on an optional capability.** `sidebarRightTabs`, `locale` and
  `configForms` are all deferred, and each is re-proved before use; a missing one degrades
  (no tab / English / default preferences) instead of leaving the fiber pending.
- **The interface issues no requests.** While the backend is not ready there is no point
  inventing loading/error branches, and it cannot go blank because a route is missing.
- **Both halves share one stage model.** Writing it twice does not cost a few extra lines; it
  costs drift that is visible in the interface and invisible in the code.

## License

[MIT](./LICENSE)
