# 04 · 窗口管理器

> 窗口管理器承载浮窗（可拖动、缩放、最小化）以及后续建立在 dsh-invest 上的浮动面板。
> 今天的第一等容器是**一级页面**（见 [24](./24-page-stack.md)），窗口层只负责浮窗。
>
> **现状（2026-12-02 核对）—— 本篇只写代码里存在的东西：**
>
> | 部分 | 现状 | 代码 |
> |---|---|---|
> | 浮窗层：拖动 / 八把手缩放 / 级联 / 最小化收标题栏 / abort / 每帧批处理 | **已实现** | [`window-layer.tsx`](../../packages/dsh-invest/src/client/invest/window-layer.tsx)、[`geometry.ts`](../../packages/dsh-invest/src/client/invest/geometry.ts)、[`frame-batch.ts`](../../packages/dsh-invest/src/client/frame-batch.ts) |
> | 窗口模型与作用域分片 | **已实现**：服务按 `scopeKey` 分片，**只渲染 `global` 一套浮窗**（`WindowLayer` 只挂在 `shell.overlay` 并传 `globalScope()`） | [`service.ts`](../../packages/dsh-invest/src/client/invest/service.ts)、[`scope.ts`](../../packages/dsh-invest/src/client/invest/scope.ts)、[`client/index.ts`](../../packages/dsh-invest/src/client/index.ts) |
> | 外壳 | **已实现**：一级导航浮层（宽档左侧竖排、指针到左缘才滑出，窄档底部横排）+ 页面正文 | [`invest-nav.tsx`](../../packages/dsh-invest/src/client/components/invest-nav.tsx)、[`invest-tab.tsx`](../../packages/dsh-invest/src/client/components/invest-tab.tsx) |
> | 端口 / 席位 | **已实现**：右侧栏 tab、左栏 `main` + `sidebar.panellist`、帧级 `shell.overlay` 三席 | [`client/index.ts`](../../packages/dsh-invest/src/client/index.ts) |
> | 通知面 | **已实现**：插件自有 store + React 宿主，表面走宿主 Toast 的令牌，右下角、最多 3 条 | [`notifications.ts`](../../packages/dsh-invest/src/client/notifications.ts)、[`toast-host.tsx`](../../packages/dsh-invest/src/client/components/toast-host.tsx) |
> | 布局落盘（窗口列表 / 几何 / 页面栈） | **未实现**：只在内存里，reload 归零；浏览器里已有的是查看偏好，见 [13](./13-layout-state.md) | [`service.ts`](../../packages/dsh-invest/src/client/invest/service.ts)、[`pages.ts`](../../packages/dsh-invest/src/client/invest/pages.ts) |
> | 画布（窗口类型） | **未实现**：`WindowHome` 里的 `'canvas'` 没有代码读它；页面形态的画布是独立插件 `dsh-invest-canvas` | [`types.ts`](../../packages/dsh-invest/src/client/invest/types.ts)、[`dsh-invest-canvas`](../../packages/dsh-invest-canvas) |
>
> 壳只有 `sidebarRightTabs`（右侧栏 tab）与 `main` + `sidebar.panellist`（左栏全局面板）
> 两席；betterSidebar 已经不在用（`src/` 无引用）。

## 0.5 · 外壳结构：实际实现

### 实际实现（2026-12-02）：一级导航 + 页面正文

```
右侧栏 tab 正文 / 左栏 main 全局面板（同一个 InvestTab，seat 不同）
└─ InvestApp
   ├─ 当前一级页面      chart / strategy / home / market / watchlist / asset …
   │  └─ PageStackView 整页覆盖（活动席位：tab 或 main，详见 24；打开时导航条让位）
   └─ InvestNav        浮层：宽档左侧竖排（指针到左缘才滑出，平时自动收起）/ 窄档
                        底部横排（按容器宽度切换，不 remount，也不占页面布局；
                        页面读 --dsh-invest-nav-inset-* 自己让位）
─────────────────────────────────────────────────────────────
shell.overlay（帧级，三个并列席位）
├─ dsh-invest.windows            窗口层（全局浮窗）
├─ dsh-invest.instrument-detail  标的详情浮层（z-index 30）
└─ dsh-invest.toasts             插件级通知（自有 store，表面同宿主 Toast）
```

- **没有**工作区下拉、**没有**外壳级搜索框、**没有**外壳级 tab 列表与「+」：
  `InvestApp` 只画 `InvestNav` + 当前页面（`components/invest-nav.tsx` 的 `InvestApp`）。
