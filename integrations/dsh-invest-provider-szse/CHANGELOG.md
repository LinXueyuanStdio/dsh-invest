# Changelog

> **历史迁移说明**：下文提到的五个旧注册面（`investSources` / `investExecutors` / `investExchanges` / `investLakeVenues` / `investDetails`）**已删除**（M5），现为 `ctx.invest.provideVenues` + manifest 切面；条目保留以记录当时版本。

## Unreleased

- **目录抓取容错**：`429` / `5xx` / 网络超时按退避重试（默认每页两次）；后续页
  重试用尽后返回已抓到的部分并 `warn`（首页仍显式失败）。`4xx`（除 429）与解析
  错误不重试、不降级。

## 0.2.0 - 2026-11-16

- 增加 `locale/en.json` 与 `locale/zh.json`:插件页「包含的组件」里这一行的开关标题与
  说明改成可读文案(缺元数据时 DSH 会回退成包名)。

- 声明 A 股交易时钟（`Asia/Shanghai`，09:30–11:30 / 13:00–15:00）；并声明 2026 年沪深交易所休市日。


## 0.1.0

- 首个版本：向核心 `investSources`（已删除） 注册 venue `szse`（深交所 ETF）。
- 目录：深交所「ETF列表」（`CATALOGID=1945`），77 页 / 约 770 只串行读完，
  按 `type: etf` 上报；单元格 HTML 取代码与简称，坏行只丢那一行。
- K 线：深交所 `getHistoryData`（`cycleType=32` 日线），时间戳为该交易日
  `00:00 UTC`；周/月由日线按 ISO 周 / 自然月聚合。
- 形状不对的 ticker（沪市股票/ETF、深市 LOF）在请求前折成 `not-covered`，不打上游。
- 没有分钟线、没有 WebSocket 推送：`timeframes` 只声明 `D/W/M`。
