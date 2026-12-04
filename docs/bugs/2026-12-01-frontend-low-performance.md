# 前端低性能实现盘点（2026-12-01）

> **Status: 盘点，未关闭（2026-12-05 复核）**。24 条的逐条结论见下面的「复核」表；
> 已修项在对应小节末尾也标了「2026-12-05」。

> 范围：浏览器半 —— `packages/dsh-invest/src/client`、`packages/dsh-invest-*/src/client`、
> `packages/client/*`、`integrations/*/src/client`。
> 方法：源码通读 + 逐条 `file:line` 复核。**没有做真机 profile**，所以每条只写代码能证明的
> 成本结构与触发频率；具体毫秒数留在附录 B「需实测」。
> 快照：2026-12-01 23:15 的工作区。`invest-tab.tsx` / `index.ts` / `watchlist-surface.tsx` /
> `styles.ts` 同时有其它未提交改动（保活页缓存、chart 的 `keepAlive` 都在改），
> 这四处的行号按这一刻算；其余文件来自 HEAD。

## 复核（2026-12-05）

正文的 `file:line` 是 2026-12-01 的快照；这一节只回答「结构是否仍在」，依据是当前 main。

| # | 复核 | 依据（2026-12-05） |
|---|---|---|
| 1 | 仍成立 | `mux/needs.ts` 的 `onFrame` 逐帧 `store.accept`，没有 rAF 合并 |
| 2 | 部分缓解 | 换 Glide canvas 后只重绘可见区；`grid-table.tsx` 的 `payload` 仍按整表重算 |
| 3 | 部分（已退订，仍挂载） | `use-dataset.ts` 在不可见时退订、`CategoryPanel` memo；访问过的分类仍未卸载 |
| 4 | 已修 | 报价走 `quote-source.tsx` 的槽，`instance.tsx` 的 `View` 不再订阅 ticker |
| 5 | 仍成立 | `dataset-cache.ts` 每帧 `cacheBytesOf`，`persistMirror` 整份 `JSON.stringify`，800 ms 一次 |
| 6 | 仍成立 | `host-provider.ts` 的 `painted()` 在分页循环里反复 `mergePages` |
| 7 | 仍成立 | `ChatView.tsx` 渲染期重建 rows；`conversation-controller.ts` 的 `replace` 每条 entry 全量重建节点 |
| 8 | 仍成立 | 单产物 `lib/client.js` 6.1 MB；`index.ts` 第一条语句仍 `ensureStyles()` |
| 9 | 仍成立 | `discover/drag.ts` 的 `targetFor` 仍逐行 `measuredRect` 查 DOM |
| 10 | 仍成立 | `canvas-page.tsx` 的 `onMove` 每个 pointermove 一次 `mutate` |
| 11 | 仍成立 | `watchlist-surface.tsx` 的 `moveSplit` 每个 pointermove `setSplitPct` |
| 12 | 仍成立 | `invest-nav.tsx` 的 `onPointerMove` 仍读两次 `getBoundingClientRect` |
| 13 | 部分缓解 | 列表已虚拟滚动、首屏 120；`filtered`/`symbols` 仍全量过滤和排序 |
| 14 | 已修 | `detail-section-body.tsx` 的 `ProfileSectionBody` 只在展开时创建 |
| 15 | 仍成立 | `book-body.tsx` 的 `prev.some` 去重；`formatClock` 每次 `new Intl` |
| 16 | 仍成立 | `store.ts` 的 `new Map(quotes)` + `contentSignatureOf` 的 `JSON.stringify` |
| 17 | 仍成立 | `use-dataset.ts` 的 `UNCONFIGURED_RETRY_MS = 5_000`，无退避/可见性门 |
| 18 | 仍成立（细节已变） | strategy/home/market 仍未保活；策略页轮询已改推送，图表页 12-02 也改成不保活 |
| 19 | 仍成立 | `page-stack-view.tsx` 只渲染 `stack[stack.length - 1]` |
| 20 | 仍成立 | 导航 84% + 两个粘滞条 96% 的背景上仍有 `backdrop-filter` |
| 21 | 已修 | `watchlist-surface.tsx` 的 `groupCounts` 一次 `useMemo` 建表 |
| 22 | 仍成立 | `chart-page.tsx` 的 `restore` 仍逐个 `await addStudy`；`onStudiesChange` 无条件 `persistStudies` |
| 23 | 仍成立 | `format.ts` / `grid.ts` / `columns.ts` / `detail-format.ts` 的热路径仍 `new Intl` |
| 24 | 仍成立 | `invest-nav.tsx` 的 `ResizeObserver` 直接 `measure`，`sameNavGeometry` 仍比 rect |

