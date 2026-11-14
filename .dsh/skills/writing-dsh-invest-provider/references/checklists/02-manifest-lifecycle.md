# 02 · Manifest 与生命周期检查清单

适用：新建 venue、改 caps/markets/facets、给已有 provider 加一个切面，或排查“插件装了但
源没出现 / 注册一半失败 / HMR 后重复注册 / 卸载后还活着”。

先读 [`../protocol.md`](../protocol.md) §2–§4。

---

## 1 · 身份

- [ ] **P0** `id` 匹配核心 `^[a-z][a-z0-9_-]{0,31}$`（`shared/invest/identity.ts`）。
- [ ] **P0** 对**图表可见**的 venue，id 只用小写字母/数字。Vela 的 provider 段是
  `[A-Za-z0-9_.]+`；`-`/`_`/`.` 会让 `VENUE:TICKER` 解析错。core 允许 `_`/`-`，但图表不允许。
- [ ] **P0** `display` 双语且都非空；`description`/`icon`/`links`/`assetClass`/`marketType`/
  `order`/`defaultInstrument` 可选，但 `assetClass` 缺失会被客户端**当 crypto**（股票源会
  因此不进选择器）。股票/ETF 写 `assetClass: 'equity' | 'etf'`。
- [ ] **P1** `defaultInstrument` 若是 `VENUE:TICKER`，ticker 必须在你自己的 grammar 内。
- [ ] **P1** `aliases` 只用于迁移旧 id；新源不要加。

## 2 · markets

- [ ] **P0** 至少一个 market；`marketKey(family, contract)` 不得重复。
- [ ] **P0** `family` 用 `MARKET_FAMILIES` 的值；`perp/future/option` 必须带 `contract`，
  其它 family 不允许带 `contract`。
- [ ] **P0** `symbols` 是显式数组或 `{ matches }`；`matches` 是纯函数（不联网），
  且**大小写**与路由传入的 ticker 一致（路由不替你 uppercase）。
- [ ] **P1** `clock`：`timezone`/`sessions`/`holidays`/`extended` 真实；A 股午休两段；
  美股只有真的 pre/post 才写 `extended`。
- [ ] **P1** 多市场 manifest 只用于 ticker 能唯一确定市场的源；如果一只 ticker 同时命中
  两个 market，旧投影的 `bars` 会 `bad-args`。图表源优先“一个 venue 一个 market”。

## 3 · facets 与 caps

- [ ] **P0** 至少一个切面；切面名只能是
  `catalog/history/snapshot/stream/detail/lake/execution`。
- [ ] **P0** 每个 `caps.markets` 都是声明市场的子集（省略 = 全部）。
- [ ] **P0** `history.caps.timeframes` 非空，且每个都是**契约周期**并有 Vela 映射；
  `pageSize` 是正整数；`adjust` 非空。
- [ ] **P0** `detail.caps.sections` 与实现的方法**一一对应**（声明了没实现、实现了没声明都拒绝）；
  `accepts` 是函数。
- [ ] **P0** `lake.caps.kinds` 非空；`weightPerMinute` 正数；`calendars` 的 key 是
  `caps.markets` 的子集；没有可读 history 时设 `backfillOnly: true`（V7）。
- [ ] **P0** `stream.caps.channels` 非空；`unwatch` 是布尔；`connKey` 对**每个** channel ×
  market 返回非空字符串；`timeframes` 都有 Vela 映射。
- [ ] **P0** `execution.caps.modes/methods` 非空；`credential` 是数组；
  `perMarket: true` 必须有 `createIn`，否则必须有 `create`。
- [ ] **P1** 不要声明“以后可能用”的切面；未实现的 caps 是撒谎，UI 会按它显示入口。
- [ ] **P1** 没有 `stream` 时图表自动轮询（3 s），不需要假装有推送。

## 4 · 注册与撤销

- [ ] **P0** host 半 `export const inject = ['invest']`（静态；`ctx.invest` 是必需服务）。
- [ ] **P0** `apply` 里注册包在 `ctx.effect(() => ctx.invest.provideVenues(...), 'label')`。
  `ctx.effect` 的回调返回 disposer；不包会让 HMR/卸载后重复注册或泄漏。
