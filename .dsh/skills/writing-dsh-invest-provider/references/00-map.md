# 00 · 契约地图

这页只回答一个问题：**dsh-invest 开放给 provider 的面有哪些、每个面的契约在哪一行。**
路线图在 [`01-decide.md`](./01-decide.md)，manifest 怎么写在
[`02-provide-data/venue-manifest.md`](./02-provide-data/venue-manifest.md)。

> **所有引用都是仓库根相对路径 + 行号**（形如
> `packages/dsh-invest/src/host/invest/runtime.ts:184-192`）。行号会随代码漂移，它只是
> 「去哪找」，不是「内容是什么」。

## 0 · 什么叫公开契约

**公开契约 = `packages/dsh-invest/src/index.ts` 的导出 + `packages/dsh-invest/package.json`
的 `exports` 子路径。** 不在那两处的符号（`projectVenue`、`sourceInfoOf`、`venueInfoOf`、
内部投影类型、mux wire…）**一律视为核心内部实现**：不写进这个技能，插件里也别用。

这条判据能挡住「文档里写了一个不存在的 API」这类事故：**没导出的符号，写进文档就是错的**。
需要某个核心类型却没导出时，只能结构重述，并写明「没有公开导出」。

## 1 · 包的五个代码入口

| 入口 | 解析到 | 谁能 value-import | 给什么 |
|---|---|---|---|
| `dsh-invest` | `lib/index.js` / `lib/index.d.ts` | ❌ 只能 `import type` | host 契约类型（导出清单见 §9） |
| `dsh-invest/client` | `lib/client.js` | ✅ **仅当构建里标 external**：它是运行期外部模块（`PageHeader` 这类组件可值导入）；不打 external 会把核心打两份 | 浏览器半本体（`PageHeader` / `observePanelVisibility` 等） |
| `dsh-invest/client/service` | 类型桶（`export type *`） | ✅ 但只有类型 | 浏览器半契约类型：`InvestWorkbenchServiceLike`、watchlist、`instrument/types`、chart 接缝 |
| `dsh-invest/identity` | `lib/identity.js` | ✅ **值是合法的** | `marketKey` / `marketOfKey` / `parseInstrument` / `venueId` / `MARKET_FAMILIES` |
| `dsh-invest/testing` | `lib/testing.js` | ✅ **值是合法的** | `describeVenue` / `assertVenue` manifest 一致性套件 |

出处：`packages/dsh-invest/package.json:8-36`；身份入口的例外理由写在
`packages/dsh-invest/src/identity.ts` 文件头（`marketKey` 只许有一处拼法）；
浏览器半类型入口的纯度纪律在 `packages/dsh-invest/src/client/service.ts` 文件头。

`dsh-invest/locale/*.json` 与 `./package.json` 是数据入口，不是代码。

## 2 · host 半：`ctx.invest` 的 16 个成员

`InvestSeam = Pick<InvestRuntime, …>`（`packages/dsh-invest/src/host/invest/runtime.ts:184-192`），
提供出去的是**冻结的窄面**，不是 runtime 本身（`packages/dsh-invest/src/host/invest/index.ts:53-74`）。