## 0. 先看这一段

这些实现的共同形状是：**一次用户可见的更新，触发一次全量重算 + 一次全量重绘**。
仓库里已有的三道闸只覆盖了部分路径 —— `frame-batch.ts` 只用在窗口拖动与手势上、
`keepAlive` 当时只给了 chart / watchlist（`7dfbd5867` 起图表页也不保活）、
`NO_QUOTES` 只保护了自选页的默认排序。

所以下面没有「教科书问题」，只有四类缺口：

| # | 缺口 | 反复出现的地方 |
|---|---|---|
| A | **帧级更新不合并**：一个 socket 帧 = 一次 React 渲染 | `mux/needs.ts`、详情 ticker、盘口逐笔 |
| B | **派生计算在渲染体里**：没有按 key 缓存，也没有「值没变就不算」 | 自选 Grid 载荷、分组计数、详情简况、格式化器 |
| C | **全量重建代替增量**：数据只变一点点，接口只支持整体替换 | 自选 Grid、K 线分页合并、会话行、行情镜像 |
| D | **拖动/输入热路径没走 frame-batch** | 首页卡片拖拽、画布拖拽、导航行拖动、自选分隔条、搜索输入 |

P0 的判定标准：它在**常态使用**（打开面板、行情推送、滚动表格）里持续发生，
而不是要用户做一次罕见操作才触发。

---

## 1. P0：数据面一帧一渲染

**证据** `packages/dsh-invest/src/client/mux/needs.ts:595`

```ts
onFrame(payload, meta) {
  group.last = { payload, ...(meta === undefined ? {} : { meta }) };
  for (const store of [...group.stores]) store.accept(payload, meta);
}
```

`accept` 里每次都 `emit` 一个新状态对象并同步通知全部 listener
（`needs.ts:666`），而 `useSyncExternalStore` 的 listener 就是 React 的调度。
`scheduleFlush`（`needs.ts:625`）的 20ms 防抖只作用在**建/拆订阅**上，不作用在帧上。

**触发**：所有行情型 need（ticker / orderbook / trades / quote-batch）。
加密源的深度与逐笔可以到 10 帧/s 以上，于是 10 次/s 的整棵订阅组件重渲染；
同一 tick 内的多个 store 只是让同一次渲染更重。

**机制**：WS message 是独立的宏任务，React 18 的自动批处理跨不过任务边界，
所以每帧都排一次渲染；状态对象每帧新建，`useSyncExternalStore` 无法跳过。

**修法**：在 `createNeedBus` 的 `onFrame` 里用可注入的调度器（`NeedBusOptions`
已经有 `schedule`）把同一 store 的 `accept` 收敛到一次 rAF；或在 `emit` 前做一次
浅比较（quote-batch 比 `byId` 的 id 集合与引用，ticker 比关键字段），值没变不 emit。

---

## 2. P0：自选页每帧重建整张 Grid 载荷，再全量删行重写

**证据** `packages/dsh-invest-watchlist/src/client/components/grid-table.tsx:247`

```ts
const payloadFor = (width: number) => buildGridPayload(
  props.rows, props.quotes, stretchColumnsToWidth(fitColumnsToWidth(props.columns, width), width),
  ...
);
const payload = payloadFor(availableWidth);          // :258 —— 在渲染体里
```

```ts
if (table.rowCount > 0) table.deleteRows(0, table.rowCount);   // :407
table.setColumns(payloadRef.current.data, 0);                   // :408
```

`buildGridPayload`（`grid.ts:694`）对**全部行 × 全部可见列**逐格写值，名称列还要
`fields.join('\u0000')`（`grid.ts:746-749`）。推数据的 effect 依赖 `props.quotes`
（`grid-table.tsx:633`），而 store 每帧换一个新的 `Map`（`store.ts:438`），所以每帧：
渲染期全量组装一次 → effect 里 `deleteRows(0, n)` → 全量 `setColumns`。

**触发**：每帧报价（3–5s，可到 1s）。N = 当前视图全部行（代码里没有上限，
`watchlist-surface.tsx:1141` 的注释自述 10,000 行）。Grid 的虚拟化只省 DOM，
这条数据管道一行都没省。

**修法**：`payload` 进 `useMemo`（`rows`/`columns`/`presentation`/`locale` 为依赖）；
帧到达时只更新与行情相关的列，按行号写或按 `fields` 的差量写，不要
`deleteRows(0, rowCount)`；先用「可见行里这一帧真的有值变化」做一次浅比较再推。

**2026-12-05：部分缓解。** 主表已换 Glide canvas（`3bc92cdb`），只对可见区
`updateCells`；文档/行情/组合帧有增量面（`a9d06d2a`）。渲染期 `buildGridPayload`
仍按整表重算（`grid-table.tsx` 的 `payload`）。

