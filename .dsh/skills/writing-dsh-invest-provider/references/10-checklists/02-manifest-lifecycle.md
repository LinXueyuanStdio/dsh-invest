# 02 · Manifest 与生命周期

> 引用都是仓库根相对路径 + 行号，核实于 2026-11-27。

适用：新建 venue、改 caps/markets/facets、给已有 provider 加一个切面，或排查
「插件装了但源没出现 / 注册一半失败 / HMR 后重复注册 / 卸载后还活着」。

先读 [`../00-map.md`](../00-map.md) §2 与 [`../02-provide-data/venue-manifest.md`](../02-provide-data/venue-manifest.md)。

---

## 1 · 身份

- [ ] **P0** `id` 匹配 `^[a-z][a-z0-9_.-]{0,31}$`（`packages/dsh-invest/src/shared/invest/identity.ts:30`）。
  **注意有点**：聚合器就是靠它（`ccxt.coinbase`）。`venueId` 只 trim、不改大小写，注册表里存的是 trim 后的 id
  （`packages/dsh-invest/src/shared/invest/validation.ts:98-109`）。
- [ ] **P0** 对**图表可见**的 venue，id 只用 `[a-z0-9_.]`。Vela 的 provider 段是
  `[A-Za-z0-9_.]+` —— **`-` 解析不了，`_` 和 `.` 可以**（`packages/dsh-invest/src/shared/settings.ts:149`）。
- [ ] **P0** `display` 双语且都非空（`packages/dsh-invest/src/shared/invest/validation.ts:52-59`）。
- [ ] **P0** 股票/ETF 必须写 `assetClass: 'equity' | 'etf'`：缺省会被客户端**当 crypto**
  （`packages/dsh-invest/src/client/components/chart-page.tsx:316`），于是不进选择器；
  而且**还要有 `catalog` 切面**才进得去（`packages/dsh-invest/src/client/components/chart-page.tsx:322-326` 直接读 `caps.catalog`）。
- [ ] **P1** 声明 `plugin`（npm 包名）：`/provider-status` 与插件页靠它把 venue/dataset/config
  归到包；不带就没有归属，`inUse.charts/watchlist` 也看不到（`packages/dsh-invest/src/host/invest/provider-status.ts:68-79,102-107`）。
  给了空串会被拒（`packages/dsh-invest/src/shared/invest/validation.ts:59-65`）。
- [ ] **P1** `defaultInstrument` 若是 `VENUE:TICKER`，ticker 必须在你自己的 grammar 内。
- [ ] **P1** `aliases` 参与选择器的 provider 段匹配（`packages/dsh-invest/src/client/components/chart-page.tsx:357-359`），
  也会进 `/sources` 投影。新源不需要就别加。
- [ ] **P1** `icon` / `links` 是 **manifest 顶层字段**，投影到 `/sources` 的**源行**
  （`packages/dsh-invest/src/shared/invest/manifest.ts:423-424`、`packages/dsh-invest/src/host/sources/project.ts:77-85`）；source 行与 venue 行的分法见 §5。
  `symbolIcon` 在投影出来的 `Venue` 上（`packages/dsh-invest/src/host/feed/venues.ts:168`），**manifest 没有这个字段**。

## 2 · markets

- [ ] **P0** 有市场轴切面时至少一个 market；**只有 `detail` 切面时 `markets: []` 是合法且唯一
  的形态**（`packages/dsh-invest/src/shared/invest/validation.ts:136-150`：必须有 detail，且
  catalog/history/snapshot/stream/quote/lake/execution 一个都不能声明）。
- [ ] **P0** `marketKey(family, contract)` 不得重复；用 `dsh-invest/identity` 的函数生成，
  不要自己拼（`packages/dsh-invest/src/shared/invest/identity.ts:130-162`；重复拒在 `packages/dsh-invest/src/shared/invest/validation.ts:134-138`）。
- [ ] **P0** `family` 用 `MARKET_FAMILIES` 的值（`spot/margin/perp/future/option/stock/etf/fund/fx/prediction`，
  `packages/dsh-invest/src/shared/invest/identity.ts:51-56`）；`perp/future/option` **必须**带 `contract`，其它 family **不许**带（`packages/dsh-invest/src/shared/invest/identity.ts:33`）。
- [ ] **P0** `symbols` 是显式数组或 `{ matches }`；`matches` 是纯函数、不得联网 —— 注册期
  **不采样**它（只采样 `connKey`），但路由每次判定都会调（`packages/dsh-invest/src/host/invest/project.ts:44-49,241-243`），
  且**大小写与路由传入的 ticker 一致**（路由只 `trim()`，不替你 uppercase）。
