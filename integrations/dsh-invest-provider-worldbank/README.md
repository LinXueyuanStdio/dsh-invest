<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-worldbank/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-worldbank</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-worldbank"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-worldbank?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-worldbank/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

把 World Bank 的两套公开数据面注册进核心 `dsh-invest`：**Pink Sheet** 商品月度价，与
**Open Data API v2** 的六个 dataset（指标序列、指标目录、国家、数据库、维度取值与世界横截面）。

装上它，宿主多出七个可订阅的 dataset：

```text
dataset:  worldbank:commodities    （Pink Sheet 商品月度价 / 2010=100 指数，1960 至今）
dataset:  worldbank:indicator      （按指标 + 国家 / 地区取年 / 季 / 月观测，WDI、GEM 等数据库）
dataset:  worldbank:indicators     （一个数据库的指标目录，可按关键字过滤）
dataset:  worldbank:countries      （国家与聚合地区的代码 / 地区 / 收入组 / 首都）
dataset:  worldbank:sources        （71 个数据库的 id / 代码 / 名称 / 更新时间）
dataset:  worldbank:dimensions     （一个数据库的维度，以及某个维度的取值表）
dataset:  worldbank:snapshot       （一个指标在所有经济体上的最新 / 指定年份横截面）
```

卸掉它，依赖它的卡片显示 `dataset-missing`，其它界面不受影响。

## 发布方与数据性质

- **World Bank 是发布方**：Pink Sheet（Commodity Markets Outlook 的月度价格附件）由
  World Bank 的 Prospects Group 发布；Open Data API v2 是全球官方统计的汇编
  （WDI、GEM、WGI、IDS… 71 个数据库）。它不是交易所，也不是行情商。
- **Pink Sheet 价格汇编自市场报价**：原油、金属、化肥、农产品各品种的价格由 World Bank
  从市场报价（交易所结算价、拍卖价、评估机构报价等）汇编成统一的月度序列 —— 它是
  **官方统计口径的参考价**，不是某个交易所的行情，也不等于任何合约的收盘价。
- **Open Data 是指标，不是 K 线**：年度为主，GEM 有月度、QPSD / QEDS 有季度；`worldbank:indicator`
  的 `date` 形态决定频率（见下）。要交易序列请用 venue 的 history 面。
- **不是 71 个数据库都能用平铺接口**：IDS 等多维库要高级查询，见 `worldbank:indicator` 的说明。

## `worldbank:commodities`（Pink Sheet）

### 参数

| 参数 | 必填 | 说明 |
|---|---|---|
| `sheet` | 否 | `prices`（名义美元价格，缺省）或 `indices`（2010=100 指数）。 |
| `group` | 否 | `energy`（缺省）/ `metals` / `agriculture` / `fertilizers` / `all`。 |
| `commodity` | 否 | 品种名子串，大小写不敏感：`Brent`、`gold`、`Urea`。对 `indices` 匹配指数名。 |
| `from` | 否 | 起始月 `YYYY-MM`（含端点）。 |
| `to` | 否 | 结束月 `YYYY-MM`（含端点）。 |
| `limit` | 否 | **每个品种**保留最新多少个月度点，1–2000，缺省 600。 |

- `limit` 是逐品种的尾部窗口：默认 600 会把 1960 年代截掉，要整段历史用 `limit=2000`。
- 一次 read 最多 **12 条 readings**：组内序列多于 12 时按上游列序取前 12 条。
  因此 `group=all` 在 `indices` 页签上只回前 12 个指数（四个分组要分开读），在
  `prices` 页签上回前 12 个品种；要看某个横截面就配 `commodity` 或按 `group` 细分。

### 载荷

```json
{
  "readings": [
    {
      "id": "Crude oil, Brent",
      "label": "Crude oil, Brent",
      "unit": "usd",
      "points": [
        { "date": "1960-01", "value": 1.6 },
        { "date": "2026-10", "value": 125 }
      ]
    }
  ]
}
```

- `id` / `label` 用上游列名（去掉表头里的脚注星号，如 `Coal, South African **` → `Coal, South African`），
  可直接回表核对。
- `unit`：`prices` 页签恒为 `usd`；`indices` 页签恒为 `index`。
- `points` 升序（旧 → 新）；`…` / `...` / 空单元格 = 该月没有报价，**跳过**，绝不当 0。
- 空匹配是 `{ "readings": [] }`，不是错误。

