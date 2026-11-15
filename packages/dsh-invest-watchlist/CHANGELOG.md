# Changelog

## [Unreleased]

### Changed (breaking)

- **自选页有了自定义导航卡片**：注册时提供 `nav.description`（卡片上的说明），
  用户可在核心的「自定义导航」弹窗里隐藏/排序它；偏好由核心的浏览器
  `localStorage`（`dsh-invest:nav:v1`）管理，本包不持有第二份。
- **自选不再是独立的右侧栏 tab**：改为核心投资 tab 里的一个一级页面，通过
  `ctx.invest.nav.register({ id: 'watchlist', ... })` 挂进左侧/底部导航组（宽屏在左、
  窄屏在底）。带 `nav` 能力的核心上，`/watchlist` 命令与快捷键仍会展开右栏并切到
  自选页；旧核心（没有 `nav`）上只剩工作台窗口这条入口。`WATCHLIST_TAB_ID` 常量随
  之删除，`WATCHLIST_NAV_ID = 'watchlist'` 取代它。
- 跟随核心改名:host 服务从 `ctx.investWatchlist` 变成 `ctx.investWatchlists`。
  只有跨包取这个服务的插件受影响;自选界面与四个工具的行为不变。
- **agent 面收进 `invest_action`**:不再注册 `watchlist_list/add/remove/move`
  四个独立工具,改为把 `watchlist.list/add/remove/move` 四条宿主动作注册进核心的
  `ctx.investActions`。工具清单里只剩唯一的 `invest_action`,能力靠 `list_actions`
  在运行期发现。动作名、参数与写入语义不变;直接按旧工具名调用会得到
  `action-unknown`。这需要提供 `ctx.investActions` 的核心版本;旧核心上四条动作
  不注册,自选界面本身不受影响。

## 0.1.0

- 首个版本:右侧栏自选 tab、`watchlist:table` 窗口、Grid Lite 主表。
