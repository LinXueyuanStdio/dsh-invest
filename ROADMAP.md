## 🔌 第三方支持

目标是**全市场**。按大类分开看，每个场所都分别回答三件事 —— **行情**（读得到）、**账户**（连得上、看得到余额与持仓）、
**交易**（能下单）。做到哪一格就勾哪一格：`✅ 已实现` · `◻ 规划中` · `— 不适用`。

两个上标：`*` = 经 CCXT 统一面接入（自备 API Key；同一套执行器代码，未按交易所逐家调优）· `ᵖ` = 只有模拟盘执行器
（paper），没有真实下单通道。

**核实时点 2026-11-29；provider 数量与 Finnhub 于 2026-12-04 补核**：`integrations/` 下 **54 个 provider 包**，一个源一个包；下表每一格按它们的注册面核对，
不按 README 的愿景。`dsh-invest-workbench` 把这 54 个包全部装进来。

### 加密

| 场所 | 品种 | 行情 | 账户 | 交易 |
| :--- | :--- | :-: | :-: | :-: |
| Binance 现货 | 现货 | ✅ | ✅ | ✅ |
| Binance 永续 | USDⓈ-M / COIN-M | ✅ | ✅ | ✅ |
| Binance Testnet | 测试网现货 | ✅ | ✅ | ✅ |
| Coinbase | 现货 | ✅ | ✅* | ✅* |
| OKX | 现货 | ✅ | ✅* | ✅* |
| Bybit | 现货 | ✅ | ✅* | ✅* |
| Kraken | 现货 | ✅ | ✅* | ✅* |
| Hyperliquid | 永续（USDC 结算） | ✅ | ✅* | ✅* |
| Polymarket 永续 | 永续（`ccxt.polymarket`） | ✅ | ✅* | ✅* |
| Deribit | 现货 / 永续（期权不建模） | ✅* | ✅* | ✅* |
| dYdX | 永续 | ✅* | ✅* | ✅* |
| Derive | 现货 / 永续（期权不建模） | ✅* | ✅* | ✅* |
| Lighter | 现货 / 永续 | ✅* | ✅* | ✅* |
| AX Exchange | 衍生品 | ◻ | ◻ | ◻ |

`binance-testnet` 只注册公开行情（目录 / K 线 / 快照 / 报价 / 盘口推送）；测试网下单走 `binance` venue 的
`testnet` 模式，所以「Binance Testnet」那行的账户与交易是 `binance` 提供的，不是 `binance-testnet`。

CCXT 4.5.90 共 **104 家交易所**，venue 一律 `ccxt.<上游 id>`。六家 curated 各只声明**一个**市场：
`ccxt.coinbase` / `ccxt.okx` / `ccxt.bybit` / `ccxt.kraken` 是现货，`ccxt.hyperliquid` / `ccxt.polymarket` 是永续。
长尾发现会跳过 curated 已认领的交易所 id，所以 OKX / Bybit 的永续、Hyperliquid 的现货目前都不在任何 venue 里 ——
要补得在 curated 表扩项。其余交易所按运行时发现注册（catalog / history / lake / quote / execution，
部分带 stream；Binance 的三个别名额外交给原生插件，不从 ccxt 再注册一份），`future` / `option` 合约类型**不建模**（到期日与行权价不在 ccxt 的静态元数据里），所以
Deribit / Derive 的期权那部分仍是空的。

### A 股

| 场所 | 行情 | 账户 | 交易 |
| :--- | :-: | :-: | :-: |
| 腾讯自选股（A 股 / 指数 / ETF / 港美指数） | ✅ | — | ✅ᵖ |
| 东方财富（沪深京股票 / ETF / 指数 / 板块 / 港美个股） | ✅ | — | ✅ᵖ |
| 同花顺（热榜 / 北向 / 涨停揭秘） | ✅ | — | — |
| TuShare（沪 / 深 / 北三份 venue + 估值 / 财务 / 资金面 dataset） | ✅ | — | ◻ |
| 上交所（ETF 官方目录与日线） | ✅ | — | ✅ᵖ |
| 深交所（ETF 官方目录与日线） | ✅ | — | ✅ᵖ |
| 中证 / 国证（指数成分、权重与估值） | ✅ | — | — |
| 新浪财经（A 股 / 全球指数快照 / 可转债 / ETF 期权链） | ✅ | — | — |
| Yahoo Finance（分钟 / 日线） | ✅ | — | — |
| 巨潮资讯（公告 + 互动问答） | ✅ | — | — |
| 理杏仁（指数 / 个股 / 基金，cn·hk·us） | ✅ | — | — |
| AkShare | ◻ | ◻ | ◻ |