### 上游的坑

- **xlsx 的地址是版本化的**：`thedocs.worldbank.org/en/doc/<hash>-0050012026/related/…`，
  hash 随每次改版变化。所以先 GET 月度价页面用正则找 `CMO-Historical-Data-Monthly.xlsx`
  的绝对链接，找不到/页面读不到才回退常量（常量记录的是 2026-11-28 的版本）。
- **multi-sheet + 说明行**：`Monthly Prices` 前 6 行是标题/说明/表头（第 5 行品种、第 6 行
  单位），`Monthly Indices` 前 9 行是标题 + 阶梯式分组表头。行数会变，所以表头/数据的
  分界由**第一个月份单元格**（`1960M01`）定位，不写死行号。
- **`Monthly Prices` 没有分组列**：品种按「能源 → 饮料/食品/原料 → 化肥 → 金属」的顺序
  排列，块名只写在 `Description` 页签的小标题里。分组因此由本包维护一张关键词表
  （`src/host/datasets.ts` 的 `PRICE_GROUPS`）；上游新增/改名的品种可能暂时没有归属，
  只在 `group=all` 下出现 —— 发现新品种没归组时补关键词，不要按列号猜。
- **`Monthly Indices` 的分组表头是阶梯式的**（父标签在左上、叶标签在右下，还带合并
  单元格）：本包取每列最下面一个表头文本当序列名。`Non-energy` 是「非能源」总指数，
  不是能源组；`Other Raw Mat.` 是上游的缩写，不是 `Other Raw Materials`。
- **缺值有四种写法**：数字、`…`（U+2026）、`...`（三个点，化肥早期的列）、空单元格。
  历史上的列很可能整段是 `…`；所以同一次 read 里各品种的点数可以不同 —— 这是上游的
  覆盖差异，不是丢数据。
- **`**` 是预报序列**：表头里的 `**` 表示 World Bank 把预报值也放在这一列（如
  `Coal, South African **`、`Beef **`），本包只去掉星号，值原样返回。
- **最新月份可能是未完成月**：文件在每月初更新（2026-11-03 版的最新完整月是 2026-10），
  不要假设 `to` 一定落在已有观测上；区间内没有观测时该品种回空 `points`。
- **`prices` 页签里有 1 列是 2010=100 指数**（`Natural gas index`，单位行写 `(2010=100)`）。
  按载荷契约，`prices` 页签的 `unit` 恒为 `usd`；读到这一列请按列名判断，不要当美元价。

## `worldbank:indicator`（指标序列）

World Bank 的指标有两种读法，由 `source` 有多少个维度决定：

- **3 维库（55 个：WDI / GEM / WGI / QPSD …）**：`GET /v2/country/{country}/indicator/{indicator}`。
- **4 维库（IDS / WDA / ICP / PEFA / GDL / DSI / FPN / FPA 等）**：第 4 个维度
  （Counterpart-Area / Version / Classification / Sector）由 `dimensions` 参数指定，走
  `GET /v2/sources/{source}/{concept}/{value}/.../data`。见下「多维库」。

指标 id 不硬编码，代码先从 `worldbank:indicators` 找。

### 参数

| 参数 | 必填 | 说明 |
|---|---|---|
| `indicator` | 是 | 指标代码，如 `NY.GDP.MKTP.CD`。多个用 `;`（或 `,`）分隔；**指标数 × 国家数 ≤ 12** |
| `country` | 是 | 国家或聚合地区代码：ISO 3166-1 alpha-3（`CHN`、`USA`），或 World Bank 的聚合码（`WLD`、`EAS`）；也收次国家区域码（`ALB_Central_AGG008`、`ID.AC`、`IND_Andhra_Pradesh_IN.AP_1485_IND002`）。多个用 `;` / `,` 分隔 |
| `source` | 否 | 数据库 id，缺省 `2`（World Development Indicators）；清单见 `worldbank:sources` |
| `frequency` | 否 | `year`（缺省）/ `quarter` / `month`；缺省由 `from` / `to` 的形状推断 |
| `from` | 否 | 起始期：`YYYY`（年）/ `YYYY-MM`（月）/ `YYYY-Qn`（季）；也收上游写法 `2024M06` / `2024Q2`。缺省回看 `max(60, 4×limit)` 个周期（不早于 1960） |
| `to` | 否 | 结束期，格式同 `from`；缺省当前周期（UTC） |
| `limit` | 否 | **每条序列**保留最新多少个观测，1–500，缺省 60 |
| `dimensions` | 否 | 4 维库的额外维度过滤，如 `{ "counterpartArea": "730" }`、`{ "classification": "CD" }`；键名大小写不敏感（`counterpartArea` 与 `Counterpart-Area` 等价），值可多个用 `;` 分隔。**4 维库必须给**，3 维库不要传 |

