## 🔌 第三方支持

目标是**全市场**。按大类分开看，每个场所都分别回答三件事 —— **行情**（读得到）、**账户**（连得上、看得到余额与持仓）、
**交易**（能下单）。做到哪一格就勾哪一格：`✅ 已实现` · `◻ 规划中` · `— 不适用`。

### 加密

| 场所 | 品种 | 行情 | 账户 | 交易 |
| :--- | :--- | :-: | :-: | :-: |
| Binance 现货 | 现货 | ✅ | ✅ | ✅ |
| Binance 永续 | 永续 | ✅ | ✅ | ✅ |
| Binance Testnet | 测试网 | ✅ | ✅ | ✅ |
| Coinbase | 现货 | ✅ | ◻ | ◻ |
| OKX | 现货 / 永续 | ◻ | ◻ | ◻ |
| Bybit | 现货 / 永续 | ◻ | ◻ | ◻ |
| Kraken | 现货 | ◻ | ◻ | ◻ |
| Deribit | 期权 / 永续 | ◻ | ◻ | ◻ |
| AX Exchange | 衍生品 | ◻ | ◻ | ◻ |
| Hyperliquid | 永续 | ✅ | ◻ | ◻ |
| dYdX | 永续 | ◻ | ◻ | ◻ |
| Derive | 期权 | ◻ | ◻ | ◻ |
| Lighter | 永续 | ◻ | ◻ | ◻ |

### A 股

| 场所 | 行情 | 账户 | 交易 |
| :--- | :-: | :-: | :-: |
| 腾讯自选股 | ✅ | ◻ | ◻ |
| 东方财富 | ◻ | ◻ | ◻ |
| 同花顺 | ◻ | ◻ | ◻ |
| AkShare | ◻ | ◻ | ◻ |
| Tushare | ◻ | ◻ | ◻ |

### 港股

| 场所 | 行情 | 账户 | 交易 |
| :--- | :-: | :-: | :-: |
| 东方财富 | ◻ | ◻ | ◻ |
| 富途 | ◻ | ◻ | ◻ |
| 老虎证券 | ◻ | ◻ | ◻ |
| AkShare | ◻ | ◻ | ◻ |

### 美股

| 场所 | 行情 | 账户 | 交易 |
| :--- | :-: | :-: | :-: |
| Polygon | ◻ | — | — |
| Yahoo Finance | ◻ | — | — |
| Finnhub | ◻ | — | — |
| Alpaca | ◻ | ◻ | ◻ |
| AkShare | ◻ | ◻ | ◻ |

### 多市场券商

| 场所 | 覆盖 | 行情 | 账户 | 交易 |
| :--- | :--- | :-: | :-: | :-: |
| Interactive Brokers | A 股 / 港股 / 美股 / 期货 | ◻ | ◻ | ◻ |

### 期货 · 期权 · 外汇 · 债券 · 指数

| 品种 | 场所 | 行情 | 账户 | 交易 |
| :--- | :--- | :-: | :-: | :-: |
| 商品期货 / 股指期货 | 待定 | ◻ | ◻ | ◻ |
| 期权 | 待定 | ◻ | ◻ | ◻ |
| 外汇 | 待定 | ◻ | ◻ | ◻ |
| 债券 | 待定 | ◻ | ◻ | ◻ |
| 指数 / ETF / 场外基金 | 待定 | ◻ | ◻ | ◻ |

`待定` = 场所尚未选定。

### 预测市场 · 体育博彩

| 场所 | 品种 | 行情 | 账户 | 交易 |
| :--- | :--- | :-: | :-: | :-: |
| Polymarket | 预测市场 | ◻ | ◻ | ◻ |
| Kalshi | 预测市场 | ◻ | ◻ | ◻ |
| Betfair | 体育博彩 | ◻ | ◻ | ◻ |

### 行情数据服务

| 场所 | 覆盖 | 行情 | 账户 | 交易 |
| :--- | :--- | :-: | :-: | :-: |
| Databento | 美股 / 期货 | ◻ | — | — |
| Tardis | 加密 | ◻ | — | — |
| CoinAPI | 加密 | ◻ | — | — |
| FinFeed | 多市场 | ◻ | — | — |
| Blockchain | DeFi | ◻ | — | — |

已经能用的引擎与规则（同样挂在注册面上）：

| 组件 | 现状 | 来源 |
| :--- | :--- | :--- |
| 执行器 | `paper` 模拟盘；`testnet` / `live` 由交易所适配器派生 | 内置 |
| 指标引擎 | Pine 脚本 | [`dsh-invest-pine`](./packages/dsh-invest-pine) |
| 回测引擎 | 核心内置的确定性引擎；独立插件 `dsh-invest-backtest` 规划中 | 内置 |
| 风控规则 | `full-access` / `human-approval`，插件可注册新规则 | 内置 |
| 自选视图 | 自选主表、分组与动态分组 | [`dsh-invest-watchlist`](./packages/dsh-invest-watchlist) |

**场所**是交易所 / 券商 / 数据商；**品种**是 `AssetClass`（`crypto` / `equity` / `future` / `option` / `fx` / `bond` / `index` / `etf` / `fund`），
它决定归一化规则（复权、结算、涨跌停、合约乘数），所以是封闭集合而不是自由文本。交易所接入全部是**应用插件**（核心是微内核）：Binance 由
[`dsh-invest-provider-binance`](./integrations/dsh-invest-provider-binance) 提供，腾讯 A 股由
[`dsh-invest-provider-tencent-finance`](./integrations/dsh-invest-provider-tencent-finance) 提供，
CCXT 多交易所由 [`dsh-invest-provider-ccxt`](./integrations/dsh-invest-provider-ccxt) 提供。
图表标的 `BINANCE.HOST:BTCUSDT` 的 provider 段来自 venue id（`binance` / `binancefutures` /
`binance-testnet` 来自 Binance 插件；`coinbase` / `hyperliquid` / `okx` / `bybit` / `kraken` 来自 CCXT 插件。核心自带的公开源为空）。
