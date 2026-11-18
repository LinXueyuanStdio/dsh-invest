# Changelog

## [0.2.0] - 2026-11-18

### Added

- **内建「发现」页**（0.2.0 的主功能）：masonry 卡片网格 + 卡片详情栈 + 自定义布局。
  首页自己注册 `discover` tab（priority `-1`），与旧版 viben 的同 id tab 同名、按
  席位规则遮蔽；viben 那条的删除仍待它自己的提交，本版不动它。
- **卡片两半契约**：host 用 `ctx.investHomeCards.register` 注册元数据（名字 / 跨度 /
  dataset / `target`），浏览器用 `dsh-invest-home.cards` 与
  `dsh-invest-home.card-details` 注册组件，按 `<plugin>:<local>` 对齐。可用性由宿主
  算（`no-provider` / `dataset-missing`），组件只画 body，五态视图 `HomeCardData`
  由核心 WS 推送。
- **首批三张真卡的位置**：热门股票 / 热门板块 / 涨停聚焦（东财 provider 提供）。
  目录共 10 个位置，其余 7 个是**契约与占位**：没装数据源时显示「待安装数据源 +
  装哪个插件」，数据源注册了但组件没跟上时显示「卡片组件未加载」（本版的「暗盘资金」
  属于后一类）。不假装有数据。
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

### 已知边界

- 本版只交付 3 张真卡；其余 7 个位置是契约与占位（含 1 张「组件未加载」）。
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
