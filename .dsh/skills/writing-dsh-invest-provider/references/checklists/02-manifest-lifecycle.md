# 02 · Manifest 与生命周期

适用：新建 venue、改 caps/markets/facets、给已有 provider 加一个切面，或排查
「插件装了但源没出现 / 注册一半失败 / HMR 后重复注册 / 卸载后还活着」。

先读 [`../00-map.md`](../00-map.md) §2 与 [`../03-venue.md`](../03-venue.md)。

---

## 1 · 身份

- [ ] **P0** `id` 匹配 `^[a-z][a-z0-9_.-]{0,31}$`（`packages/dsh-invest/src/shared/invest/identity.ts:30`）。
  **注意有点**：聚合器就是靠它（`ccxt.coinbase`）。
- [ ] **P0** 对**图表可见**的 venue，id 只用 `[a-z0-9_.]`。Vela 的 provider 段是
  `[A-Za-z0-9_.]+` —— **`-` 解析不了，`_` 和 `.` 可以**（`packages/dsh-invest/node_modules/@luxalgo/vela/dist/chunk-KPLC3LSH.js:801`）。
- [ ] **P0** `display` 双语且都非空。
- [ ] **P0** 股票/ETF 必须写 `assetClass: 'equity' | 'etf'`：缺省会被客户端**当 crypto**
  （`packages/dsh-invest/src/client/components/chart-page.tsx:309-315`），于是不进选择器。
- [ ] **P1** `defaultInstrument` 若是 `VENUE:TICKER`，ticker 必须在你自己的 grammar 内。
- [ ] **P1** `aliases` **不只是迁移用**：它也参与选择器的 provider 段匹配与交易账户身份
  （`chart-page.tsx:354`）。新源不需要就别加。
- [ ] **P1** `icon` / `links` / `defaultInstrument` / `dynamicScreen` 是 **source 级**字段；
  venue 级的是 `symbolIcon`（[`../00-map.md`](../00-map.md) §6）。

## 2 · markets

- [ ] **P0** 有市场轴切面时至少一个 market；**只有 `detail` 切面时 `markets: []` 是合法且唯一
  的形态**（`shared/invest/validation.ts:104-114`）。
- [ ] **P0** `marketKey(family, contract)` 不得重复；用 `dsh-invest/identity` 的函数生成，
  不要自己拼。
- [ ] **P0** `family` 用 `MARKET_FAMILIES` 的值；`perp/future/option` **必须**带 `contract`，
  其它 family **不许**带。
- [ ] **P0** `symbols` 是显式数组或 `{ matches }`；`matches` 是纯函数（注册期会抽样调用），
  且**大小写与路由传入的 ticker 一致**（路由只 `trim()`，不替你 uppercase）。
- [ ] **P1** `clock`：`timezone`/`sessions`/`holidays`/`extended` 真实；A 股午休两段；
  美股只有真的 pre/post 才写 `extended`。
- [ ] **P1** `tick` 是两个**有限正数**（`Infinity` 过 wire 会变 `null`）。
- [ ] **P1** 一个市场覆盖多个交易所（长桥 HK/US/SG）时用 `clocks` 按 ticker 后缀分派。
- [ ] **P1** 多市场 manifest 只用于 ticker 能唯一确定的源；若一个 ticker 命中多个市场，
  **给 `defaultMarket`**（否则 `bars` 会 `bad-args`）。图表源仍优先「一个 venue 一个市场」。

## 3 · facets 与 caps

- [ ] **P0** 至少一个切面；名字只能是 `catalog/history/snapshot/stream/detail/lake/execution`。
- [ ] **P0** 每个 `caps.markets` 都是声明市场的子集（省略 = 全部）。
- [ ] **P0** `history.caps.timeframes` 非空、每个都有 Vela 映射；`pageSize` 正整数；
  `adjust` 非空。
- [ ] **P0** `detail.caps.sections` 与实现的方法**一一对应**（双向都查）；`accepts` 是函数。
  四个 section 是 `news`/`announcements`/`profile`/`depth`。
- [ ] **P0** `lake.caps.kinds` 非空；`weightPerMinute` 正数；`calendars` 的 key 是
  `caps.markets` 的子集；`map` 与 `maps` **二选一**；没有可读 history 时设
  `backfillOnly`（或 `backfillOnlyMarkets`）。
- [ ] **P0** `stream.caps.channels` 非空；`unwatch` 是布尔；`connKey` 对**每个** channel ×
  market 返回非空字符串（**注册期会真的调**，抛错也拒）；`timeframes` 都有 Vela 映射。
- [ ] **P0** `execution.caps.modes/methods/markets` 非空；`credential` 是数组；
  **`adapter` 必填**；市场 > 1 时 `perMarket: true`；`perMarket` 用 `createIn`，否则 `create`；
  `executorId` 是函数且结果在 `adapter.executorIds` 里（V6）。
- [ ] **P1** 不要声明"以后可能用"的切面；未实现的 caps 是撒谎，UI 会按它显示入口。
- [ ] **P1** caps 是**注册期**数据：不能闭包设置、不能看探测结果。多市场模式不同用
  `execution.modesFor(market)`。