- **日期形状或 `frequency` 决定频率**：`/v2/...?date=2024` 回年度，`date=2024M06` 回月度，
  `date=2024Q2` 回季度 —— 不是由指标决定。同一个 GEM 指标既能取年度也能取月度。
  两者冲突（如 `frequency=month` + `from=2024`）是 `bad-args`。
- **`from` 缺省回看 `max(60, 4×limit)` 个周期（不早于 1960）**：上游数据有滞后
  （2026-12-24 实测 GEM 的 `CPTOTNSXN` 月度只到 2026-07），按 `limit` 推出来的窗口
  可能整个落在数据之后 → 空序列；而月度从 1960 起一次拉 780 行实测冷请求 12.76 s，
  会撞 8 s 读超时。回看窗口两头取中，真正「最新 `limit` 个点」由解析后的 `slice(-limit)`
  完成。给了 `from` 就按给的来。
- 一次 read 最多 12 条序列（指标数 × 国家数）。超过 25000 行观测会以 `bad-args` 拒绝，
  要求缩小 `from` / `to` 或减少指标 / 国家。
- **读超时放宽到 60 秒**（`readTimeoutMs = 60_000`）：多维库冷请求实测 6–24 秒、
  50 SNT 的冷读 39 秒、GEM 月度从 1960 起 12.76 s，宿主缺省的 8 秒直接把它们砍掉。
  `from` 给得很早 + 月度 / 季度 + 12 条序列仍可能超时 → `upstream-error`；先用缺省窗口，
  或缩小 `from` / 减少指标 / 国家。上游 CDN 会缓存响应，同一个请求热了以后是毫秒级。
- 上游不支持服务端排序：本包按 `(country.id, indicator.id)` 排 readings，`points`
  升序（旧 → 新）。`value: null` 是缺测，跳过，绝不当 0。
- 少数行的时间标签不是时间点（GSP 的 `2011-21W` / `2011-21S`、GPE 的 `2030 Target`、
  CPS 的 `2001-2011`）：`date` 原样保留上游字符串，窗口按开头的 4 位年份判断（GSP 的非空
  值只在这两个波次标签上）。没有年份的标签才跳过。
- 窗口过滤按时间序号（年 / 季 / 月都换算成月份区间），不按粒度排除：季度库用缺省的
  `frequency=year` 也能读到窗口内的季度点；`frequency` 只决定向 API 请求的 date 写法。
- 次国家库（SNM 的 Admin Region、CPS 的 States、IDD 的 Provinces）的地区维度不叫 Country ——
  `country` 参数填它们的区域码；平铺接口拒绝时按 concepts 的维度名（空格编码）改走高级接口。
  有的行没有 `country.id` / `indicator.id`（SNP、IDD），用同行的 `value`（名称）兜底。

### 多维库（4 维）

- 维度名因库而异：IDS / DSI = `Counterpart-Area`、WDA = `Version`、ICP / PEFA / FPN /
  FPA = `Classification`、GDL = `Sector`。`worldbank:dimensions` 能查某个库有哪些维度、
  每个维度有哪些取值 id（例如 IDS 的 Counterpart-Area `730` = China、`994` = Multiple Lenders）。
- 给了 `dimensions` 时一次请求直达：`/v2/sources/6/country/CHN/series/DT.AMT.DECB.CD/time/all/counterpart-area/730/data`。
  `time` 固定 `all`，由本包按 `from` / `to` 窗口过滤（Time 是 `YR…` 码，接口没有区间语法）。
- 没有 `dimensions` 时先试平铺接口：被上游 message 120 / 175 拒绝、而该库 concepts 多于 3 个时，
  查 concepts 并提示缺哪个维度。
- 额外维度**必须明说**（没有「省略 = all」的默认）：`all` 是笛卡尔积，IDS 单国单指标全取
  就是 19,456 行 / 6.3 MB。显式写 `all` 也会被 5000 行的上限挡住（本包 `ADVANCED_ROWS_MAX`）。