### 港股

| 场所 | 行情 | 账户 | 交易 |
| :--- | :-: | :-: | :-: |
| 长桥 | ✅ | ✅ | ✅ |
| Infoway | ✅ | — | ✅ᵖ |
| 东方财富 | ✅ | — | — |
| Yahoo Finance | ✅ | — | — |
| 富途（本机 FutuOpenD） | ✅ | ✅ | ✅ |
| 老虎证券 | ◻ | ◻ | ◻ |
| AkShare | ◻ | ◻ | ◻ |

### 美股

| 场所 | 行情 | 账户 | 交易 |
| :--- | :-: | :-: | :-: |
| FMP（EOD；分钟需在设置里开 `intraday`） | ✅ | — | ✅ᵖ |
| 长桥 | ✅ | ✅ | ✅ |
| Infoway | ✅ | — | ✅ᵖ |
| Polygon（分钟 / 日线） | ✅ | — | — |
| Yahoo Finance（分钟 / 日线） | ✅ | — | — |
| Twelve Data（分钟 / 日线） | ✅ | — | — |
| Tiingo（分钟 / 日线） | ✅ | — | — |
| Alpaca（分钟 / 日线） | ✅ | ✅ | ✅ |
| 东方财富 | ✅ | — | — |
| 富途（本机 FutuOpenD） | ✅ | ✅ | ✅ |
| SEC EDGAR（公告 / XBRL） | ✅ | — | — |
| Finnhub | ✅ | — | — |
| AkShare | ◻ | ◻ | ◻ |

### 多市场券商

| 场所 | 覆盖 | 行情 | 账户 | 交易 |
| :--- | :--- | :-: | :-: | :-: |
| 长桥 | 港股 / 美股 | ✅ | ✅ | ✅ |
| Infoway | 美 / 港 / A / 日 / 印 / 韩 / 台 / 加密 / 外汇 | ✅ | — | ✅ᵖ |
| 富途 | 港 / 美 / 沪深（实盘限沪深股通标的） | ✅ | ✅ | ✅ |
| Interactive Brokers | 美元股票 · 本机网关 | ◻ | ✅ | ✅ |

