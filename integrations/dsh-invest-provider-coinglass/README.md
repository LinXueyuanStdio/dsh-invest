<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-coinglass/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-coinglass</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-coinglass"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-coinglass?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-coinglass/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[CoinGlass](https://www.coinglass.com/) 汇总多家交易所的加密衍生品数据。本包提供 19 个只读数据集，可查询清算、未平仓合约、资金费率和加密 ETF 资金流。

## 安装与配置

```bash
pnpm add dsh-invest-provider-coinglass
```

登录 [CoinGlass 用户中心](https://www.coinglass.com/user)，按[官方入门指南](https://docs.coinglass.com/reference/quickstart)获取 API Key。在插件页的 CoinGlass 设置中粘贴并保存，或配置 `COINGLASS_API_KEY`。所需指标、时间粒度和历史范围须包含在你的 [API 套餐](https://docs.coinglass.com/reference/plans-and-permissions)中。

## 常用数据集

```text
dataset:  coinglass:liquidation-history   按币种聚合的清算金额（USD）
dataset:  coinglass:open-interest          按币种聚合的未平仓合约开高低收
dataset:  coinglass:funding-rate           按交易所 / 交易对的资金费率开高低收
dataset:  coinglass:etf-flows              加密 ETF 的每日净流入与逐只 ETF 明细
```

本包**只有 host 半**，不注册 venue / K 线 / 推送 / 执行面：CoinGlass 是数据平台，
没有可交易标的与市场轴。

> 数据来源：**Data Source: CoinGlass**。CoinGlass 聚合自多家交易所，聚合值与自算
> 指标按其口径发布；使用或展示数据时必须保留这条署名，见「条款」。

## 密钥读取与保存

- 读取顺序：工作区 `.env` → 启动环境 → 官方凭据域（由宿主的凭据接缝完成）；
- 请求头：`CG-API-KEY`，不进 URL；
- 保存空值不会清掉已有的 Key；
- 写入只落官方凭据域，本包不落自己的文件。

## 基础 dataset（4 个）

### `coinglass:liquidation-history`

按币种聚合多个交易所的多头 / 空头清算金额（USD）。

| 参数 | 必填 | 说明 |
|---|---|---|
| `coin` | 是 | 币种符号，例如 `BTC`（大小写不敏感，回显为大写） |
| `exchanges` | 否 | 逗号分隔的交易所，缺省 `Binance,OKX,Bybit`；拼错的名字会被上游静默忽略 |
| `interval` | 否 | 缺省 `1d`；可用值见下表 |
| `limit` | 否 | 1–1000，缺省 90 |

```json
{
  "coin": "BTC",
  "interval": "1d",
  "exchanges": ["Binance", "OKX", "Bybit"],
  "points": [
    { "time": 1792458000000, "longUsd": 12165585.73, "shortUsd": 120906.06 }
  ]
}
```

`points` 按 `time` 升序（UTC 起点，毫秒）；`time` 是区间的**开始**时刻。

### `coinglass:open-interest`

按币种聚合的未平仓合约（Open Interest）开高低收。

| 参数 | 必填 | 说明 |
|---|---|---|
| `coin` | 是 | 币种符号，例如 `BTC` |
| `interval` | 否 | 缺省 `1d` |
| `limit` | 否 | 1–1000，缺省 365 |
| `unit` | 否 | `usd`（缺省）或 `coin` |

```json
{
  "coin": "BTC",
  "interval": "1d",
  "unit": "usd",
  "points": [
    { "time": 1792458000000, "open": 52535242819, "high": 52637733397, "low": 52281644124, "close": 52637733397 }
  ]
}
```

`unit: "coin"` 是按合约面值与价格折算的币数量，**不能**当作交易所直接上报的原生
币数量。聚合值由 CoinGlass 算，覆盖哪些交易所以其口径为准。

### `coinglass:funding-rate`

单个交易所 / 交易对的资金费率开高低收。

| 参数 | 必填 | 说明 |
|---|---|---|
| `exchange` | 是 | 交易所名，例如 `Binance`、`OKX` |
| `symbol` | 是 | 交易所的交易对写法，例如 `BTCUSDT` |
| `interval` | 否 | 缺省 `1d` |
| `limit` | 否 | 1–1000，缺省 90 |

```json
{
  "exchange": "Binance",
  "symbol": "BTCUSDT",
  "interval": "4h",
  "points": [
    { "time": 1792458000000, "open": 0.008789, "high": 0.009085, "low": 0.008441, "close": 0.009059 }
  ]
}
```

资金费率是**百分数**（`0.01` 表示 0.01%，不要再乘 100）。`close` 是区间结束时的
**预测**资金费率，不是最终结算值；`interval` 只是开高低收的周期，不代表结算周期。

### `coinglass:etf-flows`

加密 ETF 的每日净流入 / 流出与逐只 ETF 明细。

| 参数 | 必填 | 说明 |
|---|---|---|
| `asset` | 否 | `bitcoin`（缺省）/ `ethereum` / `solana` / `xrp` / `hype` |
| `days` | 否 | 1–365，缺省 90；本地截取最近 N 天 |

```json
{
  "asset": "bitcoin",
  "days": 90,
  "points": [
    {
      "time": 1704931200000,
      "flowUsd": 655300000,
      "priceUsd": 46663,
      "etfFlows": [
        { "ticker": "GBTC", "flowUsd": -95100000 },
        { "ticker": "IBIT", "flowUsd": 111700000 }
      ]
    }
  ]
}
```

- 上游一次返回**全量历史**（2026-10 时为 712 天，约 415 KiB），本包在本地按 `days`
  截取后再返回，避免超过 dataset 的 512 KiB 载荷上限。
- `flowUsd` 为正表示净流入，为负表示净流出。
- `etfFlows[].flowUsd` 缺失时是 `null`：上游部分记录没有这个字段，**不能当 0 用**。
- `priceUsd` 是当日 UTC 的对应资产（`asset`）日线开盘价，不是 ETF 份额价格，也不是美股收盘价。

## 扩展 dataset（15 个，Hobbyist 档）

除上面四张外，还注册了这些只读 dataset（均走同一个令牌闸、同样的错误口径）：

| dataset | 上游 | 内容 |
|---|---|---|
| `coinglass:exchange-rank` | `/api/futures/exchange-rank` | 各交易所的未平仓、24h 成交额、24h 清算 |
| `coinglass:pairs-markets` | `/api/futures/pairs-markets` | 某币种各交易所永续交易对的价格、涨跌、未平仓、资金费率 |
| `coinglass:liquidation-coins` | `/api/futures/liquidation/coin-list` | 按币种 1 / 4 / 12 / 24 小时的清算拆分 |
| `coinglass:liquidation-exchanges` | `/api/futures/liquidation/exchange-list` | 按交易所的清算额（可限币种与时间窗） |
| `coinglass:open-interest-exchanges` | `/api/futures/open-interest/exchange-list` | 某币种各交易所未平仓与变化 |
| `coinglass:long-short-ratio` | `/api/futures/global-long-short-account-ratio/history` 等三条 | 全局账户 / 大户账户 / 大户持仓多空比（`kind`） |
| `coinglass:funding-rate-weighted` | `/api/futures/funding-rate/oi-weight-history` 等 | 未平仓加权 / 成交量加权资金费率（`weight`） |
| `coinglass:option-max-pain` | `/api/option/max-pain` | 各到期日最大痛点与看涨 / 看跌名义持仓 |
| `coinglass:option-info` | `/api/option/info` | 各交易所期权未平仓汇总 |
| `coinglass:basis` | `/api/futures/basis/history` | 交易对的基差百分比历史 |
| `coinglass:cgdi` | `/api/futures/cgdi-index/history` | CoinGlass 衍生品指数日序列 |
| `coinglass:cdri` | `/api/futures/cdri-index/history` | CoinGlass 衍生品风险指数日序列 |
| `coinglass:coinbase-premium` | `/api/coinbase-premium-index` | Coinbase 相对 Binance 的 BTC 溢价历史（时间已折成毫秒） |
| `coinglass:exchange-balance-list` | `/api/exchange/balance/list` | 各交易所某币种的链上余额与 1 / 7 / 30 天变化 |

另有一个通用入口 `coinglass:api`：`path` 取端点总览里的 168 条 REST 路径之一，`query`
原样进查询串，`maxRows` 可把数组结果截到尾部 N 条（缺省 1000），返回 `{ path, data }`。它同样走
Key、令牌闸与业务码判定；响应超过 512 KiB 时核心会拒收（先收窄 query 或减少 `maxRows`）。

行情的「加密货币」页里，`coinglass:liquidation-coins`、`exchange-rank`、
`pairs-markets`、`long-short-ratio`、`etf-flows`、`option-max-pain`、
`exchange-balance-list`、`basis` 分别由 `market:crypto-*` 场景绑定到对应的衍生品卡片。
选源时，8 个绑定都会按当前工作区检查 `COINGLASS_API_KEY`，缺少凭据时不参与选源。
检查只读取配置，不调用 CoinGlass 接口。旧版核心无参调用可用性检查时会保留候选，
由 dataset 读取时检查工作区凭据，缺少凭据返回 `unconfigured`。场景没有候选或都未配置时卡片隐藏。

## 周期、时点与覆盖

所有带 `interval` 的端点接受：`1m, 3m, 5m, 15m, 30m, 1h, 2h, 4h, 6h, 8h, 12h, 1d, 1w`。
**可用范围取决于套餐**：Hobbyist 最短 4 小时、`1d` 可查全历史；Startup 最短 30 分钟；
Standard 起才有 1 分钟。超过套餐权限时上游返回业务码 `403`，本包折成 `not-covered`。

- `limit` 的单位是点；同一时间窗内给 `start_time` / `end_time` 时条数由时间窗决定，
  不一定等于 `limit`（本包不传时间窗参数，只读最近的 `limit` 条）。
- 未结束的最后一根会继续变化，**已结束的区间也可能被上游回补修订**；不要把它当最终值。
- CoinGlass 的聚合端点会把没有数据 / 没有该交易对的交易所排除，聚合值不一定覆盖所有所。
- 本包把轮询下限与缓存生存期都设为 5 分钟。

## 限流与错误

- 同一插件实例的 **19 个 dataset** 共享[Hobbyist 档每分钟 30 次](https://docs.coinglass.com/reference/getting-started-with-your-api)的滑动窗口。
  本地最多 4 个在途请求、16 个排队请求。等待额度和并发名额合计最多 2 秒，超限返回 `rate-limited`。
- HTTP 或业务码 `429` 让全部接口冷却 60 秒，冷却期间不发新请求。排队取消即移除。
  不同宿主进程各自计数，使用同一额度时应集中在一个实例出站。
- **HTTP 200 不代表成功**：响应 JSON 的字符串 `code` 必须等于 `"0"`。
  本包的错误映射：

| 情形 | 数据面错误码 |
|---|---|
| 没配 Key / `401` / `400 Invalid API key provided` | `unconfigured` |
| `403`（套餐或周期无权限） | `not-covered` |
| `429` / HTTP 429 | `rate-limited` |
| 参数不合法（本地校验） | `bad-request` |
| 其它业务错误、HTTP 非 2xx、响应形状不认识 | `upstream-error` |

- 上游 `data: []` 是合法空页，返回 `points: []`，不是错误。

## 条款

CoinGlass API Terms of Use（<https://www.coinglass.com/api-terms>）：

- 数据只能作为应用内的**辅助组件**，不能成为核心价值或主要服务；
- 未经事先书面同意，不得再分发、出售、代理转发或批量建库；
- 不得向第三方共享 API Key；
- 展示或使用数据时必须署名 **“Data Source: CoinGlass”** 或 “Powered by CoinGlass”，
  条件允许时附上官网链接。

本包不打包或再分发任何 CoinGlass 数据，也不共享 API Key：每个用户用自己的 Key
本机直连（宿主的短时内存缓存只为同一次展示）。使用前请阅读 CoinGlass 的条款与隐私政策。

## 端点

- 文档首页：<https://docs.coinglass.com/reference/getting-started-with-your-api>
- 端点总览：<https://docs.coinglass.com/reference/endpoint-overview>
- 按币聚合清算历史：`GET /api/futures/liquidation/aggregated-history`
- 按币聚合未平仓合约：`GET /api/futures/open-interest/aggregated-history`
- 资金费率开高低收：`GET /api/futures/funding-rate/history`
- ETF 流量历史：`GET /api/etf/{asset}/flow-history`
