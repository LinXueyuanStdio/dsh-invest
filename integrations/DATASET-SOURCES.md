# Dataset 来源与交付材料核对

[主审查报告](DATASET-AUDIT.md) · [逐接口清单](dataset-audit.csv) · [D1 验收口径](../.agents/skills/writing-dsh-invest-provider/references/10-checklists/06-dataset-and-config.md)

范围以 `ff4541880` 的 51 个 provider、561 个 dataset 为准，包含默认关闭的 Yahoo RSS。以下只记录仓内可追溯的说法与本地检查结果。没有使用真实凭据、请求上游或确认当期条款。**D1 全部保留「未验证」**，不据此推定当前授权有效、配额可用或所有端点均已覆盖。

## 最先补什么

1. **来源和权限**。郑商所的声明明确写明许可未核实，DEX Screener 的声明将所用入口标为非官方。东财的财经日历、同花顺的免 Key 数据和 Yahoo 的可选 RSS 需分开核对来源。请先留存具体入口、使用场景、署名、缓存、展示或再分发的依据。软件许可和第三方库许可不能回答数据许可问题。
2. **时间和配额**。为每个接口组记录统计期、发布时区与延迟、修订、额度单位、窗口、共享范围、重置时间及所用档位。下表的额度数字只复述包内记录，核实时需区分上游政策、套餐示例、历史实测和插件本地保护。未给出公开数值的接口继续采用有依据的保守策略。
3. **可用示例和测试**。逐项补最小读取示例、预期字段与单位、空值和分页上界，核对正常、合法空值、畸形载荷的定向用例。检查入口只证明可找到测试，行为以测试结果为准。
4. **图标来源**。每包需留存自绘说明或可使用的品牌素材出处。图标渲染成功不能证明品牌素材的使用权限。

## 本地核对结果

| 检查 | 结果 | 仍需复核 |
|---|---|---|
| 打包预览 | 51/51 的 `pnpm pack --dry-run --json` 都含 `icon.svg`、README、第三方声明、LICENSE、CHANGELOG、双语 locale、Cordis 清单和 host 入口 | 未安装到真实 profile，也未检查已发布版本 |
| 图标 | 51/51 顶层 `icon` 与 `files` 均指向包根 `icon.svg`。SVG 均可解析，viewBox 为正方形，未检出脚本、事件属性和外部 href | 本地深浅背景 16、32、128 px 预览均有可见主体。16 px 下 CFTC 环形文字、SGE 细线与 42.space 笔画辨认较难，优先在插件页实测 |
| README | 基线 34 包列全完整 ID，17 包未列全，其中 7 包没有完整 ID。159/561 个 ID 直接出现 | 简写、统一前缀说明、参数工厂和外部索引可能已说明用途。优先补可检索的索引和真实读取示例 |
| 测试入口 | 基线 51/51 的 `scripts.test` 为 `vitest run`，共 452 个 `tests/**/*.spec.*` 文件 | 数量含其他切面。未批量运行这些包的全部用例，不据此给 D1 或 D9 打通过 |

### 基线之后的修订

[中国货币网](dsh-invest-provider-chinamoney/README.md)已按三个接口修正说明，标出中间价的场景入口，澄清 CSV 排序与本地缓存间隔。[Polymarket](dsh-invest-provider-polymarket/README.md)已移除未随仓库提供的架构文档链接，补充 `polymarket:predictions` 和场景用法。提交 `a3ea71af9` 的 41 项定向用例通过，另以替身验证活跃市场首屏数据的排序参数、去重、空结果及畸形响应。两包的安装与真实请求步骤尚未实测。

提交 `a9d5347c0` 后，[TuShare](dsh-invest-provider-tushare/README.md) 和 [Infoway](dsh-invest-provider-infoway/README.md) 已分别列出 23/23 和 1/1 个完整 ID。下表保留基线计数，方便与其他同期修改区分。

## 分包证据与待办

包名链接到 README，声明链接到该包的第三方声明。**ID** 为基线 README 精确出现的完整 ID 数 / 注册数，按独立名称匹配，避免把短 ID 当成长 ID 的前缀。**测试** 为基线文件数，链接到用例目录。引用位置随其他改动可能移动，按基线取证时可用 `git show ff4541880:integrations/dsh-invest-provider-<slug>/README.md`。

