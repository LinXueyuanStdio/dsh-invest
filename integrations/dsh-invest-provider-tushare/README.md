# dsh-invest-provider-tushare

把 [TuShare Pro](https://tushare.pro/document/2) 的 A 股行情与基本面接进 dsh-invest。

| 面 | 内容 |
|---|---|
| venue `tushare.sh.stock` / `tushare.sz.stock` / `tushare.bj.stock` | **按交易所三份**：各自的**目录**（该所上市 A 股，裸 6 位代码）与 **日 / 周 / 月 K 线**（前复权 `qfq` 默认，`hfq` 可选） |
| dataset `tushare:daily-basic` | 每日指标：PE/PB/PS/股息率、换手率、量比、市值与股本（个股） |
| dataset `tushare:index-valuation` | 指数估值：PE-TTM/PB/PS-TTM/股息率/总市值（`index_dailybasic`；与理杏仁同供 `market:index-valuation`） |
| dataset `tushare:financials` | 财务三表：`statement` = `income` / `balancesheet` / `cashflow` |
| dataset `tushare:fina-indicator` | 财务指标：ROE/ROA、毛利率/净利率、周转、同比增速、每股指标 |
| dataset `tushare:moneyflow` | 个股资金流：小/中/大/特大单买卖与净流入 |
| dataset `tushare:top-list` | 龙虎榜每日统计单 |
| dataset `tushare:holder-number` | 股东户数 |
| dataset `tushare:dividend` | 分红送股 |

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

## 凭据

只需要一个 Token，引用名 **`TUSHARE_TOKEN`**。三条来源，越具体越优先：

1. 工作区凭据（宿主按工作区解析，只发给 `history.fetch` 的 `q.credentials`）；
2. 官方凭据域（`ctx.invest.credentials`，它自己会退到 `.env` 与启动环境）；
3. 启动环境（`process.env.TUSHARE_TOKEN`）。

所以下面三种写法都行，且**改完下一次请求就生效**（不用重启）：

```bash
# 1) .env（仓库根或主目录；与 BINANCE_API_KEY 这些放在一起）
TUSHARE_TOKEN=你的token

# 2) 导出环境变量
export TUSHARE_TOKEN=你的token
```

```
3) 「投资设置 → 数据源 → TuShare」里填 —— 写进 DSH 官方凭据域
```

Token 不进 manifest、不进日志、不进错误消息、不进界面（设置页只显示「已配置」与掩码），
也不进 URL（TuShare 要求 POST body 带 token）。

### 积分门槛（不是本包的限制，是上游的）

| 接口 | 上游要求 |
|---|---|
| `daily`（日线） | **120 积分**可试用，每分钟 50 次 |
| `stock_basic`（目录） | 2000 积分起，每分钟 50 次 |
| `weekly` / `monthly`（周/月线） | 2000 积分 |
| `adj_factor`（复权因子） | 2000 积分 |
| `daily_basic` / 三表 / `fina_indicator` / `moneyflow` / `top_list` / `stk_holdernumber` / `dividend` | 2000 积分 |

积分不够时上游回 HTTP 200 + `code=2002`，本包把它折成一条说明「需要 2000 积分」的
可重试错误 —— 不会静默画一张空图。

## 单位口径（跟着上游，README 是唯一写清的地方）

| 字段 | 单位 |
|---|---|
| K 线 `volume` | **手**（1 手 = 100 股），与腾讯源同口径 |
| K 线 `amount` | **元**（上游给千元，本包 ×1000 换算） |
| `daily_basic` 的 `total_mv` / `circ_mv` | 万元 |
| 三表的金额字段 | 元 |
| `moneyflow` 的 `*_amount` | 万元 |
| `top_list` 的 `amount` / `l_buy` / `l_sell` 等 | 元 |
| `fina_indicator` 的比率/同比 | **百分数**（`12.3` = 12.3%） |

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

## 不做的事（所以界面上也不会出现点不动的入口）

| 没做 | 为什么 |
|---|---|
| 分钟线 | 上游分钟接口要更高积分，且本包的周期表按日/周/月声明 |
| 24h 快照（`snapshot`） | TuShare 没有横截面快照接口，`daily` 是逐标的的 |
| 实时推送（`stream`） | 上游不提供推送；图表按 3 秒轮询拿最新一根。**上游日线在收盘后入库**，盘中看到的是上一交易日 |
| 详情面板（`detail`） | 资讯 / 公告 / 简况 / 盘口各有专门的 provider（cninfo / coindesk / coingecko …） |
| 行情湖（`lake`） | 日线一次能拿 6000 行（≈23 年），回填收益不值一个新驱动 |
| 下单（`execution`） | 这是数据源，不是券商 |

## 已知限制

- **目录一家失败不拖垮整份**：拉三家交易所（SSE / SZSE / BSE），某一家失败时返回已拿到的
  并告警；三家全失败才报错。目录失败不影响 K 线：手写 `tushare:600519.SH` 照样能画。
- **请求串行**：目录、K 线、dataset 共用一条队列。免费档按分钟限次，串行比突发更不容易撞线；
  代价是并发读取要排队。
- **dataset 的 `limit` 是本地截断**：TuShare 的输入参数表里没有 `limit`，本包不发明参数 ——
  请求只按业务条件（标的/日期/报表期）收窄，拿到之后在本地切到 `limit` 行。
- **休市日清单**覆盖 2024–2026（与 sse / szse / eastmoney 用同一份官方安排），
  2027 年的安排公布后需要更新 `src/shared/descriptor.ts` 的 `A_SHARE_HOLIDAYS`。

## 分钟线（`stk_mins`）

- 周期 `1m / 5m / 15m / 30m / 60m`，数据自 2010-01-01，单次最多 8000 行、500 次/分钟。
- **需要单独开通「A股历史分钟」权限**（不占积分）；没有权限时上游回 `code 40203`，图表会显示 `not-covered`。
- 分钟接口的**频次按账户档位**（实测有账户是 1 次/分钟）；超限时上游回 `40203` + 频次说明，本包分类为 `rate-limited`。
- 分钟线**不复权**：`caps.adjust` 只有 `qfq`/`hfq`（日周月的口径），分钟请求忽略它。
- `vol` 单位是**股**、`amount` 是**元**（与日线的「手/千元」不同，已在解析层做过换算的来源见代码注释）。

## 验证

```bash
pnpm --filter dsh-invest-provider-tushare run check:all   # build → typecheck → verify:pack → test
```

用例不触网：所有读路径都靠假出站面（`tests/helpers.ts`）驱动，覆盖空页、翻页 tail、
日线 UTC 时间戳、周/月周期起点、前/后复权系数、坏行、限流、权限、缺 Token。
真机故事在 `e2e/integrations/dsh-invest-provider-tushare/venues/tushare.sh.stock/12-tushare.spec.ts`，没有 `TUSHARE_TOKEN` 时自动 skip。

## 数据来源与条款

数据归 [TuShare](https://tushare.pro) 所有，按[服务条款](https://tushare.pro/document/1)使用。
本包**不重新分发**数据：每次读取都由你自己的 Token 在运行时发起，也不把响应落进仓库或发布产物。