---

## 3. P0：行情页访问过的分类永不卸载，隐藏面板继续收帧继续重渲染

**证据** `packages/dsh-invest-market/src/client/components/market-surface.tsx:109`

```ts
const isMounted = (index: number, id: MarketCategoryId): boolean =>
  Math.abs(index - activeIndex) <= 1 || visited.has(id);
```

`:242` 是挂载点。`inert`（`:239`）只挡交互与焦点，不挡 React 渲染。

**触发**：用户逐页翻过全部分类之后，所有页都留在树上。按各 tab 的 `useDataset`
调用计数：A 股 12（`tabs/a-share-tab.tsx:102-120`）、全球 4、加密 5、转债 3、
ETF 3 + 概况 6（`modules/etf-profiles.tsx:90-95`），再加港/美两页的涨跌榜 ——
峰值约 35 条以上 dataset 订阅同时活着。A 股页自己就带一个 5s 的指数帧与一个 5s
的成交额帧，离开那一页之后两者继续触发整页重算。

**修法**：把 `props.active` 接进各 tab 的 `enabled`（`useDataset` 已支持
`{ enabled }`，`module-slot.tsx` 也可以直接返回 null），或把 `visited` 改成
「当前 ± 1」的 LRU。

**2026-12-05：部分（退订）。** 留在树上的分类页通过 `MarketVisibilityContext` 拿到
不可见，`use-dataset.ts` 的 `live` 为 false 时直接退订；`CategoryPanel` 也按
`samePanel` memo。挂载仍保留（`visited`），但不再收帧重渲染。

---

## 4. P0：详情页每个 ticker 帧重渲染整棵树

**证据** `packages/dsh-invest/src/client/instrument/instance.tsx:117`

```ts
const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
...
const tickerState = useDataNeed<StreamTicker>(tickerNeed, { active: state.visible });  // :143
```

`View` 同时持有 controller 快照与 ticker need。`quote` 用了 `useMemo`（`:144`），
但 `ctx`、tab 列表、当前 tab 的正文（盘口 60 行逐笔、简况 15 段表格）都在同一个
组件里，任何一次 ticker `emit` 都会把它们重新 createElement 一遍。

**修法**：把报价头拆成独立组件自己订阅 ticker；`tabBody()` 按
`[state.tab, target.instrumentId, state.sections]` memo，或让内置 tab 自己从
store 取数据（盘口已经是这个形状）。

**2026-12-05：已修。** 报价改走 `createDetailQuoteSlot`，`InstrumentDetailView`
不再订阅 ticker；只有 header 的报价块跟着帧更新。

---

## 5. P0：行情缓存每帧 `JSON.stringify`，每 800ms 把整份镜像重新序列化写 localStorage

**证据** `packages/dsh-invest-market/src/client/dataset-cache.ts:376`

```ts
const bytes = cacheBytesOf(entry.data);        // JSON.stringify + TextEncoder
if (bytes === undefined || bytes > MARKET_CACHE_MAX_ENTRY_BYTES) return;
```

`persistMirror`（`:219`）在每次 `flush` 里对**全部已缓存条目**逐个 `cacheBytesOf`，
再把 `bounded` 整份 `JSON.stringify` 进 `localStorage.setItem`（`:247`）。

**触发**：`useDataset` 每收到一帧就 `cache.save`（`use-dataset.ts:249`），
800ms 窗口后 flush 一次。条目上限 32、单条 256KB、总量 2MiB（`shared/dataset-cache.ts:19-25`），
所以一次 flush 的最坏代价是「32 次序列化 + 一次 2MB 序列化 + 一次同步磁盘写」，
在行情页上每 1–5s 来一次，和滚动/翻页撞在同一帧就是掉帧。

**修法**：`save()` 不再逐帧算字节（按条目计数或沿用上一帧的字节数）；
`persistMirror` 按 key 分片存储，只重写变化的 key，或降到
`requestIdleCallback` + 最小间隔（5s）。

---

## 6. P0：K 线分页合并是 O(P²)

**证据** `packages/dsh-invest/src/client/chart/host-provider.ts:554`

```ts
function mergePages(pages: readonly (readonly OHLCV[])[]): OHLCV[] {
  const byTime = new Map<number, OHLCV>();
  for (const page of pages) for (const bar of page) byTime.set(bar.time, bar);
  return [...byTime.values()].sort((left, right) => left.time - right.time);
}
```

调用方在 while 循环里每页调 `painted()` 三次（`:805` 的循环条件、`:807` 的 remaining、
`:823` 的 `onBatch`），循环结束再调一次（`:830`）。第 i 页都要把 i 页重新 Map + sort。

