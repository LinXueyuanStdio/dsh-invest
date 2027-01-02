<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-massive/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-massive</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-massive"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-massive?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-massive/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[Massive](https://massive.com/)（[原 Polygon.io](https://massive.com/blog/polygon-is-now-massive)）提供股票、指数、外汇、加密货币、期货和期权数据。本包接入这六类行情和 58 个数据集。

## 安装与配置

```bash
pnpm add dsh-invest-provider-massive
```

登录 [API Keys 控制台](https://massive.com/dashboard/keys)，复制密钥并在提供商设置中保存，或配置 `MASSIVE_API_KEY`。使用多个市场前，请按[官方接口目录](https://massive.com/docs/llms.txt)核对账户订阅。`polygon` 插件单独读取 `POLYGON_API_KEY`。

## 市场与标的

| venue | 示例代码 | 历史、批量报价和行情湖以外的能力 |
|---|---|---|
| `massive` 美股 | `AAPL` / `BRK.B` | 目录、全市场快照、新闻、简况、模拟执行 |
| `massive.index` 指数 | `I:SPX` / `I:NDX` | 目录 |
| `massive.fx` 外汇 | `C:EURUSD` | 目录、全市场快照 |
| `massive.crypto` 加密 | `X:BTCUSD` | 目录、全市场快照 |
| `massive.futures` 期货 | `GCZ6` | 在市合约目录 |
| `massive.options` 期权 | `O:SPY280121C00750000` | 按标的加载在市合约目录 |

期货和期权使用 `stock` 市场槽，合约身份包含在 ticker 中。美股执行仅支持模拟盘。

## 请求与推送设置

密钥可来自工作区 `.env` 或启动环境。REST 使用 Bearer 请求头，WebSocket 在握手后的认证帧里发送密钥。密钥不进入 URL。

下面是插件行配置示例。按实际套餐选择推送入口，更改后重载插件。

```yaml
config:
  plan: paid
  stream: delayed
  optionUnderlyings: [AAPL, SPY]
```

- `plan` 默认为 `free`，本地每个资产桶每分钟 5 次。目录翻页为交互请求留一次额度。
  `paid` 取消本地次数限制。[上游按资产类别分别计算订阅额度](https://massive.com/knowledge-base/article/what-is-the-request-limit-for-massives-restful-apis)，
  混合套餐建议保留 `free`。两档收到 429 后都暂停该桶一分钟。
  同一实例的 dataset、目录、行情和详情共用调度，每桶最多同时发 4 个请求、排队 16 个。
  交互等待上限 5 秒，目录翻页 65 秒。排队取消后不再出站。多个进程共用订阅时应集中在一个实例请求。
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

**鉴权排查**。REST 请求成功只能说明 Key 对该接口有效。WebSocket 返回 `auth_failed` 时，
插件会区分套餐未授权（`forbidden`）、Key 认证失败（`unauthorized`）和连接数超限（`rate-limited`）。
先核对订阅的市场、实时或延迟权限，以及是否有其他客户端占用连接。
例如[加密逐笔](https://massive.com/docs/websocket/crypto/trades)需要相应的货币数据订阅。
本地设置 `plan: paid` 不会开通上游权限。只用 REST 时可设 `stream: off`，行情湖仍可回填。

## 覆盖范围

**K 线**：`1m / 5m / 15m / 30m / 1h / 1d / 1w / 1M`。美股 `adjust` 声明 `none` 与 `qfq`
（`qfq` 对应上游 `adjusted=true`，只按拆股调整）。v2 聚合端点的 `limit` 数的是基础聚合，
本包按周期换算。期货 v1 按返回根数计，日线使用 `1session`。单页最多 800 根。

**报价**按市场批量读取快照，每批最多 50 只。若快照返回 403 或缺少某只标的，
尝试读取其最近两根日线，期货取交易时段聚合。回退报价的时间是交易日的 UTC 零点。
限流时保留已成功的行，其余放在 `missing`。全市场快照不做逐只回退。

**行情湖**支持以上六类市场的回填和热读。REST 按时间升序取已收盘的 `trade` K 线，
支持 `1m / 5m / 15m / 30m / 1h / 1d`，美股使用未复权价格。标的代码中的冒号在湖内按路径段编码。
期权未设 `optionUnderlyings` 时目录为空，仍可按完整合约代码回填。

- 日线用交易日的 UTC 零点标记。美股、指数和期权按纽约常规时段规划，小时线按整点对齐。
  日历包含 2024 至 2029 年 NYSE 全日休市日，提前收市日仍按常规收盘时间确认日线。
- 期货先按合约查品种和交易所，再读 [Massive 交易时间表](https://massive.com/docs/rest/futures/schedules)。
  以 UTC 事件判断维护、盘中暂停、提前收市和节日停盘。多个夜盘合并结算时，
  [日线聚合](https://massive.com/docs/rest/futures/aggregates)从最早一晚查询，按 `session_end_date` 入库。
  同一驱动按交易所和品种复用一小时内已加载的日程。上游日程仅覆盖近两年，
  日程无权限、缺页或无法确认边界时仍尝试聚合，保留未核实的缺口。
- [外汇](https://massive.com/knowledge-base/article/what-are-the-forex-market-hours)按纽约时间周五 17 点至周日 17 点休市，
  自动处理夏令时。现货金银 `C:XAUUSD` 和 `C:XAGUSD` 每天 17 至 18 点停报。
  圣诞和元旦前后以完整聚合结果核实停报区间，保留零星报价。加密市场全天开放。

行情湖将已核实的休市段按合约、行情类型和周期写入市场的 `missing_data_checks.csv`。
后续任务复用这些记录。交易时段的普通空响应、错误和限流不会直接核销缺口。
市场日历只给出规划范围，具体品种的休市证据随首次回填写入。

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

dataset 保留成功响应的原始 JSON，包括分页信息和空列表。按接口检查顶层结构，例如市场休假日数组、
涨跌榜的 `tickers` 和常规查询的 `results`。错误对象和无法识别的响应返回 `upstream-error`。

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
