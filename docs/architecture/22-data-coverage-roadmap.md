# 22 · A 股数据覆盖与 provider 路线图

> 回答两个问题:**我们现在的 provider 还能加哪些功能**、**还该加哪些 provider**。
> 结论按「改动半径」而不是按「数据品类」分组 —— 因为在这个仓库里，能不能加一个功能
> 取决于**核心有没有那个面**，不取决于上游有没有那个接口。
>
> 前置阅读:[17 数据源插件](./17-data-source-plugins.md)、[06 插件契约](./06-plugin-contract.md)、
> [21 预测市场](./21-prediction-venues.md)、
> [`writing-dsh-invest-provider`](../../.dsh/skills/writing-dsh-invest-provider/references/00-map.md)。
>
> **核实时点**:2026-11-18 初稿（`main` @ `3a307c59`）；2026-11-27 按代码校正；
> **2026-12-05 再校正**：`integrations/` **54 个 provider、138 个已注册 dataset**
> （新增 9 个包；eastmoney 补 5 个、巨潮补 1 个、沪深交易所补 3 个）。本文对「我们有什么」的
> 判断**全部来自读代码**（文件与行号在正文里给），对「上游有什么」的判断来自
> [`a-stock-data`](../../.agents/skills/a-stock-data) V3.10.3（它的端点清单是**它声称**的能力，
> 本文不复核其可用性）。见 §9。

## 0 · 一句话

**2026-12-05：A 股这侧的整层空白已经补完**（宏观利率、五家期货交易所、申万、ETF 份额、
北向权威口径、全市场日线），剩下的是「有一角」的层继续加深。 七个数据面（`catalog` / `history` / `snapshot` /
`stream` / `detail` / `dataset` / `lake`）都已落地，另有批量报价切面 `quote`；`dataset` 面从「零数据 provider」变成
**69 个注册项、10 个包**（§2）。A 股侧的真实能力从「K 线 + 五档 + F10 + 个股新闻」扩到
**行情 / 榜单 / 资金面 / 公告 / 指数成分与估值 / 期权链 / 可转债 / 期货日线**，
2026-12-05 又补上宏观利率（中债 / 货币网 / 社融 / PMI）、广期所与上金所、申万行业变迁、
北向权威口径、全市场单日包与 ETF 份额；**研报 PDF 与一致预期**也已落进 `eastmoney`。

⇒ 第一优先已经不再是「给面填数据」——那件事做了一轮；现在是**补最靠后的几层**
（宏观、期货、研报）与**收掉身份模型上的欠账**（可转债 / 主力连续）。

## 1 · 现状：54 个 provider（A 股 20+ 家、港美股 9 家、加密 8 家、宏观 6 家）