- [ ] **P1** 没有 `stream` 时图表自动轮询（3 s），不需要假装有推送。

## 4 · 注册与撤销

- [ ] **P0** host 半 `export const inject = ['invest']`（静态；`ctx.invest` 是必需服务）。
- [ ] **P0** `apply` 里注册包在 `ctx.effect(() => ctx.invest.provideVenues(...), 'label')`。
  不包会让 HMR/卸载后重复注册或泄漏。
- [ ] **P0** 用 `provideVenues` 批量注册：整批校验/投影/提交，坏一个不留半批。
- [ ] **P0** 不 import 核心的**值**；只 `import type`。唯二的例外是
  `dsh-invest/identity` 与 `dsh-invest/testing`（[`../00-map.md`](../00-map.md) §1）。
  运行期 `import 'dsh-invest'` 会被 build 自检拦下。
- [ ] **P0** 无 venue 的资讯源用 **`markets: []` + 只放 `detail` 的 manifest**，
  不要造一个假 venue。**没有 `provideDetail` 这个成员**（[`../03-venue.md`](../03-venue.md) §6）。
- [ ] **P0** 不注册第二份状态：动作、缓存、凭据、源列表都走核心的服务面。
- [ ] **P1** `provideVenue(...).replace(manifest)` 只在 caps 真变了时用；只改 base URL/token/
  开关时在 facet 内部读。`replace` 拒绝改 id，失败会回滚并可能摘掉该 venue。
- [ ] **P1** 注册失败只该让这个插件失败（或这个源缺席），不要 `throw` 到宿主启动链；
  但 **manifest 形状错误**应该响亮地失败在插件加载期。

## 5 · 投影（“源为什么没出现”）

- [ ] **P0** `/sources` 里能看到这个源；**source 行与 venue 行别混**（`icon`/`links`/
  `defaultInstrument`/`dynamicScreen` 在 source 行；`symbolIcon`/`caps`/`clock`/`defaultMarket`
  在 venue 行）。
- [ ] **P0** `capabilities.enumerate` 为 true 需要 `catalog`；`symbolInfo` 由
  catalog **或** clock/clockOf 推导；`stream` 由 `stream` 切面推导。
- [ ] **P0** 图表可见还需要 `assetClass` 非 crypto，或 `dynamicScreen: true`。
- [ ] **P1** `venue.timeframes` 是 Vela 写法，来自 `history.caps.timeframes` 的映射；
  不要在这里再写一套。
- [ ] **P1** `maxLimit` = `pageSize`（**没有 history 切面时是 5000**）。
- [ ] **P1** `clock` 只在**所有**声明市场时钟逐字一致时才投影到 venue 行；
  按标的细化的走 `/data/:venue/symbol` 与 `/calendar`。

## 6 · 客户端半（只有需要 UI 时）

- [ ] **P0** 静态 `inject` 只有 `['slots']`（外壳核心）；其它服务一律 `ctx.inject` 动态注入并
  **再证形状**，缺了只降级。
- [ ] **P0** 每个注册都在 `ctx.effect` 里；否则二次挂载会 `already registered`。
- [ ] **P0** 用 `entrySeated` 判断席位是否已被同页挂载（HMR/二次挂载）；失败开放。
- [ ] **P0** 不 value-import 核心；不拿 Vela 实例；不 `import '@luxalgo/vela'` 的注册面。
- [ ] **P1** `visible === false` 时暂停轮询/动画/定时器。
- [ ] **P1** 数据态只用 `loading | ready | unavailable`；失败自带 `retry()`；
  陈旧要说 `stale/asOf`，不要永远转圈。
- [ ] **P1** 贡献 id 必须 `<plugin>:<local>`。细则见 [`07-client-plugin.md`](./07-client-plugin.md)。

## 7 · 版本与能力探测

- [ ] **P0** 用 `invest.features.includes(...)` 探测能力，不比较版本号。完整名字表在
  [`../00-map.md`](../00-map.md) §5（host 11 个 / client 32 个）。
- [ ] **P0** `credentialStore` / `provideProviderConfig` / `credentials` / `homeDir`
  **不在 features 表里** —— 只能用 `typeof` 探测（`integrations/dsh-invest-provider-binance/src/index.ts:201,258`）。
- [ ] **P1** 每个描述符可以带 `requires: [...]` 作为第二层兜底；但不要代替 `features`。
- [ ] **P1** 核心太老/服务缺席时**少一个功能**，不是整页不出现，更不是抛错。
- [ ] **P1** `provideProviderConfig` 例外：没有注册表时**会抛**，注册它要 try/catch。

## 8 · 测试

- [ ] **P0** 第一份测试是 `tests/conformance.spec.ts`（12 行，抄模板）：
  `describeVenue(manifest, { existing })` 的 12 条纯数据检查全绿。
- [ ] **P0** `tests/index.spec.ts`：`apply()` 在假 ctx 上注册/撤销各一次，不抛。
- [ ] **P0** 如果用了 `provideVenue`/`replace`，测「replace 后 caps 生效、disposer 只撤自己的」。
- [ ] **P1** 断言行为而不是日志文本（见 [`../12-testing.md`](../12-testing.md) §3）。
