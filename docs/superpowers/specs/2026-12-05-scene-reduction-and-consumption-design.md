# 数据供给 ⇄ 前端消费：覆盖面审计与场景归约

**Status:** ready-for-human
**Date:** 2026-12-05
**上游依据:** [22 数据覆盖路线图](../architecture/22-data-coverage-roadmap.md)（我们有什么）、
[scenes 技能参考](../../.dsh/skills/writing-dsh-invest-provider/references/02-provide-data/scenes.md)（scene 契约）、
[17 数据源插件](../architecture/17-data-source-plugins.md) §3.0（各包的注册面）。

> 本文回答两件事：**加了这么多数据源，前端到底用到了多少**；**哪些同质供给应该用 scene 归约**。
> 「有多少数据」不是本文要说的 —— 那是 22 号路线图的活。
>
> **2026-12-07 落地**：详情页的成分股、财务、分红、龙虎榜、两融、涨停池，以及 ETF 持仓、
> 股东户数、个股四榜都已归约为 scene；应用客户端不再直订这些槽位的候选 dataset id。
> 剩余直订只保留单源数据与后端选源门面（见 `tests/build/application-dataset-ids.spec.ts`）。

---

## 0 · 审计方法（可复现）

不靠数文件名，靠**把每个 provider 的 `apply` 跑一遍**收注册账本：

```bash
# 对每个 integrations/dsh-invest-provider-*/lib/index.js 造一个最小 ctx：
#   provideVenues / provideDatasets / provideSceneBinding / investHomeCards.register
# 记下它注册的 dataset id、scene 自荐、首页卡片 dataset。
node scripts/…   # 脚本见本节末尾（一次性，未入库）
```

消费侧则是静态扫 `packages/**/src/{client,host,shared}` 与 `apps/`，把**定义方包以外**
出现的 dataset id 字面量算作消费；scene 自荐与首页卡片另算两条独立通道。

三个口径：

| 口径 | 含义 |
|---|---|
| **scene** | 应用声明的场景，provider 自荐（26 个 dataset 走这条） |
| **card** | 首页卡片 `dataset: { id }`（16 个，与 scene 有重叠） |
| **client** | 客户端/宿主直接订阅这个 id（62 个） |

一次性收集脚本（结论已写进本文，脚本不入库）：

```js
// 对每个 provider：import lib/index.js → apply(fakeCtx) → 收集 ids/scenes/cards
// fakeCtx 需要：logger()、effect(run)、inject(deps, cb)、get(name)
//   get('investHomeCards') 返回 { register(ctx, card) }  —— 注意是**两参**，
//   eastmoney 等包按 register(ctx, card) 调用，只接一个参数会收不到卡片（本文初稿踩过）。
```

---

## 1 · 覆盖面（2026-12-05）

| 指标 | 数值 |
|---|---|
| provider 包 | 54 |
| 注册的 dataset | **262**（finnhub 107、eastmoney 44、lixinger 15、tushare 12、sina 9…） |
| 有前端落点 | **76（29%）** = 26 scene + 14 只走首页卡 + 36 只被客户端直连 |
| 无任何消费方 | **186（71%）**；扣掉 finnhub 的 107，**仍有 79 个** |

79 个孤儿按领域分：

| 领域 | 数目 | 典型 |
|---|---|---|
| 宏观利率 | 16 | `chinabond:yield-curve`、`chinamoney:{repo-fixing,shibor,ccpr}`、`pbc:{social-financing,money-supply}`、`nbs:{pmi,cpi,ppi}`、`fed:{h15,sofr}`、`ecb:{yield-curve,policy-rate,hicp}`、`bis:×4` |
| 期货与商品 | 14 | 五家交易所的 `futures-daily` / `option-daily` / `position-rank`、`sge:spot`、`cftc:cot`、`worldbank:commodities` |
| 事件与风控 | 11 | `eastmoney:{earnings-forecast,institution-survey,holder-trades,buyback,pledge,lockup,ipo-calendar,st-risk,monitor,anomaly,limit-pools}` |
| 加密旁路 | 7 | `defillama:×3`、`blockchain-com:×2`、`dexscreener:pairs`、`alternative-me:fear-greed` |
| 官方备胎与基础 | 12 | `sse:{margin-trading,dragon-tiger,etf-shares,e-interaction}`、`szse:{etf-shares,trading-calendar}`、`hkex:{northbound,southbound}`、`ths:{hot-reason,northbound}`、`sina:adjust-factor`、`sws:industry-history`、`tdx:daily-package` |
| 其它 | 19 | `eastmoney:lpr` / `industry-research` / `chip-distribution` / `convertible-bonds` / `symbol-trends`、`tushare:×6`、`lixinger:×6`、`fmp:index-constituents`、`sec:xbrl`、`openfigi:map`、`cboe:vix`、`forex-factory:calendar` |