- [ ] **P1** `clock`：`timezone`/`sessions`/`holidays`/`extended` 真实；A 股午休两段；
  美股只有真的 pre/post 才写 `extended`。`sessions` 不是数组会在注册期被拒（`packages/dsh-invest/src/shared/invest/validation.ts:142-161`）。
- [ ] **P1** `tick` 是两个**有限正数**（`Infinity` 过 wire 会变 `null`；`packages/dsh-invest/src/shared/invest/validation.ts:162-167`）。
- [ ] **P1** 一个市场覆盖多个交易所（长桥 HK/US/SG）时用 `clocks` 按 ticker 后缀分派
  （`packages/dsh-invest/src/shared/invest/manifest.ts:77-83`；`integrations/dsh-invest-provider-longbridge/src/shared/manifest.ts:123`）。
- [ ] **P1** 多市场 manifest 只用于 ticker 能唯一确定的源；若一个 ticker 命中多个市场，
  **给 `defaultMarket`**（否则 `bars` 会 `bad-args`：`packages/dsh-invest/src/host/invest/project.ts:269-277`）。
  反过来，`defaultMarket` 写了却不在声明市场里，注册期就拒（`packages/dsh-invest/src/shared/invest/validation.ts:174-176`）。
  图表源不必为此拆包 —— binance 就是一份 manifest 三个市场（`integrations/dsh-invest-provider-binance/src/shared/manifest.ts:493-511`）。

## 3 · facets 与 caps

- [ ] **P0** 至少一个切面；名字只能是 `catalog/history/snapshot/stream/detail/quote/lake/execution`
  （`packages/dsh-invest/src/shared/invest/validation.ts:22,179-181`；未知名字抛 `unsupported-feature`，`:68-77`）。
- [ ] **P0** 每个 `caps.markets` 都是声明市场的子集（省略 = 全部；`packages/dsh-invest/src/shared/invest/validation.ts:80-91,182-184`）。
- [ ] **P0** `history.caps.timeframes` 非空、每个都有 Vela 映射；`pageSize` 正整数；
  `adjust` 非空（`packages/dsh-invest/src/shared/invest/validation.ts:186-201`）。
- [ ] **P0** `detail.caps.sections` 与实现的方法**一一对应**（双向都查）；`accepts` 是函数。
  section 只有 **`news`/`announcements`/`profile` 三个**（`packages/dsh-invest/src/shared/detail.ts:21`）；
  盘口不在这里 —— 它读 `orderbook` 通道（`packages/dsh-invest/src/client/instrument/book-body.tsx:68`）。
- [ ] **P0** `quote`：`quote()` 是函数；`caps.batch` 写了就必须是正整数
  （`packages/dsh-invest/src/shared/invest/validation.ts:227-234`）。入参是 `<venue>:<ticker>` 的 id 数组，返回行 `instrumentId`
  必须原样回填；没覆盖的放 `missing`，整批失败才会让宿主回落 ticker 聚合；**核心不按 `batch` 分片**（整组一次传，`packages/dsh-invest/src/host/quotes/service.ts:224-240`）—— 超了要自己分或自己拒。
- [ ] **P0** `lake.caps.kinds` 非空；`weightPerMinute` 正数；`calendars` 的 key 是
  `caps.markets` 的子集；`map` 与 `maps` **二选一**；没有可读 history 时设
  `backfillOnly`（或按市场列 `backfillOnlyMarkets`）（`packages/dsh-invest/src/shared/invest/validation.ts:235-297`）。
  `lake.caps.markets` 为空**不会**被拒 —— 别指望注册期帮你抓这个。
- [ ] **P0** `stream.caps.channels` 非空；`unwatch` 是布尔；`connKey` 对**每个 caps 覆盖的**
  channel × market 返回非空字符串（**注册期会真的调**，采样 spec 是
  `symbol:'PROBE'`/`timeframe:'1m'`/`key:'probe'`，抛错也拒：`packages/dsh-invest/src/shared/invest/validation.ts:372-406`）；`timeframes` 都有 Vela 映射。
- [ ] **P0** `stream.caps.channelMarkets` 只写「这个通道真的只在这些市场存在」；
  Hub 会在订阅入口把不支持的组合折成 `not-covered`（`packages/dsh-invest/src/host/invest/hub/index.ts:222-225`）。
  私有通道（`balance/orders/positions/myTrades`）的订阅必须带 `credentialRef`，否则 `bad-args`
  （`packages/dsh-invest/src/shared/invest/stream.ts:24-26`；`packages/dsh-invest/src/host/invest/hub/index.ts:205-207`）。
