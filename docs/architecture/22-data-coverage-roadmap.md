# 22 · A 股数据覆盖与 provider 路线图

> 回答两个问题:**我们现在的 provider 还能加哪些功能**、**还该加哪些 provider**。
> 结论按「改动半径」而不是按「数据品类」分组 —— 因为在这个仓库里，能不能加一个功能
> 取决于**核心有没有那个面**，不取决于上游有没有那个接口。
>
> 前置阅读:[17 数据源插件](./17-data-source-plugins.md)、[06 插件契约](./06-plugin-contract.md)、
> [21 预测市场](./21-prediction-venues.md)、
> [`writing-dsh-invest-provider`](../../.dsh/skills/writing-dsh-invest-provider/references/00-map.md)。
>
> **核实时点**:2026-11-18，`main` @ `3a307c59`。本文对「我们有什么」的判断**全部来自读代码**
> （文件与行号在正文里给），对「上游有什么」的判断来自
> [`a-stock-data`](../../.agents/skills/a-stock-data) V3.10.3（它的端点清单是**它声称**的能力，
> 本文不复核其可用性）。见 §9。

## 0 · 一句话

**面基本够用，缺的是把面填满的 provider。** 六个数据面里已经有一个
（`dataset`）落地了却**零数据 provider**（本文写作时；批次 1 已填东财四个）；
A 股侧的真实能力约等于「K 线 + 五档 + F10 + 个股新闻」，其余 12 层基本空白。

⇒ 第一优先不是「再加一个 K 线源」，而是**给已经存在的面填数据**；加包只在这之后。

## 1 · 现状:13 个 provider，A 股只有 4 家且都停在行情层

| 包 | 市场 / 品种 | 已声明的面 | 备注 |
|---|---|---|---|
| `tencent-finance` | A 股 / 指数 / 带前缀的 ETF | catalog·history·lake·detail(depth) | 日周月 + 1~60m；`adjust` 只声明 `qfq` |
| `eastmoney.sh.etf` / `.sh.stock` / `.sz.etf` / `.sz.stock` / `.bj.stock` | 交易所 × 品种 = 一个市场 | catalog·history·detail(news+profile) | 一个市场一个 venue；detail 只挂 `.sh.stock` 一份 |
| `sse` / `szse` | 沪深 ETF | catalog·history | 只有日线，周/月本地聚合，`adjust: none` |
| `fmp` | 美股 EOD | catalog·history·detail·lake | 需 API Key |
| `longbridge` | 港股 / 美股 | 行情 + 执行 | — |
| `binance` / `ccxt` / `polymarket` | 加密 / 预测 | 六面齐全 | — |
| `coindesk` / `theblock` / `coingecko` | 资讯 / 币种资料 | 仅 detail | — |
| `viben` | 社区 | 自建 HTTP 前缀 + 客户端半 | 早于 `dataset` 的写法 |

**没有 provider 的东西**:北交所（`920xxx` 会静默打错市场，见 §7.1）、可转债、
期货、期权、宏观、债券、任何「按日截面」的数据。

## 2 · 六个面，各自能装什么

数据面的容量决定了「能加什么」。这是本文最重要的一张表：

| 面 | 形状 | 能装 | 装不下 |
|---|---|---|---|
| `catalog` | 一行一个标的 | 合约清单、成分股列表（换个说法）、指数/ETF 目录 | 带变量的表（按日期查的榜单） |
| `history` | `(symbol, timeframe) → bars` | K 线；**只有** OHLCV | 资金流、两融余额、估值序列（`SeriesKind` 只有 `trade`） |
| `snapshot` | 24h 涨跌幅 + 成交额 | 加密式全市场快照 | A 股「涨停池」「板块资金流」（字段语义对不上） |
| `stream` | 一条长连接 | 交易所推送 | A 股只有轮询 |
| `detail` | `news` / `announcements` / `profile` 三 tab | 新闻、公告、F10（通用 facts/table/text） | 盘口走 market `orderbook`，不扩 `DETAIL_SECTIONS` |
| `dataset` | `(id, params) → JSON` + WS | **任何**横截面 / 按日期参数化的表 | 时间序列（不是不能装，是不该） |
| `lake` | 逐标的回填 | 日线长期存档 | 全市场单日截面（一次一个标的） |