**触发**：往回补历史 / 往左加深。页大小 1000（`:124`），深度上限 100,000 根
（`vela-controller.ts:154`）→ P 最大 100 页，`Map.set` 总量约 20 万次、
比较次数同阶，全在主线程，正好落在用户左拖的时间窗里。`remember`
（`vela-controller.ts:297`）每次 `onBatch` 还把整段 `bars.map((bar) => ({ ...bar }))`
再拷一遍。

**修法**：页是连续段，直接前插 + 只在页边界去重，最后 sort 一次；`painted()`
每页只算一次存进局部变量；`remember` 只在结束时拷贝一次引用。

---

## 7. P0：ChatView 每次渲染重建全部行，每条 journal entry 全量重投影

**证据** `packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx:211`

```ts
const conversationRows = conversation === undefined ? undefined : buildConversationRowSet({ view, t, selectedAccountIds, activity: ..., conversation });
const rows = conversationRows?.rows ?? buildChatRows(view, t, selectedAccountIds, ...);
```

`rows` / `nodeRows` / `annotated`（`:394` 再拷一次）/ `foldSignature`（`:429` 拼全量
字符串）/ `turnCompletion`（`:450` 再全表过滤）都是渲染期 O(行数) 计算；
`buildConversationRowSet` 对每个 node 调一次 `buildChatRows`（`conversation-rows.ts:38,79`）。
消息列表没有虚拟化，收起的轮次仍以 `hidden="until-found"` 留在 DOM 里。

**证据二** `packages/dsh-invest/src/client/executor-session-page.tsx:171`

```ts
conversationController.replace(journalSnapshot.entries, view.turns ?? [], {...});
```

这个 effect 依赖 `journalSnapshot.entries` 与 `view`，而 `replace`
（`conversation-core/conversation-controller.ts:60`）每次都重跑
`buildExecutorNodes` + `buildProjectionNodes` + `mergeNodes`（500 条排序）。
页面同时用两个 `useSyncExternalStore` 订阅 journal 与 conversation，所以
一条 entry 至少两次整页渲染，1s 一次的 view patch 同样两次。

**机制补充**：`conversation-core/node-store.ts:99-101` 虽然按键订阅，但比较是引用相等，而节点每次由 `buildExecutorNodes` 重建 —— 于是每个 key 都被判为「变了」，按键订阅没有省掉任何一次渲染。

**修法**：`rows` 全链进 `useMemo`；`ChatRowView`/`NodeSeat` 上 `memo`；
`replace` 改成按 seq 增量 append（`node-store.replace` 已能按键判等）；
折叠轮次改成占位行 + 展开时懒挂载。

---

## 8. P0：首屏要解析一个 6.05MB 的单模块 + 同步注入 490KB CSS

**证据** `packages/dsh-invest/scripts/esbuild-config.mjs:137`（单 `outfile`、无 `splitting`）
与工作区产物 `packages/dsh-invest/lib/client.js` = **6,050,579 B / 25,320 行**，
里面能 grep 到 `init_vela_controller`。配置自己的注释（`:155`）记着 gzip 1.26MB。

`packages/dsh-invest/src/client/index.ts:205` 是 `apply` 的第一条语句：

```ts
ensureStyles();
```

`styles.ts:18896` 用 `style.textContent = CSS` 插入 `<style>`，CSS 体是
**489,371 B / 18,815 行 / 2,899 条规则**（`styles.ts:37-18872`），加上十几个子插件包
各一份 `styles.ts`，合计约 1MB 源码级 CSS。

**触发**：每次 boot（与面板是否打开、打开哪一页无关）。CJS factory 要求整份
产物先解析完才执行到 `apply`；`await import('../chart/vela-controller.ts')`
在 `bundle: true` 下只推迟**执行**，下载与解析一分没省。

**修法**：Vela 依赖面（chart-page / vela-controller）与执行会话 UI 拆成独立
client 模块包（`packages/dsh-invest-pine` 已经是这个形状），核心 client 只留壳；
`ensureStyles()` 拆成壳样式 + 按页分片，其余在页面首次渲染时注入。

---

## 9. P1：首页卡片拖拽，每个 pointermove 对每一行做一次全表 DOM 查询

**证据** `packages/dsh-invest-home/src/client/discover/drag.ts:125`

```ts
const geometry = row.top !== undefined && row.height !== undefined
  ? { top: row.top, height: row.height }
  : measuredRect(row.id);
```

`measuredRect`（`:78`）每次都 `document.querySelectorAll('.dsh-invest-home-masonry-item[data-card-id]')`
再逐项 `getBoundingClientRect()`。`views` 是 `HomeCardView`（`shared/cards.ts:148`），
没有 `top`/`height` 字段，所以**永远走 DOM 分支**。

