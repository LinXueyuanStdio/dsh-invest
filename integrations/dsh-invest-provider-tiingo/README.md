# dsh-invest-provider-tiingo

Tiingo 的美股分钟与日线 K 线。

| venue | 市场 | 标的写法 | 周期 |
|---|---|---|---|
| `tiingo` | 美股 | `AAPL` / `BRK.B` | `1m / 5m / 15m / 30m / 60m / 1d` |

## 配置

只要一个 Key：`TIINGO_API_KEY`（工作区凭据 → 启动环境），请求头 `Authorization: Token <key>`。
没有插件配置表单。

## 限制

- 免费档：**500 个唯一标的/月、50 次/小时、1000 次/天**。包内按 50 次/小时做令牌闸，
  额度用完最多等 5 秒再抛 `rate-limited`。
- 分钟走 `/iex/{ticker}/prices`（IEX 实时），日线走 `/tiingo/daily/{ticker}/prices`。
- 不复权：用原始价字段，不碰 `adj*`。
- 只有美股，没有目录/详情/盘口。