- 多维响应的 reading 多一个 `dimensions` 数组（concept / id / label）；`country` /
  `indicator` 主结构相同。Time 的 `YR2024` → `2024`，PEFA 的 `YR200506` → `2005-06`。
- 多维接口的响应是对象 `{page,pages,total,source:{data:[{variable:[…],value}]}}`，不是
  `[meta, rows]`；错误是 HTTP 200 的 XML `<wb:error id="160">` → 本包折成 `not-covered`
  （这组维度没有数据，或维度值无效）。维度给错时本包会查 concepts 给出可操作的 `bad-args`。

### 载荷

```json
{
  "readings": [
    {
      "country": { "id": "CHN", "name": "China" },
      "indicator": { "id": "NY.GDP.MKTP.CD", "name": "GDP (current US$)" },
      "points": [{ "date": "2025", "value": 19498039388042.6 }]
    }
  ]
}
```

- `country.id` 取上游数据行的 `countryiso3code`（行里 `country.id` 是 ISO2 的 `CN`，
  与请求用的 ISO3 不是同一个字段）；GEM 的 `countryiso3code` 是空串，回退 `country.id`。
- 日期归一：月度 `2024M06` → `2024-06`，季度 `2024Q2` → `2024-Q2`，年度 `2025` 不变
  —— 与 `worldbank:commodities` 的月份写法一致。
- 空匹配是 `{ "readings": [] }`，不是错误。

## `worldbank:indicators`（指标目录）

`GET /v2/source/{source}/indicator`：一个数据库下的指标表（id / name / unit / topics）。
上游**没有**服务端关键字过滤，所以 `query` 是把整份 source 指标表拉下来在内存里筛。

### 参数

| 参数 | 必填 | 说明 |
|---|---|---|
| `source` | 否 | 数据库 id，缺省 `2`（WDI）；清单见 `worldbank:sources` |
| `query` | 否 | 指标代码 / 名称 / 主题的子串（大小写不敏感），最多 64 字符 |
| `limit` | 否 | 每页条数，1–200，缺省 50 |
| `offset` | 否 | 偏移，缺省 0；**没有 `query` 时须为 `limit` 的整数倍**（直接换算成上游页码） |

- **没有 `query`**：直接按 `limit` / `offset` 翻上游页，任何数据库都能翻。
- **有 `query`**：先探 total，再拉整份 source 指标表筛选。一次最多扫描 2000 条
  （`CATALOG_SCAN_MAX`）—— WDI 1498 条一次请求就完；Education Statistics 8450 条、
  Global Findex 3313 条超过上限，带 `query` 会 `bad-args`，此时去掉 `query` 翻页，
  或直接按指标代码读 `worldbank:indicator`。
- 载荷的 `total` 是数据库的指标总数，`matched` 是 `query` 命中的条数。

### 载荷

```json
{
  "source": { "id": "2", "name": "World Development Indicators" },
  "total": 1498,
  "matched": 3,
  "offset": 0,
  "limit": 5,
  "indicators": [
    {
      "id": "FP.CPI.TOTL.ZG",
      "name": "Inflation, consumer prices (annual %)",
      "unit": "",
      "topics": ["Economy & Growth", "Financial Sector"]
    }
  ]
}
```

`topics` 是上游的 `topics[].value`（去掉尾随空格；实测有 `"Health "` 这种）。目录里
不返回 `sourceNote` / `sourceOrganization`（WDI 全量约 1.5 MB，超 512 KiB 载荷上限）。

## `worldbank:countries`

`GET /v2/country?per_page=400`：296 条国家 + 聚合地区（`WLD`、`EAS`…），一次返回。

| 参数 | 说明 |
|---|---|
| `query` | 国家名 / 代码（ISO2 / ISO3）的子串，大小写不敏感 |
| `region` | 地区：代码或名称的一段（`EAS` / `East Asia`） |
| `income` | 收入组：代码或名称的一段（`HIC` / `High income`） |

载荷 `{ total, matched, countries: [...] }`，每条国家：

```json
{
  "id": "CHN",
  "iso2": "CN",
  "name": "China",
  "region": { "id": "EAS", "name": "East Asia & Pacific" },
  "incomeLevel": { "id": "UMC", "name": "Upper middle income" },
  "lendingType": { "id": "IBD", "name": "IBRD" },
  "capitalCity": "Beijing",
  "latitude": 40.0495,
  "longitude": 116.286,
  "aggregate": false
}
```