- [ ] **P0** `execution.caps.modes/methods/markets` 非空；`credential` 是数组（paper-only 写 `[]`）；
  **`adapter` 必填，除非投影出的执行器全是 paper**（`packages/dsh-invest/src/shared/invest/validation.ts:307-317`）；市场 > 1 时
  `perMarket: true`；`perMarket` 用 `createIn`，否则 `create`；`executorId` 是函数且结果在
  `adapter.executorIds` 里（V6，`packages/dsh-invest/src/shared/invest/validation.ts:334-352`）。
- [ ] **P1** 多市场模式不同用 `execution.modesFor(market)`（返回静态集合），不要改全局 `caps.modes`
  （`packages/dsh-invest/src/shared/invest/manifest.ts:360-367`）；行情 ticker → 交易面 instrumentId 用 `instrumentIdOf`
  （`packages/dsh-invest/src/shared/invest/manifest.ts:371-379`，由 `runtime.instrumentIdOf` 转出去，`packages/dsh-invest/src/host/invest/runtime.ts:749-750`）。
- [ ] **P1** 不要声明"以后可能用"的切面；未实现的 caps 是撒谎，UI 会按它显示入口。
- [ ] **P1** caps 是**注册期**数据：不能闭包设置、不能看探测结果。**纯数据这条只由
  `describeVenue` 查**（`packages/dsh-invest/src/testing.ts:290-304`），`validateManifest` 不查函数混入。
- [ ] **P1** 没有 `stream` 时图表自动轮询（3 s：`packages/dsh-invest/src/client/chart/host-provider.ts:117`），不需要假装有推送。

## 4 · 注册与撤销

- [ ] **P0** host 半 `export const inject = ['invest']`（静态；`ctx.invest` 是必需服务）。
- [ ] **P0** `apply` 里注册包在 `ctx.effect(() => ctx.invest.provideVenues(...), 'label')`。
  不包会让 HMR/卸载后重复注册或泄漏。
- [ ] **P0** 用 `provideVenues` 批量注册：整批校验/投影/挂 sink/提交，坏一个不留半批
  （`packages/dsh-invest/src/host/invest/runtime.ts:495-522,583-611`）。
- [ ] **P0** 不 import 核心的**值**；只 `import type`。唯二的例外是
  `dsh-invest/identity` 与 `dsh-invest/testing`（[`../00-map.md`](../00-map.md) §1）。
  运行期 `import 'dsh-invest'` 会被 build 自检拦下。
- [ ] **P0** 无 venue 的资讯源用 **`markets: []` + 只放 `detail` 的 manifest**，
  不要造一个假 venue：仍然是同一份 manifest —— `markets: []` + 只放 `detail` 切面
  （[`../02-provide-data/venue-manifest.md`](../02-provide-data/venue-manifest.md) §6）。
- [ ] **P0** 不注册第二份状态：动作、缓存、凭据、源列表都走核心的服务面。
- [ ] **P1** `provideVenue(...).replace(manifest)` 只在 caps 真变了时用；只改 base URL/token/
  开关时在 facet 内部读。`replace` 先校验再投影、**拒绝改 id**（`invalid-manifest`），句柄撤销后再
  replace 会 `registration-disposed`；新条目挂 sink 失败时把旧条目挂回去，连旧条目都挂不回
  就让它从表里消失（`packages/dsh-invest/src/host/invest/runtime.ts:637-706`）。
- [ ] **P1** 注册失败只该让这个插件失败（或这个源缺席），不要 `throw` 到宿主启动链；
  但 **manifest 形状错误**应该响亮地失败在插件加载期。

## 5 · 投影（“源为什么没出现”）

- [ ] **P0** `/sources` 里能看到这个源；**source 行与 venue 行别混**：`label`/`description`/
  `icon`/`links`/`assetClass`/`marketType`/`order`/`dynamicScreen`/`defaultInstrument`/`aliases`/`plugin`
  在**源行**（`packages/dsh-invest/src/host/sources/project.ts:80-93`）；`id`/`timeframes`/`maxLimit`/`displayName`/
  `markets`/`defaultMarket`/`requiresApiKey`/`clock`/`symbolIcon`/`caps` 在**venue 行**
  （`packages/dsh-invest/src/host/sources/project.ts:38-60`）。`symbolIcon` 只有旧 `Venue` 形状能填（`packages/dsh-invest/src/host/feed/venues.ts:162`）。
- [ ] **P0** `capabilities.enumerate` 为 true 需要 `catalog`；`symbolInfo` 由
  catalog **或** clock/clockOf 推导；`stream` 由 `stream` 切面推导
  （`packages/dsh-invest/src/host/sources/project.ts:35-60`）。