> **2026-11-18 补一条硬约束**：`detail` 的 section 里，**除 `profile` 外**一个 section
> 只有一个 provider 会赢（`host/detail/service.ts` 按 priority 取第一个成功的）。
> `news` / `announcements` 是**流**（有时间序与游标）、`depth` 是**快照**，拼接都会
> 让「下一页 / 当前盘口」失去意义，所以第二个源要么挤掉第一个，要么永远轮不到 ——
> 要并存的品类必须**开自己的 section**（本轮为公告开了 `announcements`）或走 `dataset`。
>
> **`profile` 是例外**：它是文档形状（一串可独立渲染的段落），所以 2026-11-18 起改为
> **合并**（段落拼接、同 id 后者丢弃、主来源取优先级最高者）。这条让「东财 F10 +
> 巨潮互动问答 + 同花顺一致预期」能共存；本文初稿 A 档里「往 profile 加段」的写法
> 对**文档类**数据因此重新成立。

`dataset` 是 2026-11 新增的第七个面
（[契约](../../packages/dsh-invest/src/shared/invest/dataset.ts)、
[宿主读路径](../../packages/dsh-invest/src/host/invest/datasets/)），
**今天只有 home 的布局 dataset 在用**；`integrations/` 与 `apps/` 里
`provideDataset` 的调用数**当时是 0**（`grep -rn "provideDataset" integrations/ apps/`）；
2026-11-18 起东财注册了**六张**（`hot-stocks` / `hot-sectors` / `limit-up` /
`capital-flow` / `calendar` / `ma`，见 §8 批次 1 与 Batch 2），Viben 又注册了
**一张**（`viben:today`，上游是 Viben 的动态流 `api/moments/feed?feed_type=latest`，
60s 轮询；见 Batch 2 Task 5）；腾讯注册了**两张**（`tencent:index-quotes` /
`tencent:turnover`），新浪注册了**一张**（`sina:global`，七个全球资产的快照）；
其余仍空。另有
`eastmoney:data-center`：它**没有 dataset**，是静态入口卡（Batch 2 Task 4），不占
dataset 面。

