# 00 · 契约地图

这页只回答一个问题：**dsh-invest 开放给 provider 的面有哪些、每个面的契约在哪一行。**
路线图在 [`01-decide.md`](./01-decide.md)，manifest 怎么写在 [`03-venue.md`](./03-venue.md)。

> **所有引用都是仓库根相对路径 + 行号**（形如 `packages/dsh-invest/src/host/invest/runtime.ts:72-177`），核实于 2026-11-27。
> 行号会随代码漂移，所以它只是「去哪找」，不是「内容是什么」。

## 0 · 什么叫公开契约

**公开契约 = `packages/dsh-invest/src/index.ts` 的导出 + `packages/dsh-invest/package.json`
的 `exports` 子路径。** 不在那两处的符号（`projectVenue`、`sourceInfoOf`、`venueInfoOf`、
内部投影类型、mux wire…）**一律视为核心内部实现**：不写进这个技能，插件里也别用。

这条判据能一次性挡住「照着旧文档写出一个不存在的 API」这类事故 —— 本技能历史上就写过
`provideDetail`（已删除）、`projectSource`（从来不存在）、`registerQuoteSource`（2026-11-26 删除，
报价改走 manifest 的 `quote` 切面）、detail 的 `depth` section（已删除，盘口走 stream 的 `orderbook`）。

## 1 · 包的五个代码入口

| 入口 | 解析到 | 谁能 value-import | 给什么 |
|---|---|---|---|
| `dsh-invest` | `lib/index.js` / `lib/index.d.ts` | ❌ 只能 `import type` | host 契约类型（导出清单见 §9） |
| `dsh-invest/client` | `lib/client.js` | ❌ 运行期入口，value-import 会把核心打进你的产物 | 浏览器半本体 + `observePanelVisibility` |
| `dsh-invest/client/service` | 类型桶（`export type *`） | ✅ 但只有类型 | 浏览器半契约类型：`InvestWorkbenchServiceLike`、watchlist、`instrument/types`、chart 接缝 |
| `dsh-invest/identity` | `lib/identity.js` | ✅ **值是合法的** | `marketKey` / `marketOfKey` / `parseInstrument` / `venueId` / `MARKET_FAMILIES` |
| `dsh-invest/testing` | `lib/testing.js` | ✅ **值是合法的** | `describeVenue` / `assertVenue` manifest 一致性套件 |

出处：`packages/dsh-invest/package.json:8-32`；身份入口的例外理由写在
`packages/dsh-invest/src/identity.ts:1-9`（`marketKey` 只许有一处拼法）；
纯度门在 `packages/dsh-invest/src/client/service.ts:1-16`。

`dsh-invest/locale/*.json` 与 `./package.json` 是数据入口，不是代码。

## 2 · host 半：`ctx.invest` 的 15 个成员

`InvestSeam = Pick<InvestRuntime, …>`（`packages/dsh-invest/src/host/invest/runtime.ts:170-177`），
提供出去的是**冻结的窄面**，不是 runtime 本身（`packages/dsh-invest/src/host/invest/index.ts:57-97`）。

