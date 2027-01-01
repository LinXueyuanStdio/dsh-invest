<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-tushare/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-tushare</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-tushare"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-tushare?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-tushare/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[TuShare Pro](https://tushare.pro/) 提供金融市场数据接口。本包用同一枚 Token 读取沪深京 A 股行情、财报、资金流和交易日历，具体接口权限取决于账户积分和单独授权。

## 安装与配置

```bash
pnpm add dsh-invest-provider-tushare
```

登录后到[个人中心 → 账号与 TOKEN](https://tushare.pro/user/token)，按[官方说明](https://tushare.pro/document/1?doc_id=39)复制 Token，在「投资 → 设置 → 提供商配置 → TuShare」保存。需要读取标的目录时，请使用全局凭据或启动环境中的 `TUSHARE_TOKEN`。

## 行情与数据集

| 面 | 内容 |
|---|---|
| venue `tushare.sh.stock` / `tushare.sz.stock` / `tushare.bj.stock` | **按交易所三份**：各自的**目录**（该所上市 A 股，裸 6 位代码）与 **日 / 周 / 月 K 线**（前复权 `qfq` 默认，`hfq` 可选） |
| 估值与财务 | `tushare:daily-basic`（每日指标）、`tushare:financials`（三表）、`tushare:fina-indicator`（财务指标）、`tushare:index-valuation`（指数估值） |
| 资金与筹码 | `tushare:moneyflow`（个股资金流）、`tushare:margin`（两融合计）、`tushare:margin-detail`（两融明细）、`tushare:block-trade`（大宗交易）、`tushare:cyq`（筹码成本与胜率） |
| 榜单与事件 | `tushare:top-list`（龙虎榜）、`tushare:top-inst`（龙虎榜机构席位）、`tushare:limit-list`（涨停/跌停/炸板）、`tushare:stk-limit`（涨跌停价）、`tushare:holder-number`（股东户数）、`tushare:holder-trade`（增减持）、`tushare:dividend`（分红送股）、`tushare:share-float`（解禁）、`tushare:suspend`（停复牌）、`tushare:trade-calendar`（交易日历） |
| 盘后聚合 | `tushare:market-breadth`（涨跌家数与分布）、`tushare:board-flow`（板块资金流）、`tushare:a-share-heat`（热力图）、`tushare:limit-pools`（涨跌停池与昨日涨停表现） |

一共 **23 个 dataset**。其中 12 个通过 15 条场景绑定供页面使用，其余 11 个提供原始表格查询。

## 标的写法

**交易所属于 venue，不属于 ticker**：三份 venue 各管一个交易所，id 形如
`<provider>.<exchange>.<kind>`（与东财的 `eastmoney.sz.stock` 同构），所以规范写法是
`tushare.sh.stock:600519` —— **venue 里带点、venue 与 ticker 之间用冒号**
（`venueId` 的字符集不含冒号，`parseInstrument` 按第一个冒号切分）。

ticker 就是**裸 6 位代码**（`600519`），与腾讯、东财、上交所、深交所一致。这样上游的
`600519.SH` 由 venue 直接拼出来，号段规则只剩「拒绝不属于这个 venue 的票」一个用途：
`tushare.sz.stock:600519` 是 `not-covered`，而不是打到上游才发现。

图表里直接搜 `600519` 就行 —— 同一只票在腾讯/东财/TuShare 各有一行，这是既有设计
（`e2e/integrations/helpers.ts` 的 `acceptBarsFrom` 就是为它准备的），不是冲突；选择器里
看不出行属于哪一家，点哪一行由登记顺序决定。

粘上游代码也认（`600519.SH` / `sh600519`），但目录只产出裸码；带后缀且号段与本 venue
不一致时按 `not-covered` 处理（`000001.SH` 是上证指数，不在股票市场里）。

dataset 只注册一次（不像 venue 那样按交易所各一份），所以交易所三级来源：
ticker 后缀 → `exchange` 参数（`sh`/`sz`/`bj`）→ 号段推断。参数名是 `ticker`
（`tsCode` / `ts_code` 作为别名也收）：

```json
{ "id": "tushare:fina-indicator", "params": { "ticker": "600519", "startDate": "2024-01-01" } }
```

日期参数一律收 `YYYY-MM-DD` 与 `YYYYMMDD` 两种写法，发给上游时折成后者。

## Token 的读取范围

本包用 `TUSHARE_TOKEN` 作为凭据引用名。数据集通过 `ctx.invest.credentials.resolve`
按工作区查找，依次使用工作区 `.env`、启动环境和全局凭据域。目录、场景可用性判断等没有工作区参数的入口
需要启动环境或全局凭据域里也配有 Token。

工作区 `.env` 中的 Token 只用于带工作区的查询。修改宿主进程的环境变量后，请重新启动宿主。

Token 不进 manifest、不进日志、不进错误消息、不进界面（设置页只显示「已配置」与掩码），
也不进 URL（TuShare 要求 POST body 带 token）。

### 积分门槛（上游限制）

| 接口 | 上游要求 |
|---|---|
| `daily`（日线） | **120 积分**可试用，每分钟 50 次 |
| `share_float`（解禁） | **120 积分** |
| `stock_basic`（目录） | 2000 积分起，每分钟 50 次 |
| `weekly` / `monthly`（周/月线） | 2000 积分 |
| `adj_factor`（复权因子） | 2000 积分 |
| `daily_basic` / 三表 / `fina_indicator` / `moneyflow` / `top_list` / `stk_holdernumber` / `dividend` | 2000 积分 |
| `margin` / `margin_detail`（两融） | 2000 积分 |
| `block_trade`（大宗交易） | 2000 积分 |
| `stk_holdertrade`（增减持） | 2000 积分 |
| `suspend_d`（停复牌） | 2000 积分 |
| `stk_limit`（涨跌停价） | 2000 积分 |
| `trade_cal`（交易日历） | 2000 积分 |
| `index_dailybasic`（指数估值） | 2000 积分，单次 3000 行 |
| `limit_list_d`（涨停/跌停/炸板） | **5000 积分**，单次 2500 行 |
| `top_inst`（龙虎榜机构席位） | **5000 积分** |
| `cyq_perf`（筹码） | **5000 积分** |

积分不够时上游回 HTTP 200 + `code=2002` / `40203`，本包把它折成一条说明「这张表要多少
积分」的错误 —— 不会静默画一张空图。门槛按接口查表（`src/shared/descriptor.ts` 的
`API_POINTS`），所以 `limit_list_d` 的报错说 5000、`daily` 的说 120，并带上游原文。

## 场景自荐（15 条绑定）

| 场景 | 自荐的 dataset | 优先级 |
|---|---|---|
| `market:index-valuation` | `tushare:index-valuation` | 理杏仁在前 |
| `market:breadth` / `market:a-share-distribution` | `tushare:market-breadth` | 按应用声明 |
| `market:sector-flow` | `tushare:board-flow` | 仅盘后当日 |
| `market:a-share-heat` | `tushare:a-share-heat` | 按应用声明 |
| `market:limit-pools` / `market:a-share-limit-up-review` | `tushare:limit-pools` | 按应用声明 |
| `market:a-share-lhb` / `home:ranking:eastmoney.a-share-lhb` | `tushare:top-list` | 东财在前 |
| `market:a-share-margin` | `tushare:margin-detail` | 上交所与东财在前；TuShare 的这张覆盖沪/深/北三市，是第三个候选 |
| `market:a-share-limit-up` | `tushare:limit-list` | 东财、同花顺在前 |
| `instrument:financials` / `instrument:dividend` / `instrument:shareholder-count` | `tushare:financials` / `dividend` / `holder-number` | 理杏仁在前 |
| `instrument:company-fundamental` | `tushare:daily-basic` | 理杏仁在前；没有理杏仁 Token 时它是估值卡的候选（PE-TTM/PB/PS-TTM/股息率/市值，十年分位没有） |

候选顺序由应用声明，本包只自荐；没有 Token 时 `available()` 返回 false，卡片回退到主源。

## 指数估值（`index_dailybasic`）

`tushare:index-valuation` 默认读最近 90 天并只返回最新值。A 股大盘的上证指数、深证成指估值图传 `history: true`，同一次请求取近五年，附加按日期升序的 `history` 数组。缺失的 PE-TTM 或 PB 留空。

这张表只覆盖上游文档枚举的 10 只宽基指数：`000001` / `000016` / `000300` / `000688` /
`000852` / `000905` / `399001` / `399005` / `399006` / `399673`。表里没有的指数回
`not-covered`（交给理杏仁 / 中证），查询区间内没有数据也回 `not-covered` —— 不返回一个
「读到了、只是没有值」的空载荷把估值卡压成空白。

字段表只有 PE / PE-TTM / PB 与市值、股本、换手率：**没有** PS-TTM，也**没有**股息率。
`total_mv` 的单位是**元**（`daily_basic` 的同一列是万元）。

## 单位口径（跟着上游，README 是唯一写清的地方）

| 字段 | 单位 |
|---|---|
| K 线 `volume` | **手**（1 手 = 100 股），与腾讯源同口径。日线上游本来就是手；周/月线上游给的是**股**，本包 ÷100 折算 |
| K 线 `amount` | **元**。日线上游给千元、本包 ×1000；周/月线上游给的就是元，本包不换算 |
| `daily_basic` 的 `total_mv` / `circ_mv` | 万元 |
| `index_dailybasic` 的 `total_mv` | **元**（与 `daily_basic` 不同口径，本包不换算） |
| 三表的金额字段 | 元 |
| `moneyflow` 的 `*_amount` | 万元 |
| `top_list` 的 `amount` / `l_buy` / `l_sell` 等 | 元 |
| `fina_indicator` 的比率/同比 | **百分数**（`12.3` = 12.3%） |
| `margin` / `margin_detail` 的 `rzye` / `rzmre` / `rqye` | 元 |
| `block_trade` 的 `vol` / `amount` | **万股** / **万元** |
| `limit_list_d` 的 `amount` / `fd_amount` / `limit_amount` / 市值 | 按上游原值透传（字段表没标单位，本包不换算） |
| `stk_limit` 的 `pre_close` / `up_limit` / `down_limit` | 元 |
| `share_float` 的 `float_share` / `float_ratio` | 股 / **百分数** |
| `stk_holdertrade` 的 `change_ratio` / `after_ratio` / `avg_price` | **百分数** / 元 |
| `cyq_perf` 的分位成本 / 胜率 | 元 / **百分数** |
| `suspend_d` 的 `suspend_timing` | 日内时间段原文（`09:30-10:00`），全日停牌为空 |
| `trade_cal` 的 `is_open` | `1` / `0`（文档标 `str`，实测回的是数字，卡片要按数字读） |

## 复权口径

TuShare 的 HTTP 面**没有** `adj=qfq` 这种参数（`pro_bar` 是 Python SDK 里的客户端函数），
所以本包按官方公式自己算：

```
后复权 = 未复权价 × 该交易日的 adj_factor
前复权 = 未复权价 × 该交易日因子 ÷ 最新因子
```

- **前复权的基期是「这只股票最新的因子」**，不是「这一页最后一根的因子」。
  图表回溯分页时每页都用同一个基期，否则只要两页之间夹过一次除权，价格就会跳一下。
  这个基期按标的缓存 6 小时（因子一年只变几次）。
- **周/月线是上游原生端点**，复权按**期末那一天的因子**整根缩放。除权日正好落在
  周/月中间时，那一根的缩放会略有偏差 —— 上游也不提供按日复权的周线。
- 只声明 `qfq` / `hfq` 两档：核心的旧投影按「有 `none` 就先取 `none`」挑默认值，
  声明了 `none` 图表默认就会画未复权价，A 股跨除权会出现假缺口。所以默认就是前复权。

## 新表的取数口径

### 日频表缺省「最近一个交易日」

两融、涨跌停、涨跌停价、大宗、停复牌、龙虎榜机构席位这几张表**按交易日发布**，
不给 `tradeDate` 时本包从北京时间今天往回最多试 14 天（春节/国庆连休要 8–11 天），
第一张非空表就是答案。收窄条件（`exchange` / `type` / `ticker`）会跟着回退一起发，
不会「回退到最近一天、却把只筛沪市的那个条件丢了」。

### 两融

- `tushare:margin`：三家交易所的**汇总**（每交易所一天一行），列是 `rzye` / `rzmre` /
  `rzche` / `rqye` / `rqmcl` / `rqyl` / `rzrqye`，单位元。
- `tushare:margin-detail`：按标的的明细。**不给 `ticker` 时按融资余额倒序**、`limit` 取前 N
  —— 行情页「两融」主源（上交所）就是这么排的，第二源必须同口径，否则同一个卡片换源后
  名次含义就变了。表里有 `name`（2019-09-10 起）。
- 深交所与北交所的**周五数据在下周一上午**才更新：周一早上读到的是上周四的深市数。

### 打板（涨停/跌停/炸板）

- `tushare:limit-list`（`limit_list_d`）：`type` 三档 `U` 涨停 / `D` 跌停 / `Z` 炸板，缺省 `U`。
  列里有 `limit_times`（连板数）、`up_stat`（`N/T`，T 天 N 次涨停）、`fd_amount`（封单额）、
  `first_time` / `last_time`（首封/最后封板时间）、`open_times`（炸板次数，跌停为开板次数）。
  数据自 2020 年，**不含 ST**。炸板率 = `Z` 行数 ÷（`U` + `Z` 行数），自己按同一交易日两次读数算。
- `tushare:stk-limit`：每个交易日的涨停价/跌停价与昨收，**全市场含 B 股与基金**，
  上游每个交易日 9 点左右更新，所以盘前读到的就是当天价格。
- 行情页「涨停池」的自荐只读 `U`，`limit` 按行切。连板梯队、炸板率与昨日涨停表现由 `tushare:limit-pools` 聚合。

### 事件与参考表

- `tushare:share-float`（解禁）：**120 积分**就能调；上游硬要求 `ticker` 与 `annDate` 至少给一个
  （`floatDate` / `startDate` 只是附加过滤），缺了直接 `bad-args`。
- `tushare:holder-trade`（增减持）：`ticker` / `annDate` / `startDate` 至少给一个；
  `tradeType`（`IN` / `DE`）与 `holderType`（`C` 公司 / `P` 个人 / `G` 高管）可选。
- `tushare:block-trade`（大宗）：单次上限 1000 行，`vol` 万股、`amount` 万元。
- `tushare:suspend`（停复牌）：`type` = `S` 停牌 / `R` 复牌，缺省两种都要；日内停牌带时间段。
- `tushare:trade-calendar`：按交易所的 `is_open` 与 `pretrade_date`，缺省给**本自然年**。
  交易所集合比股票面宽（`SSE` / `SZSE` / `BSE` / `CFFEX` / `SHFE` / `CZCE` / `DCE` / `INE`）。
  它**不接管**图表的交易日历 —— 那份日历是 manifest 里的静态常量（见「已知限制」）。
- `tushare:top-inst`（龙虎榜机构席位）：上游 `trade_date` 必填，本包缺省补最近一个交易日；
  与 `tushare:top-list`（汇总）成对，`side` 0 买 / 1 卖，金额单位元。
- `tushare:cyq`（筹码）：必须给 `ticker`；5/15/50/85/95 分位成本、加权平均成本与胜率，
  数据自 2018-02，按三角分布法推算（上游自产，不是交易所口径）。

## 不做的事（所以界面上也不会出现点不动的入口）

| 没做 | 为什么 |
|---|---|
| 分钟线 | 上游分钟接口要更高积分，且本包的周期表按日/周/月声明 |
| 24h 快照（`snapshot`） | TuShare 没有横截面快照接口，`daily` 是逐标的的 |
| 实时推送（`stream`） | 上游不提供推送；图表按 3 秒轮询拿最新一根。**上游日线在收盘后入库**，盘中看到的是上一交易日 |
| 详情面板（`detail`） | 资讯 / 公告 / 简况 / 盘口各有专门的 provider（cninfo / coindesk / coingecko …） |
| 行情湖（`lake`） | 日线一次能拿 6000 行（≈23 年），回填收益不值一个新驱动 |
| 实盘下单 | 沪深京三份 venue 各有独立的本地模拟盘，只使用行情撮合 |

## 已知限制

- **目录一家失败不拖垮整份**：拉三家交易所（SSE / SZSE / BSE），某一家失败时返回已拿到的
  并告警；三家全失败才报错。目录失败不影响 K 线：手写 `tushare:600519.SH` 照样能画。
- **请求串行**。同一插件实例的目录、K 线、dataset 共用一条串行队列，最多等候 32 项、每项等候 5 秒。
  按[日线试用额度](https://tushare.pro/document/2?doc_id=27)为每个 Token 保守设置 60 秒滑窗合计 50 次，
  含多表聚合与逐日回退。高积分账户也按此上限执行。超额、队满或等待超时直接返回 `rate-limited`，
  收到 HTTP 429 或业务限流后该 Token 冷却 60 秒。排队时取消不会发出请求。
  多个进程共用同一 Token 时需要自行统筹配额。实际权限及每日上限由上游决定。
- **场景选源和数据读取都按当前工作区解析 Token**。缺 Token 或 HTTP 401 返回 `unconfigured`。
  按日回退最多查 14 个自然日。涨跌家数与热度在窗口内完全没有日线时返回 `not-covered`。
  涨跌停综合统计在找到交易日后另查一次交易日历和四份涨跌停池，合计最多 19 次出站。
- **dataset 的 `limit` 是本地截断**：TuShare 的输入参数表里没有 `limit`，本包不发明参数 ——
  请求只按业务条件（标的/日期/报表期）收窄，拿到之后在本地切到 `limit` 行。上游按日期倒序
  返回的表（两融、涨跌停、筹码）切出来就是最近的 N 行；两融明细另有「按融资余额倒序」的
  排法，见上文。交易日历不按行切（一个自然年就 365 行）。
- **`limit_list_d` / `top_inst` / `cyq` 要 5000 积分**：2000 积分档的账号调到这三张会拿到
  一条写着上游原文的权限错误，其余表不受影响。
- **深交所与北交所的两融周五数据在下周一上午更新**：周一早上读到的深市/北交所数是上周四的。
- **休市日清单**覆盖 2024–2027（与 sse / szse / eastmoney 用同一份官方安排），
  每年按交易所公告更新 `src/shared/descriptor.ts` 的 `A_SHARE_HOLIDAYS`。
  `tushare:trade-calendar` 是同一件事的**上游口径**，但它只是 dataset：manifest 里的交易日历
  是注册期常量，不会因为一次 dataset 读取而变化。

## 分钟线（`stk_mins`）

- 周期 `1m / 5m / 15m / 30m / 1h`，数据自 2010-01-01，单次最多 8000 行、500 次/分钟。
- **需要单独开通「A股历史分钟」权限**（不占积分）；没有权限时上游回 `code 40203`，图表会显示 `not-covered`。
- 分钟接口的**频次按账户档位**（实测有账户是 1 次/分钟）；超限时上游回 `40203` + 频次说明，本包分类为 `rate-limited`。
- 分钟线**不复权**：`caps.adjust` 只有 `qfq`/`hfq`（日周月的口径），分钟请求忽略它。
- `vol` 单位是**股**、`amount` 是**元**（与日线的「手/千元」不同，已在解析层做过换算的来源见代码注释）。

## 验证

```bash
pnpm --filter dsh-invest-provider-tushare run check:all   # build → typecheck → verify:pack → test
```

用例不触网：所有读路径都靠假出站面（`tests/helpers.ts`）驱动，覆盖空页、翻页 tail、
日线 UTC 时间戳、周/月周期起点、前/后复权系数、坏行、限流、权限、缺 Token；新增的
十一张表另有参数映射用例（交易所折码、最近交易日回退带收窄条件、必填条件缺失、本地截断）。
真机故事在 `e2e/integrations/dsh-invest-provider-tushare/venues/tushare.sh.stock/12-tushare.spec.ts`，没有 `TUSHARE_TOKEN` 时自动 skip。

## 数据来源与条款

数据归 [TuShare](https://tushare.pro) 所有，按[服务条款](https://tushare.pro/document/1)使用。
本包**不重新分发**数据：每次读取都由你自己的 Token 在运行时发起，也不把响应落进仓库或发布产物。
