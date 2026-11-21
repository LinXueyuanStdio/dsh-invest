# Changelog

## [Unreleased]

## [0.1.0] - 2026-11-22

### Added

- 首个版本:执行会话的「交易动态」页签。通过 `dsh-invest-executor-ui` 的
  `registerExecutorSessionTab` 注入,不改核心、不占宿主席位。
- 仪表盘:状态条(会话状态 / 时钟 / 读到序号 / 执行器健康)、权益与盈亏 KPI、
  权益构成条、持仓卡、待处理(审批 / 挂单 / 对账)与一条按天分组的交易流。
- 交易流由 `session.v1.jsonl` 的 `activity` 事件投影;没有事件流时回退到收件箱、
  委托与成交。账户筛选与核心一致(空选择 = 全部),审批从不按账户过滤。
- 双语字典(zh / en),跟随宿主的 `ctx.locale`;语言服务缺席时用本包英文回退。
