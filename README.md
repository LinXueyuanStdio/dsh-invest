<p align="center"><strong>简体中文</strong> | <a href="./README.en.md">English</a></p>

<p align="center">
  <img src="./assets/readme/hero.png" width="100%"
       alt="dsh-invest-workbench（大烧货 · 投资工作台）：让 DeepSeek Harness 创造财富">
</p>

<p align="center">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://www.npmjs.com/package/dsh-invest-workbench"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-workbench?label=npm&color=4d6bfe"></a>
  <a href="./packages/dsh-invest/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-4d6bfe.svg"></a>
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img alt="适配内核" src="https://img.shields.io/badge/dsh-0.1.5--0.3.0--rc.4-2f6f4f"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest"><img alt="状态" src="https://img.shields.io/badge/status-beta-f0a441"></a>

</p>

<p align="center"><strong>一句话，让 DeepSeek Harness 创造财富</strong></p>

<p align="center">
  <a href="#安装投资工作台">快速安装</a> ·
  <a href="https://docs.dsh-invest.com/">使用文档</a> ·
  <a href="#开发投资插件">开发插件</a> ·
  <a href="#ai-编程技能">AI 编程技能</a> ·
  <a href="#精选应用案例">应用案例</a> ·
  <a href="./CONTRIBUTING.md">参与贡献</a>
</p>