| 成员 | 你用它做什么 | 契约 |
|---|---|---|
| `provideVenue(m) → VenueHandle` | 注册**一个** venue（可调用撤销；`.replace(m)` 原子换 caps） | `host/invest/runtime.ts:65-69,614-709` |
| `provideVenues(ms) → () => void` | 批量注册；整批校验/投影/提交，坏一个不留半批 | `host/invest/runtime.ts:583-612` |
| `venues()` | 读回自己的投影（**detail-only 源不在其中**） | `host/invest/runtime.ts:711-720` |
| `features` | 只增不减的能力清单，`includes()` 探测（12 项，见 §5） | `host/invest/runtime.ts:422-435` |
| `credentialStore(opts)` | 造一份**你自己的**凭据存储（官方凭据域 + 工作区 `.env` + 启动环境） | `host/invest/runtime.ts:115-116,450-451` |
| `provideProviderConfig(backend)` | 注册配置卡片的后端（字段声明 + 读写） | `host/invest/runtime.ts:121,811-817` |
| `providerConfigs()` | 读**所有** provider 的配置后端（不是脱敏视图） | `host/invest/runtime.ts:122-123,819` |
| `credentials` | 官方凭据域的接缝（`resolve` / `describe` / 记录读写） | `host/invest/runtime.ts:125` |
| `provideDataset(p)` / `provideDatasets(ps)` | 注册命名、参数化的 JSON 数据面 | `host/invest/runtime.ts:134-136,821-829` |
| `datasets()` | 读回 dataset 目录（地板已取过） | `host/invest/runtime.ts:138,831` |
| `provideScene(declaration)` | 应用插件声明一个语义槽位（`market:global` 这类） | `host/invest/runtime.ts:146,835-846`；`shared/invest/scene.ts:46-84` |
| `provideSceneBinding(binding)` | dataset provider 自荐「我能供这个场景的这一版」 | `host/invest/runtime.ts:148,848-851`；`shared/invest/scene.ts:86-126` |
| `scenes()` | 读回场景投影（id / version / title / 候选） | `host/invest/runtime.ts:150,853-858` |
| `homeDir` | 宿主编译好的 `$DSH_HOME`；**别自己再读环境变量** | `host/invest/runtime.ts:159,454` |

**刻意不在 seam 上**：`sources` / `revision` / `instrumentIdOf`（走 §3 的 `investMarket`）与
`stats` / `dispose` / `venueObjects` / `streamOf` / **`quoteOf`** / `datasetOf` / `sceneRegistry` /
`detailProviders` / `lakeFactories`。厂商插件拿不到「关掉自己」、宿主取数对象，也读不到别人的切面。

## 3 · host 半：其它可消费的 `ctx` 服务

| 服务 | 谁 provide | 契约 | 给你什么 |
|---|---|---|---|
| `investMarket` | 核心 | `host/invest/index.ts:26-34,88-98` | 只读 `venues()` / `sources()` / `revision()` —— 看**别的**插件注册了什么 |
| `investActions` | 核心 | `host/actions/invest-actions.ts:41`；`shared/actions.ts` | 注册 agent/CLI 动作，最终落到唯一工具 `invest_action` |
| `investWatchlists` | 核心 | `shared/watchlist.ts:409-456` | 自选文档 CRUD + `getQuotes`（委托给通用报价面） |
| `investIndicatorEngines` | 核心（双半都有） | `shared/indicator/registry.ts` | 按语言注册脚本指标引擎，`id === language` |
| `investBacktestEngines` | 核心 | `host/backtest/engines.ts`；`shared/backtest/engines.ts` | 注册回测引擎。⚠️ **引擎类型没有公开导出**，只能结构重述 |
| `investRiskRules` | 核心 | `host/trading/risk.ts` | 注册下单前的风控规则 |
| `investTelemetry` | 核心 | `shared/observability.ts` | `logger(ns)` / `event()` / `snapshot()`；见 `docs/architecture/20-observability.md` |

**报价不是注册面。** 2026-11-26 起自选报价走通用报价面：`manifest.facets.quote`（批量）→ 缺的 id
落到 ticker 聚合（stream 首帧）→ 再兜底走 bars（`host/quotes/service.ts:1-6,80-140`、
`host/quotes/ticker-aggregator.ts:1-20`、`packages/dsh-invest/src/index.ts:4500-4539`）。旧的
`WatchlistService.registerQuoteSource` 已删除（`shared/watchlist.ts:329-336` 只剩一个残留类型）。

消费方式统一是动态注入 + 形状再证（静态 `inject` 只有 `['invest']`，见 [`10-client.md`](./10-client.md) §1）：

```ts
ctx.inject(['investActions'], (injected) => {
  const registry = injected.get('investActions') as { register(a: InvestAction): () => void };
  return ctx.effect(() => registry.register(myAction), 'acme:action');
});
```