| 包 | 市场 / 品种 | 已声明的面 | 备注 |
|---|---|---|---|
| `tencent-finance` | A 股 / 指数 / 带前缀 ETF / 港美指数 | 4 份 venue（主 `tencent` 全切面；`tencent-1d` 日线模拟盘；`tencent.index` / `.world` 只有 history）；3 个 dataset | 日周月 + 1~240m + 五档；`adjust` 声明 `qfq`/`hfq` |
| `eastmoney` | 沪深京 A 股、沪深 ETF、指数、板块、世界指数、港美个股 | **10 份 venue**：5 份交易所×品种（`eastmoney.sh.etf` / `.sh.stock` / `.sz.etf` / `.sz.stock` / `.bj.stock`，catalog·history·lake·quote·stream·execution，detail 只挂 `.sh.stock`）+ 5 份只有 history（`.index` / `.board` / `.world` / `.hk.stock` / `.us.stock`）；另 **23 个 dataset** + 8 张首页卡 | 一个市场一个 venue |
| `sse` / `szse` | 沪深 ETF | 各 1 份 venue：catalog·history·lake·execution | 只有日线，周/月本地聚合，`adjust: none` |
| `tushare` | 沪深京 A 股 | 3 份 venue（`tushare.sh.stock` / `.sz.stock` / `.bj.stock`）：catalog·history + **8 个 dataset** + 配置卡片 | 需 Token；日/周/月（前/后复权）+ 估值/三表/指标/资金流/龙虎榜/股东户数/分红 |
| `lixinger` | cn·hk·us 指数 / 个股 / 基金 | **15 个 dataset** + 配置卡片 | 需 Token；估值/成分/K 线/财务/分红/股本/质押/公告/净值 |
| `cnindex` | 中证 / 国证指数 | 3 个 dataset（成分 / 权重 / 估值） | 官方 xls/xlsx 走 `binary: true` + SheetJS |
| `ths` | A 股人气榜 / 北向 / 涨停揭秘 | 3 个 dataset | 只读榜单；无 venue |
| `cninfo` | 沪深京公告 + 互动问答 | 1 份 detail-only venue：`announcements` + `profile`（互动问答并入 profile） | — |
| `sina` | 全球 / 港 / 美 / 期货 / 贵金属 / 可转债快照、指数成分、期权链 | **9 个 dataset** + 1 份 history-only venue `sina.futures`（日/周/月）+ 场景自荐 | 免 Key；GBK 页面用 `binary` + `TextDecoder('gbk')` |
| `fmp` | 美股 EOD | 2 份 venue（`fmp`：catalog·history·detail·lake·execution；`fmp-1d`：日线模拟盘 catalog·history·detail·execution）+ 2 个 dataset + 配置卡片 | 需 FMP API Key |
| `longbridge` | 港股 / 美股 | 1 份 venue：history·detail·stream·execution + 配置卡片 | 需长桥凭据 |
| `yahoo` | 美股 / 港股 / A 股 | 3 份 history-only venue（`yahoo.us` / `.hk` / `.cn`） | 免 Key、零依赖 |
| `polygon` / `twelvedata` / `alpaca` / `tiingo` | 美股分钟线 | 各 1 份 history-only venue | 各需 API Key；无配置表单（只读 env） |
| `futu` | 港股 / 美股 / 沪深股 | 4 份 history-only venue（`futu.hk` / `.us` / `.sh` / `.sz`） | 本机 FutuOpenD + `openWebSocket` |
| `infoway` | 美 / 港 / A / 日 / 印 / 韩 / 台 / 加密 / 外汇 | **9 份 venue**：catalog·history·stream·execution + 配置卡片 | 需 API Key；盘口走 stream |
| `binance` | 加密现货 / USDⓈ-M / COIN-M | 2 份 venue（`binance`、`binance-testnet`，markets `spot` + 线性永续（USDT）+ 反向永续（BTC））：catalog·history·snapshot·detail·lake·quote·stream·execution；另有只给模拟执行器的 `binance-1d`（日线口径） | 交易需账户凭据 |
| `ccxt` | 6 家 curated + 运行时发现的长尾 | venue 一律 `ccxt.<exchange>`：catalog·history·lake·quote·execution | 交易需账户凭据 |
| `polymarket` | 预测市场（事件合约） | 1 份 venue：catalog·history·snapshot·detail·lake·stream·quote + **paper** execution | 只读行情；模拟盘无真实下单 |
| `coindesk` / `theblock` | 加密 RSS | 各 1 份 detail-only venue（`news`） | 免 Key |
| `coingecko` | 币种资料 / 市值榜 / 全局统计 | 1 份 detail-only venue（`profile`）+ 2 个 dataset + 配置卡片 | 可选 Key |
| `viben` | 社区动态流 | 1 个 dataset（`viben:today`）+ 自己的 `/dsh-invest-viben/*` 路由 + 首页 tab | 不注册 invest 数据面 |

**2026-12-05 新增的 9 个包**（全部只注册 dataset、免 Key）：

| 包 | dataset | 补的层 |
|---|---|---|
| `gfex` | `gfex:futures-daily` / `option-daily` | 13 期货（第五家交易所） |
| `sge` | `sge:spot` | 13 期货（上金所现货） |
| `hkex` | `hkex:northbound` | 3 信号（北向权威口径） |
| `tdx` | `tdx:daily-package` / `tdx` venue | 1 行情（全市场单日 5.3 万行，含成交额）；venue 提供 catalog / 日线 / 快照 / 湖回填 |
| `sws` | `sws:industry-history` | 6 基础（申万行业变迁） |
| `chinabond` | `chinabond:yield-curve` | 11 宏观（中债曲线） |
| `chinamoney` | `chinamoney:repo-fixing` | 11 宏观（FR / FDR） |
| `pbc` | `pbc:social-financing` | 11 宏观（社融） |
| `nbs` | `nbs:pmi` | 11 宏观（PMI） |

同批扩的已有包：`eastmoney` 补 `earnings-forecast` / `institution-survey` / `holder-trades` /
`buyback`，个股研报带一致预期 EPS；`sse` 补 `etf-shares` / `e-interaction`，`szse` 补 `etf-shares`。

**仍然没有的东西**：上市 / 退市日（零鉴权源只剩 baostock 的 TCP 接口）、可转债与
主力连续的身份模型（D 档）、财联社与新闻联播这类第三方或正文页源。北交所**已有**
（`eastmoney.bj.stock` / `tushare.bj.stock` / 腾讯 `bj` 前缀 / `tdx` 盘后包，§7.1 已修）。

## 2 · 七个面，各自能装什么（`dataset` 是第七个）

数据面的容量决定了「能加什么」。这是本文最重要的一张表：

| 面 | 形状 | 能装 | 装不下 |
|---|---|---|---|
| `catalog` | 一行一个标的 | 合约清单、成分股列表（换个说法）、指数/ETF 目录 | 带变量的表（按日期查的榜单） |
| `history` | `(symbol, timeframe) → bars` | K 线；**只有** OHLCV | 资金流、两融余额、估值序列（`SeriesKind` 只有 `trade`） |
| `snapshot` | 24h 涨跌幅 + 成交额 | 加密式全市场快照 | A 股「涨停池」「板块资金流」（字段语义对不上） |
| `stream` | 一条长连接 | 交易所推送 | A 股只有轮询 |
| `detail` | `news` / `announcements` / `profile` 三 tab | 新闻、公告、F10（通用 facts/table/text） | 盘口走 `stream` 的 `orderbook` / `trades`，不扩 `DETAIL_SECTIONS` |
| `dataset` | `(id, params) → JSON` + WS | **任何**横截面 / 按日期参数化的表 | 时间序列（不是不能装，是不该） |
| `lake` | 逐标的回填 | 日线长期存档 | 全市场单日截面（一次一个标的） |

