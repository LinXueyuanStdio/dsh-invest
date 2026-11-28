# Changelog

## [Unreleased]

### Fixed

- **发现 tab 整页空白**：外壳不再把自己的 `renderSlot` 透传进发现面的 owner props。
  宿主把 owner props 排在 entry kit 之后，透传会顶掉发现面自己那一席的绑定（那里才
  声明了 `dsh-invest-home.cards`），卡片一渲染就抛 `slot ... not declared`，发现页只
  剩一个空面板。
- 卡片详情页的入口把外壳手里那份卡片视图一起带进页面参数：详情首帧不再因为自己
  那份布局快照未到而闪「暂无详情」；只带 `cardId` 的旧调用方在布局读取中显示
  「正在读取详情…」。

### Added

- **发现页 7×24 信息流的标题就是原文链接**：点了直接在新标签页打开，不再另挂一条
  「查看原文」；没有原文地址的快讯仍是纯文本。
- **卡片打开标的时可以带显示名**：`HomeCardProps.openInstrument(instrumentId, template?, name?)`；
  目录搜索的命中行、以及各 provider 的行点击都会把行里的名字一起带进详情。
- **发现页末尾的 7×24 信息流**：订阅 `eastmoney:flash`，首屏 20 条，哨兵进入一屏预取范围自动加 20 条，直到 100 条；只有外壳开启时渲染。
- **「今天炒什么」改由东财要闻头条提供**（`eastmoney:headlines`）；Viben 不再注册这张卡或它的 dataset。

- **发现页卡片快照缓存**：客户端收到新帧后批量写回宿主
  `$DSH_HOME/invest/home/card-cache.sqlite`（`PUT/GET /dsh-invest-home/cards/cache`），
  重新打开页面时先渲染上次那一帧并标「缓存」，WS 首帧到达后就地覆盖。缓存有单条
  256 KiB、整表 4 MiB、128 条与 7 天四个上限；坏库/坏行只降级成「没有缓存」。
- **卡片外框重做**：标题单行（说明收进 title 提示），右侧用状态章区分实时/缓存/读取中/离线；
  拖动把手换成六点抓握图标（hover/键盘才显形）。卡片内外边距、表头与行距一并收紧。

### Changed

- 卡片详情页 header 右上角画同一枚数据状态章（缓存 / 过期 / 读取中 / 离线）；详情 body 不再重复「行情可能已过期」。
- 热门股票的默认跨度从 2 改为 1：榜单只有 排名 / 名称 / 价格 / 涨跌幅 四列，
  跨两列会把名称列和中段拉出一段空白。
- 主力资金的默认跨度从 2 改为 1：卡片改成带表头的紧凑表格，单列宽度够用。
- 卡片表面改为单层材料 + 内高光，不再每张卡叠投影；数据状态章取代只靠颜色的小圆点。
- **发现页宽屏排版**：列数跟着容器宽度长（≥1280 四列、≥1960 六列、≥2680 八列；只加
  **偶数**列 —— 奇数列会让跨 2 列的大卡每行剩一个单列洞，`dense` 只好拿后面的小卡去补，
  顺序看起来就乱了）。4 列起启用 `grid-auto-flow: row dense` 填洞；槽间距 12px
  （≥1280 起 16px）由同一个变量给出列间距与卡底留白。末尾「自定义首页」与全禁用空态在
  宽容器里收窄到 560px 居中；末尾的 7×24 信息流 ≥900px 起按 2 列排（≥1500 三列、≥2200 四列）。

## [0.2.0] - 2026-11-18

### Added

- **内建「发现」页**（0.2.0 的主功能）：masonry 卡片网格 + 卡片详情栈 + 自定义布局。
  首页自己注册 `discover` tab（priority `-1`）；viben 包里同名的那条已在本批删除，
  本版起发现页只有这一份实现（viben 只保留关注 / 推荐 / 热榜三个 tab）。
- **卡片两半契约**：host 用 `ctx.investHomeCards.register` 注册元数据（名字 / 跨度 /
  dataset / `target`），浏览器用 `dsh-invest-home.cards` 与
  `dsh-invest-home.card-details` 注册组件，按 `<plugin>:<local>` 对齐。可用性由宿主
  算（`no-provider` / `dataset-missing`），组件只画 body，五态视图 `HomeCardData`
  由核心 WS 推送。
- **10 张真卡、0 个占位**：Viben 的今天炒什么；东财的热门股票 / 热门板块 / 涨停聚焦 /
  暗盘资金 / 并购重组 / 财经日历（+ 静态入口数据中心）；腾讯的成交趋势与全球机会
  （后者数据来自新浪 `sina:global`）。每张都有宿主元数据、客户端组件、五态与
  （除数据中心外）自己的详情。没有数据源插件时仍画「待安装数据源 + 装哪个插件」，
  数据源注册了但组件没跟上时画「卡片组件未加载」—— 那是降级路径，不是本版留的空位。
- **布局持久化与并发**：`$DSH_HOME/invest/home/home.sqlite` 存 `{ id, enabled, span }`
  行；写入带 `baseRevision` 的 CAS（409 保留草稿），页面读布局只走控制 dataset
  `dsh-invest-home:layout`（WS，无地板/读缓存），写只有 `PUT /dsh-invest-home/layout`
  与 `POST /dsh-invest-home/reset`；`GET /layout`、`/health` 只给诊断。
