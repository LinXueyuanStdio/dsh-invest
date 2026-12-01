# Changelog

## [Unreleased]

### Changed

- 资产页重做成「一本账」：hero（权益/毛敞口 + 现金或净敞口副行）、多空构成带、
  数字行（毛敞口/净敞口/未实现/已实现/敞口权益/最大单一标的）与可折叠的组合账目；
  去掉描边 KPI 卡与主从两栏。
- 只有一个组合时账目直接铺开；多个组合时行头带关键数、点开补足其余数字与持仓。
- 多组合账目按一本账页排：列头给权益/未实现命名，行与列头共用一套列宽、右侧留出
  折叠箭头的位置，展开的组合连同持仓抬成一张浅底；展开有 160ms 进入动效，计算时间
  只在不一致时逐行显示。
- 告警区收成一套页边批注：读取失败、逐条 failures 与对账残差共用色轨/浅底/标题行，
  计数落成标题旁的徽标；去掉对账的解释性提示，差额补正负号且不再借用盈亏红绿；
  读取失败后不再挂着「正在读取」。
- 持仓表从 7 列收到 4 列：数量/均价/现价降到标的名下的副行，权重列带比例条。
- 对账残差升为页级一张表（多账户时才画账户列），不再埋在组合体底部。
- 默认切片跟随数据：偏好那一侧没有组合时落到另一侧并说明；只决定一次，
  不在用户看的时候挪走页面。
- 刷新中不再替换更新时间的文案（每 5 秒一次的轮询会让内容跳动），反馈改为旋转图标
  与禁用态。
- 诊断改走宿主的 `ctx.logger`（缺席时 console 后备）；宿主观测层能收到本包的
  warn/error 并落进 `$DSH_HOME/invest/logs/`。

### Added

- 持仓支持按敞口 / 盈亏排序与按多空筛选：表头工具条、筛选计数（可见 / 总数）、
  筛选空态；选择是整页镜头，切组合与切切片都保持，且不改变 hero 与构成带的口径。
- 策略切片说明合计口径（同一标的跨策略会被加两次），不与账户切片的真实敞口混同。
- 新增 `asset.hero.*` / `asset.stat.*` / `asset.composition.*` / `asset.book.*` /
  `asset.empty.*` 文案；删除被替代的 `asset.kpi.*` 与 `asset.detail.*`。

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
