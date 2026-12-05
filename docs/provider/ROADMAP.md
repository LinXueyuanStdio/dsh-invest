# 新建 provider 路线图

**Status:** ready-for-agent
**Date:** 2026-11-28
**维护:** 领走一张卡就改它自己的状态行与 §3 的总表（两处一起改，别只改一处）。
**上游依据:** [22 数据覆盖路线图](../architecture/22-data-coverage-roadmap.md)（我们缺什么）、
[17 数据源插件](../architecture/17-data-source-plugins.md)（三道闸、凭据面、26 包现状）、
[Fincept 数据源盘点](../superpowers/specs/2026-11-28-fincept-provider-survey.md)（候选、端点、实测）。

---

## 0 · 怎么用这份文档

- **一张卡 = 一个包**。开工前把卡上的「开工前置」逐条过一遍；没过的卡不要开。
- **状态只有七种**：`待排期` / `待开工` / `进行中` / `已落` / `阻塞` / `待定` / `不做`。
  `待排期` = 源与面都定了但还没进批次；`待开工` = 已在本批、等人领。
  改状态必须带日期与一句证据（例：`已落（2026-12-02，check:all + e2e provider-cboe）`）。
- **包名按供应方**：`dsh-invest-provider-<供应方>`（`cftc` / `cboe` / `federal-reserve` / `ecb` / `bis` / `sec` / `worldbank`），
  不用 `macro` / `cn-macro` 这类主题名；主题只出现在插件页的**分组**里。