## 4 · 浏览器半：`ctx.invest` 的表面

契约：`packages/dsh-invest/src/client/invest/types.ts:246-348`；
实现：`packages/dsh-invest/src/client/invest/service.ts:370-420`。

| 成员 | 注册什么 | 契约 |
|---|---|---|
| `registerWindowType` / `registerWidget` / `registerDataView` | 工作台窗口 / 磁贴 / 数据视图 | `client/invest/types.ts:322-326` |
| `openWindow` / `closeWindow` / `focusWindow` / `updateWindow` | 窗口几何与显隐 | `client/invest/service.ts` |
| `setActiveInstrument` / `getSnapshot` / `subscribe` | 联动标的面 | `client/invest/service.ts` |
| `watchlist` | 列 / 行动作 / 详情页 / 面板视图 / 事件 | `client/invest/watchlist.ts:141-167` |
| `nav` | 一级页面（`id` 就是路径） | `client/invest/nav.ts` |
| `instrumentDetail` | **标的详情服务面**：全局实例 + 工厂 + `templates` + `slots` 两张注册表 | `client/instrument/types.ts:205-220,416-450`；见 [`10-client.md`](./10-client.md) §7 |
| `openInstrument(id, template?)` | 打开详情的入口（压页面栈；没有 `pages` 时返回 false，调用方自己回退） | `client/invest/service.ts:397-409` |
| `quotes?` | 批量报价**订阅**面（自选/资产共用） | `client/quotes-api.ts:15-47` |
| `pages?` | 页面栈：注册整页 + 按 kind 压栈/退栈 | `client/invest/types.ts:280-285` |
| `data?` | dataset 的**推送**订阅面（没有 `read`） | `client/data-api.ts` |
| `providerConfigPanels` | 自定义配置面板（优先于通用表单） | `packages/dsh-invest/src/shared/provider-config.ts:92-114` |
| `onboarding` | 请求重开首次引导 | `client/onboarding-request.ts` |
| `update?` | 插件更新检查/安装面 | `client/update/types.ts` |
| `report(event, fields)` | 浏览器侧行为事件（只收标量） | `client/invest/types.ts:312` |
| `charts` | 图表 provider 发现面 + 周期表 | `client/chart/provider-registry.ts` |
| `chart` | 图表接缝（见 [`10-client.md`](./10-client.md) §6） | `shared/chart-contributions/types.ts` |

## 5 · 两张 feature 表（探测用，不比较版本号）

- **host**（`host/invest/runtime.ts:422-435`，12 个）：
  `manifest` `provideVenue` `provideVenues` `catalog` `history` `snapshot` `stream` `detail`
  `lake` `execution` `datasets` `scenes`
- **client**（`client/invest/service.ts:58-131`，33 个）：
  `windowType` `widget` `dataView` `windowGeometry` `linkInstrument` `scopeGlobal` `update`
  `watchlist` `nav` `instrumentDetail` `instrumentDetailFactory` `instrumentDetailTemplate`
  `instrumentDetailSlots` `instrumentDetailGlobal` `chartProvider` `chartPanel` `chartAction`
  `chartIcon` `symbolRanking` `chartState` `chartType` `nativeIndicator` `rendererLayer`
  `layout` `legendAction` `legendCallout` `defaultEngine` `attachment` `keybinding` `marks`
  `onboarding` `datasets` `pages`

三条必读：

1. **`features` 混着两种词汇**：切面名（`catalog`…）与方法名（`provideVenue`…）。
2. **host 表里没有 `quote`**，也没有 `provideScene` / `provideSceneBinding`；**client 表里没有
   `quotes`**，也没有 `providerConfigPanels` / `openInstrument` / `report`。这些只能用
   `typeof ctx.invest.X === …` 探测（Binance 探测 `credentialStore` 就是这么做的：
   `integrations/dsh-invest-provider-binance/src/index.ts`）。
