# Changelog

## 0.1.0 - 2026-11-18

0.1.0 从未发布到 registry；这里合并了原 `Unreleased` 的成交额口径迁移，发布任务按
这一版直接落日期即可，不需要再升版本。

- **两市成交额改读日频序列**：`tencent:turnover` 的载荷现在只有
  `{ points: [{ date, amount }] }`。脉搏区从最后两个交易日自己算变化，标签改成
  「最新交易日 / 上一交易日」，去掉「今日累计 / 上一交易日同期 / 同一分钟」的旧口径；
  空序列画「暂无数据」而不是 `0.00`，并写明盘中最后一根是部分成交额。
- 首个版本：投资 tab 里的「行情」一级页面（`ctx.invest.nav`，不是第二个右侧栏 tab）。
- 数据全部来自 dataset 推送：`sina:global`、`tencent:index-quotes`、`tencent:turnover`、
  `eastmoney:breadth` / `movers` / `hotspots` / `trends` / `headlines` / `flash`。
- 每个分区独立 loading / empty / error / retry；页面头部一键重订阅全部 dataset。
- 双语字典、`.dsh-invest-market-*` 作用域样式、容器查询（窄栏自动收成单列）。
