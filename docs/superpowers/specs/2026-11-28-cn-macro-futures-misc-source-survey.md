# 中国宏观利率 / 期货商品 / 零碎数据：源选择调研

> ⚠️ **准入标准已追加（2026-11-28，同日）**：只做**有官方公开 API** 的 provider，
> 不做网页爬取，也不许用未公开的私有接口（含从网页/App 反向出来的无文档接口）。
> 判定口径取 **B**：官网数据栏目直链、无鉴权、按日发布的**官方数据文件**算公开接口；
> 网页解析与网页后端一律不算。**结果从 17 个源收窄到 4 家交易所 / 12 个 dataset** ——
> 见 [§12](#12--准入复核官方公开-api) 与 [§9](#9--排期按-12-的-b-口径重写)。
> 本文件其余部分是**端点与许可的原始记录**，仍然有效（它回答「上游有什么」），
> 但「该不该做」以 §12 为准。

**Status:** ready-for-agent（只含 4 家交易所；宏观与零碎项按 §12 不做）
**Date:** 2026-11-28
**问题:** [ROADMAP §6](../../provider/ROADMAP.md) 把 A 股剩下的几格标成「源未定（待定）」，
并要求「源选择要另做一次短调研（端点 + 许可 + 限流）」。这份文档就是那次调研。
**上游线索:** [`a-stock-data`](../../../.agents/skills/a-stock-data/SKILL.md) V3.10.3
（Layer 11 / 13 / §1.6 / §4.7 / §6.7 / §10.3 / Layer 12）。
那 87 个端点是**线索**：本文每个结论都来自 2026-11-28 的真实请求，实测值与原始响应片段留在附录。
**前置:** [22 数据覆盖路线图](../../architecture/22-data-coverage-roadmap.md) ·
[17 数据源插件](../../architecture/17-data-source-plugins.md) ·
[宏观 provider 三件套](2026-11-28-macro-providers-design.md)。

---

## 0 · 结论（先看这个 · **已按 §12 的准入标准收窄**）

调研覆盖 17 个源 / 26 个 dataset。**按「只走官方公开接口」这道门之后，只剩 4 个包 / 12 个 dataset**：
`cffex` / `shfe` / `ine` / `czce` 的日行情 + 期权 + 持仓排名（官网按日发布的静态数据文件）。
其余 13 个源是网页、网页后端或申请表 —— 不做，理由逐条在 §12。

其余部分仍然有用：它记录了每家的端点、许可原文、实测值与坑，
所以将来若放开口径（例如签了中债/上证所信息的授权），不必重跑一遍。

**三条最值得记住的发现（B 口径下，只保留对剩下四家有用的）**

1. **CFFEX 的期货与期权在同一个 CSV**，但文件里**没有交易日列** ⇒ 必须用同目录 `index.xml`
   逐合约核对 `(volume, closeprice, openinterest)`，对不上就拒绝出数。其余三家是日行情/期权/排名三份文件。
2. **SHFE 与 INE 的文件互相混入对方品种**：SHFE 的 301 行里有 63 个是能源品种 ⇒ 不取 INE 的对照文件剔除，
   就会与 `provider-ine` 重复计数。反向验收必须断言「`shfe` 里没有 `sc*`/`lu*`/`nr*`/`bc*`/`ec*`」。
3. **单合约历史在 B 口径下没有便宜路径**：四家都有年包/月包 zip，而我们**没有解压能力**；
   逐日回填一个合约一年要 250 次请求。所以本轮不提供单合约序列，只提供「某交易日的全市场横截面」。
   （新浪那条一次给全历史的接口是无文档接口，按新标准排除。）

> 许可这一维的原始结论（绿/黄/红）仍在 §7；但 B 口径先把 13 个源按**通道**排除了，
> 现在只剩四家交易所，它们都只有通用版权声明，四个包都进 workbench。

---

## 1 · 方法与边界

- **复核方式**：每个端点真发 `curl`（只读 GET/POST、串行、单站点 ≤ 40 次），记录状态码、
  `Content-Type`、字节数、编码与**一个可核对的值**。实测日 2026-11-28（周六）12:28–12:45 CST；
  交易日取最近的已收盘日 **2026-11-27（周五）**。
- **`a-stock-data` 是线索不是事实**：本次复核出 **8 处不符**，逐条列在 §8。最要紧的一处是
  社融「2020 及更早不支持」**不成立** —— 2020/2019/2017 今天都能解析。
- **仓库侧的结论全部来自读代码**（文件与行号在正文给）。三份原始报告（含全部实测片段、
  请求账、逐条复核表）在 `.tmp/research/{macro,futures,misc}.md`，是本次调研的一手记录。
- **环境限制（一条）**：本机 `*.szse.cn`（主站与 API 主机）在 TLS `ClientHello` 后即断；
  同机 `query.sse.com.cn` / `sns.sseinfo.com` / `swsresearch.com` / `sina` 全部正常。
  所以「深交所两项复核不过」是**链路问题**，不是上游改版。

---

## 2 · 对账：17 个源里哪些是真缺口

| # | 候选 | 仓库现状（2026-11-28，读代码） | 结论 |
|---|---|---|---|
| 1 | 人民银行社融 | 无 | 新包 `provider-pbc` |
| 2 | 统计局 PMI | 无 | 新包 `provider-stats` |
| 3 | 中债收益率曲线 | 无 | 新包 `provider-chinabond` |
| 4 | 货币网 FR/FDR | 无 | 新包 `provider-chinamoney`（**红**） |
| 5 | LPR | 无 | **扩口** `eastmoney:lpr` |
| 6 | 见闻宏观日历 | **已有**：`eastmoney:calendar` | **不新建**（§4.6） |
| 7–11 | 五所日行情 | 无 | 新包 ×5 |
| 12 | 五所商品/股指期权 | 无（`sina:option-chain` 只是 ETF 期权） | 同上，各包第二个 dataset |
| 13 | 五所持仓排名 | 无（`cftc:cot` 是美国 CFTC） | 同上，第三个 dataset |
| 14 | 上金所现货 | 无（`sina:metals` 是上期所连续 `nf_AU0`，不是 SGE 现货） | 新包 `provider-sge` |
| 15 | 申万行业变迁 | 无 | 新包 `provider-sws` |
| 16 | 新浪复权因子 | 无（复权由上游给现成价） | **扩口** `sina:adjust-factor` |
| 17 | 上交所 ETF 份额 | 无（`etf-holdings` 是持仓、`etf-quotes` 是行情） | **扩口** `sse:etf-shares` |
| 18 | 深交所 ETF 份额 | 无 | **扩口** `szse:etf-shares`（阻塞） |
| 19 | 上证 e 互动 | 无（`cninfo` 的 `profile` 有互动易，沪市返回 0） | **扩口** `provider-sse` 的 detail-only venue |
| 20 | 深交所交易日历 | 手写常量 5 份副本 | **扩口** `szse:trading-calendar`（辅助定位） |

两处纠正：`sina.futures` 已覆盖**全部六家主连**，缺的是具体月份合约（§5.7）；
上证 e 互动**不归巨潮**，归上交所（`sns.sseinfo.com` 页脚署名「上海证券交易所　上证所信息网络有限公司」）。

---

## 3 · 契约落点：为什么几乎全是 dataset

| 约束 | 后果 | 出处 |
|---|---|---|
| `SeriesKind` 只有 `'trade'` | 资金流/利率/宏观这类曲线没有位子 | `shared/invest/identity.ts` |
| `MARKET_FAMILIES` 无 `bond`/`macro` | 国债曲线、宏观指标进不了市场轴 | 同上 |
| `future` 家族要求 `ContractSpec.expiry` | 交易所日行情只给 `DELIVERYMONTH`（`2612`），**给不出最后交易日** ⇒ 横截面只能落 dataset；主力连续永远编不出诚实到期日 | `identity.ts` `CONTRACT_FAMILIES` |
| detail 只有 3 个 section：`news`/`announcements`/`profile` | e 互动只能进 `profile`（合并语义），不能新开 section | `shared/detail.ts:21` |
| dataset 载荷 ≤ **524 288 B**，超限**失败不截断** | 大表必须分片 | `shared/invest/dataset.ts:23` |
| 单次读超时 **8 s** | 大文件的上游耗时也算在预算内 | `host/invest/datasets/read.ts:39` |
| 正缓存**整池** 512 KiB（128 条） | >150 KB 的载荷会挤掉别的 dataset ⇒ 能分就分 | `datasets/read.ts:44-48` |
| 出站只有 `port.fetchJson`；**无解压** | zip 一律不可用；GBK 走 `TextDecoder('gbk')`；`xlsx` 是已有依赖 | `shared/invest/manifest.ts:92` |

**实测的载荷体积（决定分片的唯一理由）**

| 载荷 | 大小 | 处置 |
|---|---|---|
| SHFE 期权 6856 合约 | 2.87 MB | `product` 必填，分片 |
| GFEX 期权 4898 合约 | 1.39 MB | 分片 |
| CZCE 期权 5240 合约 | 995 KB | 分片 |
| CZCE 持仓排名 2598 行 | 468 KB | 按 `level` 分片（品种级 90 KB） |
| SHFE 持仓排名 1558 行 | 237 KB | 可整取，但已逼近「挤缓存」线 |
| 申万全量「对象」形状 | 763 KB **超限** | 必须紧凑元组（427 KB） |
| 见闻日历 31 天 | 583 KB **超限** | 已有实现靠「未发布过滤 + limit」压住，别改成原样透传 |

**「非交易日 / 未发布」逐所不同，不能一把尺**

| 所 | 非交易日 | 交易日未发布 | 能否区分 |
|---|---|---|---|
| SHFE / INE | 404 | 200 + 全表 `CLOSEPRICE` 空串 | ✅ |
| CZCE | 404（正文「当日无数据」） | 同 404 | ❌ |
| CFFEX | 302 | 同 302 | ❌ |
| GFEX | 200 + 只剩「总计」行；`loadCntDate` 返回 0 | `loadCntDate` 返回 1 但 `data` 空 | ✅ 唯一有显式交易日接口的一所 |

---

## 4 · 中国宏观利率（5 个 dataset + 1 个不新建）

### 4.1 `provider-stats` · `stats:pmi` —— 唯一「明确允许」的源

- **上游**：`www.stats.gov.cn/sj/zxfb/` 索引页 → 文章页两跳，HTML 正则。`data.stats.gov.cn`
  整域 **403 `UrlACL`**（连 `?cn=A01` 页面也 403），没有官方 JSON API。
- **实测（2026-10）**：制造业 **49.3** / 非制造业 **49.7** / 综合 **49.7**；大型 50.2、中型 48.4、小型 47.5。
- **许可**：`robots.txt` **404**（无策略）；服务条款逐字「用户可以在本网站下载和使用国家统计局发布的统计数据」，
  只要求「在显著位置注明转自……国家统计局网站」。
- **坑**：正文全角括号**带空格**（`（ PMI ）`），必须抹掉全部空白（含 `\xa0`）再匹配；
  分档措辞三版式要都留；`(?<!非)制造业` 的负向断言必要；月频，往前多取一个月 = 多 1–2 个 73 KB 列表页，`months ≤ 3`。
- **落点**：`readings`（`unit: 'index'`，**不是 percent** —— PMI 是扩散指数）；6h / 6h。

### 4.2 `provider-pbc` · `pbc:afre` —— 技术最绕、许可最硬

- **上游**四级：索引页 → `XXXX年统计数据` → 「社会融资规模」专题页 → 附件（htm / xls / pdf 三件套）。
- **实测**：**2026-10 社融增量 11,429 亿**；2026-01 = 72,185；2026 年 1–10 月累计 286,089。
  2017 / 2019 / 2020 / 2021 / 2024 / 2025 / 2026 七个年份**全部可解析**（118 个月）。
- **走 htm 不走 xlsx**：省掉 SheetJS、省掉「`2026.10` 被 Excel 读成 `2026.1`」的尾零坑；
  代价是按 `meta charset` 嗅探编码（2017 是 UTF-8，2019/2020/2026 是 gb2312）。
- **许可（硬）**：`robots.txt` 逐字 `User-agent: *` / `Disallow: /`（除百度爬虫外整站禁抓）；
  法律声明「未经中国人民银行许可，其它商业性网站不得链接本网」。
- **处置**：建包，但**先不进 workbench**（用户显式安装才装）；README 标注来源与条款。

### 4.3 `provider-chinabond` · `chinabond:yield-curve`

- **上游**：`yield.chinabond.com.cn/cbweb-pbc-web/pbc/historyQuery`，单跳，HTML 表。
- **实测（2026-11-27）**：国债 10Y **1.5972%**、30Y 2.0732%；商业银行 AAA 10Y 1.9260%；
  中短票 AAA 10Y 2.0711%（30Y 空）。
- **必须内部切窗**：跨度 **365 天可用、366 天起静默 0 行**（HTTP 200 + 6,498 B 空壳），
  且与「区间内没有交易日」**不可区分** ⇒ 客户端先按窗口长度判，不能靠 0 行反推。
- **载荷**：3 曲线 × 8 期限 × 250 日 ≈ 238 KB。缺省 `curve=treasury`、`tenor=10y`（≈12 KB）。
- **许可（硬）**：非商业浏览/下载被允许；「未经……书面许可……不得以营利为目的再使用……
  包括……抓取」；页脚另给商用路径（`dataservice@chinabond.com.cn` / 授权数据商）。
- **处置**：同 4.2 —— 建包、不进 workbench，等许可决策。

### 4.4 `provider-chinamoney` · `chinamoney:repo-fixing` —— 本轮**不建**

- **上游**：静态 CSV `www.chinamoney.com.cn/r/cms/www/chinamoney/data/currency/{frr,fdr}-chrt.csv`，
  单跳。**不需要 Referer、不需要 UA**（skill 说需要 Referer → 不成立）。
- **实测**：FR **748 行**（2023-11-27 起）、FDR **249 行**（2025-11-27 起），9 列、中间 5 列恒空、零空值；
  2026-11-27 FR007 **1.43**、FDR007 **1.3745**。
- **许可（红）**：法律声明逐字「未经交易中心书面授权，任何机构或个人均不得以任何形式转载、复制、
  散布……**通过硬拷贝或电子抓取系统获取本网站的内容**」；《信息产品简介与申请》另给正规路径
  （申请或走授权信息商）。
- **处置**：**不排期**。要 FR/FDR 就得先拿授权；这条不是技术问题。

### 4.5 LPR → `eastmoney:lpr`（扩口，不建包）

- **首发源判定**：发布方是**全国银行间同业拆借中心（中国货币网）**，东财是转口
  （东财同一报表混着 38 行旧贷款基准利率）。
- **为什么仍走东财**：官方 `LprHis` API 需要 ≤1 年切片（全历史约 14 次请求）、`pageSize ≥ 200` 直接 **403**，
  且**适用 §4.4 的同一条禁令**；东财 4 页拿全 1578 行，且东财已是本仓既有供应方（不新增争议面）。
- **实测**：1578 行 → 剔 38 行 null → **1540 点**；2026-11-20 1Y **3.00** / 5Y **3.50**；
  2019-08-20 1Y 4.25 / 5Y 4.85；最早 2013-10-25 1Y 5.71。
- **坑**：报价日**不是固定 20 号**（2026-06-22 / 2026-02-24 / 2025-12-22 都是顺延日），月份键从 `TRADE_DATE` 取；
  2013-10~2019-08 是**逐日**旧机制、之后才是月频；`lpr_5y` 起点 2019-08-20。
- **来源标注**写「全国银行间同业拆借中心（LPR 报价）」，不要把东财写成发布方。

### 4.6 见闻宏观日历 —— **不新建包**

`eastmoney:calendar` 就是它（`integrations/dsh-invest-provider-eastmoney/src/host/datasets.ts:854-870`），
上游 `api-one-wscn.awtmt.com/apiv1/finance/macrodatas`，今天实测 7 天窗口 158 条 / 99,870 B。
另外 `provider-forex-factory` 也在。**建第二个就是重复。**

两个可选项（不阻塞）：
- 现有实现只给「今天起 7 天、未发布」，取不到已公布值 ⇒ 可加 `from`/`to`（≤31 天）+ `published`；
  实测 31 天可查（887 条），**32 天**起 `code:60502`（skill 说「只允许一周」→ 不成立，文案与行为不一致）。
- 31 天响应 583 KB **超 512 KiB** ⇒ 必须过滤后再出，绝不能原样透传。

---

## 5 · 期货与商品（6 个新包 + 1 处扩口 + 1 个不做）

### 5.0 总表（实测日 2026-11-27）

| 源 | 日行情 | 期权 | 持仓排名 | 落点 |
|---|---|---|---|---|
| SHFE | ✅ 301 行（混 INE 63 个 → 剔除后 238）/ 122.7 KB | ✅ 6856 / 2.87 MB（分片） | ✅ 1558 行 / 237 KB | 新包 |
| INE | ✅ 63 / 27 KB | ✅ 912 / 385 KB（可整取） | ⚠️ 只有 lu/nr 5 个合约，**原油 sc 当天为零** | 新包 |
| CZCE | ✅ 247 / 38.9 KB | ✅ 5240 / 995 KB（分片） | ✅ 2598 / 468 KB（按 level 分片） | 新包 |
| CFFEX | ✅ 28（与期权同一 CSV） | ✅ 742 / 63.9 KB | ✅ 期货 8 品种 + **期权 3 品种** | 新包 |
| GFEX | ✅ 54 / 18 KB | ✅ 4898 / 1.39 MB（分片） | ✅ **有**（3 次请求/合约） | 新包 |
| 新浪 | 六家**单合约**日 K ✅（`CU2612` 230 根，末根与 SHFE 官方**逐值相同**） | — | — | **扩口** |
| SGE | ✅ Au99.99 2412 点 | — | — | 新包 |
| DCE | ❌ 今天仍 **412**（首页/日行情/导出全 412，https 还 TLS 失败） | ❌ | ❌ | **不做** |

三个面要分开验收：**日行情 ≠ 覆盖期权 ≠ 覆盖持仓排名**。

### 5.1 `provider-cffex` —— 排第一，因为期货与期权共用同一个 CSV

- **上游**：`http://www.cffex.com.cn/fzjy/mrhq/{ym}/{dd}/{ymd}_1.csv`（**是 http，不是 https**）
  + 同目录 `index.xml` 做校验；排名 `http://www.cffex.com.cn/sj/ccpm/{ym}/{dd}/{product}_1.csv`。
- **实测**：`IF2612` 收盘 **4075** / 结算 4058.6 / 量 **159665**；`HO2612-C-2450` Delta **0.988**；
  `IF_1.csv` rank1 = **中信期货(代客) 62543**。
- **硬校验**：CSV 里**没有交易日列**，必须用 `index.xml` 逐合约核对 `(volume, closeprice, openinterest)`；
  对不上就拒绝出数（`index.xml` 529 KB，只作校验不作载荷）。
- **坑**：非交易日与未发布都是 302；CSV 与排名 CSV 都是 **GBK**（响应头只写 `text/csv`，不带 charset）；
  排名 CSV 是「成交量 / 持买单量 / 持卖单量」**三段各 20 行**拼一表（82 行 = 2 行表头 + 4 合约 × 20）。

### 5.2 `provider-shfe` —— 要跨域剔除 INE

- **上游**：三份 `.dat`（日行情 / 期权 / 排名）都**混着上期能源的品种**，必须再取 ine.cn 的同日文件剔除；
  SHFE 与 INE 两次调用不能重复计数。
- **实测**：`cu2612` 收盘 **95980** / 结算 94300 / 量 50557 / 持仓 80872；
  `ag2701C11000` Delta **0.329598**、系列 IV 64.04%；`cu2612` rank1 = **国泰君安 15618**。
- **反向验收**：`shfe:futures-daily` 里**不能出现** `sc*`/`lu*`/`nr*`/`bc*`/`ec*`。
- **坑**：必须带 UA（裸 curl UA 偶发空回复）；期权 IV 在 `o_cursigma*` 系列字段里。

### 5.3 `provider-ine` —— 独立成包（决策见 5.9）

- **实测**：`sc2701` 收盘 **602.4** / 结算 597.9 / 量 **111734**；`sc2701C415` Delta **0.996289**；
  `lu2701` rank1 持买单 **国泰君安 4695**。
- **已知缺口**：INE 的持仓排名只覆盖 `lu`/`nr` 5 个合约，**当天没有原油 sc**。
  这要在 dataset 的 `note`/README 里写清，不能让人以为「原油没有持仓排名」是我们的 bug。

### 5.4 `provider-czce` —— 编码与表头别名是全部工作量

- **上游**：`www.czce.com.cn/cn/DFSStaticFiles/{kind}/{year}/{ymd}/{name}.txt`，按天。
- **实测**：`AP612` 收盘 **7009** / 结算 7007 / 量 433 / 持仓 475；`AP703C4500` DELTA **0.9378**、IV 39.3；
  品种级 `AP` rank1 = **国泰君安（代客）76,711**。
- **坑**：2017 年文件是 **GBK 而响应头写 `charset=utf-8`**（必须嗅探）；
  表头别名 `品种月份`→`合约代码`、`空盘量`→`持仓量`；非交易日与未发布都是 404。
- **反向验收**：同一解析器要能读 `2017-01-03`。

### 5.5 `provider-gfex` —— 唯一有显式交易日接口

- **上游**：POST form `www.gfex.com.cn/u/interfacesWebTiDayQuotes/loadList`（日行情、排名）；
  **UA 必须含 `Mozilla`**，否则 200 + JS 挑战页。
- **实测**：`ps2612` 收盘 **32815** / 结算 32680 / 量 2670 / 持仓 4763；`ps2701` rank1 = **中信期货 12380**；
  `loadCntDate('20261128')` = **0**（周六）。
- **持仓排名上游是有的**（skill 写「未接入」是它自己的缺口），但要 3 次请求/合约。
- **坑**：**没有 `impliedVolatility` 字段**（照抄 skill 会 `KeyError`）。

### 5.6 `provider-sge` · `sge:spot-daily` —— 最简，可随时插入

- **上游**：POST `www.sge.com.cn/graph/Dailyhq`，一次给全历史。**不需要 Referer**（skill 说需要 → 未复现）。
- **实测**：Au99.99 2412 点；2026-11-27 open **767.9** / close **784.0** / low **755.0** / high **788.0**。
- **唯一的坑**：`Ag(T+D)` 的 `+` **不做 percent-encode** 会回 200 + 2412 个全 0 点 ⇒ 反向验收必须断言非 0。

### 5.7 新浪 `sina.futures` 扩口 —— 单合约历史的正解

- 现状：`SINA_FUTURES_SYMBOLS` 只有主力连续（`AU0`/`RB0`…）+ 外盘，**没有 `CU2612`**（`src/shared/futures.ts`）。
- 实测：`stock2.finance.sina.com.cn/.../getDailyKLine?symbol=CU2612` 一次给全历史（230 根 / 29 KB），
  末根与 SHFE 官方逐值相等；已到期合约（`RB2610`/`CU2611`/`MA2601`）也能取。
- 改动：表里加「品种码 + 交割月」规则（+40 行源码、+4 个用例），`symbols.matches` 自动跟随。
- **为什么不新建 venue**：新建 `future` 家族 venue 就要编 `expiry`，而交易所文件给不出最后交易日 —— 那是 D 档。

### 5.8 DCE 不做

今天实测仍是 **412**（首页、日行情 POST、导出接口全是；https 还 TLS 握手失败）。大商所品种的
逐日 K 线走 5.7（新浪），实时走 `sina:futures` 快照。这条与 [22 §6 负清单](../../architecture/22-data-coverage-roadmap.md#6--负清单先别加附理由) 一致。

### 5.9 决策：INE 独立成包

- **并进 `provider-shfe` 的最强理由**：API 逐字同构，解析器可省 120–150 行。
- **独立成包的决定性理由**：两个权利主体各自发版权声明；开业首日与覆盖不同（INE 2018-03 起）；
  载荷预算不同（INE 期权可整取、SHFE 必须分片）；且仓库 39 个 provider **零个**跨包依赖 ——
  为一个包引入「两个供应方」会破坏这条已经成立的不变量。
- 代价只是重复一份稳定的解析器。**取舍：独立。**

---

## 6 · 零碎五项

### 6.1 新浪复权因子 → `sina:adjust-factor`（校验，不是供数）

- **实测**：`sh600519/qfq.js` 200 / 1,801 B / 33 条；`202.52 ÷ 1.4116927027568 = 143.46` 逐位对上。
- **刚需证据（腾讯 qfq 真的坏）**：`sh600519` day `2001-08-27`→`2006-12-31` qfq 640 根，
  **2004-02-25 close = −314.413**，该窗口 **640/640 根 close ≤ 0**。负价会静默画在图上、对数轴直接坏。
- **与 skill 冲突**：北交所**有**因子（`bj920982` 200 / 8 条，不是 404）⇒ `not-covered` 只能由
  **HTTP 404** 判定，不能按板块判。
- **定位（重要）**：dataset **进不了图表的复权管道** —— bar 走 venue 的 history facet，
  `caps.adjust` 只是枚举串，`host/invest/project.ts:173` 只挑 `caps.adjust[0]` 一档。
  所以它的用途是「因子真值 + 离线复算」，**修腾讯 qfq 是另一个改动**（见 §7.1）。
- **坑**：尾部挂 `/* base64 */` 注释块（不能用 `$` 锚定）；`1900-01-01` 哨兵行；
  `qfq × hfq` 相对容差 1e-9 内恒定；不存在代码回 404 + nginx HTML。

### 6.2 上交所 ETF 份额 → `sse:etf-shares`

- **实测**：`2026-11-27` → 200 / 232,296 B / `total=938`；`510300` = **5,763,738.77 万份**、
  `588000` = 10,307,066.82；`2023-01-03` → 446 行，`510010` 从 16,352.44 变 12,752.44。
- **三个静默坑**：`pageSize` 恒回 **2000**（请求 10000 也一样）；**缺 `STAT_DATE` 会静默返回最新日**；
  非交易日/未来日/坏日期**一律 200 + total=0**（没有 4xx）。
- **许可（绿）**：上交所《法律声明》的禁止限定在「以向他人出售牟利为目的」，非商业浏览/下载被允许。

### 6.3 深交所 ETF 份额 → `szse:etf-shares`（阻塞）

本机 `*.szse.cn` 不可达，**没有拿到任何可核对值**。形状只能按 skill 代码 + 契约推定：
`metadata.subname` 是数据日期（T 晚预估、T+1 早确认），`date ≠ subname` → `not-covered` 并带出真实快照日；
翻页途中 `subname/pagecount/recordcount` 变化必须报错。**换可达环境重测后再开工。**

### 6.4 上证 e 互动 → `provider-sse` 的新 detail-only venue

- **实测**：`600797` 首条 id **1812666**，提问 `2026-11-25 09:55`（绝对），回复 `昨天 18:31` →
  **2026-11-27 18:31**（相对，UTC+8 换算）。
- **uid 定位推翻 skill**：站内 `POST /ajax/getCompany.do data=<code>` **1 次**就回 uid，
  与倍增+二分的结果在 `600519`/`601398`/`688981` 上完全一致 ⇒ 主路径 1 次、二分只做回退。
- **覆盖漏洞（真实）**：`900901` 平台没有、`900948` 有 ⇒ `not-covered` 必须按「有没有 uid」判，
  **不能按代码前缀判**；深市 `000001`、北交所 `920002` 均空。
- **响应是 `text/html`** ⇒ 必须 `binary: true` 自己解。
- **落点**：`profile` section（`kind: 'table'`），与 `cninfo` 的互动易**并存不冲突**（`profile` 是合并语义）。
  **不并进 `cninfo`**：一包一供应方，且深市仍走巨潮、沪市走这里，界面位置相同。
- **许可**：《使用声明》逐字「未经许可均不得转载」，须书面授权 ⇒ 只做本机按需读、标注来源、不进导出物。

### 6.5 申万行业变迁 → 新包 `provider-sws` · `sws:industry-history`

- **实测**：`swsresearch.com/swindex/pdf/SwClass2021/StockClassifyUse_stock.xls` 200 / 1,167,872 B /
  OLE2(BIFF8)；**12,940 行 / 5,942 只 / 1990-01-01→2026-11-20**；L1/L2/L3 = **38/194/553**；
  每票最多 10 行（`000007` 换过 7 个一级行业）；`(code, 计入日期)` **零重复** ⇒「每次调整一行」成立。
- **前视偏差可消除**：`000001` 2013 → 440101 / 2016 → 480101 / 2026 → **480301**；**2,094 只（35%）换过一级行业**。
  注意 `600519` 2021-07-30 起是 **340501**（340000/340500），`480301` 是平安银行。
- **载荷硬约束**：对象形状 763,461 B **超 512 KiB** ⇒ 必须紧凑元组（427,021 B）+ 客户端派生 l1/l2 码。
- **依赖**：`xlsx`（`worldbank`/`cnindex` 已在用）；`fetchJson(..., {binary:true})`，首字节 `d0cf11e0` 才进 SheetJS。
- **许可**：**未核实**（`/swindex/` 403 而文件 200、无 robots、`umi.js` 里 grep 条款零命中）⇒ README 写「公开附件，用途待确认」。

### 6.6 深交所交易日历 → `szse:trading-calendar`，定位「核对/生成辅助」

- 本机不可达，`monthList` 没拿到任何响应。
- **但另一半在仓库里**：`A_SHARE_HOLIDAYS` 有 **5 份副本**（`integrations/dsh-invest-provider-szse/src/host/facets.ts:100`、
  `integrations/dsh-invest-provider-sse/src/host/facets.ts:153`、`integrations/dsh-invest-provider-eastmoney/src/host/facets.ts:127`、`integrations/dsh-invest-provider-tushare/src/shared/descriptor.ts:176`、
  tencent 的 `holidays.json`，生成脚本在
  `integrations/dsh-invest-provider-tencent-finance/scripts/update-holidays.mjs`），
  本次逐日 diff **5 份完全一致**（57 天：2024:20 / 2025:18 / 2026:19，无周末）。
- **因此**：dataset 是「核对官方月历 vs 常量」的**辅助**，不是替换 —— 常量在 lake/history 的离线热路径上，
  dataset 是只读面、也不能写文件。
- **可以现在就做的一半（无需网络）**：纯函数 `diffHolidays(month, rows, const)` + 单测，
  对合成 payload 报出「常量说休市 / 官方说开市」两侧差异，周末不进清单。**先把这半落了。**

---

## 7 · 许可与合规：三个硬信号

| 源 | 机器可读信号 | 逐字条款（关键句） | 处置 |
|---|---|---|---|
| 统计局 | `robots.txt` 404（无策略） | 「用户可以在本网站下载和使用国家统计局发布的统计数据」 | **绿**：可开箱，界面显著署名 |
| 上交所 | — | 「以向他人出售牟利为目的」的禁止；非商业浏览/下载允许 | **绿**：按需读 + 标注来源 + 不进导出物 |
| 五家期货交易所 + 上金所 | 各家通用版权声明，**均未找到「日行情文件不得批量抓取」的专门条款** | — | **通**：按需读 + 缓存 + 不进导出物 |
| 人民银行 | `robots.txt` = `User-agent: *` / `Disallow: /` | 「未经……许可，其它商业性网站不得链接本网」 | **黄**：建包、不进 workbench |
| 中债 | `robots.txt` 404 | 「不得以营利为目的再使用……包括……抓取」；商用走授权数据商 | **黄**：建包、不进 workbench |
| 货币网 | `robots.txt` 404 | 「不得……通过硬拷贝或**电子抓取系统获取**本网站的内容」 | **红**：不建包 |
| 申万 / 深交所 / 见闻 | 均不可读或无策略 | **未核实** | README 写明「用途待确认」，不进导出物 |

**三条产品级建议**

1. **「不进 workbench」是仓库已有的干净杠杆**：`apps/dsh-invest-workbench` 决定开箱装哪些包，
   去掉一行就不是默认安装。用它承载「黄档」，比在 README 里写免责声明诚实。
2. **不落盘、不导出**：这些数据只走 dataset 的读缓存（内存），不写 `cache/bars.sqlite`，
   也不进 `motion_export`/报表导出物。
3. **标注来源是硬要求**：统计局「显著位置注明」、中债「须注明内容来源」、上交所「不得篡改」——
   落成 `label` 或详情页的来源行，不要等下游猜。

### 7.1 不做清单（附理由）

| 不做 | 理由 |
|---|---|
| 大商所（DCE） | 今天仍 412（首页/日行情/导出全 412，https 还 TLS 失败）；逐日 K 线走新浪、实时走 `sina:futures`（§5.8） |
| 见闻日历新包 | `eastmoney:calendar` 就是它，另有 `forex-factory`；建第二个是重复（§4.6） |
| 单合约期货 history venue | 新建 `future` 家族要编 `expiry`，交易所文件给不出最后交易日；改为扩 `sina.futures`（§5.7） |
| 修腾讯 qfq 负价 | 要么跨包拿因子（违反一包一供应方），要么改核心契约；本轮只交因子真值（§6.1） |
| 货币网 FR/FDR | 条款明确禁止电子抓取；要数据先拿授权（§4.4） |

---

## 8 · 与 `a-stock-data` 不一致的地方（8 处）

| skill 声称 | 今天成立? | 实测 |
|---|---|---|
| 社融「2021 起，2020 及更早旧版式不支持」 | **不成立（部分）** | 2020 完整可解析、2019/2017 也可；差异只是合并表头 `月份\nMonth` 与附表 |
| 见闻日历「单次只允许一周」 | **不成立** | 31 天可查；**32 天**起 `code:60502`（文案与行为不一致） |
| 货币网 CSV「需要 Referer」 | **不成立** | 不带 Referer/UA 都 200 |
| 新浪「北交所无复权因子，回 404」 | **不成立** | `bj920982` 200 + 8 条 |
| 上证 e 互动「uid 要倍增+二分 10–13 次」 | **低报** | 站内 `getCompany.do` 1 次即可，二分只作回退 |
| GFEX「持仓排名未接入」 | **不成立** | 上游有，3 次请求/合约 |
| GFEX 期权有 `impliedVolatility` | **不成立** | 无该字段，照抄会 `KeyError` |
| CFFEX 期权 `Delta` 恒 `None` | **不成立（低报）** | CSV 里就有 `Delta`（`HO2612-C-2450` = 0.988） |

逐条成立的部分（中债 365/366 天边界、三曲线起点、FR/FDR 行数与零空值、东财 LPR 38 行旧基准、
2026-01 社融 72,185、PMI 三版式回退等）已在本轮逐条复核并写进各节验收判据。

---

## 9 · 排期（按 §12 的 B 口径重写）

**口径 B**：官方按日发布的数据文件算公开接口；网页解析与网页后端一律不做。
**结果：只剩四家交易所，12 个 dataset。** 其余全部不做（理由见下表）。

| 波次 | 项 | 为什么在这一波 |
|---|---|---|
| **W1** | `provider-cffex`（`cffex:futures-daily` / `option-daily` / `position-rank`） | 一个 CSV 通吃期货+期权，排名每品种一个文件；坑最少 |
| **W2** | `provider-shfe`（同上三个 dataset） | 要跨域取 INE 的对照文件剔除能源品种 |
| **W3** | `provider-ine`（同上三个 dataset） | 解析器与 SHFE 同构，可复制 |
| **W4** | `provider-czce`（同上三个 dataset） | 编码嗅探（2017 GBK）+ 表头别名，工作量最大 |
| **不做** | GFEX、上金所、宏观 5 项（社融/PMI/中债/FR·FDR/LPR）、零碎 5 项、DCE | 都不是官方公开接口：GFEX/SGE 是表单 POST 后端，宏观与零碎是网页/网页后端，DCE 412 |

上游（B 口径下全部是「官网数据栏目直链、无鉴权、按日静态」）：

| 所 | 日行情 | 期权 | 持仓排名 |
|---|---|---|---|
| CFFEX | `http://www.cffex.com.cn/fzjy/mrhq/{YYYYMM}/{DD}/{YYYYMMDD}_1.csv`（+ 同目录 `index.xml`） | 同一个 CSV | `/sj/ccpm/{YYYYMM}/{DD}/{product}_1.csv` |
| SHFE | `https://www.shfe.com.cn/data/tradedata/future/dailydata/kx{YYYYMMDD}.dat` | `/option/dailydata/kx{ud}.dat` | `/future/dailydata/pm{ud}.dat` |
| INE | `https://www.ine.cn/data/tradedata/future/dailydata/kx{YYYYMMDD}.dat` | `/option/dailydata/kx{ud}.dat` | `/future/dailydata/pm{ud}.dat` |
| CZCE | `https://www.czce.com.cn/cn/DFSStaticFiles/Future/{YYYY}/{YYYYMMDD}/FutureDataDaily.txt` | `/Option/{YYYY}/{ud}/OptionDataDaily.txt` | `/Future/{YYYY}/{ud}/FutureDataHolding.txt` |

四家都有「历史打包 zip」——**不接**（没有解压能力，§3）。

**验收判据（2026-11-27 实测值，可逐位核对）**

| dataset | 判据 |
|---|---|
| `cffex:futures-daily` / `option-daily` | `IF2612` 收盘 **4075** / 结算 4058.6 / 量 **159665**；`HO2612-C-2450` Delta **0.988**；且 CSV 与 `index.xml` 逐合约 `(volume, closeprice, openinterest)` 全等 |
| `cffex:position-rank` | `IF_1.csv` rank1 成交量 = **中信期货(代客) 62543** |
| `shfe:*` | `cu2612` 收盘 **95980** / 结算 94300 / 量 50557 / 持仓 80872；`ag2701C11000` Delta **0.329598**；`cu2612` rank1 = **国泰君安 15618** |
| `shfe` 反向 | 日行情里**不能出现** `sc*`/`lu*`/`nr*`/`bc*`/`ec*`（能源品种归 INE） |
| `ine:*` | `sc2701` 收盘 **602.4** / 结算 597.9 / 量 **111734**；`sc2701C415` Delta **0.996289** |
| `czce:*` | `AP612` 收盘 **7009** / 结算 7007 / 量 433；`AP703C4500` DELTA **0.9378**；品种级 `AP` rank1 = 国泰君安（代客）76,711；**同一解析器要能读 2017-01-03（GBK）** |

**每个新包的固定工序**照 [ROADMAP §8–§9](../../provider/ROADMAP.md)（骨架 → 面 → 测试 → 构建自检 →
`check:all` → e2e → 文档 → 接线）。接线成本：根 `package.json` 两条链 + workbench 两行 +
`provider-catalog.ts` 一项 + 分组字典（`futures` 组已存在，`client/provider-catalog.ts:13`；
chips 用 `snapshot` 与 `rank`）。四个包**都进 workbench**（许可侧只有通用版权声明）。

## 10 · 未核实清单（不许猜）

| 项 | 状态 | 原因 |
|---|---|---|
| 申万 xls 再分发许可 | 未核实 | `/swindex/` 403、无 robots、条款在 1.35 MB `umi.js` 里零命中 |
| 深交所两项的一切行为 | 未核实 | `*.szse.cn` 本机不可达，零个真实响应 |
| 见闻日历用户协议 | 未核实 | `/terms`、`/copyright`、`/legal/terms-of-use`、`llms.txt` 全 **500** |
| 郑商所法律声明原文 | 未核实 | 条款页 412（JS 挑战），纯 HTTP 取不到正文 |
| 各家频率限制 | 未核实 | 无公开配额声明；本轮单站点 ≤40 次串行，未见 429/封禁 |
| 深交所 ETF 份额字段口径 | 未核实 | 只能按 skill 代码推定，标注了「推定」 |

---

## 11 · 一手记录

三份**工作底稿**（`.tmp/` 是 gitignore 的，不进仓库）：`macro.md`（6 个宏观源的 GET 链与许可原文）、
`futures.md`（三面实测、载荷实测、INE 归属、单合约历史四问）、`misc.md`（5 项零碎 +
`A_SHARE_HOLIDAYS` 5 份副本比对）。长期保留的事实已摘进本文：结论、逐字条款、实测值与验收判据都在上面，
底稿丢了不影响开工；需要再核一次就照各节的 URL 与日期重跑。

---

## 12 · 准入复核：官方公开 API

**标准（2026-11-28 追加，用户明确）**：只做**有官方公开 API** 的 provider；
不做网页爬取；不许用未公开的私有接口（含从网页/App 里逆向出来的无文档接口）。

### 12.1 逐源复核：我们实测用的到底是哪条通道

| 源 | 实测通道 | 通道性质 |
|---|---|---|
| 社融 | `pbc.gov.cn` 索引页 → 年份页 → 专题页 → 附件（htm/xls/pdf） | 网页 + 附件 |
| PMI | `stats.gov.cn/sj/zxfb/` 文章页（HTML 正则） | 网页 |
| 中债曲线 | `yield.chinabond.com.cn/.../historyQuery`（回 HTML 表） | 网页后端 |
| 货币网 FR/FDR | `.../r/cms/www/chinamoney/data/currency/frr-chrt.csv`（页面图表用的静态资源） | 站点静态资源（未文档化） |
| LPR | 东财 `datacenter-web` 报表 | 第三方网页后端 |
| 见闻日历 | `api-one-wscn.awtmt.com/apiv1/finance/macrodatas` | 第三方网页后端 |
| SHFE / INE | `/data/tradedata/.../kx<ymd>.dat`（内容是 JSON） | **官方按日发布的数据文件** |
| CZCE | `/cn/DFSStaticFiles/.../<ymd>/<name>.txt` | **官方按日发布的数据文件** |
| CFFEX | `/fzjy/mrhq/<ym>/<dd>/<ymd>_1.csv` + 同目录 `index.xml` | **官方按日发布的数据文件** |
| GFEX | `POST /u/interfacesWebTiDayQuotes/loadList` | 网页后端（表单 POST） |
| 上金所 | `POST /graph/Dailyhq` | 网页后端 |
| 新浪复权因子 | `finance.sina.com.cn/realstock/company/<sym>/qfq.js` | 第三方静态资源（未文档化） |
| 上交所 ETF 份额 | `query.sse.com.cn/commonQuery.do?sqlId=…` | 网页后端 |
| 深交所 ETF 份额 | `fund.szse.cn/api/report/ShowReport/data` | 网页后端 |
| 上证 e 互动 | `sns.sseinfo.com` 列表页 + AJAX | 网页 |
| 申万行业 | `swsresearch.com/swindex/pdf/...xls` | 官方附件（未文档化） |
| 深交所交易日历 | `szse.cn/api/report/exchange/onepersistenthour/monthList` | 网页后端 |

**结论：17 个源里，没有一个满足「有文档的官方公开 API」。**
最接近的是四家交易所的**按日数据文件**（静态 URL、无鉴权、官网「数据」栏目直链、官方发布），
但它们也**不是 API**，且没有一份公开的接口文档。

### 12.2 官方的程序化通道确实存在，但是**付费/授权**

| 供应方 | 程序化通道 | 性质 |
|---|---|---|
| 上证所信息网络（上交所） | `sseinfo.com` 的「上证行情服务 Level-1 / Level-2 / 股票期权 / 固定收益 / 历史数据」 | 商业授权数据服务 |
| 中央结算公司（中债） | ChinaBond **datagate** / **Dr.Quant** / 授权数据商（页脚逐字给出）| 商业授权 |
| 深交所 | 深证信数据服务 | 商业授权 |
| 五家期货交易所 | 会员/授权行情接口、数据服务 | 会员制或商业授权 |
| 外汇交易中心（CFETS） | 向交易中心申请，或走「授权信息商」 | 书面许可 |

这些是「官方且公开」的 API —— 只是**不免费**，且要先签合同拿凭据。
**社融 / PMI / 中债曲线 / FR·FDR / LPR 里，社融与 PMI 连付费通道都没有对外 API**（统计局没有对外数据接口）。

### 12.3 三种读法，各自能做什么（**B 已被采纳**）

| 读法 | 含义 | 结果 |
|---|---|---|
| **A · 严格** | 只认有文档的免费官方 API | **这 17 个全部不做**。宏观要补只能改走 IMF / World Bank / BIS / OECD 的官方 API（能拿 CPI/储备/信贷/GDP，**拿不到社融、PMI、中债、FR/FDR、LPR**）；国内期货与 A 股零碎数据维持现状 |
| **B · 官方数据文件也算** ✅**已采纳** | 「官方公开发布、无鉴权、静态地址」的数据文件视同公开接口，但**网页解析与网页后端一律不做** | 可做 4 家：`cffex` / `shfe` / `ine` / `czce` 的日行情 + 期权 + 持仓排名（GFEX 与 SGE 是 POST 后端，不做）；宏观 5 项与零碎 5 项全不做 |
| **C · 允许官方付费/授权数据源** | 官方 API 但不免费（签合同、拿凭据） | 中债曲线、交易所全量行情/期权/持仓、沪深 ETF 份额与交易日历可做（凭据面已有）；**社融 / PMI 仍然做不了** |

### 12.4 这条规则与现有代码的落差（**只约束新增，老包不动**）

现有 A 股 provider **大多建在无文档的网页后台上**：`tencent`（`qt.gtimg.cn` / `ifzq.gtimg.cn`）、
`eastmoney`（`push2` / `datacenter` / `clist`）、`sina`（`hq.sinajs.cn` / `jsonp`）、`ths`（GBK 页面）、
`cninfo`（表单 POST）。若把新标准**追溯**到它们，那是另一个量级的改造，必须单独立项；
若只约束**新增** provider，就要把这条写进 `AGENTS.md` / provider 技能，避免下一个包又按老路子来。

### 12.5 决策（2026-11-28）

- **口径取 B**：官方按日发布、无鉴权、静态地址的数据文件视同公开接口；网页解析与网页后端不算。
- **规则只约束新增 provider**：现有 `tencent` / `eastmoney` / `sina` / `ths` / `cninfo` 等建在无文档接口上的包
  **原样保留、不做追溯改造**。这条要写进 `AGENTS.md` 与 provider 技能，否则下一个包还会按老路子上。
- 结论：§9 收窄为 4 个包（`cffex` / `shfe` / `ine` / `czce`，各 3 个 dataset）。
  宏观（社融/PMI/中债/FR·FDR/LPR）与零碎（申万/因子/ETF 份额/e 互动/交易日历）**全部不做**，
  端点与坑仍留在本文 §4–§6 备查。
- 若将来签了中债 / 上证所信息 / 深证信 的授权（读法 C），这份文档的 §4.3、§6.2、§6.3 可以直接拿来开工。

---

## 12.6 · 修订（2026-12-05）：放宽到「发布方自己的官方渠道」

§12.5 的「宏观与零碎全部不做」建立在「只认静态数据文件」这条判据上。用户复核后改为：
**官方数据文件、官网数据接口（含表单 POST 后端）、官方发布页的结构化数据都算**，
前提是发布方就是数据的主人。§12.5 收窄为 4 个包的结论作废。

按新口径已准入并落地：

| 源 | 通道 | 包 |
|---|---|---|
| 广期所 | 官网 `POST /u/interfacesWebTiDayQuotes/loadList` | `provider-gfex` |
| 上金所 | 官网 `POST /graph/Dailyhq` | `provider-sge` |
| 港交所北向 | 每日统计静态文件 `data_tab_daily_*.js` | `provider-hkex` |
| 通达信盘后包 | 官网每日 zip（自带 `node:zlib` 解压） | `provider-tdx` |
| 申万行业 | 官网 xls 附件 | `provider-sws` |
| 中债曲线 | `historyQuery` HTML 表格 | `provider-chinabond` |
| 货币网 FR/FDR | 站点数据 CSV | `provider-chinamoney` |
| 人民银行社融 | 索引页 → 年份页 → 专题页 → xls 附件 | `provider-pbc` |
| 统计局 PMI | 发布页文章正文 | `provider-nbs` |
| 沪深 ETF 份额 | `query.sse.com.cn` / `fund.szse.cn` | `provider-sse` / `provider-szse` 的 dataset |
| 上证 e 互动 | `sns.sseinfo.com` 列表接口 | `provider-sse` 的 dataset |

仍然不做：第三方转载源的自由抓取、需要逆向签名的 App 接口、付费授权源（中债 datagate、
上证所信息网络、深证信）—— 后者要凭据与合同。
