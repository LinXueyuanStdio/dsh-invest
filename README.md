<p align="center"><strong>简体中文</strong> | <a href="./README.en.md">English</a></p>

<p align="center">
  <img src="./assets/readme/hero.png" width="100%"
       alt="dsh-invest（大烧货投资）：让 DeepSeek Harness 创造财富">
</p>

<p align="center">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://www.npmjs.com/package/dsh-invest"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest?label=npm&color=4d6bfe"></a>
  <a href="./packages/dsh-invest/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-4d6bfe.svg"></a>
</p>

<p align="center"><strong>一句话，让 DeepSeek Harness 创造财富</strong></p>

**dsh-invest（大烧货投资）** 是 [DSH（DeepSeek Harness）](https://github.com/deepseek-ai/deepseek-harness) 的投资插件。

面向个人交易用户：
1. 自由：数据存本地，模型自己选，插件可选配；
2. 公开：自选、图表和策略都是可分享的文件，可随时备份与迁移；
3. 透明：策略执行、模型调用均可追溯，所有操作都有记录；
4. 插件化：数据源、交易所、执行器、前端组件等都可以通过插件扩展，按需安装，灵活组合。

特别地，立足于 AI 时代，我们提出「一句话」理念：
- 用一句话，让 DSH 自动完成选股、画图、分析、复盘，营造**许愿式结伴交易**体验
- 用一句话，让 DSH 持续盯盘、跟踪市场、执行策略，昼夜不息，**资本永不眠**
- 用一句话，让 DSH 迭代你的交易策略，**赚到超过 token 费的钱**，达成输出价值为正的 RSI 循环

希望大烧货投资能辅助你，持续迭代你的个人交易策略，让每一次交易都更智能、更高效。

> 🛡️ 对数据的存储、策略的执行以及交易的安全都有严格的设计与保障。长期针对内存占用和性能瓶颈进行优化，确保策略长时运行，挂在后台甚至不影响到玩游戏。

> ⚠️ 行情、图表、账户与交易接的都是真实数据与真实接口。这不构成投资建议。

## 📈 看盘：画指标、画线、看多图

<p align="center">
  <img src="./assets/readme/chart.png" width="640"
       alt="K 线图示例">
</p>

- **指标**：一段 Pine 脚本就能挂到图上。上面那张图的 BB / BOP / MACD 就是这么来的 —— 一句话让 agent 写，它调 `chart.apply_script` 挂上去。
- **线、通道、形态与标注**：趋势线、斐波那契、矩形、文字标注用画图工具画，全部落在 `chart.json` 的 `drawings` 里 —— 备份、迁移就是拷文件；脚本画出来的线与指标一起渲染。
- **多图**：一份 `chart.json` 一张图，想开多少张开多少张；能导入别人分享的 `chart.json`，关掉 tab 文件还在，误删也能从回收站捞回来。

## 🔎 研究：从一句话到一组票

<p align="center">
  <img src="./assets/readme/watchlist.png" width="640"
       alt="自选：BTC / ETH / SOL / BNB / XRP 五行的最新价、24 小时成交额、涨跌幅与迷你走势">
</p>

- **一句话选股**：描述条件（比如「24 小时成交额前 20、涨幅超过 2%」），自选调用你配置的模型，从真实标的池里挑，把结果直接落成一个分组。
- **动态分组**：分组可以设周期自动刷新 —— 到点重跑一次模型，组里的票跟着变，不用你手动维护。
- **普通分组照常**：手动加、批量勾选、表头排序、列显隐、点开看概览与分时；一万行也能高性能渲染。

## ⚡ 交易：从一句话到成交

**一句话自动交易。** 新开一个会话说「帮我交易」。它会问清缺的配置，然后把账户、策略、Executor Session、第一笔单一次建好 ——
设置、新建策略向导、下单抽屉，你一个都不用点。

**它提议，你点头。** 风控模式设成 `human-approval`，下单先停在待确认队列 —— 「批准」这一下永远由你来点。也可以设成 `full-access`，让它完全自动执行 —— 你仍然可以随时插话、打断、撤销。

<p align="center">
  <img src="./assets/readme/approval-strip.png" width="320"
       alt="Executor Session 页的待审批卡片（等待确认：buy 0.001 BTC/USDT @ 10000，批准 / 拒绝），下面是日志里同一笔单的「等待批准」记录">
</p>

**每次运行都留得下。** 一个 Executor Session 就是 `sessions/<slug>/` 一个目录：检查点、逐笔成交、结果报告都在里面，随时可查、可备份、可重跑。
回测跑历史数据，模拟盘跑实时行情配虚拟账本，实盘接真实交易所 —— 同一份策略、同一套契约，区别只在撮合与账本。

<p align="center">
  <img src="./assets/readme/strategy.png" width="100%"
       alt="投资策略页：BTC 动量策略的两个模拟盘 Executor Session（已中断、已停止），状态、盈亏 +$17.42 与 +$23.89、订单与成交数；下面是 strategy.md 正文与「关于」里的硬性上限">
</p>

**盯盘。** 给 Executor Session 加价格触发器（穿越某个价、涨跌幅超过多少），到点它会自己醒来干活 —— 页面关着也不耽误。

**你也可以自己点。** 设置里建账户 → 向导建策略 → 下单抽屉，走的是同一批动作。

<p align="center">
  <img src="./assets/readme/order-ticket.png" width="240"
       alt="下单面板：BTC/USDT 现货、买入/卖出、限价与市价/条件委托、可用余额、委托价格与数量、滑杆、止盈止损、GTC，以及强平价格、保证金与可开统计">
</p>

## 🧩 功能清单

| 能力 | 你怎么用 |
|---|---|
| 金融图表 | K 线、Pine 指标、多图与布局；一份 `chart.json` 一张图 |
| 自选股 | 实时价 / 成交额 / 走势 / 详情；批量、排序、列、万行 |
| 一句话画图 | 说一句，指标脚本写好并挂到图上 |
| 一句话选股 | 描述条件 → 动态分组 → 周期自动刷新 |
| 一句话自动交易 | 建账户 / 策略 / Executor Session / 下单，全由 `invest_action` 完成 |
| 人机协同 | 策略挂到会话上，它提议、你批准；`熔断开关` 随时停掉 Executor Session |
| 回测 | 同一策略跑历史，结果写 `result.json`；外部回测引擎可注册 |
| 盯盘 | 价格 / 涨跌幅触发器叫醒 Executor Session |
| 多市场 · 多账户 · 多策略 | 一个工作区里并存；一个 Executor Session 绑多个市场、多个账户 |
| 第三方数据源 / 交易所 / 执行器 | 七个注册面，腾讯 A 股是现成示例 |


## 📦 安装

你可以直接安装整合包：

```bash
# 整合包的包名是 dsh-invest-workbench 而不是 dsh-invest（后者是核心包）
dsh plugin --profile web add dsh-invest-workbench
```

装完**重启 DSH 并刷新页面**，右侧栏会出现 `投资` tab。

数据源、代理、账户与偏好都在界面里配，或者让 agent 帮你改。你不需要手改文件。

> 🖥️ **DSH Desktop**：`desktop` profile 由 Electron 应用独占管理，命令行改不了。
> 用应用内的**插件**页 → 添加插件 → 填 `dsh-invest` 或本**包目录的绝对路径**。

如果你不想安装多余的数据源插件 -- 比如你只投资 A 股，不炒币 -- 可以安装一个核心包 + 数据源插件包

- 核心包（必装）：[`dsh-invest`](./packages/dsh-invest)
- 供应商插件包（选装）：[`dsh-invest-provider-*`](./integrations)

安装核心包：

```bash
# npm 包名就是无 scope 的 dsh-invest
dsh plugin --profile web add dsh-invest

# 本地开发：装的是包目录，不是仓库根（根没有 dsh 元数据）
dsh plugin --profile web add /path/to/dsh-invest/packages/dsh-invest
```

安装供应商插件包：

从以下 [**整合包支持的数据源和交易所**](#整合包支持的数据源和交易所) 章节中选装。

以 dsh-invest-provider-ccxt 为例：

```bash
dsh plugin --profile web add dsh-invest-provider-ccxt
# 或
dsh plugin --profile web add /path/to/dsh-invest/integrations/dsh-invest-provider-ccxt
```

## 整合包支持的数据源和交易所

### 🇨🇳 A 股

| 名称 | 供应商插件包 | API KEY | 功能支持 |
| ---- | ---- | ---- | ---- |
| 腾讯财经 | [dsh-invest-provider-tencent-finance](./integrations/dsh-invest-provider-tencent-finance) | 免费 | 沪深京 A 股、指数与 ETF:目录、分钟～月 K 线、实时报价、盘口与分笔;港股日线;首页「成交趋势」卡 |
| 东方财富 | [dsh-invest-provider-eastmoney](./integrations/dsh-invest-provider-eastmoney) | 免费 | 沪深京股票、ETF、板块、指数、港股、美股与全球指数;目录、分钟～月 K 线、详情分时;热榜、资金流、龙虎榜、涨停、可转债、财经日历等 38 张数据表;首页发现页卡片 |
| [理杏仁](https://www.lixinger.com/) | [dsh-invest-provider-lixinger](./integrations/dsh-invest-provider-lixinger) | [申请 API KEY](https://www.lixinger.com/open/api/token) | 指数估值、成分、K 线、跟踪基金;个股估值、财务、分红、公告、质押;基金资料、净值、分红;共 15 张数据表 |
| [TuShare](https://tushare.pro) | [dsh-invest-provider-tushare](./integrations/dsh-invest-provider-tushare) | [申请 API KEY](https://tushare.pro/user/token) | 沪、深、北三份行情:目录、日 / 周 / 月 K 线(前 / 后复权);每日指标、财务三表、财务指标、资金流、龙虎榜、股东户数、分红、指数估值、市场宽度共 9 张数据表,需 2000 积分 |
| 同花顺 | [dsh-invest-provider-ths](./integrations/dsh-invest-provider-ths) | 免费 | 人气热榜、北向分钟、涨停揭秘 |

### 📈 场内 ETF 与指数

| 名称 | 供应商插件包 | API KEY | 功能支持 |
| ---- | ---- | ---- | ---- |
| 上交所 | [dsh-invest-provider-sse](./integrations/dsh-invest-provider-sse) | 免费 | 沪市 ETF 目录、日线与盘中推送 |
| 深交所 | [dsh-invest-provider-szse](./integrations/dsh-invest-provider-szse) | 免费 | 深市 ETF 目录、日线与盘中推送 |
| [中证 / 国证](https://www.csindex.com.cn) | [dsh-invest-provider-cnindex](./integrations/dsh-invest-provider-cnindex) | 免费 | 官方指数成分、权重与估值 |
| [Cboe](https://www.cboe.com/indices/) | [dsh-invest-provider-cboe](./integrations/dsh-invest-provider-cboe) | 免费 | VIX / VVIX / SKEW 等 Cboe 指数的日线与最新截面 |

### 🇭🇰 港股

| 名称 | 供应商插件包 | API KEY | 功能支持 |
| ---- | ---- | ---- | ---- |
| [长桥](https://longbridge.com) | [dsh-invest-provider-longbridge](./integrations/dsh-invest-provider-longbridge) | [申请 API KEY](https://open.longbridge.com/) | 港股与美股行情、盘口、资讯、简况、账户与交易 |
| [Infoway](https://docs.infoway.io) | [dsh-invest-provider-infoway](./integrations/dsh-invest-provider-infoway) | [申请 API KEY](https://docs.infoway.io/getting-started/api-key-application) | 目录、多周期 K 线、盘口与模拟盘 |
| [Futu](https://www.futunn.com) | [dsh-invest-provider-futu](./integrations/dsh-invest-provider-futu) | 免费 | 港股、美股、沪股与深股的目录、分钟～日线,需本机 FutuOpenD |

### 🇺🇸 美股

| 名称 | 供应商插件包 | API KEY | 功能支持 |
| ---- | ---- | ---- | ---- |
| [Yahoo Finance](https://finance.yahoo.com) | [dsh-invest-provider-yahoo](./integrations/dsh-invest-provider-yahoo) | 免费 | 美股、港股与 A 股的目录、分钟～日线,非官方接口、不复权 |
| [FMP](https://site.financialmodelingprep.com) | [dsh-invest-provider-fmp](./integrations/dsh-invest-provider-fmp) | [申请 API KEY](https://site.financialmodelingprep.com/developer/docs) | 日线、目录、简况、资讯、ETF 持仓、指数成分与涨跌榜 |
| [Finnhub](https://finnhub.io) | [dsh-invest-provider-finnhub](./integrations/dsh-invest-provider-finnhub) | [申请 API KEY](https://finnhub.io/register) | 美股、外汇与加密:目录、分钟～月线、实时报价、简况、资讯、逐笔推送;财报与预期、股东、基金 / ETF、债券、宏观、另类数据等 107 张数据表,免费档不含 K 线 |
| [长桥](https://longbridge.com) | [dsh-invest-provider-longbridge](./integrations/dsh-invest-provider-longbridge) | [申请 API KEY](https://open.longbridge.com/) | 港股与美股行情、盘口、资讯、简况、账户与交易 |
| [Infoway](https://docs.infoway.io) | [dsh-invest-provider-infoway](./integrations/dsh-invest-provider-infoway) | [申请 API KEY](https://docs.infoway.io/getting-started/api-key-application) | 目录、多周期 K 线、盘口与模拟盘 |
| [Futu](https://www.futunn.com) | [dsh-invest-provider-futu](./integrations/dsh-invest-provider-futu) | 免费 | 港股、美股、沪股与深股的目录、分钟～日线,需本机 FutuOpenD |
| [Polygon](https://polygon.io) | [dsh-invest-provider-polygon](./integrations/dsh-invest-provider-polygon) | [申请 API KEY](https://polygon.io/dashboard/api-keys) | 目录、分钟～日线,免费档 5 次/分、2 年历史,不复权 |
| [Twelve Data](https://twelvedata.com) | [dsh-invest-provider-twelvedata](./integrations/dsh-invest-provider-twelvedata) | [申请 API KEY](https://twelvedata.com/account/api-keys) | 目录、分钟～日线,免费档 8 次/分,不复权 |
| [Alpaca](https://alpaca.markets) | [dsh-invest-provider-alpaca](./integrations/dsh-invest-provider-alpaca) | [申请 API KEY](https://app.alpaca.markets/signup) | 目录、分钟～日线,免费档 IEX、最近 15 分钟受限 |
| [Tiingo](https://www.tiingo.com) | [dsh-invest-provider-tiingo](./integrations/dsh-invest-provider-tiingo) | [申请 API KEY](https://www.tiingo.com/account/api/token) | 目录、分钟～日线,免费档 500 标的/月,不复权 |


### 🌍 全球多市场

| 名称 | 供应商插件包 | API KEY | 功能支持 |
| ---- | ---- | ---- | ---- |
| [Infoway](https://docs.infoway.io) | [dsh-invest-provider-infoway](./integrations/dsh-invest-provider-infoway) | [申请 API KEY](https://docs.infoway.io/getting-started/api-key-application) | 美股、港股、A 股、日股、印股、韩股、台股、加密与外汇:目录、多周期 K 线、盘口、现货金银与模拟盘 |
| [新浪财经](https://finance.sina.com.cn) | [dsh-invest-provider-sina](./integrations/dsh-invest-provider-sina) | 免费 | 全球指数、期货、贵金属、可转债、ETF、A 股异动、港股、美股、期权链与指数成分;期货日线 |
| [OpenFIGI](https://www.openfigi.com) | [dsh-invest-provider-openfigi](./integrations/dsh-invest-provider-openfigi) | 免费 | 证券标识映射:TICKER / ISIN / CUSIP / SEDOL → FIGI |

Infoway 的九个市场是九个独立 venue(`infoway.us` / `.hk` / `.cn` / `.jp` / `.in` /
`.kr` / `.tw` / `.crypto` / `.fx`),ticker 用上游原生写法(带交易所后缀,如 `AAPL.US`、
`00700.HK`、`600519.SH`)。免费档每秒 1 次请求、分钟历史约半年、只开放部分标的;本包遇到
`429` 会自动退避。外汇没有周/月线(上游在周/月边界会给两根重叠的 bar,采信哪根要靠猜)。

### 📊 期货

| 名称 | 供应商插件包 | API KEY | 功能支持 |
| ---- | ---- | ---- | ---- |
| [World Bank](https://www.worldbank.org/en/research/commodity-markets) | [dsh-invest-provider-worldbank](./integrations/dsh-invest-provider-worldbank) | 免费 | Pink Sheet 商品月度价,1960 起、70+ 品种 |
| [CFTC](https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm) | [dsh-invest-provider-cftc](./integrations/dsh-invest-provider-cftc) | 免费 | 美国期货持仓周报:商业 / 非商业 / 管理基金的多空与周变化;legacy / 拆解 / TFF 三份报表 |
| [中金所](http://www.cffex.com.cn) | [dsh-invest-provider-cffex](./integrations/dsh-invest-provider-cffex) | 免费 | 期货与期权日行情(含 Delta)、会员持仓前 20 名 |
| [上期所](https://www.shfe.com.cn) | [dsh-invest-provider-shfe](./integrations/dsh-invest-provider-shfe) | 免费 | 期货与期权日行情(含 Delta)、会员持仓前 20 名 |
| [上期能源](https://www.ine.cn) | [dsh-invest-provider-ine](./integrations/dsh-invest-provider-ine) | 免费 | 原油、燃料油、20 号胶、国际铜与集运指数的日行情、期权与持仓排名 |
| [郑商所](https://www.czce.com.cn) | [dsh-invest-provider-czce](./integrations/dsh-invest-provider-czce) | 免费 | 期货与期权日行情(含 Delta 与隐含波动率)、品种级 / 合约级持仓排名 |

### 🏛 宏观

| 名称 | 供应商插件包 | API KEY | 功能支持 |
| ---- | ---- | ---- | ---- |
| [美联储](https://www.federalreserve.gov/releases/h15/) | [dsh-invest-provider-federal-reserve](./integrations/dsh-invest-provider-federal-reserve) | 免费 | H.15 国债收益率曲线(1m–30y)与 SOFR / EFFR |
| [欧洲央行](https://data.ecb.europa.eu) | [dsh-invest-provider-ecb](./integrations/dsh-invest-provider-ecb) | 免费 | 欧元区收益率曲线、关键利率与 HICP 同比;欧元外汇参考汇率 |
| [国际清算银行](https://stats.bis.org) | [dsh-invest-provider-bis](./integrations/dsh-invest-provider-bis) | 免费 | 政策利率、信贷缺口、房价与实际有效汇率 |
| [Forex Factory](https://www.forexfactory.com/calendar) | [dsh-invest-provider-forex-factory](./integrations/dsh-invest-provider-forex-factory) | 免费 | 本周财经日历:影响级别、预期与前值 |

### 🔮 预测市场

当前开箱可用的有两家预测市场,各由独立 provider 提供:

| 名称 | 供应商插件包 | API KEY | 功能支持 |
| ---- | ---- | ---- | ---- |
| [Polymarket](https://polymarket.com) | [dsh-invest-provider-polymarket](./integrations/dsh-invest-provider-polymarket) | 免费 | 目录、概率 K 线、快照、简况与模拟盘 |
| [Kalshi](https://kalshi.com) | [dsh-invest-provider-kalshi](./integrations/dsh-invest-provider-kalshi) | 免费 | 目录、60 分钟与日线概率 K 线、买一卖一,只读 |

Polymarket 的标的是**事件合约**(`Yes` / `No` 之类的 outcome),价格就是 0–1 的概率。
ticker 写作 `polymarket:<marketId>` 或 `polymarket:<marketId>.<outcomeIndex>`;目录按
24h 成交额取前 300 个市场,概率 K 线由 CLOB 的点聚合而来(没有成交量)。本包不接实盘下单 ——
下单要钱包签名,不在这一版里;只提供模拟盘。

Polymarket 的**永续**站是另一个产品:它由 ccxt provider 以 venue `ccxt.polymarket`
(上游交易所 id 仍是 `polymarket`)提供,`PUSD` 结算。

> ⚠️ CCXT 还声明了一套 `ccxt.prediction.*` 命名空间,本仓库尚未接入;当前可用的预测市场
> 只有上表里的 Polymarket 与 Kalshi。

### 📰 资讯 · 公告 · 社区

| 名称 | 供应商插件包 | API KEY | 功能支持 |
| ---- | ---- | ---- | ---- |
| [SEC EDGAR](https://www.sec.gov/edgar) | [dsh-invest-provider-sec](./integrations/dsh-invest-provider-sec) | 免费 | 美股上市公司公告、公司概况与 XBRL 财务指标 |
| 巨潮资讯 | [dsh-invest-provider-cninfo](./integrations/dsh-invest-provider-cninfo) | 免费 | 沪深京上市公司公告,按标的检索 |
| [CoinDesk](https://www.coindesk.com) | [dsh-invest-provider-coindesk](./integrations/dsh-invest-provider-coindesk) | 免费 | 加密资讯 |
| [The Block](https://www.theblock.co) | [dsh-invest-provider-theblock](./integrations/dsh-invest-provider-theblock) | 免费 | 加密资讯 |
| [CoinGecko](https://www.coingecko.com) | [dsh-invest-provider-coingecko](./integrations/dsh-invest-provider-coingecko) | 免费 | 币种资料、市场数据、相关链接、市值榜与全局统计 |
| [Viben](https://viben.com) | [dsh-invest-provider-viben](./integrations/dsh-invest-provider-viben) | 免费 | 首页关注与推荐;匿名可读 |

### 🪙 加密货币

| 名称 | 供应商插件包 | API KEY | 功能支持 |
| ---- | ---- | ---- | ---- |
| [DeFiLlama](https://defillama.com) | [dsh-invest-provider-defillama](./integrations/dsh-invest-provider-defillama) | 免费 | 链 TVL、单链历史、稳定币流通量 |
| [DexScreener](https://dexscreener.com) | [dsh-invest-provider-dexscreener](./integrations/dsh-invest-provider-dexscreener) | 免费 | DEX 交易对搜索与快照 |
| [Alternative.me](https://alternative.me/crypto/fear-and-greed-index/) | [dsh-invest-provider-alternative-me](./integrations/dsh-invest-provider-alternative-me) | 免费 | 恐慌贪婪指数 |
| [Blockchain.com](https://www.blockchain.com/explorer) | [dsh-invest-provider-blockchain-com](./integrations/dsh-invest-provider-blockchain-com) | 免费 | BTC 链上统计与图表 |

`dsh-invest-workbench` 通过 ccxt 接入 104 家加密货币交易所（ccxt 4.5.90 的交易所清单）。ccxt provider 注册的图表 venue 一律是 `ccxt.<上游 id>`（如 `CCXT.OKX`、`CCXT.POLYMARKET`）；Binance 的现货 / 永续由原生 provider 提供（venue `BINANCE`），不注册成 `ccxt.*`。公开行情不需要 API Key，账户与交易才需要交易所签发的 Key。

完整的 104 家交易所清单、逐家 API 文档与接入状态见 [ccxt 的交易所列表](https://github.com/ccxt/ccxt#supported-cryptocurrency-exchanges)。本仓库的接入在 [`dsh-invest-provider-ccxt`](./integrations/dsh-invest-provider-ccxt)：运行时按 ccxt 的交易所清单注册 venue，图表里实际能选到的以源选择器为准。

ccxt 是 MIT 许可；这里不再复制它的交易所表，避免与上游漂移。



### 🎯 预测市场（CCXT 参考）

CCXT 还声明了 9 家预测市场（`ccxt.prediction.*`），本仓库尚未接入这套命名空间。当前可用的预测市场只有 Polymarket 与 Kalshi（见上文）。

## 🏗️ 架构：核心很小，能力都是注册进来的

<p align="center">
  <img src="./assets/readme/layers.svg" width="100%"
       alt="分层图：DSH 宿主提供右侧栏与 invest_action；dsh-invest 核心分 host 半与 client 半；三个子插件通过 ctx.invest 服务面接入">
</p>

核心只做两件事：**数据基础架构**（host 半：路由、行情、存储、订单门、执行器）与**窗口管理器**（client 半：窗口、图表、工作台）。
其余能力都是插件挂到注册面上的：

| 注册面 | 挂什么 | 现成示例 |
|---|---|---|
| `ctx.invest.provideVenue(s)` | 一份 manifest（catalog / history / snapshot / stream / lake / execution / detail 七个切面）；纯资讯/币种资料源用 detail-only manifest（`markets: []`） | 腾讯 A 股（`dsh-invest-provider-tencent-finance`）、FMP 美股（`dsh-invest-provider-fmp`）、Binance、CCXT、长桥；CoinDesk / The Block / CoinGecko / 东方财富 |
| `investRiskRules` | 风控规则 | `full-access` / `human-approval` / dsh 插件自定义风控规则 |
| `investIndicatorEngines` | 指标引擎 | Pine（`dsh-invest-pine`） |
| `investBacktestEngines` | 回测引擎 | 核心内置的确定性引擎，dsh 插件可注册新的回测引擎 |
| `investWatchlists` | 自选视图 | 自选主表（`dsh-invest-watchlist`） |

交易所适配器、执行器、湖驱动（以及推送连接）不再是独立注册表：它们分别是 manifest 的 `execution.adapter`、`execution`、`lake`、`stream` 切面，随 venue 一次注册。
账户不是单独一类东西，而是「执行器 × 交易所」：一次交易所连接会同时派生出只读的账户卡与数据源卡。
密钥由**provider 自己**写入 DSH 官方凭据域（默认 `~/.dsh/.credentials.yaml`，`0600`），核心不保存任何交易所密钥；启动环境 / `.env` 只作默认值。

多市场、多标的、多账户、多策略不是七套开关，而是同一份工作区文件上的几组目录：`accounts.json`、`strategies/<slug>/`、`charts/<slug>/`、`watchlist.json`。
动态分组也不是内置规则引擎 —— 它调用你配置的模型，周期到点就重跑一次。

## 🗂️ 你的数据在哪

投资数据只落在**普通文件**里：不经过宿主的 storage domain，权威就是磁盘上的这些文件；
行情缓存也只是可随手删的派生文件。备份、迁移、删除都只是文件操作。
（窗口布局、图表收藏这类**本机偏好**仍放在浏览器的 `localStorage`：丢了只是回到默认，不会丢数据。）

**跟着项目走的，全在工作区的 `.dsh/invest/`：**

```text
<你的项目>/                       ← 工作区（DSH 里的一个 Workspace）
└─ .dsh/                          ← DSH 的工作区目录：宿主也用它（skills/ 等）
   ├─ skills/                     ← 项目级技能（宿主读，本插件不写）
   └─ invest/                     ← ★ 本插件的数据目录，跟着项目走
      ├─ settings.json            ← 数据源 / 代理 / 执行器偏好
      ├─ accounts.json            ← 账户配置（不存密钥）
      ├─ strategies.json          ← 策略索引
      ├─ allocations.json         ← 仓位归因（一笔持仓拆给多个策略）
      ├─ strategies/<slug>/       ← 一条策略一个目录
      │  ├─ strategy.md           ← 人读的策略说明
      │  ├─ signal.pine           ← 信号脚本（Pine）
      │  ├─ signal.json           ← 信号脚本（JSON）
      │  └─ sessions/<slug>/      ← 一次 Executor Session 一个目录；这次 Executor Session 的状态全在这里
      │     ├─ checkpoint.json    ← 断点 + 当前状态（paper 的现金/持仓/总市值）
      │     ├─ result.json        ← 期末权益与汇总
      │     ├─ events.jsonl       ← 事件流水（只追加）
      │     ├─ transaction.csv    ← 成交
      │     ├─ position.csv       ← 持仓
      │     ├─ protective-orders.json  ← 止盈止损
      │     ├─ approvals.json     ← 等你批准的单
      │     └─ session.log
      ├─ charts/                  ← 一张图一个目录
      │  ├─ index.json            ← 开着哪些 tab、当前是哪张
      │  └─ <slug>/chart.json     ← 图文档（旁边是 chart.json.bak）
      ├─ watchlist.json           ← 这个工作区的自选（旁边是 .bak）
      ├─ cache/                   ← 行情落盘缓存（可随手删，上游重拉）
      │  ├─ <source>/<SYMBOL>/<SYMBOL>_<tf>.parquet
      │  ├─ <source>/<SYMBOL>/<SYMBOL>_info.json
      │  └─ symbols/              ← 标的目录缓存
      ├─ screenshots/             ← 截图（可随手删）
      ├─ client.log               ← 客户端诊断
      └─ lake/                    ← 行情湖：只在这个目录已经存在时启用
         ├─ _meta/                ← 标的索引 / 订阅 / schema
         ├─ _cache/lake.sqlite    ← 查询热缓存（可重建）
         └─ <venue>/<market>/<symbol>/<kind>/<tf>/
            ├─ instrument.json
            ├─ tail.jsonl         ← 热尾
            └─ part-*.parquet     ← 压实后的行情段
```

**一次 Executor Session 的状态跟着 Executor Session 走。** paper 的**当前**现金/持仓/总市值在
`checkpoint.json`，订单与持仓的**历史**在 `transaction.csv` / `position.csv`；
保护单与待审批也在 `sessions/<slug>/` 里。paper 账户跟着 Executor Session 走：
一个 Executor Session 一个纸面账户（创建 Executor Session 时生成），所以每条 Executor Session 的现金/持仓都独立，互不继承。
执行会话的订单、风控与审批是 `session.sqlite` 里的事件。

**跨工作区共用的在 home 下：**

```text
~/.dsh/                           ← DSH 的家（$DSH_HOME 可改；宿主所有）
├─ sessions/                      ← 会话记录
├─ profiles/                      ← 已装的 profile
├─ skills/                        ← 全局技能
├─ storages/                      ← 宿主的 storage domain（本插件不用）
├─ cache/                         ← 宿主缓存
└─ invest/
   ├─ lake/                       ← ★ 行情湖的默认位置（跨项目共享）
   │  └─ …                        ← 结构与上面的 .dsh/invest/lake 相同
   └─ logs/                       ← ★ 诊断日志（可删）
      ├─ host-<pid>.jsonl        ← 进程日志（脱敏、8 MiB 轮转）
      └─ telemetry-<pid>.jsonl   ← 结构化事件（默认只落本地）

~/.dsh/invest/                    ← ★ 跨工作区共用的数据
├─ watchlist.json                 ← 全局自选
└─ settings.json                  ← 全局自选拉行情用的设置（可选）
```

**两个命名空间的分工：**

- **`.dsh/` 是宿主的**：项目里的 `.dsh/skills/`、家目录里的 `sessions/`、`profiles/` 都归 DSH。
  我们只占工作区的 `.dsh/invest/` 这一层 —— 同一个目录，各写各的。
- **`.dsh/invest/` 是本插件的**：工作区一份、home 一份（`$DSH_HOME/invest/`，默认 `~/.dsh/invest/`），
  名字一致。工作区那份跟着项目走（删项目 = 删数据，拷走 = 迁移）；home 那份只放跨工作区的东西
  （自选与它拉行情用的设置）。既然它就在 `.dsh/` 里，删掉整个 `.dsh/` 会把投资数据一起删掉
  —— 只想清宿主状态就别整目录删（行情湖本来也可以重建）。
- **工作区里的行情湖只在 `.dsh/invest/lake` 已经存在时**才用 —— "让行情数据随项目走"是你在项目里
  显式建目录换来的，我们不会为了一次只读打开就往你的仓库里造目录；默认始终回落到
  `$DSH_HOME/invest/lake/`。

**三条落盘纪律：**

- **原子写**：写到一半断电不会留下半份文件；主文件坏了**不会被覆盖**，会先回退到 `.bak`，等你修好。
  `chart.json` 与 `watchlist.json` 有备份链；`settings.json` 坏掉直接回默认值。
- **密钥只存在 DSH 官方凭据域**（默认 `~/.dsh/.credentials.yaml`，`0600`；接口**永远不返回**它）。
  provider 在创建连接/账户时把值写入自己的凭据存储，启动环境与 `.env` 只作默认值；UI 的「提供商配置」页
  可以覆盖环境变量，agent 也能通过 `provider.configure` 改。备份工作区不会带走密钥 —— 它本来就不在工作区里。
- 这些接口只对**本机**开放，非本机一律 `403`。

## 🩺 诊断与遥测

出问题时先看两处：`GET /dsh-invest/telemetry`（最近日志/事件与计数）和
`/health.observability`（开没开、写到哪）。都是本机路由。

```bash
curl 'http://127.0.0.1:<port>/dsh-invest/telemetry?limit=200' | jq .counters
curl http://127.0.0.1:<port>/dsh-invest/health | jq .observability
```

- 日志走宿主的 `ctx.logger`（没有该服务时自动退回 console），敏感键名、`Bearer` 头与
  URL query 里的秘密会被抹掉；请求体、响应体、凭据值永不记录。
- host 日志/事件落在 `~/.dsh/invest/logs/`；浏览器 `warn/error` 落在工作区的
  `.dsh/invest/client.log`。都是可删诊断，不参与恢复。
- 三个部署方开关（`cordis.yml`，不是界面设置）：`logLevel`（默认 `info`）、
  `telemetry`（默认 `local`；`otlp` 才会出站）、`otlpEndpoint`。OTLP 默认关，
  宿主没有 `ctx.otel` 时自动降级为本地。
- 结构化事件只放低基数事实（动作、venue、耗时、字节数），不放标的代码、账户 id 或金额；
  交易事实仍只在执行会话自己的日志里（`session.log` / `events.jsonl` / `session.sqlite`）。

## ❓ 常见问题

<details>
<summary>1. 它和别的看盘软件有什么不一样？</summary>
它是一个装在 DSH 里的插件，不是又一个独立 App —— 所以 agent 就在同一个界面里：它看见的是你看见的，
它点的是你能点的，你们改的是同一份工作区文件。
</details>

<details>
<summary>2. 不用模型能用吗？</summary>
能。建账户、建策略、画图、下单都是普通界面操作；只有「一句话选股」和「一句话自动交易」走模型。
</details>

<details>
<summary>3. 我的钱会被动吗？</summary>
paper 不需要账户：创建 Executor Session 时选 paper 执行器与起始资金，host 会生成这条 Executor Session 专用的纸面账户（虚拟账本，不出现在账户页）。实盘要你自己在设置里连交易所 Key；风控设成 `human-approval` 时每笔单都要你点「批准」，
再叠上单笔 / 单日 / 白名单的硬上限。
</details>

<details>
<summary>4. 密钥存在哪？</summary>
DSH 官方凭据域（默认 `~/.dsh/.credentials.yaml`，权限 `0600`），接口永远不返回它。
provider（Binance / CCXT / 长桥……）自己决定写哪、怎么读；启动环境变量只作默认值，随时能在「设置 → 提供商配置」里覆盖。
它仍是本地文件而不是系统钥匙串 —— 能读你用户目录的人就能读它。
</details>

<details>
<summary>5. 数据会丢吗？能迁移吗？</summary>
不会因为一次失败的写入坏掉：落盘是原子的，主文件读不出来会回退到上一份备份，而不是覆盖它。迁移就是拷 `.dsh/invest/` 整个目录。
</details>

<details>
<summary>6. 支持哪些市场？</summary>
Binance 由 `dsh-invest-provider-binance` 提供（现货 / 永续 / 执行器 / 交易所适配器），CCXT 多交易所由 `dsh-invest-provider-ccxt`，腾讯 A 股 / 指数由 `dsh-invest-provider-tencent-finance`，长桥港股 / 美股行情与交易由 `dsh-invest-provider-longbridge`。核心是微内核：再加一个市场，就是写一份 manifest 经 `ctx.invest.provideVenue(s)` 注册（执行器 / 适配器 / 湖驱动 / 推送都是它的切面），不改核心。
</details>

## 🛠️ 开发

```bash
pnpm install
pnpm run build:all      # 全部包 + 五条预构建自检
pnpm run check:all      # build:all → 核心 check:all → 各子包
pnpm run dev:watch      # 监听两半，并说明「该重启 dsh」还是「刷新页面」
pnpm run dev:web        # 重启 dsh web（先杀旧实例），打印带 token 的 URL
pnpm run dev:register   # 把 packages/dsh-invest 注册进 profile（不是仓库根）
pnpm run e2e            # Playwright 端到端
```


## 🤝 参与贡献

- 行为不对、或者想要的新能力：[开一个 issue](https://github.com/LinXueyuanStdio/dsh-invest/issues/new/choose)，缺陷与功能各有一份模板。
- 想改代码：先读 [CONTRIBUTING.md](./CONTRIBUTING.md)（环境、三条容易踩的约定、闸门与退出码），再读 [AGENTS.md](./AGENTS.md)。
- 安全漏洞请走[私密报告](https://github.com/LinXueyuanStdio/dsh-invest/security/advisories/new)，不要开公开 issue。

## 🙏 致谢

- 图表与指标：`@luxalgo/vela`（Apache-2.0）与 `PineTS`（打包在 `dsh-invest-pine` 里）。
- 行情缓存：`hyparquet`。

## 更新日志
见 [CHANGELOG.md](./packages/dsh-invest/CHANGELOG.md)。

## ⚖️ 许可证

仓库根 `LICENSE` 是 MIT；`NOTICE` 列了 AGPL 与第三方声明的例外。

核心 `dsh-invest` 是 MIT（自由使用，注明出处即可），`dsh-invest-pine` 是 AGPL-3.0-only —— 两个包**分开分发**，许可证不同。

- **MIT 核心从不打包 AGPL 代码。** 核心产物 = MIT 源码 + Apache-2.0 的 `@luxalgo/vela` + 它的 MIT 依赖；
  逐项声明见 [`THIRD-PARTY-NOTICES.md`](./packages/dsh-invest/THIRD-PARTY-NOTICES.md)。
- **AGPL 只随 pine 走。** `dsh-invest-pine` 打包了同样 AGPL 的 `pinets` 与 `@luxalgo/vela-pinets`；
  逐项声明见 [`THIRD-PARTY-NOTICES.md`](./packages/dsh-invest-pine/THIRD-PARTY-NOTICES.md)。

作者：[LinXueyuanStdio](https://linxueyuan.online) · 邮箱：linxy59@mail2.sysu.edu.cn

## 免责声明

本项目仅提供数据获取工具，不构成任何投资建议。股市有风险，投资需谨慎。

隐私与遥测说明见 [隐私](https://docs.dsh-invest.com/privacy)，数据源条款与地区限制见 [数据源与合规](https://docs.dsh-invest.com/compliance)。

<p align="center">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest"><strong>⭐ 如果它对你的看盘或交易流程有用，点个 star 是最好的鼓励。</strong></a>
</p>

