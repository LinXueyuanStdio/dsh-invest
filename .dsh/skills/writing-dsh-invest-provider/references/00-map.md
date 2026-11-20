# 00 · 契约地图

这页只回答一个问题：**dsh-invest 开放给 provider 的面有哪些、每个面的契约在哪一行。**
路线图在 [`01-decide.md`](./01-decide.md)，manifest 怎么写在 [`03-venue.md`](./03-venue.md)。

> **所有引用都是仓库根相对路径 + 行号**（形如 `packages/dsh-invest/src/host/invest/runtime.ts:143-148`），核实于 2026-11-18。
> 行号会随代码漂移，所以它只是「去哪找」，不是「内容是什么」。

## 0 · 什么叫公开契约

**公开契约 = `packages/dsh-invest/src/index.ts` 的导出 + `packages/dsh-invest/package.json`
的 `exports` 子路径。** 不在那两处的符号（`projectVenue`、`sourceInfoOf`、`venueInfoOf`、
内部投影类型…）**一律视为核心内部实现**：不写进这个技能，插件里也别用。

这条判据能一次性挡住「照着旧文档写出一个不存在的 API」这类事故 —— 本技能历史上就写过
`provideDetail`（已删除）和 `projectSource`（从来不存在）。

## 1 · 包的五个代码入口

| 入口 | 解析到 | 谁能 value-import | 给什么 |
|---|---|---|---|
| `dsh-invest` | `lib/index.js` / `lib/index.d.ts` | ❌ 只能 `import type` | host 契约类型（导出清单见 §9） |
| `dsh-invest/client` | `lib/client.js` | ❌ 运行期入口，value-import 会把核心打进你的产物 | 浏览器半本体 + `observePanelVisibility` |
| `dsh-invest/client/service` | 类型桶 | ✅ 但只有类型（`export type *`） | 浏览器半契约类型：`InvestWorkbenchServiceLike`、watchlist、chart 14 接缝 |
| `dsh-invest/identity` | `lib/identity.js` | ✅ **值是合法的** | `marketKey` / `marketOfKey` / `parseInstrument` / `venueId` / `MARKET_FAMILIES` |
| `dsh-invest/testing` | `lib/testing.js` | ✅ **值是合法的** | `describeVenue` / `assertVenue` manifest 一致性套件 |

出处：`packages/dsh-invest/package.json:8-32`；身份入口的例外理由写在
`packages/dsh-invest/src/identity.ts:1-9`（`marketKey` 只许有一处拼法）；
纯度门在 `packages/dsh-invest/src/client/service.ts:9-15`。

`dsh-invest/locale/*.json` 与 `./package.json` 是数据入口，不是代码。

## 2 · host 半：`ctx.invest` 的 12 个成员

`InvestSeam = Pick<InvestRuntime, …>`（`packages/dsh-invest/src/host/invest/runtime.ts:143-148`），
提供出去的是**冻结的窄面**，不是 runtime 本身（`packages/dsh-invest/src/host/invest/index.ts:53-72`）。

| 成员 | 你用它做什么 | 契约 |
|---|---|---|
| `provideVenue(m) → VenueHandle` | 注册**一个** venue（可调用撤销；`.replace(m)` 原子换 caps） | `host/invest/runtime.ts:62-65,553-648` |
| `provideVenues(ms) → () => void` | 批量注册；整批校验/投影/提交，坏一个不留半批 | `host/invest/runtime.ts:522-551` |
| `venues()` | 读回自己的投影（**detail-only 源不在其中**） | `host/invest/runtime.ts:650-659` |
| `features` | 只增不减的能力清单，`includes()` 探测 | `host/invest/runtime.ts:369-381` |
| `credentialStore(opts)` | 造一份**你自己的**凭据存储（官方凭据域 + 启动环境兜底） | `host/invest/runtime.ts:93-99`；`host/trading/credentials.ts:288-357` |
| `provideProviderConfig(backend)` | 注册配置卡片的后端（字段声明 + 读写） | `host/invest/runtime.ts:100-105`；`shared/provider-config.ts:72-84` |
| `providerConfigs()` | 读**所有** provider 的配置后端 | `host/invest/runtime.ts:107,741` |
| `credentials` | 官方凭据域的接缝（引用 + 记录读写） | `host/invest/runtime.ts:108-109`；`host/trading/credentials.ts:95-110` |
| `provideDataset(p)` / `provideDatasets(ps)` | 注册一次命名、参数化的 JSON 数据面 | `host/invest/runtime.ts:110-124,743-751` |
| `datasets()` | 读回 dataset 目录（地板已取过） | `host/invest/runtime.ts:121-122,753` |
| `homeDir` | 宿主编译好的 `$DSH_HOME`；**别自己再读环境变量** | `host/invest/runtime.ts:125-131,395` |

