# 场景第二源：首页榜单与行情页

Status: 已实现（2026-12-01）。落地 19 个场景；两个场景在实现中降级为单源，原因见 §3。

## 0 · 结论

- 当前 72 个场景里，首页榜单 31 条**全部单源**；行情页 10 条已有 7 条是双源/三源。
- 34 个单源场景里，**21 个能加第二源**；实现后 19 个真正接上（两个在映射阶段被否，
  见 §3）。其中 8 条只差一条绑定，5 条要加载荷映射，8 条要在 provider 里加新 dataset；
  其余 13 个没有可用第二家。
- 全部落在既有 provider 包里，不新建包。

## 1 · 机制

**候选身份是 dataset id。** 场景的订阅参数由应用给（首页榜单的参数来自
`HOME_RANKING_SEED.dataset.params`，例如 `{limit:100}`、`{limit:100, sort:'gainers'}`），
原样传给候选的 dataset。所以第二个 dataset 必须接受同一组参数；不收多余参数的
数据集会回 `bad-args`，该候选直接失效。

**载荷契约归应用。** `SceneDeclaration.validate` 是唯一运行时判据。第二家的字段与主源
不同时，用 `SceneBinding.adapt`（2026-12-01 落地）：纯函数，场景层在**校验前与返回前**
各调用一次，缓存仍按键共享原始载荷。新增 dataset 若只为某一个场景服务，可以直接产出
场景形状，不需要 adapt。

**凭据。** 需要 Token / API Key 的候选必须声明 `available()`；否则未配置的工作区里会
多一个永远失败的候选，把「没配」记成「源坏了」。已有范例：`tushare` / `lixinger` 的
`market:index-valuation` 绑定。

**场景 id 不改名。** `home:ranking:eastmoney.etf-amount` 这类 id 里带着原厂名，第二源
接上后 id 不变 —— pin / exclude 与历史样本都挂在它上面。

## 2 · 要加的第二源

### 2.1 只差一条绑定（载荷已同形）

| 场景 | 现在 | 第二源 |
|---|---|---|
| `home:ranking:eastmoney.etf-amount` | `eastmoney:etf-quotes` | `sina:etf-quotes` |
| `home:ranking:eastmoney.etf-gainers` | 同上 | 同上 |
| `home:ranking:eastmoney.etf-losers` | 同上 | 同上 |
| `home:ranking:sina.convertible-gainers` | `sina:convertibles` | `eastmoney:convertible-quotes` |
| `home:ranking:sina.convertible-amount` | 同上 | 同上 |
| `home:ranking:sina.convertible-losers` | 同上 | 同上 |
| `home:ranking:eastmoney.index-quotes` | `eastmoney:index-quotes` | `tencent:index-quotes` |
| `home:ranking:sina.world-indices` | `sina:world-indices` | `eastmoney:world-indices` |

行形状已核对：新浪 ETF / 可转债与东财的列表行都是 `{code,name,price,changePct,amount}`；
腾讯指数快照与东财的四个 id 都是 `sse/szse/chinext/star50`；东财全球指数与新浪是同一套
九个 id。

### 2.2 要加映射（`SceneBinding.adapt`）

| 场景 | 现在 | 第二源 | 映射 |
|---|---|---|---|
| `home:ranking:dsh-invest-home.ths-hot` | `ths:hot-list` | `eastmoney:hot-rank` | `rows` → `items`；缺 `reason`、`period` 参数被忽略 |
| `home:ranking:eastmoney.a-share-limit-up` | `eastmoney:limit-up` | `ths:limit-up` | `items` → `rows`；连板从 `high_days` 文本解析 |
| `home:ranking:eastmoney.a-share-lhb` | `eastmoney:lhb` | `tushare:top-list` | 字段改名 + 数据集补默认交易日 |
| `home:ranking:eastmoney.a-share-gainers` | `eastmoney:hot-stocks` | `sina:a-share-movers` | `code`→`ticker`、`amount`→`turnover` |
| `home:ranking:eastmoney.a-share-net-outflow` | `eastmoney:movers` | `tushare:moneyflow-dc` | `mainNet`→`netInflow`（该榜主列叫 `netInflow`） |