而首页已经预先写好了 **10 张卡的期望目录**
（[catalog.ts](../../packages/dsh-invest-home/src/shared/catalog.ts#L19-L104)）：
`viben:today`、`eastmoney:hot-stocks|hot-sectors|limit-up|capital-flow|ma|calendar|data-center`、
`tencent:turnover|global`。**10 张已全部交付**：东财 7 张（6 张带 dataset，
`eastmoney:data-center` 是无 dataset 的静态入口卡，整卡与四个入口都切到行情页）+
Viben 1 张（`viben:today`，社区动态流，卡片与详情都在 Viben 包里）+
腾讯 2 张（`tencent:turnover` 两市成交额逐日趋势；`tencent:global`「全球机会」的
卡片与详情在腾讯包里，dataset 指向新浪的 `sina:global` —— 卡片 id 保留 seed 的名字，
**数据来自新浪、不是腾讯**，且不带 seed 的 `{ limit: 20 }`）。

> **这就是最短路径**：不加包、不改契约，把这些 dataset 的 `read()` 写出来。

## 3 · 十五层覆盖对照

以 `a-stock-data` 的 15 层 / 87 端点为准（[SKILL.md](../../.agents/skills/a-stock-data/SKILL.md)）：

| 层 | 现有落点 | 缺 |
|---|---|---|
| 1 行情 | 腾讯日周月/分钟 + 五档；东财/交易所 ETF 日线 | 逐笔、全市场当日截面、hfq/不复权、复权因子 |
| 2 研报 | 东财「机构观点」标题/机构/评级 + 东财口径盈利预测 | 研报 PDF、同花顺一致预期、NL 检索 |
| 3 信号 | 「所属板块」「核心题材」 | 资金流、北向、龙虎榜、解禁、行业/板块资金流 |
| 4 资金面 | 股东户数、十大流通股东、分红 | 两融、大宗、120 日资金流、筹码分布、ETF 份额 |
| 5 新闻 | 东财个股新闻 | 财联社、全球 7×24、华尔街见闻、新闻联播 |
| 6 基础 | F10 15 段（含主要指标/主营构成） | 三表全文、估值历史、上市退市日、ST、申万变迁 |
| 7 公告 | F10「最新公告」5 条 | 全文检索、PDF、按日翻页 |
| 8 打板 | — | 涨停/炸板/跌停/昨涨停/情绪五件套 |
| 9 ETF 期权 | — | 合约清单、T 型报价、希腊字母 |
| 10 舆情 | — | 互动易、上证 e 互动、热榜/人气榜 |
| 11 宏观利率 | — | 社融、PMI、中债曲线、FR/FDR、LPR、宏观日历 |
| 12 指数日历 | 指数 K 线；手写休市日 | 成分/权重/估值、官方日历生成 |
| 13 期货 | — | 日行情、期权、持仓排名、主力连续 |
| 14 事件 | — | 业绩预告/调研/增减持/回购/质押/新股 |
| 15 可转债 | — | 全表（**没有 `convertible` 家族**，身份模型装不下） |

按端点估，约 20 条有落点（≈23%），且集中在第 1 层。

## 4 · 能加的功能，按改动半径分四档

### A 档 · 零契约改动（今天就能做）

| 功能 | 落在哪 | 对应层 |
|---|---|---|
| 涨幅榜 / 热门股 | `dataset` | 3 |
| 行业板块涨跌 | `dataset` | 3 |
| 涨停池（含连板/封单） | `dataset` | 8 |
| 主力净流入榜 | `dataset` | 3/4 |
| 财经日历（解禁/新股/事件） | `dataset`（已交付：`eastmoney:calendar`） | 12/14 |
| 大盘成交趋势、全球指数快照 | `dataset` | 1 |
| 两融、大宗、解禁、增减持、回购、质押、调研、业绩预告 | ✅ 进 `profile`（**合并**语义：段落拼接，东财 F10 不会被挤掉） | 3/4/14 |
| 三表、估值历史、筹码分布、ETF 份额、ST、行业变迁、可转债条款 | 同上（文档类都进 `profile`） | 4/6/15 |
| 公告（`kind: 'announcement'`）、研报（`kind: 'research'`） | `detail.news` —— **`NewsItem.kind` 已经声明了这两个值，全仓库没有一处产生它** | 2/7 |
| 期权合约清单 | `catalog` + `contract{strike,right,expiry}` | 9 |
| 单合约期货 | `catalog` + `history`（`future` 家族 + 到期日） | 13 |

### B 档 · 新包，但仍用现有面

公告/互动、研报/一致预期、ETF 期权、期货、利率、宏观、指数成分、全球行情。

单个 provider 的工序是固定的（`locale/` + README + CHANGELOG + 契约用例 +
`check:all` + e2e）。体量参考现有包：资讯类约 1.6k 行，带目录+历史的 1.4k–3k 行。

### C 档 · 要扩端口（真实阻塞）

1. **二进制**：`FetchJson` 只回 JSON 或 UTF-8 文本
   （[index.ts:270-282](../../packages/dsh-invest/src/host/feed/index.ts#L270-L282)），
   非 JSON 时 `body` 是**字符串**。⇒ 通达信盘后包（zip）、中证/国证/社融（xls）、
   公告 PDF 全部过不了闸。
2. **非 UTF-8**：`response.text()` 一律按 UTF-8 解码。新浪 / 同花顺 / 腾讯
   `qt.gtimg.cn` 是 GBK —— **数值没问题，中文名必然是乱码**。腾讯 depth 的名字
   只能绕道 `fqkline` 拿，注释里就是这么写的。
3. **GBK 页面**挡着同花顺一致预期、财联社快讯、新浪研报列表：出站口按 UTF-8 解码，
   中文表头必乱。解法是一个按指定编码解码的选项（不动 JSON 路径），一个参数解锁三类源。
4. **同花顺财务三表（`api/stock/finance/{code}_*.json`）虽然返回 JSON，但不建议接**：
   真实响应是「JSON 字符串里再套一层 JSON」的 `flashData`，`title` 是行名 + 格式标记、
   `report` 是按**行**转置的 100+ 期矩阵，单元格是**展示字符串**（`667.17亿` /
   `9741.38万`）并夹着 `false` 哨兵。行与 `title` 的对齐只能靠猜（实测里存在量级
   相差一倍的多个同名列），错一行的表现是「把净利润画成营业收入」而**不会报错**。
   而东财 F10 已经有「主要财务指标」9 期 —— 收益低、风险高，暂不接。
4. 凭据面**不是**阻塞：`credentialStore` / `credential-ref` 已经落地
   （[17 §5.4](./17-data-source-plugins.md)），FMP 就是活样本。

### D 档 · 要扩身份模型（建议先不做）

| 缺 | 后果 | 现在的替代 |
|---|---|---|
| `SeriesKind` 只有 `'trade'` | 资金流/两融/估值这类**曲线**没有位子 | `dataset` 返回数组，前端画 sparkline |
| `MarketFamily` 没有 `convertible`/`bond`/`macro` | 可转债、国债、宏观指标装不下（`assetClass` 有这些值，family 没有） | `dataset` 列表 + `detail.profile` |
| `future` 家族要求 `expiry` 必填 | **主力连续（RB0/CU0）无法诚实表达** | 只做单合约；连续合约走 `dataset` |

三条都不是「今天不做就卡住」：`dataset` 能兜住数据，代价是丢掉 K 线该有的
（复权、周期、湖、图表）。真要上图表再动身份模型。

## 5 · provider 短名单

| 优先级 | 包 | 接哪几个面 | 源 / 门槛 |
|---|---|---|---|
| **P0** | *不加包* | 东财 +若干 `dataset`；腾讯 +2 | 东财 clist/push2ex 都是 GET JSON；**串行 1 请求/秒要自己做**（`EgressPort` 只管单次出站） |
| **P1** | `provider-cninfo`（✅ 公告已落） | **`announcements` section**（不是 `news`：同 section 多 provider 是回退链） | 巨潮 POST form；orgId 表缓存一次；PDF 只给链接 |
| **P1** | `provider-ths`（✅ 热榜 + 北向 + 涨停揭秘已落） | 三个 `dataset`：人气热榜（题材归因）、北向分钟（深股通只回很短一段，带 `partial`）、涨停池（封板率/炸板/跌停）；一致预期仍卡在 GBK 页面 | 见 C 档 2：要接 GBK 源得先给端口加编码参数 |
| **P1** | `provider-sina-option` | catalog(合约) + history(合约 K 线) + `contract` | **唯一能用现有身份模型直接开的新品种** |
| **P2** | `provider-cffex` / `shfe` | `dataset`(日行情/持仓排名) + 单合约 history | 主力连续卡在 D 档 |
| **P2** | `provider-chinabond` / `stats` | `dataset`(曲线/PMI) | 社融 xls 卡在 C 档 1；PMI 是 HTML 文本可做 |
| **P2** | `provider-yahoo` | catalog + history（全球股票/指数/汇率） | 零 key、零依赖，直接打 `v8/finance/chart` |
| **P2** | `provider-kalshi` | 照抄 polymarket 六个面 | 预测市场第二家 |
| **已落** | `provider-tushare`（✅ 目录 / 日周月 K 线 / 七个 dataset） | catalog + history(`1d`/`1w`/`1M`，`qfq`/`hfq`) + dataset（估值/三表/财务指标/资金流/龙虎榜/股东户数/分红） | POST + token 走 manifest 的 `EgressPort`；**门槛是积分**：目录/复权/周月线/基本面 2000 积分（日线 120 起）。实测没有权限时上游回 `code 40203` + 「没有接口访问权限」 |
| — | 北交所 | **不用加包** | 先修 §7.1 |

## 6 · 负清单（先别加，附理由）

| 不加 | 理由 |
|---|---|
| `baostock` / `mootdx` | TCP 二进制 ⇒ 过不了 `EgressPort`（C 档 1）。要接必须先加 socket 端口（[17 U-37](./17-data-source-plugins.md#u-37)）；收益（估值历史/ST）用东财 JSON 就能替代 |
| 通达信盘后包 | zip ⇒ C 档 1；全市场快照用东财 clist 更省事 |
| `AkShare` | Python，无 npm 包；只能当端点清单参照 |
| `iwencai` | 唯一能力是 NL 搜索，要 key + 专用 header；价值低于成本 |
| 雪球 / 网易 / 和讯 | `a-stock-data` 自己标了「已死透」 |
| 逐笔 / Level-2 / 资金流（详情面板内） | 详情面板的设计文档明确列进**非目标**（[§非目标](../superpowers/specs/2026-11-06-stock-detail-panel-design.md#L84)）。要加属于**推翻已记录的裁定**，得单独讨论，不能顺手塞进 `profile` |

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

### 7.4 复权:声明了却拿不到（**已修**）

原状：`caps.adjust` 只声明 `['qfq']`，URL 里的 `qfq` 是硬编码，`q.series.adjust` 被忽略 ——
契约写着 `adjust` 可选、实现不读它。核心今天只投影一个默认值
（[project.ts:151-152](../../packages/dsh-invest/src/host/invest/project.ts#L151-L152)），
所以当时**没有用户可见的损失**，是「caps 与实现不一致」。

2026-11-18 接通：`fetch` 读 `q.series.adjust`（缺省 `qfq`）拼上游参数，
`parseTencent` 按 `qfq*` / `hfq*` / 裸 key 选列，caps 声明 `['qfq','hfq']`
（**第一项仍是默认**，所以图表默认画前复权）。
**`none` 故意不声明**：核心的挑法是「有 none 就先取 none」
（[project.ts:152](../../packages/dsh-invest/src/host/invest/project.ts#L152)），
声明它会把图表默认翻成不复权、除权日出现跳空 —— 那是行为变更，不是修 bug。
要取不复权得先改核心的默认值策略。

### 7.5 ETF 没有湖（**已补**）

原状：`eastmoney` 的 manifest 只有 catalog/history/detail；腾讯湖声明 `markets: ['stock']`。
⇒ 场内 ETF 的日线不进湖，离线/重启后自选看不到历史。

**2026-11-18 补齐**：`eastmoney` 新增 `lake` 切面（市场类型 `etf`，只回填日线，
`fqt=1` 前复权，只存已收线的 bar，整日口径的日历）。周/月**不进湖** —— 那是上游
聚合口径，与日线混存会出现两套数。

## 8 · 落地顺序

| 批次 | 内容 | 为什么排这里 |
|---|---|---|
| **1**（2026-11-18 **已完成**） | ① §7.1 修 920；② 东财 `dataset`（hot-stocks/hot-sectors/limit-up；`capital-flow` 仍缺）；③ §7.4 接通 `adjust` 管道 | 全部零契约改动、零新包；datasets 直接决定「发现页」有没有数据 |
| **2**（进行中） | ✅ `provider-cninfo`（公告 → `announcements`；互动问答 → `profile` 合并）；✅ §7.3 日历生成脚本（2027 待官方公布后跑一次）；✅ `provider-ths` 三个 dataset（热榜/北向/涨停，一致预期仍卡 GBK）；✅ §7.5 东财湖 | 每项都能独立发布；先后按「对现有界面的增益」 |
| **3** | `provider-sina-option` → 期货 → 利率/宏观；同时评估 D 档 | 第一个新品种需要 `option` 身份的验收；D 档要看第 3 步的真实需求 |

**批次 1 的 4 个 dataset 都遵循同一条**:一次 GET、串行限流 ≥1s、`read()` 返回
`{ items: [...] }`、`params` 只有 `limit`（`date` 只给涨停池）。**不编造**：
上游空数组就是空数组，不用默认值填。

> **落地记录**（2026-11-18，同日晚些时候被并行的重构改成当前形状）：
> `src/shared/datasets.ts` 存 id/参数/载荷契约，`src/host/datasets.ts` 出数据，
> 卡片元数据经 `ctx.investHomeCards` 注册。`limit-up` 的 `date` 缺省按北京时间取今天；
> 东财 `data:null`（非交易日）折 `not-covered`、结构变化折 `upstream-error`、空池是空列表。
> `capital-flow`（主力净流入榜）不在这一批里 —— 首页 seed 仍引用它，所以那张卡等一个 provider。

## 9 · 核实方法与边界（读本文前先读这一节）

| 判断 | 依据 | 等级 |
|---|---|---|
| 13 个包、各自声明的面 | 逐包读 `src/shared/manifest.ts` 与 `src/index.ts` | **代码** |
| `dataset` 面已落地、零数据 provider | 读 `shared/invest/dataset.ts` + `grep -rn provideDataset integrations/ apps/`（0 命中） | **代码** |
| 首页 10 张卡的 dataset id | 读 `packages/dsh-invest-home/src/shared/catalog.ts` | **代码** |
| `NewsItem.kind` 无人产生 | `grep "kind: 'announcement'\|kind: 'research'"`（只命中类型声明） | **代码** |
| `FetchJson` 只回 JSON/UTF-8 文本 | 读 `host/feed/index.ts:270-282` | **代码** |
| `SeriesKind` / `MarketFamily` 的封闭集合 | 读 `shared/invest/identity.ts` | **代码** |
| 上游 87 端点 / 34 源 / 15 层 | `a-stock-data` V3.10.3 的 SKILL.md | **它声称**（未逐个复核可用性） |
| 各源的限流 / 封 IP / 死接口 | 同上，社区实测口径 | **它声称** |
| 「东财 1 请求/秒」 | 同上（`EM_MIN_INTERVAL`） | **它声称**，我们按更保守的 1.1s 实现 |

**未核实**:`a-stock-data` 里每个端点的**当前**可用性（它的验证日期在 2026-09~10）、
许可与 ToS（借用公开端点这件事本身按 [07 §3](./07-trust-and-roadmap.md) 的立场"是借来的"）。
接入任何一个源之前，按 [17 §2](./17-data-source-plugins.md) 的三道闸自己过一遍。
