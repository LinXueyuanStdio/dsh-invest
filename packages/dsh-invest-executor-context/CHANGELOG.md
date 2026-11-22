# Changelog

## [Unreleased]

### Added

- 「动作」页签改为卡片仪表盘：Compose、invest_action 目录、数据统计、耗时统计、
  上下文事件五张卡；卡片头带 Lucide 图标，卡片内列表紧凑可展开。
- 数据统计卡：执行器可用性、调用结果、动作构成三组小图表。
- 耗时统计卡：最近 12 次调用的自绘 SVG 折线/面积/点图（同 `references/dsh-context`
  的 `trendDurationCurve` 做法），带平均/最慢与首末时间。
- 上下文事件卡：直接列最近的 `invest_action` 调用；去掉「就绪页面」表头。
- 调用行在动作名后带脱敏、限长的参数摘要；卡片统一 `max-height: 560px`，卡体内部滚动。
- 「动作」页签：Compose 动作按 executor 分组、`invest_action` 目录与完整定义；
  痕迹每 5 秒轮询，只留脱敏、限长的参数摘要。
- 宿主两条只读路由 `/dsh-invest/action-catalog` 与 `/dsh-invest/action-traces`；
  目录与 agent 的 `list_actions` / `view_action` 同源，痕迹是容量 200 的进程内环。

## [0.1.0] - 2026-11-22

### Added

- 首个版本:执行会话的「交易动态」页签。通过 `dsh-invest-executor-ui` 的
  `registerExecutorSessionTab` 注入,不改核心、不占宿主席位。
- 仪表盘:状态条(会话状态 / 时钟 / 读到序号 / 执行器健康)、权益与盈亏 KPI、
  权益构成条、持仓卡、待处理(审批 / 挂单 / 对账)与一条按天分组的交易流。
- 交易流由 `session.v1.jsonl` 的 `activity` 事件投影;没有事件流时回退到收件箱、
  委托与成交。账户筛选与核心一致(空选择 = 全部),审批从不按账户过滤。
- 双语字典(zh / en),跟随宿主的 `ctx.locale`;语言服务缺席时用本包英文回退。
