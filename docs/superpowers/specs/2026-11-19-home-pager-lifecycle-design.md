# 首页 tablist：滑动、缓存与预热（设计）

- 日期：2026-11-19
- 状态：已批准（2026-11-19）
- 相关：[首页规格](../../home/arch.html)、[11 分层](../../architecture/11-layering.md)、[15 缓存与架构](../../architecture/15-cache-and-architecture.md)

## 1 · 意图

反馈是「首页有 tablist，但很多操作没支持——左右滑动手势、页面缓存、页面预加载」。核对之后，
这三件事的现状**不是同一个层**，而这也是方案的前提：

| 层 | 现状 | 缺口 |
|---|---|---|
| 手势 | 已实现：pointer 事件、8px 轴锁、18% 位移或 0.5px/ms 甩速判翻页、边缘 0.32 阻尼、220ms transform 过渡（[pager.tsx:38-54](../../../packages/dsh-invest-home/src/client/components/pager.tsx#L38-L54)） | 触控板/滚轮横滑无效；松手没有惯性（是「切过去」不是「滑出去」）；`prefers-reduced-motion` 没关过渡；拖向邻居页时视口高度还是旧页的，长页被裁 |
| 挂载 | 四页首帧全挂，非当前页 `inert` + `aria-hidden`（[home-page.tsx:273-293](../../../packages/dsh-invest-home/src/client/components/home-page.tsx#L273-L293)） | 缓存语义已经有了；缺的是**懒挂**（首访才挂、挂过不卸） |
| 契约 | `InvestHomeTabProps` 只有 `active: boolean`（[tab.ts:16](../../../packages/dsh-invest-home/src/client/tab.ts#L16)） | 下游只能「当前页才取数」（viben `feed-panel.tsx:113`），没有预热档 → **预加载在结构上做不到** |

一句话：**缓存是现成的，预加载缺的是契约上的一个状态位，只有手感是第三方库能帮上的。**

## 2 · 目标 / 非目标 / 反目标

**目标**

1. 首帧只付「当前页 + 两侧」的 render；访问过的页永不卸载（切回来状态不丢）。
2. `InvestHomeTabProps` 增加 `warm?: boolean`，让相邻页有机会在空闲时预热；`active` 仍是唯一的取数权。
3. 拖拽时视口高度取「当前页 + 手指方向那页」的较大者，长页不再被裁；松手/取消回到当前页高度。
4. 触控板横滑（wheel `deltaX`）能翻页，且**不**劫持纵向滚动、不劫持可横向滚动的子区域。
5. `prefers-reduced-motion: reduce` 下没有任何位移动画。
6. 本步零新依赖；B 步（换 embla）的接缝留好，不在本步引入。

**非目标**

- 不做手势引擎替换（那是 B 步，前置是 A 落地并真机滑过）。
- 不做虚拟化/回收：页数是个位数量级（发现 + viben 三步），卸载换来的内存收益不值得丢状态。
- 不改 tab 的注册协议（`order` / `priority` / `label` 全部不动）。
- 不拦 iOS 左边缘返回：那是浏览器级手势，页面里拦不住，也不该假装能拦。

**反目标**（做到了也算失败）

- 拖到还没挂载的邻居页时是白屏，或者滑过去之后那一页的高度是错的。
- 一次预热把三个 tab 的请求都推到首帧，首屏比现在更慢。
- 触控板横滑被用在「卡片行」这种自带横向滚动的区域上，导致卡片行滚不动。
- tab 数量变化（provider 后注册/注销）之后 `aria-controls` 指到错的面板。

## 3 · 已核实的事实

| 事实 | 证据 |
|---|---|
| 滑动判定是纯函数 `decideSwipe(dx, width, velocity)`，有单测 | [pager.tsx:49-54](../../../packages/dsh-invest-home/src/client/components/pager.tsx#L49-L54)、`tests/client/pager.spec.tsx` |
| 四个 tab 全部挂载；非当前页 `inert`，`aria-hidden` 只标记非当前页 | [home-page.tsx:268-293](../../../packages/dsh-invest-home/src/client/components/home-page.tsx#L268-L293) |
| tab 面板 props 由首页逐个传：`locale` / `active` / `sessionId` / `workspace` / `search` / `onSignIn` | [home-page.tsx:285-293](../../../packages/dsh-invest-home/src/client/components/home-page.tsx#L285-L293) |
| 下游已经按 `active` 闸门取数：viben 关注流 `if (!props.active) return`、热榜 `if (!props.active \|\| loaded.current) return` | [feed-panel.tsx:113](../../../integrations/dsh-invest-provider-viben/src/client/feed-panel.tsx#L113)、[hot-panel.tsx:79](../../../integrations/dsh-invest-provider-viben/src/client/hot-panel.tsx#L79) |
| 发现面也是按 `active` 闸门（`active: active && wantsData`） | [container.tsx:186](../../../packages/dsh-invest-home/src/client/discover/container.tsx#L186) |
| 视口高度 = 当前页高度，靠 `ResizeObserver` 跟 | [pager.tsx:156-174](../../../packages/dsh-invest-home/src/client/components/pager.tsx#L156-L174) |
| 根节点已 `overscroll-behavior: contain`，纵向滚动由它承担；pager 刻意不用横向滚动容器 | [styles.ts:40-50](../../../packages/dsh-invest-home/src/client/styles.ts#L40-L50)、[pager.tsx:1-13](../../../packages/dsh-invest-home/src/client/components/pager.tsx#L1-L13) |
| 原生 `scroll-snap` 方案今天仍不可行：`overflow-x: auto` 会把另一轴也算成滚动容器；单轴滚动容器（`overflow-y: clip`）自 Chrome 154（Beta/Dev/Canary，2026-09）起才可测，不在 stable | [Chrome for Developers, 2026-09-04](https://developer.chrome.com/blog/single-axis-scroll-containers-ready-for-testing) |
| 仓库已有「把第三方库关进一个模块、测试用 mock 换掉」的先例（watchlist 的 Highcharts Grid Lite） | [grid-vendor.ts:1-14](../../../packages/dsh-invest-watchlist/src/client/grid-vendor.ts#L1-L14) |
| 首页 client 产物 152 KB（未压缩），watchlist 946 KB——百 KB 级依赖早就在树里 | `packages/dsh-invest-home/lib/client.js`、`packages/dsh-invest-watchlist/lib/client.js` |

## 4 · 方案与取舍

**A. 自己补（采纳）**：懒挂 + `warm` + 拖拽高度 + 三处手感碎片。零依赖，全部能在 jsdom 里断言。

**B. 只换手势/滚动引擎 = embla（延后）**：`embla-carousel-react` 约 5 KB gz、headless、无依赖、pointer 实现，
有 `slidesInView` 与 wheel 插件。买的是惯性、跨端边角料、缩放重算。代价是验收里最值钱的那条
纯函数单测消失、jsdom 只能 mock（照 grid-vendor 的做法）。
**延后理由**：A 里没有一条是它解决的；而惯性只在「真机上像原生 App」这个目标下才值这个价。

**C. Swiper / Splide 整包（否决）**：自带全局 CSS 与自己的 DOM 契约，直接撞上
「每个顶层选择器必须 `.dsh-invest-*`」（AGENTS）与「首页不认任何具体 tab」两条；
它的收益大头是虚拟化，而虚拟化是挂载生命周期问题，不是滚动机问题。

**D. 原生 `scroll-snap`（否决，但记一笔）**：最优手感、零 JS，卡在 §3 最后一条的 CSS 限制上。
等 `@supports named-feature(single-axis-scroll-container)` 在 stable 可用了再回来评估——
那时 B 的性价比会一起变。

## 5 · A 的设计

### 5.1 挂载：外壳常驻、内容懒挂

`role="tabpanel"` 的外壳（`.dsh-invest-home-panel`、`aria-controls` 目标、`flex: 0 0 100%`）
**永远渲染**，所以 track 的位移计算、宽度、无障碍关系全部不变；变的是里面的 `tab.component`
只在 `已访问 ∪ 相邻` 时挂载。**离开不卸载**，这就是缓存。

相邻必须先挂：拖拽时邻居页要看得见内容，否则滑到一半是白屏。

### 5.2 契约：`warm`

`InvestHomeTabProps` 增加 `readonly warm?: boolean`：相邻页为 `true`，当前页不给（它有 `active`）。
下游不读它就完全没变化；读了就有「空闲时预热」的机会。**旧 tab 不改也照常工作**——这是可选字段而不是
`active` 的三态化，后者会逼所有 provider 改一遍。

预热由 provider 自己调度（viben 用 `requestIdleCallback`，缺省退 `setTimeout`）：`warm` 只表示
「这一页马上就到，可以准备了」，不是「现在就去请求」。否则首屏会同时发三个请求，比现在更慢。

### 5.3 高度：拖拽时取两页较大者

静止时视口高度 = 当前页高度（不变）。`pointermove` 轴锁之后，按手指方向取邻居，视口高度临时变成
`max(当前页, 邻居页)`；`reset`（松手/取消/离开）回到当前页高度。方向翻转时重算一次，不逐帧重算。

### 5.4 手感碎片

- **wheel**：`deltaX` 累积到阈值就翻页，带冷却（避免惯性事件连翻）；`|deltaY| > |deltaX|` 直接放过；
  `event.target` 向上的祖先里有可横向滚动（`scrollWidth > clientWidth`）的元素时放过。
  不做 `preventDefault`：横向滚轮在根节点上没有可滚的东西，本来就不会动页面。
- **`touch-action: pan-y` 补到视口**：现在只在 track 上（[styles.ts:255](../../../packages/dsh-invest-home/src/client/styles.ts#L255)），
  短页下方 track 没铺满的区域，触摸会重新走浏览器的双轴判定。
- **`prefers-reduced-motion: reduce`**：把 pager 与视口的过渡关掉。

### 5.5 明确不做

iOS 左边缘返回、macOS 触控板双指「历史翻页」都是浏览器级手势，页面里只能被抢走、不能反向拦截。
在 `pager.tsx` 的模块注释里记一句，避免下次有人再查一遍。

## 6 · B 的前置条件

做 B 的条件是：A 落地，且**在真机上滑过之后**仍然觉得手感不够。接缝是 `pager-vendor.ts` 一个模块，
对外只交 `usePager()`（`ref` / `activeIndex` / `scrollTo`），`decideSwipe` 与 pointer 那套随之退役。
测试用 `vi.mock` 换掉 vendor，接线（选页 → 滚到 → 回报 index）仍然可断言。

## 7 · 验收

- 首帧只挂载当前页与两侧：其它面板里没有内容节点（可断言）。
- 访问过的页在切走之后内容仍在（缓存）。
- 相邻页收到 `warm: true`，非相邻页没有该字段。
- 拖拽中视口高度 = 两页较大者；松手后回到当前页高度。
- 触控板 `deltaX` 翻页；`deltaY` 为主时不翻；横向可滚动子区域里的 `deltaX` 不翻。
- `prefers-reduced-motion` 下 `transition-duration` 为 0（样式断言）。
- 不跑全量测试：只跑 `dsh-invest-home` 与 `dsh-invest-provider-viben` 的相关文件。

## 8 · 未决

- 预热是否该有「用户从没打开过这一页」的静默期（例如只在本次会话里预热过一次之后才允许）——
  等真机数据再说，先用 idle 调度兜住。
- `warm` 未来是否要升级成 `state: 'idle' | 'warm' | 'active'`：如果第三个下游也需要区分
  「挂着但很远」和「挂着且相邻」，再升级；现在两档够用。