3. **两半都有一个叫 `datasets` 的字符串，语义不同**：host 是注册表，client 是只推送的订阅面。

## 6 · manifest 怎么变成 wire（别把两行混起来）

`/sources` 返回的是**两种行**（`packages/dsh-invest/src/host/sources/project.ts:86-96`）：

| 行 | 有这些字段 | 你的 manifest 字段 |
|---|---|---|
| source 行（`PluginSourceInfo`） | `id` `label` `description` `icon` `links` `assetClass` `marketType` `plugin` `order` `dynamicScreen` `defaultInstrument` `aliases` `builtin` `venue`（**单数**，可有可无） | 顶层 |
| venue 行 | `id` `timeframes` `maxLimit` `displayName` `plugin` `markets` `defaultMarket` `requiresApiKey` `clock` `symbolIcon` `capabilities` `caps` | 本 venue |

`icon`/`defaultInstrument`/`dynamicScreen`/`links` 是 **source 级**，不是 venue 级；
venue 级的是 `symbolIcon`（图标 URL 模板 `{ticker}` / `{base}`）。
`maxLimit = pageSize ?? 5000`；`timeframes` 是 Vela 拼法（`1/5/…/D/W/M`）；
`clock` 只在**所有**声明市场时钟逐字一致时才投影到 venue 行，多市场不同时钟走
`clockOf`（`host/invest/project.ts:138-147,215-227`）。

## 7 · 十处非对称（代码就是这样，没人写下来）

1. **`provideProviderConfig` 会抛**：没装配注册表时抛错，其余 seam 成员是降级告警
   （`host/invest/runtime.ts:811-817` 对比 `host/invest/index.ts:57-97`）。注册它要 try/catch。
2. **`providerConfigs()` 返回别人**：拿到的是 `ProviderConfigBackend`（带 `read`/`write`），
   不是脱敏投影 —— 脱敏只发生在 HTTP/动作路径。别去读别人的 secret。
3. **`features` 的 `datasets` 两半语义不同**（§5）。
4. **host `features` 缺 `quote`**：切面存在、能力表没这一项。想「有批量报价才用」就
   `typeof` 探测，或用 `venues()` 里的 caps 判断。
5. **`quoteOf` 不在 provider 面上**：你只注册自己的 `quote` 切面，读别人的报价只能经自选/HTTP。
6. **`ctx.invest.chart` 的运行时比类型多**：`list()` / `subscribe()` 在
   `client/chart/contributions/registry.ts` 有，`shared/chart-contributions/types.ts` 的
   类型面里没有。
7. **`chart.icon` 不可点击**：它只把一段 `<svg>` 注册进 Vela 的图标表，靠 `id` 被动作引用。
   要按钮请用 `chart.action`。
8. **页面栈只画在右栏 tab 席位**：`PageSeat` 有 `'tab' | 'main'`，但核心只在 tab 挂
   `PageStackView`。从左栏全局面板压栈 = 压进一个没在渲染的栈（症状：「点了没反应」）。
9. **插件详情页靠 `PROVIDER_CATALOG` 接线，不是靠 provider 自己注册**：漏登记的包不报错，
   但分组板与它的行页里都没有这个包。有配置后端的包还要置 `configurable: true`。
10. **`DetailTarget` 的字段是 `symbol`，`DetailQuery` 的是 `ticker`**：两个对象长得像，
    写错不报错、只是拿不到参数（`shared/invest/manifest.ts:271-274`、`shared/detail.ts:47-70`）。

## 8 · 文档与代码不一致时信谁

**信代码**。下面这些地方已经校正过（2026-11-27），再读到相反的旧版就说明你拿的是旧文档：

- `docs/architecture/03-core-plugin.md` §2.2 现在写的是真实注册面（`InvestSeam`），
  不再是那个从未落地的 `InvestDataService`。
