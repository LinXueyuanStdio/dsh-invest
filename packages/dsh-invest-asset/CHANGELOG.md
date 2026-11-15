# Changelog

## [Unreleased]

### Added

- 新插件 `dsh-invest-asset`：投资 tab 的「资产」一级页面与 `asset:overview` 窗口。
  读核心的 `/dsh-invest/trading/portfolios` 只读派生视图，画账户/策略两种切片的
  权益、现金、敞口、持仓、已实现/未实现盈亏与对账残差。
- 宿主 `failures[]` 逐条显示；读取失败给可重试横幅，已有数据时标明可能过期。
- 偏好：`refreshSec` / `density` / `defaultSlice` / `showReconciliation`，走
  `configForms` 的设置卡片。
- 入口：导航组 `assets`、窗口 `asset:overview`、命令 `/assets`、快捷键
  `primary+shift+A`。

## 0.1.0

- 首个版本：资产页、资产窗口、偏好卡片与 `/assets` 入口。
