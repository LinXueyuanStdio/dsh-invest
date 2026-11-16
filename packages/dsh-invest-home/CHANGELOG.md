# Changelog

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