- 工作区不是一个可选控件，而是**从会话推导**的上下文：tab 正文从 `useSessions` 取
  `cwd`（`components/invest-tab.tsx` 的 `sessionWorkspace`），全局面板借
  `shell.lastScreenSession()`（`client/index.ts` 的 `panelSession`）。
- 搜索属于各页面自己的入口（首页的搜索浮层、标的详情的搜索），不是外壳的一部分。
- 设置是页面里的对话框（例如交易工作区 header 的 `SettingsDialog`），不是外壳右上角按钮。
- **右侧栏 tab 只有一个**：`TAB_ID = 'dsh-invest'`（`constants.ts`）。图表的多 tab 是
  **图表页内部**的 `components/charts-tab-strip.tsx`，不是外壳的 tab 容器。
- 两个席位是**同一个组件** `InvestTab` 的两个实例：`sidebar.right.pane.tab`
  （会话作用域，有 `sessionId`）与 `main`（root 作用域，`surface='panel'`）；
  左栏另外配一个 `sidebar.panellist` 入口。

### 三条外壳结论的现状

1. **第一等容器是一级页面**：`ctx.invest.nav` 注册项 + `ctx.invest.pages` 页面栈；
   `registerWindowType` 只服务浮窗（见 §1）。
2. **没有按工作区的 tab 列表**：工作区今天是请求上下文 + 作用域键（§2.3）——
   `sessionId → cwd → 请求头 / 自选文档`；窗口状态按 `scopeKey` 分片，但只渲染 `global`。
3. **`global` 是真实作用域**：`scope.ts` 的 `globalScope()` 与 `INVEST_FEATURES` 的
   `scopeGlobal` 都在；它今天只承载跨工作区的浮窗作用域，聚合页与聚合数据没有实现。

### 未定

- 会话 / 工作区作用域的浮窗还没有承载面（只渲染 `global`），"浮窗跨不跨 tab"
  等承载面落地后再定。今天不存在这个问题。

## 0.6 · 工作区怎么拿、外壳挂哪里（取证）

### 1. 客户端直接能拿到工作区列表

| 拿到什么 | 从哪拿 | 证据 |
|---|---|---|
| 工作区列表 + 命令面 | `ctx.workspaces` | `deepseek-harness/packages/api/workspace-controller/src/client/service.ts:47`、`:117-128` |
| 快照形状 | `WorkspaceSnapshot.items: WorkspaceView[]` | `…/client/model.ts:31-41`；字段见 `…/src/types.ts:17-30` |
| 任何席位都能用的钩子 | `useWorkspaces` | `client/ui-workspace/src/client/index.ts:121`、`:67-77` |

实现没有去扫 `workspace.sessionIds`，而是直接读会话的 `cwd`：tab 正文用
`useSessions` 的 `byId[sessionId].cwd`，全局面板用 `shell.lastScreenSession()`。
`cwd` 就是工作区的 `path`，所以"当前工作区"是一个绝对路径字符串，不是 workspaceId。

### 2. 外壳挂在会话作用域的席位上

| 席位 | scope | props 里有 `sessionId` 吗 |
|---|---|---|
| `shell.overlay` | `root` | 没有（`client/ui-layout/src/client/index.ts:105`） |
| `main` | `root` | 没有（同文件 `:73`） |
| `sidebar.panellist` | `root` | 没有（`client/ui-sidebar/src/client/contract/slots.ts:35`） |
| **`sidebar.right.pane.tab`** | **`session`** | 有（`client/ui-sidebar-right/src/client/contract/slots.ts:59-64`） |

工作区要从 `sessionId` 推出 `cwd`，所以外壳挂在这两席上；窗口层留在 root 的
`shell.overlay`，只画 `global` 浮窗，不显示工作区。

### 3. 宿主路由：精确路由，不是前缀挂载

宿主侧只能注册精确路由，且 `path` 必须在 `/api/` 下；`assertFetchRoute` 校验失败
与重复 path 都会抛（`client/connection/src/rpc-host.ts:326-337`、`:176-180`）。
三道栅栏 + cookie 认证由 `/api` 前缀统一施加（`connection/src/index.ts:142-159`、
`api-request-trust.ts:120-150`）。浏览器侧必须用文档相对 URL。

## 0 · 前车：better-sidebar 为什么删掉浮窗

它曾经有一版自由窗口（v0.16.0 引入 → v0.19.0 删除）。删掉的原因写在它的
`docs/external-plugin-guide.md` §11：