| 成员 | 你用它做什么 | 契约 |
|---|---|---|
| `provideVenue(m) → VenueHandle` | 注册**一个** venue（可调用撤销；`.replace(m)` 原子换 caps） | `packages/dsh-invest/src/host/invest/runtime.ts:74,560-612` |
| `provideVenues(ms) → () => void` | 批量注册；整批校验/投影/提交，坏一个不留半批 | `packages/dsh-invest/src/host/invest/runtime.ts:76,614-643` |
| `venues()` | 读回自己的投影（**detail-only 源不在其中**） | `packages/dsh-invest/src/host/invest/runtime.ts:78,742-751` |
| `features` | 只增不减的能力清单，`includes()` 探测（**13 项**，见 §5） | `packages/dsh-invest/src/host/invest/runtime.ts:441-459` |
| `credentialStore(opts)` | 造一份**你自己的**凭据存储（官方凭据域 + 工作区 `.env` + 启动环境） | `packages/dsh-invest/src/host/invest/runtime.ts:115` |
| `provideProviderConfig(backend)` | 注册配置卡片的后端（字段声明 + 读写）；**没装配注册表时会抛** | `packages/dsh-invest/src/host/invest/runtime.ts:121,842-848` |
| `providerConfigs()` | 读**所有** provider 的配置后端（不是脱敏视图） | `packages/dsh-invest/src/host/invest/runtime.ts:123` |
| `credentials` | 官方凭据域的接缝（`resolve` / `describe` / 记录读写） | `packages/dsh-invest/src/host/invest/runtime.ts:125` |
| `provideDataset(p)` / `provideDatasets(ps)` | 注册命名、参数化的 JSON 数据面 | `packages/dsh-invest/src/host/invest/runtime.ts:134-136,852-864` |
| `datasets()` | 读回 dataset 目录（地板已取过） | `packages/dsh-invest/src/host/invest/runtime.ts:138` |
| `provideScene(declaration)` | 应用插件声明一个语义槽位（`market:global` 这类） | `packages/dsh-invest/src/host/invest/runtime.ts:146,866-877`；`packages/dsh-invest/src/shared/invest/scene.ts:75-96` |
| `provideSceneBinding(binding)` | dataset provider 自荐「我能供这个场景的这一版」 | `packages/dsh-invest/src/host/invest/runtime.ts:148`；`packages/dsh-invest/src/shared/invest/scene.ts:104-132` |
| `scenes()` | 读回场景投影（id / version / title / 候选） | `packages/dsh-invest/src/host/invest/runtime.ts:150` |
| `homeDir` | 宿主编译好的 `$DSH_HOME`；**别自己再读环境变量** | `packages/dsh-invest/src/host/invest/runtime.ts:159` |
| `fetchBytes(url, init)` | 出站字节面（provider 动作下载文件用）；没有出站面时 reject | `packages/dsh-invest/src/host/invest/runtime.ts:176,607-612` |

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

**报价不是注册面。** 自选的报价走通用报价面：`manifest.facets.quote`（批量）→ 缺的 id
落到 ticker 聚合（stream 首帧）→ 再兜底走 bars
（`packages/dsh-invest/src/host/quotes/service.ts:210-288`、
`packages/dsh-invest/src/host/quotes/ticker-aggregator.ts:144-192`）。

消费方式统一是动态注入 + 形状再证（静态 `inject` 只有 `['invest']`，见 [`03-provide-ui/README.md`](./03-provide-ui/README.md) §5）：

```ts
ctx.inject(['investActions'], (injected) => {
  const registry = injected.get('investActions') as { register(a: InvestAction): () => void };
  return ctx.effect(() => registry.register(myAction), 'acme:action');
});
```

## 4 · 浏览器半：`ctx.invest` 的表面

契约：`packages/dsh-invest/src/client/invest/types.ts:246-353`；
实现：`packages/dsh-invest/src/client/invest/service.ts:384-454`。

| 成员 | 注册什么 | 契约 |
|---|---|---|
| `registerWindowType` / `registerWidget` / `registerDataView` | 工作台窗口 / 磁贴 / 数据视图 | `packages/dsh-invest/src/client/invest/types.ts:327-331` |
| `openWindow` / `closeWindow` / `focusWindow` / `updateWindow` | 窗口几何与显隐 | `packages/dsh-invest/src/client/invest/service.ts` |
| `setActiveInstrument` / `getSnapshot` / `subscribe` | 联动标的面 | `packages/dsh-invest/src/client/invest/service.ts` |
| `watchlist` | 列 / 行动作 / 详情页 / 面板视图 / 事件 | `packages/dsh-invest/src/client/invest/watchlist.ts:143-170` |
| `nav` | 一级页面（`id` 就是路径） | `packages/dsh-invest/src/client/invest/nav.ts:60-81` |
| `instrumentDetail` | **标的详情服务面**：全局实例 + 工厂 + `templates` + `slots` 两张注册表 | `packages/dsh-invest/src/client/instrument/types.ts:205-220,435-446`；见 [`03-provide-ui/instrument-detail.md`](./03-provide-ui/instrument-detail.md) |
| `openInstrument(id, template?)` | 打开详情的入口（压页面栈；没有 `pages` 时返回 false，调用方自己回退） | `packages/dsh-invest/src/client/invest/service.ts:399-415` |
| `quotes?` | 批量报价**订阅**面（自选与任何订阅者） | `packages/dsh-invest/src/client/quotes-api.ts:38-64` |
| `pages?` | 页面栈：注册整页 + 按 kind 压栈/退栈 | `packages/dsh-invest/src/client/invest/types.ts:285` |
| `data?` | dataset 的**推送**订阅面（没有 `read`） | `packages/dsh-invest/src/client/data-api.ts:39-62` |
| `providerConfigPanels` | 自定义配置面板（优先于通用表单） | `packages/dsh-invest/src/shared/provider-config.ts:92-114` |
| `onboarding` | 请求重开首次引导 | `packages/dsh-invest/src/client/onboarding-request.ts` |
| `update?` | 插件更新检查/安装面 | `packages/dsh-invest/src/client/update/types.ts` |
| `report(event, fields)` | 浏览器侧行为事件（只收标量） | `packages/dsh-invest/src/client/invest/types.ts:317` |
| `charts` | 图表 provider 发现面 + 周期表 | `packages/dsh-invest/src/client/chart/provider-registry.ts:30-42` |
| `chart` | 图表接缝（见 [`03-provide-ui/other-surfaces.md`](./03-provide-ui/other-surfaces.md) §3） | `packages/dsh-invest/src/shared/chart-contributions/types.ts:329-344` |

