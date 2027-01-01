<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-ths/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-ths</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-ths"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-ths?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-ths/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[同花顺金融数据](https://fuyao.aicubes.cn/) 提供行情、公司财务和市场事件等数据。在 `dsh-invest` 的首页、行情和标的详情中，五项公开数据无需密钥。
配置同花顺官方 API Key 后，可使用 6 个行情源、113 个官方数据集和 3 个聚合日历数据集。具体权限及额度取决于账号。

## 安装与配置

```bash
pnpm add dsh-invest-provider-ths
```

在数据源管理页打开「同花顺金融数据」，点击[前往同花顺申请 API Key](https://fuyao.aicubes.cn/admin/)。登录官方管理页，创建或复制密钥，回到插件配置页粘贴并保存。留空保存会保留已有值。
也可以通过宿主凭据或启动环境提供 `HITHINK_FINANCE_API_KEY`。支持工作区的查询按工作区解析，
未提供工作区的行情入口请使用宿主全局凭据或环境变量。密钥仅用于官方主机的请求头。

本包自带接口映射，运行时无需安装官方 SDK、CLI 或下载参考仓库。
接口字段、枚举与数据权限见[同花顺官方文档](https://github.com/Hithink-Tech-Org/Financial-API/tree/main/docs/api)。

## 出站限流

同一插件实例下，官方数据集、聚合日历的每个子查询、目录分页及行情请求按 API Key 共用一秒滑窗。
本地默认每秒最多 6 次、同时最多 4 次。可在启动环境用 `DSH_INVEST_THS_API_RPS` 设为 1 至 6 的整数，
配额较低时下调并重启。HTTP 429 或业务码 4001 触发 1 秒冷却，`daily_limited` 冷却至北京时间次日零点。

五个免 Key 接口共用独立窗口，含解禁的每次翻页。每秒最多 4 次、同时最多 2 次，收到 429 后暂停 60 秒。
两类窗口各自最多排队 16 个请求，等待上限 2.5 秒，取消、超时或冷却后不补发。
这些是本地保护值，实际额度以账号为准。多进程共用 Key 时需自行分配秒额度和日额度。

## 行情和现有页面

| 行情源 | 代码示例 | 可用能力 |
|---|---|---|
| `ths.sh.stock`、`ths.sz.stock`、`ths.bj.stock` | `600519`、`000001`、`920982` | 目录、批量报价、市场快照、日周月线、新闻、公告、收盘日线下载 |
| `ths.cn.index` | `000300.SH`、`886042.TI` | 目录、批量报价、近五年日线，代码保留后缀 |
| `ths.sh.etf`、`ths.sz.etf` | `510300`、`159915` | 目录、批量报价、近五年前复权日线 |

A 股默认不复权。显式指定复权的行情请求支持前复权和后复权。单次历史窗口最长十年。
成交量以股为单位，成交额以元为单位。日期按上海交易日解释，图表使用 UTC 周期起点。
行情湖只按单只 A 股回填已收盘的不复权日线。ETF 日线即使返回 `adjust: null` 也采用前复权。

| 页面 | 可用入口 |
|---|---|
| 首页 | 人气榜、人气飙升、竞价风向标、涨停池、热门专题、沪深待上市新股。免 Key 热榜保留题材归因。 |
| 投资日历 | 沪深京新股申购和上市、港股公开招股截止和上市、基金募集起止日。限售解禁免 Key。 |
| 行情 · A 股和港股 | 短线复盘、连板梯队、异动监控、人气历史、交易日历、板块目录、龙虎榜、新股日历、港股递表和发行条款。 |
| 行情 · 基金 | ETF 榜单。按名称或六位代码查询场外基金，查看基金公司、经理履历、净值和回撤、持仓与行业配置、财务和分红。另有发行日历和 QDII 额度。 |
| 行情 · 期货和期权 | 从合约列表查看资料、日线、分时和交易时段。期货还提供交易日历、基差、仓单、持仓与期货公司数据。 |
| 首页 · 资讯 | 分类快讯、增量更新、历史翻页、正文和热门专题。 |
| 标的详情 | A 股集合竞价、人气走势、异动解读、机构交易与营业部、财务报表和指标、估值、分红、新闻公告与公告解读。另有指数成分和 ETF 持仓。 |

113 个官方数据集中，104 个接入页面场景。目录、行情和详情还直接使用 `tickers`、`snapshot`、
`historical`、`historical-batch`、`index-snapshot`、`index-history`、`fund-snapshot`、
`fund-history` 和 `timeline`。场景命中取决于凭据、参数和用户选源。

### 竞价与基金研究

| 行情页入口 | 场景 | 官方数据集后缀 |
|---|---|---|
| A 股 → 短线复盘 → 竞价机会 | `market:auction-dates`、`market:auction-opportunities` | `auction-opportunity-dates`、`auction-opportunities` |
| 基金 → 业绩与风险 → RSI 走势 | `market:fund-rsi` | `fund-indicators-line` |
| 基金 → 业绩与风险 → 回撤对比 | `market:fund-drawdown-comparison` | `fund-indicators-table` |
| 基金 → 业绩与风险 → 基金诊断 | `market:fund-diagnosis` | `fund-diagnosis` |

上述场景按需订阅，使用同一密钥的共享额度。竞价列表每次只取一页，日期与三项基金查询在宿主复用 60 秒。
基金指标按 `idx` 与元数据对齐，时间轴与数值错位会报错。对比保留周最大回撤原始精度，不推断单位。
诊断按年限匹配同类评分，不推算缺失值。含义未确定的区间与概率字段只在原始数据集中保留。

### 批量日线和财报

- A 股指数卡下方和 ETF 成交额榜上方可展开阶段涨跌。场景 `market:index-closes`、`market:etf-closes`
  分别调用 `index-history-batch` 和 `fund-history-batch`。每次取最近 120 个自然日内最多 61 个收盘价，
  ETF 使用前复权价格。切换 5、20、60 个交易日复用同一批数据，缺少区间内的价格时显示数据不足。
- 指数成分股和 ETF 持仓列表可展开前十只匹配的 A 股年报。按所选报表订阅
  `instrument:member-income`、`instrument:member-balance` 或 `instrument:member-cash-flow`，
  分别调用 `income-batch`、`balance-batch` 和 `cash-flow-batch`。每家公司显示最近一期年报的报告期和原币，
  各家披露进度可能不同。列表搜索后需重新展开。
- 上述场景接受 `{ "tickers": ["600519", "000858"] }` 形式的参数，最多 10 个六位代码。
  直接查询官方数据集时仍需在 `thscodes` 中使用带交易所后缀的完整代码。

期货与期权可查询合约、时段、当日分时和日线，保留原始交易日和合约标识。
这些查询不注册交易场所，也不从分时点生成分钟 K 线。

## 投资日历

| 聚合数据集 | 场景 | 每轮查询 |
|---|---|---|
| `ths:api-ipo-calendar` | `calendar:ipo`、`home:ipo-calendar` | 沪深、北交所各查即将申购、正在申购和待上市 |
| `ths:api-hk-ipo-calendar` | `calendar:hk-ipo` | 可认购和待上市 |
| `ths:api-fund-calendar` | `calendar:fund` | 正在募集和即将募集 |

聚合查询按状态分别调用下方的官方接口，使用同一工作区凭据和额度。部分请求失败时，返回可用记录并标注 `partial: true`。沪深京新股支持 `from`（北京时间日期）与 `limit`（1 至 100），投资日历保留仅有上市日的记录，发现页申购卡只列有申购日的新股。免 Key 的 `ths:lockup` 也可用于 `calendar:lockup` 和 `home:lockup`。

## 官方数据集

完整 ID 为 `ths:api-` 加下表后缀。按官方 GET 接口传参数，每次读取一页或一个时间窗口。
例如用 `ths:api-search` 查询 `{"q":"贵州茅台","limit":5}`，再用 `ths:api-snapshot`
查询 `{"thscodes":"600519.SH,000001.SZ"}`。原始数据集的股票代码需带交易所后缀。

| 领域 | ID 后缀 |
|---|---|
| 标的与日历 | `tickers`、`search`、`trading-days` |
| A 股行情 | `snapshot`、`historical`、`historical-batch` |
| 人气、异动与竞价 | `abnormal-stocks`、`anomalies`、`stock-anomalies`、`auction`、`auction-benchmark`、`auction-opportunities`、`auction-opportunity-dates`、`skyrocket`、`hot-list`、`hot-history`、`hot-trend` |
| 涨跌停与龙虎榜 | `dragon-tiger`、`limit-statistics`、`institutional-trades`、`limit-up`、`limit-down`、`limit-break`、`ladder`、`department-record`、`department-history` |
| 财报、估值与公司行动 | `financial-indicators`、`income`、`balance`、`cash-flow`、`income-batch`、`balance-batch`、`cash-flow-batch`、`valuations`、`adjustment-factors` |
| 指数与板块 | `indices`、`index-members`、`index-snapshot`、`index-history`、`index-history-batch` |
| 资讯与公告 | `article`、`topics`、`anomaly-history`、`timeline`、`flash`、`flash-refresh`、`notices`、`notice` |
| 新股发行 | `ipo`、`hk-applications`、`hk-ipo`、`hk-issue` |
| 基金行情与业绩 | `fund-company`、`fund-profile`、`fund-snapshot`、`fund-history`、`fund-history-batch`、`fund-nav`、`fund-nav-snapshot`、`fund-volatility`、`fund-returns`、`fund-indicators`、`fund-indicators-line`、`fund-indicators-table`、`fund-drawdowns` |
| 基金持仓、配置与持有人 | `fund-holdings`、`fund-stocks`、`fund-bonds`、`fund-stock-dates`、`fund-bond-dates`、`fund-allocation`、`fund-industries`、`fund-holders`、`fund-top-holders` |
| 基金财务、经理与资讯 | `fund-financials`、`fund-income`、`fund-balance`、`manager-style`、`manager-performance`、`manager-experience`、`manager-profile`、`qdii-summary`、`qdii-list`、`fund-news`、`fund-offerings`、`fund-diagnosis`、`fund-dividends` |
| 期货期权合约与行情 | `futures-trading-schedule`、`futures-session`、`options-session`、`futures-varieties`、`futures-plates`、`futures-contract`、`futures-contracts`、`futures-intraday`、`futures-daily`、`futures-continuous`、`futures-main`、`futures-secondary`、`futures-indices`、`options-varieties`、`options-contract`、`options-contracts`、`options-intraday`、`options-daily` |
| 期货持仓、基差与仓单 | `futures-positions`、`futures-company-positions`、`futures-contract-positions`、`futures-position-history`、`futures-companies`、`futures-basis`、`futures-basis-history`、`futures-warehouse` |

返回官方响应的 `data`，保留日期、空值、单位、分组和分页游标。两个 QDII 额度接口把顶层数组放在 `item`。
批量历史查询每次最多 10 个代码。缺失的标的与返回空列表的标的分别处理。
A 股历史查询省略 `adjust` 时发送 `none`。分时接口的 `trade_date` 只接受字符串 `"0"`。

未配置密钥时，直接查询官方数据集返回 `unconfigured`，场景通过 `available` 按工作区检查凭据并跳过缺配的候选。
`supports` 单独判断市场和标的覆盖。
参数错误返回 `bad-args`，账号无接口权限或标的无覆盖返回 `not-covered`。
触发限额返回 `rate-limited`。日限额按密钥暂停至上海时间次日零点，状态保存在当前插件实例中。
返回格式错误或上游服务异常时返回 `upstream-error`。列表允许为空，非空列表的记录必须是非空对象，交易日字符串列表按日期校验。

### 集合竞价机会

用 `ths:api-auction-opportunity-dates` 查询 `{}`，从返回的 `dates` 选取历史交易日。
用 `ths:api-auction-opportunities` 查询时可省略 `date` 使用上游默认日期。
例如 `{"warn_types":"68710,68711","market":"a_share","exclude_st":true,"page":1,"size":20}`。
可用 `thscodes` 限定最多 50 个逗号分隔的 A 股代码，每页最多 20 条。
同一股票可能有多条记录，`bid_change_ratio` 是小数比例，按 `pagination.has_next` 判断是否继续翻页。

### 基金指标曲线与表格

复合参数传 JSON 字符串，调用方无需手动做 URL 编码。返回对象保留上游的动态字段和空值。

`ths:api-fund-indicators-line` 需要 `indexes` 和 `time_range`，起止时间为 Unix 毫秒。

```json
{
  "indexes": "[{\"thscodes\":[\"000001.OF\"],\"index_info\":[{\"index_id\":\"rsi_pct\"}]}]",
  "time_range": "{\"time_type\":\"DAY_1\",\"start\":1704729600000,\"end\":1704902400000}"
}
```

`ths:api-fund-indicators-table` 的四项参数均可省略。按基金代码筛选时使用 `fund_code` 和 `thscodes`。

```json
{
  "code_selectors": "{\"include\":[{\"type\":\"fund_code\",\"thscodes\":[\"000001.OF\"]}]}",
  "indexes": "[{\"index_id\":\"rsi_pct\",\"timestamp\":0}]",
  "page_info": "{\"page_begin\":0,\"page_size\":20}",
  "sort": "[{\"idx\":0,\"type\":\"desc\"}]"
}
```

## 免 Key 数据集

```text
dataset:  ths:hot-list     （排名 / 人气值 / 涨跌幅 / 排名变化 / 题材归因 / 概念标签）
dataset:  ths:northbound   （沪股通 / 深股通分钟序列，单位未核实）
dataset:  ths:limit-up     （涨停池 + 封板率 / 炸板 / 跌停）
dataset:  ths:hot-reason   （当日强势股 + 人工题材归因）
dataset:  ths:lockup       （限售解禁日历；含是否为实际值）
```

数据来自 `dq.10jqka.com.cn` 人气热榜（UTF-8 JSON）、`data.hexin.cn` 北向分钟、
`data.10jqka.com.cn` 涨停揭秘，以及 `zx.10jqka.com.cn` 的强势股题材归因。
强势股题材归因使用 **GBK**，本包按 `binary: true` 取回字节、自己 `TextDecoder('gbk')` 解码。
用 UTF-8 读它不会报错，只会把名称与归因变成一屏乱码。
解禁日历逐页读取，最多 20 页。分页中途无法解析，或达到页数上限仍未覆盖所选窗口时，返回 `upstream-error`，避免缓存不完整的日历。

`ths:hot-reason` 与人气榜不是一个端点：它按**交易日**取「当天走强的票」，`reason`
是同花顺编辑部写的题材标签（如「华为昇腾+AI算力+算力服务」），东财没有这个口径。

## 人气热榜（`ths:hot-list`）

```json
{
  "period": "hour",
  "items": [
    {
      "ticker": "002242", "name": "九阳股份", "rank": 1,
      "heat": 2186051, "changePct": -9.9937, "rankChange": 0,
      "reason": "此前涨幅较大+小家电板块下跌+机器人概念板块下跌",
      "concepts": ["绿色电力", "净水概念"], "tag": "2天1板", "market": "sz"
    }
  ]
}
```

| 字段 | 来源 | 说明 |
|---|---|---|
| `ticker` / `name` | `code` / `name` | 6 位代码，沪京不补前缀 |
| `rank` | `order` | 1 起 |
| `heat` | `rate` | 上游是字符串小数，这里转成数 |
| `changePct` | `rise_and_fall` | 百分数（`-9.9937` = −9.99%） |
| `rankChange` | `hot_rank_chg` | 正数 = 排名上升 |
| `reason` | `analyse_title` | 题材归因标题（可能缺席） |
| `concepts` | `tag.concept_tag` | 概念标签（可能为空） |
| `tag` | `tag.popularity_tag` | 连板/热度标签（如「3天2板」「持续上榜」） |
| `market` | `market` | 17 → `sh`，33 → `sz`，其它值不猜 |

## 北向资金（`ths:northbound`）

`data.hexin.cn/market/hsgtApi/method/dayChart/`，返回 `time` / `hgt` / `sgt` 三条数组。
载荷按**通道**组织，每条自带点数：

```json
{
  "slots": 262,
  "channels": {
    "hgt": { "points": [{ "time": "09:30", "value": 1.45 }], "partial": false },
    "sgt": { "points": [{ "time": "09:30", "value": 364.81 }], "partial": true }
  }
}
```

⚠️ **单位口径未核实**：实测里 `hgt` 围绕 0 波动（像当日净流入），`sgt` 从 364.81 起
（更像余额）。载荷只透传数值，不替它们命名口径；在用之前先拿官方口径对一遍，
目前只适合看**同一通道的相对变化**。

⚠️ **`partial: true` 是上游的覆盖率，不是我们的取舍**：2024-08 收紧盘中披露后，
深股通只回开盘后很短的一段（2026-11-18 实测 35 个点，沪股通 262 个）。消费者必须
按各通道自己的点数画，**不能把两条末尾对齐**；两条都缺席（盘前/非交易日）是两个
空序列，不是错误。

## 涨停揭秘（`ths:limit-up`）

`data.10jqka.com.cn/dataapi/limit_up/limit_up_pool`。载荷是**池子 + 情绪**：

```json
{
  "date": "2026-11-18",
  "tradeStatus": "已收盘",
  "stats": {
    "limitUp":   { "today": { "count": 40, "attempted": 64, "rate": 0.625, "opened": 24 }, "yesterday": { } },
    "limitDown": { "today": { "count": 39, "attempted": 48, "rate": 0.8125, "opened": 9 } }
  },
  "items": [
    { "ticker": "002463", "name": "沪电股份", "price": 80.19, "changePct": 10,
      "boardType": "换手板", "streak": "首板", "reason": "PCB+高速交换机+回购增持",
      "sealAmount": 62596314, "firstSealAt": "13:30:15", "lastSealAt": "14:50:09",
      "breakTimes": 3, "resealed": true, "marketType": "HS" }
  ]
}
```

三个单位坑（都按上游原样保留，不做「顺手换算」）：

| 字段 | 上游 | 这里的处理 |
|---|---|---|
| `firstSealAt` / `lastSealAt` | **秒**级时间戳字符串 | 转北京时间 `HH:MM:SS` |
| `sealAmount` / `floatCap` | 元（`order_amount` / `currency_value`） | 原样，不折亿元 |
| `stats.*.rate` | 0–1 的封板率 | 原样，**不乘 100** |

`stats` 是判断情绪的唯一来源，所以**计数块缺失就折 `upstream-error`**，不返回半个池子；
`info: []`（当日没有涨停）是合法的空 `items`。

## 人气热榜参数

| 参数 | 取值 | 缺省 |
|---|---|---|
| `limit` | 1–100 的整数 | 50 |
| `period` | `hour` / `day` | `hour` |

## 人气热榜失败语义

| 情况 | 结果 |
|---|---|
| `status_code != 0` 或 `stock_list` 缺失 | `upstream-error`（**不**当空表） |
| 空 `stock_list` | `items: []`（确实没有） |
| HTTP 非 2xx / 网络失败 | `upstream-error` |
| `limit` 越界、`period` 非枚举 | `bad-args` |

## 数据完整性

- 缺代码 / 名称 / 排名的行**跳过**（榜单里缺一格不该整表失败），其余行保持上游顺序；
- 可选字段缺席时**省略键**，不补 0；
- 题字归因是上游（含 AI 生成）的表述，本包只透传，不做投资建议。

## 许可

代码采用 MIT 许可。数据使用范围由上游服务条款决定，详见[第三方声明](./THIRD-PARTY-NOTICES.md)。