结论：**数据供给已经过剩，缺的是「消费面」**。孤儿里真正该「接界面」的是宏观、期货、
事件三块；同质化的部分（同一语义有 2+ 个可互换源）才轮到 scene。

---

## 2 · 前端现在把数据用在哪

| 界面 | 数据入口 | 类型 |
|---|---|---|
| 行情页 6 个 tab | `market:a-share-indices` / `market:global` / `market:breadth` / `market:crypto-top` / `market:hk-quotes` / `market:us-quotes` / `market:etf-ranking` / `market:convertible-ranking` / `market:world-indices` / `market:index-valuation` | **scene**（`packages/dsh-invest-market/src/client/tabs/*.tsx`） |
| 详情页 17 个 tab | `sina:option-chain`、`eastmoney:stock-research`、`eastmoney:stock-ownership`、`eastmoney:stock-fund-flow`、`sina:index-constituents` / `cnindex:csi|cni` / `lixinger:index-constituents` / `eastmoney:index-constituents`、`lixinger:company-*`、`sina:world-indices`… | **dataset 直连 + 客户端手写回退** |
| 首页 10 张 seed 卡 + 6 张 provider 卡 | `eastmoney:{headlines,hot-stocks,hot-sectors,limit-up,capital-flow,ma,calendar}`、`tencent:turnover`、`sina:global`、`ths:hot-list`… | **dataset / home ranking scene** |
| 自选 / 资产 / 画布 | 报价切面（`quotes`）、K 线切面（`history`），不走 dataset | **venue** |

### 2.1 真正的问题：详情页的「客户端回退」

`packages/dsh-invest-market/src/client/detail-tabs/use-detail-sources.ts` 是一个**前端自己实现
的选源器**：按数组顺序订阅、失败换下一个、空态终态。而三张 tab 各自硬编码了来源清单：

| tab | 手写来源 | 说明 |
|---|---|---|
| `index-constituents.tsx` | `eastmoney:index-constituents` → `cnindex:csi-constituents` → `cnindex:cni-constituents` → `lixinger:index-constituents` → `sina:index-constituents` | 5 个同义源，优先级写死在客户端 |
| `fundamentals.tsx` | `lixinger:company-financials` / `company-dividend` / `company-equity-change` / `company-fundamental` | 单源，tushare 的四张表在旁边闲着 |
| `ownership.tsx` | `eastmoney:stock-ownership` | 单源 |
| `options.tsx` / `research.tsx` | 单源 | — |

这就是「同质化供给」的具体形态：**语义同一个槽位，源有 2–5 个，但选源逻辑在浏览器里**。
核心的 scene 机制本来负责这件事（可靠性/速度/新鲜度打分、粘滞、熔断、`unconfigured` 隐藏），
现在只有行情页用了它。

---

## 3 · 用 scene 归约：9 个槽位

判据（来自技能）：**应用拥有语义**、**同一固定卡片**、**provider 可互换**。不满足这三条的
不要造 scene（宏观、期货、事件是「一张面板读多份数据」，不是「一个槽位多个候选」）。

| # | scene id | 归一载荷 | 自荐来源（现状） | 消费方 |
|---|---|---|---|---|
| 1 | `instrument:index-constituents` | `{ index, date?, rows:[{code,name,exchange?,weightPercent?}] }` | `eastmoney:index-constituents`、`cnindex:csi-constituents`、`cnindex:cni-constituents`、`sina:index-constituents`、`lixinger:index-constituents`、`fmp:index-constituents`、`finnhub:index-constituents` | 详情页成分股 tab（替换 §2.1 的 5 源手写回退） |
| 2 | `instrument:etf-holdings` | `{ etf, date?, rows:[{code,name,weightPercent?}] }` | `eastmoney:etf-holdings`、`fmp:etf-holdings`、`finnhub:etf-holdings` | 详情页 ETF 持仓 tab |
| 3 | `instrument:financials` | `{ ticker, rows:[{period, revenue?, netProfit?, roePercent?, eps?}] }` | `lixinger:company-financials`（原样）、`tushare:financials`（`adapt` 利润表）；finnhub/sec 未接 | 详情页财务（**已落** 2026-12-05） |
| 4 | `instrument:dividend` | `{ ticker, rows:[{date, exDate?, dividendPerShare?, content?}] }` | `lixinger:company-dividend`（原样）、`tushare:dividend`（`adapt`） | 详情页分红（**已落** 2026-12-05） |
| 5 | `instrument:shareholder-count` | `{ market, ticker, rows:[{date, holders, changePct?}] }` | `tushare:holder-number`、`eastmoney:stock-ownership` | 详情页股东 tab（新增） |
| 6 | `instrument:pledge` | `{ market, ticker, rows:[{date, ratioPct}] }` | `lixinger:company-pledge`、`eastmoney:pledge` | 详情页质押段（新增） |
| 7 | `market:a-share-lhb` | `{ date?, rows:[{ticker,name,reason?,netBuy?,amount?}] }` | `eastmoney:lhb`（原样）、`sse:dragon-tiger`（`adapt`）、`tushare:top-list`（`adapt`） | A 股 tab「龙虎榜」卡（**已落** 2026-12-05） |
| 8 | `market:a-share-margin` | `{ date, rows:[{ticker, name, marginBalance, marginBuy?, shortBalance?}] }` | `sse:margin-trading`（`adapt`；深交所源接上后加进 `order`） | A 股「大盘」段「两融」卡（**已落** 2026-12-05） |
| 9 | `market:northbound` | `{ date, markets:[{id,turnover,tradeCount?}], topActive? }` | `hkex:northbound`（官方日度）；`ths:northbound` 是分钟序列，先不绑 | A 股 tab 新增「北向」卡 |

