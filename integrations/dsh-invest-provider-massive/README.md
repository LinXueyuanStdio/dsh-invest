# dsh-invest-provider-massive

Massive（Polygon 改名后的同一套接口）的数据面：5 个 venue、48 个 dataset。

| venue | 市场 | 标的写法 | 切面 |
|---|---|---|---|
| `massive` | 美股 | `AAPL` / `BRK.B` | 目录 / K 线 / 报价 / 详情 / 模拟执行 |
| `massive.index` | 美国指数 | `I:SPX` / `I:NDX` | 目录 / K 线 |
| `massive.fx` | 外汇 | `C:EURUSD` | 目录 / K 线 |
| `massive.crypto` | 加密 | `X:BTCUSD` | 目录 / K 线 |
| `massive.futures` | 美国期货 | `GCZ6` | 目录 / K 线 |

美股 venue 的 `detail` 有 `news` 与 `profile` 两个 section；`execution` 是 `cashPaperExecution`
的模拟执行（paper-only，没有真实下单）。

## 配置

| 字段 | 说明 |
|---|---|
| `MASSIVE_API_KEY` | 设置页、工作区 `.env` 或启动环境。认证头 `Authorization: Bearer`，Key 不进 URL。 |
| `plan` | `free`（缺省）或 `paid`；只影响包内令牌闸。免费档每个资产类别 5 次/分钟，付费档不限。注册期读取，改档需重载插件。 |

上游把限流按**资产类别**分桶（股票 / 期权 / 指数 / 货币 / 期货 / 参考数据各自独立），
包内令牌闸同样按桶计数，不做一个全局额度。收到 429 的桶会再锁一个窗口。
目录翻页只占 `limit - 1` 个名额，给交互行情留一枪。

## 覆盖范围

**K 线**：`1m / 5m / 15m / 30m / 1h / 1d / 1w / 1M`。美股 `adjust` 声明 `none` 与 `qfq`
（`qfq` 对应上游 `adjusted=true`，只按拆股调整）。上游聚合端点的 `limit` 数的是基础聚合，
本包已经按周期换算（`limit × 基础因子`，期货 `1d` 对应 `1session`）。单页 800 根。

**美股报价**：先读一次可以批量取的全市场快照；当前套餐没有快照（HTTP 403）时退到逐只的
最近两根日线（`price` = 最新收盘，`prevClose` = 前一日收盘）。两条路的结果都带数据点时间。

**美股详情**：`/v2/reference/news` 的个股新闻（游标透传）与 `/v3/reference/tickers/{ticker}`
的公司简况（文本简介 + 基本信息 + 标识）。

**dataset（48 个）**：

| 领域 | id（省略 `massive:` 前缀） |
|---|---|
| 市场运营 / 参考 | `market-status` `market-holidays` `exchanges` `condition-codes` `ticker-types` `related-tickers` `stock-day-bar` |
| 宏观（美联储） | `treasury-yields` `inflation` `inflation-expectations` `labor-market` `funding-conditions` |
| 公司行动 / 卖空 | `dividends` `splits` `short-interest` `short-volume` |
| 财务 | `ratios` `income-statements` `balance-sheets` `cash-flow-statements` |
| 技术指标 | `sma` `ema` `rsi` `macd` |
| 期权 | `option-contracts` `option-contract` `option-chain` `option-contract-snapshot` `option-greeks-iv` `option-open-interest` `option-open-interest-by-underlying` `option-exposure` `option-exposure-by-strike` `option-exposure-by-expiration` `option-unusual-trades` |
| 期货 | `futures-products` `futures-contracts` `futures-schedules` `futures-snapshot` `futures-trades` `futures-quotes` `futures-exchanges` `futures-market-status` |
| 外汇 / 加密 | `fx-quotes` `fx-last-quote` `fx-conversion` `crypto-trades` `crypto-last-trade` |

每个 dataset 的参数在 `/dsh-invest/datasets` 的 schema 里。参数名是 `ticker`、`date`、`from`、
`to`、`limit` 这类直白写法；`underlying` 是期权的标的，`ticker` 是期权合约本身。

## 套餐与限制

- 免费 Basic 每个资产类别 5 次/分钟；付费档对已订阅的类别不限。403 是「这把 Key 的套餐没有
  这个端点 / 这个时间范围」，包内折成 `not-covered`；401 与缺 Key 折成 `unconfigured` /
  一条可操作的说明。
- 快照族（`/v2/snapshot/...`、`/v3/snapshot`）、期权链 / 合约快照、历史 Greeks、部分基本面
  （财务三表、比率）在免费档会 403 —— 切面与 dataset 仍注册，失败是 `not-covered`。
  实测这把 Key：股票目录 / K 线 / 新闻 / 简况 / 指标、期货目录与 K 线、期权合约与日线、
  外汇与加密 K 线、五个宏观端点可用；`/v3/snapshot`、`/v2/last/*`、`/v3/quotes/*` 403。
- 免费档的历史窗口有限（股票 Basic 为 2 年）。窗口外的请求返回空页，不是错误。

## 没有接的

- WebSocket（stocks / options / futures / indices / forex / crypto 的实时频道）与 Flat Files。
- `vX` 文档占位的 15 个端点（`/stocks/filings/vX/*`、`/stocks/insiders/vX/*`、
  `/vX/reference/ipos`、`/stocks/vX/float` 等）：文档列出了接口，但用 `v1`–`v4` 实测全是 404。
- Partners（Benzinga / ETF Global / TMX 等第三方）与 Alternative（Fable 消费支出）。
- 全市场日内成交 / 报价的逐笔历史（`/v3/trades/*`、`/v3/quotes/*`）与顶部异动
  （`top-market-movers`）等快照族；以及 `ticker-events` 这类 `vX` 端点。

## 目录

- 股票：`/v3/reference/tickers?market=stocks` 游标翻页，过滤到 `massive` 的标文法。
- 指数 / 外汇 / 加密：同一个端点的 `market=indices / fx / crypto`；指数代码带 `I:`、
  外汇 `C:`、加密 `X:` 前缀（上游写法，原样当 ticker 用）。
- 期货：`/futures/v1/contracts?active=true` 游标翻页。
- 目录 caps 给了 `timeoutMs: 900000`（免费档翻十几页要几分钟），不是默认的 120 秒。
