# Changelog

## [Unreleased]

- 诊断改走宿主的 `ctx.logger`（缺席时 console 后备）；宿主观测层能收到本包的
  warn/error 并落进 `$DSH_HOME/invest/logs/`。

## [0.1.0] - 2026-11-16

### Added

- 首个版本：资产页、资产窗口、偏好卡片与 `/assets` 入口。

- **窄屏/移动端适配**:详情区宽度 ≤520px 时持仓表改成卡片（字段名走 `data-label`），
  页面头在 ≤480px 时上下排列；触屏下按钮/页签 ≥40px、设置输入 ≥16px，hover 只在
  `(hover: hover)` 生效。桌面表格与控件尺寸不变。
- 新插件 `dsh-invest-asset`：投资 tab 的「资产」一级页面与 `asset:overview` 窗口。
  读核心的 `/dsh-invest/trading/portfolios` 只读派生视图，画账户/策略两种切片的
  权益、现金、敞口、持仓、已实现/未实现盈亏与对账残差。
- 宿主 `failures[]` 逐条显示；读取失败给可重试横幅，已有数据时标明可能过期。
- 偏好：`refreshSec` / `density` / `defaultSlice` / `showReconciliation`，走
  `configForms` 的设置卡片。
- 入口：导航组 `assets`、窗口 `asset:overview`、命令 `/assets`、快捷键命令
  `dsh-invest-asset.open`（默认不绑定键位，由用户在「设置 → 快捷键」里绑定）。

### Fixed

- 桌面端整页起不来：`dsh-invest-asset.open` 的默认键位 `primary+shift+A` 与宿主
  `session.archive` 完全相同，宿主的 `shortcuts.register` 在默认值重叠时抛错，
  连带 required entry `dsh-client-ui-workspace` 失败、`uiWorkspace` 服务不就位。
  现在不声明默认键位，只注册命令。
