# Fincept 数据源盘点：下一批 provider 候选

**Status:** needs-triage
**Date:** 2026-11-28
**核对对象:** `references/FinceptTerminal` @ `v4.5.3-4-g914134de5`（2026-11-19，`fincept-qt/CMakeLists.txt:36` 声明 `VERSION 4.5.3`）
**目的:** 在现有 26 个 provider 之外，找出 Fincept 里**能接进 dsh-invest 的数据源**，给出面映射、证据与批次建议。
**关系:** 补 [22 §5 短名单](../../architecture/22-data-coverage-roadmap.md) 的候选池；能不能接仍按 [17 §2 三道闸](../../architecture/17-data-source-plugins.md) 判。

---

## 0 · 一句话

Fincept 的 README 写「800+ primary data sources」（`README.md:19`），代码里**目录化的是 204 个** connector（`fincept-qt/resources/data_connectors.json` 的 `connectors` 数组），脚本目录 253 个 `.py`。
其中与本仓库有关的 **130 个**（Markets 34 / Crypto 12 / Macro 45 / China 5 / Energy 28 / News 6），但真正能补我们空白的只有 **20 个左右的源**（§4 与 §5），其中 **7 个包**值得先做（一包一供应方），且全部免 key：

| 批次 | 包 | 一句话 | 填 22 号路线图的哪层 |
|---|---|---|---|
| A1 | `provider-federal-reserve` | Fed H.15 国债曲线 + NY Fed SOFR/EFFR | **11 宏观利率（现只有一张日历）** |
| A2 | `provider-ecb` | ECB SDMX：收益率曲线 / 关键利率 / HICP | **11 宏观利率** |
| A3 | `provider-bis` | BIS：政策利率 / 信贷 / 房价 / REER | **11 宏观利率** |
| A4 | `provider-cftc` | CFTC 持仓报告（COT）7 张报表 | **13 期货（缺持仓排名）** |
| A5 | `provider-sec` | SEC EDGAR 公告 + XBRL 单指标 | 7 公告（美股侧为 0）、6 基础 |
| A6 | `provider-worldbank` | World Bank Pink Sheet 商品月度价（1960 起） | 13 期货/商品长期 |
| A7 | `provider-cboe` | CBOE 指数日线 CSV（VIX/VVIX/SKEW…） | 1 行情（波动率） |

**它帮不上的地方同样明确**：A 股宏观（社融/PMI/中债/LPR）、研报 PDF 与一致预期、可转债条款、解禁/增减持/回购/调研、财联社与新闻联播 —— Fincept 这些要么没有，要么只是 AkShare 的 Python 封装（见 §6.2）。**中国市场不要指望它。**

---

## 1 · 它的数据层长什么样

### 1.1 组织方式（代码事实）

- 一个源 = 一个 Python 脚本，`python <script> <command> [args...]`，结果 JSON 打到 stdout；失败是 `{"error": ...}`（`data_connectors.json` 的 `convention` 字段逐字如此）。
- 每个脚本自己读环境变量取 key（如 `FINNHUB_API_KEY`，`scripts/finnhub_data.py:15`），不是统一凭据层。
- `resources/data_connectors.json` 是**生成物**：`generated_by` = `.github/scripts/gen_data_connectors.py`，人工修正只在 `scripts/connector_overrides.json`（该生成脚本在仓库里可读：`.github/scripts/gen_data_connectors.py`）。
- 目录里每个 connector 带 `category` / `region` / `commands[].params` / `key_required` / `broken`。**`key_required` 是他们自己逐个读脚本 + 无 key 冒烟跑得出的**（`connector_overrides.json` 的 `_doc` 逐字：*"decided by reading the script and checked with a keyless smoke run"*）——但**不是每个都对**：`twelve_data.py` 标 `key_required: false`，代码里 `API_KEY = os.environ.get('TWELVE_DATA_API_KEY', '')`（`scripts/twelve_data.py:13`）并把空 key 拼进请求。用它的时候要自己复核。

### 1.2 目录统计

| 项 | 数 | 依据 |
|---|---|---|
| `scripts/*.py` | 253 | `ls scripts/*.py` |
| 目录化 connector | **204** | `data_connectors.json` → `connectors` |
| 免 key | 145 | 同上 `key_required` 缺省 |
| 需 key | 59 | 同上 |
| 自己标 `broken` | 4（unctad / govtrack / faostat / transparency_budget） | 同上 `broken` 字段 |
| 未入目录 | 49 = 26 个 `akshare_*.py` + 23 个工具/支撑脚本（`fincept_paths` / `screener_data` / `prediction_kalshi` / `prediction_polymarket` / `databento_*` …） | `ls scripts` 与目录差集 |