> 右列交给 DSH 原生右侧栏后，插件只剩底部工作台，浮窗既没有语义归属也没有可用手势
> （拖出目标区域现在是原生栏的属地）。

浮窗依赖的"主会话区 = 插件的拖放属地"这个前提被宿主收回了。这一条决定了我们的窗口层
只在自己的浮层席位里活动，不碰宿主列。

<a id="d-10"></a>
### 0.1 四条禁令

| 禁令 | 依据 |
|---|---|
| 不要把宿主的列当作自己的拖放属地 | guide §11；宿主已经收回过一次右列 |
| 不要对宿主 DOM 做结构性改写 | 只测宿主 + 写 CSS 变量 / 属性 |
| 不要把每帧几何放进 React state | `ref` + 直写 DOM + `createFrameBatcher` + 松手提交 |
| 不要指望 `position: fixed` 在宿主里安分 | 会被 transform / `container-type` / `-webkit-app-region` 影响 |

<a id="d-09"></a>
## 1 · 承载面与层叠

DSH 为插件留下三个正当位置；三个席位都在用。

| 面 | 宿主槽位 | 承载什么 | 现状 |
|---|---|---|---|
| **浮层窗口** | `shell.overlay` | 可拖动 / 缩放 / 置顶的浮窗；帧级、不占列 | `WINDOW_LAYER_ID = 'dsh-invest.windows'`，只画 `globalScope()` 的窗口 |
| **整页面板** | `main`（keyed）+ `sidebar.panellist` | 左栏全局面板（同一个 `InvestTab`，`surface='panel'`） | `PANEL_ID` |
| **工作台 tab** | `sidebarRightTabs` | 右侧栏 tab | `TAB_ID = 'dsh-invest'` |

`shell.overlay` 是共享的：每个插件用自己的 entry id 加席。我们的三个 id 是
`dsh-invest.windows`、`dsh-invest.instrument-detail`、`dsh-invest.toasts`。

**实际层叠**：

| 元素 | position | z-index | 约束 |
|---|---|---|---|
| 宿主 `.overlayLayer` | `absolute; inset: 0` | 20 | `pointer-events: none`；直接子元素 `auto` |
| `dsh-invest.windows` | `absolute; inset: 0` | 不设置 | 浮窗顺序由 `snapshot.windows` 数组序（= DOM 顺序）决定；逐窗口的 `z` 只进快照与诊断 |
| `dsh-invest.instrument-detail` | `absolute; inset: 0` | 30 | 详情浮层 |
| `dsh-invest.toasts` | 席位根 `static`；通知区 `fixed` | 1100 | 右下角；表面与宿主 Toast 同令牌；卡片不接管指针，只有关闭按钮接管 |

窗口层不分配 z-index 的理由写在 `styles.ts` 的 `.dsh-invest-window-layer` 注释里：
逐窗口分配会在第 10 个窗口开始循环出错。不用 `!important` 抢 z-index。

## 2 · 窗口模型

`invest/types.ts` 的 `InvestWindow`：

```ts
interface InvestWindow {
  id: string;                                  // `win:<n>`，每个 scope 自己数
  typeId: string;                              // 注册的 WindowTypeDescriptor.id
  title: string;                               // 可被实例改写
  geometry: WindowGeometry;                    // 帧坐标，见 §2.1
  state: 'normal' | 'minimized' | 'maximized';
  home: 'float' | 'dock-left' | 'dock-right' | 'dock-bottom' | 'canvas'; // 默认落点意向
  z: number;                                   // 层内序号（只进快照/诊断）
  meta: unknown;                               // 实例私有状态
  link: boolean;                               // 是否跟随活动标的（§2.4）
  instrumentId: InstrumentId | null;           // 自己绑的标的；null = 跟随
  visible: boolean;                            // `state !== 'minimized'`
}
```

代码里没有 `dock` 槽位、`state === 'docked'`、`pinned` 或窗口自带的 `scopeKey`；
`WindowCaps`（`minW` / `minH` / `resizable` / `closable` / `pinnable`）只有声明，
`window-layer.tsx` 不读它，关闭按钮对所有窗口都画。

### 2.1 坐标系：帧坐标

`shell.overlay` 铺满 `.frame`（`position: relative`），窗口几何用**应用帧坐标**，
不是视口坐标；窗口缩放时几何不漂移。

- 帧尺寸由窗口层自己的 `clientWidth/Height` 量（`useMeasuredFrame` + `ResizeObserver`，
  量到 0 就不夹）。
