# dsh-invest-provider-finnhub

Finnhub 的美股目录、实时报价、公司简况、个股新闻与四个基本面 dataset。

| venue | 市场 | 标的写法 | 周期 |
|---|---|---|---|
| `finnhub` | 美股 | `AAPL` / `BRK.B` | `1m / 5m / 15m / 30m / 60m / 1d / 1w / 1M` |

## 配置

只要一个 Key：`FINNHUB_API_KEY`。认证头是 `X-Finnhub-Token`，Key 不进 URL。
解析顺序：显式 `q.credentials` → 宿主凭据接缝（工作区 `.env` → 启动环境 → 官方
凭据域）→ 启动环境。设置页有「Finnhub API Key」一行，写入官方凭据域；留空保存表示
不改。

## 数据面

| 面 | 端点 | 说明 |
|---|---|---|
| 目录 | `/stock/symbol?exchange=US` | 全量美股，含名称与类型（ETP 标成 `etf`） |
| K 线 | `/stock/candle` | 分钟 / 日线；周、月由日线按 UTC 周一 / 1 日聚合 |
| 报价 | `/quote` | 一次一个代码，顺序扇出，最多 50 只 / 次 |
| 新闻 | `/company-news` | 最近 90 天，按时间倒序 |
| 简况 | `/stock/profile2` | 公司档案、市值、流通股、官网 |

四个 dataset（参数 `ticker`）：

| id | 端点 | 参数 |
|---|---|---|
| `finnhub:earnings-surprises` | `/stock/earnings` | `ticker`、`limit`（1–20，缺省 4） |
| `finnhub:recommendation` | `/stock/recommendation` | `ticker` |
| `finnhub:insider-transactions` | `/stock/insider-transactions` | `ticker`、`limit`（1–100，缺省 100） |
| `finnhub:company-metrics` | `/stock/metric?metric=all` | `ticker` |

## 限制

- 免费档 **60 次/分钟**。包内有一个令牌闸：额度用完时最多等 5 秒，之后抛
  `rate-limited`。报价按代码扇出，一次 10 只就是 10 次请求。
- **K 线是付费档端点**（免费 Key 回 403）。免费档可用目录、报价、简况、新闻与四个
  dataset；403 会显示成「K 线要付费档」。
- 新闻免费档只覆盖最近一年；包内只取最近 90 天。
- 日线按拆股调整（上游口径），没有分红复权。
- 只有美股，没有盘口、推送与执行。
