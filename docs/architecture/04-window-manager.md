# 04 · 窗口管理器

> 核心 UI 就是这一层。它承载金融画布、画板、dashboard 以及后续一切建立在
> dsh-invest 上的可视插件。
>
> **这一篇的结论有一半来自反面证据**：生态里最接近"窗口管理器"的插件
> （[`references/DSH-better-sidebar`](../../references/DSH-better-sidebar)）
> 恰好**主动删掉了**它的浮动窗口，并把原因写了下来。不读那段历史就一定会重犯。

## 0.5 · 外壳结构：投资页是一个**自带外壳的应用**（2026-10 修正）

先前我把投资页写成"宿主右侧栏里的一块面板 + 一组浮窗"。**这是错的**。你给的形状是一个
**三行外壳**，它就是投资这件事的工作台（类似一个迷你 IDE）：

```
┌────────────────────────────────────────────────────────────────────┐
│ ①  [工作区 ▾]                    搜索框                    [设置]  │
├────────────────────────────────────────────────────────────────────┤
│ ②  [ 自选 ] [ 600519 ] [ 复盘? ] [ + ]                             │
├────────────────────────────────────────────────────────────────────┤
│ ③                                                                  │
│                        当前 tab 的内容                              │
│                                                                     │
└────────────────────────────────────────────────────────────────────┘
```

| 行 | 内容 | 参照 |
|---|---|---|
| ① | 居左**工作区下拉框**（工作区列表 + **全部工作区**，两类项在同一个下拉列表里，Vercel 的 All projects 那种）；居中搜索框；居右设置按钮（**弹窗**，照 dsh-git 的 preferences dialog） | — |
| ② | **横向 tab 列表** + 一个「+」开新 tab | better-sidebar 的 tab 管理 |
| ③ | 当前 tab 的内容，与②联动 | better-sidebar |

### 三条由此确定的结构性结论

**1. 第一等的容器是 tab，不是浮窗。**
先前我把"窗口"当成第一等概念。实际的第一等概念是 **tab**：一个 tab = 一块内容 = 一个
注册类型的实例。这恰好就是我搭的那张**类型注册表**（`registerWindowType`）的用法，
只是它的产品形态是 tab 而不是浮窗。

**2. tab 列表状态是「按工作区」的——这是本页最核心的一份状态。**
> 不同的工作区对应不同的 tab list 状态，左上角切换不同的工作区则第二行的 tab 列表相应地改变。

所以 `工作区 → tab 列表` 是一张**一对一的表**，而且它必须落盘（否则"我上次在这个项目里
开了哪些 tab"每次都丢）。这条同时说明**布局属于工作区**（见 §2.3）。

**3. 「全部工作区」不是"没有工作区"，而是一个**聚合**视图。**
它是**统计意义**上的 tab 状态：它有自己的 tab 列表，看的是跨工作区的汇总
（全市场筛选、所有自选合并、组合总览）。所以它**不是** `scope = null`，
而是一个**真实存在的**作用域取值，见 §2.3。

### 还没定的（见 §8）

- ~~tab 与浮窗的关系~~ —— **已裁定**（见 §2.6）：pane 与浮窗是同一个 tab 的两种容器，
  可以在两者之间搬。
- **浮窗跨不跨 tab**：如果 tab 内才有浮窗，那么"这个浮窗属于哪个 tab"要进模型。


## 0.6 · 取证结论：工作区怎么拿、外壳挂哪里（2026-10，全部带证据）

### 1. 客户端**直接**能拿到工作区列表 —— 不需要我们造路由

| 拿到什么 | 从哪拿 | 证据 |
|---|---|---|
| 工作区列表 + 命令面 | 客户端服务 **`ctx.workspaces`** | `deepseek-harness/packages/api/workspace-controller/src/client/service.ts:47`（`IWorkspaces`）、`:117-128`（服务名 `'workspaces'`） |
| 快照形状 | `WorkspaceSnapshot.items: WorkspaceView[]` | `…/client/model.ts:31-41`；每项字段见 `…/src/types.ts:17-30`（**`workspaceId` / `path` / `title` / `sessionIds` / `createdAt` / `updatedAt`**） |
| **任何席位**都能用的钩子 | `useWorkspaces` | `client/ui-workspace/src/client/index.ts:121`（`ctx.slots.provideRoot({ hooks: { workspaces: workspaces.list } })`）+ `:67-77`（声明进 `GlobalStandardProps`） |

⇒ **一个数据源都不缺**。这条同时说明：给"工作区"造一条我们自己的路由是**多余的**。

### 2. 「当前工作区」**没有 API**，必须自己算

- `SessionHeader` 里**没有 `workspaceId`**，只有 `cwd`（`core/session/src/types.ts:94-131`）。
- `WorkspaceRegistry` 的公开面**没有** sessionId 反查（只有 `get` / `list` / `resolveByPath` / `create` /
  `delete` / `insertBefore` / `archiveSession` / `pinSession`）。
- 唯一的办法是线性扫：`items.find(w => w.sessionIds.includes(sessionId))`。
  宿主**自己**也这么干 —— `api/session-controller/src/commands.ts:568-577` 的 `forkWorkspace`；
  dsh-git 也这么干（`references/dsh-git/src/index.ts:733-754`）。**没有第三条路。**
- 成员关系是**双条件**：id 在那本会话账里 **∧** 会话 header 的 canonical `cwd` == 工作区 `path`
  （`workspace/workspace/src/entity.ts:101-103`）。
- ⚠️ **会话可以不属于任何工作区**（`session.create` 接受 `workspaceId` **或** `cwd`，都不给就用 `defaultCwd`）
  —— 宿主把它归到 `Ungrouped`。所以我们的 **`global`（全部工作区）与"未分组"是两件事**，
  必须分别表示：前者是**聚合视图**，后者是**没有归属**。

### 3. ★ 外壳必须挂在**会话作用域**的席位上

| 席位 | scope | props 里有 `sessionId` 吗 |
|---|---|---|
| `shell.overlay` | `root` | **没有**（`client/ui-layout/src/client/index.ts:105`） |
| `main` | `root` | **没有**（同文件 `:73`） |
| `sidebar.panellist` | `root` | **没有**（`client/ui-sidebar/src/client/contract/slots.ts:35`） |
| **`sidebar.right.pane.tab`** | **`session`** | **有**（`client/ui-sidebar-right/src/client/contract/slots.ts:59-64`；props 定义在 `client/ui-session/src/client/index.ts:163-170`） |

第一行的**工作区下拉框需要一个"当前会话"**（见第 2 条：要从 sessionId 推出工作区），
所以**投资页外壳挂在会话作用域的席位**（右侧栏 tab 正文）。

⚠️ **这推翻了我第 9 轮的一个决定**：我把窗口层挂到了 `shell.overlay`（root）。在那个设计下
（浮窗不需要知道会话）它是对的；但在**新外壳**下它是**错的位置** —— 浮窗只要想显示
"当前工作区"，就必须拿得到 `sessionId`，而 root 席位拿不到。
dsh-git 专门把这个坑记在源码注释里（`references/dsh-git/src/client/bits.tsx:489-493`）。

### 4. [U-07](./08-engineering.md#u-07) 的真实机制：不是"一棵子树"，而是**若干条精确路由**

宿主侧**只能**注册**精确路由**，且 `path` 必须在 `/api/` 下：

```ts
ctx.connection.fetch.register({
  path: '/api/invest.stages',        // 必须在 /api/ 下,否则直接抛
  methods: ['GET'],                   // 只支持 GET / HEAD / POST
  requestBody: 'buffered',            // 或 'streaming'
  fetch: request => Promise.resolve(Response.json(payload)),
})
```

- `assertFetchRoute` 校验失败**直接抛**（`client/connection/src/rpc-host.ts:326-337`）；**重复 path 也抛**（`:176-180`）。
- 惯例是**点号名**：`/api/present.host`、`/api/file`（`client/ui-deliverables/src/presented.ts:6-19`）。
- **三道栅栏 + cookie 认证由 `/api` 前缀路由统一施加**，路由自己不用写：
  `connection/src/index.ts:142-159`（`admit`）→ `api-request-trust.ts:120-150`（Host 头 / `sec-fetch-site` / Origin）。