**为什么是这 9 个**：每个都满足「同一张卡 / 同一组参数 / 源可互换」；且除 1/3 外
目前没有任何消费方，改载荷零破坏。行情页已有 10 个 scene，本次是把它扩到详情页与 A 股榜单。

---

## 4 · 关键约束：`adapt` 只是「一次映射」，不是「多源归一」

`SceneBinding` 有 `adapt`（`packages/dsh-invest/src/shared/invest/scene.ts`）：绑定可以把
dataset 的原始载荷映射成场景声明的形状，且只作用于这一次读取的返回值（缓存仍按原始载荷
共享）。所以 provider **可以**在不改 dataset 的情况下供一个不同形状的场景 —— 本文初稿
写成「scene 没有适配器」，是错的（2026-12-05 按代码改正）。

`adapt` 解决的是**形状差异**，解决不了**语义差异**：它拿不到 `params`，也不能挑数据子集。
所以「归一」的两条路仍是：

| 做法 | 代价 | 适用 |
|---|---|---|
| **A. 改现有 dataset 的载荷**为 scene 契约 | 破坏性；只在该 dataset 没有别的消费方时可行 | 孤儿（`sse:dragon-tiger`、`eastmoney:pledge`、`tushare:financials`…） |
| **B. 新增一个 scene 形状的 dataset** | 数据读两遍（同一份上游）；但不动旧契约 | 已有别的消费方（`tushare:top-list` 已服务 `home:ranking:*`；`eastmoney:stock-ownership` 服务详情页四张子表） |
| **C. 用 `adapt` 映射** | 一次纯映射；形状差异能吃掉，字段语义差异吃不掉 | 同一语义、字段名/可选项不同（成分股的 `market` vs `exchange`） |

本计划的取舍：

- 1/2/4/5/6 走 **A**（这些 dataset 的载荷本来就没别人用；改完即 scene 契约）。
- 3 走 **A**，但 `sec:xbrl` 是单指标口径，先不绑，避免为凑数把契约做脏。
- 7 走 **B**：`eastmoney:lhb` 可改（孤儿），`sse:dragon-tiger` 新增 `sse:lhb` 归一 dataset
  （保留原始文本口径给需要席位的页面），`tushare:top-list` 另增 `tushare:lhb`。
- 8 走 **B**：`sse:margin-trading` 已是可用口径（改它即可），`eastmoney:stock-ownership`
  需要先拆出 `eastmoney:margin`（它现在是 margin/block/top/holderNum/dividend 的并集）。
- 9 先只绑 `hkex:northbound`（官方口径）；`ths:northbound` 要先把分钟序列归约成当日累计，
  属另一件事，**不为了凑候选而绑**。

---

## 5 · scene 不适合的那一半：消费面

宏观（16）、期货（14）、事件（11）、加密旁路（7）不是「多候选」，是「多数据源的组合面板」。
它们要的是**新的界面**，不是 scene：

