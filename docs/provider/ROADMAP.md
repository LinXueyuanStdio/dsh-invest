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

**还空着的五格**（22 §3 的口径）：

| 层 | 现在只有 | 缺 |
|---|---|---|
| 11 宏观利率 | 东财一张财经日历 | 国债曲线、政策利率、SOFR/EFFR、H.15 |
| 13 期货 | `sina.futures` 单合约日/周/月 + 快照 | 持仓排名（COT）、主力连续、商品长期序列 |
| 7 公告 | 巨潮（沪深京） | **美股公告为 0** |
| 1 行情 | 各市场 K 线 | 波动率指数（VIX 等） |
| 2/6 美股基本面 | FMP（要 key） | 免费的美股财报口径（XBRL） |

这一批（§4）就是按「Fincept 有免 key 端点 × 22 列为空白 × 落得到已有面」三条的交集选的。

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
| P3 | 见 §7 | — | — | — | — | — | 不做 |
| — | `provider-hkex` / `provider-tdx` / `provider-sws` | dataset ×3 | 北向权威口径 / 全市场日线 / 申万行业变迁 | 官方文件与接口 | 免 | 1/3/6 | **已落**（2026-12-05） |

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

## 6 · P2：待定源（A 股那几格）

**源选择调研已完成**，并追加了一条**准入标准**（[AGENTS.md §新 provider 的准入](../../AGENTS.md)）：
新增 provider **只接官方公开接口** —— 有文档的 API，或官网数据栏目直链、无鉴权、按日/按期发布的
静态数据文件；不做网页抓取，也不用网页/App 反向出来的无文档接口。
完整复核（端点、许可原文、实测值、逐源判定）在
[中国宏观利率 / 期货商品 / 零碎数据 源选择调研](../superpowers/specs/2026-11-28-cn-macro-futures-misc-source-survey.md)。

**按这条标准，17 个候选源只剩 4 家交易所**（12 个 dataset）；其余按通道不合规排除。

| 缺口 | 落点 | 状态（2026-11-28） |
|---|---|---|
| 交易所日行情 / 期权 / 持仓排名 | 4 个新包：`provider-{cffex,shfe,ine,czce}`，各 3 个 dataset | **已落**（2026-11-28，四个包各 `check:all` 绿 + 真实读取验收；共 12 个 dataset） |
| 上金所现货、广期所 | 无 | **不做**：都是表单 POST 的网页后端，不是公开接口 |
| 大商所 | 无 | **不做**：今天仍 412（首页/日行情/导出全 412） |
| 社融、货币供应 | 无 | **不做**：PBC 是「索引页 → 年份页 → 专题页 → xls 附件」的网页链路（`robots.txt` 还是全站 Disallow） |
| PMI | 无 | **不做**：统计局只有 HTML 发布页；`data.stats.gov.cn` 整域 403，没有对外 API |
| 中债收益率曲线 | 无 | **不做**：只有网页查询（回 HTML 表）；官方程序化通道是 `datagate` / 授权数据商（付费） |
| 回购定盘利率 FR/FDR | 无 | **不做**：页面图表用的静态 CSV，且条款明确禁止「电子抓取系统获取」 |
| LPR | 无 | **不做**：首发源（货币网）同一条禁令；东财是转口 + 无文档报表接口 |
| 见闻宏观日历 | 无 | **不做**：无文档第三方接口（现由 `eastmoney:calendar` 覆盖，属既有包） |
| 单合约期货日线 | 无 | **不做**：四家都是按日文件 + 年/月包 zip，而我们没有解压能力；逐日回填一年 250 次请求，暂不做 |
| 申万行业变迁 | 无 | **不做**：只有一个未文档化的 xls 附件（许可也未核实） |
| 新浪复权因子 | 无 | **不做**：无文档的 `.js` 资源（顺带记录：腾讯 qfq 长区间真的出负价，见调研 §6.1） |
| 上交所 / 深交所 ETF 份额 | 无 | **不做**：两边都是网页查询后端（`query.sse.com.cn` / `fund.szse.cn/api`） |
| 上证 e 互动 | 无 | **不做**：网页 + AJAX 抓取（另：发布方是上交所，不是巨潮） |
| 深交所官方交易日历 | 无 | **不做**：网页报告后端；现有的 `A_SHARE_HOLIDAYS` 常量 5 份副本今天逐日一致 |
| 研报 PDF、一致预期 | **扩口**：`ths`（GBK 页面）或 `eastmoney:stock-research` | 一致预期在 GBK 页面，端口已能解 |
| 可转债条款、转股价值 | **扩口**：`sina:convertibles` 或东财 | 身份模型没有 `convertible` 家族，只能 dataset |
| 解禁、增减持、回购、调研、业绩预告 | **扩口**：东财 / TuShare / 理杏仁 dataset | 上游有，本仓库没接（东财已接解禁/ST/业绩预告等多数） |
| 筹码分布、上市退市日 | **扩口**：东财 / 理杏仁 / TuShare | 上游有，本仓库没接 |
| 财联社、新闻联播 | 新包或 `eastmoney` 扩口 | 源未定（财联社要签名） |

> 表里最后几行是**既有包的扩口**，不新建通道，所以不受准入标准约束。
> 若将来签了中债 / 上证所信息 / 深证信 的授权，「官方但不免费」也算合规 ——
> 调研文档 §4.3、§6.2、§6.3 的端点与坑可以直接拿来开工。
> 端点是线索不是能力，不要照 AkShare 的函数名开工（[22 §6](../architecture/22-data-coverage-roadmap.md#6--负清单先别加附理由)）。

## 7 · P3：不做

| 不做 | 理由 |
|---|---|
| BaoStock / mootdx | TCP 二进制，过不了 `EgressPort` |
| 通达信盘后包（zip） | 要 provider 自带解压；全市场快照用东财更省事 |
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