- 聚合地区（`region.id === 'NA'`）标 `aggregate: true`，它们没有首都与经纬度（null）。
  它们能用在 `worldbank:indicator` 的 `country` 里（`WLD` = World、`EAS` = East Asia
  & Pacific……）。
- 空字符串字段归一成 `null`；`latitude` / `longitude` 转成数字。

## `worldbank:sources`

`GET /v2/sources`：71 个数据库，无参数。

```json
{
  "sources": [
    { "id": "2", "code": "WDI", "name": "World Development Indicators", "lastUpdated": "2026-12-16", "conceptCount": 3 }
  ]
}
```

`conceptCount` = 这个库有几个维度：**3** 走平铺接口，**4** 要走多维接口（`dimensions` 参数）。

用来挑 `worldbank:indicator` / `worldbank:indicators` 的 `source`：2 = WDI、15 = GEM
（Global Economic Monitor，月度）、3 = WGI、6 = IDS、16 = HNP、20 = QPSD、22 = QEDS……

## `worldbank:snapshot`（单指标全球横截面）

`country/all` 的横截面读法。给一个指标，一次返回所有经济体的观测；`worldbank:indicator`
每次最多 12 条国家序列，画「按国家着色的地图」需要这一条。

| 参数 | 必填 | 说明 |
|---|---|---|
| `indicator` | 是 | 单个指标代码（如 `NY.GDP.PCAP.CD`），不能带 `;` |
| `source` | 否 | 数据库 id，缺省 2（WDI） |
| `year` | 否 | 四位年份；省略时每个经济体各取**最新非空**观测，并与它的上一期配对；给了年份则取当年和上一年 |

载荷：

```json
{
  "indicator": { "id": "NY.GDP.PCAP.CD", "name": "GDP per capita (current US$)" },
  "source": "2",
  "lastUpdated": "2026-12-16",
  "year": null,
  "rows": [
    {
      "id": "CHN", "name": "China", "value": 13800, "date": "2024",
      "previous": { "value": 12700, "date": "2023" },
      "change": 1100, "changePct": 8.66
    }
  ]
}
```

- 省略 `year` 时上游读法是 `country/all/indicator/{indicator}?mrnev=2&per_page=2000`：
  `mrnev=2` 跳过 null，每个经济体保留最近两个非空年度观测（实测 2026-12 全世行约 524 行、
  106 KiB）。显式 `year` 用 `date={year}` 和 `date={year-1}` 两次读再合并。
- `rows` 按 `id` 升序；`id` 是 `countryiso3code`（空了退回 `country.id`），与
  `worldbank:indicator`、`worldbank:countries` 同一个口径。聚合地区（`WLD`、`EAS`）
  也会在行里，由消费方决定是否过滤；`worldbank:countries` 的 `aggregate` 可用来判。
- `previous` / `change` / `changePct` 在上期缺失时为 `null`；`value` 为 null 的观测被跳过。
  日期只接受四位年份，非标准标签跳过。
- 空横截面是合法载荷（`rows: []`），载荷里的 `indicator.name` 退回请求里的代码。
- 读超时 60 秒、轮询与读缓存 6 小时；这是一次真实的跨全球查询，不保证秒回。

## 覆盖（71 个 source）

- **56 个**走平铺接口（WDI / GEM / WGI / HNP / GDS / QPSD / QEDS / ESG …，含 `50 SNT`）。
  `50 SNT`（Subnational Population）的 Country 是 2033 个次国家单元，且 `country=all`
  一次 34,561 行超过单次 25,000 行上限 —— 要按它的码表给具体国家（如 `AFG`）；冷读
  实测 39 秒。
- **14 个 4 维库**要多维接口：6 IDS、57 WDA、62 ICP 2011、67 PF1、68 PEFA 2016、
  71 ICP 2005、78 ICP 2017、79 GRP、80 GDL、81 DSI、88 FPN、90 ICP 2021、91 CRP、93 FPA。
- **1 个无数据**：`85 SNG`（PEFA_2021_SNG，0 个指标）。
- 完整清单、按库的额外维度与实测样例见仓库本地调研文档
  `docs/superpowers/specs/2026-12-24-worldbank-all-sources-inventory.md`。

## `worldbank:dimensions`（维度与维度取值）

