# 13 · 布局状态链路（含落盘）

> ⚠️ **状态：设计稿（2026-11-27 核对）。** 布局还没有落盘；本篇的 store / 键 / reducer /
> 去抖 / 逃生口都**不存在于代码**。读之前先看下面的 [现状校正](#现状校正2026-11-27)。
>
> 这份文件是 [04 §5](./04-window-manager.md) 的**实现级细化**：把"客户端布局状态的整条处理链路"
> （store → reducer → 序列化 → 落盘 → 反序列化 → 恢复 → 迁移 → 逃生口）写到**照着敲代码**的粒度。
>
> - **落点已定，不重新论证**：[04 §5.0](./04-window-manager.md) —— 布局进浏览器 `localStorage`，
>   自选/持仓/成交/数据源配置/dashboard 状态进宿主 storage domain。
> - **分片键已定（设计），不重新论证**：布局分片键是**工作区**（不是会话），只取
>   `global`（= 全部工作区）与 `workspace:<id>` 两种；`sessionId` 只是**解析工作区**的输入。
>   ⚠️ 代码的 `scopeKey()`（`scope.ts:79-83`）另有 `session:<id>` 一支 —— 它**不得**成为
>   布局分片键，只用于窗口/临时视图。
>   见 [04 §2.3](./04-window-manager.md) 与 [01 §1-D](./01-scope.md)。
> - **不变量已定**：**一个 tab 恰好属于一个容器**（某个 pane leaf 或某个浮窗），绝不两处同时持有
>   （[04 §2.6.7](./04-window-manager.md) 第 1 条）。
> - 与既有文档冲突时**以 04 与 09 为准**；我改过的口径逐条列在 [§16](#16--与既有文档的差异)。

## 现状校正（2026-11-27）

**这篇是设计稿，不是现状。** 读之前先分清三件事，否则会照着不存在的 API 写代码：

| 东西 | 现状（核实时点 2026-11-27） |
|---|---|
| 布局 store / `createLayoutStore` / `ScopeLayout` / §5 的 reducer 清单 | **不存在**。没有 `client/invest/layout.ts`。窗口状态是 [`invest/service.ts`](../../packages/dsh-invest/src/client/invest/service.ts) 里的**内存态** `ScopeState`（`{ activeInstrumentId, windows, snapshot, nextId, nextZ }`），reload 归零 |
| 布局键 `dsh-invest:layout:v1:<scopeKey>`、每分片 200ms 去抖、`?dsh-invest-reset` 逃生口、`flushAll` / `listLayouts` / 计数器播种 | **都不存在**。`src/` 里 `grep dsh-invest:layout` 只命中 `nav-storage.ts` 的一句注释（它把"图表布局"当作同层的邻居来类比，那个邻居并不在代码里） |
| 浏览器侧**真实存在**的 localStorage | `dsh-invest:nav:v1`（[`nav-storage.ts`](../../packages/dsh-invest/src/client/nav-storage.ts)）、`dsh-invest:path:v1`（[`path-storage.ts`](../../packages/dsh-invest/src/client/path-storage.ts)）、`dsh-invest:dataset:v1:<dataset>`（[`dataset-store.ts`](../../packages/dsh-invest/src/client/dataset-store.ts)，24h TTL / 40 键 / 256KB）。子插件另有 `dsh-invest-market:modules:v1`、`dsh-invest-market:datasets:v1`、`dsh-invest-watchlist:row-view`、`dsh-invest-watchlist:split:v1` —— 都**不是**布局 |
| 用户数据落点 | 宿主 storage domain 仍是代码里的实现：[`host/storage/domains.ts`](../../packages/dsh-invest/src/host/storage/domains.ts) 的 `INVEST_DOMAIN`（`dsh_invest`、`per-record`），`apply` 仍动态注入 `storageDomain`。15 的 D-17 是"决定退役"，**不是已删**；本文不重新论证它 |

**读法**：§0 的取材表与参照实现的行号仍然有效（那是**别人**的代码）；
凡是指向 `layout.ts`、`LAYOUT_KEY_PREFIX`、`LayoutStore`、`ScopeLayout` 的运行时语义，
都是**本设计的目标形状**，不是仓库里已有的文件/API。§1 与 §2 已就地标注，
§3–§16 按同一判据读（[§15](#15--验收清单) 的 20 条验收**一条都还没通过**）。

## 0 · 取材约定与术语

下文用短名引用取证源。**短名 → 完整路径**（凡"抄来的机制"都给短名 + 行号，按此表还原）：

| 短名 | 完整路径 | 是什么 |
|---|---|---|
| `state.ts` | `references/DSH-better-sidebar/src/client/state.ts` | 参照实现：store、全部纯 reducer、持久化、反序列化、计数器（1173 行） |
| `split-pane.tsx` | `references/DSH-better-sidebar/src/client/split-pane.tsx` | 参照实现：分隔条拖动 + 拖放 zone + 全挂载 |
| `frame-batcher.ts` | `references/DSH-better-sidebar/src/client/frame-batcher.ts` | 参照实现：每帧批处理原语（56 行） |
| `tab-content-memo.ts` | `references/DSH-better-sidebar/src/client/tab-content-memo.ts` | 参照实现：memo 的**显式 key 列表** |
| `OrphanedTab.tsx` | `references/DSH-better-sidebar/src/client/OrphanedTab.tsx` | 参照实现：类型未注册时的占位卡 |
| `free-window.md` | `references/DSH-better-sidebar/docs/plans/2026-08-23-free-window-design.md` | 参照实现**已删除**的浮窗设计（数据模型与 sanitize 取舍） |
| `DockSurface.tsx` | `references/deepseek-harness/packages/client/ui-dockkit/src/components/DockSurface.tsx` | 宿主的分栏承载面 |
| `dock-types.ts` | `references/deepseek-harness/packages/client/ui-dockkit/src/contract/types.ts` | `DockSurface` 的布局模型（`LayoutState` / `LayoutOp`） |
| `dock-adapter.ts` | `references/deepseek-harness/packages/client/ui-dockkit/src/contract/adapter.ts` | `DockSurface` 的对外契约（`DockIntents` / `DockLabels`） |
| `dock-constraints.ts` | `references/deepseek-harness/packages/client/ui-dockkit/src/engine/constraints.ts` | 交互上限与几何（`MAX_DOCK_PANES` / `clampSizes` / `zoneAt`） |
| `dock-controller.ts` | `references/deepseek-harness/packages/client/ui-dockkit/src/engine/controller.ts` | `DockController`：意图层的有状态嵌入 |
| `dock-initial.ts` | `references/deepseek-harness/packages/client/ui-dockkit/src/engine/initial.ts` | `createIdMinter` / `createInitialState` |
| `dock-planner.ts` | `references/deepseek-harness/packages/client/ui-dockkit/src/engine/planner.ts` | 纯决策函数（`planSplitPane` / `planDropTab` / …） |
| `TabPanel.tsx` | `references/deepseek-harness/packages/client/ui-dockkit/src/components/TabPanel.tsx` | 一个 pane 的 tab 条与正文 |
| `TabLayout.tsx` | `references/deepseek-harness/packages/client/ui-dockkit/src/components/TabLayout.tsx` | `DockLayout` 的稳定 tab 容器（含保留策略） |
| `PaneTree.tsx` | `references/deepseek-harness/packages/client/ui-dockkit/src/components/PaneTree.tsx` | 递归的 docked 树 + 分隔条 |
| `FloatLayer.tsx` | `references/deepseek-harness/packages/client/ui-dockkit/src/components/FloatLayer.tsx` | dockkit 自己的浮层 |

我们的既有代码（**只读，用来对齐命名**）：

| 短名 | 完整路径 |
|---|---|
| `scope.ts` | `packages/dsh-invest/src/client/invest/scope.ts` |
| `service.ts` | `packages/dsh-invest/src/client/invest/service.ts` |
| `frame-batch.ts` | `packages/dsh-invest/src/client/frame-batch.ts` |
| `shape.ts` | `packages/dsh-invest/src/host/storage/shape.ts` |
| `domains.ts` | `packages/dsh-invest/src/host/storage/domains.ts` |
| `store.ts` | `packages/dsh-invest/src/host/storage/store.ts` |
| `window-layer.tsx` | `packages/dsh-invest/src/client/invest/window-layer.tsx` |

术语（与 [04 §2.6](./04-window-manager.md) 一致）：

| 术语 | 含义 |
|---|---|
| **scopeKey** | 布局分片的键：`global` 或 `workspace:<id>`（`scope.ts:79-83` 的编码，只取前两支） |
| **pane / leaf** | 平铺容器：一个 tab 组 + 一个活动 tab（`Leaf`） |
| **split** | 递归的二分/多分节点，带分数 `sizes` |
| **浮窗 / float** | 另一种容器：一个 tab + 帧坐标几何 + 呈现状态 |
| **布局** | 一个 scopeKey 的整份状态（树 + 浮窗 + 活动 pane + 计数器 + 版本） |
| **落盘** | 把整份布局 `JSON.stringify` 写进 `localStorage` 的那一项 |

---

## 1 · 范围与落点

### 1.1 两条路各自装什么

**状态列才是现状**；"设计目标"的那些行没有对应代码。

| 内容 | 落点 | 键 | 状态（2026-11-27） |
|---|---|---|---|
| 分栏树、浮窗、活动 pane、每个 pane 的 tab 列表与活动 tab、`unread`、计数器、格式版本 | **浏览器 `localStorage`** | 设计为 `dsh-invest:layout:v1:<编码后的 scopeKey>` | **设计目标，未实现**。窗口只在内存（`service.ts` 的 `ScopeState`），reload 丢 |
| 一级导航的顺序与显隐 | **浏览器 `localStorage`** | **`dsh-invest:nav:v1`**（全局一份，不按 scopeKey 分片） | **已实现**：`nav-storage.ts` 的 `NAV_STORAGE_KEY`；payload 是 `{ schemaVersion: 1, pages: [{ id, position, visible, updatedAt }], updatedAt }`；读/写/探测三处都 try/catch，不可用时 `available:false` |
| 上次停在哪个一级页面 | **浏览器 `localStorage`** | **`dsh-invest:path:v1`** | **已实现**：`path-storage.ts`，值就是一个页面 id 字符串；读不到按"没有记录"、写不进不打断切页 |
| dataset 最后一帧快照 | **浏览器 `localStorage`** | **`dsh-invest:dataset:v1:<dataset>`**（key 内部按 dataset + 参数身份） | **已实现**：`dataset-store.ts` 的 `SNAPSHOT_PREFIX`；24h TTL / 40 键 / 256KB / 250ms 延迟写。它是**加速层**，读写失败静默，不改变 store 语义 |
| 自选、持仓、成交、数据源配置、dashboard 状态 | **宿主 storage domain**（`INVEST_DOMAIN`，`domains.ts:151-165`） | `recordKey(toRecordKey(...))`（`domains.ts:95-98`） | **代码里已实现四张表**：`watchlist` / `fills` / `holdings` / `providers`（`per-record`）；**dashboard 状态还没有表**。⚠️ 15 的 D-17 决定退役、**实现尚未撤除** |

### 1.2 为什么这么分："丢了不致命" vs "丢了不可恢复"

> **这一段是选型论证**（布局还没落盘，所以下面说的是"如果落盘该放哪"）。

这是唯一的判据，不是风格问题（[04 §5.0](./04-window-manager.md) 三条理由）：

1. **布局丢了不致命，重建很便宜。** 布局描述的是"我这次怎么看"：重开几个 tab 就回来了。
   而自选与持仓丢了**不可恢复**，所以它们必须进宿主、必须跨浏览器、必须进备份。
2. **布局从 [U-07](./08-engineering.md#u-07) 上解绑。** 放进宿主 domain 会把"窗口摆哪儿"绑在
   那条还没通的 client→host 通道上；放进 `localStorage`（同步）今天就能落地。
3. **反面对照是 dsh-git**：它把所有东西塞进一个宿主单文档，自己实测 96 KB、每次写重写全文，
   作者已在设计文档里判定要改成 `per-record`（[04 §5.1](./04-window-manager.md) 引）。

**还有一条硬理由（本文补的，标（推断））**：**数据源配置必须在 host 半可读**。
取数发生在 host 半（[05 §1](./05-data.md) 的分层），而 `localStorage` 只有浏览器半能读。
所以 `providerConfig` 不可能进 `localStorage` —— 这不是偏好问题，是能力问题。
推断理由：`domains.ts:150-160` 的 `providers` 表与 `providerKey()`（`domains.ts:90-93`）
明确把 provider id 放进宿主记录键，而 [12 §2.2](./12-user-data.md) 说 `providerConfig` 的
`credentialsRef` 是给 host 半用的；两者都要求这份数据在宿主侧。

### 1.3 `localStorage` 的代价，逐条写清

> **现状只有三项真的付这些代价**（nav / path / dataset 快照）；下面按"布局若落这里"评估。

| # | 代价 | 具体表现 | 对策（本文对应小节） |
|---|---|---|---|
| 1 | **与所有插件共享同一个源** | 同一个 origin 下所有插件的 `localStorage` 是同一个命名空间。别人的键与我们撞车是**静默**的：后写覆盖先写 | key 必须自带命名空间 `dsh-invest:layout:v1:`（[§3](#3--两套键规则别混)）；清理只删我们前缀下的键（[§12](#12-逃生口)） |
| 2 | **~5MB 配额**（per origin） | `setItem` 抛 `QuotaExceededError`；写失败**不报错**（参照实现就只有一个空 `catch`：`state.ts:1127-1132`） | 去抖（[§6](#6-落盘机制)）限制写入频率；写失败**必须报一次警**（[§14](#14-失败与诊断)）；不重试、不降级成半份 |
| 3 | **不进用户数据目录** | 备份/迁移/换机器都不带它；清浏览器缓存即丢；换浏览器即丢 | 明确告诉用户"布局跟着这台机器，不跟着账号"（[04 §5.0](./04-window-manager.md) 的 ⚠️）。**这条要在设置页里有一句可断言的文案**（[§15](#15-验收清单) 第 14 条） |
| 4 | **隐私模式/被禁用时不可用** | 访问 `localStorage` **本身**就可能抛（`SecurityError`）；连 `getItem` 都不安全 | `getItem` / `setItem` / `removeItem` **三处**都要 `try/catch`（参照实现逐处包住：`state.ts:674-680`、`:682-694`、`:1127-1132`）；不可用时视为 `persistent: false`，等价于"这台机器不记布局"（[§6](#6-落盘机制)） |
| 5 | **同步 API：写盘会阻塞主线程**（推断） | 一份 12 窗口的布局 JSON 大概几十 KB；`setItem` 是同步的，拖动分隔条时若每帧都写就是每帧一次主线程阻塞 | 与"几何不进 React state / 松手才提交"同一条纪律（[04 §4](./04-window-manager.md)）：**拖动期间一次盘都不写**，提交后才进 200ms 去抖（[§6](#6-落盘机制)）。推断理由：参照实现把"零 react state + 松手提交"和"200ms 去抖"叠在一起用（`split-pane.tsx:36-48`、`state.ts:1117-1132`） |
| 6 | **它没有 schema、没有版本机制** | 它只是一串字符串。写进去什么就是什么；坏数据不会被介质拒绝 | `version` 必须我们自己写在 payload 里，兼容策略也全在我们（[§10](#10-版本与迁移)）。对照：宿主 storage domain 是**按记录**做版本检查的，不在列表里的记录**直接丢弃**（`domains.ts:22-27`） |
| 7 | **它不参与"单用户本地优先"叙事** | [U-06](./04-window-manager.md#u-06) 当初的推荐是"布局进宿主 domain"，理由之一正是这条 | **[U-06](./04-window-manager.md#u-06) 已被 [04 §5.0](./04-window-manager.md) 推翻**（"那条作废"）。差异清单见 [§16](#16--与既有文档的差异) |

---

## 2 · 数据形状

> **状态：设计目标（未落地）。** 下面这份接口**不是现有代码**：`layout.ts` 不存在，
> `ScopeLayout` 也没有运行期实例。现在的形状只有
> `service.ts` 的 `ScopeState = { activeInstrumentId: InstrumentId | null,
> windows: readonly InvestWindow[], snapshot: WorkbenchSnapshot, nextId: number, nextZ: number }`
> —— 一个**扁平窗口数组**，没有 tree / floating / activePane / counters / version。
> 落盘要做的第一件事就是把它换成下面的树 + 浮窗模型（迁移代价见 [§10](#10-版本与迁移)）。

设计目标：把下面的接口直接抄进 `packages/dsh-invest/src/client/invest/layout.ts`
（纯数据 + 纯函数，不 import React；照 `scope.ts:20-21` 的分文件理由）。
命名对齐既有代码：`tab` 用 `Tab`，容器 id 用 `string`，不要引入第二个 `InvestWindow`。

```ts
/** 落盘载荷的格式版本。语义见 §10，改动代价见 §10 的"不写迁移的后果"。 */
export const LAYOUT_VERSION = 1

/** localStorage 键的命名空间段。键级版本与 payload 里的 version 是**两个**东西（§10）。 */
export const LAYOUT_KEY_PREFIX = 'dsh-invest:layout:v1:'

/**
 * 一个 tab 实例。**只存数据**：不放 icon、不放组件、不放回调
 * （[04 §2.5.1](./04-window-manager.md) 的两层模型）。
 */
export interface Tab {
  /** 实例 id。**本地**的、可被 re-id 的；不是跨设备身份（§11）。 */
  id: string
  /** TabTypeDescriptor.id。**开放集**：未注册时渲染占位卡（§9）。 */
  type: string
  /** 标题。必须落盘：占位卡在类型不在时只能靠它显示（§9）。 */
  title: string
  /**
   * 实例私有的、JSON 可序列化的状态，由类型插件拥有。
   * 我们**不做 schema 校验**：它已经过 JSON.parse ⇒ 天生可序列化（§7）。
   * ⚠️ 无大小限制、无版本、无 schema（[04 §7](./04-window-manager.md) 明令：
   * 绝不把窗口几何塞进 meta）。
   */
  meta?: unknown
}

/** 平铺容器：一个 tab 组。 */
export interface Leaf {
  kind: 'leaf'
  /** pane id，与 split id、float id 共用**一个 scope 内**的 id 空间。 */
  id: string
  /** 有序的 tab 列表：数组序 = tab 条上的显示序。 */
  tabs: Tab[]
  /** 活动 tab 的 id；`null` = 这个 pane 没有活动 tab（空 pane 或刚被清）。 */
  active: string | null
}

/** 递归的分栏节点。 */
export interface Split {
  kind: 'split'
  id: string
  /** 'row' = 左右分（横向排列）；'col' = 上下分（纵向排列）。 */
  dir: 'row' | 'col'
  /** 分数，与 `children` **等长**、每项 **> 0**、**和为 1**（[04 §2.6.7](./04-window-manager.md) 第 2 条）。 */
  sizes: number[]
  /** **至少两个孩子**；一个孩子的 split 必须被提升成那个孩子（§5 的 `removeLeafAt`）。 */
  children: SplitNode[]
}

export type SplitNode = Leaf | Split

/** 浮窗的呈现状态。`minimized` 的语义见 §5 的 `minimizeFloat`。 */
export type FloatState = 'normal' | 'minimized' | 'maximized'

/** 浮窗：另一种容器。 */
export interface FloatRecord {
  id: string
  /**
   * 浮窗**拥有**这个 tab（不是引用它）。
   * 这就是"一个 tab 恰好属于一个容器"的落点：搬移是**移动**，不是复制
   * （`free-window.md:39-45` 的 `tab: SidebarTab // 移动语义：浮窗拥有 tab，pane 不再持有`）。
   */
  tab: Tab
  /** **帧坐标**像素（[04 §2.1](./04-window-manager.md)），不是视口坐标。 */
  geometry: { x: number; y: number; w: number; h: number }
  state: FloatState
}

/** 每个 scope 一份的 id 计数器（§11）。按前缀**分开**记。 */
export interface LayoutCounters {
  nextPane: number
  nextSplit: number
  nextTab: number
  nextFloat: number
}

/** 一个 scopeKey 的整份布局。落盘的就是它。 */
export interface ScopeLayout {
  /** 格式版本。sanitize 的**第一道**判定（§7、§10）。 */
  version: number
  /** 平铺的那一套。**恒存在**（至少一个 leaf）。 */
  tree: SplitNode
  /**
   * 浮动的那一套。**数组序 = 层叠序（末位最上）**。
   * 为什么不另存一个 `z`：数组序已经是权威，两个真源必然漂移；
   * 参照实现的 `raiseFloat` 就是"把元素移到末尾"
   * （`free-window.md:45` 的 `数组序 = 层叠序`、`:48` 的 `raiseFloat`）。
   */
  floating: FloatRecord[]
  /**
   * 新开 tab 的**接收 pane**（"用户最后碰过的那个 pane"）。
   * 顶部一个游标，**不是**每个 leaf 上的一个布尔位：见下。
   */
  activePane: string | null
  /**
   * 未读 tab 实例 id 的集合（**刻意恢复**，§8）。
   * 语义：这个 tab 自上此被看过以后内容变了（新推送/新成交/新公告）。
   */
  unread: string[]
  /** 计数器。落盘是为了让 reload 后的新 id 不与持久化里的 id 撞车（§11）。 */
  counters: LayoutCounters
}
```

### 2.1 每个字段为什么在这个位置

| 字段 | 位置 | 为什么在这（而不是别处） |
|---|---|---|
| `activePane` | **layout 顶层** | 它是一个**游标**，不是任何 leaf 的属性。若挂在每个 leaf 上（`focused: boolean`），就有 N 份副本，而它们必然在某个操作后互相矛盾（谁负责清掉别人的位？）。参照实现同样放在顶层（`state.ts:69-70`），并且 `activateTab` 顺手写它（`state.ts:352-357`）。[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 的落点语义（新开 tab 进**当前焦点 pane**）需要**恰好一个**游标 |
| `activePane` 的**陈旧值** | 载入与打开时**校验** | 一个 pane 可能被塌缩掉，此时游标悬空。参照实现的做法是"载入时校验、不在树里就回落 `firstLeaf`"（`state.ts:749-753`），我们照抄，并在 `openTab` 里**再校验一次**（§5） |
| `floating` 是**数组** | layout 顶层 | 浮窗**不参与 tree**：它不是"浮起来的 pane"，而是并列的容器列表（[04 §2.6.7](./04-window-manager.md) 第 4 条）。⚠️ 与 dockkit 的模型不同（[§13](#13--与-docksurface-的接缝)） |
| `sizes` 在 split 里 | 树节点内 | 它必须**随父容器缩放**（用户把侧栏拖窄，各栏跟着变），所以只能是分数；像素化的 pane 在容器缩放时错位（[04 §2.6.3](./04-window-manager.md)） |
| `geometry` 在 float 里 | 浮窗内 | 它**不属于任何容器**，分数对浮窗没有意义（同上）。**树里不存像素、浮窗里不存分数**是两条独立的禁令 |
| `state` 在 float 里 | 浮窗内 | "最小化/最大化"只对浮窗有意义（pane 没有自己的呈现状态，它的活动 tab 有） |
| `Tab.title` | 落盘 | 类型不在时占位卡要显示它（`OrphanedTab.tsx:17` 用 `tab.title`） |
| `Tab.type` | 落盘 | 它是**全局稳定**的类型 id，插件靠它认领（`state.ts:811-813`）。而 `Tab.id` 是**本地**的、可被 re-id（§11）。两者不要混 |
| `Tab.meta` | 落盘（**无 schema**） | 它让"嵌套导航"不必有"tab 里再套 tab"的 API：内容组件自持选择并把它持久化进 meta（[04 §2.5.7](./04-window-manager.md) 末行） |
| `version` | layout 顶层 | `localStorage` 没有版本机制（[§1.3](#13-localstorage-的代价逐条写清) 第 6 条），所以版本必须是我们自己的第一道判定 |
| `counters` | layout 顶层 | 它随分片走：**每个 scope 的 id 空间独立**（[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 尾）。共享一只模块级计数器正是参照实现最贵的那个坑（`state.ts:107-112` + `:121-128`） |
| `unread` 在 layout 顶层（**不是**树里） | 顶层 | 未读是"实例被看过没有"，与它在哪个容器无关；而且它必须跨"tab 搬家"存活（搬到浮窗不应把未读抹掉）。参照实现按 **type** 记账（`state.ts:81-89`），我们按**实例** —— 理由与差异见 [§8](#8-刻意不恢复--刻意恢复的字段) |
| **没有** `z` | — | 见 `floating` 那一行：数组序即层序 |
| **没有** `line` / `revealed` / 搜索框输入 | — | 刻意不落盘，见 [§8](#8-刻意不恢复--刻意恢复的字段) |
| **没有** `activeInstrument` | — | 它属于 dashboard/视图状态，进宿主 domain（[§16](#16--与既有文档的差异) 第 9 条）；`service.ts:435-440`（`setActiveInstrument`）现在是内存态 |

### 2.2 一条形状纪律

**`ScopeLayout` 里只有可 JSON 往返的数据。** 判据很硬：payload 会过一遍
`JSON.stringify` / `JSON.parse`，所以 `undefined`、`Map`、`Set`、函数、`Date`、
循环引用**一律不允许**。`meta` 是唯一我们不做 schema 校验的字段，但它的
"可序列化"由**它已经过 `JSON.parse`** 天然保证（`state.ts:824-826` 的逐字理由：
`the persisted value already went through JSON.parse, so it is inherently serializable`）。

---

## 3 · 两套键规则，别混

**这是最容易做错的一处**：布局的键与用户数据的键**各有各的规则**，而且**同一个 `scopeKey`
在两边长得完全不一样**。

> **状态：布局那一列是设计稿。** 现状只实现了用户数据那一列（宿主 domain，代码在
> `host/storage/`）；`localStorage` 侧真实存在的键是 `dsh-invest:nav:v1` /
> `dsh-invest:path:v1` / `dsh-invest:dataset:v1:*`，都不是布局。

| | 布局（`localStorage`，设计） | 用户数据（宿主 storage domain，已实现） |
|---|---|---|
| 键由谁定 | **我们自己**（`localStorage` 对键没有字符集限制） | **宿主**：`domain` + `table` + `per-record` 布局的 `SAFE_KEY_RE` |
| 我们的键形态 | 设计为 `dsh-invest:layout:v1:<编码后的 scopeKey>`（[04 §5.0](./04-window-manager.md) 定稿，未实现） | `recordKey(toRecordKey(tableName, ...parts))`（`domains.ts:95-98`） |
| 字符集约束 | 无（但**必须**自加命名空间，见下） | `^[a-zA-Z0-9_-]+$` —— `shape.ts:46` 的 `RECORD_KEY_RE`（宿主后端的 `SAFE_KEY_RE`） |
| 编码方案 | `encodeURIComponent(scopeKey)`（推断） | `toRecordKey`：`JSON.stringify(parts)` → UTF-8 → **十六进制**（`shape.ts:61-66`） |
| 为什么需要编码 | 键格式用 `:` 分段，而 `scopeKey` 里也有 `:`；不编码就无法"按前缀枚举我们的分片并反解出 scopeKey" | 介质上的标识符**只允许** `[a-zA-Z0-9_-]`，而路径、`:`、`.`、`@` 全不合法（`shape.ts:20-31`） |
| 编码必须**单射**吗 | 要（我们按前缀枚举 + 反解） | **要**，而且理由更硬：把非法字符换成 `-` 会让 `a@b` 与 `a-b` 撞进同一个键，而撞键的表现是**两条记录互相覆盖**（`shape.ts:24-25`） |
| 不合法的后果 | 不报错，只是与别人的键撞车（**静默**） | 写之前就被我们的 `recordKey` **抛**（`shape.ts:171-181`）；后端也会拒 |
| 记录粒度 | **一个 scope 一条** `localStorage` 项（整份 JSON） | **一条记录一个文档**（`layout: 'per-record'`，`domains.ts:154`） |
| 坏数据的后果 | 我们自己的 sanitize 决定（[§7](#7-反序列化白名单逐字段)） | 版本不在 `version ∪ compatibleVersions` 里 ⇒ **宿主直接丢弃该记录**（`domains.ts:22-27`） |

### 3.1 同一个 `scopeKey` 在两边

`scopeKey = workspace:01H...`（布局侧仍是设计键，尚无写入者）：

| 侧 | 键 |
|---|---|
| 布局（设计） | `dsh-invest:layout:v1:workspace%3A01H...`（**人能读**，去掉前缀就是 scopeKey 的 URI 编码） |
| 用户数据（已实现） | `toRecordKey('watchlist', '01H...')` = `5b2277617463686c697374222c22303148...`（**人读不出来**，而且分隔符语义消失了 —— JSON 数组编码天然无歧义，`shape.ts:52-60`） |

⇒ **同一个 scopeKey，一边可读、一边是十六进制。这不是不一致，是两套介质的规则不同。**
诊断工具要能两边都反解：布局侧是 `decodeURIComponent`，用户数据侧是 `fromRecordKey`
（`shape.ts:77-83`，它自己也写着"仅用于排查与测试"）。

### 3.2 三条硬规矩

1. **绝不要把布局 key 塞进宿主 storage domain**，也不要为了"统一"给 `localStorage`
   的键加上宿主那套字符集限制：没必要，而且 `:` 段分隔是有用的。
   依据：[04 §5.0](./04-window-manager.md) 已把布局定在 `localStorage`。
2. **绝不要把 `toRecordKey` 的十六进制用在 `localStorage` 上**（键没法人肉调试）。
3. ⚠️ **用户数据表目前还没有"工作区"这一段。** `watchlistKey(instrument, venue)`
   （`domains.ts:63-65`）与 `holdingKey`、`fillKey`、`providerKey` 的复合键里**没有 workspace**，
   而 [05 §10.1](./05-data.md) ④ 要求"存储只能靠记录键分区"、
   [12 §5](./12-user-data.md) 也把"按工作区分区"列为必须。
   这**不是本文的范围**，但落地时**不要用布局那套 `encodeURIComponent` 去补它** ——
   必须加进 `toRecordKey(...parts)`（顺序有意义），否则两个编码体系会开始互相渗透。

---

## 4 · Store 契约

> **状态：设计目标。** 没有 `LayoutStore` 实现；现在只有
> `invest/service.ts` 的 `ScopeState` + `getSnapshot`/`subscribe`（"每 activation 一个实例、
> 引用稳定、逐 listener 隔离"三条已在，但方法名与下面不同）。

### 4.1 形状

```ts
/** 发布给 React 的那一份。`layout` 为 `undefined` = 当前没有作用域（不画任何布局）。 */
export interface LayoutSnapshot {
  readonly scopeKey: string | undefined
  readonly layout: ScopeLayout | undefined
}

export interface LayoutStore {
  /** 当前快照。**同一份布局上连续两次调用必须返回同一个引用**。 */
  getSnapshot(): LayoutSnapshot
  /** 订阅变更。返回 disposer。 */
  subscribe(listener: () => void): () => void

  /** 活跃分片上的纯 reducer。**返回同引用 = 无变化**。 */
  reduce(reducer: (layout: ScopeLayout) => ScopeLayout): void
  /** 定向写：改**指定的**分片并落盘，**不切快照、不通知**。 */
  reduceFor(scopeKey: string, reducer: (layout: ScopeLayout) => ScopeLayout): void

  /** 切分片（命中缓存是 O(1)；`undefined` = 没有作用域）。 */
  focusScope(scopeKey: string | undefined): void
  /** 载入一个分片：**先播种计数器、再 sanitize**。纯读+内存，**不写盘**。 */
  hydrate(scopeKey: string): ScopeLayout
  /** 立刻落盘（取消 200ms 去抖）。`flush()` 只写活跃分片。 */
  flush(scopeKey?: string): void
  /** 抛弃挂起的去抖定时器并落盘一切（卸载路径用）。 */
  flushAll(): void
  /** 只读的跨分片视图（任务栏、诊断）。**未访问过的分片缺席**。 */
  listLayouts(): ReadonlyMap<string, ScopeLayout>
  /** 逃生口（§12）：丢弃一个分片的持久化副本并用默认布局。 */
  resetScope(scopeKey: string): void
  /** 最近一次写盘失败的原因；`null` = 一切正常（§14）。**不进 layout**。 */
  lastWriteError(): string | null
  /** 清理：清全部 timer、清 listeners。之后所有 reduce 必须是无操作。 */
  dispose(): void
}

/** 由 `apply` 调一次，实例当 prop 传下去。**没有模块级单例**。 */
export function createLayoutStore(options: LayoutStoreOptions): LayoutStore
```

`LayoutStoreOptions` 至少要有两样**注入**（都是为了让"每帧/每次写盘"这类性质可在
jsdom 里被断言）：`storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>`
（默认 `window.localStorage`，测试传一个**可数的假存储**）与
`now?: () => number`（去抖用；测试传可控时钟）。这条与我们的
`frame-batch.ts:22-24` 同一条纪律：**调度器必须注入**（"没有默认值会让这条性质只能在真浏览器里被验证"）。

### 4.2 每个方法必须守的不变量

| 方法 | 语义 | 必须守的不变量 |
|---|---|---|
| `getSnapshot` | 读当前发布值 | **引用稳定**：同一份布局上连续两次读返回**同一引用**。`useSyncExternalStore` 靠引用相等判断"有没有变"，每次读都新建对象会让 React 永远认为在变（无限重渲染）。依据：`service.ts:11-14` 文件头第 3 条；`state.ts:1022-1024` |
| `subscribe` | 注册 listener | ① 返回 disposer（重复调用安全）；② `notify()` **逐 listener try/catch** —— 一个插件读错字段抛错不得中断其余 listener，更不得沿 React 提交流冒泡把整个界面换成错误条。依据：`state.ts:1136-1161`（它记着真实事故）+ 我们已有同款 `service.ts:238-246` + [04 §3.1](./04-window-manager.md) |
| `reduce` | 活跃分片变更 | ① reducer 返回**同一引用** ⇒ **不落盘、不通知**（`state.ts:1067-1082`）；② 所有 reducer 必须 identity-preserving，"未知 id / 改不存在的 tab"这类严格无操作路径**必须**能返回原引用；③ `reduce` 在没有作用域时是**无操作**（不是抛错） |
| `reduceFor` | 定向写非活跃分片 | ① **不切快照、不通知 UI**（"往别的工作区开一个 tab"靠它，`state.ts:1084-1115`）；② **计数器只升不降**：播完 `Math.max(当前, 调用前的值)`（`state.ts:1098-1111`）；③ 命中缓存要重新播种 |
| `focusScope` | 切分片 | ① 命中缓存 **O(1)**（不重新解析 JSON、不 sanitize）；② 切走**不写盘**（200ms 后该分片自己的 timer 会写，而 timer 是 per-scope 的，不会被取消 —— 见 `state.ts:936-955`）；③ `focusScope(同一个 key)` 是无操作（不通知）；④ 载入失败也**不写盘** |
| `hydrate` | 载入一个分片 | ① **先播种计数器、再 sanitize**（`state.ts:686-689`，理由见 §11）；② **纯读 + 内存**：绝不写盘、绝不置 dirty；③ 坏 payload ⇒ 用默认布局，**但保留磁盘上那份**（§10、§12）；④ 被 `resetScope` 覆盖期间不读盘（§12） |
| `flush` | 立刻落盘 | ① 只在 dirty 时写（同内容短路，见 [§6](#6-落盘机制)）；② flush 后该分片不再有挂起 timer；③ 写失败**不抛**，记进 `lastWriteError`（§14） |
| `flushAll` | 全部落盘 | 同上，对每个 dirty 分片各做一次；用于卸载/页面隐藏 |
| `listLayouts` | 只读跨分片视图 | ① **只读**：它返回的 map 是内部引用的拷贝或只读视图，调用方不得改（`state.ts:1058-1065` 的 YAGNI 取舍逐字照抄：**未访问过的分片缺席**）；② 读它**不得**置 dirty、不得触发 hydrate |
| `resetScope` | 逃生口 | ① **先清该分片的挂起 timer**，否则被删掉的那份会被 200ms 后写回（§12 第 2 条）；② 只删**我们前缀下**的那一个键，绝不 `localStorage.clear()`；③ 保留"重置模式"直到参数消失（§12） |
| `dispose` | 清理 | ① 清全部 timer；② 清 listeners；③ **之后所有 reduce 是无操作而不是抛错**（卸载与 React 提交的顺序不保证）。落盘的最后一笔由**调用方**在 dispose 之前 `flushAll()`（卸载路径见 [§6](#6-落盘机制)），因为 store 不该擅自假设它还有写盘的权力 |
| `lastWriteError` | 诊断读数 | 它**不进** `ScopeLayout`：诊断状态不该被落盘（否则"上次写失败"会被写进下一次成功写盘的内容里，永远洗不掉） |

### 4.3 单一真源与生命周期

- **单一真源是 store 实例**，不是 React state、不是模块级单例。
  `apply` 调一次 `createLayoutStore()`，实例当 prop 传下去。
  依据：`state.ts:1164-1173` 逐字（`No module-level singleton: the store's lifetime belongs to
  the plugin activation, exactly like the official createXXXStore() factory rule`）
  + [04 §2.5.2](./04-window-manager.md)。
- React 侧一律 `useSyncExternalStore(store.subscribe, store.getSnapshot)`
  （`state.ts:1149-1151` 的注释提到 React 自己的 `useSyncExternalStore` 回调就挂在同一个 listener 循环里）。
- **生命周期挂在插件激活上**：`apply` 里 `ctx.effect(() => { … return () => { store.flushAll(); store.dispose() } })`。
- ⚠️ **快照必须把 `scopeKey` 一起带上**：于是"切工作区"这件事本身会让消费者重渲染，
  而不需要每个消费者自己订阅第二次。依据：`state.ts:641-651` 的 `SidebarSnapshot`
  把 `sessionId` 与 `state`（还有 prefs）**装在同一个快照里**，理由逐字写着
  "Carried IN the snapshot (not a separate subscription) so … changes re-render the consumers"。

### 4.4 与现有 `service.ts` 的接缝（**仍未拍板**）

**现状（2026-11-27）**：没有 `LayoutStore`，所以下面说的"两处权威状态"还不存在 ——
权威只有 `service.ts` 一处。真正要拍板的是**引入布局 store 时**怎么处理它：
`ScopeState.windows` 要么搬进 `ScopeLayout.tree/floating`，要么就永远只做浮窗（不引入 pane）。
这份建议仍然有效，但"开工前必须拍板"这个节点**还没到**。

具体地，`service.ts` 的 `ScopeState`（`service.ts:133-142`）自己持
`windows: readonly InvestWindow[]` + `nextId` + `nextZ` + `snapshot.version`，
而本文的布局真源是 `tree + floating`。一旦落地就是**两处权威状态**，正是
[08 §5](./08-engineering.md) 点名的那条反模式（"两个地方各存一份权威状态 ⇒ 两套持久化互相打架"）。

我的建议（**（推断）**，理由随后）：

1. **真源搬到 `LayoutStore`**（本文的 `tree + floating`）。
   `service.ts` 的 `ScopeState.windows` **不再存在**。
2. **契约面不动**：`openWindow` / `closeWindow` / `focusWindow` / `updateWindow`
   仍是 `InvestWorkbenchServiceLike` 上的名字（[06 §2](./06-plugin-contract.md) 与
   `types.ts:335` 已经把它写给子插件了，改契约面的代价更大），但内部实现变成
   "描述符 → 实例 → `store.reduce(openTab / closeTab / …)`"的薄封装。
3. **`WorkbenchSnapshot` 从布局派生**：`windows` 由 `allLeaves(tree).flatMap(leaf => leaf.tabs)`
   与 `floating.map(f => f.tab)` 按容器序拼出，`version` 用布局的版本号
   （`service.ts:265-274` 的 `commit` 目前既当"变更计数"又当"registryVersion"，
   见 `service.ts:284-289` 的 `onRegistryChange`）。**仍然只发一次通知**，不要变成两跳。

推断理由：`service.ts:177-180` 的 `InvestWorkbenchService` 是**已公开的服务面**
（[06 §2.3](./06-plugin-contract.md) 的 `WindowComponentProps.invest` 就指向它），
而 [04 §2.5.1](./04-window-manager.md) 的两层模型（实例只存数据 / 类型才是注册对象）
恰好允许"服务面不动、真源搬家"。这条不拍板的后果是**每个 reducer 都要写两遍**，
而且两份状态会在 reload 后漂移。

---

## 5 · reducer 清单

> **状态：设计稿。** 下面 20 条 reducer 一条都不存在；`layout.ts` 不是现有文件。
> 现有的窗口操作是 `service.ts` 的 `openWindow` / `closeWindow` / `focusWindow` /
> `updateWindow` / `setActiveInstrument`（扁平数组，没有 tree/floating）。

全部是**纯函数** `(layout, …) => ScopeLayout`，**设计目标文件**是 `layout.ts`，逐条可单测。
"同引用 = 无变化"是**每一条**都要守的兜底（不重复写）。

> 落点语义按 [04 §2.6.9](./04-window-manager.md) 尾的裁定：**新开 tab 进当前焦点 pane**
> （照它注释那一句，**不**照它的实现 —— 它的 `openTabInBottomPane` 永远落 `firstLeaf`，
> 还顺手把 `activePane` 改写成它，`state.ts:424-440`）。

| # | reducer | 语义（一句话） | 必须守的不变量 | 依据 |
|---|---|---|---|---|
| 1 | `openTab(layout, tab)` | 把 `tab` 放进**当前焦点 pane**，设为该 pane 的活动 tab | ① 落点 = `activePane`，**先在树里校验**，陈旧就回落 `firstLeaf`；② **同 id 已存在**（树或浮窗）⇒ 只做"激活 + 置顶"，**不新增**；③ 一次 open 只落进**一个** pane；④ 返回的 `activePane` 必须真的在树里 | `state.ts:426-430`（id 安全网）+ [04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 尾 |
| 2 | `closeTab(layout, containerId, tabId)` | 从容器里移除 tab | ① 该容器空了 ⇒ pane 走 `removeLeafAt`（塌缩）、浮窗**整窗移除**；② `active` 改成"列表里最后一个"或 `null`；③ 若 `activePane` 指向被塌缩的 pane ⇒ 回落 `firstLeaf`；④ **没有一个 pane 时不能塌缩**（`removeLeafAt` 在根 leaf 上只清空、不删） | `state.ts:339-349`（`:345` 的 active 回落）、`:325-337`（单孩子提升 + 根 leaf 清空）、`free-window.md:35`（浮窗分支走 `closeTab` 正常流程，触发 `onClose`） |
| 3 | `activateTab(layout, containerId, tabId)` | 在容器内激活一个 tab | ① pane 分支：写 `leaf.active` **并** `activePane = leaf.id`（`state.ts:352-361`）；② 浮窗分支：**置顶**（数组移到末位）**且不改 `activePane`**（我们的裁定，见 [§2.1](#21-每个字段为什么在这个位置)）；③ tab 不在该容器 ⇒ **同引用** | `state.ts:352-361`；`free-window.md:31`（点击浮窗任意处 = 置顶，层叠序 = 数组序） |
| 4 | `focusPane(layout, paneId)` | 只改游标：把 `paneId` 设成新 tab 的落点 | ① paneId 不在树里 ⇒ 同引用；② **不动任何 tab 的 `active`**（聚焦 pane ≠ 激活 tab） | `split-pane.tsx:179`（`onPointerDown` → `actions.focusPane`）、`:26` |
| 5 | `moveTab(layout, fromContainer, toContainer, tabId, index)` | 容器间/容器内搬移（**移动**，不是复制） | ① 改任何东西**之前**先校验 `tabId` 与 `toContainer` 都在树/浮窗里，任一陈旧 ⇒ **整次无操作返回原引用**；② 源容器空了 ⇒ 塌缩/删浮窗；③ `index === -1` ⇒ 追加；否则插到目标 tab 之前；④ 搬完**恰好一处**持有；⑤ 目标容器是浮窗时只能有 1 个 tab（搬进去 ⇒ 浮窗里原来那个必须先搬走？——**否**：浮窗容量 1，所以"往浮窗搬"的合法前提是浮窗为空或就是它自己；否则同引用） | `state.ts:445-490`；[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 缺陷 2 的我们的规矩（落点是数据不是索引）；`dock-types.ts:8-9`（浮窗容量 1 tab） |
| 6 | `moveTabToEdge(layout, fromContainer, tabId, toPane, zone)` | VSCode 的拖放手势：`center` 合并、edge 分裂 | ① **先 `insertLeafAt`、后从源摘 tab**（反过来会在自拖时把 tab 静默丢弃）；② 两个 id 都先校验；③ `zone` 决定 `dir`：left/right → `row`，up/down → `col`，且 left/up 把新 leaf 放**前**；④ 新 split 恒 `[0.5, 0.5]` | `state.ts:303-318`（顺序理由逐字）、`:309-310`；`dock-constraints.ts:68-80`（`zoneSplit` 的 zone→axis/direction 映射，与它一致） |
| 7 | `splitPane(layout, dir)` | 分裂当前 pane，新 pane 空 | ① 目标 = `activePane`（陈旧 ⇒ `firstLeaf`）；② **`activePane` 指向新 pane**（**（推断）**：用户按"分栏"就是为了往新栏里放东西；参照实现**不改** `activePane`（`state.ts:492-497`），于是"分完栏新开的 tab 还进老栏"——这与它 `openTabInBottomPane` 的自相矛盾同族。理由：VSCode 语义 + 用户预期 + 与 #1 的落点语义一致）；③ **pane 数上限**：超了 ⇒ 同引用 + 一句可断言的文案（上限来源见 [§13](#13--与-docksurface-的接缝)） | `state.ts:221-235`（`splitLeafAt`）、`:492-497`；[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) |
| 8 | `unsplitPane(layout, paneId)` | 撤销分栏：把这个 pane 并进兄弟并删掉它 | ① 目标是**唯一 leaf** ⇒ 同引用（不能撤销到没有 pane）；② 兄弟是 split 时递归取**它里面最靠近的那个 leaf**（按 `sizes` 较大一侧的 `firstLeaf`/最后一个 leaf）；③ 被并 pane 的 tabs **追加**到兄弟 tabs 的**末尾**（确定性），`active` = 追加后的最后一个；④ 父 split 只剩一个孩子 ⇒ **提升那个孩子**（`state.ts:335`）；⑤ **（推断）**合并方向与追加位置：理由是需要一个确定语义，否则两个实现会给出不同的 tab 顺序 | `state.ts:325-337`（`removeLeafAt` 的单孩子提升） |
| 9 | `resizeSplit(layout, splitId, index, deltaFrac)` | 分隔条拖动**结算**时改分数 | ① `deltaFrac` 是**增量**（"与上一次之间的位移"）；② `index` / `index + 1` 越界 ⇒ `return node`；③ `deltaFrac` 非有限 ⇒ `return node`；④ 结果必须过 `assertSizes`（等长、> 0、和 = 1）；⑤ **归一化是唯一写入路径** | `state.ts:605-621`（8%/92% 的逐对钳制）、`split-pane.tsx:36-38`（增量的理由逐字：用累计位移会重复累加，分隔条会跑飞）；`dock-constraints.ts:87-118`（`clampSizes`：整表归一 + 地板，我们**改用它**，见 [§16](#16--与既有文档的差异)） |
| 10 | `setSplitSizes(layout, splitId, sizes)` | 一次性写回一组分数（给 dockkit 的 `intents.resizeSplit(splitId, sizes)` 用） | 同上 ④⑤；长度必须等于 `children.length`，不等 ⇒ 同引用 | `DockSurface.tsx:273`（它上报的是**净结果** `sizes`，不是 delta） |
| 11 | `floatTab(layout, tabId, geometry)` | 把 tab 从 pane 搬到浮窗 | ① **搬移不是复制**（`free-window.md:39-45` 的"浮窗拥有 tab，pane 不再持有"）；② 源 pane 空了 ⇒ 塌缩；③ 新浮窗 push 到数组**末位**（= 最上）；④ `geometry` 先钳进帧（[04 §2.1](./04-window-manager.md) 的 `KEEP_ON_SCREEN = 48px`）；⑤ **不改 `activePane`**；⑥ tab 已在浮窗里 ⇒ 同引用 | `free-window.md:31-44`；[04 §2.6.2](./04-window-manager.md)（拖到 tab 条之外 = 浮窗） |
| 12 | `moveFloat(layout, floatId, dx, dy)` | 移动浮窗 | ① 逐次钳制到帧内（至少保住标题栏）；② **同值短路**：算出来的几何与现值相同 ⇒ 同引用（否则一次"点一下标题栏"就写一次盘）；③ 同时**置顶**（`free-window.md:48` 的 `moveFloat` 与 `raiseFloat` 是两个函数，但真机手势是"移动即置顶"） | `free-window.md:48`（`no-op 返回原引用避免持久化搅动` 逐字）；[04 §2.1](./04-window-manager.md) 的 `clampOrigin` |
| 13 | `resizeFloat(layout, floatId, geometry)` | 缩放浮窗 | ① 最小尺寸（我们自己的常量；dockkit 用 `FLOAT_MIN_SIZE = {220,140}`，`dock-constraints.ts:18-19`）；② 锚定左上角；③ 钳进帧；④ 同值短路 | `free-window.md:33`（SE 角缩放、≥320×200、锚定左上角、钳入视口） |
| 14 | `minimizeFloat` / `restoreFloat` | 改 `state` | ① 最小化 = **收成标题栏**（不写高度、不丢 tab）；② `visible` 由 `state` 推出（`service.ts:313-326` 的 `visible: state !== 'minimized'`），而 [04 §7](./04-window-manager.md) 要求 `visible === false` 时必须停轮询/动画（[06 §2.3](./06-plugin-contract.md) 是契约）；③ 已在该状态 ⇒ 同引用 | 我们已有的语义与用例：`tests/client/window-layer.spec.tsx:193`「最小化 = 收成标题栏(不写高度),而不是消失」 |
| 15 | `maximizeFloat` / `unmaximizeFloat` | 改 `state` | 最大化在**我们的承载面内**铺满，它不是"脱离承载面铺满整帧"（[04 §2.2](./04-window-manager.md) 与 [U-09](./04-window-manager.md#u-09) ③） | [04 §2.2](./04-window-manager.md) |
| 16 | `closeFloat(layout, floatId)` | 关掉浮窗**并丢弃它的 tab** | ① 浮窗拥有 tab ⇒ 关窗 = 关 tab；② 必须触发 tab 的生命周期回调（`onClose`）—— 所以 reducer 是纯的，**回调由 `reduce` 的外层包装发**（reducer 里不许有副作用）；③ 释放该 tab 的内容资源（`dock-types.ts:152-153` 的 `closeTab`：`Destroy a tab and its content state; a floating host pane goes with it`） | `free-window.md:35`（走 `closeTab` 正常流程：触发 `onClose`、释放终端 pty） |
| 17 | `raiseFloat(layout, floatId)` | 置顶一个浮窗 | 移到数组末位；**已在末位 ⇒ 同引用**（幂等） | `free-window.md:48` |
| 18 | `patchTab(layout, tabId, patch)` | 改 tab 的显示字段（`title` / `meta`） | ① 必须搜**树与浮窗两处**；② 未命中 ⇒ 同引用；③ 只覆盖 patch 里**显式给了**的字段 | `state.ts:383-413`；它的注释 `:386-387` 逐字写着 `The tab may live in either tree or a free window` —— [04 §0](./04-window-manager.md) 的"新增一个容器，所有既有查找路径必须同时扩展" |
| 19 | `markUnread(layout, tabId)` / `clearUnread(layout, tabId)` | 置/清未读标记 | ① 已在该状态 ⇒ 同引用（`state.ts:368-370`、`:374-376` 逐字：repeat activation 不许 churn store，于是"一次通知 = 标记真的变了"）；② **恢复语义**见 [§8](#8-刻意不恢复--刻意恢复的字段) | `state.ts:363-381` |
| 20 | `pruneEmptyPanes(layout)` | 反序列化后的收口：把**全空**的 pane 塌缩掉 | ① 只有在**至少一个** leaf 有 tab 时才塌缩（全空 ⇒ 保留树，否则"分好栏还没开 tab"的布局被吃掉）；② 幂等 | `state.ts:770-778` 逐字；[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 的"全空时保留树" |

### 5.1 定位与结构助手（纯读，必须保身份）

| 助手 | 语义 | 不变量 |
|---|---|---|
| `firstLeaf(node)` | 树里第一个 leaf | 纯读（`state.ts:192-196`） |
| `allLeaves(node)` | 深度优先的全部 leaf | 纯读（`state.ts:210-214`） |
| `leafWithTab(node, tabId)` | 哪个 leaf 持有这个 tab | 纯读；返回 `undefined` 表示不在树里（`state.ts:198-208`） |
| `mapLeaf(node, paneId, visit)` | 只改目标 leaf，其余**返回原引用** | **未命中的子树必须返回原引用** —— 保 tab 身份 ⇒ 保 memo（[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 的"要实现的函数"表）。参照实现逐字如此（`state.ts:175-190`） |
| `floatWithTab(layout, tabId)` | 哪个浮窗持有这个 tab | 纯读（`free-window.md:48` 的查找助手） |
| `assertSizes(sizes, children)` | 写入前的断言 | 等长、每项 > 0、有限、和为 1（容差 `1e-9`）；不满足就**抛**（开发期）+ 归一化（生产期写入路径） |

### 5.2 memo 的 key 必须显式列全（**几何操作不许击穿它**）

照 `tab-content-memo.ts:14-30` 的**显式 key 列表**，我们的对应物：

```
scopeKey · tabId · type · containerId · visible · registryVersion · localeRevision · meta
```

- 缺 `scopeKey` ⇒ 切工作区后内容单元还显示旧工作区的数据。
- 缺 `containerId`（pane id **或** float id）⇒ tab 搬家后回调仍指向**源容器**。
  依据：参照实现的 P1 与守护用例（`tab-content-memo.ts:18-22` 的逐字理由：
  `onOpenDiff closes over the pane id, and moveTab reuses the SAME tab object, so only the pane
  id identifies the move`）+ [04 §2.6.5](./04-window-manager.md)。
- 缺 `registryVersion` ⇒ 插件注册了新类型但界面不动（`service.ts:284-289` 已经做了这件事：
  注册表变化 ⇒ 所有作用域 commit；**我们要把它接过来**，见 [§4.4](#44-与现有-servicets-的接缝开工前必须拍板)）。
- **反向要求**（两个方向都要）：几何操作（`resizeSplit` / `removeLeafAt` / `moveFloat`）
  **必须保持 leaf 与 tab 的对象身份**，否则每次拖动都重渲染全部内容子树
  （[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 的"两个容易被忽略的隐含约束"第 1 条）。
- **回调身份刻意不比较**：它们捕获的依赖已经被上述字段覆盖（`tab-content-memo.ts:36-48`）。
- 配套：**「+」菜单的选项数组必须 memo**，否则每次渲染都重建数组，
  于是每个 tab 条的「+」都被重渲染一遍（[04 §2.5.6](./04-window-manager.md) 末句）。

### 5.3 拖动：三样缺一不可（第四样是 abort）

分隔条拖动**不进 store**，只在松手时结算一次：

```
pointerdown → setPointerCapture，记 origin + 容器尺寸（只改 ref）
pointermove → frame-batch：每帧最多算一次分数，累积进 ref（不 setState、不进 store）
pointerup   → batcher.flush() → 一次 intents.resizeSplit(splitId, sizes)（= reducer #10）
pointercancel / lostpointercapture → batcher.cancel()：丢弃未提交值，视觉回到按下时那一份
```

- **增量位移**：每次上报的 delta 是"与上一次之间的位移"。用累计位移会被 reducer 每次都加一遍，
  分隔条**跑飞**（`split-pane.tsx:36-38` 逐字 + [04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 的表）。
- **每帧批处理**：每次 move 都是一次 store reduce ⇒ 重渲染所有内容单元。参照项目为此开了
  **issue #315**（`frame-batcher.ts:6`、`split-pane.tsx:40-48`），我们已有等价原语
  `frame-batch.ts:59-97`（`schedule` / `flush` / `cancel` / `hasPending`，**调度器注入**）。
- **松手 flush**：松手事件不是一次 move，不 flush 会**丢掉最后一小段位移**
  （`frame-batcher.ts:9` 逐字 + 我们的 `frame-batch.ts:44-46`）。
- **abort 路径**：参照实现**没有**（`split-pane.tsx` 里没有 `pointercancel`）。
  我们的 `window-layer.tsx` 已经有 abort（`tests/client/window-layer.spec.tsx:239`、`:252`），
  分隔条**必须用同一套**：中断时把分数恢复成按下时那一份，而不是留在半路
  （[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 的表下段）。
- **`hover`/preview 也不进 store**：dockkit 的做法是本地 React state 存 preview
  （`DockSurface.tsx:96-100` 的 `Preview`、`:171` 的 `useState`），这是正确做法，
  我们的 reducer 只接收**结算后的净结果**。

---

## 6 · 落盘机制

### 6.1 写什么

**整份 `ScopeLayout`**：`localStorage.setItem(key, JSON.stringify(layout))`。
参照实现逐字如此（`state.ts:1128`），而"整份写"是 [§7](#7-反序列化白名单逐字段)
"白名单重建"能成立的前提 —— 否则"增量 patch"与"白名单重建"会变成两套逻辑并互相打架。

代价：一次拖动结算 = 写全份。所以：**写入频率**靠三件事压住（去抖、同引用短路、
"只在松手后提交"），而**写入体积**靠 [§7](#7-反序列化白名单逐字段) 的白名单
（未知字段不落盘）。

### 6.2 每分片一只 200ms timer

```
private readonly timers = new Map<string, number>()   // scopeKey → timerId
private readonly dirty = new Set<string>()            // 有未落盘的变更
```

- **必须每分片一只**。共用一只 timer 会丢哪个写？——**定向写**（`reduceFor`：往**非活跃**
  工作区开一个 tab）产生的 pending 会被随后活跃分片的写 **`clearTimeout` 掉**。
  症状是 reload 后那个工作区回退到上一次成功写盘的那一份，而那个工作区**恰恰是用户没在看的那一个**
  ⇒ 只在"切回去之后发现少了一个 tab"时暴露，且无法复现。
  依据：`state.ts:893-895`（`Per-session persist debounce timers`）与 `:1117-1124`，
  它的注释逐字写着 `one session's pending write must never cancel another's (targeted opens
  schedule writes for INACTIVE sessions while the active session may already have one pending —
  a shared timer would drop the earlier write and the reload would lose that session's layout)`。
- **200ms** 是照抄的数值（`state.ts:1132`）。
- timer 回调里**先**从 map 里删自己，**再**写盘（`state.ts:1125-1127`），否则
  "写盘过程中又有变更"会看到一个已经不存在的 timer 而漏排。

### 6.3 什么时候**强制 flush**（逐条给理由）

| # | 时机 | 为什么必须 flush | 依据 |
|---|---|---|---|
| 1 | **插件卸载 / `dispose`** | 不 flush 就丢掉最后 <200ms 的改动，而"改完立刻刷新页面"是最常见的操作。顺序是**先 `flushAll()` 再 `dispose()`** | （推断）；`state.ts:1164-1173` 的"生命周期属于插件激活" |
| 2 | **`visibilitychange` 且 `document.hidden === true`** | 后台标签页的 timer 会被节流（甚至冻结），200ms 可能变成很久；而"切走标签页"就是一次潜在卸载 | （推断） |
| 3 | **`pagehide`** | 卸载路径上唯一还能**同步**写的机会。`localStorage` 是同步 API ⇒ 这里真的来得及 —— **这正是它相对异步宿主 domain 的一个真实优势** | （推断）；对照 [04 §5.0](./04-window-manager.md) 的"同步性"一行 |
| 4 | **收起工作台 / 关掉最后一个 tab** | 这是一次"用户认为已经结束"的操作；此后浏览器可能就停在那一页不动了，等 200ms 没有意义，而 flush 的代价只是一次同步写 | （推断）；与 `frame-batch.ts:44-46` 的 `flush()` 同一个精神 |
| 5 | **逃生口清理之前**（`resetScope`） | 必须**先清掉该分片的挂起 timer**，否则被删掉的那份会被 200ms 后**又写回来**。参照实现不需要这一步（它的 reset 在冷载入里做，那时还没有任何 timer：`state.ts:672-697`）；我们的 reset 可以在运行中触发（[§12](#12-逃生口)），所以必须显式清 | （推断） |
| 6 | **拖动/缩放的松手** | 这不是 store 的 flush，而是"**此刻才提交 store**"，提交之后才进 200ms 去抖。不变量：**拖动期间一次盘都不写** | `split-pane.tsx:87-94`（松手 flush 批处理）+ [04 §4](./04-window-manager.md) |

**刻意不 flush 的一处**：**切 `focusScope` 离开一个分片**。
理由：timer 是 per-scope 的，切走**不会**取消它，200ms 后它自己会写；
多一次同步写没有任何收益（（推断）；行为与参照实现的 `setSession` 一致：它不写盘，`state.ts:936-955`）。

### 6.4 写失败怎么降级

```ts
const payload = JSON.stringify(layout)
try {
  storage.setItem(key, payload)
  this.lastWriteError = null
} catch (error) {
  // 配额满 / 不可用：布局记忆是 best-effort，但**必须让用户知道一次**（§14）
  this.lastWriteError = describeError(error)
  this.warnOnce(this.lastWriteError)
}
```

逐条：

1. **不抛**。写失败绝不能把异常抛回调用点：它是在 timer 回调 / 事件回调里跑的，
   抛出去会变成 unhandled rejection 或打断 `notify` 循环。
   参照实现只有一个空 `catch`（`state.ts:1127-1132` 的注释 `layout memory is best-effort`）。
2. **但必须报一次警**（[§14](#14-失败与诊断)）：**同一原因只报一次**（（推断）：
   否则拖动时每 200ms 刷一条 = 刷屏）。
3. **不重试、不降级成"只写更小的 payload"**（推断）：半份布局比默认布局更难解释，
   而"布局没记住"这个事实是可理解的。
4. **`localStorage` 完全不可用**（连 `getItem` 都抛）⇒ 视为 `persistent: false`，
   `loadScope` 走默认、`persist` **直接短路**（不要每次 reduce 都抛一次）。
5. **写失败不影响界面**：这是 [§15](#15-验收清单) 的一条硬验收（"配额满时界面照常可用且报一次警"）。

### 6.5 同引用短路要在**最前面**

顺序必须是：

```
1. reducer 产出 next
2. if (next === current) return            ← 参照实现的第一道（state.ts:1077）
3. 记账：dirty.add(scopeKey)；排/重置 timer
4. （timer 到点或 flush）if (!dirty.has(k)) return    ← 第二道：没有变更就不写
5. 序列化；if (payload === lastWritten) return        ← 第三道：（推断）同内容不重写
6. setItem
```

- 第 2 道是**参照实现没有的**（它靠 reducer 的 identity-preserving 纪律覆盖：
  `markUnread` `state.ts:368-370`、`patchTab` `:412`、`moveFloat` `free-window.md:48`）。
  我们需要它，因为 `pagehide` 与去抖可能**各写一次同一份内容**。
- 第 3 道让验收项"写盘只在松手后发生（用一个**可数的**假存储）"变得可断言。
- **任何"读"路径不得置 dirty**：`getSnapshot` / `listLayouts` / `hydrate` / `focusScope`
  都不许把分片标脏。这条直接对应 [§15](#15-验收清单) 的"切工作区不产生写盘"。

---

## 7 · 反序列化：白名单逐字段

三条总纪律（照抄 [04 §5.2](./04-window-manager.md)）：

1. **逐字段白名单重建**，不是"解析后直接信任"。未知字段被丢弃是**有意**的：旧版本的临时字段
   不该在恢复后诈尸（`state.ts:834-836` 的 `pin` 例子逐字：`a persisted pin … is simply not
   copied into the rebuilt tab: only known fields survive, so a stale layout loads unpinned
   instead of failing validation`）。
2. **字段缺失/类型不对（非结构性）⇒ 降级到默认，不拒绝整份**。
3. **结构性错 ⇒ 整份回落默认布局**（判据清单见 [§7.2](#72-结构性错--整份回落默认的判据清单)）。

**白名单重建同时是唯一的"字段退役"机制**（推论）：一个字段被删掉时，
我们**不需要**写迁移、也不需要 `delete` —— 只要不把它抄进重建结果，它下次落盘就自然消失
（`pin` 就是这么退役的）。这条很值钱：它把"删字段"从一件危险的事变成一件安全的事。

### 7.1 逐字段的降级矩阵

| 字段（路径） | 缺失时 | 非法时 | 依据 |
|---|---|---|---|
| **根** 不是对象 / `null` | — | 整份默认 | `state.ts:708` |
| `version` | 当作"最老的已知版本"，走迁移链；**能 sanitize 就 sanitize** | 非整数 / ≤ 0 / **> `LAYOUT_VERSION`** ⇒ 整份默认 + **保留原 key** + 报警（降级安装不该毁掉新版本的布局）。**（推断）** | `state.ts:67-96` 逐字段核过：参照实现**没有** version 字段，所以"缺 version"必须可读，否则升级后布局消失 |
| `tree` | 一份空 leaf（`makeDefaultLeaf()`），**不整份作废** | 见下一行 | `state.ts:744-745`（`bottomSplits` 缺失 ⇒ 空 pane，理由是让"更老的 payload"仍可读） |
| `tree.kind` | 整份默认 | 未知 `kind` ⇒ 整份默认 | `state.ts:881`（`return undefined`）→ 树上抛 → 整份回落 |
| `tree.id` | 整份默认 | 非串 ⇒ 整份默认 | `state.ts:845`（leaf）、`:864`（split） |
| leaf 的 `tabs` | 整份默认 | 非数组 ⇒ 整份默认 | `state.ts:845` |
| leaf 的 `active` | `null`（然后回落"最后一个"） | 非串 ⇒ `null`；**指向一个不在该 leaf 里的 tab** 且该 tab **不是**本次载入主动丢弃的 ⇒ 整份默认 | `state.ts:857-861`（它的例外条款是"被丢弃的临时 diff tab"，我们没有 diff tab，所以例外集合换成"本次主动丢弃的 tab id"，见 [§7.2](#72-结构性错--整份回落默认的判据清单) 第 6 条） |
| split 的 `dir` | 整份默认 | 非 `'row'` / `'col'` ⇒ 整份默认 | `state.ts:864` |
| split 的 `children` | 整份默认 | 非数组 ⇒ 整份默认；长度 **< 2** ⇒ 整份默认 | `state.ts:865`、`:872` |
| split 的 `sizes` | **按 `children.length` 均分** | 长度 ≠ children ⇒ **重算均分**；元素非有限/≤0 ⇒ 该项替换成均分值；和 ≠ 1 ⇒ **归一化**。全部只在 `children` 可信时做；`children` 本身非法 ⇒ 整份默认。**（这是我们改过的口径，见 [§16](#16--与既有文档的差异) 第 3 条）** | `state.ts:873-878` 是"整份作废"，而 [04 §2.6.8](./04-window-manager.md) 明确要求"非法 sizes 回退到均分，而不是信任磁盘上的数字" |
| 树的**递归深度** | — | 超过 `MAX_DEPTH`（建议 **32**）⇒ 整份默认。**（推断）** | 参照实现的 `sanitizeNode` 是**递归且无深度上限**的（`state.ts:867-871`），一个手工改过的超深 payload 会让它栈溢出。**注意：JSON 不可能有环**（`JSON.parse` 产不出引用），所以只需要深度上限，**不需要**写环检测 |
| 单条 tab 记录（**树里**） | 整份默认 | 非对象 / `id` 非串 / `title` 非串 / `type` 非串 ⇒ 整份默认 | `state.ts:807-809`、`:814`、`:850`（树里遇到 `undefined` 就整份作废） |
| 单条 tab 记录（**浮窗里**） | **只丢这一条**（整窗丢弃），不动整份布局 | 同上 | `state.ts:803-805` 的注释逐字：`a malformed FLOAT tab only drops the window`。**不对称是有意的**：树是主结构，浮窗是可选装饰 |
| `tab.meta` | **不带该字段**（不是 `null`） | **原样保留** | ① 条件展开见 `state.ts:831-832`（`meta === undefined` 与 `meta === null` 是两件事）；② `state.ts:824-826` 逐字：它已过 `JSON.parse` ⇒ 天生可序列化，所以**不需要**校验（它是插件拥有的，我们不知道形状） |
| `tab.path` 之类**我们不要**的字段 | — | 丢弃（白名单） | `state.ts:834-836`（`pin` 的退役） |
| `floating` | `[]` | 非数组 ⇒ `[]`（**降级，不拒整份**） | `free-window.md:52` 逐字：`floats 缺省 → []`；它是装饰，不该拖垮主结构 |
| 单条浮窗：`id` / `tab` / `geometry` / `state` | **丢这一条** | `id` 非串 ⇒ 丢；`tab` 非法 ⇒ 丢；几何非有限 ⇒ 丢；`state` 非枚举 ⇒ 当作 `'normal'`；**id 重复 ⇒ 换新 id**（见下行） | `free-window.md:52`（逐条宽容校验 + 几何非有限或重复 id → 丢弃该条，不动整体布局）。**我们改了一处**：重复 id **换新**而不是丢弃（[§7.2](#72-结构性错--整份回落默认的判据清单) 第 7 条） |
| `floating[*].geometry` 越出帧 | 保留 | **不在载入期改写**：渲染期 clamp | [04 §2.1](./04-window-manager.md) 的"帧尺寸变化时几何不重算"与 [U-09](./04-window-manager.md#u-09) ②。**与 `free-window.md:52` 的"几何钳入视口"冲突，以 04 为准**（[§16](#16--与既有文档的差异) 第 4 条） |
| `unread` | `[]` | 非数组 ⇒ `[]`；非串元素**过滤掉** | `state.ts:719-724` 逐字理由：这些字段只在更晚的构建里出现，"更老的 payload 上缺失"必须降级成"没有未读"而不是拒绝整份 |
| `counters` | **从持久化的结构里重新播种**（`maxCounterId`），**绝不退化成 1** | 非对象/字段非法 ⇒ 同上逐字段重播种 | 参照实现把 counter 非法降级成 **1**（`state.ts:710-716`），因为它的 counter 只管**浏览器 tab** 的一个序号，撞了最坏是复用空闲 id。**我们的 counters 管 pane/split/float 的**结构 id**，撞了的后果是"一次打开落进两个 pane"，所以必须重播种** —— [§16](#16--与既有文档的差异) 第 5 条 |
| `activePane` | `null` → 载入末尾回落 `firstLeaf` | 非串非 `null` ⇒ 整份默认；指向不存在的 pane ⇒ **回落 `firstLeaf`**（不作废）；指向被 re-id 过的 pane ⇒ **跟随改名映射** | `state.ts:717`、`:746-753` |
| **重复的 pane / split id** | — | 换新 id + 记 `reid` 映射，`activePane` 跟着改名走 | `state.ts:780-798` + `:746-747` |

### 7.2 结构性错 ⇒ 整份回落默认的判据清单

逐条可测。**任何一条命中 ⇒ 用 `makeDefaultLayout()`，但磁盘上那份原样保留**（[§10](#10-版本与迁移)）：

1. payload 不是对象，或为 `null`。
2. `version` 不是整数、≤ 0、或 **> `LAYOUT_VERSION`**。
3. `tree` 存在但不是合法节点：
   - `kind` 未知；
   - `id` 非串；
   - leaf 的 `tabs` 不是数组；
   - **树里**某条 tab 记录非法（见 [§7.1](#71-逐字段的降级矩阵)）；
   - split 的 `dir` 不是 `'row'` / `'col'`；
   - split 的 `children` 不是数组，或长度 **< 2**；
   - 递归到某个子节点时上述任一成立。
4. `activePane` 既不是串也不是 `null`。
5. 树的递归深度 > `MAX_DEPTH`。
6. 某个 leaf 的 `active` 悬空（不在该 leaf 的 `tabs` 里），**且**它不属于"本次载入主动丢弃的
   tab id 集合"。参照实现的对应例外是"被丢弃的临时 diff tab"（`state.ts:857-860` 的
   `droppedDiff`），我们没有 diff tab，所以例外集合 = [§7.1](#71-逐字段的降级矩阵) 里
   "浮窗持有冲突时被丢掉的那一份"（见下第 7 条）。
7. **持有冲突**：同一个 tab id 同时出现在**树里**与**某个浮窗**里（或两个浮窗里）。
   处置：**树优先**，浮窗里那一份**丢掉**（浮窗因此变空 ⇒ 整窗丢弃），并把它记进第 6 条的
   "主动丢弃集合"。**（推断）** 理由：树是主结构；且这条冲突本身就是不变量 1 被破坏的证据，
   必须**确定性地**收敛到一处，绝不能"两处都留着"。**（推断）** 的另一半：参照实现用
   "**丢弃**整个浮窗记录"处理重复的**浮窗 id**（`free-window.md:52`），而**我们改成换新 id**
   （pane/split/float 一致），理由：丢一个浮窗会连带丢它的 tab；而换新 id 只改身份、不丢内容。
8. `floating` 里两条记录的 `id` 相同 ⇒ **换新 id**（不是整份作废，也不是丢弃 —— 见上第 7 条）。

### 7.3 载入路径的**顺序**（顺序本身是不变量）

```
1. 读 URL：是不是重置模式？（§12）—— 是则本分片不读盘
2. storage.getItem(key)
   - null ⇒ 默认布局
   - 抛 ⇒ 默认布局 + persistent=false（§14）
3. JSON.parse（抛 ⇒ 默认布局）
4. **maxCounterId(原始 payload)** ⇒ 播种计数器         ← 必须在 sanitize 之前（§11）
5. sanitize（逐字段白名单重建）
   - 返回 undefined ⇒ 默认布局
6. pruneEmptyPanes
7. activePane 校验/改名跟随
8. **不写盘**（hydrate 是纯读）
```

第 4 步在 sanitize **之前**是硬要求：sanitize 会给重复 id **换新**（用新的 uid），
于是"持久化里最大的那个数字"在 sanitize 之后就查不到了 ⇒ 播种值偏小 ⇒ 下一次铸 id 仍可能撞车。
参照实现逐字如此（`state.ts:686-689`：`Seed the uid counter past the persisted ids (it resets on
reload); sanitize re-ids any duplicates the pre-seeding counter left behind`）。

---

## 8 · 刻意不恢复 / 刻意恢复的字段

参照实现有明确的**两类**（[04 §5.2](./04-window-manager.md) 的表），我们逐条对应。

### 8.1 刻意**不**恢复

| 参照实现 | 我们对应的是什么 | 为什么 |
|---|---|---|
| `line`（文件引用的落地行号，`state.ts:35-41`） | **一切"一次性导航目标"**：从搜索/公告/新闻点开时"跳到哪一条"、K 线的十字光标位置、盘口某一档、公告的锚点 | 理由逐字保留：**reload 把读者拽回几天前那一行，比从头开始更糟**（`state.ts:35-40`：`a reload that yanked the reader back to a line they scrolled away from days ago would be worse than starting at the top`）。它是一次导航的**目标**，不是状态 |
| `revealed`（"Show in folder" 的高亮集合，`state.ts:75-80`、`:590-591`） | **一切"高亮/定位余辉"**：在自选列表里高亮某一行、在树里展开并选中某只票 | 高亮是**一次导航的余辉**，不是状态；`sanitizeState` 永远把它写成 `[]`（`state.ts:760`） |
| 拖放中的 drop zone（`split-pane.tsx:160` 的 `useState`） | 同上：**本来就不进 store** | 它是过程态，属于组件本地 state。这条要写下来当规矩，因为"顺手把它放进 store"看起来很方便，而它会让每次 `dragover` 都写一次盘 |
| 拖动中的几何 | 同上：不进 store 直到松手 | [04 §4](./04-window-manager.md) |
| — | **筛选/搜索框里的输入值**（**（推断）**） | 分界线：**"我此刻在找什么"（不存） vs "这个面板看什么"（存）**。把它落盘会让"一打开就带着上次的过滤"变成幽灵；而 dashboard 的状态（时间范围、绑定标的）**要**存（进宿主 domain，[§1](#1--范围与落点)）。理由：参照实现只把 explorer 的**展开集**落盘（`state.ts:73-74`），不落任何输入值 |

### 8.2 刻意**恢复**

| 参照实现 | 我们对应的是什么 | 为什么 |
|---|---|---|
| `unread`（未读标记，`state.ts:81-89`、恢复在 `:760-763`） | `ScopeLayout.unread`：**tab 实例**的未读集合 | 理由逐字保留：`an unread page stays unread until it is read`（`state.ts:86-88`）。若 reload 让所有未读点消失，这个功能就只在"不刷新"时有意义 —— 而它全部的价值就是跨会话 |
| `expanded`（展开目录集，`state.ts:73-74`、恢复在 `:759`） | **（推断）我们不放在布局顶层**：面板内部的展开集进 `tab.meta` | 三条理由：① 参照实现能放顶层，是因为它的文件树是**一个全局面板**（explorer），而不是"可以开很多个的 tab" —— 它自己同时有 `meta.treeOpen` 与全局 `expanded`（`state.ts:818-822` 的迁移那段两样都用）；② 我们有 N 个同类 tab（两个自选面板可以展开不同分组），一个全局 `expanded: string[]` **表达不了"哪一份属于哪个面板"**；③ `meta` 随 tab 落盘，天然按实例分开。**这是与参照实现的一处结构性不同** |
| `nextBrowser`（计数器，`state.ts:71-72`） | `ScopeLayout.counters`（且**必须能重播种**，[§11](#11--id-与计数器)） | 不恢复的后果是 reload 后新 id 撞持久化里的 id |
| `bottomHeight`（面板高度，`state.ts:92-93`、恢复 + clamp 在 `:740-743`） | 外壳第②行（tab 条/工具区）的高度；pane 的分数已在 tree 里 | 必须恢复**且必须 clamp**。理由逐字保留：一个 stale 的全屏高度会把内容压成 0（`state.ts:734-739`） |
| `bottomOpen`（面板开合，`state.ts:90-91`） | "工作台是否展开" + 每个容器的活动 tab | 它就是"我上次在看什么" |

### 8.3 一条容易看错的边界：**跨 tab 切换保留 ≠ 跨 reload 保留**

[04 §2.5.4](./04-window-manager.md) 说"切 tab **不卸载**内容"，理由里举了"K 线丢缩放与十字光标位置"。
这与 [§8.1](#81-刻意不恢复) 的"十字光标位置不恢复"**不矛盾**，因为它们是两个时间尺度：

| 尺度 | 行为 | 机制 |
|---|---|---|
| **同一次页面生命内切 tab** | **保留**（组件不卸载 ⇒ 内部 state 还在） | keep-mounted + `visible` 门（[§13.4](#134-tab-body-的保留与-dockkit-的冲突)） |
| **reload / 重开页面** | **不保留**（除 `meta` 里显式落盘的东西） | [§8.1](#81-刻意不恢复) |

⇒ 实现纪律：**不要**为了让 reload 也保留光标位置而把它塞进 `meta`；
也**不要**因为"reload 不保留"就把组件做成"每次切 tab 都重建"。

---

## 9 · 孤儿 tab

### 9.1 语义

**类型未注册时：保留实例、渲染占位卡、插件晚到则自动恢复。** 三步都不可省。

1. **保留实例**。`tab.type` 是**开放集**：外部插件注册自己的类型，所以反序列化时
   **不能**因为"注册表里没有这个 type"就拒绝或丢弃。逐字依据（`state.ts:811-813`）：
   `Tab types are an open set (external plugins register their own); accept any string type here —
   an unregistered type renders an <OrphanedTab/> at view time and recovers if its plugin loads later`。
2. **渲染占位卡**。参照实现：`OrphanedTab.tsx:14-30` —— 标题用 `tab.title`（`:17`），
   正文是一句"插件未加载"加一个 `<code>` 显示 **`tab.type`**（`:20-21`），
   容器与正常 tab 同形（`css.editor` / `css.editorHeader` / `css.editorPlaceholder`）。
   调用点两处：`sidebar/TabContent.tsx:40` 与 `native/tab-adapter.tsx:467`。
   **为什么占位卡里必须显示 type id**：它是用户与支持者唯一的线索（"哪个插件没装"）。
3. **插件晚到 ⇒ 自动恢复**。因为实例从来没被删，晚到的插件一旦注册，
   该 tab 的内容单元就重渲染成真内容。理由逐字（`OrphanedTab.tsx:1-6`）：
   `The tab is kept in state so it can recover if the plugin loads later; the user can close it
   through the tab bar's X button as usual`。

### 9.2 我们已经有这条

| 件 | 位置 |
|---|---|
| 占位渲染 | `window-layer.tsx:288`：`? createElement('p', null, t('window.orphan'))` |
| 中英文案 | `packages/dsh-invest/src/client/i18nZh.ts:48` / `i18nEn.ts:52`（`'window.orphan'`） |
| 用例名 | `packages/dsh-invest/tests/client/window-layer.spec.tsx:330`「**类型被注销后窗口还在,正文换成一句说明(而不是白屏或丢弃)**」 |

⚠️ 参照实现的用例还钉了另一半：**插件晚到自动恢复**。
我们的"晚到"通路是**通的**，但要写清它靠什么：
`service.ts:284-289` 的 `onRegistryChange` 在注册表变化时对**所有**作用域 `commit`，
从而换掉快照引用、让所有消费者重渲染。搬进 `LayoutStore` 之后这条要**原样保留**
（[§4.4](#44-与现有-servicets-的接缝开工前必须拍板) 第 3 条：`version` 同时充当 registryVersion）。
**建议补一条用例**："注册表晚到后，原来渲染占位卡的窗口变成真内容"。

### 9.3 两条容易漏的纪律

1. **孤儿 tab 不能阻止落盘，也不能被"清洗"掉。**
   占用位卡的实例仍然是布局的一部分（它的 `meta` 照旧落盘）。
   否则"插件卸载 → 布局被清洗 → 插件装回来时 tab 没了"。
   注意这是**白名单重建的反面**：白名单清洗**字段**，**不清洗实例**。
2. **孤儿 tab 的关闭必须与描述符无关。**
   类型不在时没有 descriptor，所以"关掉它"只能是 pure reducer 层的行为
   （`closeTab` / `closeFloat`），**不得**依赖 `descriptor.onClose`。
   （推断）理由：参照实现的占位卡也走"TabBar 的 X 正常关闭"（`OrphanedTab.tsx:4-5`），
   而它的 `closeTab` 是纯 reducer。

---

## 10 · 版本与迁移

### 10.1 三处版本号，**别混**

| # | 版本号 | 在哪 | 谁判定 | 它的作用 |
|---|---|---|---|---|
| 1 | 键级 `v1` | `localStorage` 键里：`dsh-invest:layout:v1:<scope>` | **我们**（键就是键） | 让一个不兼容的新格式**并存**（新键 + 忽略旧键）。代价：旧布局不会自动迁移。⇒ 它应该**很少动** |
| 2 | payload `version` | `ScopeLayout.version` | **我们**（sanitize 的第一道） | 迁移链的入口 |
| 3 | domain `version` | `INVEST_DOMAIN.version`（`domains.ts:153`）+ `compatibleVersions`（`domains.ts:22-27`、`shape.ts:113-118`） | **宿主**（storage-json 的 per-record 版本检查） | **用户数据**的版本。与布局**毫无关系** |

**永远不要**让布局的 `version` 与 domain 的 `version` 共用一个常量/一份定义（推断）：
它们 bump 的时机完全不同（布局是"我怎么看"，domain 是"我有什么"），共用会诱使人"顺手一起改"。

### 10.2 参照实现侧：**它没有 `version`**

逐字段核过 `SidebarState`（`state.ts:67-96`）：**没有** `version` 字段。
它的兼容机制是**逐字段降级**：

| 机制 | 证据 |
|---|---|
| 新增字段自带缺省 | `nextBrowser`（`:710-716`）、`unread`（`:719-724`）、workbench 三件套（`:729-731`） |
| 字段退役靠白名单 | `pin`（`:834-836`） |
| 撑不住时整份作废 | `sanitizeNode` 返回 `undefined`（`:841-882`） |

⇒ **它的"bump"等价物是"新字段必须自带缺省"。**
**逐字段降级能覆盖"加字段"，不能覆盖"改含义"。** 这就是我们必须自带 `version` 的理由 ——
这条路我们不抄（[§16](#16--与既有文档的差异) 第 6 条）。

### 10.3 什么时候**必须** bump `LAYOUT_VERSION`

| 情形 | bump？ | 为什么 |
|---|---|---|
| 新增一个**可选**字段，并有缺省 | **不 bump、不写迁移** | 逐字段降级已经覆盖（照参照实现）。这条要写下来，否则每加一个字段就 bump，版本链失控 |
| 既有字段的**含义**变了 | **必须** | 例：`activePane` 从"最后碰过的 pane"改成"新开 tab 的落点"。若两者语义真的不同就必须 bump（**在我们的设计里它们同一个，所以不用**） |
| 字段**删除或改名** | **必须**（删除也可以靠白名单，但**改名必须 bump**） | 删除能靠白名单自然退役；改名则旧键会被当成未知字段丢掉 ⇒ **数据静默消失**，与"意图删除"无法区分 |
| 字段的**类型/取值域**变了 | **必须** | 例：`sizes` 从"和为 1 的分数"变成像素 |
| 同一个位置换了**不兼容的结构** | **必须** | 例：`tree` 从递归树变成扁平列表 |

### 10.4 bump 时**必须同时**做的四件事

1. **写一个纯迁移函数**，且**逐级**：
   ```ts
   type Migration = (raw: Record<string, unknown>) => Record<string, unknown>
   const MIGRATIONS: Record<number, Migration> = { 1: v1ToV2 }   // 键 = 源版本
   // hydrate: while (v < LAYOUT_VERSION) { raw = MIGRATIONS[v](raw); v += 1 }
   ```
   **逐级**而不是一步到位（推断）：链式迁移可测、可组合，而且用户可能从很旧的版本跳过来。
2. **写两向的测试**：① 旧 payload → 新布局（逐字段断言）；② 迁移后**再写盘再读**（round-trip）
   必须稳定 —— 否则每次 reload 都迁移一次、每次都产出不同的结果。
3. **迁移失败**（抛错，或产出仍非法）⇒ 整份默认 **+ 保留原 key + 报警**。
   **绝不删除**：删了就是把用户在新版本里的布局永久毁掉，而那时用户很可能只是临时降级了插件版本。
4. **键级 `v1` 不动**（除非 [§10.1](#101-三处版本号别混) 第 1 条那个"不能共存"的条件成立）。

### 10.5 不写迁移的后果（写足，因为这是**最贵**的一条）

- 布局侧：`version` 认不出 ⇒ 整份回落默认 ⇒ **用户 12 个窗口 + 3 层分栏的布局在升级后
  变成"一个空 pane"**。而且**连每个 tab 的 `meta` 一起消失** —— 那是插件私有的实例状态
  （未保存草稿的落点、嵌套导航的选择，[04 §2.5.7](./04-window-manager.md) 末行）。
  所以"布局消失"不是"少个便利"，是**连带插件的私有状态一起没**。
- 用户数据侧（**完全另一件事**）：domain `version` 一 bump 而不声明 `compatibleVersions`
  = **记录被宿主直接丢弃**（`domains.ts:22-27` 逐字：
  `宿主对 per-record 只接受 version ∪ compatibleVersions 里列的版本，而不在列表里的记录会被直接丢弃（不是报错）`）；
  而我们的四张表**刻意不给** `invalidRecords: 'backup-and-skip'`（`shape.ts:119-120`：
  用户数据是权威数据，不给这个开关），所以坏记录会让**整次 open 拒绝**。
  这一侧丢的是自选/持仓/成交 —— **不可恢复**。

对照表：

| | 布局（`localStorage`） | 用户数据（host domain） |
|---|---|---|
| 判定者 | 我们 | **宿主** |
| 旧版本怎么表达 | 迁移函数 | `compatibleVersions: [n-1]`（必须 < version，`shape.ts:142-148`） |
| 不兼容时 | 我们回落到默认，**磁盘上那份还在** | 宿主丢弃记录（或整次 open 拒绝） |
| 灾难面 | 布局消失（可重建） | 自选/持仓/成交消失（**不可重建**） |
| 纪律 | 每次 bump 同时写迁移 + 保留旧 key | 每次 bump 同时写 `compatibleVersions` **或**迁移 |
| 粒度 | 每个 scope 一份 payload，可各自不同 | **domain 的 version 是全局的** —— 两个工作区的表结构**不能各自演进**（[05 §10.1](./05-data.md) ④） |

---

## 11 · id 与计数器

### 11.1 四种 id，职责分清

| 名字 | 职责 | 实现要点 | 依据 |
|---|---|---|---|
| `uid(prefix)` | 铸 `${prefix}:${n}`。**唯一**职责是"在一次运行内不撞车"，**不是持久身份** | 模块级单调计数器。缺陷：**reload 归零** | `state.ts:107-112` |
| `mintTabId()` | 铸 `tab:N` 的**工厂** | 它的存在理由逐字：`'editor:' + path` 这类按内容的 id 只能覆盖"按路径去重"的打开；**必须允许不去重的打开**（"在侧边开一份"）只能走 mint | `state.ts:114-119` |
| `maxCounterId(raw)` | 从**原始 payload**（不是 sanitize 之后的）扫出各前缀的最大数字后缀 | **必须先播种、再 sanitize**（§7.3 第 4 步）。为什么扫**原始**的：sanitize 会给重复 id 换新（用新的 uid），于是"持久化里最大的那个数字"在 sanitize 之后就查不到了 | `state.ts:121-152`（`consider` 的正则 `^(?:pane\|tab\|split):(\d+)$` 同时认三个前缀）、`:686-689` |
| `uniqueNodeId(id, seen, reid)` | 反序列化时的**兜底**：遇到重复 id 换新 id，并记 `reid` 映射 | 参照实现**猜**前缀：`/^split:\d+$/` → `'split'`，否则 `'pane'`（`:793`）。**我们的规矩：前缀必须从 id 里如实解析，解析不出就是结构性错** —— 猜前缀会把 `float:3` 改成 `pane:N`，"这个 id 是哪种容器"的信息被破坏 ⇒ 浮窗列表里出现一个 pane id。**（推断）** | `state.ts:780-798`、`:746-747` |
| `counters`（我们的） | `LayoutCounters`：`nextPane` / `nextSplit` / `nextTab` / `nextFloat` | **每个 scope 一份**，且**按前缀分开记**。理由：① scope 是工作区（[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 尾逐字："我们的 scope 是工作区（不是会话），所以计数器还得按 scope 分别记账；并且每个 scope 的 id 空间独立"）；② 分开记让"某个前缀的最大值"是可信的 —— 播种不需要理解 id 语法，**一个被删掉的前缀不会污染另一个前缀**（参照实现共用一只计数器，于是它的 `maxCounterId` 必须同时扫全部前缀，`:130-135`）。**（推断）**：分开记是我们的选择，参照实现是一只共享计数器 | `state.ts:107-112`、`:130-152`；[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) |
| `dockkit` 的 `createIdMinter(seed)` | 若走 [§13](#13--与-docksurface-的接缝) 的方案 B，宿主侧也有一只想铸 `<prefix><n>` 的计数器（无冒号） | ⚠️ `DockController` 里**硬编码** `createIdMinter()`（`dock-controller.ts:63`），**不给播种入口**（`dock-initial.ts:23` 的 `seed` 参数被 controller 丢掉了）⇒ 方案 B 下"reload 后播种"这条路**要另想办法**（见 [§13.3](#133-两条方案的取舍)） | `dock-initial.ts:21-30`、`dock-controller.ts:55-65` |

### 11.2 三道防线，逐条给症状

| # | 防线 | 不做的症状 | 依据 |
|---|---|---|---|
| 1 | **载入先播种**（在 sanitize **之前**） | reload 之后铸的第一个 `pane:1` 与持久化里的 `pane:1` 撞车 ⇒ `mapLeaf` **访问两个同 id 的 leaf** ⇒ **一次打开落进两个 pane**。参照实现的用例断言 `owners.length === 1`，就是在钉这条 | `state.ts:686-689`；它的注释逐字（`:121-128`）：`a fresh "pane:1" beside the persisted "pane:1"; mapLeaf would then visit BOTH leaves and every open would land in both panes of the split`；[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 缺陷 3 |
| 2 | **命中缓存重新播种** | 切回一个**已经缓存**的分片时，如果它的持久化 id 比"本次运行已经铸到的号"更大 ⇒ 新铸的 id 撞上**本分片**持久化里的 id ⇒ 同一个症状（"打开落进两个 pane"），但发生在**本分片**里。触发条件：先访问分片 B（把它铸到 `pane:9`），再切回持久化里有 `pane:12` 的分片 A | `state.ts:947-951`（`Cache hit: another session's load/ops may have left the uid counter below THIS session's persisted ids — re-seed`） |
| 3 | **跨分片写只升不降** | `reduceFor` 会按**目标**分片播种，这可能把共享计数器**调低**（目标比活跃分片旧）。写完不恢复下界 ⇒ 一个**较旧**的分片把计数器调低 ⇒ 活跃分片的下一次分裂撞自己的 id ⇒ **又一次"打开落进两个 pane"**，但发生在**用户正在看的那个工作区**，触发条件是"往另一个工作区开了一个 tab"，极难复现 | `state.ts:1084-1115`（`:1098` 记 `counterBefore`，`:1111` `Math.max(nextIdCounter, counterBefore)`） |
| 4 | **（我们的第四道）counters 非法时不许退化成 1** | `counters` 字段丢了/非法 ⇒ 退化成 1 ⇒ 同上第一个症状。参照实现对 `nextBrowser` 就是这么降级的（`:710-716`），因为它那个 counter 只管浏览器 tab 的序号；我们不行 | [§7.1](#71-逐字段的降级矩阵) 的 `counters` 行；[§16](#16--与既有文档的差异) 第 5 条 |
| 兜底 | **反序列化时给重复 id 换新 + `activePane` 跟随改名** | 前三道全错时，最后仍然只会有**一个** pane 收到 tab（新 id 与旧 id 不同） | `state.ts:780-798`、`:746-747` |

### 11.3 两条附带纪律

1. **id 的可读性边界**：pane / split / float 的 id 只在**本 scope 内**有意义。
   不要把它们放进宿主 domain 的记录键（[§3](#3--两套键规则别混)），
   也不要把它们当作稳定的跨设备身份。
2. **实例 id vs 类型 id**：`tab.type` 是**全局稳定**的（它出现在落盘 payload 里，
   插件靠它认领）；`tab.id` 是**本地**的、可被 re-id 的（§7）。不要用 `tab.id` 做去重键的**唯一**依据
   （同一只票在两个 pane 里各开一个是合法的：参照实现专门有 `mintTabId()` 允许不去重的打开，
   `state.ts:114-119`）。

### 11.4 这条要**写成测试**，不是靠注释

[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 逐字要求"我们要把这条**写成测试**"。
可执行的形式：

- 造一份 payload，里面有 `pane:7` / `split:3` / `float:2`；
- `hydrate` 之后，连续 `splitPane` 两次、`openTab` 三次、`floatTab` 一次；
- 断言：① 所有 leaf / split / float 的 id **两两不同**；② 每一次 `openTab` 之后
  "持有该 tab id 的容器数 === 1"；③ 计数器**从未下降**（对 `reduceFor` 也断言一遍：
  先 `reduceFor(旧分片, …)`，再在活跃分片 `openTab`，id 仍不撞）。

---

## 12 · 逃生口

### 12.1 名称与完整语义

参数：**`?dsh-invest-reset`**（[04 §5.1](./04-window-manager.md) 第 7 段定稿）。

| 形态 | 清什么 | 什么时候生效 |
|---|---|---|
| `?dsh-invest-reset`（无值） | **当前 scope** 那一份；**scopeKey 解析不出来**（没有会话/没有工作区）⇒ 我们前缀下的**全部** | 冷载入**与**运行中 |
| `?dsh-invest-reset=all`（**（推断）**） | 我们前缀下的**全部** | 同上 |
| `?dsh-invest-reset=<encoded scopeKey>`（**（推断）**） | 指定的那一个分片 | 同上 |

**（推断）** 的理由：逃生口要救的场景是"某个分片里有坏状态，页面一进去就卡死"。
此时"多清一份"的代价（用户重开几个 tab）远小于"没清掉那一份"的代价（页面还是卡死）。
而带值的形态让"`global` 分片坏了、但我想保住我工作区的布局"成为可能。

### 12.2 四个必须写清的点

1. **清哪一份**：只清**我们前缀下**的那一个/那几个键。
   **绝不 `localStorage.clear()`** —— 它与所有插件共享同一个源（[§1.3](#13-localstorage-的代价逐条写清) 第 1 条），
   清全部等于把别人的数据一起删了。前缀检查是硬要求。
2. **什么时候清**：
   - ① **第一次 hydrate 之前**（模块激活/冷载入时读 URL 决定"这次载入不用持久化"）。
     参照实现就在这一步（`state.ts:672-697` 的 `loadState`）。
   - ② **运行中参数出现时**（用户不刷新页面、只是改了 URL，或点了我们设置页里的"重置布局"按钮）。
     ⚠️ 这一步要做两件参照实现不需要做的事（**（推断）**，理由随后）：
     - **先清掉该分片的挂起 persist timer**，否则被删掉的那份会被 200ms 后的 timer **又写回来**
       （[§6.3](#63-什么时候强制-flush逐条给理由) 第 5 条）。
     - **缓存命中的分片也要重新检查参数**：参照实现的 `resetRequested()` 每次 hydrate 都读
       `window.location`（`state.ts:663-670` 是一个**无状态查询**），但它的 `loadState` 只在
       **冷载入**里跑，命中缓存就不再读参数 ⇒ 对已缓存的分片无效。
3. **参数消失后如何恢复持久化**：`resetRequested()` 是**无状态查询**
   （`new URLSearchParams(window.location.search).has(RESET_PARAM)`，`state.ts:663-670`），
   所以参数一从 URL 消失，下一次 hydrate/persist 就恢复 —— **不需要**任何"我已重置过"的标记位。
   ⚠️ **但我们加一条参照实现没有的**：**参数在场期间"持久化暂停"**（persist 直接短路）。
   理由（**（推断）**）：参照实现的语义其实是**破坏性**的 —— 它 `removeItem` 之后，
   默认布局会在 200ms 后被写回磁盘，于是"我加个参数看一眼、然后去掉参数"会**永久毁掉原布局**。
   暂停写入之后，参数消失后的**第一次变更**才恢复写盘，原布局在"只是看一眼"时得以保留。
4. **它救的那个故障模式**（参照实现逐字，带 issue 号）：
   **issue #369** —— `When a restored tab hangs the page on mount (the #369 freeze loop), reloading
   into the same state replays the hang forever; this param starts from the default layout and
   clears the stored copy, breaking the loop`（`state.ts:653-660`）。
   我们的同族故障（[04 §5.1](./04-window-manager.md) 逐字："我们会有同样的故障模式
   （窗口 meta 里的东西来自插件）"）：某个 tab 的 `meta` 里存着**子插件写的**坏值
   （一个已删工作区的 id、一个 NaN 的视口、一个死循环的过滤条件），子插件在挂载时对它
   表现出无界循环 ⇒ reload **永远重放**。此时用户唯一的出路就是清 `localStorage`，
   而普通用户不会。所以逃生口**必须有**。

### 12.3 可发现性（这一条参照实现没做，我们做）

**（推断）**：把"重置布局"做成**设置页里的一行按钮**（走 `resetScope(活跃 scopeKey)`，
不依赖 URL、不需要刷新），并在 README 里写明 URL 形态。
理由：卡死的页面里 URL 参数是唯一还能用的入口（用户可以在地址栏改），
但如果页面没卡死、只是布局乱了，让用户去改 URL 是反直觉的。
两条入口指向**同一个** `resetScope`，只有一处实现。

### 12.4 逃生口不解决什么（写下来免得被当成万灵药）

- 它**不**修数据面的坏状态（自选/持仓在宿主 domain 里，逃生口不碰）。
- 它**不**修"某个 tab 的 `meta` 坏了但实例本身还在"的情况 —— 清完之后布局是默认的，
  但如果用户**再打开**那个坏 tab，坏 `meta` 可能被新的打开动作重建。真正的收口是
  [§9](#9--孤儿-tab) 的"占位卡不丢弃实例"与 [§8.1](#81-刻意不恢复) 的"不恢复一次性状态"。

---

## 13 · 与 `DockSurface` 的接缝

[04 §2.6.9](./04-window-manager.md) 末尾「✅ 已定（2026-10）：采用 `DockSurface`」，并留下
**两条前置**：① 状态归属；② 无障碍缺口由谁补。本节把 ① 用**源码**回答掉，并给出两条方案的取舍。

### 13.1 状态归属：**`DockSurface` 不自持树**（前置 ① 已解）

| 事实 | 证据 |
|---|---|
| 它**收**布局、**报**意图 | `readonly state: LayoutState` + `readonly intents: DockIntents`（`DockSurface.tsx:30`、`:57`，`dock-adapter.ts:6-8`：`The kit's outward contracts: state in, intents out. … The kit itself holds no copy`） |
| 意图只在**手势结算**时上报一次，不是每帧 | `DockSurface.tsx:6-9` 逐字：`A gesture only previews until it ends, then leaves through one intent, so **the embedder's operation sequence stays the single source of truth**`；`dock-adapter.ts:69-71` 逐字：`Each call is one settled intent — never a drag frame` |
| 它的本地 React state **只有**"手势预览"与"像素量测" | `DockSurface.tsx:96-102`（`Preview`）、`:171-172`（`preview` / `fits`）；`:183-192` 的 `remeasure` 只算"这一栏还放得下两个半边吗" |
| 它**明确支持**"布局存在外部 store 里"的用法 | `dock-controller.ts:8-9` 逐字：`The decisions live in planner.ts so **an embedder holding its layout in an external store shares them rather than reimplementing them**`；`dock-planner.ts` 的那批 `plan*` 是**纯函数**并作为公开导出（`ui-dockkit/src/index.ts:47-53`） |
| 它不吃我们的 DOM 结构 | 它自己在挂载元素上打 `data-dockkit-*` 标记（`DockSurface.tsx:293`），从 DOM 读矩形（`measure.ts` 的 `paneElements`）用于"还放得下吗" |

⇒ **前置 ① 的答案是：`DockSurface` 是一个受控的渲染层 + intent 面，它自持的只有手势预览与像素量测。**
[04 §2.6.9](./04-window-manager.md) 里"如果 `DockSurface` 自持全局状态或只支持单份布局，
就要么由我们持有树…要么放弃它"的那个 if **不成立**，所以"我们持树 + 它当纯渲染层"这条路**成立且是被设计的用法**。

### 13.2 前置 ②：无障碍缺口在**分隔条**，我们只能在外面补

`PaneTree.tsx:43-47` 的分隔条是一个裸 `<div>`：只有 `className`、`data-dockkit-divider`
与 `onPointerDown`。**没有 `role="separator"`、没有 `tabIndex`、没有键盘处理**
（与 04 §2.6.9 引的它自己 README 的自认一致）。我们**不能**改宿主源码
（[04 §0.1](./04-window-manager.md) 禁令 2 与我们的 AGENTS 约定），所以：

- **在外面补**：我们自己的 tab 条/工具区提供键盘与菜单入口 ——
  「左右分栏」「上下分栏」「撤销分栏」「把 tab 移到下一个 pane」「浮出/入栏」，
  每条都是一个 `reduce`（它们**不依赖** dockkit 的 divider）。
- **并写下来**：分隔条的**拖拽**这条路对键盘用户不可用（已知缺口），
  不做"我们给它加 role"的假承诺。
- 顺带一条同源的好处：这些入口用**我们的**字典（`i18nZh.ts` / `i18nEn.ts`），
  而 dockkit 的 `DockLabels` 要求**全部**字符串（含无障碍名）由我们本地化
  （`dock-adapter.ts:11-18` 逐字：`Accessible names are included: a control with no visible text
  still needs one, and the kit must not invent it`）⇒ 需要一层把字典接进 `DockLabels` 的适配。

### 13.3 两条方案的取舍

> 这是 [04 §2.6.9](./04-window-manager.md) 说的"**采纳的前提，不是细节**"。

**方案 A（推荐）：我们持树 + `DockSurface` 当纯渲染层，复用它的 `planner`。**

```
LayoutStore（真源：ScopeLayout，落 localStorage）
   │  toDockState(layout): LayoutState            ← 纯投影
   ↓
<DockSurface state={dockState} intents={ourIntents} labels={…} renderTab={…} />
   ↑  intents.{focusTab,focusPane,splitPane,addTab,closeTab,placeTab,dropTab,floatTab,resizeSplit}
   │  → 调 dockkit 的 plan*（纯函数）→ 得到 LayoutOp[] → 我们自己 apply 到 ScopeLayout
   └  fromDockState(dockState): ScopeLayout       ← 反投影（只在需要整体替换时用）
```

**方案 B：退让给它 —— 每个 scope 一个 `DockController`，我们只做 scope 切换 + 落盘。**

| 维度 | 方案 A（我们持树 + planner） | 方案 B（每 scope 一个 `DockController`） |
|---|---|---|
| 谁是单一真源 | **`LayoutStore`**（[§4](#4--store-契约) 的口径不变） | controller 集合；我们的 store 退化成"controller 注册表 + 持久化适配器"，[§4.3](#43-单一真源与生命周期) 的口径要改 |
| reducer 要不要自己写 | 要（但**决策**复用 `plan*`，[§5](#5--reducer-清单)） | 不用：`splitPane` / `dropTab` / `floatTab` / `unfloatPane` / `placeTab` / `resizeSplit` / `focusTab` / `focusPane` / `addTab` / `closeTab` / `duplicateTab` 全是现成方法（`dock-controller.ts:149-246`） |
| 免费得到的东西 | 无（我们自己控） | **undo/redo**（`Sequencer` / `record` / `stepBack` / `stepForward` / `canStepBack`，`ui-dockkit/src/index.ts:27-30`；`FocusOp` 会被折叠成一个历史步，`dock-types.ts:194-195`）；**`MAX_DOCK_PANES = 4` 的预算**与 `clampSizes` 的地板（`dock-constraints.ts:10-13`、`:87-118`） |
| tab 的**插件私有态**（`Tab.meta`） | 我们自己的 `Tab` 里就有 `meta` | **没有位置**：dockkit 的 `TabRecord` 只有 `id / kind / contentId / title`（`dock-types.ts:93-98`）。必须**另存一份 `Map<TabId, meta>`** 并保证与 `LayoutState.tabs` 同步 ⇒ 又一处"两个地方各存一份权威状态" |
| 落盘格式 | `ScopeLayout`（[§2](#2--数据形状)） | 要么照抄 `LayoutState`（**扁平 id 索引表**：`nodes: Record<NodeId, LayoutNode>` + `tabs: Record<TabId, TabRecord>`，`dock-types.ts:105-118`），要么再写一层投影。扁平格式的白名单重建要**两趟**（先建 nodes、再校验引用完整性），而递归树的 sanitize 是**一趟**且天然能加深度上限 |
| **reload 后播种** | 我们自己的 `counters`（[§11](#11--id-与计数器)） | `DockController` **硬编码** `createIdMinter()`（`dock-controller.ts:63`），`createIdMinter(seed)` 的 `seed` 被丢掉了（`dock-initial.ts:23`）⇒ 想播种只能 `replay()` 一份 ops 序列（`ui-dockkit/src/index.ts:26`），而那份 ops **本身就是第二份要落盘的状态** |
| 浮窗几何的坐标系 | 我们自己的 `window-layer`（**帧坐标**，[04 §2.1](./04-window-manager.md)） | dockkit 的浮窗是**视口坐标**（`dock-types.ts:49-50` 逐字 `Viewport rectangle`；`FloatLayer.tsx:12` 逐字 `panels are positioned in viewport coordinates`）⇒ 与 [04 §2.1](./04-window-manager.md) 冲突 |

**选 A。** 三条理由：

1. **`DockSurface` 的契约就是为 A 写的**（`dock-controller.ts:8-9` 逐字），而 A 保住了
   [§4](#4--store-契约) 的单一真源、[§7](#7-反序列化白名单逐字段) 的白名单、
   [§10](#10-版本与迁移) 的迁移、[§11](#11--id-与计数器) 的播种 —— 这四件事在 B 下**一件都不省**。
2. **B 会把 `Tab.meta` 赶到第二份状态里去**，而那正是 [08 §5](./08-engineering.md)
   点名的反模式（"两个地方各存一份权威状态 ⇒ 两套持久化互相打架"）。
3. **B 的浮窗是视口坐标**，与 [04 §2.1](./04-window-manager.md) 的"帧坐标更好
   （窗口几何不随窗口缩放而漂移）"直接冲突，而 04 是权威。

**A 的具体做法**（可照着实现）：

1. **投影** `toDockState(layout): LayoutState`（纯函数）：
   - 树：`Split` → `{ kind: 'split', id, axis: dir, children: [...], sizes }`；
     `Leaf` → `{ kind: 'pane', id, host: 'dock', tabs: [tab.id…], activeTabId: active ?? undefined, rect: undefined }`
     （`dock-types.ts:58-81` 的形状；注意它用 `axis: 'row' | 'column'`，
     我们是 `dir: 'row' | 'col'` —— **`col` → `column` 的换名必须在一处完成**）；
   - `tabs`：`Tab` → `{ id, kind: type, contentId: /* 见下 */, title }`；
   - `rootId`：树的根 id；`floats: []`（浮窗我们自己渲染，见下）；`activePaneId`；`expanded` / `mode` 用我们的值。
2. **`contentId` 是我们的 `dedupeKey`**：dockkit 用它做 `openContent` 的去重
   （`dock-types.ts:90-91` 逐字：`contentId is the identity openContent de-duplicates against,
   so two tabs sharing it are deliberate copies of one thing`）。
   [04 §2.5.1](./04-window-manager.md) 的 `dedupeKey` 正好是这个东西 ⇒ **两者是同一个概念，映射即可**。
3. **`intents` 就是我们的 reducer 入口**：`focusTab` / `focusPane` / `splitPane` / `addTab` /
   `closeTab` / `closeFloat`（对应 `closeTab`）/ `placeTab`（→ 我们的 `moveTab`）/
   `dropTab`（→ `moveTabToEdge`）/ `floatTab`（→ 我们的 `floatTab`，但**几何自己算**：
   dockkit 给的是视口 `FloatRect`，要换算成帧坐标 —— `frameRect = viewportRect − frame.getBoundingClientRect().topLeft`；
   或干脆忽略它给的位置、用我们自己的 `cascadeGeometry`（`service.ts:294-305`））；
   `resizeSplit`（→ 我们的 `setSplitSizes`，因为 dockkit 上报的是**净结果** `sizes`，`DockSurface.tsx:271-273`）。
4. **浮窗继续由我们自己的 `window-layer` 渲染**（[04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 的"浮窗不外包"**仍然成立**），
   而 `LayoutState.floats` 恒为 `[]`。理由：坐标系（帧 vs 视口）+ 最小化/最大化
   （dockkit 的 `PaneNode` **没有** minimized 概念，`dock-types.ts:72-81`）。
   ⇒ 于是 [§16](#16--与既有文档的差异) 第 7 条会说明：**04 §2.6.9 说"`DockSurface` 是平铺布局、不含浮窗"
   这一句在源码层面不准**（`FloatLayer` 存在），但**结论（浮窗不外包）依然成立**，只是理由换成了坐标系与状态语义。
5. **`keepMounted` 拿不到，要自己接**（见 [§13.4](#134-tab-body-的保留与-dockkit-的冲突)）。

### 13.4 tab body 的保留，与 dockkit 的冲突

| 事实 | 证据 |
|---|---|
| `DockSurface` 走 `PaneTree` → `TabPanel`，**只渲染活动 tab 的 body** | `DockSurface.tsx:300-303`（`draw` 里是 `PaneTree`）；`TabPanel.tsx:439-444`：`{active === undefined ? <p …emptyPane/> : callbacks.renderTab(active)}` |
| **有**保留策略的是另一条路：`DockLayout` = `DockSurface` + `TabLayout` | `DockSurface.tsx:306-316`；`TabLayout.tsx:15-20` 的 `TabRetention { keepMounted?: (tab) => boolean; active?: boolean }`，`:102` 的 `visited && (retained \|\| (active && selected))` |
| ⚠️ 但 `DockLayout` **把树限制成"一个 pane 或两个横向 pane"，否则直接 `throw`** | `TabLayout.tsx:131-133` 逐字：`if (root.kind === 'split' && (root.axis !== 'row' \|\| root.children.length !== 2)) throw new Error('DockLayout requires one pane or two horizontally split panes')` |

⇒ **冲突**：[04 §2.6.2](./04-window-manager.md) 的"3 层分栏 / 四方向分裂"是已定的产品形状，
而 `DockLayout` 只支持两栏横向。**（推断）的结论：用 `DockSurface`（通用树），不用 `DockLayout`**，
于是 `keepMounted` 这个能力**拿不到**，必须自己接。接法（**（推断）**，但每一环都有依据）：

1. 给 `DockSurface` 传的 `renderTab` **不渲染单个 tab**，而是渲染一个**稳定的**
   `PaneBodyHost`（模块级函数组件，**不能**在渲染期新建函数 —— 宿主侧的
   [client/AGENTS 规则 8](../../references/deepseek-harness/packages/client/AGENTS.md) 逐字：
   `Creating a Component function during render intentionally remounts that local subtree and
   resets its local state`）。
2. `PaneBodyHost` 从 `tab.id` 反查它所在的 pane（`leafWithTab`），把**该 pane 的全部 tab**
   各渲染一个 cell，非活动的加 `hidden`（照 `TabLayout.tsx:79` 的 `hidden={!selected}`）。
   于是"切 tab"只改 `hidden`，**不卸载** —— 这正是 [04 §2.5.4](./04-window-manager.md) 要的。
3. **首次显示才挂载、之后不卸载**：`TabLayout.tsx` 的 `visited` 门（`:102`）值得照抄 ——
   它让"reload 后 12 个窗口"不必一次把 12 个 body 全建出来，而 [04 §2.5.4](./04-window-manager.md)
   的理由（"一旦卸载，编辑器丢草稿、树丢展开态"）**只要求"挂载过就不卸载"**。
   ⇒ 这条要写进 [§15](#15-验收清单) 的"逐像素恢复"验收里（它**不**要求 reload 时把全部 body 建出来）。
4. `visible` 的公式（契约面，[06 §2.3](./06-plugin-contract.md) 要求 `false` 时必须停轮询/动画）：
   ```
   visible = 外壳第②行选中了这个 tab
           ∧ 它属于当前 scope
           ∧ 它是所在容器的活动 tab
           ∧ 容器未最小化（浮窗 state !== 'minimized'）
   ```
   —— 注意"非活动 tab 仍然挂载"与"它 `visible === false`"是**同时成立**的（[04 §2.5.4](./04-window-manager.md) 末句）。

### 13.5 "买"的另一半：把它的三条实测缺陷逐条验在它身上

[04 §2.6.9](./04-window-manager.md) 的"✅ 已定"后果 1 逐字要求：**那三条缺陷要在它身上逐条确认不存在，
并写成测试**。它的实现是另一份代码，但**同族的坑**在它的形状里是可见的：

| 参照实现的缺陷 | dockkit 的形状 | 要验什么（[§15](#15-验收清单) 里各一条） |
|---|---|---|
| `sizes` 与 `children` 失配 ⇒ reload 后整棵树作废 | `SplitNode` 的 `sizes` 注释逐字：`Same length as children, each above zero, summing to 1`（`dock-types.ts:64-65`）；`clampSizes` 保证地板与和为 1（`dock-constraints.ts:87-118`）；但 `LayoutState` **没有**载入期校验（它是纯类型） | 我们的 sanitize（[§7](#7-反序列化白名单逐字段)）必须自己判；断言"删掉一个孩子后 `sizes` 与 `children` 仍等长"（**这是我们的 reducer #2 / #8 的责任**，dockkit 不代劳） |
| 陈旧落点静默丢 tab | `placeTab` / `dropTab` 是 planner；`planDropTab` 会不会对陈旧 id 返回空 ops？**未找到**（本文没有读 `planDropTab` 的实现） | 我们**必须**在调 planner **之前**自己校验两个 id（[§5](#5--reducer-清单) #5 / #6 的不变量 ①"落点是数据，不是索引"）；并断言"陈旧落点 ⇒ 状态同引用" |
| id 计数器跨 reload 复位 | `DockController` 硬编码 `createIdMinter()`（`dock-controller.ts:63`） | 走方案 A 时这条**不适用**（id 由我们的 `counters` 铸）；断言 [§11.4](#114-这条要写成测试不是靠注释) |

---

## 14 · 失败与诊断

### 14.1 纪律："持久化写入失败必须让用户知道"

这条不是洁癖，它有**真实事故**背书：dsh-git 的 `persist()` 故意不抛错，
于是**路由在磁盘满时照样回 `{ok:true}`，而 `health` 同时说不可持久化** ——
两条通道自相矛盾（[04 §5.1](./04-window-manager.md) 的"四条教训"表末行逐字）。

⇒ 对我们的要求：

| 情形 | 用户看到什么 | 诊断出口 |
|---|---|---|
| **写盘失败（配额满/不可用）** | 一次明确的提示："布局不会被记住（原因）"。**只报一次**（同一原因不重复） | `store.lastWriteError()`（**不进 `ScopeLayout`**）；外加一条 `warn()` 走我们既有的诊断管道 |
| **`localStorage` 完全不可用** | 同上，但文案是"这台机器上不记布局" | `persistent: false` 语义（对照 `store.ts:36-42` 的三个字段） |
| **payload 坏到回落默认** | 界面上**没有**布局（一个空 pane），**没有说话**（推断：布局是次要的，弹窗打断更糟） | 一条 `warn()` + 磁盘上那份**保留**（[§10.4](#104-bump-时--必须同时-做的四件事) 第 3 条）⇒ 用户可以手工抢救 |
| **版本比当前新（降级安装）** | 同上（空布局） | 一条 `warn()`：版本号 + 期望版本号 |

### 14.2 我们已有的三态回报要**对齐**，不要造第四套

我们**已经**有一套三态（宿主 storage domain 的）：
`storageError`（**打开/读**失败的原因）/ `lastWriteError`（**打开成功但写不进去**的原因）/
`persistent`（把两个失败面合一）（`store.ts:9-11`、`:36-42`、`:146-151`）。

**（推断）的建议**：`localStorage` 这一侧的诊断读数**照它的形状命名**
（`persistent` / `storageError` / `lastWriteError`），但**不要合并成同一个对象**：
两者是**两条独立的路**（布局 vs 用户数据），把它们合成一个 `error` 正是 dsh-git 那个
"health 撒谎"的成因。诊断页（或设置页的"存储"段）应当**并列显示两行**：

```
布局（这台机器的浏览器）   ✓ 可写 / ✗ 配额满: QuotaExceededError
用户数据（宿主 storage）   ✓ 可写 / ✗ storage domain 已关闭
```

并且与 [05 §3.4](./05-data.md) 的三态纪律一致：**每一次读取/写入都必须落到"成功"或
"可重试的失败说明"，永不落进永恒的转圈**。

### 14.3 "不许撒谎"的具体判据（可测）

1. 写失败之后，**任何一个**报告"布局已保存"的通道都不许继续报 true
   （对照 dsh-git：路由回 `ok` 而 health 说不持久化 = 撒谎）。
2. 写失败之后，**界面必须照常可用**（可以继续开/关 tab、拖分隔条），只是不落盘。
3. 写失败之后，**必须有至少一个用户可见的文本**（[AGENTS.md](../../AGENTS.md) 的数据态约定：
   "每个状态都要有可断言的文本，不要只靠视觉"）。

---

## 15 · 验收清单

> **2026-11-27 核对：这 20 条是"布局落盘"的目标验收，当前一条都不适用**
> （没有 `LayoutStore`、没有 `layout.ts`、没有布局键）。等 §2 的接口落成后再按此验收；
> 现在能通过的只有窗口层的**行为**用例（拖拽/abort/最小化收标题栏），见
> [`tests/client/window-layer.spec.tsx`](../../packages/dsh-invest/tests/client/window-layer.spec.tsx)。

每条一句、可执行，并**指定验证层**（照 [AGENTS.md](../../AGENTS.md) 的三条验证链分工）。
"假存储" = 一个实现了 `getItem/setItem/removeItem` 并**计数** `setItem` 调用的替身。

| # | 断言 | 层 | 怎么测 |
|---|---|---|---|
| 1 | **12 个窗口 + 3 层分栏后 reload 逐像素恢复**：同一份 payload 经过 `JSON.stringify` → `JSON.parse` → `sanitize` 后，树的形状（含每个 split 的 `dir` / `sizes`、每个 leaf 的 `tabs` 序与 `active`）、`floating` 的数组序与几何、`activePane`、`unread` **逐字段相等** | 单测 | round-trip 断言；用 3 层分栏（4 个 pane，正好是 dockkit 的 `MAX_DOCK_PANES`）+ 12 个 tab |
| 2 | **写盘只在松手后发生**：模拟 `pointerdown` → 20 次 `pointermove` → `pointerup`，假存储的 `setItem` 计数为 **0，直到**推进去抖时钟后为 **1** | 单测（jsdom） | 断言拖动期间计数 = 0；`flush()` 后 = 1（[§5.3](#53-拖动三样缺一不可第四样是-abort)） |
| 3 | **非活跃 scope 的待写不会被活跃 scope 的写取消**：`reduceFor(B, …)` → `reduce(A, …)` → 推进时钟 → A 与 B **各写一次**，且 B 的内容是它自己的 | 单测 | 假存储按 key 记录写入内容（`state.ts:1117-1124` 的 bug 形态） |
| 4 | **重复 id 的反序列化只让一次 open 落进一个 pane**：payload 里 `pane:1` 出现两次 → `hydrate` → `openTab` → 断言"持有该 tab 的容器数 === 1"且所有节点 id 两两不同 | 单测 | 参照实现的用例断言 `owners.length === 1`（`state.ts:121-128`） |
| 5 | **配额满时界面照常可用且报一次警**：假存储的 `setItem` 抛 `QuotaExceededError` → 连续两次 `reduce` + `flush` → 断言 ① 状态已变（界面可用）；② `lastWriteError` 非空；③ 用户可见文案出现**一次**（第二次 reduce 不重复报） | 单测（jsdom） | [§14.3](#143-不许撒谎的具体判据可测) |
| 6 | **`sizes` / `children` 同生同死**：从 ≥3 孩子的 split 里 `closeTab` 掉一个 leaf → 断言 `sizes.length === children.length` 且和为 1（容差 1e-9） | 单测 | [§5](#5--reducer-清单) #2 / 助手 `assertSizes`；这是参照实现的缺陷 1 |
| 7 | **陈旧落点整次无操作**：`moveTab` / `moveTabToEdge` 传一个不在树里的 `toPane` → 断言返回**同一引用**且没有任何 tab 消失 | 单测 | [§5](#5--reducer-清单) #5 / #6；参照实现的缺陷 2（它的测试只覆盖 `tabId` 不存在） |
| 8 | **一次 open 只落一个 pane**（正向）：`splitPane` 后把 `activePane` 指向第二个 pane，`openTab` → 断言它落**第二个** pane（不落 `firstLeaf`） | 单测 | [04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 尾的裁定 |
| 9 | **计数器只升不降**：`reduceFor(旧分片, …)` 之后再在活跃分片连续 `splitPane` → 断言新 id 与旧分片、与活跃分片的持久化 id **都不相等** | 单测 | [§11.4](#114-这条要写成测试不是靠注释) |
| 10 | **切工作区不产生写盘**：`focusScope(A)` → `focusScope(B)` → `focusScope(A)`，假存储 `setItem` 计数 = **0** | 单测 | [§6.3](#63-什么时候强制-flush逐条给理由) 的"刻意不 flush" |
| 11 | **卸载 / 页面隐藏会强制落盘**：`reduce` 后立刻 `flushAll()`（或派发 `pagehide`）→ 计数 = 1，且内容是最新状态 | 单测（jsdom） | [§6.3](#63-什么时候强制-flush逐条给理由) #1–#3 |
| 12 | **逃生口**：① `?dsh-invest-reset` 下 `hydrate` 读到默认布局，且我们前缀下的那个键被删；② **别的插件的键没被删**（预先在假存储里塞一个 `other-plugin:x`）；③ 参数消失后**下一次变更**恢复写盘；④ **参数在场期间不写盘** | 单测（jsdom，可改 `location.search`） | [§12](#12-逃生口) |
| 13 | **孤儿 tab 双向**：① 类型未注册 → 渲染占位卡（文案可断言）且实例仍在布局里、照旧落盘；② 随后注册该类型 → 同一位置变成真内容（不重建、不丢失 `meta`） | 单测（jsdom） | [§9](#9--孤儿-tab)；已有用例 `tests/client/window-layer.spec.tsx:330` 覆盖 ①，**② 待补** |
| 14 | **"布局跟着这台机器"的文案存在且可断言** | 单测（jsdom） | [§1.3](#13-localstorage-的代价逐条写清) 第 3 条；[AGENTS.md](../../AGENTS.md) 的"每个状态都要有可断言的文本" |
| 15 | **memo 的 key 列全**：用一个计数渲染器，断言 ① 只改 `resizeSplit` 的 `sizes` 时内容单元**不重渲染**；② `moveTab` 后 `containerId` 变化 ⇒ 重渲染一次；③ `scopeKey` 变化 ⇒ 重渲染 | 单测（jsdom） | [§5.2](#52-memo-的-key-必须显式列全几何操作不许击穿它)；`tab-content-memo.ts:37-48` 的形态 |
| 16 | **拖动中断不留半路状态**：`pointerdown` → move → `pointercancel` → 断言分数**回到按下时那一份**且 store 没被写过 | 单测（jsdom） | [§5.3](#53-拖动三样缺一不可第四样是-abort)；与 `tests/client/window-layer.spec.tsx:239` 同款 |
| 17 | **`DockSurface` 的三条同族缺陷逐条验在它身上**（[§13.5](#135-买的另一半把它的三条实测缺陷逐条验在它身上)）：`sizes`/`children` 一致、陈旧落点无操作、id 不撞 | 单测 + 一条 e2e | [04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 的"✅ 已定"后果 1 |
| 18 | **真实浏览器里跑一遍**：合并/分栏/浮出/入栏/拖动分隔条/reload，全程无 `pageerror`、无 console error，且 reload 后布局与操作后一致 | **e2e**（真 `dsh web` + Playwright） | 参照实现的 e2e 清单（`free-window.md:56-63`）形态。依据：jsdom 复现不了 portal/pointer capture/dockkit 几何（`free-window.md:60` 的教训逐字） |
| 19 | **产物面**：`renderTab` 用的组件是从 `lib/**` 接上的、`DockLabels` 的每条都有本地化文案（无硬编码中文/英文） | `pnpm run verify` + 构建期类名/令牌检查 | [AGENTS.md](../../AGENTS.md) 的三条验证链分工 |
| 20 | **不撒谎**：写失败后再没有任何通道报"已持久化" | 单测 | [§14.3](#143-不许撒谎的具体判据可测) 第 1 条 |

---

## 16 · 与既有文档的差异

逐条说明**我改了哪个口径、为什么**。（冲突时以 04 与 09 为准 —— 下表里凡是"我改 04"的地方，
都是 04 内部两处互相矛盾、我必须选一条。）

1. **04 §5.1 的表里有两行是"布局进宿主 storage domain"时期的遗留。**
   它的"per-record 的 key 有字符集限制 ⇒ `ScopeKey = 'session:<id>'` 里的 `:` 不能直接当 key
   ⇒ 编码成 `session_<id>`"这一行，在 §5.0 定下"布局进 `localStorage`"之后**对布局不再适用**
   （`localStorage` 键没有字符集限制）。**我的处理**：[§3](#3--两套键规则别混) 把两套键规则并列写清，
   并明确"同一个 scopeKey 在两边长得不一样"；宿主那套规则**仍然适用**于自选/持仓/成交/数据源配置。
   理由：§5.0 是这一节里最后定稿的口径（它自己写着"我先前写的是…那条作废"）。

2. **`scopeKey` 的取值集合**：[04 §2.3](./04-window-manager.md) 只有 `workspace:<id>` 与 `global`，
   而既有代码 `scope.ts:26` 有三种（`InvestScopeKind = 'global' | 'workspace' | 'session'`）。
   **我的处理**：布局分片**只取前两种**（[§0](#0--取材约定与术语) 术语表）；
   `session:` 仍然可能被窗口层的别处用到，但它**不得**成为布局的分片键。
   理由：04 §2.3 逐字"**为什么不能有 `session` 作用域**：如果 tab 列表既能按工作区变、又能按会话变，
   用户就会遇到'我换了个会话，我之前开的 tab 去哪了'"。
   ⚠️ **这条需要一次代码与文档的对齐**（`scope.ts` 的第三种取值是否还该存在），我**没有**改代码。

3. **`sizes` 非法时的处置：04 内部两处冲突，我选 §2.6.8。**
   §2.6.8 说"非法 `sizes`（长度不符 / 非正 / 和不为 1）**回退到均分**，而不是信任磁盘上的数字"；
   §5.2 的表又把"`sizes` 与 `children` 不等长、size 非正或非有限"列为**结构性错 ⇒ 整份回落默认**。
   **我的处理**（[§7.1](#71-逐字段的降级矩阵) 的 `sizes` 行）：**能确定 `children` 个数时就降级到均分/归一化**
   （长度不符 ⇒ 按 `children.length` 重算均分；非有限/非正 ⇒ 替换成均分值并归一化；和 ≠ 1 ⇒ 归一化），
   只有 `children` 本身非法时才整份默认。
   理由：① §2.6.8 更具体；② 它更宽容 —— 宁可画出一个布局也不要丢掉用户的 12 个 tab；
   ③ `children` 是可信的结构信息，所以"均分"是可计算的（均分不需要信任磁盘上的任何数字）。

4. **浮窗几何越界：`free-window.md:52` 说"几何钳入当前视口"，[04 §2.1](./04-window-manager.md) 说"不重算"。**
   **我的处理**：**载入期不改写几何，渲染期 clamp**（[§7.1](#71-逐字段的降级矩阵) 的 `floating[*].geometry` 行）。
   理由：04 §2.1 是权威，且它的理由更硬（"帧尺寸变化时几何不重算 —— 只在渲染期做 clamp 到至少留
   `KEEP_ON_SCREEN`"）；在载入期改写会让"换显示器后窗口位置漂移"变成**永久**的。

5. **`counters` 非法时的处置：参照实现降级成 1，我们不。**
   参照 `state.ts:710-716` 把非法 counter 降级成 **1**（理由：它只管浏览器 tab 的序号，
   最坏是复用空闲 id）。**我的处理**：**从持久化结构重新播种**（[§7.1](#71-逐字段的降级矩阵)、[§11.2](#112-三道防线逐条给症状) 第 4 道）。
   理由：我们的 counter 管 pane/split/float 的**结构 id**，撞了的后果是
   [04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 缺陷 3 的"一次打开落进两个 pane"，
   而这正是它自己称为"最贵的一个坑"的那个。

6. **我们自带 `version`，参照实现没有。** 参照的 `SidebarState` 没有版本字段
   （`state.ts:67-96` 逐字段核过），它靠"新字段自带缺省 + 白名单退役"（[§10.2](#102-参照实现侧它没有-version)）。
   **我的处理**：`ScopeLayout.version` + 逐级迁移链（[§10.4](#104-bump-时--必须同时-做的四件事)）。
   理由：逐字段降级**能覆盖"加字段"，不能覆盖"改含义/改名/改类型"**，
   而 `localStorage` 没有宿主的 `compatibleVersions` 机制可以兜底（[§1.3](#13-localstorage-的代价逐条写清) 第 6 条）。

7. **04 §2.6.9 的"`DockSurface` 是平铺布局、不含浮窗"这一句在源码层面不准；但它的结论仍然成立。**
   源码事实：dockkit 有 `FloatLayer.tsx`（整个文件），`LayoutState.floats: readonly PaneId[]`
   （`dock-types.ts:110-111`，bottom-to-top），并且有 `float` / `unfloatPane` / `moveFloat` / `resizeFloat`
   四个 op（`dock-types.ts:164-171`）。
   **我的处理**：[§13.3](#133-两条方案的取舍) 第 4 条 —— **浮窗仍然不外包**，
   但理由从"它不含浮窗"换成两条更硬的理由：① 它的浮窗是**视口坐标**
   （`dock-types.ts:49-50`、`FloatLayer.tsx:12`），与 [04 §2.1](./04-window-manager.md) 的**帧坐标**冲突；
   ② 它的 `PaneNode` **没有** minimized/maximized 概念（`dock-types.ts:72-81`），
   而我们的浮窗有（[§2](#2--数据形状) 的 `FloatState`）。
   理由：结论（不外包）是 04 的，我不动它；但"为什么"必须换成能站住的证据。
   **同时补上**：`LayoutState.floats` 与我们的 `floating` 都是"数组序 = 层序"，这一点两边一致。

8. **`zoneAt` 的四角归属：04 §2.6.9 说"x 先判 ⇒ 四角归左右"（那是参照实现的 `split-pane.tsx:105-109`），
   而 dockkit 用"最近边"语义（`dock-constraints.ts:52-63`：算到四条边的距离取最小，四角被对角线平分）。**
   **我的处理**：**采纳 dockkit 的最近边语义**（[§13.3](#133-两条方案的取舍) 的 `dropTab`）。
   理由：① 我们采用 `DockSurface`，意图面就是它发的；② 最近边语义对称、且是宿主既有行为
   （侧栏自己用它）；③ 04 那句本来就是在描述参照实现，不是我们的决定。
   ⚠️ 这条会**改 04 §2.6.9 里那张"拖放"行的口径**，落地时要同步改 04。

9. **`activeInstrument` 的归属**：[04 §2.4](./04-window-manager.md) 说"全局活动标的是**每个 scope 一份**"，
   而 `service.ts:435-440` 现在把它放在**内存**的 `ScopeState` 里（不落盘）。
   **我的处理**：[§2.1](#21-每个字段为什么在这个位置) 把它排除在 `ScopeLayout` 之外，
   归到"dashboard 状态 ⇒ 宿主 storage domain"（[§1.1](#11-两条路各自装什么)）。
   理由：本文的前提（[04 §5.0](./04-window-manager.md) 定稿）明确"dashboard 状态进宿主 domain"，
   而"我现在在看哪只票"属于视图/dashboard 状态，不属于"窗口摆哪儿"。
   ⚠️ **这与 [12 §5](./12-user-data.md) 的"dashboard 状态倾向与 tab 列表同一张表（待定）"冲突**：
   12 §5 把它列为**待定**，而 [04 §5.0](./04-window-manager.md)（更晚、且是本文的直接前提）把它定在宿主侧。
   ⇒ **以 04 §5.0 为准**。这条需要回写 12 §5 的状态（"待定"→"已定：宿主 domain"）。

10. **`expanded`（展开集）的位置**：参照实现放 `SidebarState.expanded`（全局一份，`state.ts:73-74`）。
    **我的处理**：**不放进 `ScopeLayout`**，进 `tab.meta`（[§8.2](#82-刻意恢复) 那行）。
    理由（三条，见 [§8.2](#82-刻意恢复)）：参照实现的文件树是**一个全局面板**，
    而我们可以有 N 个同类 tab；一个全局 `expanded: string[]` 表达不了"哪一份是哪个面板的"。
    这条**不新增决定**（04 没有规定展开集的位置），只是把参照实现的做法在我们的模型下修正。

11. **未读标记的键：参照按 **type**（`TabType[]`，`state.ts:81-89`），我们按 **实例 id**。**
    **我的处理**：`ScopeLayout.unread: string[]` 存 tab 实例 id（[§2](#2--数据形状)）。
    理由（**（推断）**）：我们没有"后台激活打开一个 tab 但不接管列"这条路径
    （那是参照实现 `unread` 的来源，见 `state.ts:82-88` 的注释），
    我们的对应场景是"这一格有新东西"（新推送/新成交/新公告）。
    **类型级**记账会把"所有 K 线 tab"一起点亮，那个点没有信息量；**实例级**才有。
    ⚠️ 04 §5.2 只说"未读标记**刻意恢复**"，没定形状 —— 所以我在这里**新增**了它的形状，
    按硬要求标为 **（推断）**。

12. **`?dsh-invest-reset` 的两处细化**（[§12.2](#122-四个必须写清的点) 第 2、3 条）：
    ① **参数在场期间暂停持久化**；② **运行中触发时必须先清挂起的 timer**。
    理由：04 §5.1 第 7 段只说"丢掉持久化布局回默认，并清掉那一份副本；参数消失后自动恢复持久化"，
    没有说"参数在场期间要不要写"。参照实现的语义是**破坏性**的（默认布局会在 200ms 后被写回），
    而"我加个参数看一眼"是逃生口的**次要用法**，不该毁掉布局。⇒ 我把 04 的口径**细化**（不是改动）。

13. **[U-06](./04-window-manager.md#u-06) 的旧推荐（布局进 host storage domain）已作废。** 现在的裁定在
    [04 §5.0](./04-window-manager.md#u-06)：布局与 tab 列表进浏览器 `localStorage`，
    用户数据才进宿主。本文按新口径写，旧推荐不再保留。

14. **[U-11](../../COMPATIBILITY.md#u-11) 的一条残余描述需要更新**：它说"`dockkit` 不在运行时 `node_modules` 里…
    它由 shell 的模块表提供"，这**不影响**本文；
    但本文 [§13](#13--与-docksurface-的接缝) 给出的新事实（DockSurface 受控 + 浮窗存在但坐标系冲突 + `DockLayout` 限制两栏）
    **应当回写 04 §2.6.9**，因为那一节有两处"动手前必须问清"的前置已被本文回答
    （① 状态归属已解；② 无障碍缺口定位在 `PaneTree.tsx:43-47` 的分隔条，我们只能在外面补）。

### "未找到"清单（不编造依据）

| 想知道 | 结论 |
|---|---|
| `DockSurface` 的 `planDropTab` 对**陈旧 pane id** 是返回空 ops 还是抛/丢 tab | **未找到**（本文没有读 `dock-planner.ts` 的 `planDropTab` 实现）。所以我按 [04 §2.6.9](#269-分栏树可实现的骨架以及必须不继承的三个缺陷) 的我们的规矩写：**调 planner 之前自己校验两个 id** |
| dockkit 是否有载入/反序列化/版本校验 | **未找到**（`LayoutState` 是纯类型，`ui-dockkit/src/index.ts:65-70` 的 React 面导出里没有任何 load/sanitize/migrate）⇒ 所以 [§7](#7-反序列化白名单逐字段) 与 [§10](#10-版本与迁移) **全是我们的**，买它不省这两节 |
| `localStorage` 配额在不同浏览器/隐私模式下的**确切**行为表 | **未找到**（没有在本仓库里取证）。[§1.3](#13-localstorage-的代价逐条写清) 第 4 条按"访问本身可能抛"写，这是保守的写法（推断） |
| `?dsh-invest-reset` 的 `=all` / `=<scopeKey>` 两种形态 | **未找到**依据 —— 04 §5.1 只定了无值形态。[§12.1](#121-名称与完整语义) 把它们标为 **（推断）** 并给出理由 |
| 我们的 `MAX_DEPTH`（建议 32）有官方依据 | **未找到**。[§7.2](#72-结构性错--整份回落默认的判据清单) 第 5 条标为 **（推断）**，理由是"参照实现的递归 sanitize 没有深度上限，一个手工改过的超深 payload 会栈溢出"；数值 32 是选来远大于任何真实布局深度（3 层分栏 = 深度 3） |