> **2026-11-18 补一条硬约束**：`detail` 的 section 里，**除 `profile` 外**一个 section
> 只有一个 provider 会赢（`host/detail/service.ts` 按 priority 取第一个成功的）。
> `news` / `announcements` 是**流**（有时间序与游标）；盘口**不在 section 集合里**
> （走 `stream` 的 `orderbook` / `trades`）。拼接 `news` 会让「下一页」失去意义，
> 所以第二个源要么挤掉第一个，要么永远轮不到 ——
> 要并存的品类必须**开自己的 section**（本轮为公告开了 `announcements`）或走 `dataset`。
>
> **`profile` 是例外**：它是文档形状（一串可独立渲染的段落），所以 2026-11-18 起改为
> **合并**（段落拼接、同 id 后者丢弃、主来源取优先级最高者）。这条让「东财 F10 +
> 巨潮互动问答 + 同花顺一致预期」能共存；本文初稿 A 档里「往 profile 加段」的写法
> 对**文档类**数据因此重新成立。

`dataset` 是 2026-11 新增的第七个面
（[契约](../../packages/dsh-invest/src/shared/invest/dataset.ts)、
[宿主读路径](../../packages/dsh-invest/src/host/invest/datasets/)）。
**2026-11-18 时它的数据 provider 还是 0 个**；2026-11-27 已经是 **10 个包、69 个注册项**：

| 包 | 注册的 dataset id |
|---|---|
| `eastmoney` | `hot-stocks` / `hot-sectors` / `limit-up` / `breadth` / `index-quotes` / `movers` / `hotspots` / `capital-flow` / `calendar` / `ma` / `headlines` / `flash` / `trends` / `index-constituents` / `board-members` / `stock-sectors` / `stock-fund-flow` / `stock-research` / `stock-ownership` / `etf-holdings` / `etf-quotes` / `hk-movers` / `us-movers`（23） |
| `sina` | `global` / `hk` / `us` / `world-indices` / `futures` / `metals` / `convertibles` / `index-constituents` / `option-chain`（9） |
| `tushare` | `daily-basic` / `index-valuation` / `financials` / `fina-indicator` / `moneyflow` / `top-list` / `holder-number` / `dividend`（8） |
| `lixinger` | `tracking-fund` / `index-fundamental` / `index-constituents` / `company-fundamental` / `company-financials` / `fund-profile` / `index-candlestick` / `company-profile` / `company-dividend` / `fund-dividend` / `index-profile` / `company-equity-change` / `company-pledge` / `company-announcement` / `fund-net-value`（15） |
| `tencent` | `index-quotes` / `turnover` / `quotes`（3） |
| `ths` | `hot-list` / `northbound` / `limit-up`（3） |
| `cnindex` | `csi-constituents` / `cni-constituents` / `index-valuation`（3） |
| `coingecko` | `top-coins` / `global-stats`（2） |
| `fmp` | `index-constituents` / `etf-holdings`（2） |
| `viben` | `today`（1） |

（表中的 id 都省略了 `<plugin>:` 前缀；`eastmoney:data-center` **没有 dataset**，是静态
入口卡，不占 dataset 面。）

首页的 seed 目录仍是 **10 张卡**
（[catalog.ts](../../packages/dsh-invest-home/src/shared/catalog.ts)）：
东财 8 张（`today` / `hot-stocks` / `hot-sectors` / `limit-up` / `capital-flow` / `ma` /
`calendar` + 无 dataset 的 `data-center`，整卡与四个入口都切到行情页 nav `market`）+
腾讯 2 张（`turnover` 两市成交额逐日趋势；`global`「全球机会」的卡片与详情在腾讯包里，
dataset 指向新浪的 `sina:global` —— 卡片 id 保留 seed 的名字，**数据来自新浪、不是腾讯**，
且不带 seed 的 `{ limit: 20 }`）。
东财注册的 `eastmoney:today`（dataset `eastmoney:headlines`）与 seed 的 `today` 对齐。
**Viben 的 `viben:today` 不在 seed 里**，由 `ctx.investHomeCards` 注册、
`createHomeCardRegistry().defaults()` 追加到布局尾部 —— 所以默认布局实际是 **11 张卡**
（10 张 seed + 1 张追加），不是 seed 的 10 张。

> **这就是最短路径**：不加包、不改契约，把这些 dataset 的 `read()` 写出来
> —— 这一轮已经走完，剩下的是 §3 里还没有落点的层。

## 3 · 十五层覆盖对照

以 `a-stock-data` 的 15 层 / 87 端点为准（[SKILL.md](../../.agents/skills/a-stock-data/SKILL.md)）。
**不按端点重算百分比**（那 87 个端点不是本仓库的契约）；按层看，15 层现在都有落点，
但深浅差得很远：