**刻意不在 seam 上**：`sources` / `revision`（走 §3 的 `investMarket`）、`stats` / `dispose` /
`venueObjects` / `streamOf` / `datasetOf`（核心内部）。厂商插件拿不到「关掉自己」或宿主取数对象。

## 3 · host 半：其它可消费的 `ctx` 服务

| 服务 | 谁 provide | 契约 | 给你什么 |
|---|---|---|---|
| `investMarket` | 核心 | `packages/dsh-invest/src/host/invest/index.ts:26-30,88-97` | 只读 `venues()` / `sources()` / `revision()` —— 看**别的**插件注册了什么 |
| `investActions` | 核心 | `host/actions/invest-actions.ts:34-41`；`shared/actions/registry.ts:17-30` | 注册 agent/CLI 动作，最终落到唯一工具 `invest_action`（`host/actions/tool.ts:104`） |
| `investWatchlists` | 核心 | `shared/watchlist.ts:411-460`（`registerQuoteSource` 在 `:456`） | 自选文档 + 行情来源（**数据**归你，界面别抢） |
| `investIndicatorEngines` | 核心（双半都有） | `shared/indicator/registry.ts:19-35` | 按语言注册脚本指标引擎，`id === language` |
| `investBacktestEngines` | 核心 | `host/backtest/engines.ts:14-20`；`shared/backtest/engines.ts:22,83` | 注册回测引擎。⚠️ **引擎类型没有公开导出**，只能结构重述 |
| `investRiskRules` | 核心 | `host/trading/risk.ts:73,110-113` | 注册下单前的风控规则 |
| `investTelemetry` | 核心 | `shared/observability.ts:153-162` | `logger(ns)` / `event()` / `snapshot()`；见 `docs/architecture/20-observability.md` |

消费方式统一是动态注入 + 形状再证（静态 `inject` 只有 `['invest']`，见 [`10-client.md`](./10-client.md) §1）：

```ts
ctx.inject(['investActions'], (injected) => {
  const registry = injected.get('investActions') as { register(a: InvestAction): () => void };
  return ctx.effect(() => registry.register(myAction), 'acme:action');
});
```

## 4 · 浏览器半：`ctx.invest` 的表面

契约：`packages/dsh-invest/src/client/invest/types.ts:244-315`；
实现：`packages/dsh-invest/src/client/invest/service.ts:370-420`。

| 成员 | 注册什么 | 契约 |
|---|---|---|
| `registerWindowType` / `registerWidget` / `registerDataView` | 工作台窗口 / 磁贴 / 数据视图 | `client/invest/types.ts:288-293`；描述符 `client/invest/types.ts:202-236` |
| `openWindow` / `closeWindow` / `focusWindow` / `updateWindow` | 窗口几何与显隐 | `client/invest/service.ts:331-406` |
| `setActiveInstrument` / `getSnapshot` / `subscribe` | 联动标的面 | `client/invest/service.ts:407-420` |
| `watchlist` | 列 / 行动作 / 详情页 / 面板视图 / 事件 | `client/invest/watchlist.ts:141-167` |
| `nav` | 一级页面（`id` 就是路径） | `client/invest/nav.ts:85-112` |
| `instrumentDetail` | 详情页模板 + 8 个插槽 + 全局实例 | `client/instrument/types.ts:191-207,400-432` |
| `providerConfigPanels` | 自定义配置面板（优先于通用表单） | `shared/provider-config.ts:96-108` |
| `data` | dataset 的**推送**订阅面（没有 `read`） | `client/data-api.ts:41-54` |
| `onboarding` | 请求重开首次引导 | `client/onboarding-request.ts:14-22` |
| `pages` | **页面栈**：注册整页 + 按 kind 压栈 / 退栈（见 [`10-client.md`](./10-client.md) §10） | `client/invest/types.ts:272-276`；实现 `client/invest/pages.ts:57-73` |
| `charts` | 浏览器直连图表 provider + 周期表 | `client/chart/provider-registry.ts:31-42` |
| `chart` | 14 个图表接缝（见 [`10-client.md`](./10-client.md)） | `shared/chart-contributions/types.ts:313-328` |
| `registrations()` | 诊断快照（窗口/磁贴/数据视图三类注册表） | `client/invest/service.ts:383-387` |

