# Changelog

> **历史迁移说明**：下文提到的五个旧注册面（`investSources` / `investExecutors` / `investExchanges` / `investLakeVenues` / `investDetails`）**已删除**（M5），现为 `ctx.invest.provideVenues` + manifest 切面；条目保留以记录当时版本。

## 0.2.0 - 2026-11-16

- 增加 `locale/en.json` 与 `locale/zh.json`:插件页「包含的组件」里这一行的开关标题与
  说明改成可读文案(缺元数据时 DSH 会回退成包名)。

- 声明 A 股交易时钟（`Asia/Shanghai`，09:30–11:30 / 13:00–15:00）；并声明 2026 年沪深交易所休市日。


## 0.1.0

- 首个版本：向核心 `investSources`（已删除） 注册 venue `sse`（上交所场内 ETF）。
- 目录：`commonQuery.do` 的「ETF 基金列表」分页（一页 100 条，串行读完），
  `type: etf`，只收沪市 ETF 代码段。
- K 线：`yunhq` 的 `dayk` 日线，`D / W / M`；周/月由日线按 ISO 周与自然月聚合。
- 带 Referer 请求（目录端点的硬门槛）；形状不对的 ticker 在请求前折成
  `not-covered`，不打上游。
