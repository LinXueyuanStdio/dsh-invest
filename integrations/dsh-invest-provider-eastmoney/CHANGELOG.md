# Changelog

## 0.1.0

- 首个版本：向核心 `investSources` 注册 venue `eastmoney`（场内 ETF）。
- 目录：`clist` 四个场内基金板块（沪/深 ETF、沪/深 LOF），`type: etf`，
  只收场内基金代码段。
- K 线：东财 `kline/get` 前复权，支持 `1/5/15/30/60/D/W/M`。
- 形状不对的 ticker 在请求前折成 `not-covered`，不打上游。
