# 01 · 领域模型：市场、标的、挂牌、覆盖率

> 先读这一页再写代码。新增市场最常见的返工不是“接口拼错”，而是**身份/时间/币种**
> 这三件事在第一天被当成字符串处理。

## 1. 身份模型（契约层）

文件：`packages/dsh-invest/src/shared/market/ids.ts`

| 概念 | 类型 | 说明 |
|---|---|---|
| `InstrumentId` | branded string | 内部生成的稳定实体 id，**不可读、永不复用** |
| `Instrument` | 对象 | 实体：`assetClass` + 双语 `name` + `listings` + 可选衍生轴 |
| `Venue` | 对象 | 市场：稳定 id、双语名、IANA 时区、ISO 4217 币种 |
| `Listing` | 对象 | 某实体在某市场用某代码交易的半开区间 `[validFrom, validTo)` |
| `AssetClass` | 封闭枚举 | `equity/etf/fund/index/bond/convertible/future/option/fx/crypto/macro` |

要点：

- **代码不是身份**。`600519`、`BTCUSDT`、`BTC-USD` 都是 listing 上的 `code`，
  不是 `InstrumentId`；改代码、退市重分配、A+H、期货换月都靠 listing 的
  `validFrom/validTo` 表达。
- **一个实体可以有多个挂牌**。同一 BTC 在 Binance/Coinbase/Hyperliquid 是三个
  listing；自选里允许同时存在，不能按 ticker 去重掉（除非用户明确开了聚合模式）。
- **新增市场 = 新增 `Venue` 数据**，不是改一个联合类型再补一片 `switch`。

## 2. 运行时的三个字符串（最容易混）

同一个市场在不同层有三种写法，必须逐层转换，**不能拿一种写法去另一层直接查**：

| 层 | 写法 | 例子 | 代码 |
|---|---|---|---|
| 文档/图表 URL | `VENUE.HOST:TICKER` | `BINANCE.HOST:BTCUSDT` | `shared/document.ts`、`providerSymbol()` |
| 自选/工具/HTTP 契约 | `venue:TICKER` | `binance:BTCUSDT` | `host/watchlist/feed-quotes.ts` 的 `parseInstrument` |
| Vela provider 名 | `venue.host` | `binance.host` | `client/chart/vela-controller.ts` 的 `createVelaProviders` |

规则：

- venue 段**小写**；ticker 大小写**保留交易所语义**（Binance 是大写，Coinbase 常见
  `BTC-USD`，Kraken 可能是 `XBTUSD`）。
- `.HOST` 只表示“走宿主缓存/宿主 provider”，不是交易所名的一部分。
- 不带 `.HOST` 的 provider 段是**浏览器直连**(由数据源插件通过 `ctx.invest.charts`
  注册);设置里没有 `direct` 字段,也没有 `direct:` 前缀 —— 端点只由标的携带。
  新市场默认只提供宿主源,标的一律写 `<VENUE>.HOST`。

## 3. 市场规则模型（当前实现的边界）

`Venue` 在 `shared/market/ids.ts` 里声明了时区/币种，但**今天的 feed 代码只消费
`host/feed/venues.ts` 的 Venue 配置**（id/provider/timeframes/maxLimit/
notCoveredStatus/request/parse），并**没有**消费交易日历、集合竞价、涨跌停、
复权、最小变动单位。

因此分两种情况：

### A. 只接 K 线（当前大多数 crypto 市场）

需要证明/写清：

- 时区：交易所返回的 bar 时间是 UTC 毫秒还是秒？（`parse` 必须统一成 epoch ms）
- 交易时段：是否 7×24？如果不是，`HostFeed` 还不会自动裁剪，图表会显示空档；
  要不要补 session/calendar 模型是**产品决策**，不能装作没有。
- 币种：报价币种是什么？`amount/quoteVolume` 的币种是否和 `$` 展示一致？
- 最小变动单位/合约乘数：当前图表只画价格，不计算合约价值；如果 UI 要显示
  “1 张 = 多少”，必须新增字段，不能从 ticker 猜。

### B. 需要完整市场规则（股票/期货/期权/外汇）

先补模型，再写 venue：

1. `Venue` 增加 `timeZone`/`currency`/`sessions`/`calendar`（或独立的
   `MarketRules` 对象），并从 `shared/market/ids.ts` 导出；
2. 行情服务按 session 裁剪/标记缺口；
3. 图表时间轴/状态行显示“休市/集合竞价/半日市”；
4. 自选状态区分“无数据”和“休市”；
5. 交易侧使用同一份 session/contract 规则，不能各自实现。

> 约束：**新增市场不是新增分支**。如果新市场需要“如果 venue === X 就特殊处理”，
> 优先把它变成 Venue/MarketRules 上的数据字段；写死分支只允许存在于 provider 的
> `request/parse` 里（因为那是上游协议的差异）。

## 4. 覆盖率声明（ProviderDescriptor）

文件：`packages/dsh-invest/src/shared/market/coverage.ts`

一个 provider 的能力是数据，不是隐含假设：

```ts
CoverageCell = {
  venue: string;
  assetClass: AssetClass;
  resolutions: Resolution[];
  fields: DataField[];
}
```

- `resolutions` 用 Vela 规范：分钟数字符串（`'1'`、`'60'`、`'240'`）+ `D/W/M`。
- `fields` 是归一化字段：`open/high/low/close/prevClose/volume/amount/openInterest/last/bid/ask`。
- `kind`：`public-endpoint` / `user-http` / `user-file` / `broker`。
- `freshness`：`realtime/delayed/eod/historical-only`，界面必须能说出来。
- `credentials`：`none | user-provided`；核心只记标记，不存明文。
- `limits`：rps/concurrent；公开端点是借来的，限速是义务。

**当前状态**：`ProviderDescriptor`/`CoverageCell` 已有类型，但内置 feed 还没接
provider registry；新增内置市场暂时只需在 `Venue`/设置里声明能力。若你要做
provider 插件，见 [`06-provider-plugin-contract.md`](./06-provider-plugin-contract.md)。

## 5. 错误与“三态”

行情失败只能是这四类之一（`host/feed/index.ts` 的 `FeedErrorCode`）：

| code | HTTP | 含义 | 界面应说 |
|---|---|---|---|
| `not-covered` | 404 | 这个源确实没有这个标的/周期 | “该市场不提供此标的”，不是重试 |
| `rate-limited` | 429 | 上游限速 | “请求过多，稍后重试” |
| `upstream-error` | 502 | 网络/解析/5xx | “上游暂时不可用”，可重试 |
| `bad-args` | 400 | 参数错误 | 不重试，提示修正 |

禁止：把失败吞成空数组、把缺数据补 0、把 stale 数据当实时。自选的
`quoteStatusOf` / 图表的 `asOf` 是这条纪律的落点。

## 6. 新增市场的领域层检查清单

- [ ] 市场 id 与现有 id 不冲突；小写、可做 URL 段/`venue:ticker` 前缀
- [ ] 时区、币种、交易时段、是否 7×24 写清楚
- [ ] ticker 映射规则写清楚（含大小写、分隔符、特殊代码）
- [ ] 资产类别从 `ASSET_CLASSES` 里选；不要新造字符串
- [ ] 是否需要交易日历/复权/合约乘数；若需要，先补模型
- [ ] `CoverageCell` 声明了哪些 resolution/field；没声明的不要假装有
- [ ] 时区/时间单位（秒/毫秒）在 `parse` 里统一
- [ ] 失败码映射到四类；没有“静默空”
