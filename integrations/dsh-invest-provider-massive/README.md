# dsh-invest-provider-massive

Massive（原 Polygon）的六类市场行情与 58 个数据集。接口范围见[官方索引](https://massive.com/docs/llms.txt)。

| venue | 示例代码 | 历史与批量报价以外的能力 |
|---|---|---|
| `massive` 美股 | `AAPL` / `BRK.B` | 目录、全市场快照、新闻、简况、模拟执行 |
| `massive.index` 指数 | `I:SPX` / `I:NDX` | 目录 |
| `massive.fx` 外汇 | `C:EURUSD` | 目录、全市场快照 |
| `massive.crypto` 加密 | `X:BTCUSD` | 目录、全市场快照、行情湖回填与热读 |
| `massive.futures` 期货 | `GCZ6` | 在市合约目录 |
| `massive.options` 期权 | `O:SPY280121C00750000` | 按标的加载在市合约目录 |

期货和期权使用 `stock` 市场槽，合约身份包含在 ticker 中。美股执行仅支持模拟盘。

## 配置

在设置页、工作区 `.env` 或启动环境配置 `MASSIVE_API_KEY`。REST 用 Bearer 请求头，
WebSocket 在握手后的认证帧里发送 Key。Key 不放进 URL。

下面是插件行配置示例。按实际套餐选择推送入口，更改后重载插件。

```yaml
config:
  plan: paid
  stream: delayed
  optionUnderlyings: [AAPL, SPY]
```

- `plan` 默认为 `free`，本地每个资产桶每分钟 5 次。目录翻页为交互请求留一次额度。
  `paid` 取消本地次数限制。两档收到 429 后都暂停该桶一分钟。
- `stream` 可选 `auto`（默认）、`off`、`realtime` 或 `delayed`。`auto` 在免费档关闭推送，
  付费档使用实时入口。延迟档下外汇和加密仍使用它们唯一的实时入口。各频道权限取决于订阅。
- `optionUnderlyings` 默认空，不自动下载期权目录。可用 `massive:option-contracts` 查找合约，
  再用完整 `O:` 代码查询 K 线、报价或订阅推送。配置后仅索引指定标的的未到期合约。

## 推送

| 市场 | 1 分钟 K 线 | 最新价 | 逐笔成交 | 最优买卖价 |
|---|---|---|---|---|
| 美股、期权、期货 | AM | T | T | Q |
| 指数 | AM | V | — | — |
| 外汇 | CA | C 买卖中间价 | — | C |
| 加密 | XA | XT | XT | XQ |

同一工作区和市场共用一条连接，同一频道的最后一个订阅退出时才向上游退订。
上游默认限制每类市场同时一条连接，多工作区共用 Key 时请留意连接额度。
加密推送识别 USD、EUR、GBP、JPY、AUD、BTC、ETH、USDT、USDC 计价的代码。
非 1 分钟 K 线走宿主历史轮询。详见[官方 WebSocket 指南](https://massive.com/docs/websocket/quickstart)。

## 覆盖范围

**K 线**：`1m / 5m / 15m / 30m / 1h / 1d / 1w / 1M`。美股 `adjust` 声明 `none` 与 `qfq`
（`qfq` 对应上游 `adjusted=true`，只按拆股调整）。上游聚合端点的 `limit` 数的是基础聚合，
本包已经按周期换算（`limit × 基础因子`，期货 `1d` 对应 `1session`）。单页 800 根。

**报价**按市场批量读取快照，每批最多 50 只。若快照返回 403 或缺少某只标的，
尝试读取其最近两根日线，期货取交易时段聚合。回退报价的时间是交易日的 UTC 零点。
限流时保留已成功的行，其余放在 `missing`。全市场快照不做逐只回退。

**加密行情湖**用 REST 按时间升序回填，只写已经收盘的 K 线。湖中标的按路径段编码，
热读将 `X:BTCUSD` 映射到同一份数据。

**美股详情**：`/v2/reference/news` 的个股新闻（游标透传）与 `/v3/reference/tickers/{ticker}`
的公司简况（文本简介 + 基本信息 + 标识）。

**dataset（58 个）**：

| 领域 | id（省略 `massive:` 前缀） |
|---|---|
| 市场运营 / 参考 | `market-status` `market-holidays` `exchanges` `condition-codes` `ticker-types` `related-tickers` `stock-day-bar` |
| 宏观（美联储） | `treasury-yields` `inflation` `inflation-expectations` `labor-market` `funding-conditions` |
| 公司行动 / 卖空 | `dividends` `splits` `short-interest` `short-volume` |
| 财务 | `ratios` `income-statements` `balance-sheets` `cash-flow-statements` |
| 技术指标 | `sma` `ema` `rsi` `macd` |
| 美股逐笔与涨跌榜 | `stock-trades` `stock-quotes` `stock-last-trade` `stock-last-quote` `stock-movers` |
| 期权 | `option-trades` `option-quotes` `option-last-trade` `option-contracts` `option-contract` `option-chain` `option-contract-snapshot` `option-greeks-iv` `option-open-interest` `option-open-interest-by-underlying` `option-exposure` `option-exposure-by-strike` `option-exposure-by-expiration` `option-unusual-trades` |
| 期货 | `futures-products` `futures-contracts` `futures-schedules` `futures-snapshot` `futures-trades` `futures-quotes` `futures-exchanges` `futures-market-status` |
| 外汇 / 加密 | `fx-movers` `crypto-movers` `fx-quotes` `fx-last-quote` `fx-conversion` `crypto-trades` `crypto-last-trade` |

每个 dataset 的参数在 `/dsh-invest/datasets` 的 schema 里。参数名是 `ticker`、`date`、`from`、
`to`、`limit` 这类直白写法；`underlying` 是期权的标的，`ticker` 是期权合约本身。

逐笔历史可用 `from` 和 `to` 指定日期或 19 位纳秒时间戳字符串，`order` 取 `asc` 或
`desc`，默认降序。涨跌榜的 `direction` 为 `gainers`（默认）或 `losers`。

## 权限与限制

- 套餐决定可用的历史窗口、快照、逐笔、财务和期权分析权限。数据集遇到缺 Key 或 401
  返回 `unconfigured`，403 返回 `not-covered`，429 返回 `rate-limited`。
- 尚未接入 S3 Flat Files、第三方合作数据、替代数据和部分实验性端点。
- 目录通过游标分页，单次刷新超时 15 分钟。遇到重复游标或超过单个查询的 100 页上限时，
  刷新失败，避免用不完整的结果覆盖原有目录。