- `docs/architecture/15-cache-and-architecture.md` 的 B.4.2 表已把 host `ctx.invest` 标成已上线。
- `docs/architecture/17-data-source-plugins.md` 的「今天断在哪」已改成现状：数据路径早已接进插件。
- `docs/architecture/06-plugin-contract.md` §6.6 的 `accepts` 入参已改成 `DetailTarget{ venue, symbol }`。
- `packages/dsh-invest/README.md` 与 `packages/dsh-invest-watchlist/README.md` 的报价示例
  已改成 manifest 的 `quote` 切面（`registerQuoteSource` 已删除）。
- `docs/architecture/29-realtime-topology.md` 的 §4.1–§4.3 是 W7 退场前的快照（文首已声明），
  只读 §0–§3 与 §4.4。

`docs/superpowers/plans/**` 是历史计划，不是现状：里面的 `DepthSnapshot`/`registerQuoteSource`/
`InvestDataService` 都是当时的写法，不要拿来定契约。

## 9 · 契约类型从哪 import

不要背清单：`packages/dsh-invest/src/index.ts:266-488` 就是全部。按组看：

| 组 | 常见类型 |
|---|---|
| manifest / 投影 | `VenueManifest` `Facets` `*Facet` `*Caps` `HistoryQuery` `BarPage` `SymbolRow` `EgressPort` `VenueInfo` `VenueCaps` `CatalogCaps` `StreamCaps` `QuoteCaps` |
| 身份 / 行情 | `Bar` `DataKind` `Timeframe` `Resolution` `MarketCalendar` `VenueClock` `InstrumentRef` `SeriesKey` `MarketKey` |
| 流 | `StreamCaps` `StreamFacet` `StreamChannel` `StreamTicker` `StreamTrade` `StreamOrder` `StreamPosition` `ConnectionDriver` `ConnectionInit` `StreamSpec` `StreamFrame` |
| 批量报价 | `QuoteFacet` `QuoteCaps` `QuoteBatch` `QuoteRow` |
| 详情 | `DetailFacet` `DetailTarget` `DetailResult` `NewsFeed` `ProfileDocument` `DetailLive` `DetailSection`（`DepthSnapshot` 还在，但它是 `orderbook` 通道的载荷，不再是 detail section） |
| 场景 | `SceneDeclaration` `SceneBinding` `SceneInfo` `SceneReport` `SceneSample` |
| 执行 | `ExecutionFacet` `ExecutionMode` `TradingExecutor` `ExecutorScope` `ExchangeAdapter` `ExchangeCredentialField` |
| dataset | `DatasetProvider` `DatasetReadContext` `DatasetSubscribeContext` `DatasetInfo` `DatasetEvent` |
| 配置 | `ProviderConfigBackend` `ProviderConfigField` `ProviderConfigView` |
| 动作 | `InvestAction` `ActionRunContext` `ActionResult` `InvestActionInfo` |
| 湖 | `BarSource` `BarPage`(湖的分页版) `MarketCalendar` `VenueErrorKind` |

⚠️ 四类**没有**公开导出的东西，需要时只能结构重述或本地转换：

- `VenueDriver` —— `LakeFacet.create` 的返回（`packages/dsh-invest/src/shared/lake/driver.ts`）。
  先例：`integrations/dsh-invest-provider-binance/src/shared/manifest.ts` 的 lake 段。
- `BacktestEngine` —— `packages/dsh-invest/src/shared/backtest/engines.ts`。见 [`11-engines.md`](./11-engines.md)。
- `EpochMs` 与它的构造器 `epochMs()` —— `packages/dsh-invest/src/shared/market/time.ts`。
  所以 `Bar.eventTime` 在 provider 里只能本地转换：
  `Math.floor(t) as unknown as Bar['eventTime']`（先例
  `integrations/dsh-invest-provider-tencent-finance/src/host/lake-types.ts`）。
- **mux wire**（`shared/mux/wire.ts`）—— 浏览器与宿主之间的订阅协议。provider 不实现传输，
  连类型都用不上：你只写 `StreamFacet` / `QuoteFacet` / `DetailFacet`。
