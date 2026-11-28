# Changelog

## [Unreleased]

- **图表侧栏里的自选面板：header 只留标题与面板按钮**：分组 tablist、搜索/筛选/列等
  工具栏移回 header 下方的正文顶部，不再挤进 Vela 的 header 槽；面板高度与其它侧栏
  面板统一成 36px（触屏 44px）。
- **资产类别 tab 下推到宿主**：切到「股票/加密货币/…」时按该 tab 的源子集重新
  分页查询，不再只在已加载的几百行里筛；每个 tab 各自有独立的渲染窗口、预加载与
  「已加载全部」。索引预热期间只合并新行（不重建列表、不清选择）。
- **索引失败可重试**：宿主回报的 `warming.failures` 会在弹窗里列出失败的源数与
  前几个 id，并提供就地重试。
- **加标的弹窗分页**：浏览列表改成按 base 稳定排序的 offset 分页（宿主
  `/catalog/search` 新增 `offset`，空查询不再每个源只取 5 行）；首屏渲染 40 行，
  滚到底自动追加并预取下一页，末尾给「已加载全部」。主源预热完自动补长尾源，
  预热结束自动刷新已加载的页 —— 不必关掉重开，也不会再只看到前 20 个源。
- **列宽自适应 / 窄屏**:表格在可用宽度不足时按优先级保留名称、最新价、涨跌、
  分时与状态,成交额/换手等让位;非名称列压到最小宽度,差额仍由名称列吸收。
  用户勾选不改,拉宽面板列就回来。
- **分组 tablist / 管理页 / 分享**：顶部下拉改成一行分组 tablist（末尾是管理齿轮与
  「+」新建菜单），搜索/筛选/列等原来的工具栏独立为第二行；分组管理支持按浏览天数
  自动排序、手动上移/下移、颜色、60 词内描述与删除。管理列表显示动态分组标签、
  今日涨跌、浏览天数；分享支持复制 Markdown 与 canvas 长图浮层（可直接下载）。
- **分组日级浏览计数**：选中分组时把 `views[YYYY-MM-DD]` +1 写进 `watchlist.json`
  的 group，管理页按浏览天数排序。字段仍属于自选文档，不引入第二份本地存储。
- **行里不再画资产图标/provider**：首列只留名称/代码（第二行是完整代码），provider
  不再出现在行内；首列宽度由表格的伸缩列吸收剩余宽度，最小宽度降到 80px。

- 诊断改走宿主的 `ctx.logger`（缺席时 console 后备）；宿主观测层能收到本包的
  warn/error 并落进 `$DSH_HOME/invest/logs/`。

## [0.2.0] - 2026-11-16

### Added

- **添加标的弹窗改为渐进 + 索引搜索**：首屏按数据源 `order` 只加载前 20 个主源，
  其余长尾源在输入完整代码时再补；每个源返回就显示，不再等最慢的源。宿主提供
  `/dsh-invest/catalog/*` 时改走 SQLite 目录索引（一次搜索），索引预热期间轮询进度
  并逐批刷新结果；旧宿主/索引不可用时自动退回逐源 `/symbols`。客户端对源目录和
  搜索结果各有一份会话缓存（10 分钟 / 30 秒），关掉弹窗再打开可立即显示。

- **主从布局：自选列表 + 标的详情**：宽面（工作台窗口或全屏侧栏）默认右侧常驻详情，
  中间分隔条可拖动并用 `localStorage` 记忆比例；窄面点一行开整页详情，顶部返回回到
  列表。详情页由核心的 `ctx.invest.instrumentDetail` 提供，主表只负责选择与落点；
  没有这个能力的旧核心仍退回原来的底部详情。
- **加入自选时记下来源与市场**：添加弹层把目录行的 `provider`（数据源 id）与
  `market`（规范市场键）随 membership 一起写进 `watchlist.json`，宿主行情读取优先
  使用它们，不再在多市场 venue 上从 ticker 猜市场。目录按数据源声明的 `order`
  排序，用户输入完整 ticker（如 `BTCUSDT`）时精确命中的条目优先 —— 同一 base 同时
  出现在多个源时，`BTCUSDT` 会落到 Binance 而不是 Coinbase 的 `BTC/USDT`。
  `watchlist.list` 会带出这两个字段，`watchlist.add` 接受它们。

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
