# dsh-invest-provider-yahoo

Yahoo Finance 的分钟与日线 K 线，免 Key。

| venue | 市场 | 标的写法 | 时钟 |
|---|---|---|---|
| `yahoo.us` | 美股 | `AAPL` / `BRK.B` | America/New_York |
| `yahoo.hk` | 港股 | `0700.HK`（4 位） | Asia/Hong_Kong |
| `yahoo.cn` | A 股 | `600519.SS` / `000001.SZ` | Asia/Shanghai |

周期：`1m / 5m / 15m / 30m / 60m / 1d`。不复权。

同时接受仓库其它源的写法：`hk00700` → `0700.HK`，`sh600519` → `600519.SS`，`sz000001` → `000001.SZ`。

## 限制

- **非官方接口**：`query1.finance.yahoo.com/v8/finance/chart` 没有公开文档与 SLA，按 IP 限流；请求必须带浏览器 UA（不带实测直接 429）。使用前请自行确认其条款。
- **保留期**：`1m` 约 7 天，`5m–60m` 约 60 天，日线不限。超出保留期的窗口返回空页，不会报错。
- **只有 history**：没有目录/详情/盘口，选择器里搜不到，需要手写 `VENUE:TICKER`。
- **不支持北交所**（`920xxx` 会得到 `not-covered`）。
- **港股没有本地假期表**：只按周末休市，假期当天时钟仍显示开市。
- 数据可能有延迟，不适合高频决策。