**dsh-invest-workbench（大烧货 · 投资工作台）** 是 [DSH（DeepSeek Harness）](https://github.com/deepseek-ai/deepseek-harness) 的投资插件。

个人自用金融终端：
1. 自由：数据存本地，模型自己选，插件可选配；
2. 公开：自选、图表和策略都是可分享的文件，可随时备份与迁移；
3. 透明：策略执行、模型调用均可追溯，所有操作都有记录；
4. 插件化：数据源、交易所、执行器、前端组件等都可以通过插件扩展，按需安装，灵活组合。

特别地，立足于 AI 时代，本插件贯彻「一句话」理念：
- 用一句话，让 DSH 自动完成选股、画图、分析、复盘，营造**许愿式结伴交易**体验；
- 用一句话，让 DSH 持续盯盘、跟踪市场、执行策略，昼夜不息，**资本永不眠**；
- 用一句话，让 DSH 迭代你的交易策略，**赚到超过 token 费的钱**，达成输出价值为正的 RSI 循环；
- 用一句话，让 DSH 魔改工作台界面，引入个人数据源，定制界面布局与功能；

希望大烧货投资能辅助你，持续迭代你的个人交易策略，让每一次交易都更智能、更高效。

> 🛡️ 对数据的存储、策略的执行以及交易的安全都有严格的设计与保障。长期针对内存占用和性能瓶颈进行优化，确保策略长时运行，挂在后台甚至不影响到玩游戏。

> ⚠️ **风险提示与免责声明**
>
> - 本插件的行情、图表、账户与交易均对接第三方数据源与真实接口，数据与报价可能延迟、缺失或出错，请以交易所或券商官方数据为准。
> - 账户与交易连接的是真实券商或交易所接口，下单指令会真实发送并执行，可能造成真实资金损失；请在下单前自行核对，并承担全部后果。
> - 页面与对话中由 AI 生成的分析、策略、信号与回测结果仅作信息参考，不构成任何投资建议、要约或收益承诺。
> - 本项目按现状提供，不对数据准确性、完整性、时效性及任何交易结果作保证；投资决策与风险由使用者自行承担。股市有风险，投资需谨慎。

## 🏠 首页：一屏看今天

<table align="center">
  <tr>
    <td align="center"><img src="./assets/readme/home-discover.png" width="300" alt="首页发现：今天炒什么、热门股票、热门板块与涨停聚焦"></td>
    <td align="center"><img src="./assets/readme/home-hot.png" width="300" alt="首页热榜：A 股人气榜"></td>
  </tr>
</table>

- **发现**：今天炒什么、热门股、热门板块、涨停聚焦，卡片随你排。
- **热榜**：A 股到全球，按人气、涨幅、资金切。
- **引导**：几条提示词，让 DSH 把工作台改成你的。

## 📊 行情：一屏看市场

<table align="center">
  <tr>
    <td align="center"><img src="./assets/readme/market-global.png" width="270" alt="行情全球页"></td>
    <td align="center"><img src="./assets/readme/market-Ashare.png" width="270" alt="行情 A 股页"></td>
    <td align="center"><img src="./assets/readme/market-Ashare-instrument.png" width="270" alt="行情 A 股个股页"></td>
  </tr>
</table>

- **从全球到 A 股**：指数、板块、个股、期货、黄金、可转债各有主页。
- **A 股分开看**：大盘看指数与脉搏，板块看热力，个股看涨停与龙虎榜。
- **点开即详情**：K 线、分时、盘口、资讯、公告，一个入口。
- **布局可改**：模块开关与排序，隐藏的模块不再拉行情。

## 📈 图表：一屏看标的

<p align="center"><img src="./assets/readme/chart-multiples.png" width="100%" alt="多张图表并排：A 股与加密共用一套画布"></p>

<table align="center">
  <tr>
    <td align="center"><img src="./assets/readme/chart-draw.png" width="270" alt="图表画线"></td>
    <td align="center"><img src="./assets/readme/chart-signal.png" width="270" alt="图表信号"></td>
    <td align="center"><img src="./assets/readme/chart-overlay.png" width="270" alt="图表叠加"></td>
  </tr>
</table>

- **指标**：原生指标点一下，Pine 一句话挂上，买卖点直接标在图上。
- **画线**：趋势线、斐波那契、矩形、文字，备份迁移就是拷文件。
- **叠加**：别的 K 线叠上来，相关与相对收益一眼可见。
- **多图**：想开几张开几张，能导入、能找回。

## 🔎 自选：从一句话到一组票

<p align="center"><img src="./assets/readme/watchlist.png" width="100%" alt="自选表：动态分组与 AI 列"></p>

- **一句话选股**：说条件，落成分组。
- **动态分组**：刷新时重算，票跟着市场换。
- **AI 列**：模型逐行给判断，整列或单行刷新。
- **大表**：排序、列设置、分组分享，大表也不卡。

## ⚡ 交易：从一句话到成交

<table align="center">
  <tr>
    <td align="center"><img src="./assets/readme/executor-session-status.png" width="270" alt="执行会话 · 交易详情"></td>
    <td align="center"><img src="./assets/readme/executor-session-trade.png" width="270" alt="执行会话 · 下单面板"></td>
    <td align="center"><img src="./assets/readme/executor-session-trajectory.png" width="270" alt="执行会话 · 轨迹"></td>
  </tr>
</table>

- **一句话起步**：说「帮我交易」，账户、策略、执行会话、第一单一次建好。
- **它提议，你点头**：逐单确认或自动执行，熔断随时停。
- **交易详情**：权益、浮盈、持仓、曲线、待处理一屏。
- **轨迹**：动作、行情、风控、对账都能搜。
- **下单**：底部常驻，一张票配盘口与资金费率。

<a id="-功能清单"></a>

## 功能清单

| 能力 | 你怎么用 |
|---|---|
| 首页 | 发现卡片、热榜、引导 |
| 行情 | 全球到 A 股，指数、板块、个股 |
| [产业链](#产业链)（独立应用） | 追踪上下游、按产品发现全球标的、拆装人形机器人与芯片封装 |
| [世界](#世界)（独立应用） | 在三维地球上查看发展指标、国家对比、全球股指与汇率 |
| 图表 | 指标、画线、叠加、多图 |
| 自选 | 一句话选股、动态分组、AI 列、大表 |
| 资产 | 账户与策略两种视角，敞口与盈亏 |
| 交易 | 执行会话、审批、轨迹、下单面板 |
| 策略与回测 | 策略文件、回测 / 模拟盘 / 实盘、结果复现 |
| 自动化 | 事件提醒、价格预警、触发器 |
| 我的 | 设置、Token Plan、提醒与诊断 |
| 多市场 | 一个工作区，多账户、多策略 |
| 插件化 | 数据源、交易所、指标、回测、页面 |
| Agent | 同一批动作、CLI、配套技能 |

<a id="-安装"></a>

## 安装投资工作台

首次使用推荐安装 `dsh-invest-workbench`。它包含核心插件、首页、行情、自选、资产和内置数据源。

腾讯公开行情开箱即用。使用授权数据源或连接交易账户时，再按[凭据指南](./CREDENTIALS.md)配置对应服务。

**DSH Desktop** 在应用内打开「插件 → 添加插件」，输入 `dsh-invest-workbench`，安装并启用后重启应用。桌面版单独管理插件。

**Web 版** 在运行 DSH 的机器上执行以下命令。如果使用自定义配置，把 `web` 换成启动服务时的配置名。

```bash
dsh plugin --profile web add dsh-invest-workbench
```

安装后重启 DSH 服务，再刷新浏览器。

两个版本都可以从右侧栏打开「投资」。默认也可以从左侧栏进入全页工作台（由 `pinToSidebar` 控制）。

## 示例：看日线、加自选和筛选 ETF

### 用公开行情看日线

这个例子使用工作台内置的腾讯行情，无需行情密钥、交易账户或 AI 模型。

1. 打开 **投资 → 图表**，点击顶部的标的名称，输入 `TENCENT:600519`，选择贵州茅台。
2. 切到日线，把光标移到最近一根 K 线上，查看交易日期、开盘价和收盘价。休市时看最近一个交易日。
3. 打开 **自选**，选中一个手动分组，点 **+** 添加标的。搜索 `600519`，选择同一来源，加入后点该行查看详情。

### 用一句话筛选 ETF

在 **自选** 的分组菜单中选择 **新建动态分组**，选一个可用的模型，输入以下条件。

> 在 ETF 中筛选涨幅大于 2% 的标的，按成交额从高到低取前 20 只。

点 **创建动态分组**，核对入选理由和更新时间。刷新时名单会重算。想持续跟踪某只 ETF，可以另加到手动分组。

## 配置数据源、代理和交易账户

从 **图表** 右上角打开 **设置**。只看上面的公开行情时，可以跳过以下配置。

| 需要做什么 | 操作 |
| --- | --- |
| 使用授权行情 | 在 **提供商配置** 中搜索服务，按表单填写并保存。回到图表，选择该来源的标的验证行情。这里只列出带配置表单的服务。 |
| 设置网络代理 | 在 **代理** 中填写以 `http://` 开头的地址，启用后点 **测试代理**，再重试目标数据源。远程部署时，`127.0.0.1` 指运行 DSH 的机器。 |
| 连接交易账户 | 在 **交易账户** 中单独配置券商或交易所连接。只看行情时无需开通交易权限。 |

请勿把密钥贴进对话、日志或截图。遇到空白图表或缺少凭据的提示，可按[数据源指南](https://docs.dsh-invest.com/data-sources)逐项排查。

## 按需安装核心和数据源（可选）

已安装工作台的用户可以跳过本节。如果只需要特定数据源，可以单独安装核心包，再添加所需的供应商插件。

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

从 [**整合包：预装的数据源、交易所、应用**](#整合包预装的数据源交易所应用) 章节中选装。

以 dsh-invest-provider-ccxt 为例：

```bash
dsh plugin --profile web add dsh-invest-provider-ccxt
# 或
dsh plugin --profile web add /path/to/dsh-invest/integrations/dsh-invest-provider-ccxt
```

## 整合包：预装的数据源、交易所、应用

按市场查找数据源。点包名查看插件文档，点「接入条件」查看[申请入口和环境变量](./CREDENTIALS.md)。整合包已启用的插件可直接使用，无需重复安装。

账户接入见[券商与交易终端凭据](#券商与交易终端凭据)和 [CCXT 各交易所密钥入口](./integrations/dsh-invest-provider-ccxt/README.md#安装与配置)。

### 🇨🇳 A 股

| 名称 | 供应商插件包 | 接入条件 | 功能支持 |
| ---- | ---- | ---- | ---- |
| 腾讯财经 | [dsh-invest-provider-tencent-finance](./integrations/dsh-invest-provider-tencent-finance) | 免费 | 沪深京 A 股、指数与 ETF:目录、分钟～月 K 线、实时报价、盘口与分笔;港股日线;首页「成交趋势」卡 |
| 东方财富 | [dsh-invest-provider-eastmoney](./integrations/dsh-invest-provider-eastmoney) | 免费 | 沪深京股票、ETF、板块、指数、港股、美股与全球指数;目录、分钟～月 K 线、详情分时;热榜、资金流、龙虎榜、涨停、可转债、财经日历等 38 张数据表;首页发现页卡片 |
| [理杏仁](https://www.lixinger.com/) | [dsh-invest-provider-lixinger](./integrations/dsh-invest-provider-lixinger) | [Token](./CREDENTIALS.md#provider-lixinger) | 指数估值、成分、K 线、跟踪基金;个股估值、财务、分红、公告、质押;基金资料、净值、分红;共 15 张数据表 |
| [BaoStock](https://www.baostock.com/) | [dsh-invest-provider-baostock](./integrations/dsh-invest-provider-baostock) | 免费 | 沪深 A 股盘后报价、分钟及日周月 K 线、财务分红、指数成分、日历与宏观数据 |
| [TuShare Pro](https://tushare.pro/) | [dsh-invest-provider-tushare](./integrations/dsh-invest-provider-tushare) | [Token](./CREDENTIALS.md#provider-tushare) | 沪深京 A 股行情、财务、资金流与交易日历，权限按接口划分 |
| [同花顺金融数据](https://fuyao.aicubes.cn/) | [dsh-invest-provider-ths](./integrations/dsh-invest-provider-ths) | [部分公开，授权接口需密钥](./CREDENTIALS.md#provider-ths) | 5 项公开数据免密钥，官方行情、基本面和聚合日历需密钥 |
| [KlineShare](https://klineshare.cn/) | [dsh-invest-provider-klineshare](./integrations/dsh-invest-provider-klineshare) | [需密钥](./CREDENTIALS.md#provider-klineshare) | A 股与 ETF:目录、多周期 K 线、实时报价、个股 Tick 推送 |
| [TickDB](https://tickdb.ai/zh-cn/) | [dsh-invest-provider-tickdb](./integrations/dsh-invest-provider-tickdb) | [需密钥](./CREDENTIALS.md#provider-tickdb) | A 股:目录、多周期 K 线、实时报价、Tick 推送 |
| 通达信 | [dsh-invest-provider-tdx](./integrations/dsh-invest-provider-tdx) | 免费 | 官网每日盘后包:沪深京全市场横截面,以及拼出来的单标的日线、目录与湖回填 |
| [港交所](https://www.hkex.com.hk) | [dsh-invest-provider-hkex](./integrations/dsh-invest-provider-hkex) | 免费 | 每日市场统计:沪深股通(北向)与港股通(南向)的成交额、笔数、ETF 成交与十大活跃股 |
| [申万宏源](https://www.swsresearch.com) | [dsh-invest-provider-sws](./integrations/dsh-invest-provider-sws) | 免费 | A 股行业分类变迁史:每只票每次行业调整一行,可按任意日期还原当时的行业 |

### 📈 场内 ETF 与指数

| 名称 | 供应商插件包 | 接入条件 | 功能支持 |
| ---- | ---- | ---- | ---- |
| 上交所 | [dsh-invest-provider-sse](./integrations/dsh-invest-provider-sse) | 免费 | 沪市 ETF 目录、日线与盘中推送 |
| 深交所 | [dsh-invest-provider-szse](./integrations/dsh-invest-provider-szse) | 免费 | 深市 ETF 目录、日线与盘中推送 |
| [中证 / 国证](https://www.csindex.com.cn) | [dsh-invest-provider-cnindex](./integrations/dsh-invest-provider-cnindex) | 免费 | 官方指数成分、权重与估值 |
| [Cboe](https://www.cboe.com/indices/) | [dsh-invest-provider-cboe](./integrations/dsh-invest-provider-cboe) | 免费 | VIX / VVIX / SKEW 等 Cboe 指数的日线与最新截面 |

### 🇭🇰 港股

| 名称 | 供应商插件包 | 接入条件 | 功能支持 |
| ---- | ---- | ---- | ---- |
| [长桥](https://longbridge.com/) | [dsh-invest-provider-longbridge](./integrations/dsh-invest-provider-longbridge) | [应用凭据或 OAuth](./CREDENTIALS.md#provider-longbridge) | 港股与美股行情、盘口、资讯、简况、账户与交易 |
| [Infoway](https://infoway.io/) | [dsh-invest-provider-infoway](./integrations/dsh-invest-provider-infoway) | [套餐密钥](./CREDENTIALS.md#provider-infoway) | 目录、多周期 K 线、盘口与模拟盘 |
| [Futu](https://www.futunn.com) | [dsh-invest-provider-futu](./integrations/dsh-invest-provider-futu) | 免费，需本机 FutuOpenD | 港股、美股、沪股与深股的目录、分钟～日线 |

### 🇺🇸 美股

| 名称 | 供应商插件包 | 接入条件 | 功能支持 |
| ---- | ---- | ---- | ---- |
| [Yahoo Finance](https://finance.yahoo.com) | [dsh-invest-provider-yahoo](./integrations/dsh-invest-provider-yahoo) | 免费 | 美股、港股与 A 股的目录、分钟～日线,非官方接口、不复权 |
| [FMP](https://site.financialmodelingprep.com/) | [dsh-invest-provider-fmp](./integrations/dsh-invest-provider-fmp) | [需密钥](./CREDENTIALS.md#provider-fmp) | 日线、目录、简况、资讯、ETF 持仓、指数成分与涨跌榜 |
| [Finnhub](https://finnhub.io/) | [dsh-invest-provider-finnhub](./integrations/dsh-invest-provider-finnhub) | [需密钥](./CREDENTIALS.md#provider-finnhub) | 美股、外汇与加密:目录、分钟～月线、实时报价、简况、资讯、逐笔推送;财报与预期、股东、基金 / ETF、债券、宏观、另类数据等 107 张数据表,免费档不含 K 线 |
| [长桥](https://longbridge.com/) | [dsh-invest-provider-longbridge](./integrations/dsh-invest-provider-longbridge) | [应用凭据或 OAuth](./CREDENTIALS.md#provider-longbridge) | 港股与美股行情、盘口、资讯、简况、账户与交易 |
| [Infoway](https://infoway.io/) | [dsh-invest-provider-infoway](./integrations/dsh-invest-provider-infoway) | [套餐密钥](./CREDENTIALS.md#provider-infoway) | 目录、多周期 K 线、盘口与模拟盘 |
| [Futu](https://www.futunn.com) | [dsh-invest-provider-futu](./integrations/dsh-invest-provider-futu) | 免费，需本机 FutuOpenD | 港股、美股、沪股与深股的目录、分钟～日线 |
| [Polygon.io](https://massive.com/) | [dsh-invest-provider-polygon](./integrations/dsh-invest-provider-polygon) | [Massive 密钥](./CREDENTIALS.md#provider-polygon) | 美股目录和未复权 K 线 |
| [Twelve Data](https://twelvedata.com/) | [dsh-invest-provider-twelvedata](./integrations/dsh-invest-provider-twelvedata) | [需密钥](./CREDENTIALS.md#provider-twelvedata) | 美股和外汇目录、分钟线与日线 |
| [Alpaca](https://alpaca.markets/) | [dsh-invest-provider-alpaca](./integrations/dsh-invest-provider-alpaca) | [行情与交易密钥对](./CREDENTIALS.md#provider-alpaca) | 美股目录、IEX 行情、本地模拟、券商 Paper 与实盘交易 |
| [Tiingo](https://www.tiingo.com/) | [dsh-invest-provider-tiingo](./integrations/dsh-invest-provider-tiingo) | [Token](./CREDENTIALS.md#provider-tiingo) | 美股和外汇目录、分钟线与日线 |

### 券商与交易终端凭据

点击券商名称访问官网，点击接入条件查看授权步骤。模拟盘与实盘请使用对应环境的凭据。

| 券商或终端 | 插件配置 | 接入条件 |
|---|---|---|
| [致富证券](https://www.chiefgroup.com.hk/) | [dsh-invest-provider-chief](./integrations/dsh-invest-provider-chief) | [应用授权](./CREDENTIALS.md#provider-chief) |
| [东方财富量化终端](https://emt.18.cn/) | [dsh-invest-provider-emquant](./integrations/dsh-invest-provider-emquant) | [终端令牌](./CREDENTIALS.md#provider-emquant) |
| [中泰 XTP](https://xtp.zts.com.cn/) | [dsh-invest-provider-xtp](./integrations/dsh-invest-provider-xtp) | [测试或实盘开发代码](./CREDENTIALS.md#provider-xtp) |
| [永丰金证券](https://www.sinotrade.com.tw/) | [dsh-invest-provider-shioaji](./integrations/dsh-invest-provider-shioaji) | [密钥对](./CREDENTIALS.md#provider-shioaji) |
| [三菱 UFJ eSmart](https://kabu.com/) | [dsh-invest-provider-kabu](./integrations/dsh-invest-provider-kabu) | [终端令牌](./CREDENTIALS.md#provider-kabu) |
| [韩国投资证券](https://securities.koreainvestment.com/) | [dsh-invest-provider-kis](./integrations/dsh-invest-provider-kis) | [应用密钥与令牌](./CREDENTIALS.md#provider-kis) |
| [老虎证券](https://www.itiger.com/) | [dsh-invest-provider-tiger](./integrations/dsh-invest-provider-tiger) | [Tiger ID 与签名私钥](./CREDENTIALS.md#provider-tiger) |
| [盈立证券新加坡](https://www.usmart.sg/) | [dsh-invest-provider-usmart](./integrations/dsh-invest-provider-usmart) | [渠道号与签名授权](./CREDENTIALS.md#provider-usmart) |
| [E*TRADE](https://us.etrade.com/) | [dsh-invest-provider-etrade](./integrations/dsh-invest-provider-etrade) | [OAuth 1.0 授权](./CREDENTIALS.md#provider-etrade) |
| [Webull](https://www.webull.com/) | [dsh-invest-provider-webull](./integrations/dsh-invest-provider-webull) | [应用密钥或 Connect 授权](./CREDENTIALS.md#provider-webull) |
| [Trading 212](https://www.trading212.com/) | [dsh-invest-provider-trading212](./integrations/dsh-invest-provider-trading212) | [密钥对](./CREDENTIALS.md#provider-trading212) |
| [Tradier](https://tradier.com/) | [dsh-invest-provider-tradier](./integrations/dsh-invest-provider-tradier) | [实盘或沙盒令牌](./CREDENTIALS.md#provider-tradier) |
| [TradeStation](https://www.tradestation.com/) | [dsh-invest-provider-tradestation](./integrations/dsh-invest-provider-tradestation) | [OAuth 令牌](./CREDENTIALS.md#provider-tradestation) |
| [Saxo](https://www.home.saxo/) | [dsh-invest-provider-saxo](./integrations/dsh-invest-provider-saxo) | [OAuth 令牌与 AccountKey](./CREDENTIALS.md#provider-saxo) |
| [Robinhood](https://robinhood.com/) | [dsh-invest-provider-robinhood](./integrations/dsh-invest-provider-robinhood) | [Trading MCP 只读授权](./CREDENTIALS.md#provider-robinhood) |

### 🌍 全球多市场

| 名称 | 供应商插件包 | 接入条件 | 功能支持 |
| ---- | ---- | ---- | ---- |
| [Massive](https://massive.com/) | [dsh-invest-provider-massive](./integrations/dsh-invest-provider-massive) | [需密钥](./CREDENTIALS.md#provider-massive) | 美股、指数、外汇、加密货币、期货与期权 |
| [Infoway](https://infoway.io/) | [dsh-invest-provider-infoway](./integrations/dsh-invest-provider-infoway) | [套餐密钥](./CREDENTIALS.md#provider-infoway) | 美股、港股、A 股、日股、印股、韩股、台股、加密与外汇:目录、多周期 K 线、盘口、现货金银与模拟盘 |
| [新浪财经](https://finance.sina.com.cn) | [dsh-invest-provider-sina](./integrations/dsh-invest-provider-sina) | 免费 | 全球指数、期货、贵金属、可转债、ETF、A 股异动、港股、美股、期权链与指数成分;期货日线 |
| [OpenFIGI](https://www.openfigi.com) | [dsh-invest-provider-openfigi](./integrations/dsh-invest-provider-openfigi) | 免费 | 证券标识映射:TICKER / ISIN / CUSIP / SEDOL → FIGI |
| [台湾证交所](https://www.twse.com.tw) | [dsh-invest-provider-twse](./integrations/dsh-invest-provider-twse) | 免费 | 台股上市公司目录、未复权日线与收盘快照 |
| [印度 NSE](https://www.nseindia.com) | [dsh-invest-provider-nse](./integrations/dsh-invest-provider-nse) | 免费 | 印股上市名录、未复权日线与收盘快照(逐日归档文件拼历史) |
| [日本 JPX](https://www.jpx.co.jp/) | [dsh-invest-provider-jpx](./integrations/dsh-invest-provider-jpx) | [日线需 J-Quants 密钥](./CREDENTIALS.md#provider-jpx) | 上市名录免密钥，日线未复权 |
| [韩国 KRX](https://www.krx.co.kr/) | [dsh-invest-provider-krx](./integrations/dsh-invest-provider-krx) | [日线需服务密钥](./CREDENTIALS.md#provider-krx) | 上市名录免密钥，日线未复权 |

Infoway 的九个市场是九个独立 venue(`infoway.us` / `.hk` / `.cn` / `.jp` / `.in` /
`.kr` / `.tw` / `.crypto` / `.fx`),ticker 用上游原生写法(带交易所后缀,如 `AAPL.US`、
`00700.HK`、`600519.SH`)。免费档每秒 1 次请求、分钟历史约半年、只开放部分标的;本包遇到
`429` 会自动退避。外汇没有周/月线(上游在周/月边界会给两根重叠的 bar,采信哪根要靠猜)。

### 📊 期货

| 名称 | 供应商插件包 | 接入条件 | 功能支持 |
| ---- | ---- | ---- | ---- |
| [CFTC](https://www.cftc.gov/MarketReports/CommitmentsofTraders/index.htm) | [dsh-invest-provider-cftc](./integrations/dsh-invest-provider-cftc) | 免费 | 美国期货持仓周报:商业 / 非商业 / 管理基金的多空与周变化;legacy / 拆解 / TFF 三份报表 |
| [中金所](http://www.cffex.com.cn) | [dsh-invest-provider-cffex](./integrations/dsh-invest-provider-cffex) | 免费 | 期货与期权日行情(含 Delta)、会员持仓前 20 名 |
| [上期所](https://www.shfe.com.cn) | [dsh-invest-provider-shfe](./integrations/dsh-invest-provider-shfe) | 免费 | 期货与期权日行情(含 Delta)、会员持仓前 20 名 |
| [上期能源](https://www.ine.cn) | [dsh-invest-provider-ine](./integrations/dsh-invest-provider-ine) | 免费 | 原油、燃料油、20 号胶、国际铜与集运指数的日行情、期权与持仓排名 |
| [郑商所](https://www.czce.com.cn) | [dsh-invest-provider-czce](./integrations/dsh-invest-provider-czce) | 免费 | 期货与期权日行情(含 Delta 与隐含波动率)、品种级 / 合约级持仓排名 |
| [广期所](http://www.gfex.com.cn) | [dsh-invest-provider-gfex](./integrations/dsh-invest-provider-gfex) | 免费 | 工业硅、碳酸锂等期货与商品期权的日行情(含 Delta 与隐含波动率) |
| [上金所](https://www.sge.com.cn) | [dsh-invest-provider-sge](./integrations/dsh-invest-provider-sge) | 免费 | 黄金 / 白银现货日线(金 元/克、银 元/千克) |

### 🏛 宏观

| 名称 | 供应商插件包 | 接入条件 | 功能支持 |
| ---- | ---- | ---- | ---- |
| [美联储](https://www.federalreserve.gov/releases/h15/) | [dsh-invest-provider-federal-reserve](./integrations/dsh-invest-provider-federal-reserve) | 免费 | H.15 国债收益率曲线(1m–30y)与 SOFR / EFFR |
| [欧洲央行](https://data.ecb.europa.eu) | [dsh-invest-provider-ecb](./integrations/dsh-invest-provider-ecb) | 免费 | 欧元区收益率曲线、关键利率与 HICP 同比;欧元外汇参考汇率 |
| [国际清算银行](https://stats.bis.org) | [dsh-invest-provider-bis](./integrations/dsh-invest-provider-bis) | 免费 | 政策利率、信贷缺口、房价与实际有效汇率 |
| [Forex Factory](https://www.forexfactory.com/calendar) | [dsh-invest-provider-forex-factory](./integrations/dsh-invest-provider-forex-factory) | 免费 | 本周财经日历:影响级别、预期与前值 |
| [中央结算公司(中债)](https://www.chinabond.com.cn) | [dsh-invest-provider-chinabond](./integrations/dsh-invest-provider-chinabond) | 免费 | 国债、商业银行 AAA、中短期票据 AAA 的 3 月–30 年到期收益率曲线 |
| [中国货币网](https://www.chinamoney.com.cn) | [dsh-invest-provider-chinamoney](./integrations/dsh-invest-provider-chinamoney) | 免费 | 回购定盘利率 FR / FDR、人民币汇率中间价(25 个币种)、Shibor |
| [人民银行](http://www.pbc.gov.cn) | [dsh-invest-provider-pbc](./integrations/dsh-invest-provider-pbc) | 免费 | 社会融资规模增量与 M2 / M1 / M0 余额及同比 |
| [国家统计局](https://www.stats.gov.cn) | [dsh-invest-provider-nbs](./integrations/dsh-invest-provider-nbs) | 免费 | 制造业 / 非制造业 / 综合 PMI、CPI、PPI 最新一期 |
| [World Bank](https://data.worldbank.org) | [dsh-invest-provider-worldbank](./integrations/dsh-invest-provider-worldbank) | 免费 | WDI、GEM 等数据库的宏观与发展指标(按指标 / 国家 / 时间取年季月)、指标目录、国家与 71 个数据库的清单、单指标全球横截面(`worldbank:snapshot`);Pink Sheet 商品月度价与 2010=100 指数 |

### 🗺 地理与国界

| 名称 | 供应商插件包 | 接入条件 | 功能支持 |
| ---- | ---- | ---- | ---- |
| [Natural Earth](https://www.naturalearthdata.com/) | [dsh-invest-provider-natural-earth](./integrations/dsh-invest-provider-natural-earth) | 免费 | 177 个国家 / 地区的 1:110m 简化国界、双语名称与标注中心，按 ISO3 对齐 World Bank 国家代码；供地球与国家地图按指标着色 |

### 🔮 预测市场

当前开箱可用的有三家预测市场,各由独立 provider 提供:

| 名称 | 供应商插件包 | 接入条件 | 功能支持 |
| ---- | ---- | ---- | ---- |
| [Polymarket](https://polymarket.com/) | [dsh-invest-provider-polymarket](./integrations/dsh-invest-provider-polymarket) | [实盘需 CLOB 凭据](./CREDENTIALS.md#provider-polymarket) | 公开行情和本地模拟免密钥，实盘需要钱包签名 |
| [Kalshi](https://kalshi.com/) | [dsh-invest-provider-kalshi](./integrations/dsh-invest-provider-kalshi) | [账户授权](./CREDENTIALS.md#provider-kalshi) | 公开行情免密钥，连接账户需要 Key ID 和私钥 |
| [42.space](https://42.space) | [dsh-invest-provider-fortytwo](./integrations/dsh-invest-provider-fortytwo) | 免费 | 目录、价格 K 线、批量报价、简况,只读 |

Polymarket 的标的是**事件合约**(`Yes` / `No` 之类的 outcome),价格就是 0–1 的概率。
ticker 写作 `polymarket:<marketId>` 或 `polymarket:<marketId>.<outcomeIndex>`;目录按
24h 成交额取前 300 个市场，概率 K 线由 CLOB 的点聚合而来（没有成交量）。实盘还需钱包签名和交易授权。

Polymarket 的**永续**站是另一个产品:它由 ccxt provider 以 venue `ccxt.polymarket`
(上游交易所 id 仍是 `polymarket`)提供,`PUSD` 结算。

42.space 的事件结果代币以 **USDT** 计价,价格不是固定 1 美元合约的概率;本仓库按
原始价格交付,不做 0–1 夹逼,也不要求同一市场的价格和为 1。

> ⚠️ CCXT 还声明了一套 `ccxt.prediction.*` 命名空间,本仓库尚未接入;当前可用的预测市场
> 为上表里的 Polymarket、Kalshi 与 42.space。

### 📰 资讯 · 公告 · 社区

| 名称 | 供应商插件包 | 接入条件 | 功能支持 |
| ---- | ---- | ---- | ---- |
| [SEC EDGAR](https://www.sec.gov/edgar) | [dsh-invest-provider-sec](./integrations/dsh-invest-provider-sec) | 免费 | 美股上市公司公告、公司概况与 XBRL 财务指标 |
| 巨潮资讯 | [dsh-invest-provider-cninfo](./integrations/dsh-invest-provider-cninfo) | 免费 | 沪深京上市公司公告,按标的检索 |
| [CoinDesk](https://www.coindesk.com) | [dsh-invest-provider-coindesk](./integrations/dsh-invest-provider-coindesk) | 免费 | 加密资讯 |
| [The Block](https://www.theblock.co) | [dsh-invest-provider-theblock](./integrations/dsh-invest-provider-theblock) | 免费 | 加密资讯 |
| [CoinGecko](https://www.coingecko.com/) | [dsh-invest-provider-coingecko](./integrations/dsh-invest-provider-coingecko) | [可选 Demo 密钥](./CREDENTIALS.md#provider-coingecko) | 币种资料、市场数据、相关链接、市值榜与全局统计 |
| [CoinGlass](https://www.coinglass.com/) | [dsh-invest-provider-coinglass](./integrations/dsh-invest-provider-coinglass) | [需密钥](./CREDENTIALS.md#provider-coinglass) | 加密永续的清算、未平仓合约、资金费率，以及加密 ETF 日流量 |
| [Viben](https://viben.com) | [dsh-invest-provider-viben](./integrations/dsh-invest-provider-viben) | 免费 | 首页关注与推荐;匿名可读;只发 `next`,需单独安装 |

### 🪙 加密货币

| 名称 | 供应商插件包 | 接入条件 | 功能支持 |
| ---- | ---- | ---- | ---- |
| [Binance](https://www.binance.com/) | [dsh-invest-provider-binance](./integrations/dsh-invest-provider-binance) | [账户与交易授权](./CREDENTIALS.md#provider-binance) | 公开行情免密钥，现货与合约交易按环境配置 |
| [DeFiLlama](https://defillama.com) | [dsh-invest-provider-defillama](./integrations/dsh-invest-provider-defillama) | 免费 | 链 TVL、单链历史、稳定币流通量 |
| [DexScreener](https://dexscreener.com) | [dsh-invest-provider-dexscreener](./integrations/dsh-invest-provider-dexscreener) | 免费 | DEX 交易对搜索与快照 |
| [Alternative.me](https://alternative.me/crypto/fear-and-greed-index/) | [dsh-invest-provider-alternative-me](./integrations/dsh-invest-provider-alternative-me) | 免费 | 恐慌贪婪指数 |
| [Blockchain.com](https://www.blockchain.com/explorer) | [dsh-invest-provider-blockchain-com](./integrations/dsh-invest-provider-blockchain-com) | 免费 | BTC 链上统计与图表 |

<!--- init list -->

`dsh-invest-workbench` 通过 ccxt 接入 104 家加密货币交易所(ccxt 4.5.90 的交易所清单)。ccxt
provider 注册的图表 venue 一律是 `ccxt.<上游 id>`(如 `CCXT.OKX`、`CCXT.POLYMARKET`);下表
`id` 列写的是上游 ccxt id。只声明期货 / 期权、或结算币未知的交易所拿不到 venue,图表里
实际能选到的以源选择器为准。Binance 的现货 / 永续由原生 provider 提供(venue `BINANCE`),
表里的 `binance*` 不会注册成 `ccxt.*`。

公开行情通常无需密钥。账户与交易凭据由各交易所签发，常用申请入口见 [CCXT 插件的安装与配置](./integrations/dsh-invest-provider-ccxt/README.md#安装与配置)。

| 名称                                                                                        | logo                                                                                                                                                                                                | id                    | 供应商插件包                                                          | API 版本                                                                                |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| [Alpaca](https://alpaca.markets)                                                            | [![alpaca](https://github.com/user-attachments/assets/e9476df8-a450-4c3e-ab9a-1a7794219e1b)](https://alpaca.markets)                                                                                | alpaca                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://alpaca.markets/docs/)                                                       |
| [Apex](https://omni.apex.exchange/trade)                                                    | [![apex](https://github.com/user-attachments/assets/8ba7fbfa-0dd0-4ab9-8b72-ff60abe08ac6)](https://omni.apex.exchange/trade)                                                                        | apex                  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://api-docs.omni.apex.exchange)                                                |
| [Aster](https://www.asterdex.com/en/referral/aA1c2B)                                        | [![aster](https://github.com/user-attachments/assets/5e5909d6-c4de-4435-992f-4339c80edbd7)](https://www.asterdex.com/en/referral/aA1c2B)                                                            | aster                 | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://github.com/asterdex/api-docs)                                               |
| [Backpack](https://backpack.exchange/join/ccxt)                                             | [![backpack](https://github.com/user-attachments/assets/7f682234-3eb1-48ab-a5ec-250a3227c985)](https://backpack.exchange/join/ccxt)                                                                 | backpack              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.backpack.exchange/)                                                    |
| [Bequant](https://bequant.io/referral/dd104e3bee7634ec)                                     | [![bequant](https://github.com/user-attachments/assets/01e199a6-5c65-4b03-83ab-7f9827c140f9)](https://bequant.io/referral/dd104e3bee7634ec)                                                         | bequant               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://api.bequant.io/)                                                            |
| [BigONE](https://b1.run/users/new?code=D3LLBVFT)                                            | [![bigone](https://github.com/user-attachments/assets/4e5cfd53-98cc-4b90-92cd-0d7b512653d1)](https://b1.run/users/new?code=D3LLBVFT)                                                                | bigone                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://open.big.one/docs/api.html)                                                 |
| [Binance](https://accounts.binance.com/register?ref=CCXTCOM)                                | [![binance](https://github.com/user-attachments/assets/e9419b93-ccb0-46aa-9bff-c883f096274b)](https://accounts.binance.com/register?ref=CCXTCOM)                                                    | binance               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://developers.binance.com/en)                                                  |
| [Binance COIN-M](https://accounts.binance.com/register?ref=CCXTCOM)                         | [![binancecoinm](https://github.com/user-attachments/assets/387cfc4e-5f33-48cd-8f5c-cd4854dabf0c)](https://accounts.binance.com/register?ref=CCXTCOM)                                               | binancecoinm          | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://binance-docs.github.io/apidocs/delivery/en/)                                |
| [Binance US](https://www.binance.us/?ref=35005074)                                          | [![binanceus](https://github.com/user-attachments/assets/a9667919-b632-4d52-a832-df89f8a35e8c)](https://www.binance.us/?ref=35005074)                                                               | binanceus             | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://github.com/binance-us/binance-official-api-docs)                            |
| [Binance USDⓈ-M](https://accounts.binance.com/register?ref=CCXTCOM)                         | [![binanceusdm](https://github.com/user-attachments/assets/871cbea7-eebb-4b28-b260-c1c91df0487a)](https://accounts.binance.com/register?ref=CCXTCOM)                                                | binanceusdm           | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://binance-docs.github.io/apidocs/futures/en/)                                 |
| [BingX](https://bingx.com/invite/OHETOM)                                                    | [![bingx](https://github-production-user-asset-6210df.s3.amazonaws.com/1294454/253675376-6983b72e-4999-4549-b177-33b374c195e3.jpg)](https://bingx.com/invite/OHETOM)                                | bingx                 | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://bingx-api.github.io/docs/)                                                  |
| [Bit2C](https://bit2c.co.il/Aff/63bfed10-e359-420c-ab5a-ad368dab0baf)                       | [![bit2c](https://github.com/user-attachments/assets/db0bce50-6842-4c09-a1d5-0c87d22118aa)](https://bit2c.co.il/Aff/63bfed10-e359-420c-ab5a-ad368dab0baf)                                           | bit2c                 | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://www.bit2c.co.il/home/api)                                                   |
| [bitbank](https://bitbank.cc/)                                                              | [![bitbank](https://github.com/user-attachments/assets/9d616de0-8a88-4468-8e38-d269acab0348)](https://bitbank.cc/)                                                                                  | bitbank               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.bitbank.cc/)                                                           |
| [Bitbns](https://ref.bitbns.com/1090961)                                                    | [![bitbns](https://github.com/user-attachments/assets/a5b9a562-cdd8-4bea-9fa7-fd24c1dad3d9)](https://ref.bitbns.com/1090961)                                                                        | bitbns                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://bitbns.com/trade/#/api-trading/)                                            |
| [Bitfinex](https://www.bitfinex.com)                                                        | [![bitfinex](https://github.com/user-attachments/assets/4a8e947f-ab46-481a-a8ae-8b20e9b03178)](https://www.bitfinex.com)                                                                            | bitfinex              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://docs.bitfinex.com/v2/docs/)                                                 |
| [bitFlyer](https://bitflyer.com)                                                            | [![bitflyer](https://github.com/user-attachments/assets/d0217747-e54d-4533-8416-0d553dca74bb)](https://bitflyer.com)                                                                                | bitflyer              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://lightning.bitflyer.com/docs?lang=en)                                        |
| [Bitget](https://www.bitget.com/expressly?languageType=0&channelCode=ccxt&vipCode=tg9j)     | [![bitget](https://github.com/user-attachments/assets/b54bb4c2-416d-4231-8968-85a77748ba45)](https://www.bitget.com/expressly?languageType=0&channelCode=ccxt&vipCode=tg9j)                         | bitget                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://www.bitget.com/docs/uta/Introduction)                                       |
| [Bithumb](https://www.bithumb.com)                                                          | [![bithumb](https://github.com/user-attachments/assets/c9e0eefb-4777-46b9-8f09-9d7f7c4af82d)](https://www.bithumb.com)                                                                              | bithumb               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://apidocs.bithumb.com)                                                        |
| [BitoPro](https://www.bitopro.com)                                                          | [![bitopro](https://github.com/user-attachments/assets/affc6337-b95a-44bf-aacd-04f9722364f6)](https://www.bitopro.com)                                                                              | bitopro               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://github.com/bitoex/bitopro-offical-api-docs/blob/master/v3-1/rest-1/rest.md) |
| [Bitrue](https://www.bitrue.com/affiliate/landing?cn=600000&inviteCode=EZWETQE)             | [![bitrue](https://github.com/user-attachments/assets/67abe346-1273-461a-bd7c-42fa32907c8e)](https://www.bitrue.com/affiliate/landing?cn=600000&inviteCode=EZWETQE)                                 | bitrue                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://github.com/Bitrue-exchange/bitrue-official-api-docs)                        |
| [Bitso](https://bitso.com/?ref=itej)                                                        | [![bitso](https://github.com/user-attachments/assets/3d0c1e5e-8aaa-419f-968a-2b7409381ce4)](https://bitso.com/?ref=itej)                                                                            | bitso                 | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://bitso.com/api_info)                                                         |
| [Bitstamp](https://www.bitstamp.net)                                                        | [![bitstamp](https://github.com/user-attachments/assets/d5480572-1fee-43cb-b900-d38c522d0024)](https://www.bitstamp.net)                                                                            | bitstamp              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://www.bitstamp.net/api)                                                       |
| [BIT.TEAM](https://bit.team/auth/sign-up?ref=bitboy2023)                                    | [![bitteam](https://github.com/user-attachments/assets/b41b5e0d-98e5-4bd3-8a6e-aeb230a4a135)](https://bit.team/auth/sign-up?ref=bitboy2023)                                                         | bitteam               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2.0.6](https://bit.team/trade/api/documentation)                                       |
| [BitTrade](https://www.bittrade.co.jp/register/?invite_code=znnq3)                          | [![bittrade](https://github.com/user-attachments/assets/c5996ed2-0d56-42d8-ac40-7eaf8116dbae)](https://www.bittrade.co.jp/register/?invite_code=znnq3)                                              | bittrade              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://api-doc.bittrade.co.jp)                                                     |
| [Bitvavo](https://bitvavo.com/?a=24F34952F7)                                                | [![bitvavo](https://github.com/user-attachments/assets/35d690b1-5710-47f6-86e9-d638ce38685a)](https://bitvavo.com/?a=24F34952F7)                                                                    | bitvavo               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://docs.bitvavo.com/)                                                          |
| [Blockchain.com](https://blockchain.com)                                                    | [![blockchaincom](https://github.com/user-attachments/assets/975e3054-3399-4363-bcee-ec3c6d63d4e8)](https://blockchain.com)                                                                         | blockchaincom         | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://api.blockchain.com/v3)                                                      |
| [BloFin](https://blofin.com/register?referral_code=f79EsS)                                  | [![blofin](https://github.com/user-attachments/assets/67edf117-6217-4cb8-95e7-9b03f314b1b1)](https://blofin.com/register?referral_code=f79EsS)                                                      | blofin                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://blofin.com/docs)                                                            |
| [BtcBox](https://www.btcbox.co.jp/)                                                         | [![btcbox](https://github.com/user-attachments/assets/1e2cb499-8d0f-4f8f-9464-3c015cfbc76b)](https://www.btcbox.co.jp/)                                                                             | btcbox                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://blog.btcbox.jp/en/archives/8762)                                            |
| [BTC Markets](https://btcmarkets.net)                                                       | [![btcmarkets](https://github.com/user-attachments/assets/8c8d6907-3873-4cc4-ad20-e22fba28247e)](https://btcmarkets.net)                                                                            | btcmarkets            | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://api.btcmarkets.net/doc/v3)                                                  |
| [BTCTurk](https://www.btcturk.com)                                                          | [![btcturk](https://github.com/user-attachments/assets/710711ff-1278-4e7a-9b03-b5503dd85b59)](https://www.btcturk.com)                                                                              | btcturk               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://github.com/BTCTrader/broker-api-docs)                                       |
| [BTSE](https://www.btse.com/referral/o2tjIXx5)                                              | [![btse](https://github.com/user-attachments/assets/879ce771-6db1-4d8f-868a-77c9621635dc)](https://www.btse.com/referral/o2tjIXx5)                                                                  | btse                  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://support.btse.com/en/support/solutions/articles/43000044751-btse-api)        |
| [Bullish](https://bullish.com/)                                                             | [![bullish](https://github.com/user-attachments/assets/68f0686b-84f0-4da9-a751-f7089af3a9ed)](https://bullish.com/)                                                                                 | bullish               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://api.exchange.bullish.com/docs/api/rest/)                                    |
| [Bybit](https://www.bybit.com/invite?ref=XDK12WP)                                           | [![bybit](https://github.com/user-attachments/assets/97a5d0b3-de10-423d-90e1-6620960025ed)](https://www.bybit.com/invite?ref=XDK12WP)                                                               | bybit                 | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [5](https://bybit-exchange.github.io/docs/inverse/)                                     |
| [Bybit EU](https://www.bybit.com/invite?ref=XDK12WP)                                        | [![bybiteu](https://github.com/user-attachments/assets/97a5d0b3-de10-423d-90e1-6620960025ed)](https://www.bybit.com/invite?ref=XDK12WP)                                                             | bybiteu               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [5](https://bybit-exchange.github.io/docs/inverse/)                                     |
| [Bybit Indonesia](https://www.bybit.id)                                                     | [![bybitid](https://github.com/user-attachments/assets/97a5d0b3-de10-423d-90e1-6620960025ed)](https://www.bybit.id)                                                                                 | bybitid               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [5](https://bybit-exchange.github.io/docs/v5/intro)                                     |
| [BYDFi](https://partner.bydfi.com/j/DilWutCI)                                               | [![bydfi](https://github.com/user-attachments/assets/0e9319dc-b5f5-458b-bcfd-b21b50e162ea)](https://partner.bydfi.com/j/DilWutCI)                                                                   | bydfi                 | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://developers.bydfi.com/en/)                                                   |
| [CEX.IO](https://cex.io/r/0/up105393824/0/)                                                 | [![cex](https://github.com/user-attachments/assets/6105a195-3bae-4a08-a1bd-b2a86e3e8f99)](https://cex.io/r/0/up105393824/0/)                                                                        | cex                   | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://trade.cex.io/docs/)                                                         |
| [Coinbase Advanced](https://www.coinbase.com/join/58cbe25a355148797479dbd2)                 | [![coinbase](https://user-images.githubusercontent.com/1294454/40811661-b6eceae2-653a-11e8-829e-10bfadb078cf.jpg)](https://www.coinbase.com/join/58cbe25a355148797479dbd2)                          | coinbase              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://docs.cdp.coinbase.com/coinbase-app/introduction/welcome)                    |
| [Coinbase Exchange](https://coinbase.com/)                                                  | [![coinbaseexchange](https://github.com/user-attachments/assets/a99ef849-a4b2-4dd4-87fe-458ef17db7fd)](https://coinbase.com/)                                                                       | coinbaseexchange      | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://docs.cloud.coinbase.com/exchange/docs/)                                     |
| [Coinbase International](https://international.coinbase.com)                                | [![coinbaseinternational](https://github.com/ccxt/ccxt/assets/43336371/866ae638-6ab5-4ebf-ab2c-cdcce9545625)](https://international.coinbase.com)                                                   | coinbaseinternational | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.cloud.coinbase.com/intx/docs)                                          |
| [Coincheck](https://coincheck.com)                                                          | [![coincheck](https://user-images.githubusercontent.com/51840849/87182088-1d6d6380-c2ec-11ea-9c64-8ab9f9b289f5.jpg)](https://coincheck.com)                                                         | coincheck             | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://coincheck.com/documents/exchange/api)                                       |
| [CoinMate](https://coinmate.io?referral=YTFkM1RsOWFObVpmY1ZjMGREQmpTRnBsWjJJNVp3PT0)        | [![coinmate](https://user-images.githubusercontent.com/51840849/87460806-1c9f3f00-c616-11ea-8c46-a77018a8f3f4.jpg)](https://coinmate.io?referral=YTFkM1RsOWFObVpmY1ZjMGREQmpTRnBsWjJJNVp3PT0)       | coinmate              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://coinmate.docs.apiary.io)                                                    |
| [CoinOne](https://coinone.co.kr)                                                            | [![coinone](https://user-images.githubusercontent.com/1294454/38003300-adc12fba-323f-11e8-8525-725f53c4a659.jpg)](https://coinone.co.kr)                                                            | coinone               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://doc.coinone.co.kr)                                                          |
| [Coins.ph](https://www.coins.ph/en-ph/register?invite_code=1371062463303277512&broker=9001) | [![coinsph](https://user-images.githubusercontent.com/1294454/225719995-48ab2026-4ddb-496c-9da7-0d7566617c9b.jpg)](https://www.coins.ph/en-ph/register?invite_code=1371062463303277512&broker=9001) | coinsph               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://coins-docs.github.io/rest-api)                                              |
| [CoinSpot](https://www.coinspot.com.au/register?code=PJURCU)                                | [![coinspot](https://user-images.githubusercontent.com/1294454/28208429-3cacdf9a-6896-11e7-854e-4c79a772a30f.jpg)](https://www.coinspot.com.au/register?code=PJURCU)                                | coinspot              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://www.coinspot.com.au/api)                                                    |
| [Crypto.com](https://crypto.com/exch/kdacthrnxt)                                            | [![cryptocom](https://user-images.githubusercontent.com/1294454/147792121-38ed5e36-c229-48d6-b49a-48d05fc19ed4.jpeg)](https://crypto.com/exch/kdacthrnxt)                                           | cryptocom             | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://exchange-docs.crypto.com/exchange/v1/rest-ws/index.html)                    |
| [Cryptomus](https://app.cryptomus.com/signup/?ref=JRP4yj)                                   | [![cryptomus](https://github.com/user-attachments/assets/cce42038-d22e-49bc-8a9a-b9c92a2859a0)](https://app.cryptomus.com/signup/?ref=JRP4yj)                                                       | cryptomus             | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://doc.cryptomus.com/personal)                                                 |
| [DeepCoin](https://s.deepcoin.com/UzkyODgy)                                                 | [![deepcoin](https://github.com/user-attachments/assets/ddf3e178-c3b6-409d-8f9f-af8b7cf80454)](https://s.deepcoin.com/UzkyODgy)                                                                     | deepcoin              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://www.deepcoin.com/docs)                                                      |
| [Delta Exchange](https://www.delta.exchange/app/signup/?code=IULYNB)                        | [![delta](https://user-images.githubusercontent.com/1294454/99450025-3be60a00-2931-11eb-9302-f4fd8d8589aa.jpg)](https://www.delta.exchange/app/signup/?code=IULYNB)                                 | delta                 | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://docs.delta.exchange)                                                        |
| [Deribit](https://www.deribit.com/reg-1189.4038)                                            | [![deribit](https://user-images.githubusercontent.com/1294454/41933112-9e2dd65a-798b-11e8-8440-5bab2959fcb8.jpg)](https://www.deribit.com/reg-1189.4038)                                            | deribit               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://docs.deribit.com/v2)                                                        |
| [Derive](https://www.derive.xyz/invite/3VB0B)                                               | [![derive](https://github.com/user-attachments/assets/9e640700-c870-41f9-8907-fba58e120fed)](https://www.derive.xyz/invite/3VB0B)                                                                   | derive                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://docs.derive.xyz/)                                                           |
| [DigiFinex](https://www.digifinex.com/en-ww/from/DhOzBg?channelCode=ljaUPp)                 | [![digifinex](https://user-images.githubusercontent.com/51840849/87443315-01283a00-c5fe-11ea-8628-c2a0feaf07ac.jpg)](https://www.digifinex.com/en-ww/from/DhOzBg?channelCode=ljaUPp)                | digifinex             | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://docs.digifinex.com)                                                         |
| [dYdX](https://dydx.trade?ref=ccxt)                                                         | [![dydx](https://github.com/user-attachments/assets/def0a54a-020a-4286-ba95-0f84e50a944d)](https://dydx.trade?ref=ccxt)                                                                             | dydx                  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [4](https://docs.dydx.xyz)                                                              |
| [Extended](https://app.extended.exchange)                                                   | [![extended](https://github.com/user-attachments/assets/e2fe2bdf-6b28-4af8-b30f-38db496dc079)](https://app.extended.exchange)                                                                       | extended              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://api.docs.extended.exchange)                                                 |
| [FMFW.io](https://fmfw.io/referral/da948b21d6c92d69)                                        | [![fmfwio](https://user-images.githubusercontent.com/1294454/159177712-b685b40c-5269-4cea-ac83-f7894c49525d.jpg)](https://fmfw.io/referral/da948b21d6c92d69)                                        | fmfwio                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://api.fmfw.io/)                                                               |
| [Foxbit](https://app.foxbit.com.br)                                                         | [![foxbit](https://github.com/user-attachments/assets/1f8faca2-ae2f-4222-b33e-5671e7d873dd)](https://app.foxbit.com.br)                                                                             | foxbit                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.foxbit.com.br)                                                         |
| [Gate](https://www.gate.com/share/CCXTGATE)                                                 | [![gate](https://github.com/user-attachments/assets/b4fd9d41-eaed-46fe-8a7b-b2677edface0)](https://www.gate.com/share/CCXTGATE)                                                                     | gate                  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [4](https://www.gate.com/docs/developers/apiv4/en)                                      |
| [Gate EU](https://www.gate.com/share/CCXTGATE)                                              | [![gateeu](https://github.com/user-attachments/assets/b4fd9d41-eaed-46fe-8a7b-b2677edface0)](https://www.gate.com/share/CCXTGATE)                                                                   | gateeu                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [4](https://www.gate.com/docs/developers/apiv4/en)                                      |
| [Gemini](https://gemini.com/)                                                               | [![gemini](https://user-images.githubusercontent.com/1294454/27816857-ce7be644-6096-11e7-82d6-3c257263229c.jpg)](https://gemini.com/)                                                               | gemini                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.gemini.com/rest-api)                                                   |
| [GRVT](https://grvt.io/?ref=WBLS9D1)                                                        | [![grvt](https://github.com/user-attachments/assets/cff0d37c-e594-40cb-88b3-90650ddadc18)](https://grvt.io/?ref=WBLS9D1)                                                                            | grvt                  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://api-docs.grvt.io/)                                                          |
| [HashKey Global](https://global.hashkey.com/en-US/register/invite?invite_code=82FQUN)       | [![hashkey](https://github.com/user-attachments/assets/3dd65db2-5da9-4ecc-93ac-6d420f36261c)](https://global.hashkey.com/en-US/register/invite?invite_code=82FQUN)                                  | hashkey               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://hashkeyglobal-apidoc.readme.io/)                                            |
| [Hibachi](https://hibachi.xyz/r/ZBL2YFWIHU)                                                 | [![hibachi](https://github.com/user-attachments/assets/f267bf5b-5c6c-45e2-9ce4-fb0af8a9d9ab)](https://hibachi.xyz/r/ZBL2YFWIHU)                                                                     | hibachi               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://api-doc.hibachi.xyz/)                                                       |
| [HitBTC](https://hitbtc.com/?ref_id=5a5d39a65d466)                                          | [![hitbtc](https://user-images.githubusercontent.com/1294454/27766555-8eaec20e-5edc-11e7-9c5b-6dc69fc42f5e.jpg)](https://hitbtc.com/?ref_id=5a5d39a65d466)                                          | hitbtc                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://api.hitbtc.com)                                                             |
| [HollaEx](https://pro.hollaex.com/signup?affiliation_code=QSWA6G)                           | [![hollaex](https://user-images.githubusercontent.com/1294454/75841031-ca375180-5ddd-11ea-8417-b975674c23cb.jpg)](https://pro.hollaex.com/signup?affiliation_code=QSWA6G)                           | hollaex               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://apidocs.hollaex.com)                                                        |
| [HTX](https://www.htx.com/invite/en-us/1h?invite_code=6rmm2223)                             | [![htx](https://user-images.githubusercontent.com/1294454/76137448-22748a80-604e-11ea-8069-6e389271911d.jpg)](https://www.htx.com/invite/en-us/1h?invite_code=6rmm2223)                             | htx                   | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://huobiapi.github.io/docs/spot/v1/en/)                                        |
| [Hyperliquid](https://app.hyperliquid.xyz/)                                                 | [![hyperliquid](https://github.com/user-attachments/assets/550769b3-d270-461e-9e02-8e8b8c0210b8)](https://app.hyperliquid.xyz/)                                                                     | hyperliquid           | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api)                 |
| [Independent Reserve](https://www.independentreserve.com)                                   | [![independentreserve](https://user-images.githubusercontent.com/51840849/87182090-1e9e9080-c2ec-11ea-8e49-563db9a38f37.jpg)](https://www.independentreserve.com)                                   | independentreserve    | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://www.independentreserve.com/API)                                             |
| [INDODAX](https://indodax.com/ref/testbitcoincoid/1)                                        | [![indodax](https://user-images.githubusercontent.com/51840849/87070508-9358c880-c221-11ea-8dc5-5391afbbb422.jpg)](https://indodax.com/ref/testbitcoincoid/1)                                       | indodax               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2.0](https://github.com/btcid/indodax-official-api-docs)                               |
| [Kraken](https://www.kraken.com)                                                            | [![kraken](https://user-images.githubusercontent.com/51840849/76173629-fc67fb00-61b1-11ea-84fe-f2de582f58a3.jpg)](https://www.kraken.com)                                                           | kraken                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [0](https://docs.kraken.com/api-reference/)                                             |
| [Kraken Futures](https://futures.kraken.com/)                                               | [![krakenfutures](https://user-images.githubusercontent.com/24300605/81436764-b22fd580-9172-11ea-9703-742783e6376d.jpg)](https://futures.kraken.com/)                                               | krakenfutures         | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://docs.kraken.com/exchange/guides/futures/rest)                               |
| [KuCoin](https://www.kucoin.com/ucenter/signup?rcode=E5wkqe)                                | [![kucoin](https://user-images.githubusercontent.com/51840849/87295558-132aaf80-c50e-11ea-9801-a2fb0c57c799.jpg)](https://www.kucoin.com/ucenter/signup?rcode=E5wkqe)                               | kucoin                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://docs.kucoin.com)                                                            |
| [KuCoin Futures](https://futures.kucoin.com/?rcode=E5wkqe)                                  | [![kucoinfutures](https://user-images.githubusercontent.com/1294454/147508995-9e35030a-d046-43a1-a006-6fabd981b554.jpg)](https://futures.kucoin.com/?rcode=E5wkqe)                                  | kucoinfutures         | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://docs.kucoin.com)                                                            |
| [Latoken](https://latoken.com/invite?r=mvgp2djk)                                            | [![latoken](https://user-images.githubusercontent.com/1294454/61511972-24c39f00-aa01-11e9-9f7c-471f1d6e5214.jpg)](https://latoken.com/invite?r=mvgp2djk)                                            | latoken               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://api.latoken.com)                                                            |
| [LBank](https://www.lbank.com/login/?icode=7QCY)                                            | [![lbank](https://user-images.githubusercontent.com/1294454/38063602-9605e28a-3302-11e8-81be-64b1e53c4cfb.jpg)](https://www.lbank.com/login/?icode=7QCY)                                            | lbank                 | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://www.lbank.com/en-US/docs/index.html)                                        |
| [Lighter](https://app.lighter.xyz/?referral=715955W9)                                       | [![lighter](https://github.com/user-attachments/assets/5aa1158d-0734-49fc-9155-501d94b76a0b)](https://app.lighter.xyz/?referral=715955W9)                                                           | lighter               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://apidocs.lighter.xyz/)                                                       |
| [Luno](https://www.luno.com/invite/44893A)                                                  | [![luno](https://user-images.githubusercontent.com/1294454/27766607-8c1a69d8-5ede-11e7-930c-540b5eb9be24.jpg)](https://www.luno.com/invite/44893A)                                                  | luno                  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://www.luno.com/en/developers/api)                                             |
| [Mercado Bitcoin](https://www.mercadobitcoin.com.br)                                        | [![mercado](https://user-images.githubusercontent.com/1294454/27837060-e7c58714-60ea-11e7-9192-f05e86adb83f.jpg)](https://www.mercadobitcoin.com.br)                                                | mercado               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://www.mercadobitcoin.com.br/api-doc)                                          |
| [MEXC Global](https://www.mexc.com/register?inviteCode=mexc-1FQ1GNu1)                       | [![mexc](https://user-images.githubusercontent.com/1294454/137283979-8b2a818d-8633-461b-bfca-de89e8c446b2.jpg)](https://www.mexc.com/register?inviteCode=mexc-1FQ1GNu1)                             | mexc                  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://www.mexc.com/api-docs/spot-v3/introduction)                                 |
| [Mode Trade](https://trade.mode.network?ref=MODETRADE)                                      | [![modetrade](https://github.com/user-attachments/assets/bbde7d00-6e40-404f-8f34-8fb15893eb24)](https://trade.mode.network?ref=MODETRADE)                                                           | modetrade             | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://orderly.network/docs/build-on-omnichain/building-on-omnichain)              |
| [Mudrex](https://mudrex.com)                                                                | [![mudrex](https://github.com/user-attachments/assets/72368864-84ed-43eb-8c75-d4fb77023b42)](https://mudrex.com)                                                                                    | mudrex                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.trade.mudrex.com/docs)                                                 |
| [MyOKX (EEA)](https://www.my.okx.com/join/CCXT2023)                                         | [![myokx](https://user-images.githubusercontent.com/1294454/152485636-38b19e4a-bece-4dec-979a-5982859ffc04.jpg)](https://www.my.okx.com/join/CCXT2023)                                              | myokx                 | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [5](https://my.okx.com/docs-v5/en/#overview)                                            |
| [Nado](https://nado.xyz)                                                                    | [![nado](https://github.com/user-attachments/assets/811f4e1a-a8b5-4b9e-84c2-0f88997bd274)](https://nado.xyz)                                                                                        | nado                  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.nado.xyz/)                                                             |
| [NDAX](https://one.ndax.io/bfQiSL)                                                          | [![ndax](https://user-images.githubusercontent.com/1294454/108623144-67a3ef00-744e-11eb-8140-75c6b851e945.jpg)](https://one.ndax.io/bfQiSL)                                                         | ndax                  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://apidoc.ndax.io/)                                                            |
| [OKX](https://www.okx.com/join/CCXTCOM)                                                     | [![okx](https://user-images.githubusercontent.com/1294454/152485636-38b19e4a-bece-4dec-979a-5982859ffc04.jpg)](https://www.okx.com/join/CCXTCOM)                                                    | okx                   | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [5](https://www.okx.com/docs-v5/en/)                                                    |
| [OKX (US)](https://www.app.okx.com/join/CCXT2023)                                           | [![okxus](https://user-images.githubusercontent.com/1294454/152485636-38b19e4a-bece-4dec-979a-5982859ffc04.jpg)](https://www.app.okx.com/join/CCXT2023)                                             | okxus                 | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [5](https://app.okx.com/docs-v5/en/#overview)                                           |
| [One Trading](https://onetrading.com/)                                                      | [![onetrading](https://github.com/user-attachments/assets/341a1b01-7660-402a-9a2b-876391e52f15)](https://onetrading.com/)                                                                           | onetrading            | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.onetrading.com)                                                        |
| [p2b](https://p2pb2b.com?referral=ee784c53)                                                 | [![p2b](https://github.com/user-attachments/assets/122f0c86-f3a6-4334-910f-4d8edc865696)](https://p2pb2b.com?referral=ee784c53)                                                                     | p2b                   | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [2](https://github.com/P2B-team/p2b-api-docs/blob/master/api-doc.md)                    |
| [Pacifica](https://app.pacifica.fi?referral=ccxt)                                           | [![pacifica](https://github.com/user-attachments/assets/03ed021f-cdec-43c8-acb4-941f1282f610)](https://app.pacifica.fi?referral=ccxt)                                                               | pacifica              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.pacifica.fi/api-documentation/api/rest-api)                            |
| [Paradex](https://app.paradex.trade/r/ccxt24)                                               | [![paradex](https://github.com/user-attachments/assets/84628770-784e-4ec4-a759-ec2fbb2244ea)](https://app.paradex.trade/r/ccxt24)                                                                   | paradex               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.api.testnet.paradex.trade/)                                            |
| [Paymium](https://www.paymium.com/page/sign-up?referral=eDAzPoRQFMvaAB8sf-qj)               | [![paymium](https://user-images.githubusercontent.com/51840849/87153930-f0f02200-c2c0-11ea-9c0a-40337375ae89.jpg)](https://www.paymium.com/page/sign-up?referral=eDAzPoRQFMvaAB8sf-qj)              | paymium               | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://github.com/Paymium/api-documentation)                                       |
| [Phemex](https://phemex.com/register?referralCode=EDNVJ)                                    | [![phemex](https://user-images.githubusercontent.com/1294454/85225056-221eb600-b3d7-11ea-930d-564d2690e3f6.jpg)](https://phemex.com/register?referralCode=EDNVJ)                                    | phemex                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://phemex-docs.github.io/#overview)                                            |
| [Poloniex](https://poloniex.com/signup?c=UBFZJRPJ)                                          | [![poloniex](https://user-images.githubusercontent.com/1294454/27766817-e9456312-5ee6-11e7-9b3c-b628ca5626a5.jpg)](https://poloniex.com/signup?c=UBFZJRPJ)                                          | poloniex              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://api-docs.poloniex.com/spot/)                                                |
| [Polymarket](https://polymarket.com/perps)                                                  | [![polymarket](https://github.com/user-attachments/assets/89e1a2c4-a682-44e7-ad50-9fb15b534437)](https://polymarket.com/perps)                                                                      | polymarket            | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.polymarket.com/perps/overview)                                         |
| [Revolut X](https://exchange.revolut.com)                                                   | [![revolutx](https://github.com/user-attachments/assets/594ab1a5-3985-4f79-89f4-c40ef7c33867)](https://exchange.revolut.com)                                                                        | revolutx              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://developer.revolut.com/docs/api/revolut-x-crypto-exchange)                   |
| [Tokocrypto](https://tokocrypto.com)                                                        | [![tokocrypto](https://user-images.githubusercontent.com/1294454/183870484-d3398d0c-f6a1-4cce-91b8-d58792308716.jpg)](https://tokocrypto.com)                                                       | tokocrypto            | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://www.tokocrypto.com/apidocs/)                                                |
| [Toobit](https://www.toobit.com/en-US/r?i=dvCpJj)                                           | [![toobit](https://github.com/user-attachments/assets/58e1b718-c6fd-49e2-8a49-797da6b9c008)](https://www.toobit.com/en-US/r?i=dvCpJj)                                                               | toobit                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://api-docs.toobit.com/)                                                       |
| [Upbit](https://upbit.com)                                                                  | [![upbit](https://user-images.githubusercontent.com/1294454/49245610-eeaabe00-f423-11e8-9cba-4b0aed794799.jpg)](https://upbit.com)                                                                  | upbit                 | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.upbit.com/kr)                                                          |
| [Weex](https://www.weex.com/register?vipCode=qfyh)                                          | [![weex](https://github.com/user-attachments/assets/bc67b9f2-75d2-4b8d-963a-18f2fcd9d13c)](https://www.weex.com/register?vipCode=qfyh)                                                              | weex                  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [3](https://www.weex.com/api-doc)                                                       |
| [WhiteBit](https://whitebit.com/referral/d9bdf40e-28f2-4b52-b2f9-cd1415d82963)              | [![whitebit](https://user-images.githubusercontent.com/1294454/66732963-8eb7dd00-ee66-11e9-849b-10d9282bb9e0.jpg)](https://whitebit.com/referral/d9bdf40e-28f2-4b52-b2f9-cd1415d82963)              | whitebit              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [4](https://github.com/whitebit-exchange/api-docs)                                      |
| [WOO X](https://woox.io/register?ref=DIJT0CNL)                                              | [![woo](https://user-images.githubusercontent.com/1294454/150730761-1a00e5e0-d28c-480f-9e65-089ce3e6ef3b.jpg)](https://woox.io/register?ref=DIJT0CNL)                                               | woo                   | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://developer.woox.io/)                                                         |
| [WOOFI PRO](https://dex.woo.org/en/trade?ref=CCXT)                                          | [![woofipro](https://github.com/user-attachments/assets/9ba21b8a-a9c7-4770-b7f1-ce3bcbde68c1)](https://dex.woo.org/en/trade?ref=CCXT)                                                               | woofipro              | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://orderly.network/docs/build-on-omnichain/building-on-omnichain)              |
| [XT](https://www.xt.com/en/accounts/register?ref=9PTM9VW)                                   | [![xt](https://github.com/user-attachments/assets/1f916564-6507-4549-af96-22837bb0a0c7)](https://www.xt.com/en/accounts/register?ref=9PTM9VW)                                                       | xt                    | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [4](https://doc.xt.com/)                                                                |
| [Zaif](https://zaif.jp)                                                                     | [![zaif](https://github.com/user-attachments/assets/c6c97d18-5bde-46ed-8eb1-85404d36150e)](https://zaif.jp)                                                                                         | zaif                  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://techbureau-api-document.readthedocs.io/ja/latest/index.html)                |
| [Zebpay](https://www.zebpay.com)                                                            | [![zebpay](https://github.com/user-attachments/assets/0e88d86a-a1cd-49df-a826-054cd8caafa6)](https://www.zebpay.com)                                                                                | zebpay                | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://github.com/zebpay/zebpay-api-references)                                    |
<!--- end list -->

上述列表会频繁更新，会定期新增加密货币市场、交易所，进行漏洞修复以及新增 API 接口。
如果你在上面的列表中找不到某家加密货币交易所并希望将其加入，可以在 GitHub 上提交 issue 附上该交易所链接，或者给我们发送邮件。

这些插件都是 [MIT 许可](https://github.com/ccxt/ccxt/blob/master/LICENSE.txt)，这意味着任何开发者都完全可以基于它开发商业软件和开源软件，但使用时风险自担，本项目不附带任何保证。

### 🎯 预测市场

<!--- init prediction list -->
CCXT 声明支持的 9 家预测市场(尚未接入本仓库,仅作参考):

| 名称                                                     | logo                                                                                                                                         | id          | 供应商插件包                                                        | API 版本                                                                           |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------- | :--------------------------------------------------------------------------------- |
| [Binance](https://www.binance.com/en/markets/prediction) | [![binance](https://github.com/user-attachments/assets/e9419b93-ccb0-46aa-9bff-c883f096274b)](https://www.binance.com/en/markets/prediction) | binance     | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://developers.binance.com/en/docs/catalog/web3-wallet-prediction-trading) |
| [Hyperliquid](https://app.hyperliquid.xyz/)              | [![hyperliquid](https://github.com/user-attachments/assets/550769b3-d270-461e-9e02-8e8b8c0210b8)](https://app.hyperliquid.xyz/)              | hyperliquid | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api)            |
| [Kalshi](https://kalshi.com)                             | [![kalshi](https://github.com/user-attachments/assets/74fc2acb-58d0-4db0-b316-3124e7dc24db)](https://kalshi.com)                             | kalshi      | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://trading-api.readme.io/reference/getting-started)                       |
| [Limitless](https://limitless.exchange)                  | [![limitless](https://github.com/user-attachments/assets/bb10c8b4-7b97-49f5-927c-057709dbaf7e)](https://limitless.exchange)                  | limitless   | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.limitless.exchange)                                               |
| [Myriad](https://myriad.markets)                         | [![myriad](https://github.com/user-attachments/assets/a393c885-99e8-4943-897d-ebc0555c3773)](https://myriad.markets)                         | myriad      | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [*](https://docs.myriad.markets)                                                   |
| [Opinion](https://opinion.trade)                         | [![opinion](https://github.com/user-attachments/assets/9905d9d4-3eb3-48d2-bdb3-551a9ddc7559)](https://opinion.trade)                         | opinion     | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.opinion.trade)                                                    |
| [Polymarket](https://polymarket.com)                     | [![polymarket](https://github.com/user-attachments/assets/89e1a2c4-a682-44e7-ad50-9fb15b534437)](https://polymarket.com)                     | polymarket  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.polymarket.com)                                                   |
| [predict.fun](https://predict.fun)                       | [![predictfun](https://github.com/user-attachments/assets/9fb5dccf-faa3-4b5a-b144-81d6994bc598)](https://predict.fun)                        | predictfun  | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.predict.fun)                                                      |
| [SX Bet](https://sx.bet)                                 | [![sxbet](https://github.com/user-attachments/assets/6d1d1e37-2b9c-4011-93c6-c9c25cd2c2f7)](https://sx.bet)                                  | sxbet       | [dsh-invest-provider-ccxt](./integrations/dsh-invest-provider-ccxt) | [1](https://docs.sx.bet)                                                           |
<!--- end prediction list -->

## 精选应用案例

请先安装 dsh-invest-workbench。以下两个应用独立发布，可按需添加到同一份 DSH 配置。桌面端在「插件」页输入应用包名，Web 版可使用下方命令。安装后重启 DSH 并刷新页面。

### 产业链

[产业链](./apps/dsh-invest-app-industry-chain) 把半导体、人形机器人、动力电池、光伏和输配电画成可交互的三维工艺图。点选产品，就能沿连线查看上游投入、下游用途和相关上市公司。

```sh
dsh plugin --profile web add dsh-invest-app-industry-chain
```

![半导体总览与晶圆制造环节的全球公司行情](./assets/readme/chain-semiconductor.png)

<table align="center">
  <tr>
    <td align="center"><img src="./assets/readme/chain-exploded.png" width="450" alt="人形机器人爆炸图与关节零件"></td>
    <td align="center"><img src="./assets/readme/chain-package.png" width="450" alt="芯片封装爆炸图中的 GPU、HBM 和硅中介层"></td>
  </tr>
</table>

- 在七张半导体分图中**追踪一颗芯片**。从 HBM 追到 DRAM、硅通孔和堆叠工序，再切到封装图查看它如何与 GPU 合封。
- 拖动滑杆**拆装人形机器人**，选中减速器、丝杠或传感器可查看相关企业。
- 在「发现」中**按市场和产品筛选标的**，查看主营、公告与报价。工艺连线仅表示投入产出方向，企业间的供货关系需另查披露。

### 世界

[世界](./apps/dsh-invest-app-world) 把世界银行发展指标铺到可旋转的地球上。选择人均 GDP 等指标，就能比较各国水平和年度变化，也可以切换到全球股指和汇率。

```sh
dsh plugin --profile web add dsh-invest-app-world
```

![三维地球按人均 GDP 着色，标注国家、数值与年份](./assets/readme/world.png)

<table align="center">
  <tr>
    <td align="center"><img src="./assets/readme/world-table.png" width="300" alt="悬停数据表中的美国，地球同步定位"></td>
    <td align="center"><img src="./assets/readme/world-country.png" width="300" alt="国家档案中的世界排名和年度趋势"></td>
  </tr>
</table>

- 从十个议题、七十个精选指标中选择，或**搜索世界银行发展指标目录**。悬停表格中的一行，地球会定位到对应国家。
- 在档案里查看十二项发展指标和年度趋势，最多可**并排比较三个国家**。不同国家的最新数据可能来自不同年份。
- 在对话中指定国家、指标和年份，或从当前视图**生成 AI 研究提示**。用 `world.focus` 定位国家，传 `compare` 对比多个国家。

## 开发投资插件

想给 DeepSeek Harness 加一个投资看板，或接入自己的金融数据？在自己的项目里安装 [dsh-invest 编程技能](https://github.com/LinXueyuanStdio/dsh-invest-skills)，就能拿到模板、构建脚本和测试，无需 Fork 或克隆工作台。

| 想做什么 | 技能自带的模板 | 运行后能看到什么 | 参考实现 |
| --- | --- | --- | --- |
| 自定义投资应用 | [`app`](https://github.com/LinXueyuanStdio/dsh-invest-skills/tree/main/skills/writing-dsh-invest-app/templates/app) | 「市场情绪」页展示 Alternative.me 加密恐慌贪婪指数和历史走势 | [世界](./apps/dsh-invest-app-world) · [产业链](./apps/dsh-invest-app-industry-chain) |
| 接入行情数据源 | [`provider`](https://github.com/LinXueyuanStdio/dsh-invest-skills/tree/main/skills/writing-dsh-invest-provider/templates/provider) | 搜索虚构标的 `DEMO:SAMPLE`，查看离线报价和日 K 线 | [腾讯行情](./integrations/dsh-invest-provider-tencent-finance) |
| 提供金融数据集 | [`dataset`](https://github.com/LinXueyuanStdio/dsh-invest-skills/tree/main/skills/writing-dsh-invest-provider/templates/dataset) | 读取 `macro:sample` 的离线月度数据，调整返回条数 | [World Bank](./integrations/dsh-invest-provider-worldbank) |

开发应用选第一条，接入行情源或数据集选第二条。

```sh
npx skills add LinXueyuanStdio/dsh-invest-skills --skill writing-dsh-invest-app
npx skills add LinXueyuanStdio/dsh-invest-skills --skill writing-dsh-invest-provider
```

可以直接让编程助手创建 sentiment 应用，也可以手动运行以下命令。这里使用 Node.js 24 和 pnpm 11.8.0，假设技能装在 `.agents/skills`，DSH 的 `web` 配置中已[安装工作台](#安装投资工作台)。

```sh
node .agents/skills/writing-dsh-invest-app/scripts/create.mjs app sentiment
cd dsh-invest-app-sentiment
pnpm install
pnpm run check:all
dsh plugin --profile web add .
```

重启 DSH，刷新浏览器，打开「投资 → 市场情绪」，切换 7、30、90 日查看走势。读取指数需要联网。生成的插件默认是私有包，需单独加载。另见[三个模板的完整教程](https://docs.dsh-invest.com/starters)。

在主仓库内贡献代码时，可继续用[工作区模板命令](./templates/README.md)。

只想加一张首页卡片、一个标的详情页签或一个 AI 动作？先[选择扩展点](https://docs.dsh-invest.com/extend)，再参考[东财卡片](./integrations/dsh-invest-provider-eastmoney/src/client/cards)、[详情页签](https://github.com/LinXueyuanStdio/dsh-invest-skills/blob/main/skills/writing-dsh-invest-provider/references/03-provide-ui/instrument-detail.md)或[动作注册指南](https://github.com/LinXueyuanStdio/dsh-invest-skills/blob/main/skills/writing-dsh-invest-provider/references/06-actions.md)。

### AI 编程技能

推荐用 [dsh-invest Agent Skills](https://github.com/LinXueyuanStdio/dsh-invest-skills) 开发插件。页面和看板用 `writing-dsh-invest-app`，行情源和数据集用 `writing-dsh-invest-provider`。用编程助手打开自己的项目，复制下面任一段提示词即可开始。

如果 DSH 的技能目录里有 `dsh-invest-development`，可以先让模型加载它。模型会先检查已有技能，缺少时尝试用 npx 安装到当前项目，读完技能说明再开发。

**[开发投资应用](https://github.com/LinXueyuanStdio/dsh-invest-skills/blob/main/skills/writing-dsh-invest-app/SKILL.md)**

> 用 writing-dsh-invest-app 在当前项目创建 sentiment 应用，已有就直接扩展。用市场情绪模板展示 Alternative.me 恐慌贪婪指数，复用已有订阅显示今日与前一天的差值。缺少前一天的数据时显示「暂无对比」。补齐中英文，运行相关测试，告诉我如何在工作台打开页面。

**[接入金融数据源](https://github.com/LinXueyuanStdio/dsh-invest-skills/blob/main/skills/writing-dsh-invest-provider/SKILL.md)**

> 用 writing-dsh-invest-provider 从行情模板创建 demo 插件。在 SAMPLE 之外再加一个走势不同的虚构标的。用离线测试验证两个标的都能搜到，报价和日 K 线各自正确。告诉我如何在工作台验证，以及换成真实接口前需要核对哪些授权、限流和时间单位。

**[扩展金融数据集](https://github.com/LinXueyuanStdio/dsh-invest-skills/blob/main/skills/writing-dsh-invest-provider/references/02-provide-data/datasets.md)**

> 用 writing-dsh-invest-provider 从数据集模板创建 macro，给 macro:sample 增加可选的截止月份。指定月份时，返回截至该月的最近几条记录。省略时保留默认行为。测试无效月份和空区间，给我一个能在本机验证的查询示例。

## 🏗️ 核心与插件架构

<p align="center">
  <a href="./assets/readme/layers.svg">
    <img src="./assets/readme/layers.svg" width="100%"
         alt="DSH 提供界面、会话和工具接口。dsh-invest 浏览器端管理工作台和场景订阅，宿主端负责选源、回测和交易。页面、Pine 引擎和数据源作为平级插件接入核心。">
  </a>
</p>

[`dsh-invest-workbench`](./apps/dsh-invest-workbench) 将[核心](./packages/dsh-invest)与页面、[Pine 引擎](./packages/dsh-invest-pine)、指标库、自动化任务和内置数据源一起安装。单独安装的[世界](./apps/dsh-invest-app-world)和[产业链](./apps/dsh-invest-app-industry-chain)与内置的行情、自选页一样，都通过 `ctx.invest.nav.register` 加入工作台。

以行情页为例，浏览器订阅场景，宿主选择数据源。[供应商插件](./integrations)负责对接各家的行情和交易接口。DSH 对话通过核心注册的 `invest_action` 调用动作，[CLI](./apps/dsh-invest-cli) 和 [MCP 服务](./apps/dsh-invest-mcp) 也能调用同一批宿主动作。

- **策略与执行器分开**：同一份策略跑回测、模拟盘、实盘，策略不知道自己在哪种执行里。
- **文件是权威**：图表、自选、策略都是普通文件，备份与迁移就是拷文件。
- **实盘多一个「结果未知」**：把未知当一等状态，持续对账，发单前先落盘。

## 🗂️ 你的数据在哪

策略、图表、自选、账户都是普通文件，备份和迁移就是拷文件；行情缓存和日志可以随手删。窗口布局这类本机偏好存在浏览器里，丢了只回默认。

**跟着项目走的，在工作区的 `.dsh/invest/`：**

```text
<你的项目>/                       ← 工作区（DSH 里的一个 Workspace）
└─ .dsh/                          ← DSH 的工作区目录：宿主也用它（skills/ 等）
   ├─ skills/                     ← 项目级技能（宿主读，本插件不写）
   └─ invest/                     ← ★ 本插件的工作区数据目录，跟着项目走
      ├─ settings.json            ← 只有代理设置（其余设置在全机的 settings.json）
      ├─ strategies.json          ← 策略索引
      ├─ strategies/<slug>/       ← 一条策略一个目录
      │  ├─ strategy.md           ← 人读的策略说明
      │  ├─ signal.pine           ← 信号脚本（Pine）
      │  └─ signal.json           ← 信号脚本配置
      ├─ executor-sessions/       ← 一次 Executor Session 一个目录
      │  └─ <id>/
      │     ├─ session.sqlite     ← 事件 / 检查点 / 标题 / 脚本（权威）
      │     ├─ session.lock       ← 单写者锁
      │     └─ session.sqlite-wal / -shm  ← SQLite 的临时旁车
      ├─ charts/                  ← 图库
      │  ├─ index.json            ← 每个对话开着哪些 tab、当前是哪张
      │  ├─ .trash/               ← 删除或覆盖前的旧图（可随手删）
      │  └─ <slug>/chart.json     ← 图文档（旁边是 chart.json.bak）
      ├─ watchlist.json           ← 这个工作区的自选（旁边是 .bak）
      ├─ watchlist-ai.sqlite      ← 这个工作区的 AI 列取值与运行记录（快照，坏了重建）
      ├─ indicators.sqlite        ← 指标库（官方源与「我的指标」）
      ├─ detail-chart.sqlite      ← 标的详情页的看盘状态
      ├─ backtest/                ← 回测：一次一个目录（spec.json、request.json、data/、result.json）
      ├─ backtest.sqlite          ← 回测运行索引
      ├─ screenshots/             ← 截图（可随手删）
      └─ client.log               ← 客户端诊断（旁边是 client.log.1）
```

回测的输入与结果在 `.dsh/invest/backtest/<name>/`（`spec.json`、`data/`、`result.json`），
和它同一个工作区，跟着项目走。

**一次 Executor Session 的状态跟着 Executor Session 走。** 事件、检查点、标题与会话脚本都在
`executor-sessions/<id>/session.sqlite`；订单状态、风控与审批也都是这个库里的事件。
纸面账户跟着 Executor Session 走：一个 Executor Session 一个纸面账户（创建时生成），
现金/持仓随它的检查点保存，互不继承。页面上的 `transaction.csv` / `position.csv`
是按需导出的视图，不再落盘。

**跨工作区共用的在 home 下：**

```text
~/.dsh/                           ← DSH 的家（$DSH_HOME 可改；宿主所有）
├─ sessions/                      ← 会话记录
├─ profiles/                      ← 已装的 profile
├─ skills/                        ← 全局技能
├─ storages/                      ← 宿主的 storage domain（核心不用；自动化任务的计划与运行记录用）
├─ cache/                         ← 宿主缓存
└─ invest/                        ← ★ 本插件的全局数据
   ├─ settings.json               ← 全机设置：数据源 / 回放 / 交易所连接（代理在工作区那份）
   ├─ accounts.json               ← 账户配置（不存密钥）
   ├─ watchlist.json              ← 全局自选（旁边是 .bak）
   ├─ onboarding.json             ← 引导状态
   ├─ profile.json                ← 投资画像
   ├─ selection.sqlite            ← 场景选源样本与 pin
   ├─ outbox.sqlite               ← 消息中心
   ├─ indicators.sqlite           ← 指标库（全局那份）
   ├─ watchlist-ai.sqlite         ← 全局自选的 AI 列取值与运行记录
   ├─ home/
   │  └─ home.sqlite              ← 首页卡片布局（发现页 / 热榜各一面）
   ├─ live/
   │  └─ session.sqlite           ← 全局实盘会话（旁边是 session.lock 与 -wal / -shm）
   ├─ hosts/
   │  └─ <pid>.json               ← CLI 端点记录（含本机 token，0600）
   ├─ cache/                      ← 行情与目录的派生缓存（可随手删，上游重拉）
   │  ├─ bars.sqlite              ← K 线落盘缓存
   │  ├─ datasets.sqlite          ← dataset 末帧快照
   │  ├─ catalog.sqlite           ← 标的目录
   │  ├─ catalog-archive.sqlite   ← 标的目录归档
   │  └─ …                        ← 各数据源自己的派生缓存
   ├─ lake/                       ← ★ 行情湖：跨项目共享
   │  ├─ _state/invest.sqlite     ← 下载意图 / 结算 / 水位 / 尝试日志（权威）
   │  ├─ _cache/lake.sqlite       ← 查询热缓存与标的名录（可重建）
   │  ├─ _meta/                   ← 预留目录
   │  └─ <venue>/<marketType>/
   │     ├─ calendar.csv
   │     ├─ missing_data_checks.csv
   │     └─ <symbol>/
   │        ├─ instrument.json
   │        └─ <kind>/<tf>/
   │           ├─ tail.jsonl      ← 热尾
   │           └─ part-*.parquet  ← 压实后的行情段
   └─ logs/                       ← ★ 诊断日志（可删；各 8 MiB 轮转）
      ├─ host-<pid>.jsonl         ← 进程日志（脱敏）
      └─ telemetry-<pid>.jsonl    ← 结构化事件（默认只落本地）
```

**两个命名空间的分工：**

- **`.dsh/` 是宿主的**：家目录里的 `sessions/`、`profiles/` 都归 DSH。本仓库的开发技能放在 [`.agents/skills/`](.agents/skills/)。
  我们只占工作区的 `.dsh/invest/` 这一层 —— 同一个目录，各写各的。
- **`.dsh/invest/` 是本插件的**：工作区一份、home 一份（`$DSH_HOME/invest/`，默认 `~/.dsh/invest/`），
  名字一致。工作区那份跟着项目走（删项目 = 删工作区的数据，拷走 = 迁移）；home 那份放全机共用的东西
  （账户、设置、全局自选、实盘会话、行情湖、缓存与日志）。既然它就在 `.dsh/` 里，删掉整个 `.dsh/`
  会连工作区那份投资数据一起删掉；全机的数据在 home，不受影响。
- **行情湖只有全机一份**：默认 `$DSH_HOME/invest/lake/`，不随工作区切换 —— 同一个标的在哪个项目里看
  都是同一份。

**三条落盘纪律：**

- **原子写**：写到一半断电不会留下半份文件；主文件坏了**不会被覆盖**，会先回退到 `.bak`，等你修好。
  `chart.json` 与 `watchlist.json` 有备份链；`settings.json` 坏掉直接回默认值。
  全局和工作区自选首次读取有效的 v2 文件时，会先在同目录备份为 `watchlist.json.v2.bak`，
  再自动升级到 v3。日常保存会保留这份迁移备份。
- **密钥只存在 DSH 官方凭据域**（默认 `~/.dsh/.credentials.yaml`，`0600`；接口**永远不返回**它）。
  provider 在创建连接/账户时把值写入自己的凭据存储，启动环境与 `.env` 只作默认值；UI 的「提供商配置」页
  可以覆盖环境变量，agent 也能通过 `settings.configure_provider` 改。备份工作区不会带走密钥 —— 它本来就不在工作区里。
- 这些接口只对**本机**开放，非本机一律 `403`。

## 🩺 诊断与遥测

出问题先看「我的 → 诊断」，或读本机的遥测接口：最近的日志、事件与计数都在那里。日志会脱敏，请求体、响应体、凭据值永不记录；默认只落本地，要出站得显式开 OTLP。交易事实只写执行会话自己的日志，不混进诊断。


调试：`GET /dsh-invest/telemetry`（最近日志/事件与计数）和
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
  交易事实仍只在执行会话自己的 `session.sqlite` 里。

## ❓ 常见问题

<details>
<summary>1. 它和别的看盘软件有什么不一样？</summary>
它装在 DSH 里，agent 就在同一个界面里：它看见的是你看见的，
它点的是你能点的，你们改的是同一份工作区文件。它也不是一个封闭的 App：核心是微内核，
数据源、交易所、指标引擎、回测引擎、自选视图与页面都是插件 —— 你可以只装 A 股，也可以把
自己的数据源和界面塞进来。
</details>

<details>
<summary>2. 不用模型能用吗？</summary>
能。建账户、建策略、画图、下单都是普通界面操作；只有「一句话选股」和「一句话自动交易」走模型。
</details>

<details>
<summary>3. 我的钱会被动吗？</summary>
模拟盘不要账户，起始资金是虚拟的，不出现在账户页。实盘要你自己连交易所 Key；开逐单确认后，每笔单都要你点批准，再叠上单笔、单日、白名单的硬上限。
</details>

<details>
<summary>4. 密钥存在哪？</summary>
DSH 官方凭据域（默认 `~/.dsh/.credentials.yaml`，权限 `0600`），接口永远不返回它。它仍是本地文件，能读你用户目录的人就能读它。
</details>

<details>
<summary>5. 数据会丢吗？能迁移吗？</summary>
不会因为一次失败的写入坏掉：落盘是原子的，主文件读不出来会回退到上一份备份，而不是覆盖它。迁移要把工作区的 `.dsh/invest/` 和 home 的 `$DSH_HOME/invest/` 一起拷走；密钥不在这两处。
</details>

<details>
<summary>6. 支持哪些市场？</summary>
A 股、港股、美股、加密、期货、宏观与预测市场都有现成数据源，完整清单见上面的数据源表。核心是微内核，加一个市场就是加一个 provider 包。
</details>

<details>
<summary>7. 手机上能用吗？</summary>
能。面板本身是响应式的：窄到手机宽度时导航落到底部、分类条横滑、页面整页左右滑，
详情与设置走页面栈，返回手势和浏览器返回都回到上一页。桌面布局不会被压扁成手机版 ——
桌面和手机是同一份组件，按容器宽度切换。
</details>

## 🛠️ 开发

开发自己的插件可直接从[三个模板](#开发投资插件)开始。以下命令用于维护工作台本身。

```bash
pnpm install
pnpm run build:all      # 全部包 + 五条预构建自检
pnpm run check:all      # build:all → 核心 check:all → 各子包
pnpm run dev:watch      # 监听两半，并说明「该重启 dsh」还是「刷新页面」
pnpm run dev:web        # 重启 dsh web（先杀旧实例），打印带 token 的 URL
pnpm run dev:register   # 把 packages/dsh-invest 注册进 profile（不是仓库根）
pnpm run e2e            # Playwright 端到端
```

公开文档在 [`apps/docs`](./apps/docs)（线上 [docs.dsh-invest.com](https://docs.dsh-invest.com)）：
用户向的图表 / 自选 / 交易 / 数据源，加上从代码生成的 venue、动作、HTTP 路由与配置字段清单。
命令行在 [`apps/dsh-invest-cli`](./apps/dsh-invest-cli)：`dsh-invest list` 看这台机器现在能做什么。
Claude Code 和 Codex 可通过 [`dsh-invest-mcp`](./apps/dsh-invest-mcp) 连接正在运行的工作台。默认开放数据查询，其他宿主动作按名称授权。


## 🤝 参与贡献

- 行为不对、或者想要的新能力：[开一个 issue](https://github.com/LinXueyuanStdio/dsh-invest/issues/new/choose)，缺陷与功能各有一份模板。
- 想改代码：先读 [CONTRIBUTING.md](./CONTRIBUTING.md)（环境、改完跑什么、会咬人的坑），再读 [AGENTS.md](./AGENTS.md)。
- 安全漏洞请走[私密报告](https://github.com/LinXueyuanStdio/dsh-invest/security/advisories/new)，不要开公开 issue。

## 🙏 致谢

- 图表与指标：`@luxalgo/vela`（Apache-2.0）与 `PineTS`（打包在 `dsh-invest-pine` 里）。
- 自选主表：Glide Data Grid（MIT，构建时打进产物，运行时不走 CDN）。
- 行情缓存：`hyparquet`。
- 界面原语：DSH 宿主的按钮、菜单、弹窗、开关与主题令牌。

## 更新日志
见 [CHANGELOG.md](./packages/dsh-invest/CHANGELOG.md)。

## ⚖️ 许可证

仓库根 `LICENSE` 是 MIT；`NOTICE` 列了 AGPL 与第三方声明的例外。

核心 `dsh-invest` 是 MIT（自由使用，注明出处即可），`dsh-invest-pine` 是 AGPL-3.0-only —— 两个包**分开分发**，许可证不同。

- **MIT 核心从不打包 AGPL 代码。** 核心产物 = MIT 源码 + Apache-2.0 的 `@luxalgo/vela` + 它的 MIT 依赖；
  逐项声明见 [`THIRD-PARTY-NOTICES.md`](./packages/dsh-invest/THIRD-PARTY-NOTICES.md)。
- **AGPL 只随 pine 走。** `dsh-invest-pine` 打包了同样 AGPL 的 `pinets` 与 `@luxalgo/vela-pinets`；
  逐项声明见 [`THIRD-PARTY-NOTICES.md`](./packages/dsh-invest-pine/THIRD-PARTY-NOTICES.md)。

作者：[LinXueyuanStdio](https://linxueyuan.online)

## 免责声明

本项目仅提供数据获取工具，不构成任何投资建议。股市有风险，投资需谨慎。

隐私与遥测说明见 [隐私](https://docs.dsh-invest.com/privacy)，数据源条款与地区限制见 [数据源与合规](https://docs.dsh-invest.com/compliance)。

<p align="center">
  <a href="https://github.com/LinXueyuanStdio/dsh-invest"><strong>⭐ 如果它对你的看盘或交易流程有用，点个 star 是最好的鼓励。</strong></a>
</p>
