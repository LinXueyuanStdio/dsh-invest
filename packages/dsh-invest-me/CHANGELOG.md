# Changelog

## [Unreleased]

- 首个版本：`dsh-invest-me` 在投资工作台的导航组里注册「我的」一级页面。
  条目通过 `dsh-invest-me.items` 席位移入，`priority` 最小者生效；页面不认具体
  条目，只负责列表、状态投影与去处。
- 首批四个条目：设置（DSH 插件详情页）、更新与关于、数据目录、诊断与日志；每条都有已注册的去处。
- 不注册 `invest_action`：二级页由核心页面栈承载,「我的」只负责导航。
- 窄屏单列、整行可点；`(pointer: coarse)` 下标题与状态 16px。