## 5 · 两张 feature 表（探测用，不比较版本号）

- **host**（`host/invest/runtime.ts:369-381`，11 个）：
  `manifest` `provideVenue` `provideVenues` `catalog` `history` `snapshot` `stream` `detail`
  `lake` `execution` `datasets`
- **client**（`client/invest/service.ts:58-121`，33 个）：
  `windowType` `widget` `dataView` `windowGeometry` `linkInstrument` `global` `scopeGlobal`
  `watchlist` `nav` `instrumentDetail` `instrumentDetailFactory` `instrumentDetailTemplate`
  `instrumentDetailSlots` `instrumentDetailGlobal` `chartProvider` `chartPanel` `chartAction`
  `chartIcon` `symbolRanking` `chartState` `chartType` `nativeIndicator` `rendererLayer`
  `layout` `legendAction` `legendCallout` `defaultEngine` `attachment` `keybinding` `marks`
  `onboarding` `datasets` `pages`

两条必读：

1. **`features` 混着两种词汇**：切面名（`catalog`…）与方法名（`provideVenue`…）。
   `credentialStore` / `provideProviderConfig` / `providerConfigs` / `credentials` / `homeDir`
   **不在表里**，只能用 `typeof` 探测（`integrations/dsh-invest-provider-binance/src/index.ts:201,258` 就是这么做的）。
2. **两半都有一个叫 `datasets` 的字符串，语义不同**：host 是注册表，client 是只推送的订阅面。

## 6 · manifest 怎么变成 wire（别把两行混起来）

`/sources` 返回的是**两种行**（`packages/dsh-invest/src/host/sources/project.ts:28-93`）：

| 行 | 有这些字段 | 你的 manifest 字段 |
|---|---|---|
| source 行（`PluginSourceInfo`） | `id` `label` `description` `icon` `links` `assetClass` `marketType` `order` `dynamicScreen` `defaultInstrument` `aliases` `builtin` `venue`（**单数**，可有可无） | 顶层 |
| venue 行 | `id` `timeframes` `maxLimit` `displayName` `requiresApiKey` `marketType` `markets` `defaultMarket` `clock` `symbolIcon` `capabilities` `caps` | 本 venue |

`icon`/`defaultInstrument`/`dynamicScreen`/`links` 是 **source 级**，不是 venue 级；
venue 级的是 `symbolIcon`（图标 URL 模板 `{ticker}` / `{base}`）。
`maxLimit = pageSize ?? 5000`；`timeframes` 是 Vela 拼法（`1/5/…/D/W/M`）；
`clock` 只在**所有**声明市场时钟逐字一致时才投影到 venue 行（`host/invest/project.ts:121-126`）。

## 7 · 八处非对称（代码就是这样，没人写下来）

1. **`provideProviderConfig` 会抛**：没装配注册表时抛错，其余 seam 成员是降级告警
   （`host/invest/runtime.ts:733-739` 对比 `host/invest/index.ts:73-75`）。注册它要 try/catch。
2. **`providerConfigs()` 返回别人**：拿到的是 `ProviderConfigBackend`（带 `read`/`write`），
   不是脱敏投影 —— 脱敏只发生在 HTTP/动作路径（`host/invest/provider-config-routes.ts:98-113`）。
   别去读别人的 secret。
3. **`features` 的 `datasets` 两半语义不同**（§5）。
4. **`ctx.invest.chart.list()` / `.subscribe()` 运行时在、类型里没有**
   （`client/chart/contributions/registry.ts:103-107` vs `shared/chart-contributions/types.ts:313-328`）。