`handleMove`（`:196`）随后 `setTargetIndex`，`DiscoverContainer` 整函数重跑，
`CardSlot`（`container.tsx:202`）没有 `memo`，全部卡片（含卡片 body 里的 provider 组件）
一起重渲染。

**触发**：`window.pointermove`，10 张卡时每次移动约 10 次 `querySelectorAll`
× N 项 + 强制布局。120Hz 触控板约 1200 次查询/秒。

**修法**：拖拽开始时一次性量好矩形缓存进 gesture；`targetFor` 只做区间比较；
`setTargetIndex` 走 `createFrameBatcher` 并跳过同值；`CardSlot` 上 `memo`。

---

## 10. P1：画布拖拽，每个 pointermove 换一份文档

**证据** `packages/dsh-invest-canvas/src/client/components/canvas-page.tsx:905`

```tsx
onMove={(positions) => {
  if (positions.size === 0) return;
  mutate((latest) => { ... });
}}
```

`mutate`（`:404`）每次都 `setDoc(next)` + `setSaveState('dirty')` + `scheduleSave()`。
同一渲染里还有一处每帧新建的对象：`missingTypes={new Set(doc.cards.filter(...).map(...))}`
（`:898`），它让 `Board` 的 props 每帧都是新引用。

**触发**：拖动/缩放卡片、框选、连线，全部走这条 `window.pointermove` 路径；
`surface.tsx:246` 里还有一次 `updateGesture({ ...active, point })`。也就是说一次
pointermove 两次 setState，整块 Board（含每张卡的正文）重渲染一次。

**对照**：窗口拖动已经是正确范式 —— `invest/window-layer.tsx:195-243` 用
`createFrameBatcher` + ref 直写 + 松手才提交。

**修法**：拖拽期间把位置写进 ref 并直接改卡片 `style.transform`，松手时一次
`mutate`；`setGuides`/`updateGesture` 走同一帧批处理。

---

## 11. P1：自选分隔条拖动，每个 pointermove 重渲染整个 3135 行组件

**证据** `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx:2794`

```ts
const moveSplit = (clientX: number): void => {
  const rect = splitContentRef.current?.getBoundingClientRect();
  if (rect === undefined || rect.width <= 0) return;
  setSplitPct(clampSplitPct(((clientX - rect.left) / rect.width) * 100));
};
```

`splitPct` 只用于主区宽度，却住在组件根上；一次 setState 让整棵树重跑一遍，
包括第 2 条的 `payloadFor`。

**修法**：拖动期写 ref + 直接改子节点 `style.width`，`pointerup` 时一次
`setSplitPct`（`writeSplitPct` 已经存在，`:2800`）；布局宽度在 `pointerdown`
读一次。

---

## 12. P1：导航根 `onPointerMove` 每次移动读两次布局

**证据** `packages/dsh-invest/src/client/components/invest-nav.tsx:868`

```ts
if (event.clientX - app.getBoundingClientRect().left <= NAV_HOT_ZONE_PX) return true;
const element = navRef.current;
const box = element.getBoundingClientRect();
```

监听挂在整个 `.dsh-invest-app`（页面 + 导航 + 全部内容）的根上并走委托，
所以指针在面板**任意位置**移动都会进来。桌面宽档默认 `autoHide`
（`:792`），这条路径常态生效。

**机制**：指针移动通常伴随图表十字线、行 hover 的样式写入，读 rect 会强制
flush 布局，形成 write → forced layout 乒乓。`frame-batch` 拦不到它，因为它是读。

**修法**：`app` 的 rect 用 `ResizeObserver` 缓存在 ref；左缘热区改成
`position:absolute; left:0; width:28px` 的透明元素 + `onPointerEnter`。

---

## 13. P1：标的搜索每个按键全量过滤，每加载一页全量重排

**证据** `packages/dsh-invest/src/client/components/symbol-search-panel.tsx:1128`

```ts
const ordered = [...catalog].sort((a, b) => (a.sourceOrder ?? MAX_SAFE_INTEGER)
  - (b.sourceOrder ?? MAX_SAFE_INTEGER) || a.ticker.localeCompare(b.ticker));
```

`:1151` 的 `filtered` 对每个 base 做最多 5 次 `toUpperCase()`（每条都在分配新串）。
输入框直接 `setQuery`（`:1532`），没有 `useDeferredValue` / debounce（200ms 只防
宿主的 `catalogSearch`）。

