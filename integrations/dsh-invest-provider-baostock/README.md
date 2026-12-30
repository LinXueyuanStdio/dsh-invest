<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-baostock/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-baostock</h1>

<p align="center"><strong>BaoStock 沪深 A 股</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-baostock"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-baostock?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-baostock/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

工作台内置，也可单独安装 `dsh-invest-provider-baostock`。需要带 TCP 出站能力的
`dsh-invest` 核心，无需 Python、API Key 或本机网关。

在图表的数据源中选择 **BaoStock·沪市股票**（`baostock.sh.stock`）或
**BaoStock·深市股票**（`baostock.sz.stock`），可用 `600000`、`000001` 试读。
也接受 `sh.600000`、`600000.SH` 和 `sz000001`。数据盘后更新，不提供实时行情和实盘交易。

## 行情和回填

- 两个市场分别提供在市股票目录、上市及行业资料、历史行情、盘后快照、批量报价和人民币模拟盘。
- 支持 5、15、30、60 分钟以及日、周、月线。默认不复权，历史查询也接受 `qfq` 和 `hfq`。
  分钟线以北京时间的开盘时刻为准，日线对齐 UTC 零点，周、月线对齐周一和当月一日。
- 行情湖仅回填不复权成交日线，按上市日期确定起点。日线、快照、报价和涨跌家数跳过停牌股票。
  行情时钟与湖内置沪深休市日截至 2026 年，交易日历数据集按请求查询 BaoStock。
- 批量报价的时间戳取交易日北京时间 15 点。未指定日期时，快照和涨跌家数按交易日历查最近三个已收盘交易日，
  采用首个有数据的交易日。指定日期的查询不会回退。图表、快照和报价的量按手、额按元。

## 数据集

下表的名称统一加 `baostock:` 前缀。日期写作 `YYYY-MM-DD`，日期范围含两端，最长十年。
例如用 `baostock:profit` 和 `{"ticker":"600000","year":2024,"quarter":4}` 查询 2024 年报。
表格数据放在 `rows` 中。除下表注明的转换外，保留上游列名、字符串值和单位，原始日行情的成交量按股或份。

| 名称 | 参数及返回内容 |
| --- | --- |
| `stock-basic` | 可选 `ticker`，省略时返回全部沪深 A 股，含退市股。每行有 code、name、ipoDate、outDate、listed |
| `trade-dates` | 传 `start` 和 `end` 返回 date、trading。传 `month`（如 `2025-01`）或省略全部参数返回指定月或当月的 days、month、complete。days 含 date、isOpen |
| `all-stock` | `date` 指定当日证券列表及交易状态 |
| `stock-industry` | 可选 `ticker`、`date`，默认查询最新行业分类 |
| `index-constituents` | `index` 取 `000300`、`000016`、`000905`，分别为沪深 300、上证 50、中证 500。可选 `date` |
| `daily`、`market-breadth` | 可选 `date`。前者返回 A 股盘后日行情，后者返回沪深 A 股的 date、rising、falling、flat |
| `etf-daily`、`daily-adjust-factor` | 传 `date`，分别取当日 ETF 行情、全市场复权因子 |
| `daily-basic` | `ticker`，可选 `start` 和 `end`。默认回看 30 天，按日期倒序返回估值与换手率 |
| `profit`、`operation`、`growth`、`dupont`、`balance`、`cash-flow` | `ticker`、数字 `year`、数字 `quarter`（1–4）。默认查询前五个完整年份的第四季度 |
| `dividend` | `ticker`，可选数字 `year` 和 `yearType`。默认按除权除息年 `operate` 查含当年的五年，`report` 按预案公告年 |
| `forecast`、`performance-express`、`adjust-factor` | `ticker`、`start`、`end` 分别查业绩预告、业绩快报及复权因子 |
| `deposit-rate`、`loan-rate`、`reserve-ratio` | `start`、`end` 查存贷款基准利率与存款准备金率。准备金率的 `basis` 默认按公告日 `announcement`，也可按生效日 `effective` |
| `money-supply-month`、`money-supply-year` | `start`、`end` 分别用 `YYYY-MM` 或 `YYYY` 字符串，查询月度或年度货币供应量 |

行情页可在交易日历、涨跌家数、指数成分、个股财务、分红和估值六个场景中选用 BaoStock。
ETF 资金流在缺净值日历时优先读深交所，再尝试 BaoStock。ETF 日行情只作为数据集提供。

## 连接与限制

连接官方公开服务 `public-api.baostock.com:10030`，使用明文 TCP 匿名会话。
宿主在本地解析公网 IPv4，启用工作区 HTTP 代理时通过 CONNECT 建立隧道。
连接失败时可检查该端口和代理的 CONNECT 权限。

[官方访问规则](https://www.baostock.com/blacklist) 要求同一出口串行访问，每天最多 5 万次。
同一插件实例的 venue 和 dataset 共用一条队列，最多排队 16 个，等待上限 10 秒。
滚动 24 小时内最多发出 5 万帧，登录、分页、退出都计入本地预算。计数保存在内存中，
重启会清零，同一出口的多个进程需集中在一个实例访问并计入此前用量。
同一工作区的热力图、涨跌家数和日行情共享最新交易日历与盘后截面，最多保留五分钟。
指定日期的查询独立读取。所有订阅都取消后才停止共享请求。多年财务和分红查询共用一次登录。
收到 10001011 或 10001005 后暂停请求一小时。若出口受限，请按官方页面说明处理。

[官方 API](https://baostock.com/mainContent?file=pythonAPI.md) ·
[历史行情](https://www.baostock.com/mainContent?file=stockKData.md) ·
[每日更新](https://baostock.com/mainContent?file=DailyUpdates.md)
