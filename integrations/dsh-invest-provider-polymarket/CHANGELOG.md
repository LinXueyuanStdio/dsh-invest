# Changelog

## [Unreleased]

- `createPolymarketLake` 改名 `createPolymarketDriver`（行为不变）。


- 湖驱动与 `lake.caps.calendars` 显式提供 24×7 交易日历（UTC 全天开市）。

- `profile` 增加结构化的 `prediction` 字段（结算时间与 closed），供图表面板倒计时/结算标记使用；既有 sections 不变。
- `history` 按 token / 周期 / 15 天窗口缓存历史页；已收盘窗口长期有效，包含当前时间的窗口 60 秒，`limit<=2` 的实时尾巴不吃缓存。

## 0.1.0 - 2026-11-17

- 首个版本:向 `ctx.invest.provideVenues` 注册 venue `polymarket`(预测市场)。
  - `catalog`:Gamma 活跃市场按 24h 成交额取前 3 页(300 个市场),一个 outcome
    一行;ticker 是 `<marketId>.<outcomeIndex>`。
  - `history`:CLOB `prices-history` → 60m / 4h / 1d / 1w / 1M 的概率 K 线。采样
    `fidelity`(5/15/60/240 分钟)一律比周期细 —— 按周期取值会让每根 K 线都是零振幅
    十字星,Vela 不画,整张图看起来是空的。
    上游只接受 ≤15 天窗口,所以按 15 天切片、从 `to` 往过去走(单次最多 24 片),
    图表回溯分页不会断;空页返回 `{ bars: [] }`。
  - `snapshot`:与目录同一次读取,给自选最新概率与 24h 涨跌。
  - `detail`:简况(结果 / 概率 / 结算时间 / 全部 outcome / 结算规则)。
  - 市场家族是核心新增的 `prediction`(非合约家族),不是伪装的 `spot`。
  - 只读:不签名、不下单、不触达钱包。
- 核心新增资产类别 `prediction`(`ASSET_CLASSES` 与 `assetClass` 联合类型):
  预测市场的价格天然落在 0–1、没有复权、结算只有归 1 / 归 0,不能塞进 `crypto`。