分类分布：Government 48、Macro 45、Markets 34、Energy/Climate 28、Geo 14、Crypto 12、Academic 8、News 6、China 5、Shipping 3、Other 1。

### 1.3 三条不能照抄的地方

1. **每个源起一个 Python 进程**。这是它侧栏里"数据源"页的统一执行模型，不是我们的：我们一个包一个 provider，进程内走 `EgressPort`。已在 [10 §Fincept](../../architecture/10-reference-review.md) 的评审里记过。
2. **许可**。Fincept 是 **AGPL-3.0**（`LICENSE:1-2`），我们的 26 个 provider 包是 **MIT**（各包 `package.json`）。⇒ **只能读它的端点与字段当线索，不能把脚本逻辑翻译进 MIT 包**（17 §2 闸 3）。本文所有"接法"都是从端点重写的建议，不是移植。
3. **没有推送**。目录里的 204 个 connector 都是 HTTP 请求/响应（`scripts/exchange/ws_stream.py` 那类是交易侧支撑，不在目录里）⇒ 对我们只涉及 `dataset` / `history` / `detail` 三个面，**不碰 `stream`**。

---

## 2 · 筛选口径

一个候选要同时过三关才进 §4：

1. **落得到已有的面**：`dataset`（任意命名 JSON）、`detail`（`announcements` / `profile`）、`history`（只有 OHLCV）。落不到就不提（例如"资金流曲线"仍没有 `SeriesKind`）。
2. **补 [22 §3](../../architecture/22-data-coverage-roadmap.md) 的空白**，或明显强于现有源。已经有的同源直接排除：FMP、Polygon、Twelve Data、Tiingo、Alpaca、Yahoo、CoinGecko 我们都有了（17 §3.0）。
3. **过 17 §2 三道闸**：`EgressPort` 能发（HTTP，不要裸 TCP / 不要本地网关）、依赖轻、许可与 ToS 可接受。

---

## 3 · 实测记录（2026-11-28，本机 curl；SEC 等带 UA，其余默认）

只用 GET/HEAD 探活与量体积，没取全量、没落库。`code/size` 是响应码与响应体字节数。

| # | 端点 | code / size | 结论 |
|---|---|---|---|
| 1 | `https://www.sec.gov/files/company_tickers.json` | 200 / 796 151 | 可用（需要带联系方式的 UA） |
| 2 | `https://data.sec.gov/submissions/CIK0000320193.json` | 200 / 164 647 | 可用 |
| 3 | `https://data.sec.gov/api/xbrl/companyconcept/CIK0000320193/us-gaap/Revenues.json` | 200 / 2 252 | 可用，**单指标很小** |
| 4 | `https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json` | 200 / **3 859 564** | 可用但**太大**，见 §4.3 |
| 5 | `https://publicreporting.cftc.gov/resource/6dca-aqww.json?$limit=1` | 200 / 4 720 | 可用（无 token） |
| 6 | `https://www.federalreserve.gov/datadownload/Output.aspx?rel=H15&…` | 200 / 1 010 330 | 可用，CSV 宽表，1962 起 |
| 7 | `https://markets.newyorkfed.org/api/rates/secured/sofr/last/1.json` | 200 / 256 | 可用 |
| 8 | `https://data-api.ecb.europa.eu/service/data/YC/…?format=csvdata` | 200 / 1 560 | 可用，**CSV 比 XML 好解析** |
| 9 | `https://stats.bis.org/api/v1/data/WS_LONG_CPI/M.US.628?format=csv` | 200 / 52 957 | 可用 |
| 10 | `https://thedocs.worldbank.org/…/CMO-Historical-Data-Monthly.xlsx`（HEAD） | 200，`content-type` = xlsx | 可用，走 `binary: true` + SheetJS |
| 11 | `https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv` | 307 → 200 / 475 318 | 可用（1990 起；307 跳到 `cdn-api.cboe.com`，跟随重定向后才 200） |
| 12 | `…/delayed_quotes/quotes/all_us_indices.json` | 307 → 403 | **被 Cloudflare 挡**（浏览器 UA 也不行） |
| 13 | `https://cdn.cboe.com/api/global/futures/vx_eod_curve.json` | 403 | 挡 |
| 14 | `https://nfs.faireconomy.media/ff_calendar_thisweek.json` | 200 / 10 455 | 可用；重复下载回 429 |
| 15 | `https://api.alternative.me/fng/?limit=1` | 200 / 216 | 可用 |
| 16 | `https://api.llama.fi/v2/chains` | 200 / 58 535 | 可用 |
| 17 | `https://api.llama.fi/protocols` | 200 / **9 729 130** | 可用但太大，不能整表做载荷 |
| 18 | `https://api.dexscreener.com/latest/dex/search?q=pepe` | 200 / 30 483 | 可用 |
| 19 | `https://api.coinpaprika.com/v1/tickers?limit=2` | 200 / 1 676 | 可用 |
| 20 | `https://api.blockchain.info/stats` | 200 / 577 | 可用 |
| 21 | `https://api.openfigi.com/v3/mapping`（POST） | 200 | 可用（无 key 限 25 次/分） |
| 22 | `https://scanner.tradingview.com/america/scan`（POST） | 200 / 109 | 可用，但**非官方端点**（ToS 灰） |
| 23 | `https://api.nasdaq.com/api/calendar/earnings?date=…` | HTTP/2 INTERNAL_ERROR | 本机不可用（要浏览器头/HTTP1.1） |
| 24 | `https://multpl.com/shiller-pe` | TLS 失败 | 本机不可用（反爬） |