**券商接入复核（2026-12-26）**　[富途](./integrations/dsh-invest-provider-futu/src/index.ts)、
[长桥](./integrations/dsh-invest-provider-longbridge/src/index.ts)和 [Alpaca](./integrations/dsh-invest-provider-alpaca/src/index.ts)
都已注册券商模拟与实盘执行器。这里的 ✅ 表示代码已接入，实际可用性取决于地区、账户和交易权限。
富途的[内地股票实盘](https://openapi.futunn.com/futu-api-doc/trade/trade.html)走沪深股通，内地券商资金账户需另接。

#### 新增券商连接（2026-12-26）

下表记录代码和离线验收范围。**19 个限价委托适配器、2 个只读适配器，均未连接券商实测**。每个链接列出凭据、标的代码格式、适用账户和官方协议。沿用工作台的交易所连接入口。账户查询、持仓、报单、查单和撤单独立于行情。Tradier 另提供批量报价和拆股调整日线，使用独立配置的行情凭据。

“测试”表示接入了上游测试地址或模拟模式，可能仅返回样本数据，不代表有完整撮合。未声明测试模式的连接不使用真实账户代替测试。仅供账户和部署获准的场景使用。

| 市场和适配器 | 模式 | 接入条件和限制 |
| :--- | :--- | :--- |
| A 股 · [中泰 XTP](./integrations/dsh-invest-provider-xtp/) / [东方财富 EMT](./integrations/dsh-invest-provider-emt/) | 测试、实盘 | 需分别取得券商 SDK、测试账户和对应权限。已用中泰 2.2.51.1 和东财 2.28.0 官方头文件通过 C++17 语法检查，回调仅以替身测试，尚未链接券商动态库 |
| A 股 · [MiniQMT / XtQuant](./integrations/dsh-invest-provider-xtquant/) | 实盘 | 共用终端协议。国联民生、国盛、国金、湘财分别核实外部调用权限和版本，四家均待联调 |
| A 股 · [东方财富掘金](./integrations/dsh-invest-provider-emquant/) | 实盘 | 独立端和配套 Python 环境 |
| 美股 · [老虎](./integrations/dsh-invest-provider-tiger/) / [moomoo US](./integrations/dsh-invest-provider-moomoo/) | 测试、实盘 | 老虎使用签名认证。moomoo 使用 OpenD 和本地 SDK |
| 美股 · [盈立新加坡](./integrations/dsh-invest-provider-usmart/) | 实盘 | 需获准的交易会话 |
| 港股 · [致富](./integrations/dsh-invest-provider-chief/) | 实盘 | 本机 Open Link，港元现金账户 |
| 港股 · [华盛](./integrations/dsh-invest-provider-vbkr/) | 只读 | 本机专用网关，无法核验当前资金账户，未开放报撤单 |
| 美元股票 · [盈透](./integrations/dsh-invest-provider-ibkr/) / [盛宝](./integrations/dsh-invest-provider-saxo/) | 测试、实盘 | 盈透使用有可信证书的本机 Client Portal Gateway 和 conid。盛宝使用 OAuth 和 UIC |
| 美股 · [微牛](./integrations/dsh-invest-provider-webull/) | 测试、实盘 | 个人 Trading API 或合作应用的 Connect 令牌。授权码交换和续期在获准应用中完成 |
| 美股 · [Tradier](./integrations/dsh-invest-provider-tradier/) / [TradeStation](./integrations/dsh-invest-provider-tradestation/) / [E*TRADE](./integrations/dsh-invest-provider-etrade/) | 测试、实盘 | 分环境配置凭据。E*TRADE 提交前需通过订单预览 |
| 美元账户 · [Trading 212](./integrations/dsh-invest-provider-trading212/) | 测试、实盘 | 使用券商代码，委托查不到时核对历史成交 |
| 美股 · [Robinhood](./integrations/dsh-invest-provider-robinhood/) | 实验性只读 | 需 Trading MCP 专用 OAuth 令牌及真实字段映射。仅验证了协议和样例映射，真实账户核验及交易暂缓 |
| 台股 · [富邦](./integrations/dsh-invest-provider-fubon/) | 测试、实盘 | 需配套 SDK。测试环境账务不能用于核算 |
| 台股 · [永丰金](./integrations/dsh-invest-provider-shioaji/) | 实盘 | Shioaji 和电子凭证，交割银行余额不代表实际可买额 |
| 日股 · [三菱 UFJ eSmart](./integrations/dsh-invest-provider-kabu/) | 测试、实盘 | kabu Station 特定口座，现金按证券端现货可买额展示 |
| 韩股 · [韩国投资证券](./integrations/dsh-invest-provider-kis/) | 测试、实盘 | KIS 国内股票账户 |

**与 Binance 现货对照后的覆盖范围**

21 个连接共投影 36 个执行器，其中实盘 21 个（含 2 个只读）、券商测试环境 14 个、Tradier 本地日线模拟盘 1 个。测试环境需要券商账号，本地模拟盘只用宿主行情与会话账本。

| 能力 | 已接入 | 限制 |
| --- | --- | --- |
| 账户、持仓、权限探测 | 21 家 | 有现价时按现价估值，缺失时按成本估值。可用、冻结和权益分别使用可核实字段 |
| 挂单与对账 | 除 Robinhood 外 20 家 | 遵循各家订单可见范围和分页限制。手工与其他会话订单只参与差异检测。恢复、同步与撤单使用本会话的订单身份 |
| 原生改价 | 老虎、盈立、致富、盈透、盛宝、Tradier、moomoo、富邦、永丰金 | 仅改普通限价单的价格，核验原单号与回查结果。无同单号保证的接口不开放改单 |
| 委托有效期 | 当日有效为默认。老虎、盈透、盛宝、微牛、TradeStation、Trading 212、E*TRADE 另支持 GTC。kabu、TradeStation、E*TRADE 支持 IOC，后两家还支持 FOK | 表单按执行器声明显示，具体交易时段和账户限制由券商决定 |
| 市价、止损限价、止损市价、订单推送 | [Tradier](./integrations/dsh-invest-provider-tradier/README.md) | 账户事件流为可选 Beta，收到通知后回查。其余交易适配器仍按限价能力接入 |
| 目录、全市场快照、实时盘口、行情湖、衍生品及杠杆 | 本批未接入 | 交易授权不代表行情分发授权。没有统一照搬 Binance 的加密货币市场规则 |

七个本机网关需要同步更新并重启，中泰 XTP、东财 EMT 还要用对应券商 SDK 重新编译。旧网关不认识新操作，不能将查询失败视为无挂单。

**暂缓接入的三种协议**

- [国投证券 PTrade](https://www.sdicsc.com.cn/service/trading/software) 需确认获准的外部程序通信方式、账户及委托接口。
- [华泰 MATIC](https://www.htsc.com/en/about/) 需取得股票现金账户双向委托协议或 SDK。手工导入算法参数不足以自动报撤单。
- [嘉信 Schwab](https://developer.schwab.com/products/trader-api--individual) 需核对获授权的 Trader API 账户、订单与 OAuth 规范。

这些协议没有可验证的外部调用契约，暂不注册入口。内地终端或 SDK 还应核对[外部接入资格与部署要求](https://www.amac.org.cn/xwfb/tzgg/202608/P020260902356065183745.pdf)。不随插件分发券商 SDK、证书和账户凭据。

### 期货 · 期权 · 外汇 · 债券 · 指数

| 品种 | 场所 / 面 | 行情 | 账户 | 交易 |
| :--- | :--- | :-: | :-: | :-: |
| 商品 / 股指期货 K 线 | 新浪期货 `sina.futures`（连续合约，日 / 周 / 月） | ✅ | — | — |
| 股指 / 国债期货日行情 | 中金所 `cffex:futures-daily` | ✅ | — | ◻ |
| 商品期货日行情 | 上期所 / 上期能源 / 郑商所（`shfe:*` / `ine:*` / `czce:*`） | ✅ | — | ◻ |
| 商品价格（月度参考） | World Bank Pink Sheet `worldbank:commodities` | ✅ | — | — |
| 期货持仓 | CFTC `cftc:cot`；四家国内交易所 `*:position-rank` | ✅ | — | — |
| 商品期权 | 中金所 / 上期所 / 上期能源 / 郑商所 `*:option-daily` | ✅ | — | ◻ |
| ETF 期权链 | 新浪 `sina:option-chain` | ✅ | — | — |
| 外汇 | Infoway `infoway.fx`；新浪快照 | ✅ | — | ✅ᵖ |
| 债券收益率 / 政策利率 | 美联储 `fed:h15` / `fed:sofr`、ECB、BIS | ✅ | — | — |
| 波动率指数 | Cboe `cboe`（VIX / VVIX / SKEW 等日线） | ✅ | — | — |
| 指数 | 中证 / 国证、理杏仁、东财、腾讯、新浪 | ✅ | — | — |
| 场外基金净值 | 理杏仁 `lixinger:fund-net-value` | ✅ | — | — |

期货与期权的「行情」是**日频横截面 dataset**（或连续合约日线），不是带到期日 / 行权价的合约 K 线：
venue 模型的 `future` / `option` 市场还没有任何源注册（见上面 CCXT 那段的能力边界）。

### 预测市场 · 体育博彩

| 场所 | 品种 | 行情 | 账户 | 交易 |
| :--- | :--- | :-: | :-: | :-: |
| Polymarket | 预测市场 | ✅ | — | ✅ᵖ |
| Kalshi | 预测市场 | ✅ | — | ◻ |
| Betfair | 体育博彩 | ◻ | ◻ | ◻ |

### 数据服务（宏观 / 链上 / 资讯 / 标识）

| 源 | 覆盖 | 行情 | 账户 | 交易 |
| :--- | :--- | :-: | :-: | :-: |
| 美联储 | H.15 国债收益率曲线、SOFR / EFFR | ✅ | — | — |
| 欧洲央行 | 欧元区收益率曲线、关键利率、HICP | ✅ | — | — |
| 国际清算银行 | 政策利率、信贷缺口、房价、实际有效汇率 | ✅ | — | — |
| World Bank | 商品月度价格与指数（Pink Sheet） | ✅ | — | — |
| CFTC | 期货持仓报告（COT） | ✅ | — | — |
| Forex Factory | 本周财经日历 | ✅ | — | — |
| OpenFIGI | 证券标识映射（TICKER / ISIN / CUSIP / SEDOL → FIGI） | ✅ | — | — |
| 理杏仁 | 估值、成分、财务、分红、股本、质押、公告、净值 | ✅ | — | — |
| 巨潮资讯 | A 股公告 | ✅ | — | — |
| SEC EDGAR | 美股申报与 XBRL 指标 | ✅ | — | — |
| CoinDesk / The Block | 加密资讯 RSS | ✅ | — | — |
| CoinGecko | 币种资料、市值榜、全局统计 | ✅ | — | — |
| DeFiLlama | 链 TVL、稳定币流通量 | ✅ | — | — |
| DexScreener | DEX 交易对搜索 | ✅ | — | — |
| Alternative.me | 加密恐慌贪婪指数 | ✅ | — | — |
| Blockchain.com | BTC 链上统计与图表 | ✅ | — | — |
| Viben | 社区关注 / 推荐（首页应用，不注册 invest 数据面；只发 next，不随 workbench 安装） | ◻ | — | — |
| Databento / Tardis / CoinAPI / FinFeed | 美股期货 / 加密 tick 级数据 | ◻ | — | — |

已经能用的引擎与规则（同样挂在注册面上）：

| 组件 | 现状 | 来源 |
| :--- | :--- | :--- |
| 执行器 | `paper` 模拟盘；`testnet` / `live` 由交易所适配器派生 | 内置 |
| 指标引擎 | Pine 脚本 | [`dsh-invest-pine`](./packages/dsh-invest-pine) |
| 回测引擎 | 核心内置的确定性引擎；独立插件 `dsh-invest-backtest` 规划中 | 内置 |
| 风控规则 | `full-access` / `human-approval`，插件可注册新规则 | 内置 |
| 自选视图 | 自选主表、分组与动态分组 | [`dsh-invest-watchlist`](./packages/dsh-invest-watchlist) |
| 投资画布 | 自由卡片 + 因果连线；只发 `next`，不随 workbench 安装 | [`dsh-invest-canvas`](./packages/dsh-invest-canvas) |

**场所**是交易所 / 券商 / 数据商；**品种**是 `AssetClass`（`crypto` / `equity` / `future` / `option` / `fx` / `bond` / `index` / `etf` / `fund`），
它决定归一化规则（复权、结算、涨跌停、合约乘数），所以是封闭集合而不是自由文本。交易所接入全部是**应用插件**（核心是微内核）：Binance 由
[`dsh-invest-provider-binance`](./integrations/dsh-invest-provider-binance) 提供，腾讯 A 股由
[`dsh-invest-provider-tencent-finance`](./integrations/dsh-invest-provider-tencent-finance) 提供，
CCXT 多交易所由 [`dsh-invest-provider-ccxt`](./integrations/dsh-invest-provider-ccxt) 提供。
54 个包与它们各自的面见 [README「整合包：预装的数据源、交易所、应用」](./README.md#整合包预装的数据源交易所应用)：
东财、上交所、深交所、TuShare、理杏仁、中证国证、巨潮、同花顺、新浪、CoinDesk、The Block、
CoinGecko、Polymarket、Kalshi、FMP、Finnhub、长桥、富途、Infoway、Viben、Yahoo、Polygon、Twelve Data、
Alpaca、Tiingo、SEC、Cboe、CFTC、World Bank、中金所、上期所、上期能源、郑商所、美联储、ECB、
BIS、Forex Factory、OpenFIGI、DeFiLlama、DexScreener、Alternative.me、Blockchain.com。

图表标的 `BINANCE:BTCUSDT` 的 provider 段来自 venue id：Binance 插件给 `binance` / `binance-testnet`；
CCXT 插件给 `ccxt.<上游 id>`（`ccxt.coinbase` / `ccxt.okx` / `ccxt.bybit` / `ccxt.kraken` /
`ccxt.hyperliquid` / `ccxt.polymarket` …）；腾讯是 `tencent`（另有 `tencent-1d` / `tencent.index` /
`tencent.index.world`）。核心自带的公开源为空。
