# Changelog

## [Unreleased]

### Added

- 新插件 `dsh-invest-home`：投资 tab 的「首页」一级页面（`home`，`order: 0`）。
  - 第一行登录头像 / 搜索 / 消息；第二行可被下游注入的 tablist；下面是 tab 详情。
  - 左右滑动切换 tab（pointer 手势，端点有阻尼），点标签与方向键走同一个选择状态。
  - tablist 上下滚动时粘滞在顶部；头部内容与光晕按不同比例跟随并把淡出进度写进
    CSS 变量（视差），滚动不触发重渲染。
- tablist 席位 `dsh-invest-home.tabs`：下游插件注册 `{ id, order, label, component }`，
  首页自己渲染；条目形状见 `src/client/tab.ts` 的 `InvestHomeTabProps`。
- 登录协议服务 `ctx.investHome`：下游插件注册 `getSnapshot / subscribe / LoginPanel /
  signOut / refresh`，首页提供头像与账号面板外壳。
- 空态：没有 tab / 没有登录方式 / 登录不可用都有明确文案与下一步。