**没测**：所有需要 key 的源（Finnhub / Quiver / CoinGlass / EIA / Tradier / Kalshi 账户接口）。

---

## 4 · 批次 A：建议接入（7 个包，全部免 key）

### 4.1 利率三件套 —— Fed / ECB / BIS

**上游与证据**

| 源 | 端点 | 代码 |
|---|---|---|
| Fed 国债收益率（H.15） | `federalreserve.gov/datadownload/Output.aspx?rel=H15&series=…&filetype=csv` | `scripts/federal_reserve_data.py:315-319` |
| NY Fed SOFR | `/api/rates/secured/sofr/search.json` | `scripts/federal_reserve_data.py:176` |
| NY Fed EFFR | `/api/rates/unsecured/effr/search.json` | `scripts/federal_reserve_data.py:110` |
| ECB SDMX | `data-api.ecb.europa.eu/service/data` | `scripts/ecb_sdmx_data.py:12` |
| BIS SDMX | `stats.bis.org/api/v1` | `scripts/bis_data.py:48` |

**面**：三个包各自只出 `dataset` —— `provider-federal-reserve`：`fed:h15` / `fed:sofr`；
`provider-ecb`：`ecb:yield-curve` / `ecb:policy-rate` / `ecb:hicp`；`provider-bis`：`bis:policy-rate` / `bis:credit` / `bis:house-price` / `bis:reer`。
**形状**：`(series, range) -> [{date, value}]`；H.15 一次给 11 个期限，用参数选期限而不是回整表。
**坑**