| 层 | 现有落点（代码事实） | 缺 |
|---|---|---|
| 1 行情 | 腾讯日周月 + 1~240m + 五档；东财 10 份 venue；交易所 ETF 日线；TuShare 沪深京；`tdx:daily-package` 全市场单日；`sse/szse:etf-shares`；`sina:adjust-factor` 复权因子；港美各源 | 当日分笔 tape（只有 `stream.trades` 实时）；港美分红 |
| 2 研报 | 东财 `stock-research`（含一致预期 EPS）+ `industry-research` + `research.download_pdf` 动作 | 新浪研报列表（第二来源）；NL 检索（iwencai，负清单） |
| 3 信号 | 东财 `hot-sectors`（含板块主力净流入）/`hotspots`（行业/概念）/`board-members`/`stock-sectors`/`capital-flow`；同花顺 `hot-list`/`hot-reason`/`limit-up`/`northbound`；`hkex:northbound`/`southbound`（官方日度口径）；TuShare `top-list`（龙虎榜）；东财 `stock-ownership.dragonTiger`；`sse:dragon-tiger`（交易所一手文本 + 买卖前五营业部） | 分钟级资金流；板块资金流的历史序列；深交所官方龙虎榜 |
| 4 资金面 | 东财 `stock-fund-flow`（120 日）/`stock-ownership`/`chip-distribution`（本地推演）；`sse:margin-trading`（官方两融）；`sse/szse:etf-shares`；TuShare；理杏仁 | 超过 120 日的资金流序列（上游不给）；深交所官方两融 |
| 5 新闻 | 东财 `headlines`/`flash`；CoinDesk / The Block（加密 RSS） | 财联社、华尔街见闻快讯、新闻联播（第三方/正文页，暂不做） |
| 6 基础 | 东财 F10、`st-risk`；理杏仁；TuShare；`sws:industry-history` 行业变迁史 | A 股退市日（只有理杏仁基金）；免费口径的估值历史（`tushare:daily-basic` 要 2000 积分） |
| 7 公告 | 巨潮 `announcements`（含 PDF 直链）+ `cninfo:announcement-search` 全文检索；`sec`（美股 EDGAR）；理杏仁；东财 `data-center` | **港股公告**（四个港股包都没有 `announcements`） |
| 8 打板 | 东财 `limit-pools`（涨停/炸板/跌停/昨涨停四池）；同花顺 `limit-up`（涨停/跌停/炸板计数） | 连板梯队与炸板率这类情绪指标要前端派生，没有现成 dataset |
| 9 ETF 期权 | 新浪 `option-chain`（T 型报价 + Delta/Gamma/Theta/Vega/IV，可点名月份或一次取前 8 个月） | 单合约历史 |
| 10 舆情 | 巨潮 `irm`（深市）；`sse:e-interaction`（沪市）；同花顺 `hot-list`；东财 `hot-rank` | 雪球/股吧 |
| 11 宏观利率 | 东财 `lpr` / `calendar`；`chinabond:yield-curve` / `chinamoney:repo-fixing` / `pbc:social-financing` / `pbc:money-supply` / `nbs:pmi` / `nbs:cpi` / `nbs:ppi` / `chinamoney:ccpr` / `chinamoney:shibor`；Fed / ECB / BIS / WorldBank | — |
| 12 指数日历 | 中证/国证成分与估值（`cnindex`）；理杏仁 `index-*`；东财 `index-constituents`；新浪 `index-constituents`；`szse:trading-calendar`（官方整月，运行时）；`tencent` 的休市日数据文件 + 生成脚本 | 半日市 |
| 13 期货 | 四家交易所（cffex/shfe/ine/czce）+ `gfex` 的日行情 / 期权 / 持仓排名；`sge:spot`；`sina.futures` 24 个连续合约；CFTC COT | 大商所官方日行情（上游 412）；单合约日线**序列**（只有横截面，一年 250 次请求） |
| 14 事件 | 东财 `earnings-forecast` / `institution-survey` / `holder-trades` / `buyback` / `lockup` / `ipo-calendar` / `pledge`；理杏仁 | — |
| 15 可转债 | 东财 `convertible-bonds`（条款 / 转股价 / 转股价值 / 溢价率）+ 新浪 `convertibles`（列表快照） | 身份模型仍**没有 `convertible` 家族**（D 档） |

**结论**（2026-12-05 按代码复核）：15 层没有整层空白，第 11/14 层算「齐」，第 7 层只差港股公告。
真正的下一批是**既有包扩口**：复权因子、全月份期权链、分钟级资金流、题材归因、运行时交易日历、
免费质押与估值历史；新包只留 `hkexnews` / `chinaclear` / `bse` 三张，清单见
[provider 路线图 §3/§6](../provider/ROADMAP.md)。

## 4 · 能加的功能，按改动半径分四档

### A 档 · 零契约改动（这一轮基本做完）