- **不做的事**：§7 与 [22 §6 负清单](../architecture/22-data-coverage-roadmap.md#6--负清单先别加附理由) 里列过的，
  不要因为「顺手」重新提出来；要翻案先改那两处的理由。
- 本文件只排**新建包**。往现有包上扩 dataset / venue 的活记在 §6，不占卡片。

---

## 1 · 现状（2026-12-05）

`integrations/` 有 **54 个包**（2026-12-05 新增 9 个：gfex/sge/hkex/tdx/sws/chinabond/chinamoney/pbc/nbs），一个源一个包；清单与各自声明的面见 [17 §3.0](../architecture/17-data-source-plugins.md#30-落地状态2026-11-27按代码)。

**已经铺满的**：A 股（腾讯/东财/交易所/TuShare）、港美（东财/长桥/yahoo/polygon/twelvedata/alpaca/tiingo/FMP/富途）、
加密（Binance/CCXT/CoinGecko/Polymarket）、资讯（巨潮/同花顺/新浪/CoinDesk/The Block）。

**原来的「还空着的五格」已全部填上**（2026-12-05 按代码复核）：

| 层 | 当时的空白 | 现在 |
|---|---|---|
| 11 宏观利率 | 只有东财一张财经日历 | `chinabond` / `pbc` / `nbs` / `chinamoney` + Fed / ECB / BIS |
| 13 期货 | 只有 `sina.futures` 快照 | 五家交易所 + `sge` + `cftc` + `worldbank` |
| 7 公告 | 美股公告为 0 | `sec`（EDGAR `announcements`）；**港股公告仍为 0** |
| 1 行情 | 没有波动率指数 | `cboe`（VIX 一族 history + dataset） |
| 2/6 美股基本面 | 只有 FMP（要 key） | `sec:xbrl` 免费口径 |

⇒ 下一批**不再按「空白层」选**，而是按「技能对照出来的细口子 + 首发源」选（§3 的 P1-扩展与 P1 新包）。

**现在的真空白**（只剩三处）：

| 缺口 | 影响 | 落点 |
|---|---|---|
| 港股公告 | 有港股权限的四个包（longbridge / eastmoney.hk.stock / yahoo.hk / futu.hk）都没有 `announcements` | 新包 `provider-hkexnews` —— **当前阻塞**（披露易要会话 Cookie，出站口没有这个面） |
| 官方两融 / 龙虎榜备胎 | 东财 WAF 一封就成片失联，没有独立降级路径 | 扩 `sse` / `szse` |
| 中国结算首发源 | 质押只有理杏仁（要 Token），东财是转口 | 新包 `provider-chinaclear`（待实测文件形态） |

---

## 2 · 排序原则

1. **免 key 优先**：keyed 源是冗余与质量升级，不是前置条件（22 §4 D1）。
2. **落已有面优先**：`dataset` > `detail` > `history`。不为一个数据点扩身份模型（`SeriesKind` 只有 `trade`）。
3. **空白层优先**，且先补「整层没有」的（11 宏观利率），再补「只有一角」的（13 期货、7 美股公告）。
4. **一包一供应方，不按主题聚合**：Fed / ECB / BIS 是三张卡，不是一张 `macro`；
   哪怕形状相同、都免 key、都没有市场轴。同一个供应方的多个 API 才算一包（H.15 与 NY Fed 的 SOFR/EFFR 同属联邦储备系统）。
5. **AGPL 红线**：Fincept 是 AGPL-3.0，我们的包是 MIT —— 端点是线索，代码重写（见盘点文档 §1.3）。
6. **先易后难**：第一批的前两张卡刻意选小包，用来各验证一种「新包形态」（dataset-only / history-only）。

---

## 3 · 总表

| 优先级 | 包 | 面 | 数据 | 源 | key | 层 | 状态 |
|---|---|---|---|---|---|---|---|
| **P0** | `provider-cftc` | dataset ×1 | 期货持仓（COT） | CFTC Socrata | 免 | 13 | **已落**（2026-11-28，check:all + 真实读取三份报表） |
| **P0** | `provider-cboe` | history venue ×1 + dataset | 波动率指数日线 | CBOE CDN CSV | 免 | 1 | **已落**（2026-11-28，46 用例 + 真实读取） |
| **P0** | `provider-federal-reserve` | dataset ×2 | 国债曲线 + SOFR/EFFR | Federal Reserve · NY Fed | 免 | 11 | **已落**（2026-11-28，29 用例 + 真实读取） |
| **P0** | `provider-ecb` | dataset ×3 + venue ×1 | 欧元区利率 / HICP / 欧元外汇 | ECB SDMX | 免 | 11 | **已落**（2026-11-28，25 用例；HICP 上游停用待跟进；另加 `ecb.fx` 外汇参考汇率） |
| **P0** | `provider-bis` | dataset ×4 | 政策利率 / 信贷缺口 / 房价 / REER | BIS SDMX | 免 | 11 | **已落**（2026-11-28，18 用例 + 真实读取） |
| **P0** | `provider-worldbank` | dataset ×1 | 商品月度价（1960 起） | World Bank Pink Sheet | 免 | 13 | **已落**（2026-11-28，22 用例 + 真实读取） |
| **P0** | `provider-sec` | detail venue + dataset | 美股公告 + XBRL | SEC EDGAR | 免 | 7 / 6 | **已落**（2026-11-28，61 用例 + 真实读取） |
| P1 | `provider-kalshi` | venue（catalog/history/quote/detail） | 预测市场第二家 | Kalshi | 免（行情） | 21 | **已落**（2026-11-28，68 用例；执行未做） |
| P1 | `provider-defillama` | dataset ×2–3 | DeFi TVL / 稳定币 | DeFiLlama | 免 | — | **已落**（2026-11-28，22 用例） |
| P1 | `provider-dexscreener` | dataset ×1 | DEX 交易对 | DexScreener | 免 | — | **已落**（2026-11-28，16 用例） |
| P1 | `provider-alternative-me` | dataset ×1 | 加密恐慌贪婪 | Alternative.me | 免 | — | **已落**（2026-11-28，14 用例） |
| P1 | `provider-blockchain-com` | dataset ×1 | BTC 链上统计 | Blockchain.com | 免 | — | **已落**（2026-11-28，31 用例） |
| P1 | `provider-forex-factory` | dataset ×1 | 全球财经日历 | Forex Factory | 免 | 12/14 | **已落**（2026-11-28，19 用例） |
| P1 | `provider-openfigi` | dataset ×1 | 标识映射（FIGI） | OpenFIGI | 免 | — | **已落**（2026-11-28，25 用例） |
| P1 | `provider-nasdaq` | dataset | IPO / 财报日历 / 选股 | api.nasdaq.com | 免 | 12/14 | 阻塞（本机 HTTP/2 失败） |
| P1 | `provider-finnhub` | venue ×3 + dataset ×107 + 动作 + 推送 | 美股 / 外汇 / 加密的目录、K 线、报价、简况、新闻与全量基本面 | Finnhub | key | 2 | **已落**（0.2.0，185 用例）；映射见 [spec](../superpowers/specs/2026-12-01-finnhub-full-surface-design.md) |
| P1 | `provider-coinglass` | dataset | 清算 / OI / 资金费 | CoinGlass | key | — | 待定（要 key） |
| P1 | `provider-quiverquant` | dataset | 国会交易 / 合同 | QuiverQuant | key | — | 待定（要 key） |
| P1 | `provider-tradier` | execution | 美股下单 | Tradier | key | — | 待定（执行面） |
| P2 | `provider-chinabond` / `provider-pbc` / `provider-nbs` / `provider-chinamoney` | dataset ×4 | 中债曲线 / 社融 / PMI / 回购定盘利率 | 官方发布页与数据文件 | 免 | 11 | **已落**（2026-12-05） |
| P2 | `provider-gfex` / `provider-sge` | dataset ×3 | 广期所日行情与期权 / 上金所现货 | 官网数据接口 | 免 | 13 | **已落**（2026-12-05；四家交易所此前已落） |
| — | 研报 PDF / 一致预期 | 动作 + dataset 字段 | A 股研究 | 东财 | — | 2 | **已落**（2026-12-05，扩 `eastmoney` 而非新包） |
| — | `provider-hkex` / `provider-tdx` / `provider-sws` | dataset ×3（tdx 另有 venue ×1） | 北向权威口径 / 全市场日线 / 申万行业变迁 | 官方文件与接口 | 免 | 1/3/6 | **已落**（2026-12-05；tdx venue 2026-12-06 补齐） |
| **P1** | `provider-hkexnews` | detail venue ×1（`announcements`）+ dataset ×1 | 港股公告 / 业绩发布日历 | 港交所披露易（HKEXnews） | 免 | 7 | **阻塞**（2026-12-05 实测：`titleSearchServlet.do` 在无会话 Cookie 时恒回 `recordCnt=0`，`prefix.do` 却正常 → 它要 Akamai 会话；`EgressPort` 读不到响应头、也没有 cookie 罐。要么先给核心加 cookie 面，要么改用别的港股公告源） |
| P2 | `provider-chinaclear` | dataset ×2 | 股权质押（周度）/ 新增投资者数 | 中国结算官网数据栏目 | 免 | 14 / 3 | **待实测**（文件形态可能是 xls/PDF，不是接口；条款未核） |
| P2 | `provider-bse` | venue ×1（`quote`）或 dataset ×1 | 北交所全板 / 单票五档快照 | 北交所官网行情接口（匿名 Cookie） | 免 | 1 | **待实测**（`eastmoney.bj.stock` 已有 catalog/history，只缺官方五档） |
| P2 | `provider-dce` | — | 大商所官方日行情 | 大连商品交易所 | 免 | 13 | **阻塞**（首页/日行情/导出全 412；大商所品种的 K 线与实时价走 `sina.futures`） |
| P3 | `provider-cctv` | dataset ×1 | 新闻联播条目 + 文字稿 | 央视网官方发布页 | 免 | 5 | **待定**（准入放宽后技术上可行，但时政价值低、逐条正文抓取成本高，默认不做） |
| P3 | 见 §7 | — | — | — | — | — | 不做 |

---

## 4 · P0 卡片

### 4.1 `provider-cftc`

**一句话**：把 CFTC 的持仓报告（COT）落成一个 `dataset`，补上期货那格「只有日线、没有持仓」的一角。

| 项 | 值 |
|---|---|
| 面 | `dataset` ×1：`cftc:cot` |
| 上游 | `publicreporting.cftc.gov`（Socrata），7 张报表 id 见盘点 §4.2 |
| 参数 | `market`（合约）、`report`（legacy / disaggregated / tff / supplemental）、`date`（缺省最近一期）、`limit` |
| 形状 | `{ report, date, rows: [{ market, reportDate, openInterest, commercialLong, commercialShort, nonCommercialLong, nonCommercialShort, … }] }` |
| 坑 | ① 周频（周五发布），不是 K 线；② `$where` 要 encode；③ 无 token 有隐性限流 → 包内串行 + 缓存最近一期；④ 市场名带交易所后缀，别模糊匹配 |
| 验收 | `CRUDE OIL` 的 legacy 报表返回当周 commercial long/short，行数 > 0，日期是最近一个周五 |
| 依赖 / 体量 | 零依赖；500–700 行（参照 `ths` 635） |
| 开工前置 | 无（实测 200） |

**为什么排第一**：它是「dataset-only 新包」最短的闭环 —— 没有市场轴、没有目录、没有 K 线，正好先把包骨架、注册、`/dsh-invest/datasets` 读路径跑通。

**状态**：已落（2026-11-28）。`cftc:cot` 支持 legacy / disaggregated / TFF；三份报表都在真实上游验证过（2026-11-17 一期），包内 14 个用例。

### 4.2 `provider-cboe`

**一句话**：CBOE 的指数日线 CSV 落成一份 history-only venue，再配一个横截面 dataset。

| 项 | 值 |
|---|---|
| 面 | `history`-only venue `cboe`（`assetClass: 'index'`、`family: 'stock'`、`1d`、`adjust: 'none'`）+ `dataset` ×1 `cboe:vix`（VIX 一族的最新值与近期变化） |
| 上游 | `cdn-api.cboe.com/api/global/us_indices/daily_prices/{SYMBOL}_History.csv`（直接用最终主机；`cdn.cboe.com` 同一路径会先回 307） |
| 发布方 | **Cboe Global Markets** —— VIX / VVIX / SKEW 等指数的管理人，自己计算、自己发布（首发源，不是转载） |
| 数据性质 | 指数日线 OHLC（不是期货、不是波动率衍生品报价）；VIX 从 1990 起，VVIX/SKEW/VIX3M/VIX9D/VIX1D 各自起点 |
| 坑 | ① 用最终主机避免 307 依赖；② 只有日线，别声明分钟；③ `delayed_quotes` 与 VX 曲线被 Cloudflare 挡（403），不要接；④ 每个 symbol 接之前逐个探活 |
| 验收 | 图表选 `cboe:VIX` 日线返回 > 5000 根；2020-03-16 收盘 82.69（±0.01） |
| 依赖 / 体量 | 零依赖；约 900 行（含 venue + 解析 + 46 个用例） |
| 状态 | **已落**（2026-11-28）：46 个用例（含 conformance）；VIX 9326 根、2020-03-16 = 82.69；`cboe:vix` 的 VIX = 23.81 @ 2026-11-27 |
| 实测补丁 | **VVIX / SKEW 的 CSV 只有 `DATE,VVIX` 两列**（没有 OHLC），解析器按表头自适应；两列文件把四个价都取收盘价，不编造日内振幅 |

**为什么排第二**：验证另一种形态 ——「history-only venue + 重定向」，比 catalog/history 全切面的包轻得多。

### 4.3 `provider-federal-reserve`

**一句话**：美国国债曲线（H.15）+ SOFR/EFFR，两个 dataset 一个包。

| 项 | 值 |
|---|---|
| 面 | `dataset` ×2：`fed:h15`、`fed:sofr` |
| 上游 | `federalreserve.gov/datadownload/Output.aspx?rel=H15…`（11 个期限的宽表）；`markets.newyorkfed.org/api/rates/{secured,unsecured}/…` |
| 参数 | `fed:h15`：`maturity`（`1m`…`30y`，缺省 `10y`）、`from` / `to`、`limit`；`fed:sofr`：`rate`（`sofr` / `effr`）、`from` / `to`、`limit` |
| 形状 | `{ readings: [{ id, label, unit, points: [{ date, value }] }] }`；H.15 只回选中的那一列 |
| 坑 | ① 前 5 行元数据、第 6 行才是表头，期限要从描述里解析，`ND` 跳过；② `from` / `to` 只认 **MM/DD/YYYY**，而**百分号编码的 `/` 会回 0 字节**（查询串必须手拼，不能交给 `URLSearchParams`）；③ 0 字节有两种含义（空区间 / 上游抖动）→ 读两次再认空；④ 整表 1 MB → 默认一年窗口 |
| 验收 | 10Y 最近一期与财政部当日一致；`fed:sofr` 最近 30 个交易日 |
| 依赖 / 体量 | 零依赖；约 600 行 |
| 状态 | **已落**（2026-11-28）：29 个用例；10Y 2026-11-25 = 4.85 与财政部逐位一致 |

### 4.4 `provider-ecb`

**一句话**：欧元区收益率曲线、关键利率与 HICP 同比，以及可画图的欧元参考汇率。

| 项 | 值 |
|---|---|
| 面 | `dataset` ×3：`ecb:yield-curve`、`ecb:policy-rate`、`ecb:hicp`；venue ×1：`ecb.fx`（catalog + history，日线） |
| 上游 | `data-api.ecb.europa.eu/service/data/{flow}/{key}?format=csvdata` |
| 参数 | `ecb:yield-curve`：`maturity`（`2Y` / `5Y` / `10Y`）；`ecb:policy-rate`：`rate`（`MRO` / `DFR` / `MLF`）；`ecb:hicp`：`area`（缺省 `U2`）；三者都有 `from` / `to` / `limit` |
| 形状 | `readings` 同 4.3；series key：`YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y`、`FM/B.U2.EUR.4F.KR.DFR.LEV`、`ICP/M.U2.N.000000.4.ANR`；`ecb.fx` 的 K 线来自 `EXR/D.{CUR}.EUR.SP00.A`，交叉盘由两条欧元序列相除 |
| 坑 | ① `FM` 的 FREQ 必须是 **`B`**，写 `F` 会 404；② `csvdata` 行里有引号包住的逗号 + CRLF，不能 `split(',')`；③ 不带 `lastNObservations` 会回整段历史（约 5 MB）；④ **`ICP` 数据流已被上游停用**（最新观测 2025-12），新 HICP flow 待跟进（§10） |
| 验收 | 10Y 有最近值；DFR 与 ECB 官网一致；HICP 有 2025-12 及以前 |
| 依赖 / 体量 | 零依赖；约 550 行 |
| 状态 | **已落**（2026-11-28）：25 个用例；10Y 2026-11-26 = 3.3053、DFR 2.5；HICP 停在 2025-12（上游停用） |

### 4.5 `provider-bis`

**一句话**：央行政策利率、信贷缺口、房价与实际有效汇率。

| 项 | 值 |
|---|---|
| 面 | `dataset` ×4：`bis:policy-rate`、`bis:credit-gap`、`bis:house-price`、`bis:reer` |
| 上游 | `stats.bis.org/api/v1/data/{flow}/{key}/all?format=csv&lastNObservations=N` |
| 参数 | 每个 dataset 都是 `area`（`^[A-Z]{2,3}$`，缺省 `US`；`XM` = 欧元区）+ `limit`（1–500，缺省 60） |
| 形状 | `readings` 同 4.3；`credit-gap` 一次回 3 条（HP 趋势 / 实际比率 / 缺口），`house-price` 回实际 + 名义两条，`id` 就是上游 series key |
| 坑 | ① 旧 flow 名 `WS_CRD` / `WS_HP` / `WS_REER` 现在都 404，用 `WS_CREDIT_GAP` / `WS_SPP` / `WS_EER`；② `lastNObservations` 按**序列**算，不是按行数；③ 缺测值写成 `NaN`，不能当 0；④ 区域不存在也回 404（与 flow 改名同码，折 `not-covered`） |
| 验收 | 政策利率 US 有最近一期；credit-gap 的 `CG_DTYPE=C` 是真缺口 |
| 依赖 / 体量 | 零依赖；约 500 行 |
| 状态 | **已落**（2026-11-28）：18 个用例；US 政策利率 3.875 @ 2026-11-24 |

> **核心侧分组**：`macro`（宏观：`federal-reserve` / `ecb` / `bis`）与 `futures`（期货：`cftc` / `worldbank`）是两个独立分组，都已落地，不合并。

### 4.6 `provider-worldbank`

**一句话**：World Bank Pink Sheet 的商品月度价，1960 年至今，补商品长期序列。

| 项 | 值 |
|---|---|
| 面 | `dataset` ×1：`worldbank:commodities` |
| 上游 | `thedocs.worldbank.org/…/CMO-Historical-Data-Monthly.xlsx`（页面正则找链接） |
| 发布方 | **World Bank** —— Pink Sheet 的发布方；价格汇编自市场报价（官方统计口径，不是交易所行情） |
| 数据性质 | 商品月度价（70+ 品种，1960 起，名义美元；另有 2010=100 的指数页签） |
| 参数 | `group`（energy / metals / agriculture / fertilizers / index）、`commodity`、`from` / `to`、`limit` |
| 形状 | 月度 `[{ month, value }]`，70+ 品种 |
| 坑 | ① 走 `binary: true` + `xlsx`（SheetJS），抄 `cnindex`；② 工作簿 5 个页签（Monthly Prices / Monthly Indices / Description / Index Weights / Mismatch Details），表头各自不同；③ 月度不是 K 线，只能走 dataset 的 sparkline；④ `Monthly Prices` **没有分组列**（分组只写在 Description 页签的小标题里）→ 包内维护一张关键词表；⑤ 缺值有 `…` / `...` / 空单元格三种写法，一律跳过 |
| 验收 | 取 `energy`，Brent 覆盖 1960-01 至最近一个完整月，首行不丢 |
| 依赖 / 体量 | `xlsx`（`cnindex` 已在用；`verify-pack` 的依赖断言要跟着改成允许 `xlsx`）；约 900 行 |
| 状态 | **已落**（2026-11-28）：22 个用例；Brent 802 点（1960-01 = 1.6 → 2026-10 = 125），最近三月 90.9 / 116.8 / 125 |
| 实测补丁 | 链接是**版本化 doc hash**（`-0050012026`），先 GET 页面正则找、失败才回退常量；`**` 后缀表示预报序列，只去星号 |

### 4.7 `provider-sec`

**一句话**：SEC EDGAR 落成 detail-only venue（公告 + 公司概况段）+ 一个 XBRL 单指标 dataset，让美股详情页第一次有公告。

| 项 | 值 |
|---|---|
| 面 | `detail`-only venue `sec`（`announcements` + `profile` 合并段）+ `dataset` ×1 `sec:xbrl` |
| 上游 | `data.sec.gov/submissions/CIK{cik}.json`、`data.sec.gov/api/xbrl/companyconcept/CIK{cik}/{taxonomy}/{tag}.json`、`www.sec.gov/files/company_tickers.json` |
| 形状 | 公告：`NewsFeed`（日期 + 表单类型 + accession + 原文链接）；XBRL：`(concept, limit) -> [{ end, value, fy, fp, form }]` |
| 坑 | ① **不要接 `companyfacts` 全量**（AAPL 实测 3.86 MB，我们的 `fetchJson` 全量进内存，dataset 载荷上限 512 KiB）→ 只用 `companyconcept`；② SEC 要带联系方式的 UA，用 `fetchJson` 的 `headers` 覆盖；③ Fincept 的「内部人交易」只是 Form 4 索引、「机构持仓」明确未实现 → 我们只做公告列表与原文链接；④ `accepts` 要认美股 venue 白名单（`fmp` / `fmp-1d` / `yahoo.us` / `polygon` / `twelvedata` / `alpaca` / `tiingo`）；⑤ 公告是流，游标用 accession / filingDate |
| 验收 | AAPL 详情页公告 tab 能翻页，点开是 sec.gov 原文；`sec:xbrl` 取 `NetIncomeLoss` 至少 8 个季度 |
| 状态 | **已落**（2026-11-28）：61 个用例（conformance 12 / detail 25 / xbrl 23 / index 1）；AAPL 前 100 条含 10-K/10-Q/8-K，`NetIncomeLoss` 取回 40 个点（末值 132,175,000,000） |
| 实测补丁 | ① 前 20 条以 Form 4/144 为主（AAPL 的 10-Q 在 #49），验收别写「最近 20 条含 10-Q」；② `BRK.B` 在上游是 `BRK-B`，查表做了点/连字符互查；③ Archives 链接要**去前导零**的 CIK（补零会 301）；④ UA 带 URL 会 403，必须带邮箱 |
| 依赖 / 体量 | 零依赖；900–1200 行（参照 `cninfo` 764） |
| 开工前置 | 定「美股 venue 白名单」写在哪（包里常量，还是读核心的 venue 注册表）—— 前者简单，后者会引入一次跨包读取 |

**为什么排最后**：它是这批里唯一同时碰 `detail` + `accepts` + 体积坑的包，复杂度最高；前面五张卡跑通后再做，流程最省。

## 5 · P1 卡片（按需，不排进本批）

免 key 的六张与 `provider-kalshi`（§5.1）已落（2026-11-28）；剩下两个 keyed 档（coinglass / quiverquant）与 `provider-tradier` 待定。

| 包 | 开工前置 | 验收 | 备注 |
|---|---|---|---|
| `provider-defillama` | 无 | `chains` 返回 > 100 条链，TVL 数值 > 0 | **已落**（2026-11-28，22 用例）：`chains` / `chain-tvl` / `stablecoins` 三个 dataset；不碰 `protocols` 整表（9.7 MB） |
| `provider-dexscreener` | 无 | `search?q=pepe` 返回 ≥ 5 对，含价格与流动性 | **已落**（2026-11-28，16 用例）：`dexscreener:pairs`；上游没有 `limit`，本地排序截断；端点非官方 |
| `provider-alternative-me` | 无 | F&G 最新值 | **已落**（2026-11-28，14 用例）：`alternative-me:fear-greed`；上游 `data` 倒序、`limit=0` 表示全量 |
| `provider-blockchain-com` | 无 | BTC 哈希率 / 难度 | **已落**（2026-11-28，31 用例）：`blockchain-com:stats` + `chart`；`timespan=1month` 上游 404（映射成 `1months`） |
| `provider-forex-factory` | 无 | 本周事件 > 50 条，含 impact / forecast / previous | **已落**（2026-11-28，19 用例）：`forex-factory:calendar`；14 档 impact 含 `Holiday`；15 分钟 TTL + 单飞 |
| `provider-openfigi` | 无 | `AAPL` → FIGI，`AAPL US` 能映射 | **已落**（2026-11-28，25 用例）：`openfigi:map`；wire idType 要翻译（`ISIN`→`ID_ISIN`）；`BRK.B` 走不通，用 ISIN/CUSIP |
| `provider-nasdaq` | 先解决传输（HTTP/2 失败） | IPO 日历有行 | 解决不了就标 `不做` |
| `provider-finnhub` | `FINNHUB_API_KEY` + 配置卡片 | **0.1.0 已落**（86 用例）：venue `catalog/history/quote/detail` + 四个 dataset。**全接口**（117 REST + 3 WS）的映射、结构与批次见 [spec](../superpowers/specs/2026-12-01-finnhub-full-surface-design.md) 与 [plan](../superpowers/plans/2026-12-01-finnhub-full-surface.md) |
| `provider-coinglass` | 付费 key | 清算额按币种返回 | 与 binance 永续互补 |
| `provider-quiverquant` | key | 国会交易列表 | 受众窄 |
| `provider-tradier` | key + 凭据面 | 沙箱账户余额 / 下单（paper） | 执行面，按 [06 执行](../architecture/06-plugin-contract.md) 的 adapter 形状 |

### 5.1 `provider-kalshi`（展开）

- **面（已落）**：`venue`：catalog + history（60m 原生 / 1d 本地聚合）+ quote（单标的批量）+ detail(`profile`)。
  **不做** execution / stream / lake / snapshot：行情端点公开，交易要 RSA-PSS 签名（`prediction_kalshi.py:97-110`），留给后续。
- **实测结论**（2026-11-28）：
  - 行情端点在 `api.elections.kalshi.com/trade-api/v2`，**免认证**：`/markets`（cursor 分页）、`/markets/{ticker}`、`/markets/{ticker}/orderbook`、`/series/{series}/markets/{ticker}/candlesticks`。
  - `period_interval=1440` **恒回空**；`1` / `60` 可用 ⇒ 1d 由 60m 聚合；单次 candles 上限 **5000 根**。
  - 价格是**美元字符串**（`0.0100` = 1% 概率），`volume_fp` 才是成交量。
- **状态**：**已落**（2026-11-28，68 用例）：catalog 300 行（`mve_filter=exclude`）、60m 8 根、quote `bid 0.90 / ask 0.91`；`1d` 聚合 11-27 `0.82/0.86/0.77/0.86`。
- **坑**：① 不带 `mve_filter=exclude` 时 `status=open` 前 1000 条全是 `KXMVE…` 组合，本地过滤会让目录为空；② ticker 带小数点（`…-T71249.99`），符号正则不能只收 `[A-Z0-9-]`；③ 稀疏小时只有 `previous_dollars`，不要造零振幅假 K 线；④ `previous_price_dollars="0.0000"` 是「没成交过」，不是昨收。

---

## 6 · A 股侧：已落的扩口与仍不做的

**准入标准**见 [AGENTS.md §新 provider 的准入](../../AGENTS.md) 与
[中国宏观利率 / 期货商品 / 零碎数据 源选择调研](../superpowers/specs/2026-11-28-cn-macro-futures-misc-source-survey.md)。
2026-12-05 的修订把判据从「只认静态数据文件」放宽到**发布方自己的官方渠道**（数据文件 / 官网数据接口 /
官方发布页），下表前半段就是这次翻案的落地结果 —— **旧版把它们全列成「不做」，那是过期结论**。

### 6.1 已落（2026-12-05 翻案）

| 缺口 | 落点 | 代码事实 |
|---|---|---|
| 社融、PMI、中债曲线、回购定盘利率 | `pbc` / `nbs` / `chinabond` / `chinamoney` 各 1 个 dataset | 四包都在 `integrations/`；`pbc:social-financing` / `nbs:pmi` / `chinabond:yield-curve` / `chinamoney:repo-fixing` |
| 上金所现货、广期所 | `sge` / `gfex` | `sge:spot` / `gfex:futures-daily` / `gfex:option-daily` |
| 申万行业变迁 | `sws` | `sws:industry-history` |
| 上交所 / 深交所 ETF 份额 | `sse` / `szse` | `sse:etf-shares` / `szse:etf-shares` |
| 上证 e 互动 | `sse` | `sse:e-interaction` |
| 北向权威口径 | `hkex` | `hkex:northbound` |
| 全市场单日日线（含成交额） | `tdx` | `tdx:daily-package`（provider 自带解压） |
| 研报 PDF / 一致预期 | 扩 `eastmoney` | `eastmoney:stock-research` 带 `epsThisYear/NextYear/NextTwoYears`；PDF 走 `research.download_pdf` 动作 |
| 可转债条款 / 转股价值 | 扩 `eastmoney` | `eastmoney:convertible-bonds`（status / 转股价 / 转股价值 / 溢价率） |
| 解禁、增减持、回购、调研、业绩预告、新股、ST、监控池、异动 | 扩 `eastmoney` | `lockup` / `holder-trades` / `buyback` / `institution-survey` / `earnings-forecast` / `ipo-calendar` / `st-risk` / `monitor` / `anomaly` |
| 筹码分布 | 扩 `eastmoney` | `eastmoney:chip-distribution`（本地推演，不是上游直出） |
| 龙虎榜 / 两融 / 大宗 / 股东户数 / 资金流 | 扩 `eastmoney` + `tushare` | `eastmoney:lhb` / `stock-ownership` / `stock-fund-flow` / `board-flow`；`tushare:top-list` / `moneyflow` / `holder-number` |

### 6.2 仍不做（附理由，别因为「顺手」重新提）

| 仍不做 | 理由 |
|---|---|
| 大商所官方日行情 | 首页/日行情/导出全 412；大商所品种的 K 线与实时价走 `sina.futures` |
| 单合约期货日线**序列** | 四家交易所都只有「按日全市场文件」，取一个合约一年的序列 = 250 次请求；横截面已由 `provider-{shfe,ine,czce,cffex,gfex}` 覆盖，主连由 `sina.futures` 覆盖 |
| 财联社快讯 | 第三方 + 本地签名（`md5(sha1(...))`），不是发布方自己的稳定通道 |
| 新闻联播 | 央视网是发布方、准入不拦，但时政价值低 + 逐条正文页抓取；默认不做（见 §3 的 P3 行），要翻案先改这一行 |
| LPR 首发源 | 货币网条款禁止电子抓取；现由 `eastmoney:lpr`（转口）覆盖，**必须标转口** |
| 见闻宏观快讯 | 无文档第三方接口；`eastmoney:calendar` 已用同一家的宏观日历 API |
| 百度 K 线带 MA | 与 `eastmoney:ma` 重复 |

### 6.3 既有包扩口（不占卡片，按 ROI 排）

| # | 包 | 加什么 | 层 | 状态 |
|---|---|---|---|---|
| 1 | `szse` | `szse:trading-calendar`（官方 `monthList`） | 12 | **已落**（2026-12-05，16 个用例）；空 `data` 折 `not-covered`，部分月份用 `complete` 标出。`tencent/holidays.json` 仍是数据文件（跨包调用不允许），但 2027 公布后不必再跑脚本 |
| 2 | `sina` | `sina:adjust-factor`（qfq/hfq 因子序列） | 1 | **已落**（2026-12-05，9 个用例）；个股比例口径 / 基金份额折算口径用 `mode` 区分，混杂直接折 `upstream-error` |
| 3 | `eastmoney` | `eastmoney:pledge`（`RPT_CSDC_LIST`） | 14 | **已落**（2026-12-05，6 个用例）；`ticker` 读历史 / `date` 读全市场（缺省最近一期），北交所折 `not-covered` |
| 4 | `ths` | `ths:hot-reason`（`getharden` 强势股+题材归因） | 3 | **已落**（2026-12-05，8 个用例）；上游 GBK，按 `binary: true` 取字节后自己解码 |
| 5 | `sina` | 期权链加 `month` 参数（全月份） | 9 | **已落**（2026-12-05，11 个用例）；`month=YYYY-MM` 或 `all`（前 8 个月），每行带 `month` |
| 6 | `eastmoney` | `stock-fund-flow` 加 `klt=1` 分钟口径 | 3 | 待排期 |
| 7 | `nbs` | CPI / PPI（同站「数据发布」页） | 11 | **已落**（2026-12-05，9 个用例 + 真实页面复核）：`nbs:cpi` / `nbs:ppi`；GDP 未接（季频、版式另算） |
| 8 | `chinamoney` | SHIBOR、人民币中间价 | 11 | **中间价已落**（2026-12-05，5 个用例）：`chinamoney:ccpr`，上游静态 JSON `data/fx/ccpr.json`（25 币种、最新一期）；**SHIBOR 已落**（2026-12-05，4 个用例）：`chinamoney:shibor`，上游静态 JSON `data/shibor/shibor.json`（8 期限 + 基点变动）。注：`ShiborHis` 那条 AJAX 仍只回口径列表，历史只能走页面导出的 xlsx，本包不接 |
| 9 | `pbc` | M2 / 社融存量 | 11 | **M2 已落**（2026-12-05，5 个用例）：`pbc:money-supply` 走「新闻发布」→《金融统计数据报告》正文（年份页没有货币供应量栏目）。**社融存量仍缺**（只有增量） |
| 10 | `hkex` | 南向资金 + 每日成交额（同 DailyStat 文件族） | 3/11 | **已落**（2026-12-05，9 个用例）：`hkex:southbound`，与北向同一文件；南向港元、汇总多买/卖分项 |
| 11 | `sse` / `szse` | 官方两融明细、官方龙虎榜 | 3/4 | **两融 SSE 已落**（2026-12-05，9 个用例）：`sse:margin-trading`。**官方龙虎榜已落并已上界面**（2026-12-05，9 个用例）：`sse:dragon-tiger` 按小节解析「前五只证券」表 + 买卖前五营业部（真实响应做 fixture），并在行情页 A 股「龙虎榜」卡里作为 `market:a-share-lhb` 场景的第二家自荐（`adapt` 把 code 映射成 ticker、万元换算成元）。SZSE 官方两融（`fund.szse.cn` / `ShowReport`）本机 TLS 不通，未落 |
| 12 | `sina` | `sina:research-reports`（研报第二来源） | 2 | ⚠️ 待裁决：HTML 表格，属既有包扩口 |
| 13 | `ths` | `ths:eps-forecast`（一致预期第二来源，GBK 页面） | 2 | ⚠️ 待裁决：东财已有一份，边际价值低 |
| 14 | `eastmoney` | 退市日 | 6 | 待排期；影响回测生存偏差，先确认上游字段 |

> 扩口**不新建通道**，所以不受新增包的准入标准约束；但也不要把「上游有」当成「该接」——
> 端点是线索不是能力，不要照 AkShare 的函数名开工（[22 §6](../architecture/22-data-coverage-roadmap.md#6--负清单先别加附理由)）。

## 7 · P3：不做

| 不做 | 理由 |
|---|---|
| BaoStock / mootdx | TCP 二进制，过不了 `EgressPort` |
| AkShare / iwencai | Python 生态 / 需 key + 专用 header，只当端点参照 |
| 雪球 / 网易 / 和讯 | 已死透（22 §6） |
| 全量 Level-2 / 逐笔历史 | 详情面板的非目标；逐笔走 `stream` 的 `trades` |
| Fincept 的 Python 封装类（`akshare_*` / `baostock` / `gnews` / `openbb_data`） | 不是 provider，是别人的库 |
| TradingView screener | 非官方端点 + ToS 灰 |
| multpl | 反爬（本机 TLS 失败） |
| 45 家单国央行（BoJ/BoE/SNB/RBA…） | 与 BIS 重叠、受众窄 |

---

## 8 · 每个包的固定工序

1. **建骨架**：抄 `.dsh/skills/writing-dsh-invest-provider/templates/provider/`，逐个改 5 处占位符
   （见该目录 README）。`name` / `cordis.patch.yml` 的 `id === name` / `manifest.plugin` 三处必须一致。
2. **写面**：manifest（`markets` 为空只允许 detail-only；`caps` 不撒谎）+ `host/` 的取数与解析；
   dataset id 一律 `<plugin>:<local>` 小写。
3. **测试**：`tests/conformance.spec.ts` + 面自己的用例（空页是合法页、错误分类、时间戳 UTC）。
4. **构建自检**：`MARKERS` 里放域名 + 关键路径 + 上游字段名，漏一个面时构建要能发现。
5. **`check:all`**：build → typecheck → verify → verify:pack → test，一条不完不算完。
6. **e2e**（有界面落点的包）：真实 DSH 页面里断言**数据到了**，不是 200。
7. **文档**：`locale/{zh,en}.json` + README + CHANGELOG；包内 README 至少写「端点 / 限流 / 覆盖」。
8. **接线**：见 §9；`pnpm install` 更新锁文件后，按 `pnpm-workspace.yaml` 顶部注释判断要不要等 24h。

---

## 9 · 接线清单（漏一处就静默不生效）

| 位置 | 改什么 | 判据 |
|---|---|---|
| 根 [`package.json`](../../package.json) | 包名加进 `build:all`（`:9`）**和** `check:all`（`:20`）两条显式链 | 两条都加；只加一条另一条不会跑 |
| [`apps/dsh-invest-workbench`](../../apps/dsh-invest-workbench) | `dependencies` 加一行 **且** `cordis.patch.yml` 加一行 | 自检是双向的：有依赖没行、有行没依赖都会红；`id === name` |
| [`provider-catalog.ts`](../../packages/dsh-invest/src/client/provider-catalog.ts) | `PROVIDER_CATALOG` 加一项（`package` / `title` / `group` / `chips` / `summary` / `coverage` / `docs`） | 没登记就没有插件页那一行（不是落到「其它」组） |
| 同文件 | 需要新分组时加 `ProviderGroupId` + `PROVIDER_GROUPS` | 本批的 `federal-reserve` / `ecb` / `bis` / `worldbank` 共用一个 `macro` 组 |
| [`i18nZh.ts`](../../packages/dsh-invest/src/client/i18nZh.ts) / [`i18nEn.ts`](../../packages/dsh-invest/src/client/i18nEn.ts) | 新分组的 `pluginGroup.*`；新 chip 的 `chip.*` | 英文那份是 `satisfies Record<DictKey, string>`，少一条编译错 |
| `manifest.plugin` | 填包名 | 不填时 `/provider-status` 跳过这个 venue，插件页显示「已关闭」 |
| `.github/workflows/` | 通常不动 | `ci.yml` 不枚举 provider；只有**新增 e2e 套件**时才往 `e2e.yml` 的 `SUITES` 加 |
| `pnpm-workspace.yaml` | **不用改** | `integrations/*` 已覆盖新目录 |
| 发版顺序 | **不用手写** | 跑 `pnpm run release:order` 自动算谁先上 registry |

---

## 10 · 验收口径与已知坑

**验收口径**（对每个包）：

- `pnpm --filter <包> run check:all` 全绿；
- 数据**真的到了**：`bars.length > 1`、`dataset` 行数 > 0 且**值可核对**（VIX 2020-03-16 = 82.69；H.15 10Y 与财政部一致）；
- 失败分类正确：`not-covered` ≠ `upstream-error`（前者让界面回退，后者会让它一直重试）。

**已知坑（本批相关）**：

| 坑 | 影响谁 | 规避 |
|---|---|---|
| 出站响应体无上限（22 §4 C 档 6） | `provider-sec`、`provider-federal-reserve` | 只用 `companyconcept` / 只回最近 N 期 |
| dataset 载荷上限 512 KiB | 全部 dataset 包 | 分页 / 参数收窄，不要整表回 |
| 上游 429 | `provider-forex-factory`、`provider-cftc` | 包内串行 + 缓存 + 长退避 |
| ECB `ICP` flow 已停用（最新 2025-12） | `provider-ecb` | `ecb:hicp` 换新 HICP flow；在换之前 README/CHANGELOG 已写明停用 |
| 重定向换主机 | `provider-cboe` | 已直接用最终主机 `cdn-api.cboe.com`，不依赖 307 |
| 新的运行期依赖 | `provider-worldbank` | 改 `verify-pack` 的断言（允许 `xlsx`），**不要删脚本** |
| 锁文件 `minimumReleaseAge` | 有依赖变更的包 | 本机绿不算数，见 `pnpm-workspace.yaml` 顶部注释 |

---

## 11 · 变更记录

| 日期 | 变更 |
|---|---|
| 2026-11-28 | 初版：从 Fincept 盘点（204 connector / 145 免 key）与 22 号路线图收出 P0 五卡 + P1 十项 + A 股待定源清单。 |
| 2026-11-28 | `provider-cftc` 落地（`cftc:cot`，legacy / disaggregated / TFF），P0 第一张卡转为已落。 |
| 2026-11-28 | 插件页新增 `futures`（期货）组，`cftc` 归它；`macro`（宏观）与第一张宏观卡一起加，两者不合并。 |
| 2026-11-28 | `provider-federal-reserve` / `provider-ecb` / `provider-bis` 落地；`macro` 组随之出现。ECB 的 `ICP` flow 被上游停用，记为跟进项。 |
| 2026-11-28 | `provider-cboe`（venue + `cboe:vix`）与 `provider-worldbank`（`worldbank:commodities`）落地；P0 七张卡全部转已落。 |
| 2026-11-28 | `provider-sec`（detail `announcements` + `profile` + `sec:xbrl`）落地，P0 收口。 |
| 2026-11-28 | P1 免 key 六包落地：defillama / dexscreener / alternative-me / blockchain-com / forex-factory / openfigi（共 127 用例）。 |
| 2026-11-28 | `provider-kalshi` 落地（catalog / history / quote / detail，68 用例）；执行面未做。 |
| 2026-11-28 | 第二版：按「一包一供应方」拆包 —— `provider-macro` 拆成 `federal-reserve` / `ecb` / `bis`，`provider-crypto-alt` 拆成 `alternative-me` / `blockchain-com`，`forex-calendar` 改名 `forex-factory`；P0 变七卡。 |
| 2026-11-28 | §6 的待定源做完**[源选择调研](../superpowers/specs/2026-11-28-cn-macro-futures-misc-source-survey.md)**：17 个源全部实测（2026-11-27/28）。同日追加准入标准（只接官方公开接口），判定口径取「官方静态数据文件也算」⇒ **只剩 4 家交易所**（`cffex`/`shfe`/`ine`/`czce`，各 3 个 dataset）；宏观 6 项、零碎 5 项、上金所、大商所全部不做（通道不合规）。 |
| 2026-11-28 | `provider-{cffex,shfe,ine,czce}` 落地：四家交易所各 3 个 dataset（日行情 / 期权 / 持仓排名），只走官网按日静态文件；`shfe` 与 `ine` 按品种白名单互相剔除，`cffex` 的期货与期权同表按合约代码拆，`czce` 解码按字节嗅探（2017 是 GBK）。 |
| 2026-12-05 | 准入判据放宽到「发布方自己的官方渠道」后，原 §6 的九个「不做」全部翻案并落地：`chinabond` / `chinamoney` / `pbc` / `nbs` / `gfex` / `sge` / `hkex` / `tdx` / `sws`，`sse` 补 `e-interaction` 与 ETF 份额。**同日按代码复核改掉 §1「还空着的五格」与 §6「不做」全表的过期结论**（它们与 `integrations/` 矛盾）。 |
| 2026-12-05 | 下一批改为「按技能 15 层对账选口子」：新包只留 `hkexnews`（港股公告）/ `chinaclear` / `bse`，其余走既有包扩口（§6.3 的 14 条）。`dce` 仍 412 阻塞、`cctv` 默认不做。 |