- `clampToFrame` 至少留 `KEEP_ON_SCREEN = 48px` 可达；最小尺寸
  `WINDOW_MIN = { w: 240, h: 160 }`；连续开窗按 `CASCADE = { x: 28, y: 24 }`、
  `CASCADE_STEPS = 6` 循环。
- 八把手缩放 `resizeWindow` 碰最小尺寸时保对侧不动。
- 几何只在内存里，reload 归零（§5）。

### 2.2 三个 `state` 的现状

- `normal`：按 `geometry` 画。
- `minimized`：`visible=false`，收成一条标题栏（`.dsh-invest-window-collapsed`），
  内容不渲染；没有任务栏（§8）。
- `maximized`：只有取值；没有 UI 或代码写它，渲染仍按 `geometry`（§8）。
- `home` 的 `dock-*` / `canvas` 只是描述符上的默认落点意向，没有代码读它；
  浮窗不会吸附到宿主列。

### 2.3 作用域（scope）

`InvestScopeKind` 有三种（`global | workspace | session`，`scope.ts`），
`scopeKey()` 生成对应键，服务按 `Map<string, ScopeState>` 分片。

| 作用域 | 语义 | 今天 |
|---|---|---|
| `global` | 跨工作区的聚合视图 | 唯一有承载面的作用域 |
| `workspace:<id>` | 一个工作区（数据源、自选、持仓、dashboard） | 服务可寻址，无承载面 |
| `session:<id>` | 绑在单次会话上的临时视图 | 服务可寻址，无生产消费者 |

渲染面只挂了一套：`client/index.ts` 只创建一个 `WindowLayer` 并传 `globalScope()`。
`sessionId` 用来解析工作区（`sessionId → cwd → 请求头 / 自选文档`），不是布局边界。

### 2.4 联动位

每个 scope 一个 `activeInstrumentId`，每个窗口一个 `link` 开关；
`displayedInstrument(win, active)` 的规则是 `link ? active : own ?? active`
（`service.ts`）。默认 `link: true`，`updateWindow` 可以改。

| 件 | 代码 | 状态 |
|---|---|---|
| 派生"这个窗口显示哪个标的" | `displayedInstrument` | 已实现，有单测 |
| 每窗口 `link` 开关 | `InvestWindow.link` | 已实现（只有 API，没有开关 UI） |
| 每个 scope 一份活动标的 | `ScopeState.activeInstrumentId` | 已实现（只渲染 `global` 一套浮窗） |
| 标题栏的标的徽标 + 联动开关 | — | 未实现：标题栏只有标题文本与关闭按钮 |
| `instrumentAware` 白名单 | `types.ts` 声明，watchlist/asset 传 `false` | 核心不读它 |
| 每窗口独立错误边界 | `window-layer.tsx` 的 `InvestErrorBoundary` | 已实现 |

## 3 · 状态与渲染

### 3.1 单一权威：`service.ts` 的 `ScopeState`

窗口状态在 `service.ts` 的 `scopes: Map<scopeKey, ScopeState>`：

```ts
interface ScopeState {
  activeInstrumentId: InstrumentId | null;
  windows: readonly InvestWindow[];  // 数组序 = 层叠序（末位最上）
  snapshot: WorkbenchSnapshot;
  nextId: number;
  nextZ: number;
}
```

对外只给 `subscribe` / `getSnapshot`，React 侧走 `useSyncExternalStore`；
变更通过 `commit()` 通知，listener 逐个隔离；无变化的路径在入口提前 return。

### 3.2 渲染结构

```
<WindowLayer>                          ← shell.overlay 的席位 dsh-invest.windows
  └ <WindowFrame> × N                  ← 数组序 = DOM 顺序 = 层叠顺序（不写 z-index）
       ├ <title> 标题文本 + 关闭按钮
       ├ <body>  descriptor.component（InvestErrorBoundary 包住；未注册时画 orphan 文案）
       └ 8 个 .dsh-invest-window-handle
```

没有 portal：窗口就渲染在 `shell.overlay` 给的那一席里（该层是 `absolute; inset:0`）。
窗口根是 `display:flex; flex-direction:column`，body `flex:1` + `min-height:0`——
宿主的中间层常常是"有确定高度的块级滚动容器"，只靠外层 flex 撑的根会塌成内容高度。

## 4 · 交互：几何的唯一正确写法

`window-layer.tsx` 已落地的模式：

```
pointerdown  → 记起点，进入 dragging（只改 ref；不用 setPointerCapture）
pointermove  → createFrameBatcher：每帧最多写一次 DOM style（不走 React）
pointerup    → batcher.flush()，再一次性 updateWindow 提交进 store
pointercancel / lostpointercapture → abort：batcher.cancel()，视觉恢复到按下时的几何
```