| 功能 | 落在哪 | 对应层 | 现状 |
|---|---|---|---|
| 涨幅榜 / 热门股 | `dataset` | 3 | ✅ `eastmoney:hot-stocks` / `movers` / `hk-movers` / `us-movers` |
| 行业板块涨跌 | `dataset` | 3 | ✅ `eastmoney:hot-sectors` / `hotspots` / `board-members` |
| 涨停池（含连板/封单） | `dataset` | 8 | ✅ `eastmoney:limit-up`、`ths:limit-up`（含炸板/跌停计数） |
| 主力净流入榜 | `dataset` | 3/4 | ✅ `eastmoney:capital-flow`、`stock-fund-flow` |
| 财经日历 | `dataset` | 12/14 | ✅ `eastmoney:calendar`（华尔街见闻宏观日历，**不含解禁/新股**） |
| 大盘成交趋势、全球指数快照 | `dataset` | 1 | ✅ `tencent:turnover`、`sina:global` / `world-indices` |
| 两融、大宗、龙虎榜、股东户数、分红、质押、股本变动 | `dataset` | 3/4/14 | ✅ `eastmoney:stock-ownership`、TuShare、理杏仁 |
| 解禁、增减持、回购、调研、业绩预告 | `dataset`（或 `profile` 合并段） | 3/4/14 | ⏳ 上游有；本仓库还没接 |
| 三表、估值历史、可转债列表 | `dataset` | 4/6/15 | ✅ TuShare `financials`（三表）/ `fina-indicator` / `daily-basic`、理杏仁、`sina:convertibles` |
| 筹码分布、ETF 份额、ST、申万行业变迁 | `dataset` | 4/6 | ⏳ 未接 |
| 公告 | `detail.announcements`（独立 section） | 7 | ✅ 巨潮 `announcements`，并已产生 `NewsItem.kind: 'announcement'`（`announcements.ts:111`） |
| 研报 | `dataset`（`eastmoney:stock-research`）或 `detail.news` 的 `kind: 'research'` | 2 | 前者 ✅；`kind: 'research'` 仍**没有一处产生** |
| ETF 期权链 | `dataset`（`sina:option-chain`，T 型报价） | 9 | ✅（**不建** option 身份：没有 `catalog` + `contract`，见 D 档） |
| 单合约期货 | `catalog` + `history` | 13 | ✅ 只有 `sina.futures` 的日/周/月（manifest 用 `assetClass: 'future'`、家族仍是 `stock`，见包内注释） |

### B 档 · 新包，但仍用现有面

公告/互动、研报/一致预期、ETF 期权、期货、利率、宏观、指数成分、全球行情。

**2026-11-27 状态**：公告/互动 ✅（cninfo）、指数成分 ✅（cnindex / 理杏仁 / 新浪 / 东财）、
全球行情 ✅（sina / yahoo / infoway）、ETF 期权 ✅（`sina:option-chain` dataset）、
研报 部分（`eastmoney:stock-research`）、期货 部分（`sina.futures` 单合约）、
利率/宏观 ⏳。所以 B 档剩下的新包只有期货交易所（cffex/shfe）与利率/宏观。

单个 provider 的工序是固定的（`locale/` + README + CHANGELOG + 契约用例 +
`check:all` + e2e）。体量参考现有包：资讯类约 1.6k 行，带目录+历史的 1.4k–3k 行。

### C 档 · 端口阻塞（大部分已解，剩 zip）