**触发**：索引预热期间按源逐页追加（`PAGE_LIMIT = 500`，`:42`），每页触发一次
全量排序（两次 `localeCompare`）+ 重新分组；输入框每键一次全表 filter。
目录可以到上万行。

**修法**：`appendEntries` 只去重追加，排序改成有序合并；entry 加载时预算一个
小写 `searchKey`；输入用 `useDeferredValue`。

**2026-12-05：部分缓解。** 搜索列表已虚拟滚动、首屏页大小收到 120（`40b758c5`）；
`filtered` 仍逐项 `toUpperCase`，`ordered` 仍整表 sort。

---

## 14. P1：详情简况里收起的 section 也完整建表

**证据** `packages/dsh-invest/src/client/detail-section-body.tsx:340`

```ts
const numeric = section.kind === 'table' ? numericColumns(section) : [];
const body = section.kind === 'facts' ? ... : ...;   // 341-358 先算完
...
open ? createElement('div', {...}, ProfileVisual(...), body) : null;   // :375
```

`open` 只决定用不用 `body`，`body` 已经在 341-358 行建好了。`numericColumns`
（`:199`）是逐格正则扫描。

**触发**：详情页任意一次重渲染（含第 4 条每帧 ticker）× 15 段，默认只展开 3 段
（`:408`），其余 12 段的工作全部被丢掉。

**修法**：`body` 挪进 `open ?` 分支；`numericColumns` 按 section 缓存
（`useMemo` 或 WeakMap）；折叠时只算 `sectionDigest`。

**2026-12-05：已修。** 正文拆成 `ProfileSectionBody`，只在 `open` 时创建
（`detail-section-body.tsx`）。

---

## 15. P1：盘口逐笔每笔做一次 60 项去重，每行时间格式化现建 `Intl`

**证据** `packages/dsh-invest/src/client/instrument/book-body.tsx:227`

```ts
const onTrade = useCallback((trade: StreamTrade) => {
  setTrades((prev) => {
    const key = trade.id ?? `${trade.timestamp}\u0000${trade.price}\u0000${trade.amount}`;
    if (prev.some((one) => (one.id ?? `${one.timestamp}\u0000${one.price}\u0000${one.amount}`) === key)) return prev;
```

时间列在 `:280` 调 `formatClock`，而 `formatClock`（`detail-format.ts:97`）每次
`new Intl.DateTimeFormat('zh-CN', ...)`。`trading-format.ts:20 / 121` 已经有正确的
按 key 缓存写法可抄。

**触发**：每笔成交一帧（加密源可到 10 帧/s 以上）× `prev.some` 的 60 次模板串
分配 + 整表重建 + 可见行各一次 `Intl` 构造。行级 `memo` 挡住了 DOM 更新，
挡不住父组件的映射与格式化。

**修法**：`onTrade` 合帧（rAF 或 50ms）；去重改 `Set<id>` 或环形缓冲；
`formatClock`/`formatDateTime` 加模块级 `Map<key, Intl.DateTimeFormat>`。

---

## 16. P1：自选 store 每帧拷贝整份行情 Map，每次刷新两次全量序列化

**证据** `packages/dsh-invest-watchlist/src/client/store.ts:438`

```ts
const next = new Map(quotes);
for (const quote of incoming) next.set(quote.instrumentId, quote);
quotes = next;
cache.rememberQuotes(scope, [...next.values()]);
```

`:589` 处 `contentSignatureOf(previous) === contentSignatureOf(fresh)`，
而 `contentSignatureOf`（`:202`）是 `JSON.stringify([groups, items, labels, view])`。

**机制**：`new Map(quotes)` 的代价与「历史上出现过的标的数」成正比，与可见行数
无关；每帧还额外分配一个全量数组只为了写缓存。文档刷新时两条 MB 级字符串只用来
回答「内容变没变」。

**修法**：`applyQuotes` 原地 set + 递增版本号；`rememberQuotes` 存增量；
`contentSignatureOf` 换成字段级比较（revision 相同即同内容，或比长度 + 首末 id）。

---

## 17. P1：未配置的 dataset 每 5s 重订阅一次，永不停止

**证据** `packages/dsh-invest-market/src/client/use-dataset.ts:228`

```ts
const scheduleUnconfiguredRetry = (): void => {
  if (retryTimer !== undefined) return;
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    if (closed || stateRef.current.status !== 'unconfigured') return;
    setGeneration((one) => one + 1);
```

`setGeneration` 让订阅 effect 重跑：拆订阅、再订阅、再写一次 `errorCacheMarker`
（`:315`），后者又触发第 5 条的一次缓存 flush。

**触发**：默认没有配理杏仁 Token 的部署里就有 9 条在空转 —— ETF 概况 6 条
（`modules/etf-profiles.tsx:90-95`，没有 `enabled` 门控）与 A 股估值 3 条
（`tabs/a-share-tab.tsx:112-120`），约每分钟 108 次 subscribe/unsubscribe。