5. **`chart.icon` 不可点击**：它只把一段 `<svg>` 注册进 Vela 的图标表，靠 `id` 被动作引用
   （`shared/chart-contributions/types.ts:210-213`）。要按钮请用 `action`。
6. **`watchlist.registerDetailTab` 会桥接进详情页**，且桥接对象是合成数据
   （`client/invest/watchlist.ts:313-327`）。它不是「只加一个自选页 tab」。
7. **页面栈只画在右栏 tab 席位**：`PageSeat` 有 `'tab' | 'main'`，但核心只在 tab 挂
   `PageStackView`。从左栏全局面板压栈 = 压进一个没在渲染的栈，症状是「点了没反应」
   （`packages/dsh-invest-market/src/client/index.tsx:152-154`）。
8. **插件详情页靠 `PROVIDER_CATALOG` 接线，不是靠 provider 自己注册**：漏登记的包不报错，
   只是没有分组行 / coverage / 文档链接（行页由核心按那张表自动注册，
   `client/plugin-page.tsx:810-821`）。有配置后端的包还要置 `configurable: true`，
   否则插件页里永远没有字段区（`client/plugin-page.tsx:670-673,684`）。

## 8 · 不要照着这几处文档写（已与代码相反）

- `docs/architecture/03-core-plugin.md:49-64` 描述的是 `ctx.invest` 的**读** API，实际是注册面。
- `docs/architecture/15-cache-and-architecture.md:1681` 说 host `ctx.invest`「还不存在」，它早就存在。
- `docs/architecture/17-data-source-plugins.md:181-185` 说「数据路径没接进插件」，早已接上。
- `docs/architecture/06-plugin-contract.md` 的 §6.6 用的是旧 `accepts({venue, ticker})` 与三个
  section；真身是 `DetailTarget{venue, symbol}` + 四个 section。
  该文其余部分（§6.5 图表 14 接缝）仍然准确。

## 9 · 契约类型从哪 import

不要背清单：`packages/dsh-invest/src/index.ts:195-395` 就是全部。按组看：

| 组 | 常见类型 |
|---|---|
| manifest / 投影 | `VenueManifest` `Facets` `*Facet` `*Caps` `HistoryQuery` `BarPage` `SymbolRow` `EgressPort` `VenueInfo` `VenueCaps` |
| 身份 / 行情 | `Bar` `DataKind` `Timeframe` `Resolution` `MarketCalendar` `VenueClock` `InstrumentRef` `SeriesKey` `MarketKey` |
| 流 | `StreamCaps` `StreamFacet` `ConnectionDriver` `ConnectionInit` `StreamSpec` `StreamFrame` |
| 详情 | `DetailFacet` `DetailTarget` `DetailResult` `NewsFeed` `ProfileDocument` `DepthSnapshot` `DetailLive` |
| 执行 | `ExecutionFacet` `ExecutionMode` `TradingExecutor` `ExecutorScope` `ExchangeAdapter` `ExchangeCredentialField` |
| dataset | `DatasetProvider` `DatasetReadContext` `DatasetSubscribeContext` `DatasetInfo` |
| 配置 | `ProviderConfigBackend` `ProviderConfigField` `ProviderConfigView` |
| 动作 | `InvestAction` `ActionRunContext` `ActionResult` `InvestActionInfo` |
| 湖 | `BarSource` `BarPage`(湖的分页版) `MarketCalendar` `VenueErrorKind` |

⚠️ 三类**没有**公开导出的东西，需要时只能结构重述或本地转换：

- `VenueDriver` —— `LakeFacet.create` 的返回（`packages/dsh-invest/src/shared/lake/driver.ts:113`）。
  先例：`integrations/dsh-invest-provider-binance/src/shared/manifest.ts` 的 lake 段。
- `BacktestEngine` —— （`packages/dsh-invest/src/shared/backtest/engines.ts:83`）。见 [`11-engines.md`](./11-engines.md)。
- `EpochMs` 与它的构造器 `epochMs()` —— （`packages/dsh-invest/src/shared/market/time.ts:27,37`）。
  所以 `Bar.eventTime` 在 provider 里只能本地转换：
  `Math.floor(t) as unknown as Bar['eventTime']`（先例
  `integrations/dsh-invest-provider-tencent-finance/src/host/lake-types.ts:31-33`）。