三条硬规矩：

1. **拖拽期间不 setState。** 右栏开合动画每帧改列宽，`setState` 会每帧重渲染所有
   挂载的窗口——better-sidebar #315 的可见抖动。
2. **abort 路径不能省。** `pointercancel` / `lostpointercapture` 不处理会让 dragging
   状态永久卡住。现状取较保守的一条：`batcher.cancel()` + 恢复按下时的已提交几何。
3. **拖动用 window 级 pointer listener**，不要在容器上 capture——它会重定向派生的
   click 并杀死内部按钮。

窗口的关闭方式只有关闭按钮；刻意不做 outside-click / blur / anchor 观察（窗口里有
表单和画布，误关的代价高于多点一下）。Esc 关窗没有实现：`window-layer.tsx` 不监听
键盘；Esc 在页面栈里是退栈（`pages/page-stack-view.tsx`）。

## 5 · 持久化：窗口与页面都没有落盘

- 窗口列表、几何、最小化状态在 `service.ts` 的 `ScopeState` 内存里，reload 归零。
- 页面栈（`ctx.invest.pages`）同样只在内存里，reload 归零。
- 浏览器里已经落盘的是**查看偏好**：一级导航（`dsh-invest:nav:v1`）、上次路径
  （`dsh-invest:path:v1:<agent session>`）、dataset 快照（`dsh-invest:dataset:v1:*`，24h TTL / 120 键 /
  256KB 单值），以及子插件自己的键。完整列表见 [13](./13-layout-state.md)。
- 图表页的 tab 与文档由工作区文件承载（`.dsh/invest/charts/index.json`、
  `chart.json`），不是浏览器布局状态；`index.json` 里的 tablist（开哪些、当前哪个）
  按 agent session 分桶，图库本身仍按工作区共享。
- 没有 layout store、没有 `dsh-invest:layout:v1` 键、没有去抖 / 迁移 / 逃生口。

## 6 · 画布

窗口层的 `WindowHome` 保留 `'canvas'` 取值，没有代码读它；窗口类型画布与图层注册表
没有实现。页面形态的画布由独立插件 `dsh-invest-canvas` 提供，走 `ctx.invest.pages`。

## 7 · 不做

| 不做 | 为什么 |
|---|---|
| 多显示器 / 跨浏览器窗口 | 一个 document 只有一份 `shell.overlay` 与一份客户端 store；第二个浏览器窗口就是第二份，两边不同步。明确列为非目标 |
| 改写宿主 DOM / 占宿主列 | §0.1 禁令 1、2；宿主已经收回过一次右列 |
| 拖到宿主列上停靠 | 同上；"拖出目标区域"是宿主的属地 |
| 无上限的窗口数 / 磁吸网格对齐 | 先把有限窗口做扎实；现状没有窗口数上限，也没有虚拟化 |
| 用 `!important` 抢宿主 z-index | §1 的实际层叠：窗口层不分配，详情浮层 30、通知区 1100 |
| 把窗口几何塞进 `tab.meta` | `tab.meta` 无大小限制、无版本、无 schema；现状几何在窗口对象自己的 `geometry` 字段里（不落盘） |

## 8 · 未做与已定（2026-12-02）

| # | 项 | 现状 / 结论 | 证据 |
|---|---|---|---|
| 1 | <a id="u-09"></a>窗口层的 z 预算（10–19） | **已按另一种方式解决**：窗口层不设 z-index，层叠由 `snapshot.windows` 数组序决定；同一 `shell.overlay` 里详情浮层 `z-index:30`、通知区 `z-index:1100`。"10–19 预算"作废 | `window-layer.tsx`、`styles.ts` |
| 2 | 几何落盘 | **未实现**（§5）。内存态是像素 + 渲染期 clamp | `geometry.ts`、`service.ts` |
| 3 | `maximized` | **未实现**：有取值，没有 UI / 代码写它，渲染不区分 | `types.ts`、`window-layer.tsx` |
| 4 | <a id="u-08"></a>任务栏 | **未实现**：最小化 = 收成标题栏（`height:auto`），仍留在帧内可再点开；没有任务栏 | `window-layer.tsx`、`styles.ts` 的 `.dsh-invest-window-collapsed` |
| 5 | 联动位默认值 | **已定并实现**：`link` 默认 `true`；"钉死"是显式操作 | `service.ts` |