## 5 · 两张 feature 表（探测用，不比较版本号）

- **host**（`packages/dsh-invest/src/host/invest/runtime.ts:445-459`，13 个）：
  `manifest` `provideVenue` `provideVenues` `catalog` `history` `snapshot` `stream` `detail`
  `lake` `execution` `datasets` `scenes` `fetchBytes`
- **client**（`packages/dsh-invest/src/client/invest/service.ts:60-129`，34 个）：
  `windowType` `widget` `dataView` `windowGeometry` `linkInstrument` `scopeGlobal` `update`
  `watchlist` `nav` `instrumentDetail` `instrumentDetailFactory` `instrumentDetailTemplate`
  `instrumentDetailSlots` `instrumentDetailGlobal` `chartProvider` `chartPanel` `chartAction`
  `chartIcon` `symbolRanking` `chartState` `chartType` `nativeIndicator` `rendererLayer`
  `layout` `legendAction` `legendCallout` `defaultEngine` `attachment` `keybinding` `marks`
  `onboarding` `datasets` `pages` `quoteFields`

三条必读：

1. **`features` 混着两种词汇**：切面名（`catalog`…）与方法名（`provideVenue`…）。
2. **host 表里没有 `quote`**，也没有 `provideScene` / `provideSceneBinding`；**client 表里没有
   `quotes`**（有 `quoteFields`），也没有 `providerConfigPanels` / `openInstrument` / `report`。
   这些只能用 `typeof ctx.invest.X === …` 探测（Binance 探测 `credentialStore` 就是这么做的：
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
   （`packages/dsh-invest/src/host/invest/runtime.ts:842-848` 对比 `packages/dsh-invest/src/host/invest/index.ts:53-74`）。注册它要 try/catch。
2. **`providerConfigs()` 返回别人**：拿到的是 `ProviderConfigBackend`（带 `read`/`write`），
   不是脱敏投影 —— 脱敏只发生在 HTTP/动作路径。别去读别人的 secret。
3. **`features` 的 `datasets` 两半语义不同**（§5）。
4. **host `features` 缺 `quote`**：切面存在、能力表没这一项。想「有批量报价才用」就
   `typeof` 探测，或用 `venues()` 里的 caps 判断。
5. **`quoteOf` 不在 provider 面上**：你只注册自己的 `quote` 切面，读别人的报价只能经自选/HTTP。
6. **`ctx.invest.chart` 的运行时比类型多**：`list()` / `subscribe()` 在
   `packages/dsh-invest/src/client/chart/contributions/registry.ts` 有，`packages/dsh-invest/src/shared/chart-contributions/types.ts` 的
   类型面里没有。
7. **`chart.icon` 不可点击**：它只把一段 `<svg>` 注册进 Vela 的图标表，靠 `id` 被动作引用。
   要按钮请用 `chart.action`。
8. **页面栈只画在右栏 tab 席位**：`PageSeat` 有 `'tab' | 'main'`，但核心只在 tab 挂
   `PageStackView`。从左栏全局面板压栈 = 压进一个没在渲染的栈（症状：「点了没反应」）。
