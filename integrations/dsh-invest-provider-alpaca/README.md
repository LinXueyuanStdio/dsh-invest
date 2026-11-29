# dsh-invest-provider-alpaca

Alpaca 的美股分钟与日线 K 线。

| venue | 市场 | 标的写法 | 周期 |
|---|---|---|---|
| `alpaca` | 美股 | `AAPL` / `BRK.B` | `1m / 5m / 15m / 30m / 60m / 1d` |

## 配置

两个 Key：`APCA_API_KEY_ID` 与 `APCA_API_SECRET_KEY`（工作区凭据 → 启动环境）。
请求头用 `APCA-API-KEY-ID` / `APCA-API-SECRET-KEY`。没有插件配置表单。

## 目录

静态**美股蓝筹种子**（60+ 只），让这些标的出现在搜索与图表选择器里。切面不打网络、
不读设置，所以它**不是全市场名录**，也不代表上游的覆盖与配额；其它标的仍可手写
`ALPACA:TICKER` 取 K 线。

## 限制

- 免费档：**IEX** 行情、200 请求/分钟、历史自 2016、**最近 15 分钟受限**；SIP 需付费。
- 只声明 `feed=iex`：切 `sip` 会 403，所以本包不提供这个开关。
- 不复权（`adjustment=raw`）。
- 只有美股，没有详情/盘口。
- 窗口尾部可能少几根（免费档延迟），这是上游行为，不是空页。