- [ ] **P0** 用 `provideVenues` 批量注册：整批校验/投影/提交，坏一个不留半批。
- [ ] **P0** 不 import 核心的**值**；只 `import type`。构建产物里出现运行期
  `import 'dsh-invest'` 会被 build 自检拦下。
- [ ] **P0** 不注册第二份状态：动作、缓存、凭据、源列表都走核心的服务面。
- [ ] **P1** 需要动态更换 caps 时才用 `provideVenue(...).replace(manifest)`；只改 base URL/
  token/开关时在 facet 内部读，不要重建 manifest。
- [ ] **P1** 无 venue 的资讯 provider 用 `ctx.invest.provideDetail(provider)`，不要为了它造一个假 venue。
- [ ] **P1** 注册失败只该让这个插件失败（或这个源缺席），不要 `throw` 到宿主启动链；
  但 **manifest 形状错误**应该响亮地失败在插件加载期，而不是第一次请求时。

## 5 · 投影与“源为什么没出现”

- [ ] **P0** `/sources` 里能看到这个源，`venue.id` 正确，`timeframes`/`maxLimit`/`clock`/
  `capabilities.enumerate` 符合预期。
- [ ] **P0** `capabilities.enumerate` 为 true 需要 `catalog` 的 `list`；`symbolInfo` 由
  catalog/clock/clockOf 推导；`stream` 由 `stream` 切面推导。
- [ ] **P0** 图表可见还需要 `assetClass` 非 crypto，或 `dynamicScreen: true`；否则只
  能靠手写 `VENUE:TICKER` 使用（这是设计，不是 bug）。
- [ ] **P1** `venue.timeframes` 是 Vela 写法（`1/60/D/W/M`），来自 `history.caps.timeframes`
  的映射；不要在这里再写一套。
- [ ] **P1** `maxLimit` = `pageSize`；图表用它决定每页大小。
- [ ] **P1** `displayName` 是双语投影；客户端按当前 locale 选一个。

## 6 · 客户端半（只有需要 UI 时）

- [ ] **P0** 静态 `inject` 只有 `['slots']`（外壳核心）；其它服务一律 `ctx.inject` 动态注入并
  **再证形状**，缺了只降级。
- [ ] **P0** 每个注册都在 `ctx.effect` 里；否则二次挂载会 `already registered`。
- [ ] **P0** 用 `entrySeated` 判断席位是否已被同页挂载（HMR/二次挂载）；失败开放。
- [ ] **P0** 不 value-import 核心；不拿 Vela 实例；不 `import '@luxalgo/vela'` 的注册面。
- [ ] **P1** `visible === false` 时暂停轮询/动画/定时器；窗口关闭时释放所有订阅。
- [ ] **P1** 数据态只用 `loading | ready | unavailable`；失败自带 `retry()`；陈旧要说
  `stale/asOf`，不要永远转圈。
- [ ] **P1** 插件 id 带命名空间前缀；窗口/数据视图/面板的 id 不跟宿主撞。

## 7 · 版本与能力探测

- [ ] **P0** 用 `invest.features.includes(...)` 探测能力，不比较版本号。
- [ ] **P1** 每个描述符可以带 `requires: [...]` 作为第二层兜底；但不要代替 `features`。
- [ ] **P1** 核心太老/服务缺席时**少一个功能**，不是整页不出现，更不是抛错。

## 8 · 测试

- [ ] **P0** `tests/index.spec.ts`：`apply()` 在假 ctx 上注册/撤销各一次，不抛。
- [ ] **P0** `tests/manifest.spec.ts`：id、display、markets、facets、caps 的值与形状。
- [ ] **P0** 如果用了 `provideVenue`/`replace`，测“replace 后 caps 生效、disposer 只撤自己的”。
- [ ] **P1** 测一次 `projectSource` 的坏 caps 失败（如果可以直接 import 核心内部；否则在
  插件加载/e2e 层验证）。