9. **插件详情页靠 `PROVIDER_CATALOG` 接线，不是靠 provider 自己注册**：漏登记的包不报错，
   但分组板与它的行页里都没有这个包。有配置后端的包还要置 `configurable: true`。
10. **`DetailTarget` 的字段是 `symbol`，`DetailQuery` 的是 `ticker`**：两个对象长得像，
    写错不报错、只是拿不到参数（`packages/dsh-invest/src/shared/invest/manifest.ts:302-305`、`packages/dsh-invest/src/shared/detail.ts:47-70`）。

## 8 · 文档与代码不一致时信谁

**信代码。** 这一册的每一条结构事实都来自 `packages/dsh-invest/src/**` 与 `integrations/**`；
其它地方（架构文档、包的 README、类型注释、设计计划）可能是意图或某个时刻的快照。

两条具体提醒：

- `docs/superpowers/plans/**` 与 `docs/superpowers/specs/**` 是历史计划，不是现状。
- 类型注释也可能过期（例如某处的 `@deprecated` 说明与实际装配相反）。以实现为准。

## 9 · 契约类型从哪 import

不要背清单：`packages/dsh-invest/src/index.ts:276-492` 就是全部。按组看：

| 组 | 常见类型 |
|---|---|
| manifest / 投影 | `VenueManifest` `Facets` `*Facet` `*Caps` `HistoryQuery` `BarPage` `SymbolRow` `EgressPort` `VenueInfo` `VenueCaps` `CatalogCaps` `StreamCaps` `QuoteCaps` |
| 身份 / 行情 | `Bar` `DataKind` `Timeframe` `Resolution` `MarketCalendar` `VenueClock` `InstrumentRef` `SeriesKey` `MarketKey` |
| 流 | `StreamCaps` `StreamFacet` `StreamChannel` `StreamTicker` `StreamTrade` `StreamOrder` `StreamPosition` `ConnectionDriver` `ConnectionInit` `StreamSpec` `StreamFrame` |
| 批量报价 | `QuoteFacet` `QuoteCaps` `QuoteBatch` `QuoteRow` |
| 详情 | `DetailFacet` `DetailTarget` `DetailResult` `NewsFeed` `ProfileDocument` `DetailLive` `DetailSection`（`DepthSnapshot` 是 `orderbook` 通道的载荷，不在 detail 里） |
| 场景 | `SceneDeclaration` `SceneBinding` `SceneInfo` `SceneReport` `SceneSample` |
| 执行 | `ExecutionFacet` `ExecutionMode` `TradingExecutor` `ExecutorScope` `ExchangeAdapter` `ExchangeCredentialField` |
| dataset | `DatasetProvider` `DatasetReadContext` `DatasetSubscribeContext` `DatasetInfo` `DatasetEvent` |
| 配置 | `ProviderConfigBackend` `ProviderConfigField` `ProviderConfigView` |
| 动作 | `InvestAction` `ActionRunContext` `ActionResult` `InvestActionInfo` |
| 湖 | `BarSource` `BarPage`(湖的分页版) `MarketCalendar` `VenueErrorKind` |

⚠️ 四类**没有**公开导出的东西，需要时只能结构重述或本地转换：

- `VenueDriver` —— `LakeFacet.create` 的返回（`packages/dsh-invest/src/shared/lake/driver.ts`）。
  先例：`integrations/dsh-invest-provider-binance/src/shared/manifest.ts` 的 lake 段。
- `BacktestEngine` —— `packages/dsh-invest/src/shared/backtest/engines.ts`。见 [`07-engines.md`](./07-engines.md)。
- `EpochMs` 与它的构造器 `epochMs()` —— `packages/dsh-invest/src/shared/market/time.ts`。
  所以 `Bar.eventTime` 在 provider 里只能本地转换：
  `Math.floor(t) as unknown as Bar['eventTime']`（先例
  `integrations/dsh-invest-provider-tencent-finance/src/host/lake-types.ts`）。
- **mux wire**（`shared/mux/wire.ts`）—— 浏览器与宿主之间的订阅协议。provider 不实现传输，
  连类型都用不上：你只写 `StreamFacet` / `QuoteFacet` / `DetailFacet`。