- **浏览器侧必须用文档相对 URL**：`fetch('api/invest.stages')`，**不是** `/api/...`。
  约定是同一个常量两种形态：`*_PATH` 在边界 `.slice(1)` 成 `*_ROUTE`
  （出处：`deepseek-harness/.agents/notes/implemented/architecture/2026-09-14-web-document-relative-app-routes.md`）。

⇒ 所以"前缀改成 `/api/dsh-invest/*`"的实际含义是：**路由表要逐条列出来**，
不能再写一次 `webServer.register({ kind: 'prefix', path: '/dsh-invest' })`（我们和 dsh-git 现在都是这么写的，
而那条路**没有**上面任何一道栅栏）。

## 0 · 先看前车：better-sidebar 不是窗口管理器

它是**一个注册表 + 两个承载面适配器**。v0.19.0 起它把右列整个交还 DSH，
插件自己只剩**一棵**底部工作台的分栏树。当年的"自由窗口"存在过一版
（v0.16.0 引入 → v0.19.0 删除），数据模型相当完整：

```ts
// 已删除的实现（docs/plans/2026-08-23-free-window-design.md:63-73）
interface FloatWindow {
  id: string            // uid('float')
  tab: SidebarTab       // 移动语义：浮窗拥有 tab
  x: number; y: number  // 视口坐标
  w: number; h: number
}
// SidebarState.floats: FloatWindow[]   ← 数组序 = 层叠序（末位最上）
```

它带 `floatTab` / `moveFloat` / `resizeFloat` / `raiseFloat` / `dockFloat` 全套 reducer，
以及一条我们现在仍然要遵守的一致性纪律：**新增一个容器，所有既有查找路径
（`tabOpenIn` / `patchTab` / id 安全网 / uid 播种 `maxCounterId`）必须同时扩展**，
否则"同一个 tab 在两处"的幽灵会立刻出现。

**它为什么被删**（`docs/external-plugin-guide.md` §11）：

> 右列交给 DSH 原生右侧栏后，插件只剩底部工作台，浮窗既没有语义归属也没有可用手势
> （**拖出目标区域现在是原生栏的属地**）。

**这句话是本项目最重要的一条设计输入**：浮窗不是因为有 bug 才死的，
是因为它依赖的"主会话区 = 插件的拖放属地"这个前提被宿主收回了。

<a id="d-10"></a>
### 0.1 从它的失败里提炼出的四条禁令

| 禁令 | 依据 |
|---|---|
| **不要把宿主的列当作自己的拖放属地。** 宿主随时可以收回右列（它已经收过一次） | guide §11；`CHANGELOG.md:220` |
| **不要对宿主 DOM 做结构性改写。** 唯一活下来的接入方式是"测宿主 + 写一个 CSS 变量/属性" | `center-column.ts:56-72`；`layout.css:17-28` |
| **不要把每帧几何放进 React state。** 它为此返工过三次（分隔线、面板高度、中列跟踪），最终固化成 `ref + 直写 DOM + createFrameBatcher + 松手提交` | `split-pane.tsx:36-48`；`use-center-column.ts:14-21` |
| **不要指望 `position: fixed` 在宿主里安分。** 会被中间层 transform 劫持、被 `container-type` 变成包含块、被 `-webkit-app-region` 抹掉拖拽 | guide §12；本仓库 `styles.ts` 的注释 |

<a id="d-09"></a>
## 1 · 我们的承载面：三个，且都在宿主**已经公开**的槽位里

与 better-sidebar 不同，我们不需要"抢"任何东西——DSH 为插件留了三个正当位置：

| 面 | 宿主槽位 | 承载什么 | 依据 |
|---|---|---|---|
| **浮层窗口** | `shell.overlay` | 可拖动/缩放/置顶的窗口；帧级、不占列、已在所有列之上 | `AppFrame.tsx:292` + `overlayLayer` CSS：`absolute; inset:0; z-index:20; pointer-events:none`，子元素 `auto`。列表槽，**多个插件可共存** |
| **整页画布** | `main`（keyed） | 无限画布、多面板工作台、全屏 dashboard；配一个 `sidebar.panellist` 入口（否则没有开启入口，且 `selectPanel` 找不到 key 会直接 throw） | `packages/client/ui-layout` 的 `main: {kind:'keyed'}`；dsh-context 的 `insightPage.ts:35-44` 是活样板 |
| **工作台面板** | betterSidebar tab（有则用）/ `sidebarRightTabs`（降级） | 常规面板、表单、列表 | 见 [03 §3.1](./03-core-plugin.md)（Q1 = B 方案，两壳互斥） |

⚠️ **`shell.overlay` 是共享的**：dsh-git 的 toast 席位（`id: 'dsh-git.toasts'`）
也挂在那里。所以窗口层必须**自己声明 z 预算**并让位：

```
宿主浮层栈            100 / 1000+   （菜单、弹窗、命令面板）
宿主插件面板          30
better-sidebar 面板宿主 25
─────────────────────────────────
我们的窗口层          10–19        ← 单窗口 z 在 [10,19] 内分配，绝不越界
宿主浮层 layer 自身   20（容器）
```

**永不用 `!important` 抢 z-index**，永远在自己的层内分配序号。

## 2 · 窗口模型

```ts
type WindowId = string;                       // 本模块内唯一，不可读

interface InvestWindow {
  id: WindowId;
  typeId: string;                             // 注册的 WindowTypeDescriptor.id
  title: string;                              // 可被实例改写（用户重命名 / 内容自述）
  geometry: Geometry;                         // 见 §2.1
  state: 'normal' | 'minimized' | 'maximized' | 'docked';
  dock?: DockSlot;                            // state === 'docked' 时有效
  z: number;                                  // 层内序号，见 §1 的预算
  meta: JsonValue;                            // 实例私有状态（交给类型插件写）
  pinned: boolean;                            // 常驻（不被"全部关闭"之类操作带走）
  scopeKey: string;                           // 会话作用域，见 §2.3
}

interface Geometry { x: number; y: number; w: number; h: number }
```

### 2.1 坐标系：**帧坐标，不是视口坐标**

`shell.overlay` 的宿主是 `.frame`（`position: relative`），所以浮层的坐标系是
**应用帧**。这与 better-sidebar 当年用的"视口坐标 + `window.innerWidth/innerHeight`"
（`state.ts:547`）**不同**，而且更好：窗口几何不随窗口缩放而漂移。

代价与对策：
- 帧尺寸变化时，几何**不重算**——只在渲染期做 `clamp` 到"至少留 `KEEP_ON_SCREEN = 48px` 可达"
  （照抄 `FloatingWindow.tsx:109-114` 的 `clampOrigin`：装得下就整个留在框内，
  装不下至少保住标题栏和右下角缩放点）。**它的注释写着第一次真机检查就是这么把窗口弄丢的**。