- **自定义首页弹窗**：顺序 / 启停 / 单双列 / 恢复默认。保存发完整 order + 用户真改
  过的 per-card 补丁 + 保存那一刻的 revision；布局读不到时整份只读。
- **发现面替换与逃生口**：默认面 priority `1000`，下游更低 priority 可整页替换；
  `?dsh-invest-home=default` 是只活本次页面的逃生口。默认面抛错时回退到带可断言
  文案的占位，不把整页带走。
- **搜索改成跨来源的模态浮层**：默认来源是核心的目录索引，250ms 防抖、新查询 abort
  旧查询、不轮询；下游可用更小的 `order` 整条替换。状态 idle / loading / ready /
  empty / error / warming / unavailable 各有文案。首页对内建发现面的数据一律走
  `ctx.invest.data`（只有 subscribe / refresh / peek / status，没有 read）。
- 服务面 `ctx.investHome` 新增 `features`（`cards` / `cardDetails` / `surfaces` /
  `search` / `layout`）、`subscribeLayout` / `saveLayout` / `registerSearch`；旧
  `registerAccount` / `setDefaultTab` 不变。
- 对外类型产物：`scripts/build-types.mjs` 从 `src/index.ts` 与 `src/client/service.ts`
  emit `.d.ts` 到 `lib/`，`exports["."].types` / `exports["./client/service"].types`
  指过去，`files` 收 `lib/**/*.d.ts`。下游不再需要把首页源码目录当类型 ABI。

### Changed

- **搜索不再过滤当前 tab**：点击头部搜索打开模态浮层，输入即跨全部来源查一次；
  `Cancel` / `Esc` / 关闭键退出。切 tab 不再保留搜索词（浮层不属于某个 tab）。
- 发现页的滚动/焦点行为：push 详情时记录滚动位置，pop 后写回并把焦点还给打开它的
  卡片标题；`Esc` 只关栈顶，在别的 tab 里不监听。
- masonry 在窄容器里压成一列；卡片的 hover 与触控目标按容器查询与 `(hover: hover)`
  分开。
- **卡片的旧值阈值按 dataset 的有效刷新间隔推导**（3×，地板 15s）：`HomeCardView`
  带上核心已取过地板的 `minIntervalMs`，`useCardData` 据它推导 `stale` 阈值。60s
  轮询的日历 / 并购重组 / 今天炒什么 / 成交趋势不再在 15s 就被标成过期（此前每分钟
  有 45 秒把刚取到的数据说成旧的），新浪 10s 卡按 30s。

### 已知边界

- 卡片数据的「上/下/炸板」市场统计与板块排序不在首批载荷里（由东财 dataset 后续补，
  见其 CHANGELOG），首页不画没有的字段。

## [0.1.0] - 2026-11-16

### Added

- 新插件 `dsh-invest-home`：投资 tab 的「首页」一级页面（`home`，`order: 0`）。
  - 第一行登录头像 / 搜索 / 消息；第二行可被下游注入的 tablist；下面是 tab 详情。
  - 左右滑动切换 tab（pointer 手势，端点有阻尼），点标签与方向键走同一个选择状态。
  - tablist 上下滚动时粘滞在顶部；头部内容与光晕按不同比例跟随并把淡出进度写进
    CSS 变量（视差），滚动不触发重渲染。
- tablist 席位 `dsh-invest-home.tabs`：下游插件注册 `{ id, order, label, component }`，
  首页自己渲染；条目形状见 `src/client/tab.ts` 的 `InvestHomeTabProps`。
- 登录协议服务 `ctx.investHome`：下游插件注册 `getSnapshot / subscribe / AuthPanel /
  signOut / refresh`（AuthPanel 同时负责登录与注册），首页提供头像与账号面板外壳。
- 空态：没有 tab / 没有登录方式 / 登录不可用都有明确文案与下一步。

### Changed

- **布局修正(按 UI 评审)**：头图改 `border-box`(82→62px)；宽容器四个 tab 均分并
  对齐内容轴；tab/链接改用业务蓝与 `label-secondary`(亮色对比度 ≥4.5:1)；sticky 条
  改为不透明 + 可见分隔线；空态统一 radius 10、字重 500；去掉装饰用的语义红。
- **滑动改成一条可预览相邻页的 track**：视口用 `overflow: clip`（不是 hidden，避免
  浏览器把视口横向滚走后与 tab 条错位），翻页变量控制位移，非当前页 `aria-hidden` +
  `inert`。
- **搜索/消息移出文档流**：搜索原地替换导航行（Cancel / Esc 关闭），消息改成宿主
  `Modal`；删掉 `search.hint` / `messages.emptyHint`。
- **默认 tab 协议**：`ctx.investHome.setDefaultTab(id)`；Viben 提名「发现」。
- **tab 契约新增 `onSignIn`**：未登录的关注流可以就地给登录按钮。
- **账号面板改成宿主 `Modal` 弹窗**：portal 到 `body`、遮罩、只关最上层的 Esc、焦点
  归还都交给 `@deepseek-ai/dsh-client-ui-primitives`；首页只保留账号状态与认证面板
  内容，不再手画一层固定定位的卡片。协议里的 `LoginPanel` 改名 `AuthPanel`（登录与
  注册都由提供方渲染）。