| 包 | ID | 测试 | 包内来源、时间或配额线索 | 逐包待核实与修订 |
|---|---:|---:|---|---|
| [alternative-me](dsh-invest-provider-alternative-me/README.md#L19) | 1/1 | [2](dsh-invest-provider-alternative-me/tests) | Alternative.me 匿名情绪指数，UTC 日序列 · [声明](dsh-invest-provider-alternative-me/THIRD-PARTY-NOTICES.md#L26) | 匿名额度未量化，核对每日出值时点、署名与转载范围 |
| [baostock](dsh-invest-provider-baostock/README.md#L59) | 1/26 | [4](dsh-invest-provider-baostock/tests) | BaoStock 盘后更新，匿名 TCP，文档链接同出口并发和日量规则 · [声明](dsh-invest-provider-baostock/THIRD-PARTY-NOTICES.md#L4) | 记录并发数、每日上限与计量口径，区分客户端许可证和数据许可 |
| [binance](dsh-invest-provider-binance/README.md#L49) | 0/6 | [41](dsh-invest-provider-binance/tests) | 币安公开行情、合约资金费率和标记价 · [声明](dsh-invest-provider-binance/THIRD-PARTY-NOTICES.md#L8) | 分别核对公开、结算与测试环境的端点权重、快照时效及使用范围 |
| [bis](dsh-invest-provider-bis/README.md#L17) | 4/4 | [2](dsh-invest-provider-bis/tests) | BIS 政策利率日频、实际有效汇率月频，房价与信贷缺口季频 · [声明](dsh-invest-provider-bis/THIRD-PARTY-NOTICES.md#L26) | 分序列记录发布滞后、修订和下载配额，补使用依据 |
| [blockchain-com](dsh-invest-provider-blockchain-com/README.md#L125) | 2/2 | [2](dsh-invest-provider-blockchain-com/tests) | Blockchain.com 匿名统计与图表，文档只见响应缓存头 · [声明](dsh-invest-provider-blockchain-com/THIRD-PARTY-NOTICES.md#L27) | 确认两端点更新时间、共享额度和可展示字段，不能用缓存时长代替配额 |
| [cboe](dsh-invest-provider-cboe/README.md#L116) | 1/1 | [8](dsh-invest-provider-cboe/tests) | Cboe 三份指数日收盘文件，日期可能不同 · [声明](dsh-invest-provider-cboe/THIRD-PARTY-NOTICES.md#L25) | 核实收市文件上线时间、批量获取限制和延迟展示范围 |
| [cffex](dsh-invest-provider-cffex/README.md#L27) | 3/3 | [3](dsh-invest-provider-cffex/tests) | 中金所每日 CSV，仅列通用版权声明 · [声明](dsh-invest-provider-cffex/THIRD-PARTY-NOTICES.md#L21) | 补收市后发布时间、历史取用范围与下载频控 |
| [cftc](dsh-invest-provider-cftc/README.md#L90) | 1/1 | [2](dsh-invest-provider-cftc/tests) | CFTC 持仓报告通常周二为报告日、周五发布，匿名 Socrata · [声明](dsh-invest-provider-cftc/THIRD-PARTY-NOTICES.md#L26) | 核对节假日调整、共享匿名配额与引用条件 |
| [chinabond](dsh-invest-provider-chinabond/README.md#L25) | 1/1 | [3](dsh-invest-provider-chinabond/tests) | 中债官方历史查询表，日频，免登录，列通用版权说明 · [声明](dsh-invest-provider-chinabond/THIRD-PARTY-NOTICES.md#L22) | 核实自动查询及缓存范围、发布时间和频控，记录无交易日历时的空值 |
| [chinamoney](dsh-invest-provider-chinamoney/README.md#L44) | 3/3 | [5](dsh-invest-provider-chinamoney/tests) | 中国货币网免登录日度文件 · [声明](dsh-invest-provider-chinamoney/THIRD-PARTY-NOTICES.md#L22) | 核对三份数据各自发布时间、转载与下载限制，接口计数已修正 |
| [cnindex](dsh-invest-provider-cnindex/README.md#L17) | 3/3 | [2](dsh-invest-provider-cnindex/tests) | 中证与国证成分、权重及估值快照 · [声明](dsh-invest-provider-cnindex/THIRD-PARTY-NOTICES.md#L7) | 按发布方分别核实调样、估值日期、文件权限及下载频次 |
| [cninfo](dsh-invest-provider-cninfo/README.md#L55) | 0/1 | [4](dsh-invest-provider-cninfo/tests) | 巨潮公告检索，依赖代码映射和公告时间 · [声明](dsh-invest-provider-cninfo/THIRD-PARTY-NOTICES.md#L27) | 明确映射与搜索各自额度、公告延迟、标题与附件链接的展示边界 |
| [coindesk](dsh-invest-provider-coindesk/README.md#L134) | 1/1 | [5](dsh-invest-provider-coindesk/tests) | CoinDesk 公共 RSS，发布时间随文章，更新节奏由上游控制 · [声明](dsh-invest-provider-coindesk/THIRD-PARTY-NOTICES.md#L22) | 核实拉取间隔、摘要使用和原文链接保留要求 |
| [coingecko](dsh-invest-provider-coingecko/README.md#L96) | 1/2 | [9](dsh-invest-provider-coingecko/tests) | CoinGecko 公共入口按 IP，另有 Demo Key · [声明](dsh-invest-provider-coingecko/THIRD-PARTY-NOTICES.md#L20) | 分别核实匿名与 Key 的额度、数据延迟和署名，补 global-stats |
| [coinglass](dsh-invest-provider-coinglass/README.md#L39) | 19/19 | [8](dsh-invest-provider-coinglass/tests) | CoinGlass 账号分档，文档记录 30 次/分的套餐示例与署名要求 · [声明](dsh-invest-provider-coinglass/THIRD-PARTY-NOTICES.md#L20) | 按账号核实各端点粒度、许可及共享范围，确认所有接口与分页消耗均纳入同一额度 |
| [czce](dsh-invest-provider-czce/README.md#L27) | 3/3 | [3](dsh-invest-provider-czce/tests) | 郑商所每日文本，声明明确写许可未核实 · [声明](dsh-invest-provider-czce/THIRD-PARTY-NOTICES.md#L21) | 优先确认访问和存储条款，再记录文件上线时点与下载频率 |
| [defillama](dsh-invest-provider-defillama/README.md#L126) | 3/3 | [2](dsh-invest-provider-defillama/tests) | DeFiLlama 三个接口共享匿名额度，文档提示署名 · [声明](dsh-invest-provider-defillama/THIRD-PARTY-NOTICES.md#L29) | 确认逐接口更新节奏、可用请求量和展示范围 |
| [dexscreener](dsh-invest-provider-dexscreener/README.md#L26) | 1/1 | [2](dsh-invest-provider-dexscreener/tests) | DEX Screener 既有匿名入口，声明标为非官方且无配额说明 · [声明](dsh-invest-provider-dexscreener/THIRD-PARTY-NOTICES.md#L24) | 先核对入口支持状态与许可，再补快照时效和 IP 配额 |
| [eastmoney](dsh-invest-provider-eastmoney/README.md#L146) | 2/54 | [30](dsh-invest-provider-eastmoney/tests) | 东财按主机采用实测限速，财经日历另有第三方来源 · [声明](dsh-invest-provider-eastmoney/THIRD-PARTY-NOTICES.md#L11) | 分开登记不同主机与第三方日历的权限、发布时间及配额，标明转载来源 |
| [ecb](dsh-invest-provider-ecb/README.md#L18) | 3/3 | [5](dsh-invest-provider-ecb/tests) | ECB 收益率日频、政策利率随变动、HICP 月频，匿名 · [声明](dsh-invest-provider-ecb/THIRD-PARTY-NOTICES.md#L26) | 分序列补公布时区、修订规则、使用条件和下载额度 |
| [federal-reserve](dsh-invest-provider-federal-reserve/README.md#L85) | 2/2 | [3](dsh-invest-provider-federal-reserve/tests) | 美联储 H.15 工作日下午发布，纽约联储按生效日给数 · [声明](dsh-invest-provider-federal-reserve/THIRD-PARTY-NOTICES.md#L20) | 分站点确认修订时点、引用条件和请求限制 |
| [finnhub](dsh-invest-provider-finnhub/README.md#L26) | 4/107 | [30](dsh-invest-provider-finnhub/tests) | Finnhub 账号分档，文档列 60、150、300 次/分 · [声明](dsh-invest-provider-finnhub/THIRD-PARTY-NOTICES.md#L7) | 核对档位、单端点权限和时效，补可按 ID 检索的 107 项索引 |
| [fmp](dsh-invest-provider-fmp/README.md#L113) | 0/3 | [19](dsh-invest-provider-fmp/tests) | FMP 需 Key，文档记录免费档 250 请求/天 · [声明](dsh-invest-provider-fmp/THIRD-PARTY-NOTICES.md#L21) | 复核每日重置时区、分时限制和套餐展示权，分开列三项 dataset |
| [forex-factory](dsh-invest-provider-forex-factory/README.md#L18) | 1/1 | [3](dsh-invest-provider-forex-factory/tests) | Forex Factory 本周经济日历，重复下载可遇 429 · [声明](dsh-invest-provider-forex-factory/THIRD-PARTY-NOTICES.md#L25) | 区分事件时点与日历更新，确认重取间隔和展示条件 |
| [fortytwo](dsh-invest-provider-fortytwo/README.md#L13) | 0/1 | [10](dsh-invest-provider-fortytwo/tests) | 42.space 公开只读 REST，声明记录 Alpha 状态 · [声明](dsh-invest-provider-fortytwo/THIRD-PARTY-NOTICES.md#L13) | 补 predictions 的调用示例、可读范围、快照时效和分页计费 |
| [gfex](dsh-invest-provider-gfex/README.md#L26) | 2/2 | [3](dsh-invest-provider-gfex/tests) | 广期所官网日行情 POST，仅列通用版权说明 · [声明](dsh-invest-provider-gfex/THIRD-PARTY-NOTICES.md#L20) | 核实期货及期权各自上线时点、回溯请求频次与数据使用条件 |
| [hkex](dsh-invest-provider-hkex/README.md#L28) | 2/2 | [4](dsh-invest-provider-hkex/tests) | 港交所收市后每日统计文件，南北向分别取数 · [声明](dsh-invest-provider-hkex/THIRD-PARTY-NOTICES.md#L22) | 确认通道缺报与延迟、单日下载限次和对外展示范围 |
| [ine](dsh-invest-provider-ine/README.md#L27) | 3/3 | [3](dsh-invest-provider-ine/tests) | 上期能源日度 JSON，单独主机 · [声明](dsh-invest-provider-ine/THIRD-PARTY-NOTICES.md#L22) | 核对未发布空列、收市时点、文件取用和回溯额度 |
| [infoway](dsh-invest-provider-infoway/README.md#L115) | 0/1 | [16](dsh-invest-provider-infoway/tests) | Infoway 账号访问，README 记录免费档每秒 1 次 · [声明](dsh-invest-provider-infoway/THIRD-PARTY-NOTICES.md#L5) | 核实 metals 与行情共用的额度、盘中延迟和授权范围 |
| [kalshi](dsh-invest-provider-kalshi/README.md#L29) | 0/1 | [14](dsh-invest-provider-kalshi/tests) | Kalshi 公开市场数据，目录分页与报价并发有本地上限 · [声明](dsh-invest-provider-kalshi/THIRD-PARTY-NOTICES.md#L29) | 单列 predictions 读侧时效、额度与使用条件，和交易凭据分开说明 |
| [lixinger](dsh-invest-provider-lixinger/README.md#L57) | 15/15 | [12](dsh-invest-provider-lixinger/tests) | 理杏仁 Token，声明链接开放 API · [声明](dsh-invest-provider-lixinger/THIRD-PARTY-NOTICES.md#L4) | 按账号核对估值、财报、公告发布时间和权限，更新缓存说明以覆盖宿主快照 |
| [massive](dsh-invest-provider-massive/README.md#L40) | 1/58 | [15](dsh-invest-provider-massive/tests) | Massive 文档列免费档每资产桶本地 5 次/分 · [声明](dsh-invest-provider-massive/THIRD-PARTY-NOTICES.md#L7) | 确认上游计量范围、付费档配额与延迟数据权限，补 58 项索引 |
| [natural-earth](dsh-invest-provider-natural-earth/README.md#L14) | 1/1 | [1](dsh-invest-provider-natural-earth/tests) | Natural Earth 静态精简国界，声明注明 Public Domain · [声明](dsh-invest-provider-natural-earth/THIRD-PARTY-NOTICES.md#L9) | 无实时配额，核实数据版本、更新步骤和派生文件的来源记录 |
| [nbs](dsh-invest-provider-nbs/README.md#L27) | 3/3 | [4](dsh-invest-provider-nbs/tests) | 国家统计局月度发布文章，PMI、CPI、PPI · [声明](dsh-invest-provider-nbs/THIRD-PARTY-NOTICES.md#L13) | 对照实际发布时间与统计月份，确认引用条件和栏目翻页频控 |
| [openfigi](dsh-invest-provider-openfigi/README.md#L102) | 1/1 | [2](dsh-invest-provider-openfigi/tests) | OpenFIGI 免 Key 映射，文档列每 IP 每分钟 25 次 · [声明](dsh-invest-provider-openfigi/THIRD-PARTY-NOTICES.md#L24) | 复核匿名窗口、标识更正和映射结果展示条件 |
| [pbc](dsh-invest-provider-pbc/README.md#L32) | 2/2 | [4](dsh-invest-provider-pbc/tests) | 人民银行社融月度工作簿、货币供应量文章 · [声明](dsh-invest-provider-pbc/THIRD-PARTY-NOTICES.md#L15) | 核对两条发布路径的时点、引用范围及查找附件的请求额度 |
| [polymarket](dsh-invest-provider-polymarket/README.md#L40) | 0/1 | [23](dsh-invest-provider-polymarket/tests) | Polymarket 公开 REST，预测市场用 Gamma 数据 · [声明](dsh-invest-provider-polymarket/THIRD-PARTY-NOTICES.md#L12) | 核实活跃市场的快照延迟、共享读额度与展示范围，已补只读示例 |
| [sec](dsh-invest-provider-sec/README.md#L163) | 1/1 | [4](dsh-invest-provider-sec/tests) | SEC EDGAR，文档记录每秒不超过 10 次 · [声明](dsh-invest-provider-sec/THIRD-PARTY-NOTICES.md#L25) | 确认联系标识与跨进程计量、申报修订时点及第三方申报材料的使用条件 |
| [sge](dsh-invest-provider-sge/README.md#L33) | 1/1 | [3](dsh-invest-provider-sge/tests) | 上金所图表 JSON，每交易日一行 · [声明](dsh-invest-provider-sge/THIRD-PARTY-NOTICES.md#L18) | 核实非文档接口的自动访问范围、收盘更新时间及频控 |
| [shfe](dsh-invest-provider-shfe/README.md#L27) | 3/3 | [3](dsh-invest-provider-shfe/tests) | 上期所日度 JSON，引用通用版权说明 · [声明](dsh-invest-provider-shfe/THIRD-PARTY-NOTICES.md#L22) | 核对未发布空行、收市及修订时点、回查历史日期的合计额度 |
| [sina](dsh-invest-provider-sina/README.md#L168) | 5/26 | [22](dsh-invest-provider-sina/tests) | 新浪财经既有公开行情，声明提示延迟与本地轮询下限 · [声明](dsh-invest-provider-sina/THIRD-PARTY-NOTICES.md#L20) | 分市场说明延迟及交易时区，核实公开访问、频控和展示范围 |
| [sse](dsh-invest-provider-sse/README.md#L47) | 4/4 | [13](dsh-invest-provider-sse/tests) | 上交所 ETF 份额、互动、两融与每日交易信息 · [声明](dsh-invest-provider-sse/THIRD-PARTY-NOTICES.md#L19) | 分栏目核对发布时间、分页额度、使用与转载条件 |
| [sws](dsh-invest-provider-sws/README.md#L94) | 1/1 | [3](dsh-invest-provider-sws/tests) | 申万行业分类工作簿，文档称每日最多一次更新 · [声明](dsh-invest-provider-sws/THIRD-PARTY-NOTICES.md#L17) | 核对分类生效和修订日期、附件下载与展示权限 |
| [szse](dsh-invest-provider-szse/README.md#L47) | 3/3 | [10](dsh-invest-provider-szse/tests) | 深交所 ETF 快照、日度规模及月度交易日历 · [声明](dsh-invest-provider-szse/THIRD-PARTY-NOTICES.md#L20) | 分别核实快照时点、历史文件用量和日历修订条件 |
| [tdx](dsh-invest-provider-tdx/README.md#L121) | 1/1 | [11](dsh-invest-provider-tdx/tests) | 通达信每日盘后包，文档列本地下载并发 · [声明](dsh-invest-provider-tdx/THIRD-PARTY-NOTICES.md#L20) | 核对发布日期、历史下载额度、本地保留与派生数据使用依据 |
| [tencent-finance](dsh-invest-provider-tencent-finance/README.md#L196) | 4/14 | [21](dsh-invest-provider-tencent-finance/tests) | 腾讯公开行情，目录声明本地并发 · [声明](dsh-invest-provider-tencent-finance/THIRD-PARTY-NOTICES.md#L19) | 按主机补行情、ETF 和逐笔的发布延迟、访问边界与共享额度 |
| [theblock](dsh-invest-provider-theblock/README.md#L13) | 1/1 | [5](dsh-invest-provider-theblock/tests) | The Block 全站 RSS，按文章提供发布时间 · [声明](dsh-invest-provider-theblock/THIRD-PARTY-NOTICES.md#L23) | 核实拉取间隔、摘要展示和原文链接要求 |
| [ths](dsh-invest-provider-ths/README.md#L13) | 10/117 | [13](dsh-invest-provider-ths/tests) | 同花顺账号 API 与免 Key 接口分开，权限依赖账号 · [声明](dsh-invest-provider-ths/THIRD-PARTY-NOTICES.md#L9) | 按接口补更新窗口和配额依据，区分授权数据与公开转载来源 |
| [tushare](dsh-invest-provider-tushare/README.md#L80) | 20/23 | [19](dsh-invest-provider-tushare/tests) | TuShare 按账号积分分级，部分表有交易日发布说明 · [声明](dsh-invest-provider-tushare/THIRD-PARTY-NOTICES.md#L5) | 核实分表共享配额和账户档位，将本地覆盖与可访问权限分列 |
| [worldbank](dsh-invest-provider-worldbank/README.md#L394) | 7/7 | [4](dsh-invest-provider-worldbank/tests) | World Bank 商品月报和多频统计，声明列 CC BY 4.0 与署名 · [声明](dsh-invest-provider-worldbank/THIRD-PARTY-NOTICES.md#L31) | 核对各数据库的来源例外、修订时间和下载额度，逐项保留署名与改动说明 |
| [yahoo](dsh-invest-provider-yahoo/README.md#L91) | 8/17 | [13](dsh-invest-provider-yahoo/tests) | Yahoo 既有匿名数据，另有默认关闭的个人阅读 RSS · [声明](dsh-invest-provider-yahoo/THIRD-PARTY-NOTICES.md#L10) | 分别核实自动访问、再展示、频控和延迟，保留 RSS 的原始标题与链接 |

## 复核方式

- 在目标包执行 `pnpm pack --dry-run --json`，核对 `files[].path`，并检查顶层 `icon`、`files` 与 SVG 文件一致。打包预览使用当时工作区已有构建产物。
- 按 CSV 的 `provider` 分组，用 `dataset` 全名在该包 README 中匹配，名称前后不可紧邻 ASCII 字母、数字、下划线、连字符或冒号。此统计不代表能力覆盖率。
- 对正在改动的接口，按上表进入相应包的测试目录，运行 `pnpm exec vitest run <相关文件>`。核对使用的测试端口、返回状态、真实字段与请求次数，另外记录没有执行的联调项目。