1. **二进制**：`EgressPort.fetchJson(..., { binary: true })` 已落地，返回原始
   `bytes`（[`feed/index.ts:281`](../../packages/dsh-invest/src/host/feed/index.ts#L281)）；
   `cnindex` 就是这么读官方 xls/xlsx 的（`dependencies: xlsx`）。
   **仍缺的是解压**：通达信盘后包（zip）要 provider 自带一个解压实现/依赖，核心不代劳。
2. **非 UTF-8**：已解 —— provider 拿 `bytes` 后自己 `new TextDecoder('gbk').decode(...)`
   （`sina` 的 `datasets.ts:380`、`:580` 是活样本）。所以「GBK 页面必乱」不再是端口限制。
3. **GBK 页面**（同花顺一致预期、财联社快讯、新浪研报列表）：解法同上，**没接是没做**，
   不是被出站口挡着。
4. **同花顺财务三表（`api/stock/finance/{code}_*.json`）虽然返回 JSON，但不建议接**：
   真实响应是「JSON 字符串里再套一层 JSON」的 `flashData`，`title` 是行名 + 格式标记、
   `report` 是按**行**转置的 100+ 期矩阵，单元格是**展示字符串**（`667.17亿` /
   `9741.38万`）并夹着 `false` 哨兵。行与 `title` 的对齐只能靠猜（实测里存在量级
   相差一倍的多个同名列），错一行的表现是「把净利润画成营业收入」而**不会报错**。
   而东财 F10 已经有「主要财务指标」9 期、TuShare 也有三表全文（`tushare:financials`）——
   收益低、风险高，暂不接。
5. 凭据面**不是**阻塞：`credentialStore` / secret 字段 / 工作区 `.env` 已经落地
   （[17 §5.3/§5.4](./17-data-source-plugins.md)），FMP 与 TuShare 是活样本。
6. **出站响应体上限**仍未做（[17 §6 缺口 2](./17-data-source-plugins.md)）：`fetchJson` 会把整段
   响应读进内存。dataset 侧有另一层（`DATASET_PAYLOAD_MAX_BYTES = 512 KiB` 或 provider 的
   `maxBytes`，`datasets/read.ts:290-310`），但它拦的是**序列化后的载荷**，不是上游字节。

### D 档 · 要扩身份模型（建议先不做）

| 缺 | 后果 | 现在的替代 |
|---|---|---|
| `SeriesKind` 只有 `'trade'` | 资金流/两融/估值这类**曲线**没有位子 | `dataset` 返回数组，前端画 sparkline |
| `MarketFamily` 没有 `convertible`/`bond`/`macro` | 可转债、国债、宏观指标装不下（`assetClass` 有这些值，family 没有） | `dataset` 列表 + `detail.profile` |
| `future` 家族要求 `expiry` 必填 | **主力连续（RB0/CU0）无法诚实表达** | 只做单合约；连续合约走 `dataset` |

三条都不是「今天不做就卡住」：`dataset` 能兜住数据，代价是丢掉 K 线该有的
（复权、周期、湖、图表）。实际走向也确实是「先兜住」：期权链走 `sina:option-chain`
（T 型报价，不建 `option` 身份）、可转债走 `sina:convertibles`（列表快照）、
期货只做 `sina.futures` 的单合约日/周/月。真要上图表再动身份模型。

## 5 · provider 短名单（2026-11-27 对账）

> **这是一份历史快照，不是当前状态**：表里标 ⏳ 的 `cffex` / `shfe` / `chinabond` / `stats` /
> 期权链 / 期货 在 2026-11-28~12-05 之间已全部落地。当前谁有什么看 §1 / §3，
> 下一批排期看 [provider 路线图 §3/§6](../provider/ROADMAP.md)。保留它是因为「当时为什么这么排」仍有参考价值。

| 优先级 | 包 | 接哪几个面 | 源 / 门槛 | 状态 |
|---|---|---|---|---|
| **P0** | *不加包* | 东财 + 腾讯 + 新浪的 `dataset` | 东财 clist/push2ex 都是 GET JSON；**串行限流在包内做**（`EgressPort` 只管单次出站） | ✅ 已完成（23 + 3 + 9 个 dataset） |
| **P1** | `provider-cninfo` | **`announcements` section** + 互动问答并入 `profile` | 巨潮 POST form；orgId 表缓存一次；PDF 只给链接 | ✅ 已落 |
| **P1** | `provider-ths` | 三个 `dataset`：人气热榜、北向分钟、涨停池 | 见 C 档 3：GBK 已可自行解码，一致预期仍未接 | ✅ 三个 dataset 已落；一致预期 ⏳ |
| **P1** | ~~`provider-sina-option`~~ | 期权链 | — | ✅ **没有新建包**：落在 `sina:option-chain`（T 型报价 dataset），不建 option 身份 |
| **P2** | `provider-yahoo` | history（美股/港股/A 股） | 零 key、零依赖，直打 `v8/finance/chart` | ✅ 已落（3 份 history-only venue） |
| **P2** | `provider-kalshi` | 照抄 polymarket 的 catalog/history/snapshot/detail | 预测市场第二家 | ⏳ 未接 |
| **P2** | `provider-cffex` / `shfe` | `dataset`（日行情/持仓排名）+ 单合约 history | 主力连续卡在 D 档 | ⏳ 未接 |
| **P2** | `provider-chinabond` / `stats` | `dataset`（曲线/PMI） | 社融 xls 现在能读（`binary`），PMI 是 HTML 文本 | ⏳ 未接 |
| **P3** | 研报 / 一致预期 | `dataset`（东财 `stock-research` 已有；缺 PDF/一致预期） | 一致预期卡在同花顺 GBK 页面（已可解） | 部分 |
| **已落** | `provider-tushare` | catalog + history(`1d`/`1w`/`1M`，`qfq`/`hfq`) + **8 个 dataset** | POST + token 走 `EgressPort`；**门槛是积分**：目录/复权/周月线/基本面 2000 积分（日线 120 起）。没有权限时上游回 `code 40203` + 「没有接口访问权限」 | ✅ |
| — | 北交所 | **不用加包** | 已有 `eastmoney.bj.stock` / `tushare.bj.stock` / 腾讯 `bj` 前缀；§7.1 已修 | ✅ |
> 候选池的另一份对账：`references/FinceptTerminal`（204 个 connector、145 免 key）能补哪些空白、哪些不接，见 [2026-11-28 Fincept 数据源盘点](../superpowers/specs/2026-11-28-fincept-provider-survey.md)；下一批包的排期与卡片见 [docs/provider/ROADMAP.md](../provider/ROADMAP.md)。

## 6 · 负清单（先别加，附理由）

| 不加 | 理由 |
|---|---|
| `baostock` / `mootdx` | TCP 二进制 ⇒ 过不了 `EgressPort`（`openWebSocket` 只开 loopback `ws://`，不是裸 TCP）。收益（估值历史/ST）用东财/理杏仁 JSON 就能替代 |
| ~~通达信盘后包~~ | **已做**（2026-12-05，`provider-tdx`）：自带 `node:zlib` 解压，全市场单日 5.3 万行含成交额 |
| `AkShare` | Python，无 npm 包；只能当端点清单参照 |
| `iwencai` | 唯一能力是 NL 搜索，要 key + 专用 header；价值低于成本 |
| 雪球 / 网易 / 和讯 | `a-stock-data` 自己标了「已死透」 |
| 全量 Level-2 / 逐笔历史 | 详情面板的设计文档把它列进**非目标**（[§非目标](../superpowers/specs/2026-11-06-stock-detail-panel-design.md#L84)）。**盘口 tab 的逐笔成交**现在走 `stream` 的 `trades` 通道（有就画、没有就让 tab 缺席；Binance 已接，`book-body.tsx` 订阅），但这不等于把 Level-2 历史搬进详情 |
| 资金流进详情面板 | 仍走 `dataset`（东财 `stock-fund-flow` / `capital-flow`），不扩 `detail` 的 section |

## 7 · 已确认的缺陷（不是「缺功能」，是错）

### 7.1 北交所 `920xxx` 静默打错市场

[`symbol.ts:30`](../../integrations/dsh-invest-provider-tencent-finance/src/host/symbol.ts#L30)
把 `9` 开头一律判成沪市：`920982` → `sh920982`。而北交所老号段（43/83/87）
**已整体迁到 920**，`a-stock-data` 专门为此写了警告（老码还会返回**僵尸报价**）。
后果不是报错，是「图空 / 价格差几十个点而没有任何提示」。

> **已修**（2026-11-18）：`92` 先于 `9` 判断，`920982` → `bj920982`；`900901` 仍是 `sh`。
> 用例在 `tests/symbol.spec.ts`。

### 7.2 裸码指数歧义（**不修**，但要知道）

`000016` / `000300` / `000905` 是沪指数，但 `000016` 同时是深康佳A。当前口径
**一律按股票优先**（[symbol.ts:9-12](../../integrations/dsh-invest-provider-tencent-finance/src/host/symbol.ts#L9-L12)
逐字写明），所以上证50 必须写 `sh000016`。目录里的指数行**本来就带前缀**
（[catalog.ts:112](../../integrations/dsh-invest-provider-tencent-finance/src/host/catalog.ts#L112) 只对 `GP-A` 去前缀），
所以从搜索进不会错。这是**已记录的取舍**，不改语义；要改先改文档。

### 7.3 休市日历是手写常量，只到 2026（**已改成数据文件 + 生成脚本**）

[`facets.ts:56`](../../integrations/dsh-invest-provider-tencent-finance/src/host/facets.ts#L56)
的 `A_SHARE_HOLIDAYS` 硬编码到 2026-10。2027 年的安排通常要到当年 12 月才公布，
所以**到期前必须有一次更新**，否则表现为「开市了但一条数据都没有」。深交所
`monthList` 是 GET JSON，可以作为生成来源（`a-stock-data` §12.4）。

**2026-11-18 落地**：常量搬到 `src/host/holidays.json`，`scripts/update-holidays.mjs <年份>`
按官方月历生成（判据 `jybz`，只收工作日），`tests/holidays.spec.ts` 钉住形态与覆盖。
**2027 尚未公布**（通常 12 月），所以那一年还没有数据 —— 官方一出就跑一次脚本，
这是唯一还欠的动作。

**2026-12-05 复核**：深交所 `monthList?month=2027-01` 与 `2027-02` 都返回
`{"data":[],"nowdate":"2026-12-05"}`，即 2027 年历还没发布。`node
scripts/update-holidays.mjs 2027` 现在会以「2027-1 的月历为空；未发布或结构已变」
失败退出、不写文件（失败方式是对的：宁可报错也不写一份空清单）。**这一条不需要改代码，
等官方发布后跑一次脚本**；在那之前，2027 年的法定假日会被当成交易日（fail open），
表现为那天图表没有数据，而不是把交易日误判成休市。

### 7.4 复权:声明了却拿不到（**已修**）

原状：`caps.adjust` 只声明 `['qfq']`，URL 里的 `qfq` 是硬编码，`q.series.adjust` 被忽略 ——
契约写着 `adjust` 可选、实现不读它。核心今天只投影一个默认值
（[project.ts:168-174](../../packages/dsh-invest/src/host/invest/project.ts#L168-L174)），
所以当时**没有用户可见的损失**，是「caps 与实现不一致」。

2026-11-18 接通：`fetch` 读 `q.series.adjust`（缺省 `qfq`）拼上游参数，
`parseTencent` 按 `qfq*` / `hfq*` / 裸 key 选列，caps 声明 `['qfq','hfq']`
（**第一项仍是默认**，所以图表默认画前复权）。
**`none` 故意不声明**：核心的挑法是「有 none 就先取 none」
（[project.ts:173](../../packages/dsh-invest/src/host/invest/project.ts#L173)），
声明它会把图表默认翻成不复权、除权日出现跳空 —— 那是行为变更，不是修 bug。
要取不复权得先改核心的默认值策略。

### 7.5 ETF 没有湖（**已补**）

原状：`eastmoney` 的 manifest 只有 catalog/history/detail；腾讯湖声明 `markets: ['stock']`。
⇒ 场内 ETF 的日线不进湖，离线/重启后自选看不到历史。

**2026-11-18 补齐**：`eastmoney` 新增 `lake` 切面（市场类型 `etf`，只回填日线，
`fqt=1` 前复权，只存已收线的 bar，整日口径的日历）。周/月**不进湖** —— 那是上游
聚合口径，与日线混存会出现两套数。

## 8 · 落地顺序

| 批次 | 内容 | 状态 |
|---|---|---|
| **1** | ① §7.1 修 920；② 东财 `dataset`（hot-stocks/hot-sectors/limit-up/capital-flow）；③ §7.4 接通 `adjust` 管道 | ✅ 2026-11-18 |
| **2** | `provider-cninfo`（公告 → `announcements`；互动问答 → `profile` 合并）；`provider-ths` 三个 dataset；§7.3 日历生成脚本；§7.5 东财湖 | ✅ 已落（2027 假期待官方公布后跑脚本） |
| **3** | 期权链 → 期货 → 利率/宏观；同时评估 D 档 | **部分**：期权链落在 `sina:option-chain`（dataset，没建 option 身份）；期货只有 `sina.futures` 日/周/月；利率/宏观未接；D 档未动 |
| **4** | 研报 PDF / 一致预期、宏观、期货持仓排名、可转债条款 | ✅ 2026-12-05（可转债条款早在 `eastmoney:convertible-bonds`） |
| **5** | 准入放宽后的九张卡：宏观四家、广期所/上金所、北向、全市场日线、申万 | ✅ 2026-12-05 |

**dataset 的通用纪律**（现在 69 个注册项都按这条）：`read()` 返回结构化载荷、
参数在 `shared/datasets.ts` 里声明并按需夹取、上游空数据就是空、不编造；
`limit` 有上下界，`date` 缺省按北京时间取今天（`eastmoney:limit-up`）。
部分 dataset 有额外参数（`etf-quotes` 的 `sort`、`stock-research`/`stock-ownership`
的 `ticker`、`tencent:quotes` 的 `symbols`），不是「只有 limit」了。

> **落地记录**（2026-11-18）：`src/shared/datasets.ts` 存 id/参数/载荷契约，
> `src/host/datasets.ts` 出数据，卡片元数据经 `ctx.investHomeCards` 注册。
> `limit-up` 的 `date` 缺省按北京时间取今天；东财 `data:null`（非交易日）折
> `not-covered`、结构变化折 `upstream-error`、空池是空列表。
> `capital-flow`（主力净流入榜）当时缺；**现在已落**（`eastmoney:capital-flow` +
> 首页第 6 张卡）。

## 9 · 核实方法与边界（读本文前先读这一节）

| 判断 | 依据 | 等级 |
|---|---|---|
| 26 个包、各自声明的面 | 逐包读 `src/shared/manifest.ts` / `src/index.ts` / `src/shared/descriptor.ts` | **代码** |
| `dataset` 面已落地、**69 个注册项 / 10 个包** | 读 `shared/invest/dataset.ts` + 各包 `src/host/datasets.ts` 的 provider 工厂 | **代码** |
| 首页 seed 10 张卡 + Viben 追加 1 张 | 读 `packages/dsh-invest-home/src/shared/catalog.ts` 与 `src/host/catalog.ts` 的 `defaults()` | **代码** |
| `NewsItem.kind: 'announcement'` 已由巨潮产生、`'research'` 仍无人产生 | `grep "kind: 'announcement'\|kind: 'research'"` | **代码** |
| `FetchJson` 支持 `binary: true` 返回 `bytes` | 读 [`host/feed/index.ts:281`](../../packages/dsh-invest/src/host/feed/index.ts#L281) | **代码** |
| GBK 由 provider 自己解码 | 读 `sina/src/host/datasets.ts:380`、`:580`（`TextDecoder('gbk')`） | **代码** |
| `SeriesKind` / `MarketFamily` 的封闭集合（无 convertible/bond/macro） | 读 `shared/invest/identity.ts:51`、`:85` | **代码** |
| `NewsItem` 的 `kind` 集合、`DETAIL_SECTIONS` | 读 `shared/detail.ts:21` | **代码** |
| 上游 87 端点 / 34 源 / 15 层 | `a-stock-data` V3.10.3 的 SKILL.md | **它声称**（未逐个复核可用性） |
| 各源的限流 / 封 IP / 死接口 | 同上，社区实测口径 | **它声称** |
| 「东财 1 请求/秒」 | 同上（`EM_MIN_INTERVAL`） | **它声称**，我们按更保守的 1.1s 实现 |

**未核实**:`a-stock-data` 里每个端点的**当前**可用性（它的验证日期在 2026-09~10）、
许可与 ToS（借用公开端点这件事本身按 [07 §3](./07-trust-and-roadmap.md) 的立场"是借来的"）。
接入任何一个源之前，按 [17 §2](./17-data-source-plugins.md) 的三道闸自己过一遍。