- [ ] **P0** 「源没出现在图表里」先看两条：默认标的只从**能读历史**的源里取
  （`packages/dsh-invest/src/client/components/chart-page.tsx:430-438`）；选标的列表只列
  有 `catalog` 的源（`capabilities.enumerate`，`packages/dsh-invest/src/client/components/symbol-search-panel.tsx:750`）。
- [ ] **P1** `venue.timeframes` 是 Vela 写法，来自 `history.caps.timeframes` 的映射；
  不要在这里再写一套（`packages/dsh-invest/src/host/invest/project.ts:161-167`）。
- [ ] **P1** `maxLimit` = `pageSize`（**没有 history 切面时是 5000**：`packages/dsh-invest/src/host/invest/project.ts:238`）。
- [ ] **P1** `clock` 只在**所有**声明市场时钟逐字一致时才投影到 venue 行
  （`packages/dsh-invest/src/host/invest/project.ts:139-147`）；按标的细化的走 `/data/:venue/symbol` 与 `/calendar`。
- [ ] **P1** venue 行的 `caps` 是纯数据投影：`stream` 那份**不含 `connKey`**
  （`packages/dsh-invest/src/shared/invest/projection.ts:59-66`），要 connKey 直接读 manifest 的 stream 切面。

## 6 · 客户端半（只有需要 UI 时）

- [ ] **P0** 静态 `inject` 只有 `['slots']`（外壳核心）；其它服务一律 `ctx.inject` 动态注入并
  **再证形状**，缺了只降级。
- [ ] **P0** 每个注册都在 `ctx.effect` 里；否则二次挂载会 `already registered`。
- [ ] **P0** 用 `entrySeated` 判断席位是否已被同页挂载（HMR/二次挂载；`packages/dsh-invest/src/client/services.ts:43`）；失败开放。
- [ ] **P0** 不 value-import 核心；不拿 Vela 实例；不 `import '@luxalgo/vela'` 的注册面。
- [ ] **P1** `visible === false` 时暂停轮询/动画/定时器。
- [ ] **P1** 数据态只用 `loading | ready | unavailable`；失败自带 `retry()`；
  陈旧要说 `stale/asOf`，不要永远转圈。
- [ ] **P1** 贡献 id 必须 `<plugin>:<local>`。细则见 [`07-client-plugin.md`](./07-client-plugin.md)。

## 7 · 版本与能力探测

- [ ] **P0** 用 `invest.features.includes(...)` 探测能力，不比较版本号。完整名字表在
  [`../00-map.md`](../00-map.md) §5 —— **别在这里数**，那张表会变（host 清单在
  `packages/dsh-invest/src/host/invest/runtime.ts:422-435`，client 的在 `packages/dsh-invest/src/client/invest/service.ts:60-127`）。
- [ ] **P0** `quote` 切面**没有 feature token**（`packages/dsh-invest/src/host/invest/runtime.ts:422-435` 里没有 `'quote'`），
  写 `features.includes('quote')` 永远 false —— 它只是 manifest 的切面，不需要探测。
- [ ] **P0** `credentialStore` / `provideProviderConfig` / `credentials` / `homeDir`
  **不在 features 表里** —— 只能用 `typeof` 探测（`integrations/dsh-invest-provider-binance/src/index.ts:252,308`）。
- [ ] **P1** 每个描述符可以带 `requires: [...]` 作为第二层兜底；但不要代替 `features`。
- [ ] **P1** 核心太老/服务缺席时**少一个功能**，不是整页不出现，更不是抛错。
- [ ] **P1** `provideProviderConfig` 例外：没有注册表时**会抛**，注册它要 try/catch（`packages/dsh-invest/src/host/invest/runtime.ts:811-817`）。

## 8 · 测试

- [ ] **P0** 第一份测试是**包内** `tests/conformance.spec.ts`（12 行，抄模板）：
  `describeVenue(manifest, { existing })` 的 **12 条**纯数据检查全绿
  （`packages/dsh-invest/src/testing.ts:107-308`；第一条就是 `validateManifest` 那条「注册期校验（V1–V7）」）。
- [ ] **P0** **包内** `tests/index.spec.ts`：`apply()` 在假 ctx 上注册/撤销各一次，不抛。
- [ ] **P0** 如果用了 `provideVenue`/`replace`，测「replace 后 caps 生效、disposer 只撤自己的」。
- [ ] **P1** 断言行为而不是日志文本（见 [`../08-testing.md`](../08-testing.md) §3）。
