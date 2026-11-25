# dsh-invest-provider-yahoo

Yahoo Finance 的分钟与日线 K 线，免 Key。

| venue | 市场 | 标的写法 |
|---|---|---|
| `yahoo.us` | 美股 | `AAPL` |
| `yahoo.hk` | 港股 | `0700.HK`（4 位） |
| `yahoo.cn` | A 股 | `600519.SS` / `000001.SZ` |

周期 `1m / 5m / 15m / 30m / 60m / 1d`，不复权。

## 限制

- 上游是**非官方**接口，按 IP 限流；请求必须带浏览器 UA。
- 保留期：`1m` 约 7 天，`5m–60m` 约 60 天，日线不限。
- 不支持北交所。
- 数据可能有延迟，不适合高频决策。