| 新面板 | 读什么 | 放哪 |
|---|---|---|
| 宏观仪表盘 | `chinabond:yield-curve`、`chinamoney:{repo-fixing,shibor,ccpr}`、`pbc:{social-financing,money-supply}`、`nbs:{pmi,cpi,ppi}`、`fed:h15`、`ecb:*`、`bis:*` | 行情页新增「宏观」tab（单页多卡，每卡一份 dataset） |
| 期货面板 | 五家交易所的 `futures-daily` / `option-daily` / `position-rank`、`sge:spot`、`sina.futures`（venue） | 行情页「期货」tab |
| 事件日历 | `eastmoney:{earnings-forecast,institution-survey,holder-trades,buyback,pledge,lockup,ipo-calendar}` | 详情页「事件」tab（按 ticker 过滤）+ 首页一张日历卡 |
| 风控面板 | `eastmoney:{st-risk,monitor,anomaly,limit-pools}` | A 股 tab 的「风险」分区 |
| 加密旁路 | `defillama:*`、`blockchain-com:*`、`dexscreener:pairs`、`alternative-me:fear-greed` | 加密 tab 的补充卡（优先级最低） |

---

## 6 · 实施顺序（按「去重 × 已有界面」取）

1. **`instrument:index-constituents`** —— 5 个源里有 3 个是孤儿，客户端手写回退可删；
   风险最低、收益最直观。**已落（2026-12-05）**：场景声明 + 5 家自荐 + 详情 tab 迁移 + 
   `use-detail-sources.ts` 删除。`fmp` / `finnhub` 的美股成分源仍未接（它们的载荷是 
   `{ etf/index, holdings }` 形状，需要 `adapt` 才能进同一个契约）。
2. **`instrument:financials` + `instrument:dividend`** —— 详情页财务 tab 目前只有理杏仁；
   tushare（免费、需积分）与 finnhub（美股）接上后，A 股用户不强依赖 Token。
3. **A 股 tab 三张新卡 + 三个 scene**（龙虎榜 / 两融 / 北向）—— **7 已落**（2026-12-05，
   场景 + 三家绑定 + 卡片 + 模块开关）；8 需要先把 `eastmoney:stock-ownership` 拆出
   `eastmoney:margin`，9 只绑 `hkex:northbound`。
4. **`market:a-share-limit-up`**（涨停池：东财 + 同花顺，文字/数字连板联合类型）—— **已落**（2026-12-05）。
5. **宏观仪表盘** —— 16 个孤儿里最有价值的一批；先是只读卡，不做图表。
6. **事件日历 / 风控面板** —— 11 个孤儿；与详情页「按 ticker」形态一起设计。

每一步的验收沿用 scene 自检：`GET /dsh-invest/scenes` 能看到候选、帧上有 `source`、
`unconfigured` 时卡片隐藏、`not-covered` 不进熔断。

---

## 7 · 不做

- **不给每张卡造 scene**：只有「多候选 + 应用语义」才建。
- **不为「用起来」把 dataset 塞进首页**：首页卡片是运营位，不是数据目录。
- **不把 scene 当 dataset 注册**（同名两面）。
- **不为了凑候选绑不可互换的源**（北向分钟 vs 日度、五家交易所的日行情）。

---

## 8 · 附录：孤儿清单（2026-12-05，186 个，finnhub 107 略）

`alternative-me:fear-greed`、`bis:{credit-gap,house-price,policy-rate,reer}`、
`blockchain-com:{chart,stats}`、`cboe:vix`、`cffex:{option-daily,position-rank}`、
`cftc:cot`、`chinabond:yield-curve`、`chinamoney:{ccpr,repo-fixing,shibor}`、
`czce:{option-daily,position-rank}`、`defillama:{chain-tvl,chains,stablecoins}`、
`dexscreener:pairs`、`eastmoney:{buyback,chip-distribution,convertible-bonds,earnings-forecast,holder-trades,industry-research,institution-survey,limit-pools,lpr,monitor,pledge,st-risk,symbol-trends}`、
`ecb:{hicp,policy-rate,yield-curve}`、`fed:{h15,sofr}`、`fmp:index-constituents`、
`forex-factory:calendar`、`gfex:{futures-daily,option-daily}`、`hkex:{northbound,southbound}`、
`ine:{option-daily,position-rank}`、`lixinger:{company-announcement,company-pledge,company-profile,fund-dividend,index-candlestick,index-profile}`、
`nbs:{cpi,pmi,ppi}`、`openfigi:map`、`pbc:{money-supply,social-financing}`、`sec:xbrl`、
`sge:spot`、`shfe:{option-daily,position-rank}`、`sina:adjust-factor`、
`sse:{dragon-tiger,e-interaction,etf-shares,margin-trading}`、`sws:industry-history`、
`szse:{etf-shares,trading-calendar}`、`tdx:daily-package`、`ths:{hot-reason,northbound}`、
`tushare:{daily-basic,dividend,fina-indicator,financials,holder-number,moneyflow}`、
`worldbank:commodities`。