### 2.3 要在 provider 里加 dataset

| 场景 | 现在 | 新 dataset | 上游 |
|---|---|---|---|
| `home:ranking:eastmoney.a-share-gainers` | `eastmoney:hot-stocks` | `sina:a-share-movers` | `Market_Center.getHQNodeData`，`node=hs_a`（只做涨幅方向） |
| `home:ranking:eastmoney.us-gainers` | `eastmoney:us-movers` | `fmp:movers` | FMP `biggest-gainers` / `biggest-losers` |
| `home:ranking:eastmoney.us-losers` | 同上 | 同上 | 同上 |
| `home:ranking:eastmoney.a-share-main-inflow` | `eastmoney:capital-flow` | `tushare:moneyflow-dc` | TuShare `moneyflow_dc`（东财口径，转口），按交易日取全市场 |
| `home:ranking:eastmoney.a-share-net-outflow` | `eastmoney:movers` | 同上 | 同上 |
| `home:ranking:dsh-invest-home.crypto-volume` | `coingecko:top-coins` | `binance:top-tickers` | `ticker/24hr` 全量 |
| `home:ranking:sina.metals` | `sina:metals` | `infoway:metals` | `infoway.fx` 的 XAUUSD / XAGUSD 日线 |
| `market:breadth` | `eastmoney:breadth` | `tushare:market-breadth` | TuShare `daily` 按交易日全市场统计 |

一次读取供两个方向的榜时，dataset 直接按场景的载荷形状给两段（与
`eastmoney:movers` 同构）：新浪给 `{rows, losers}`，TuShare 资金流给
`{rows, netOutflow}`，FMP 给 `{gainers, losers}`。场景请求参数里没有方向，
方向不能在 dataset 侧按参数决定。

## 3 · 口径与边界

- **新浪 ETF**：`etf_hq_fund` 返回约 1743 条，东财是沪深 ETF 池。只承诺
  `code/name/price/changePct/amount`，不承诺同一批标的。
- **新浪 A 股列表**：含北交所（`bj` 开头）。东财涨幅榜也是沪深京，口径接近。
- **Binance**：是交易对不是币种，`id`/`symbol` 用交易对，没有市值。只进「涨幅 / 成交额」。
- **FMP 活跃榜**：两个方向各 50 条上限；`limit > 50` 时按 50 返回。
- **TuShare 涨跌家数**：只统计当日有成交的票；与东财的计数可能差几十只。
- **TuShare 资金流**：`moneyflow_dc` 是东财口径的转口数据，文档里按转口标注；需要
  Token 与对应积分。
- **Infoway 金银**：`infoway.fx` 只有 XAUUSD / XAGUSD，8 个资产里覆盖 2 个，其余进
  `unavailable`。
- **A 股跌幅降级为单源**：该榜的契约要「主力净额」列，新浪的行情列表没有这个字段；
  用成交额冒充会让整张表说假话。
- **加密涨幅降级为单源**：该榜的条目带市值列，Binance 没有市值，接上后整列是破折号。
- **FMP 节奏**：免费档 250 请求/天，一次读取打两个端点，所以 `fmp:movers` 的轮询下限
  与缓存是 15 分钟，不是其它 dataset 的 1 分钟。
- **TuShare 回退窗口**：最近交易日的回退是 14 个自然日（春节/国庆连休可到 8–11 天）。
- **没有第二家的 15 个**：板块 4 条、期货 4 条、港股 2 条、加密市值、`market:global`、
  `market:crypto-top`，以及上面两条降级的榜。这些上游只给点对点报价或只有一家做
  横截面，用批量报价拼排行会在 5s 刷新下打爆上游。

## 4 · 不做

- 已经是双源/三源的 7 个场景。
- 详情 / 资讯 / 公告 / K 线场景：另一套注册面（detail 切面、venue 平面），另立计划。