**修法**：改成指数退避（5s → 30s → 120s 封顶）；`document.visibilityState === 'hidden'`
时停；`etf-profiles` 加「有配置才订阅」的条件。

---

## 18. P1：切走 strategy / home / market 页会整棵卸载，切回重建并重启轮询

**证据** `packages/dsh-invest/src/client/components/invest-tab.tsx:386` 的 `alivePaths`
只包含「访问过的 keepAlive 页 + 当前页」；全仓库 `keepAlive: true` 只有两处
（`index.ts:761` 的 chart、`packages/dsh-invest-watchlist/src/client/index.tsx:568`）。

`strategy`（`index.ts:771` 注册，`TradingWorkspacePage`）没有声明，切走即卸载，
它的三个定时器（`trading-workspace-page.tsx:208 / 478 / 517`）与权益曲线一起消失；
切回是重新挂载 + 重新读 `/trading/*`。

**修法**：给 strategy / home / market 的 nav 注册补 `keepAlive: true`，并确保页面
在 `active === false` 时停表（`shouldPollNow()`、`useDataNeed(…, { active })`
这套已经存在）。只加标志不停表会得到「隐藏页继续轮询」，比卸载更糟。

**2026-12-05：仍成立，但细节已变。** 策略页的 5 s / 10 s 轮询已由宿主推送取代
（`aee819fd`）；图表页在 `7dfbd5867`（12-02）也从保活改成不保活 —— 隐藏的 Vela
会继续跑实时尾巴与重画。所以修法不能照抄「三页都加 keepAlive」，要同时按
`active` 停表。

---

## 19. P2：页面栈只画栈顶，下层页在 push 时卸载

`packages/dsh-invest/src/client/pages/page-stack-view.tsx:52` 取 `stack[stack.length-1]`，
`:158` 的 `AnimatePresence` 只保留一个子节点。标的详情页每次挂载都
`detail.create()`、卸载 `dispose()`（`pages/instrument-page.tsx:36-55`）。
A → B → 返回，等于重建 controller、重订阅、重拉 detail + bars、重建 Vela。

修法：栈内页按 `entry.id` 缓存，退场后只 `hidden`，超过 3 层淘汰最旧。

---

## 20. P2：导航胶囊与两个粘滞条在 84% / 96% 不透明背景上开 `backdrop-filter`

- `.dsh-invest-nav`：`styles.ts:481-482`，`blur(18px) saturate(140%)`，背景 84% 不透明（`:480`）
- 首页粘滞条：`packages/dsh-invest-home/src/client/styles.ts:344-345`，`blur(12px)`，背景 96%（`:343`）
- 行情粘滞条：`packages/dsh-invest-market/src/client/styles.ts:133-134`，同上

背景内容每动一帧，合成器就要重采样并模糊这块区域；而 16% / 4% 的透视在视觉上
几乎不可辨。导航胶囊压在所有滚动内容之上，粘滞条在滚动时每帧相对内容位移。

修法：删掉 `backdrop-filter`，背景提到 96–100%，层次用 `border` + 已有的
`[data-scrolled='true']` 阴影。

---

## 21. P2：分组页签计数 O(组数 × 行数)，每次渲染都算

`packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx:2576`

```ts
const groupCount = (id: string): number => {
  const ids = viewGroupIds(groups, id);
  return document?.items.filter((item) => ids.has(item.groupId)).length ?? 0;
};
```

`:2620` 对每个分组调一次。20 个组 × 10,000 行 = 每次渲染 20 万次谓词调用。
`group-manager.tsx:378` 的 `const now = props.now ?? Date.now()` 同类：`now`
每次渲染都变，被塞进 `:311` 的 canvas effect 依赖，于是分享图整幅重绘。

修法：一次 `useMemo` 建 `Map<groupId, count>`，页签查表；`now` 按分钟取整。

**2026-12-05：已修。** `groupCounts` 一次 `useMemo` 建 Map，页签查表
（`watchlist-surface.tsx`）。

---

## 22. P2：图表页恢复指标时每个指标一次 GET + 一次 POST

`packages/dsh-invest/src/client/components/chart-page.tsx:946` 的 `restore` 循环
`for (const study of studies) await target.addStudy(study)`，而 `onStudiesChange`
（`:1210`）无条件 `void persistStudies(studies)`（`:1232`）—— `restoringStudiesRef`
只挡住了行为埋点。3 个默认指标 = 6 次往返 + 3 个 revision 竞争窗口。

修法：恢复结束后一次提交；`persistStudies` 复用刚读到的 revision。