- H.15 是「5 行元数据 + 宽表」的 CSV，解析要跳头（`federal_reserve_data.py:328` 的 `header=5`）；空值是 `ND` 或空串，不是 0。
- H.15 整表 **1 MB**，而 dataset 载荷上限 512 KiB（[`dataset.ts:23`](../../../packages/dsh-invest/src/shared/invest/dataset.ts#L23)）⇒ **默认只回最近 N 期**，全历史要参数显式要并自己截。
- ECB 的 series key 很长（实测 `YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y`），把它做成 `params.series` 白名单 + `help`，不要让用户手拼。
- BIS 有 30 个命令，只接 4 个：政策利率 / 信贷 / 房价 / 实际有效汇率。其余是 SDMX 元数据浏览，接进来只是把它的目录页搬过来。
- 四个源**都没有市场轴** → 只能 `dataset`。不要为了上图硬造 `assetClass: 'macro'` 的 venue：`MARKET_FAMILIES` 里没有 macro，`assetClass` 只是展示轴（[`manifest.ts:440`](../../../packages/dsh-invest/src/shared/invest/manifest.ts#L440)）。

**2026-11-28 裁定（用户）：不合包。** 拆成三个包 —— `provider-federal-reserve`（H.15 + SOFR/EFFR）、`provider-ecb`、`provider-bis`。
依据是仓库的建包纪律：按供应方建包（`dsh-invest-provider-<供应方>`），不按主题聚合。
逐包卡片（面 / 参数 / 验收 / 体量）见 [ROADMAP](../../provider/ROADMAP.md) §4.3–§4.5。

**验收**：`fed:h15` 的 10Y 序列长度 > 1000 且最近一期与财政部当日 10Y 差 < 0.01；`fed:sofr` 有最近 30 个交易日；`ecb:policy-rate` 与 ECB 官网一致；`bis:policy-rate` 有 US 与 CN 最近一期。

### 4.2 `provider-cftc` —— 期货持仓

**上游**：`publicreporting.cftc.gov`（Socrata），7 张报表 id 在 `scripts/cftc_data.py:53-61`：legacy futures-only `6dca-aqww`、legacy combined `jun7-fc8e`、disaggregated `72hh-3qpy` / `kh3c-gbw2`、TFF `gpe5-46if` / `yw9f-hn96`、supplemental `4zgm-a668`。
查询是 `/resource/{id}.json?$limit&$where&$order`（`cftc_data.py:288`）。

**面**：`dataset` ×1，`cftc:cot`，参数 `market` + `report` + `date`。
**形状**：某周某合约的多空持仓（commercial / non-commercial / managed money…），按 `report_date_as_yyyy_mm_dd` 倒序（代码里就是这么排的，`cftc_data.py:460`）。
**坑**

- 周频（周五发布），不是 K 线；`dataset` 是唯一诚实的位置。
- Socrata 无 token 有隐性限流（**本次未测阈值**）⇒ 包内串行 + 缓存最近一期，别按标的扇出。
- `$where` 要 encode；市场名用 `market_and_exchange_names` 精确匹配时注意它带交易所后缀。
- `key_required` 是 false，但 `CFTC_APP_TOKEN` 可选（`cftc_data.py:46`）——有 token 就带上，属于"可选凭据"，写法参照 coingecko 的可选 key。

**验收**：`cftc:cot` 取 `CRUDE OIL` 的 legacy 报表，返回当周 commercial long/short，行数 > 0 且日期是最近一个周五。

### 4.3 `provider-sec` —— 美股公告 + 基本面

**上游**：`data.sec.gov`（`sec_data.py:37`）与 `www.sec.gov`（`sec_data.py:38`）。

| 能力 | 端点 | 代码 |
|---|---|---|
| 代码↔CIK 映射 | `www.sec.gov/files/company_tickers.json` | `sec_data.py:158` |
| 公司公告列表 | `data.sec.gov/submissions/CIK{cik}.json` | `sec_data.py:207` |
| 单指标财务 | `data.sec.gov/api/xbrl/companyconcept/CIK{cik}/{taxonomy}/{tag}.json` | `sec_xbrl_data.py:12`（前缀） |
| 公告正文 | `www.sec.gov/Archives/edgar/data/{cik}/…` | `sec_data.py:242` |

**面**

- **`detail`（detail-only venue `sec`）**：`announcements`（10-K/10-Q/8-K/13F… 列表 + 文档链接）+ `profile` 并入一段（公司名 / CIK / SIC）；**不做股东表**，见坑。形状与 `cninfo` 完全一致（[`cninfo/shared/manifest.ts`](../../../integrations/dsh-invest-provider-cninfo/src/shared/manifest.ts)），可以直接照它建包。
- **`dataset` ×1**：`sec:xbrl`，参数 `symbol` + `concept`（如 `Revenues` / `NetIncomeLoss`），返回该指标的时间序列。

**坑（这条最重要）**

- **不要接 `companyfacts` 全量**。实测 AAPL 一份 3.86 MB（§3 #4），大公司更多；我们的 `fetchJson` 把整个响应读进内存（22 号 C 档 6 已记「响应体上限未做」），而 dataset 载荷上限 512 KiB。用 `companyconcept`（实测 2.2 KB/指标）或只回填公告索引。Fincept 自己就是 `companyfacts` → 内存里过滤（`sec_data.py:887-905`），照抄会在我们这儿炸。
- **SEC 要求带联系方式的 UA**：`sec_data.py:43-45` 逐字 `'User-Agent': 'Fincept Terminal - financial analysis tool (support@fincept.in)'`。我们用 `EgressPort.fetchJson(url, { headers })` 覆盖（端口支持自定义 headers，[`manifest.ts:97`](../../../packages/dsh-invest/src/shared/invest/manifest.ts#L97)），UA 里要能联系到人；不填可能 403。
- **它的"内部人交易"只是索引，"机构持仓"明确没做**：`sec_data.py:601` 的 note 逐字 *"Form 4 filing index only: transaction details … are not parsed"*；`sec_data.py:629` 逐字 *"Not implemented: institutional ownership needs every institution's 13F-HR holdings aggregated"*。⇒ 我们只做公告列表与文档链接，**不要**顺手宣称有内部人明细。这条正好是我们「不编造」纪律的反面教材。
- `accepts` 要认美股 venue 白名单（`fmp` / `fmp-1d` / `yahoo.us` / `polygon` / `twelvedata` / `alpaca` / `tiingo`），否则详情面板永远轮不到它；写法照 `cninfo/src/host/detail.ts:179-188` 的 venue 集合。
- 公告是**流**（有时间序与游标）：游标用 accession number 或 filingDate，别用 offset。

**验收**：AAPL 详情页的公告 tab 出最近 20 条 10-K/10-Q/8-K，点开是 sec.gov 原文链接；`sec:xbrl` 取 `NetIncomeLoss` 至少 8 个季度。

### 4.4 `provider-worldbank` —— 商品长期价格

**上游**：Pink Sheet 的官方 xlsx，`thedocs.worldbank.org/…/CMO-Historical-Data-Monthly.xlsx`（`scripts/world_bank_commodity_data.py:18-19`；页面正则找链接 `:54`）。实测 HEAD 200 + `content-type: …spreadsheetml.sheet`。
**面**：`dataset` ×1，`worldbank:commodities`，参数 `group`（energy/metals/agriculture/fertilizers/index）+ `range`。
**形状**：月度，1960 起，70+ 品种。
**坑**

- xlsx 走 `binary: true` + `xlsx`（SheetJS），`cnindex` 是现成先例（[`cnindex`](../../../integrations/dsh-invest-provider-cnindex)）。
- 文件 multi-sheet、首几行是说明，表头要按 sheet 定位，不能写死行号。
- 月度数据不是 K 线；上图只能走 dataset 的 sparkline（`SeriesKind` 仍只有 `trade`）。

**验收**：`worldbank:commodities` 取 `energy`，Brent 覆盖 1960-01 至最近一个完整月（月初值要能从说明行里定位出来，不能因为表头偏移丢首行）。

### 4.5 `provider-cboe` —— 波动率指数

**上游**：`cdn.cboe.com/api/global/us_indices/daily_prices/{SYMBOL}.csv`（`scripts/cboe_vix_data.py:17`），实测 VIX 200 / 475 KB，1990 起。注意它先回 **307** 跳到 `cdn-api.cboe.com`，跟随重定向后才 200。
**面**：`history`-only venue `cboe`（`assetClass: 'index'`、`family: 'stock'`、`1d`、`adjust: 'none'`），symbol 用 `VIX` / `VVIX` / `SKEW`（文件名是 `{SYMBOL}_History.csv`，每个 symbol 接之前逐个探活）；另可加 `dataset` 做多指数横截面。
**坑**

- **只接 CSV**。它的 delayed quotes JSON 与 VX 期限结构在本机是 307→403 / 403（§3 #12/#13，Cloudflare），接了就每天挂一次。
- CSV 自带 OHLC（实测表头 `DATE,OPEN,HIGH,LOW,CLOSE`），但**只有日线** ⇒ `caps` 只声明 `1d`，不要声明分钟。
- 307 的目标主机与源主机不同（`cdn-api.cboe.com`）；跟着核心的默认重定向走没问题，但冒烟测试要按「307 也算通」写。
- 指数身份写法照 `tencent.index`（`assetClass: 'index'` + `family: 'stock'`，[`tencent/shared/manifest.ts:269-307`](../../../integrations/dsh-invest-provider-tencent-finance/src/shared/manifest.ts#L269-L307)）。

**验收**：图表选 `cboe:VIX` 日线，返回 > 5000 根，2020-03-16 收盘 82.69（±0.01）。

> **为什么 CBOE 放 A 批**：它是最便宜的一个（一个 CSV + 一个 history-only venue，~400 行），而"波动率"是我们完全空着的一格。

---

## 5 · 批次 B：按需（先不做，缺什么补什么）

| 候选 | 上游 / 证据 | 面 | 为什么不是 A |
|---|---|---|---|
| `provider-defillama` | `api.llama.fi`（`defillama_data.py:13-16`） | `dataset` ×2–3（chains / protocol / stablecoins） | 价值明确但**不是 K 线**；`protocols` 整表 9.7 MB 不能做载荷，只能单协议或链维度 |
| `provider-dexscreener` | `api.dexscreener.com`（`dexscreener_data.py:12`） | `dataset` ×1 | DEX 交易对与 binance/ccxt 重叠一部分；无 key 但端点非官方 |
| `provider-alternative-me` | alternative.me（`alternative_me_data.py:14`） | `dataset` ×1 | 恐慌贪婪；一张卡的量级，单独成包 |
| `provider-blockchain-com` | blockchain.com（`blockchain_com_data.py`） | `dataset` ×1 | BTC 链上；同上 |
| `provider-forex-factory` | Forex Factory 周历（`economic_calendar.py:31`） | `dataset` ×1 | 与 `eastmoney:calendar`（华尔街见闻）**同一格**，只多全球覆盖；且它回 429，要自己缓存（`:34-39`） |
| `provider-openfigi` | `api.openfigi.com/v3`（`openfigi_data.py:13`） | `dataset` ×1 | 是"标识映射"而不是行情；对自选/目录有用，但没有用户直接看得见的页面 |
| `provider-nasdaq` | `api.nasdaq.com`（`nasdaq_data.py:32`；带 Origin/Referer，`:95-96`） | `dataset`（IPO/财报日历/选股） | 本机 HTTP/2 直接失败；非官方端点，稳定性未知 |
| `provider-kalshi` | `api.elections.kalshi.com`（`prediction_kalshi.py:72-74`） | `venue`（catalog/history/quote + execution） | 22 号路线图的 P2；Fincept 只给了**交易侧**：RSA-PSS(SHA256) 签 `ts+METHOD+path`、头 `KALSHI-ACCESS-*`（`prediction_kalshi.py:97-110`），**没有行情端点**，要从 Kalshi 官方文档补 |
| `provider-tradier` | `api.tradier.com` / sandbox（`src/trading/brokers/tradier/TradierBroker.cpp:24-28`、`:88`） | `execution` | 美股券商，OAuth 换 token + Bearer；是"扩执行面"不是"补数据空白" |
| `provider-finnhub`（key） | `finnhub.io/api/v1`（`finnhub_data.py:15-16`） | `dataset` | 补**美股一致预期/新闻**，但要 key；A 股一致预期它给不了 |
| `provider-coinglass`（key） | `open-api.coinglass.com` | `dataset` | 清算/OI/资金费，crypto 永续用得上；付费 key |
| `provider-quiverquant`（key） | `api.quiverquant.com/beta`（`quiverquant_data.py:13-14`） | `dataset` | 国会交易/政府合同，另类数据，受众窄 |
| `provider-tradingview` | `scanner.tradingview.com`（`tradingview_data.py:12`、`:33`） | `dataset` | 全球选股很强，但**非官方端点 + ToS 灰**，按 17 §2 闸 3 不优先 |

---

## 6 · 不接，以及为什么

### 6.1 冗余（我们已有同源或更强）

`yfinance` / `yh_finance` / `twelve_data` / `polygon_io` / `tiingo_data` / `alphavantage`(×2) / `eodhd` / `simfin` / `intrinio` / `marketstack` / `openbb` / `coingecko` / `coinmarketcap` / `cryptocompare` / `coincap` / `messari` / `glassnode` —— 我们都有对应包或更强的官方源（17 §3.0）。
`fmp_extra`（DCF/estimates/holders）**不新建包**，要的话是给现有 `fmp` 包加 dataset。

### 6.2 只是 Python 库封装

`akshare_*.py` 26 个、`baostock_data.py`、`fetch_company_news.py`（`gnews` 库）、`openbb_data.py`、`databento_*.py`、`quantstats_*` / `ffn_analysis` / `optimize_portfolio_weights`（分析库）。

- AkShare 那 26 个脚本合计 **974 个去重后的 `ak.*` 调用**（单份 `akshare_misc.py` 就有 107 个），全是 AkShare 函数；端点清单与 [`a-stock-data`](../../../.agents/skills/a-stock-data) V3.10.3 的 15 层高度重合。**对我们的价值 = 端点线索，不是 provider**：它对中国宏观/期货/可转债那几格的帮助，a-stock-data 已经能提供，且我们已有更靠前的落点（22 号 §3 的 11/13/15 层）。
- BaoStock 是 **TCP 二进制**，过不了 `EgressPort`（22 号 §6 负清单已写）。
- GNews 封装的是 Google News RSS：能重写，但属于"再加一个新闻源"，而我们缺的是财联社/新闻联播那种**中文源**，它给不了。

### 6.3 域外或价值不足

45 家央行里除 Fed/ECB/BIS 外的单国序列（BoJ/BoE/SNB/RBA…，与 BIS 重叠、受众窄）、28 个能源/气候、14 个地缘、48 个政府统计、8 个学术、3 个航运、6 个杂项新闻（GitHub/Numbeo/Wikipedia/IndexMundi）、17 家印度券商（`src/trading/BrokerRegistry.cpp:157-176`）、MetaTrader 托管桥、IBKR（本地 TWS socket，过不了闸 1）、`multpl`（反爬，§3 #24）、`TradingView`（ToS）。

---

## 7 · 落地顺序与工作量

> 排期、状态与逐包卡片在 [docs/provider/ROADMAP.md](../../provider/ROADMAP.md)；本节只保留「为什么是这个顺序」的推理。

| 顺序 | 包 | 面 | 体量（参照现有包 `src/` 行数） | 依赖 |
|---|---|---|---|---|
| 1 | `provider-cftc` | 1 dataset | 500–700（`ths` 635） | 零 |
| 2 | `provider-cboe` | history venue + 1 dataset | 400–500（`yahoo` 489） | 零 |
| 3 | `provider-federal-reserve` | 2 dataset | 400–600 | 零 |
| 4 | `provider-ecb` | 3 dataset | 300–500 | 零 |
| 5 | `provider-bis` | 4 dataset | 400–600 | 零 |
| 6 | `provider-worldbank` | 1 dataset | 500–700 | `xlsx`（`cnindex` 已在用） |
| 7 | `provider-sec` | detail + 1 dataset | 900–1 200（`cninfo` 764） | 零 |

**每个包的固定工序**（22 号 §4 B 档同款）：`locale/` + README + CHANGELOG + `tests/conformance.spec.ts` + `check:all` + 一条 e2e（SEC 走详情页、CBOE 走图表；纯 dataset 的用 `/dsh-invest/datasets` 读路由加一条真实宿主用例，别只看 200）。
**验收口径**：不看 200，看数据到了 —— `bars.length > 1`、`dataset` 行数 > 0 且**值可核对**（如 VIX 2020-03-16 = 82.69、H.15 10Y 与财政部当日一致）。

---

## 8 · 未核实（实现前必须补）

1. **每个上游的 ToS / 许可 / 再分发条款**：SEC 与 CFTC 是美国政府公开数据（一般可自由使用，但 SEC 要求声明 UA）；ECB/BIS/World Bank 各有署名要求；CBOE CSV、DeFiLlama、DexScreener 的商用条款未查。按 17 §2 闸 3 逐个过。
2. **限流阈值**：CFTC Socrata 无 token 的实际配额、SEC 文档写的 10 req/s、ECB/BIS 的并发限制——本次只做了单次探活，没有压测。
3. **CBOE 的 delayed quotes / VX 曲线 403 是否地域相关**（本机在 CN 网络），换出口可能可用；实现时按"不可用"处理更稳（CSV 那条实测可用）。
4. **`market_and_exchange_names` 的实际取值集合**（CFTC 市场名带交易所后缀，模糊匹配会错配）。
5. **Tradier / Kalshi / Finnhub / Quiver / CoinGlass 全部未实测**（要账户或 key）。
6. **Fincept 目录的 `key_required` 不完全可信**（§1.1 的 twelve_data 反例），采用前逐个读脚本复核。
7. 本文只盘了 `scripts/` 与 `resources/data_connectors.json`；`src/screens/*` 里可能还有直接内嵌在 C++ 的取数（例如 Polymarket 屏），没有逐个读。

---

## 9 · 一句话给决策者

**要补 22 号路线图最容易的那几格（宏观利率、期货持仓、美股公告、商品长期、波动率），Fincept 恰好都有免 key 的官方端点，7 个包能在一个批次里做完（一包一供应方，不按主题合包）。**
**要补 A 股那几格（研报/一致预期、可转债条款、解禁增减持、财联社），它给不了 —— 那些还得靠 `a-stock-data` 的端点与现有包扩口。**
