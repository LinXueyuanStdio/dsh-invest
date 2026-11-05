# Changelog

## Unreleased

- 声明 A 股交易时钟（`Asia/Shanghai`，09:30–11:30 / 13:00–15:00）；并声明 2026 年沪深交易所休市日。


## 0.1.0

- 首个版本：向核心 `investSources` 注册 venue `eastmoney`（场内 ETF）。
- 目录：`clist` 四个场内基金板块（沪/深 ETF、沪/深 LOF），`type: etf`，
  只收场内基金代码段。
- K 线：东财 `kline/get` 前复权，支持 `1/5/15/30/60/D/W/M`。
- 形状不对的 ticker 在请求前折成 `not-covered`，不打上游。