---

## 23. P2：少量渲染期格式化器逐次构造

`new Intl.*` 出现在被每行每帧调用的函数里：

- `packages/dsh-invest-market/src/client/format.ts:29 / 45 / 58 / 92 / 112`
- `packages/dsh-invest-watchlist/src/client/grid.ts:380 / 427`、`columns.ts:260`
- `packages/dsh-invest/src/client/detail-format.ts:97-152`
- `packages/dsh-invest-asset/src/client/format.ts` 已有正确写法（`:14-27`），照抄即可

另外 `packages/dsh-invest/src/client/components/strategy-detail.tsx:349`
每次渲染 `new TextEncoder().encode(markdown)` 算字节数，应在拿到文档时算一次。

---

## 24. P2：拖侧栏时 `navGeometry` 每帧换对象，所有保活页跟着重渲染

`packages/dsh-invest/src/client/components/invest-nav.tsx:941` 的 `ResizeObserver`
直接调 `measure()`（没有 rAF 合并），`sameNavGeometry`
（`invest/nav-geometry.ts:113-120`）把 `rect.width` / `rect.height` 也纳入判等，
所以拖宽侧栏时每一帧都得到一份新几何。

`packages/dsh-invest/src/client/components/invest-tab.tsx:438 / :446` 把 `navGeometry`
作为 props 传给每个保活页并且是 memo 依赖，几何一变，所有保活页的 element 都重建 ——
图表页、自选表（第 2 条）逐帧重渲染，正好落在用户拖拽的时间窗里。

修法：`NavGeometry` 拆两半，页面 props 只带 `inset` / `thickness` 那半；
`rect` 走单独的 ref 或 context，只给需要落点的组件；`measure` 走已有的
`schedule`（`invest-nav.tsx:503` 那套 rAF 合并）。

---

## 附录 A：已排除（读过代码，确认不是问题）

1. **默认视图没有每帧 filter + sort**：`watchlist-surface.tsx:1145` 的 `NO_QUOTES`
   哨兵真的挡住了空搜索 + `order`/`pinned` 排序这条路径。
2. **窗口拖动/缩放是正确范式**：`invest/window-layer.tsx:195-243` 走
   `createFrameBatcher` + ref 直写 + 松手 `flush()`，`styles.ts` 里那层也没有
   `transition`。
3. **`columnKey` 不会每帧重建 Grid 表**：强度配色的分母经过桶化
   （`grid.ts:352-355`），默认关闭配色时键完全稳定。
4. **没有监听泄漏**：`store.dispose`、Grid 的四个 add/remove、可见性观察、
   `useDismiss` 都成对；行情订阅按 key 比对，不随渲染次数增长
   （`store.ts:487-493`）。
5. **核心 CSS 没有「阴影堆叠 / 大面积 blur / `transition: all`」这一族**：`transition: all`
   0 处，独立 `filter: blur` 0 处，`will-change` 2 处且都是按需态（拖拽中、自动收起档）。
6. **盘口/逐笔的行级 diff 是真的**：`order-book.tsx:91`、`trade-tape.tsx:70` 用原始值
   `memo`，父级换数组引用也只重渲染值变化的行。
7. **Vela 的十字线/tooltip 不归我们**：主图由 Vela canvas 自绘；我们自建的只有
   预测图例与权益图的 hover 线。

## 附录 B：需实测（代码只能给出结构，量级要给真机）

1. `Intl.NumberFormat` / `Intl.DateTimeFormat` 在本机浏览器的单次构造成本
   （V8 对相同 locale/options 有内部缓存，实际可能远低于经验值）。
2. 自选表在 500 / 2,000 / 10,000 行下的每帧耗时，以及第 2 条里
   `deleteRows + setColumns` 之后 Grid Lite 实际重画多少单元格。
3. 行情页 35 条以上订阅时宿主侧的真实上游请求频率（`/dsh-invest/telemetry` 或
   `$DSH_HOME/invest/logs/host-*.jsonl`），用于验证第 3 条的量级。
4. 第 5 条一次 `flush` 的实际字节数与耗时（`performance.measure` 包住 `flush`）。
5. 拖拽时每秒的 `querySelectorAll` / `getBoundingClientRect` 次数与 Layout 次数
   （Performance 面板的 Layout 行）。
6. 一条长会话（数千事件）下 ChatView 的行数与 1s 渲染耗时。
7. Vela 0.10.19 的 `applyBar` 是否每个 tick 都调 native indicator 的 `onBars()`
   —— 叠加层（`alignOverlayBars` 与预测叠加）每次 `emit` 都会重建整条数组，
   频率决定这项成本是否值得单独立项。