4 维库的 `dimensions` 参数要填维度值的 id，这个 dataset 就是查它用的。

| 参数 | 必填 | 说明 |
|---|---|---|
| `source` | 否 | 数据库 id，缺省 2（WDI）；4 维库要显式给 |
| `dimension` | 否 | 维度名（`Counterpart-Area` / `classification` / `sector` / `version`；大小写不敏感）。不给时只列这个库有哪些维度 |
| `limit` | 否 | 每页取值条数，1–500，缺省 100 |
| `offset` | 否 | 偏移，须为 `limit` 的整数倍 |

载荷：

```json
{
  "source": { "id": "6", "name": "International Debt Statistics" },
  "concepts": ["Country", "Series", "Time", "Counterpart-Area"],
  "dimension": "Counterpart-Area",
  "total": 304,
  "matched": 304,
  "offset": 0,
  "limit": 3,
  "values": [{ "id": "001", "name": "Austria" }]
}
```

- `concepts` 是这个数据库的维度列表；没给 `dimension` 时 `total` 0、`values` 为空。
- 维度取值表上游没有服务端按名查找（`search=` 被忽略），只能按 `limit` / `offset` 翻。
  IDS 的 Counterpart-Area 是 304 条（`730` = China、`994` = Multiple Lenders）；WDA 的
  Series 码表 2836 条，单页最多 500 条，冷请求可能十几到几十秒 —— 所以这个 dataset 的
  读超时放宽到 90 秒。

## 缓存与限流

- `worldbank:commodities`：`minIntervalMs` 与 `cacheTtlMs` 都是 **6 小时**（上游每月更新
  一次，文件 ~0.6 MB）。一次 read 只下载一次 xlsx：链接逐次读取（页面改版会换 doc hash），
  解析、组筛、时间裁剪与 `limit` 全在内存里做。
- `worldbank:indicator` / `worldbank:indicators`：**6 小时**；`worldbank:countries` /
  `worldbank:sources` / `worldbank:dimensions`：**24 小时**（上游 metadata 少变）。
- 读超时（provider 声明的 `readTimeoutMs`，宿主缺省 8 秒）：指标 60 秒、指标目录 20 秒、
  维度 90 秒；其它 dataset 用缺省。
- 不设 API Key。出站一律走宿主 `port.fetchJson`（代理、超时归核心），本包只补
  `user-agent`。
- 错误映射：
  - 参数错、上游 `message` 校验失败（指标 / 国家 / 数据库不存在）→ `bad-args`
  - 429 → `rate-limited`
  - 5xx / 响应形状不认识 / 日期形状变了 → `upstream-error`
  - 空结果 → 合法空载荷（`readings: []` / `indicators: []`），不是错误
- 上游的「Invalid value」是 **HTTP 200**：响应体是 `[{"message":[...]}]`（被拒的
  `source=99` 甚至回**两个** message 元素），状态码不是成功判据。
- 上游不返回 `Retry-After`；本包不做内部重试，由宿主按 dataset 的失败缓存兜底。

## 引用要求

上游数据由 World Bank 以 **CC BY 4.0** 发布（[Data Access and Licensing](https://datacatalog.worldbank.org/public-licenses)、
[Terms of use for Datasets](https://www.worldbank.org/en/about/legal/terms-of-use-for-datasets)）。
CC BY 4.0 要求**署名**并**说明是否改动**；请在用到这些数据的地方带上：

> Source: World Bank Commodity Price Data (The Pink Sheet), World Bank.
> Retrieved via dsh-invest-provider-worldbank; filtered by group/commodity/month, no values altered.

> Source: World Bank Open Data (World Development Indicators and other World Bank databases).
> Retrieved via dsh-invest-provider-worldbank; filtered by indicator/country/period, no values altered.

中文场景可以写「数据来源：World Bank Open Data，经 dsh-invest 按指标 / 国家 / 时间筛选，未改动数值」。
本包只做筛选与日期字符串化，不重新分发原始文件。

## 与核心的许可边界

核心 `dsh-invest` 是 MIT，本包也是 MIT。`dsh-invest` 只作为 `peerDependencies` 引用，
不随本包分发。唯一运行期依赖是 `dsh-invest-shared`（内含编译后的 SheetJS 0.20.3，
Apache-2.0，给 Pink Sheet 的 xlsx 用；Open Data API 只走宿主 `fetchJson`，不用它）。