- 落盘存**归一化比例**还是**像素**？→ 见 [§5](#5-持久化) 的裁决。

### 2.2 三个 `state` 之外的容器语义

- **dock 区不是宿主列**。我们的 dock 槽位**只存在于我们自己的整页面板内部**
  （`main` 那一页里的左/右/下三个区域）。这是本设计对 §0.1 禁令 1 的直接回答：
  **我们只在自己的属地内停靠**，浮窗拖到宿主列上不做任何事（不吸附、不改宿主布局）。
- **`minimized`** 收进我们自己的任务栏（面板底部一条），不是宿主的任何 UI。
- **`maximized`** 在**我们的承载面内**最大化：
  - 承载面是 `main`（整页）→ 铺满整页；
  - 承载面是右栏 tab → 铺满该 tab 的可视区。
  绝不尝试接管 shell（guide §10 明确：整面板 slot 由 ui-layout 独占，
  外部插件无法全屏替换整个面板——**我们用 `main` 绕开这条，因为那是合法的 keyed 占位**）。

### 2.3 作用域（scope）：**工作区**与「全部工作区」

⚠️ 这一节在 2026-10 被修正过两次，两次都是我理解错了，记在这里以免再错：

**错法一：把「工作空间」当成"窗口布局的容器"。** 它指的是 **DSH 的工作区**（一个项目/目录），
首先是一个**数据作用域**。

**错法二：把作用域写成一个含 `session` 的一维联合。** 正确的是：

| 作用域 | 是什么 | 它有什么 |
|---|---|---|
| `workspace:<id>` | 一个工作区 | 自己的**数据源配置**、自选/持仓、dashboard 状态、**自己的 tab 列表** |
| `global`（= **全部工作区**） | 跨工作区的聚合视图 | 自己的 tab 列表 + **聚合**数据（全市场筛选、合并自选、组合总览） |

**`sessionId` 不是作用域的一维，它是解析工作区的输入。**
> 布局跟着工作区，但是会话也是在某个工作区内的，通过 deepseek-harness 能根据会话查到对应的工作区。

所以链路是 `sessionId → workspaceId → (数据 + tab 列表)`，会话只出现在**第一步**。
宿主侧的证据：工作区记录里带着**有序的** `sessionIds`（数组序即显示序），
所以"会话属于哪个工作区"是宿主**已经**维护着的账（见 [10 §5](./10-reference-review.md)）。

**为什么必须有 `global`：** 没有它，"全部工作区"就只能退化成"没有数据源"，
而用户要的是**统计意义上**的聚合视图 —— 那是一个真实的功能，不是缺省值。

**为什么不能有 `session` 作用域：** 如果 tab 列表既能按工作区变、又能按会话变，
用户就会遇到"我换了个会话，我之前开的 tab 去哪了"。工作区是那个稳定的锚。

### 2.4 联动位：一个全局「活动标的」+ 每个窗口一个开关

这是窗口管理器**最容易做错的一处**，而它的正确解只有一行。来自
[`references/OpenTerminal`](../../references/OpenTerminal) 的 `useWidgetSymbol`：

```ts
/** 这个窗口该显示哪个标的：它自己的，或者在联动时跟随全局活动标的。 */
widget.linked ? activeInstrument : widget.instrument ?? activeInstrument
```

**为什么不是"每个窗口各自订阅标的"**：那种做法只有两种结局，且都错——

- **改了一个图，其它图不跟**（每个窗口各存一份状态，彼此不知道对方存在）；
- **改了一个图，全跟了**（没有开关，等于所有窗口都联动）。

而金融工作台**同时需要这两种行为**：盯盘时希望"我点哪只票，所有图跟着走"；
复盘时希望"这一格钉死在 600519，别动"。所以：

```
activeInstrument（每个 scope 一个，全局）
      ×
window.link: boolean（每个窗口一个，默认 true）
```

- 全局活动标的是**每个 scope 一份**（会话级窗口一套，全局窗口一套），
  与 §2.3 的作用域模型同一个维度。
- 窗口标题栏上放两样东西：**可点击的标的徽标**（点击即改这个窗口的标的）
  + **联动开关**。照抄 OpenTerminal 的面板标题栏（它的第三样是移除按钮）。
- **不是所有窗口都该有标的徽标**：OpenTerminal 用一张按类型的白名单决定
  （`symbolAware`）。我们的对应物是描述符上的一个布尔字段
  （`instrumentAware?: boolean`，缺省 `true`；日历/任务栏/全局 dashboard 这类设成 `false`）。
  没有这条白名单的表现是"每一格都挂一个毫无意义的 600519"。

配套还要抄它的一条隔离纪律：**每个窗口一个独立的错误边界**
（`WidgetErrorBoundary`）。一个子插件的渲染异常只该弄坏它自己那一格，
这与"一个坏订阅者不能把整个侧栏换成错误条"是同一条约束的两种形态
（见 [`shared/registry.ts`](../../packages/dsh-invest/src/shared/registry.ts) 的第三条纪律）。

## 2.5 · tab 模型（外壳的第一等容器）

证据来源：`DSH-better-sidebar` 的源码考古（它那套 tab 状态跑了十几个版本、踩过一串坑）。
它的结论里有一句直接决定了我们该抄多少：

> 它整套 tab 状态里**真正需要你重新决策的只有一处：分片键**。其余（纯 reducer、快照订阅、
> 分片去抖持久化、重置逃生口、全挂载、memo key 列表、注册表去重、脏草稿收口）都是**键无关**的。

我们的分片键是 **`scopeKey`**（[§2.3](#23-作用域scope工作区与全部工作区)），它的键是会话。

### 2.5.1 两层模型：实例只存数据，类型才是注册对象

| 层 | 是什么 | 存哪 | 关键纪律 |
|---|---|---|---|
| **实例** `InvestTab` | 一次打开的 tab：`id` / `type` / `title` / `meta` | 分片状态（会落盘） | **只存数据**。不放 icon、不放组件、不放回调 |
| **类型** `TabTypeDescriptor` | 一种 tab 的注册对象：`id` / `title` / `icon` / `component` / `order` / `hidden` / `available` / `badge` / `rightActions` / `dedupeKey` / `createTab` / 生命周期 | 注册表（内存） | 连接键是 **`tab.type === descriptor.id`** |

**为什么实例里不能放组件**：能落盘的只有数据。把组件放进实例，就得在反序列化时重建它 ——
而那时插件可能还没装载。两层分开之后，"旧 tab 没有对应注册"变成一个**可渲染的状态**
（参见 §2.5.5 的孤儿 tab），而不是一次崩溃。

⚠️ **我当前的 `WindowTypeDescriptor` 缺这些字段**（`types.ts` 要补）：
`order`（「+」菜单排序）、`hidden`（不进菜单，如"编辑器"这种由别处打开的）、
`available`（置灰而不是隐藏）、`badge`、`rightActions`（tab 条右端自供的工具区）、
`dedupeKey`（同一目标只开一个）、`createTab`（开之前先造实例，返回 `null` 表示拒绝）、
以及生命周期回调（`onOpen` / `onActivate` / `onClose`）。**这些正是"tab 条 + ＋菜单"需要的**。

### 2.5.2 分片状态：一只 store，按 `scopeKey` 分片

```
InvestStore
├─ byScope: Map<scopeKey, ScopeState>      // 工作区一份、global(全部工作区)一份
├─ snapshot: { scopeKey, state }           // 发布给 React 的那一份
└─ listeners: Set<() => void>
```

- **单一真源是 store 实例**，不是 React state、更不是模块级单例；生命周期属于插件激活
  （`createInvestStore()` 由 `apply` 调一次，实例当 prop 传下去）。
- React 侧走 `useSyncExternalStore(store.subscribe, store.getSnapshot)`。
- 变更走**纯 reducer**：`reduce(fn)`。**同一引用 = 无变化** ⇒ 跳过持久化与通知
  （否则"未知 tab id"这类严格无操作路径会 churn 状态、重写磁盘）。
- 我们已经有等价物了：`service.ts` 的 `commit` 只在真的变了时换快照，第 6 轮那条
  "无操作不提交"就是这么来的（当时是独立想到的，这里是它的先例）。

### 2.5.3 持久化四件套

| 件 | 做法 | 为什么 |
|---|---|---|
| **分片去抖** | **每个分片一个 timer**，200ms | 共用一只 timer 会让 A 分片的待写被 B 分片的写取消 —— 定向打开（往非活动工作区开 tab）时必然撞上 |
| **重置逃生口** | `?dsh-invest-reset` | "恢复出来的坏状态每次 reload 都复现"是必然遇到的死循环；一个 URL 参数就够（它为此专门开了 issue） |
| **白名单重建** | 反序列化时逐字段白名单，未知字段丢弃 | 字段被静默丢弃是**有意**的：旧版本的临时字段不该在恢复后诈尸 |
| **坏结构整份回落默认** | 单条记录坏了丢这条；树结构坏了整份回默认 | 宁可从默认布局开始，也不要画一个半坏的界面 |

### 2.5.4 切 tab **不卸载**内容

所有 tab 保持挂载，非活动的用 `display: none` 隐藏。理由：一旦卸载，编辑器丢草稿、
树丢展开态、K 线丢缩放与十字光标位置 —— 而"切走再切回来"是最高频的操作。
`visible` 这个 prop 就是给它们**暂停轮询与动画**用的（不是给卸载用的）。

### 2.5.5 孤儿 tab：注册没了，tab 还在

类型被注销（插件卸载）时**不丢弃**那个 tab：保留实例、渲染一块说明卡（"这个类型未注册"）、
用户可以关掉它。插件**晚一点装载**时**自动恢复**（因为实例从来没被删）。
这条在我们的 `window-layer.tsx` 里已经实现并测过（`window.orphan` 文案那条用例）。

### 2.5.6 memo 的 key 必须**显式列全**

一个 tab 的内容单元要不要重渲染，靠一张**显式字段清单**，不靠引用比较：

```
scopeKey · tabId · type · visible · registryVersion · localeRevision · meta
```

缺任何一项都会得到一个真实故障：漏 `scopeKey` ⇒ 切工作区后内容单元还显示旧工作区的数据；
漏 `registryVersion` ⇒ 插件注册了新类型但界面不动；漏 `paneId`（如果将来有分栏）⇒
tab 移到别的栏后回调还指向原来那一栏。**几何/拖动引起的重渲染绝不能击穿这一层** ——
参照项目为此专门开了 issue #315（每个 `pointermove` 都重渲染所有终端与编辑器）。

与此配套：**「+」菜单的选项数组必须 memo**，否则每次渲染都重建数组，
于是每个 tab 条的「+」都被重渲染一遍。

### 2.5.7 交互清单（照抄，附它们的取舍）

| 交互 | 做法 |
|---|---|
| **「+」** | 弹**菜单**列出注册表里所有可开类型（按 `order` 排序，`hidden` 不显示，`available===false` 显示为置灰）。**空面板另外给"欢迎卡片"直接开**（不弹菜单） |
| **关闭** | 四条路径汇聚到一个 `closeTab`：× 按钮 / **中键**（**松开位置**语义：在哪个 tab 上按下就只在它上面松开才关，与 VS Code、Chrome 一致）/ 右键菜单（关闭、关闭其它、关闭左侧、关闭右侧、全部关闭）/ 程序化 |
| **重排** | HTML5 DnD，载荷就是一个 `{ tabId }` 的 JSON；拖到某个 tab 上 = 插到它前面，拖到空白 = 追加 |
| **关闭前确认** | 脏草稿的确认**收口在一处**，这样每条关闭路径都只提示一次 |
| **嵌套导航** | **没有**"tab 里再套 tab"的 API。做法是内容组件自持 state，把选择**持久化进 `meta`**（它有三个现成范例）。要并排看两块内容就**分栏**（见 §8 待裁决） |

### 2.5.8 一条必须改的席位声明

我们的 `sidebar.right.pane.tab` 席位是 `scope: 'session'`，所以 props 里**运行时就有 `sessionId`**
（dsh-git 就是靠它拿到会话的）。但**我们的 `client/types.ts` 没有声明这个 props 面** ——
于是 TS 层看不见它。外壳要拿"当前工作区"就得先用它（见 §0.6 第 2 条）。

## 2.6 · 最终目标（**不分期**）：tab 的两种容器

> 你的裁定：**要 pane 分裂**；**先不考虑 v1/v2**，等最终目标定下来再拆分阶段。

所以这一节只描述**终局形状**，不分期。分期（哪些先做）等终局定稿之后再来切 ——
先分期会把"因为难就先不做"当成设计理由，而那正是最难回头的一类决定。

### 2.6.1 一句话模型

**tab 是内容的载体；pane（分栏）与浮窗（浮动）是它的两种容器。**

```
scopeKey(工作区 / 全部工作区)
├─ tree: SplitNode                     ← 平铺的那一套
│    ├─ split { dir, sizes[], children[] }
│    └─ leaf(pane) { id, tabs[], active }
└─ floating: FloatingWindow[]          ← 浮动的那一套
     └─ 每个浮窗也持有一个 tab
```

两者**不是两个东西的两种画法**，而是**同一个 tab 可以住的两种房子**：
把 tab 从 tab 条里拖出去 ⇒ 它变成浮窗；把浮窗里的 tab 拖回 tab 条 ⇒ 它入栏。
这条对称性是模型的骨架 —— 少了它，就会出现"浮窗里的内容不能回到栏里"这种半截功能。

### 2.6.2 三种手势

| 手势 | 结果 | 依据 |
|---|---|---|
| 拖到 **tab 条边缘**（25% 区域内） | **分栏**：在那个方向切出新 pane，tab 落进去 | better-sidebar 的 `zoneAt`（25% 边缘判定）+ `moveTabToEdge`，即 VSCode 的手势 |
| 拖到 **tab 条之外** | **浮窗**：tab 从栏里取出，成为一个自由位置的窗口 | 我们已有的 `window-layer`（帧坐标 + 八把手缩放 + 每帧批处理 + abort 路径） |
| 把浮窗的 tab 拖回 **tab 条** | **入栏**：浮窗消失，tab 插到落点 | 上面两条的逆操作 |

### 2.6.3 ★ 两套几何**不能混**（这是最容易做错的一处）

| | pane | 浮窗 |
|---|---|---|
| 尺寸 | **分数**（`sizes` 数组，和为 1） | **像素**（帧坐标 + `KEEP_ON_SCREEN` 夹取） |
| 为什么 | 它必须随父容器缩放 —— 用户把侧栏拖窄，栏宽要跟着变 | 它**不属于任何容器** —— 分数对浮窗没有意义 |
| 拖动 | 增量位移 → 分数变化（**必须用增量**：用"自按下起的累计位移"会在每次 move 上重复累加，分隔条会跑掉） | 位移 → 像素（`ref + 每帧批处理 + 松手提交`） |
| 夹取 | 每栏有最小尺寸；拖到极限时相邻栏的吸收规则要定 | `clampToFrame`（已有） |

**把它们统一成一种表示是错的**：像素化的 pane 在容器缩放时会错位；分数化的浮窗在窗口移动时毫无意义。

### 2.6.4 持久化：一份状态，一次去抖

`{ tree, floating[] }` 属于**同一个 scope**，所以一次去抖写一条记录（**每个 scope 一只 timer**）。
树的反序列化必须**逐层白名单重建**，并且对 `sizes` 做校验（长度与 `children` 一致、都是正数、和为 1）；
不合法就回退到均分，而不是信任磁盘上的数字。

### 2.6.5 memo 的 key 要含**容器 id**

同一个 tab 对象在搬家（pane → 浮窗 → 别的 pane）之后**引用不变**，而它的回调闭包指向旧容器。
所以内容单元的 memo key 必须含 `paneId`（或 `floatId`）—— 参照项目把这个原因逐字写在注释里
（"`moveTab` reuses the SAME tab object, so only the pane id identifies the move"）。
漏掉它 = tab 搬家后，"在右侧打开"之类的动作仍然作用在原来那一栏。

### 2.6.6 已裁定（2026-10）

| 问题 | 裁定 | 理由 |
|---|---|---|
| **tab 能不能跨工作区拖** | **不能** | 一条 tab 不能在两个数据源之间漂移。工作区是**数据边界**，跨过去意味着这条 tab 背后换了一套数据源、一套自选、一套持仓 —— 那不是"拖一下"，那是**换了一个东西**。要跨就新建一条。 |
| **浮窗与 pane 的 z 关系** | **浮窗永远在上** | 可预期；而且 `shell.overlay` 天然就是上层（宿主给定）。让 pane 盖住浮窗需要一套点击互斥与焦点模型，收益不明。**推论**：浮窗之间仍有层序（点击置顶），但整层永远高于任何 pane。 |
| **浮窗能不能跨 scope** | **不能**（由上一条推出） | 浮窗属于它所在的 scope，切工作区时整套跟着换。 |

### 2.6.7 不变量（写下来是为了实现时不必重新论证）

1. **一个 tab 恰好属于一个容器**（某个 pane leaf，或某个浮窗）。**绝不允许两处同时持有** ——
   否则同一个 tab 会被渲染两次，于是有两个活实例、两份内部状态（编辑草稿、图表缩放、
   树展开态），而它们的更新会互相打架。这条是"拖出/拖回"必须实现成**搬移**而不是**复制**的原因。
2. `sizes` 与 `children` **等长**、每个值 **> 0**、**和为 1**。
3. **空 leaf 被塌缩**（除非它是唯一的 leaf）；**只有一个孩子的 split 被替换成那个孩子**。
   少了这两条，用户拖几次之后会攒出一堆看不见的空栏，而它们会平分宽度。
4. `floating` **不参与 tree**：它不是"浮起来的 pane"，而是一套并列的容器列表。
5. **树里不存几何像素**，浮窗里不存分数 —— 见 §2.6.3。

### 2.6.8 落盘的形状

```ts
interface ScopeLayout {
  readonly version: 1
  readonly tree: SplitNode          // split { dir, sizes[], children[] } | leaf { id, tabs[], active }
  readonly floating: FloatRecord[]  // { id, tab, geometry: {x,y,w,h}, state: 'normal'|'minimized'|'maximized' }
  readonly activePane: string
}
```

一条 `scope` 一条记录，一次去抖写。反序列化**逐层白名单重建**：非法 `sizes`（长度不符 / 非正 / 和不为 1）
回退到**均分**，而不是信任磁盘上的数字；未知 `kind` 丢掉该子树；重复 id 重新分配
（参照项目在这里踩过最贵的一个坑：计数器跨 reload 重置 ⇒ 新 pane 与旧 pane 撞 id ⇒
**一次打开落进两个 pane**；它用"从持久化状态里播种计数器 + 反序列化时给重复 id 重新分配"两道保险解决）。

### 2.6.9 分栏树：可实现的骨架，以及**必须不继承的三个缺陷**

取证方式是把参照项目的 `src/client/state.ts` **真的 import 进来跑**（不只是读）。
下面三条是**实测复现**的缺陷，不是"可能有风险"。我们照抄它的**结构**，但必须修掉这三处。
**不直接复用它那棵树当容器**：它只有一棵、被宿主列宽锁死、没有 x/y/w/h ——
我们抄的是 `plan*` 算法，容器是我们自己的窗口层（[§1](#1--我们的承载面三个且都在宿主已经公开的槽位里)）。

#### ✗ 缺陷 1：`sizes` 与 `children` 没有同生同死

- `removeLeafAt` 从 **≥3 孩子**的 split 里摘掉一个孩子时**不删对应的那一项 `size`**
  （原样 `[...node.sizes]`），于是得到 `children=2, sizes=[0.3,0.4,0.3]`。
- 而反序列化的 `sanitizeNode` 要求 `sizes.length === children.length` ⇒ **落盘后下次 reload
  判非法 ⇒ 整棵树被换成空 pane ⇒ 所有 pane 的所有 tab 一起消失**（实测：reload 后
  `kind:'leaf', tabs:[]`）。
- 同一处的第二个入口：`resizeSplit` 的 `index` 越界时 `Math.max(0.08, undefined + d) = NaN`
  被写进 `sizes`（实测 `[0.5,0.6,null]`），落盘后同样整棵树作废。

**我们的规矩**：① 任何 `children` 变更**同步** `sizes` 并归一化；② `index` / `index+1`
越界直接 `return node`；③ `resizeSplit` 里加 `Number.isFinite` 守卫；④ **"和 = 1" 在参照项目里
只是注释**（没有任何代码强制）—— 我们要**真的强制**（归一化是唯一的写入路径），
因为我们的落盘校验会依赖它。

#### ✗ 缺陷 2：拖放的顺序与**陈旧目标**

- 边缘分裂必须**先 `insertLeafAt`、后从源 pane 摘 tab**。反过来会坏在自拖上：
  摘掉 tab 会清空源 leaf，`removeLeafAt` 把它从树里删掉，于是 `insertLeafAt` 的目标 id
  已经不存在 ⇒ **被拖的 tab 被静默丢弃**（参照项目源码注释与真机缺陷台账都记了这条）。
- 同一族还有一条**它的测试没覆盖到**的漏洞（实测证明）：**目标 pane id 不在树里**时
  （陈旧的拖放载荷），tab 同样被静默销毁，且 `activePane` 指向一个不存在的 pane。
  它的测试只覆盖了"tabId 不存在"，而那条走的是提前 return，所以测试是绿的。

**我们的规矩**：**落点是数据，不是索引** —— 在改任何东西之前先校验
`tabId` 与 `targetPaneId` **都在树里**；任一陈旧就整次拖放**无操作**并返回原状态
（不是"尽力而为"）。静默丢一个 tab 是这份代码里最贵的失败。

#### ✗ 缺陷 3：id 计数器跨 reload 复位 ⇒「一次打开落进两个 pane」

- `uid()` 用模块级计数器铸 `pane:N` / `split:N` / `tab:N`，**reload 归零**。于是 reload 之后
  新铸的 `pane:1` 会和持久化里的 `pane:1` 撞车，而 `mapLeaf` 会**访问两个同 id 的 leaf** ⇒
  **一次打开落进两个 pane**（它的测试断言 `owners.length === 1` 就是在钉这条）。
- 三道防线缺一不可：① 载入时**先播种再 sanitize**（扫持久化状态里的最大数字后缀）；
  ② 命中缓存的作用域**重新播种**；③ 跨作用域写时**播完要 `Math.max` 恢复下界** ——
  否则一个较旧的 scope 会把共享计数器**调低**，活跃 scope 的下一次分裂就撞自己的 id。
  兜底是反序列化时给**重复 id 换新 id**，并让 `activePane` 跟着改名走。

**我们的规矩**：我们的 scope 是**工作区**（不是会话），所以计数器还得按 scope 分别记账；
并且**每个 scope 的 id 空间独立**，跨 scope 播种必须只升不降。我们要把这条**写成测试**，
而不是靠注释。

#### 落点语义：我们**不继承**它的一个自相矛盾

参照项目的 `activePane` 注释说它是"接收新开 tab 的 pane（用户最后碰过的那一个）"，
但实现里 `openTabInBottomPane` **永远落 `firstLeaf`**，还顺手把 `activePane` 改写成它 ——
实测：把活动 pane 设成第二个，新开的 tab 仍然落进 `pane:1`。

**我们的语义就按注释那句**：**新开 tab 进当前焦点 pane**（VSCode 的语义，也是用户预期）。
为了做到这一点，落点必须在 `openTab` 里显式读 `activePane` 并校验它**真的在树里**
（陈旧就回退 `firstLeaf`）。

#### 分隔条拖动：三样缺一不可（且它的实现少了一样）

| 要 | 为什么 |
|---|---|
| **增量位移**（每次 reported delta 是"与上一次之间的位移"） | 用"自按下起的累计位移"会在每次 move 上被重复累加，**分隔条会跑飞** |
| **每帧批处理** | 每次 move 都是一次 store reduce ⇒ 重渲染所有内容单元（它为此开了 issue #315） |
| **松手 `flush`** | 松手事件不是一次 move，不 flush 会**丢掉最后一小段位移** |

**它的实现少了一样：没有 abort 路径**（没有 `pointercancel` 处理）。我们的 `window-layer`
已经有 abort（`pointercancel` / `lostpointercapture` → 丢弃待提交值并恢复已提交的几何），
**分隔条必须用同一套**：中断时把分数恢复成按下时那一份，而不是留在半路。

#### 要实现的函数（按关注点分组）

| 关注点 | 函数 | 必须守的不变量 |
|---|---|---|
| **id 铸造** | `uid` / `mintTabId` / `maxCounterId` / `uniqueNodeId` | 计数器模块全局、reload 归零 ⇒ 先播种再铸；重复 id 换新并记改名映射 |
| **定位** | `firstLeaf` / `allLeaves` / `leafWithTab` / `mapLeaf` | 纯读；**未命中的 leaf 必须返回原引用**（保 tab 身份 ⇒ 保 memo） |
| **结构** | `splitLeafAt` / `insertLeafAt` / `removeLeafAt` / `pruneEmptyPanes` | 新 split 恒 `[0.5,0.5]`（**对目标 pane 对半分**）；`sizes` 与 `children` 同生同死；单孩子 split **提升孩子**；**全空时保留树**（否则"分好栏还没开 tab"的布局被吃掉） |
| **tab** | `closeTab` / `activateTab` / `patchTab` / `moveTab` / `openTab` | 未命中一律**返回同引用**（store 据此跳过通知与落盘）；一次 open 只落一个 pane |
| **拖放** | `zoneAt`（25% 边缘，**x 先判 ⇒ 四角归左右**）/ `moveTabToEdge` | 先校验两个 id；先分裂后摘源 |
| **几何** | `resizeSplit` | 增量位移；逐对钳制 **8%/92%**；越界 return；命中即返回（同 id 只改第一个） |
| **反序列化** | `sanitizeScope` / `sanitizeNode` / `sanitizePersistedTab` | 字段缺失**降级不拒绝**；结构性错才作废；**只重建白名单字段**；重复 id 换新并跟随 `activePane` |

#### 两个容易被忽略的隐含约束

1. **memo 的 key 必须含容器 id**。搬家（pane → 浮窗 → 别的 pane）**复用同一个 tab 对象**，
   所以只有容器 id 能识别"它换了地方"；漏掉它，内容单元会保留**源容器**的回调
   （参照项目的 review P1 与守护用例）。反向要求：几何操作（`resizeSplit` / `removeLeafAt`）
   **必须保持 leaf 与 tab 的对象身份**，否则每次拖动都重渲染全部内容子树。
2. **递归的节点组件必须把全部 props 透传下去**。参照项目的回归记录：递归调用一度漏传了
   "取 tab 右端动作"的 resolver，于是**第一层分栏以下的每个 pane 都静默失去了它自己的工具区**。

#### ★ 买还是造：宿主**已经有**一棵分栏树（2026-10 取证）

上面那份函数清单是"如果自己写"的清单。但取证发现**宿主自己就有一个**：

| 事实 | 证据 |
|---|---|
| `@deepseek-ai/dsh-client-ui-dockkit` 的 `DockSurface` 就是 "split tree + tab and divider gestures" | `ui-dockkit/src/components/DockSurface.tsx:2`；分栏拖拽在 `PaneTree.tsx:44-46` + `planResizeSplit` / `dividerSizes` |
| 它提供的回调正好是我们的需求面 | `canSplit` / `canAddTab`（「+」）/ `canCloseTab` / `renderTabMenuItems`（tab 右键菜单）/ `chrome`（放搜索框与设置按钮的位置，`:66-73`） |
| **宿主侧栏自己就用它** | 它的 README："`DockLayout`, used by the Sidebar" |
| 它**已经在每个 GUI 里被加载** | `client/web/src/platform.ts:8-14` 的 `PLATFORM_MODULES` 含它，`seed.ts:16-17,36-37` 静态 import ⇒ 我们用它**不增加任何加载体积** |

**代价与缺口**（也来自它的 README/源码）：

- `DockLabels` 要求**全部**字符串（含无障碍名）**由我们本地化** —— 它会绕过我们的 i18n 字典，所以需要一层适配。
- README **自认无障碍不完整**："no `separator` role on dividers and no keyboard route to split, move, or float."
- 它是**平铺**布局，**不含浮窗**；浮窗仍是我们自己的 `window-layer`（§2.6 的另一种容器）。

⇒ 于是 §2.6.9 的三条缺陷要重新定位：它们是**"自己实现时"的必修课**，
而在 `DockSurface` 上要先确认它有没有同样的坑（它的实现是另一份代码，不能假定同病）。
**这条改变了工作量**：分栏树从"要写 24 个纯函数 + 一套反序列化"变成"先评估买它"。

#### ✅ 已定（2026-10）：**采用 `DockSurface`**

连带的三条后果：

1. **上面那份 24 个函数的清单降级成"参考实现 + 验收清单"。** 我们要做的不是实现它，
   而是**验证它**：那三条实测缺陷（`sizes` 与 `children` 失配、陈旧落点静默丢 tab、
   id 计数器跨 reload 撞车）要在它身上**逐条确认不存在**，并写成测试。它在宿主里被侧栏
   用了很久，所以大概率是好的 —— 但"大概率"不是"已验证"。
2. **✅ 前置①（状态归属）已被源码回答，而且答案是有利的**：
   `DockSurface` 是**受控**组件 —— `state` 进、`intents` 出（`DockSurface.tsx:6-9`、`adapter.ts:6-8`），
   它自己的本地 state 只有**手势预览**与**像素量测**（`:171-172`）。
   更要紧的是：dockkit 的 `planner.ts` 那组纯函数**就是为"布局存在外部 store 的嵌入者"设计的**
   （`controller.ts:8-9`、`index.ts:47-53`）。
   ⇒ **"我们持树、它当纯渲染层、树按 `scopeKey` 分片"是被设计的用法，不是退让。**
   原先我为这条写的前提因此消解 —— 它不挡路。
3. ⚠️ **更正：它不是"不含浮窗"** —— dockkit 有整个 `FloatLayer.tsx` + `LayoutState.floats`
   + `float/unfloatPane/moveFloat/resizeFloat` 四个 op。
   **但"浮窗不外包"这个结论仍然成立**，理由换成两条更硬的：
   ① 它的浮窗是**视口坐标**（`types.ts:49-50`、`FloatLayer.tsx:12`），与 §2.1 的**帧坐标**冲突；
   ② 它的 `PaneNode` **没有最小化/最大化**的概念。
   ⇒ 浮窗继续是我们自己的 `window-layer`；两者共用 §2.6.7 第 1 条不变量：**一个 tab 恰好属于一个容器**。
4. **还有两条约束要一起记住**：
   - **想让 tab 内容"切走不卸载"（`keepMounted`）就只有 `DockLayout` 可用，而它把树限制成
     "1 个或 2 个横向 pane"，否则直接 throw**（`TabLayout.tsx:131-133`）—— 与 §2.6.2 的
     "3 层分栏 / 四方向分裂"直接冲突。解法是我们自己接一层稳定的 `PaneBodyHost`，
     照 `TabLayout.tsx:79,102` 的 hidden/visited 模式做。
   - dockkit 自带 **`Sequencer`（撤销/重做）** 与 **`MAX_DOCK_PANES = 4`**（`index.ts:27-30`、
     `constraints.ts:10`）。4 个 pane 恰好容得下"3 层分栏"，所以**默认上限就用 4**，
     并把它暴露成一个 Config 项而不是写死。
5. **无障碍缺口**仍待定（它的 README 自认分隔条没有 `separator` role、也没有分栏/移动/浮出的
   键盘路径）：要么我们在外面补一层，要么接受这个缺口并明确写下来。**这是唯一还没解的前置。**

依赖侧的落地（两个 peer 的范围、`optional`、`devDependencies` 与**静默不加载**那条残余风险）
见 [U-11](../../COMPATIBILITY.md#u-11)。

## 3 · 状态与渲染

### 3.1 单一权威：`WorkbenchStore`

照 better-sidebar 的 `SidebarStore`（`state.ts:886-1162`）与 dsh-git 的 `GitStore`：

- 每 client activation 一个 store（**不是模块级单例**），内部 `Map<ScopeKey, WorkbenchState>`；
- 对外只给 `getSnapshot()` / `subscribe()`，React 侧一律 `useSyncExternalStore`；
- **reducer 返回同一引用 = 无变更** ⇒ 不持久化、不通知。所有 reducer 必须
  identity-preserving（`markUnread`/`patchTab` 的做法）；
- `notify()` **逐 listener try/catch**。这不是防御性编程：better-sidebar 把这个
  subscribe 开放给第三方插件，而 `notify` 在 mutate 调用点**内联**跑，
  一个插件读错字段抛错会沿 React 提交流冒泡到 shell 根 boundary，
  **把整个侧栏换成错误条**（`state.ts:1136-1161` 记录了真实事故）。

### 3.2 渲染结构

```
<WindowLayer>                        ← 注册进 shell.overlay 的唯一入口
  ├ <CanvasSurface>                  ← 整页画布（若该 scope 有画布窗口）
  ├ <DockedPane side="left|right|bottom">
  └ <FloatingWindow> × N             ← portal 到 document.body（见下）
       └ <WidgetHost> → descriptor.component
```

- **portal 到 `document.body` 的理由**：`container-type` 元素会成为
  `position: fixed` 后代的包含块；宿主的中间层也可能有 transform。
  两条路都走过一遍（本仓库 `styles.ts` 注释、`FloatingWindow.tsx:291`），结论一致。
- **keep-mounted + 精确 memo**：同一窗口切内容时不该拆掉内容（编辑器、图表、未保存草稿）。
  照 better-sidebar 的 `tab-content-memo.ts`：比较器 key 必须含
  `windowId / scopeKey / visible / localeRevision / registryVersion`，
  **回调身份刻意不比较**（它们捕获的依赖已被上述字段覆盖）。
- `registryVersion`：类型插件在挂载后注册/注销时，memo 单元不会自己发现，
  必须有这个计数器（`TabContent`/`Sidebar.tsx:149-154` 的同款机制）。
- **高度契约**：窗口根用 `flex: 1` / `height: 100%` / `min-height: 0`。
  宿主的面板体常常是"有确定高度的块级滚动容器、不是 flex 容器"，
  只靠外层 flex 撑的根会**塌成内容高度**（guide 的高度契约条）。

<a id="d-12b"></a>
## 4 · 交互：几何的唯一正确写法

这是 better-sidebar 用三次返工换来的模式，我们**不成文地禁止其它写法**：

```
pointerdown  → setPointerCapture，记起点，进入 dragging（只改 ref）
pointermove  → createFrameBatcher：每帧最多写一次 DOM style（不走 React）
pointerup    → 取最终值，一次性 reducer 提交进 store（持久化从这里触发）
pointercancel / lostpointercapture → abort 路径（见下）
```

三条硬规矩：

1. **拖拽期间不 setState。** 右栏开合动画每帧改列宽，`setState` 会每帧重渲染
   **所有挂载的窗口**——这正是 better-sidebar #315 的可见抖动。
2. **abort 路径不能省。** `pointercancel` / `lostpointercapture` 会让 dragging 状态永久卡住。
   提交顺序照 `abortDrag`（`Sidebar.tsx:420-452`）：
   **最后一个 pending 的 rAF 值 → 中断事件坐标（只有 `pointercancel` 可信）→ 拖拽最后写入 DOM 的值**。
   同点 down+up 提交 store 自身尺寸 = no-op，**绝不显式回滚**（issue #247）。
3. **拖动用 window 级 pointer listener**，不要在容器上 capture——
   它会重定向派生的 click 并杀死内部按钮（`FloatingWindow.tsx:22-25` 的注释）。

窗口的关闭方式**只有**：关闭按钮 + Esc。**刻意不做 outside-click / blur / anchor 观察**
（同款取舍见 `FloatingWindow.tsx:204-211`）——窗口里有表单和画布，误关的代价高于"多点一下"。

## 5 · 持久化

<a id="u-06"></a>
### 5.0 落点：**布局进浏览器，用户数据进宿主**（✅ 已定：照 better-sidebar）

**详细规格见 [13](./13-layout-state.md)**：store 契约与不变量、reducer 清单、每分片 200ms 去抖与强制 flush 点、
逐字段的反序列化降级矩阵、版本与迁移、计数器三道防线、逃生口语义、与 `DockSurface` 的接缝、以及可执行的验收清单。

> 你的指示：**客户端布局状态的整条处理链路（包括落盘）参考 better-sidebar。** 照办。
> 我先前写的是"布局也进 host 的 storage domain"，**那条作废** —— 它与参照实现不一致，
> 而且把"窗口摆哪儿"绑在了 [U-07](./08-engineering.md#u-07) 的 HTTP 面上。

**证据：better-sidebar 自己就是"两边都用"，而且分工很清楚。**

| 内容 | 落点 | 依据 |
|---|---|---|
| **布局 + tab 列表**（高频、每机） | **浏览器 `localStorage`**，key `dsh-sidebar:v1:<sessionId>` | `state.ts:630-632`、`:1117-1134`（200ms 每分片去抖） |
| **偏好**（`tabsEnabled` / `customCss` / …，低频、属于用户身份） | **宿主的 profile patch 文档**（0.1.7 起，按插件 Loader 行的 entry id 组织），还带一次性老数据回迁 | `docs/external-plugin-guide.md:1073`、`src/index.ts:1152-1182` |

⇒ **它不是"用 localStorage 而不是宿主"，而是按"这份状态属不属于这台机器"分了两条路。**

**两条路的真实差别：**

| | `localStorage`（better-sidebar 的布局） | host storage domain（我先前写的） |
|---|---|---|
| 同步性 | **同步**，不需要跨半往返 | 异步，**且需要 client→host 通道** —— 那正是目前卡在 [U-07](./08-engineering.md#u-07) 的那条 |
| 跨浏览器/机器 | 否（浏览器 profile 级） | 是（`~/.dsh/storages/`） |
| 宿主可见 | 否 | 是 |
| 容量 | ~5MB/源，**且与所有插件共享** | 无实际限制 |
| 前置依赖 | `localStorage` 可用（隐私模式/配额满要降级） | storage domain 三态回报（我们已有） |
| 备份/迁移 | 不进用户数据目录 | 进 |

**推荐：按 better-sidebar 的分法。** 布局进 `localStorage`（key `dsh-invest:layout:v1:<编码后的 scopeKey>`），
自选 / 持仓 / 成交 / 数据源配置 / dashboard 状态仍进**宿主** domain。理由：

1. **它把布局从 [U-07](./08-engineering.md#u-07) 上解绑。** 否则"窗口摆哪儿"这件事要等到 HTTP 面打通才能落地 ——
   而那是一个**只有我们自己在意的顺序问题**，不是真依赖。
2. **丢了不致命，重建很便宜**：布局是"我这次怎么看"，不是"我有什么"。而自选与持仓丢了
   **不可恢复**，所以它们必须进宿主、必须跨浏览器、必须进备份。
3. **它已经是最大规模第三方插件的实践**（better-sidebar 是使用面最广的那一类插件），
   而反面对照是 dsh-git 把所有东西塞进一个宿主单文档，它自己的实测是 96 KB、每次写重写全文、
   作者已在设计文档里判定要改成 `per-record`。

⚠️ **代价要写下来**：`localStorage` 与**所有插件共享同一个源**，所以 key 必须自带命名空间
（我们是 `dsh-invest:layout:v1:`），并且**配额满/不可用要降级**（写失败只报警、不影响使用）；
另外它不进用户的数据目录，所以要明确告诉用户"布局跟着这台机器，不跟着账号"。

### 5.1 整条链路（八段，逐段照 better-sidebar）

| # | 段 | 做法 | 依据 |
|---|---|---|---|
| 1 | **分片 store** | 一只 store，`Map<scopeKey, ScopeState>` + 一份发布快照 + `useSyncExternalStore`。**单一真源是 store 实例**，不是 React state、不是模块级单例；生命周期属于插件激活 | `state.ts:884-895`、`:1164-1173` |
| 2 | **纯 reducer** | 所有变更 `reduce(fn)`，`fn` 是纯函数 | `state.ts:1067-1082` |
| 3 | **同引用 = 无变化** | reducer 返回同一个引用 ⇒ **跳过持久化与通知**。严格无操作路径（未知 id、改不存在的 tab）不许 churn 状态、不许重写磁盘 | 同上 |
| 4 | **定向写** | `reduceFor(scopeKey, fn)`：写**非活跃**分片并持久化，**不切快照、不通知 UI**（"往别的工作区开一个 tab"靠它） | `state.ts:1084-1115` |
| 5 | **去抖落盘** | **每个分片一个 timer**，200ms。共用一只 timer 会让 A 分片的待写被 B 分片取消 —— 而定向写正好会产生"非活跃分片有待写" | `state.ts:1117-1134` |
| 6 | **白名单重建** | 反序列化**逐字段重建**，不是解析后直接信任。字段缺失**降级不拒绝**，结构性错才整份回落默认 | `state.ts:707-768`、`:841-882` |
| 7 | **逃生口** | URL 参数 `?dsh-invest-reset`：丢掉持久化布局回默认，并清掉那一份副本；参数消失后自动恢复持久化 | `state.ts:653-697`（它是为救 issue #369 那个"恢复出来的 tab 一挂载就卡死、reload 永久重放"） |
| 8 | **计数器播种** | 载入时**先播种再 sanitize**；命中缓存的分片重新播种；跨分片写**播完只升不降**。兜底是给重复 id 换新并让 `activePane` 跟着改名 | `state.ts:686-689`、`:947-951`、`:1098-1111`、`:780-798` |

第 6 与第 8 段是这条链路里**最容易做错**的两处，各自的故障都在
[§2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 与 §5.2 记着。

⚠️ **我们与参照实现只有一处刻意不同，别把它"修"回去**：它的分片键是**会话**
（`dsh-sidebar:v1:<sessionId>`），我们的是**工作区**（[§2.3](#23-作用域scope工作区与全部工作区)）。
理由是已定的那条裁定——"布局跟着工作区，会话只是解析工作区的输入"。
其余七段（分片 store / 纯 reducer / 同引用短路 / 定向写 / 每分片去抖 / 白名单重建 / 计数器播种）
**逐段照抄，不改**。

四条来自 dsh-git 与 better-sidebar 的教训，逐条照抄：

| 约束 | 依据 | 我们的做法 |
|---|---|---|
| **单文档布局会被写入放大掩盖读-改-写** | dsh-git 实测 96 KB，`remoteCache` 占 64%，每次写重写全文；作者已在设计文档里判定要改 `layout:'per-record'` | 窗口布局**与**行情缓存**不同表**；布局用 per-record（一个 scope 一条记录） |
| **per-record 的 key 有字符集限制** | `dsh-storage-json` 的 `SAFE_KEY_RE = [a-zA-Z0-9_-]+` | `ScopeKey = 'session:<id>'` 里的 `:` 不能直接当 key ⇒ **编码成 `session_<id>`**（这条不是风格问题，是会被拒绝） |
| **`version` 一 bump 不声明 `compatibleVersions` 就等于数据消失** | storage-json 的语义 | v1 期间 `version` 保持 1；真要改结构时必须同时写 `compatibleVersions` 与迁移 |
| **持久化失败必须让用户知道，且能排查** | dsh-git 的三个字段 + `assertPersisted()`：`persist()` 故意不抛错，于是路由在磁盘满时照样回 `{ok:true}`，而 `health` 同时说不可持久化——两条通道自相矛盾 | 我们有同样三个字段（`storageError` / `lastWriteError` / `persistent`）+ 布局写入走 `assertPersisted` 式核对 |

另外两条：
- **写入 200ms 去抖，且每 scope 一个 timer**（共用 timer 会丢掉非活跃 scope 的 pending 写，
  better-sidebar `state.ts:1117-1122` 记录了这个 bug）。
- **逃生口**：URL 参数 `?dsh-invest-reset` 丢弃持久化布局回到默认。
  better-sidebar 的 `?dsh-sidebar-reset` 是为了救"某个恢复出来的 tab 一挂载就卡死页面、
  reload 会永久重放"（issue #369）。**我们会有同样的故障模式**（窗口 meta 里的东西来自插件），
  所以必须有同一个逃生口，且它在参数消失后自动恢复持久化。


### 5.2 坏状态：它怎么降级，我们就怎么降级

better-sidebar 的反序列化有三条**刻意**的取舍，照抄：

| 情形 | 它的做法 | 为什么 |
|---|---|---|
| 字段缺失/类型不对（非结构性） | **降级到默认，不拒绝整份** | 例：计数器非法 → 1（最坏只是复用一个空闲 id）；`unread` 非法 → `[]` |
| 结构性错（未知 `kind`、`children<2`、`sizes` 与 `children` 不等长、size 非正或非有限） | **整份回落默认布局** | 一棵半坏的树没法安全渲染；宁可从默认开始 |
| **类型未注册的 tab** | **保留实例**，渲染一块"未注册"占位卡，插件晚到时**自动恢复** | 丢弃会连用户的状态一起丢；我们的 `window.orphan` 已经实现了这条 |
| 明确的一次性字段（落地行号、reveal 高亮集合） | **刻意不恢复** | 它们是"一次性的导航目标"，reload 把读者拽回几天前那一行比从头开始更糟 |
| **未读标记** | **刻意恢复** | 未读就是未读，它还要靠这个画那个点 |

**对我们的要求**：进程重启后布局要**逐像素**恢复（§8 的验收项），
所以第 6 段那份白名单必须**覆盖我们所有会变的字段** —— 漏一个字段的表现是
"改完没事，重启后打回原形"，而那种 bug 只会被用户发现。

## 6 · 画布（金融画布 / 画板）

画布是**一种窗口类型**，不是另一套系统：`home: 'canvas'`。

- **坐标系统**：世界坐标（`{ x, y, scale }` 视口 + 内容自己的世界矩形）。
  视口状态是窗口的 `meta`，随窗口一起持久化。
- **渲染分层**（自下而上）：网格/坐标轴 → 图表图层 → 标注图层（画板）→ 交互层。
  画板插件只注册**标注图层**，金融画布插件只注册**图表图层**——
  这样"在 K 线上画趋势线"不需要两个插件互相 import。
- **性能纪律**：视口变化走同一套 `createFrameBatcher` + 直写 DOM（CSS transform），
  **不进 React state**；只有"松手"时提交一次。这就是 better-sidebar 的分隔线模式在二维上的推广。
- **裁剪**：只渲染与视口相交的卡片。窗口数上限与虚拟化阈值写进配置，不做"无限"承诺。
- **`visible === false` 时必须停**：暂停行情订阅、暂停动画、暂停定时器。
  这一条在 [06 §2.3](./06-plugin-contract.md) 是**契约**，因为一个 12 窗口的工作台里
  只要有两个插件忽略它，整机就会一直满载。

## 7 · 我们**不做**什么（写下来是为了两年后不必重新论证）

| 不做 | 为什么 |
|---|---|
| 多显示器 / 跨浏览器窗口 | 架构上不可能：状态在 host、UI 在单一 document，几何全靠 `innerWidth/innerHeight`。要跨屏只能靠浏览器自身的多标签，而那会分裂 store。**明确列为非目标** |
| 改写宿主 DOM / 占宿主列 | §0.1 禁令 1、2。宿主已经收回过一次右列 |
| 拖到宿主列上停靠 | 同上。"拖出目标区域"是宿主的属地 |
| 无上限的窗口数 / 磁吸网格对齐 | better-sidebar 当年也把它们列为**非目标**。先把有限窗口做扎实 |
| 用 `!important` 抢宿主 z-index | §1 的 z 预算 |
| 把窗口几何塞进 `tab.meta` | `tab.meta` **无大小限制、无版本、无 schema**（`state.ts:43-45`、§4.3）：一个塞满 meta 的 tab 会让该会话整份布局写不进去。窗口几何走我们自己的 domain |

## 8 · 待你裁决

1. <a id="u-09"></a>**窗口层的 z 预算**（§1 的 10–19）。如果你希望浮窗能盖在 better-sidebar 面板之上，
   需要提到 26–29——但那意味着我们开始和宿主的层序谈判。我建议守住 10–19。
2. **几何落盘用像素还是归一化比例**。像素简单、可预测；归一化比例在换显示器后不跑偏。
   我建议**像素 + 渲染期 clamp**（同 `clampOrigin`），因为它与"帧坐标"一致且可人肉调试。
3. **`maximized` 的语义**：铺满承载面（我的方案）还是"脱离承载面、铺满整个 frame"。
   后者需要把窗口从 `shell.overlay` 里搬出来，代价是两套几何坐标系。我建议前者。
4. <a id="u-08"></a>**任务栏**（被最小化的窗口去哪）。我建议放在工作台面板底部一条，
   全局 scope 的窗口在每条任务栏都可见。这一条会牵动 §4 的交互，所以现在定比以后定便宜。
5. <a id="u-16"></a>**联动位的默认值**（§2.4）：我建议 `link` 默认 **true**（盯盘是主场景，
   "点哪只票所有图跟着走"是用户第一次打开时期望的行为），而"钉死"是一次显式操作。
   反过来（默认 false）会让新用户觉得"这个工作台是死的"。
