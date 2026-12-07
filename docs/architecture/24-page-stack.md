# 24 — 宿主页面栈（Page Stack）

> 状态：**已落地（2026-11-27 核对；2026-11-28 补窄屏返回手势、浏览器返回与两席位承载）**。
> D-18 的栈、整页层、Motion 转场、home 卡详情迁移、core 的 `instrument` 页都已实现；
> **仍属计划**的条目在正文里逐条标了「未实现」。
>
> 实现文件（相对 `packages/dsh-invest/`）：
> `src/client/invest/pages.ts`（注册表 + 栈 + seat）、`src/client/pages/page-stack-view.tsx`
> （整页层 + Esc/焦点 + AnimatePresence）、`src/client/pages/page-header.tsx`（可选 header）、
> `src/client/pages/motion.ts`（Motion 唯一入口）、`src/client/pages/back-swipe.ts`（返回手势）、
> `src/client/pages/back-history.ts`（浏览器返回）、`src/client/pages/instrument-page.tsx`、
> `src/client/pages/executor-session-page.tsx`、`src/client/pages/onboarding-page.tsx`、
> `src/client/pages/browser-page.tsx`（应用内浏览器页；内嵌探测在 `src/host/browser/probe.ts`
> 与 `src/shared/browser.ts`）、`src/shared/pages.ts`（`PageEntry` / `PageSeat` / kind 常量）；
> home：`packages/dsh-invest-home/src/client/pages/card-page.tsx`；
> market：`packages/dsh-invest-market/src/client/pages/market-instrument-page.tsx`；
> 装配：`src/client/index.ts` 的 `createPages`、`attachPageHistory` 与三处 `pages.register`，
> `src/client/components/invest-tab.tsx` 的 `ShellBody` 挂 `PageStackView`。
> e2e：`e2e/packages/home/03-page-stack.spec.ts`、`e2e/packages/home/12-page-stack-gesture.spec.ts`。
>
> 历史计划：`docs/superpowers/plans/2026-11-19-page-stack.md`（实施记录，不是现状）。
> 触发：卡片详情与标的详情都塞在 tab 的小块里；用户要求详情作为整页，窄屏的标的详情走页面管理。
> 前置阅读：`04-window-manager.md`、`06-plugin-contract.md`、`13-layout-state.md`（布局现状）、`docs/home/arch.html` §10.1（D9）。

## 0. 问题（2026-11-19）与现状（2026-11-27）

1. **卡片详情在发现页内部**（当时）：`packages/dsh-invest-home/src/client/discover/shell.tsx`
   的 `DetailStack` 把详情画在 discover 面内（D9「发现页内子页面栈」是 spec 的早期选择），
   视觉上只替换了发现页那一小块。
   **现状：已迁走。** `DetailStack` 已删除；`openCardDetail` 改为
   `pages.open({ kind: 'home-card', params: { cardId, card } })`，页面实现是
   `packages/dsh-invest-home/src/client/pages/card-page.tsx`，内容仍来自
   `HOME_CARD_DETAILS_SLOT`（契约见 `discover/detail-props.ts`）。
2. **标的详情仍在 tab 内部**（当时）：core 的 `instrumentDetail` 有 page/pane/dock 三种变体
   （`src/client/instrument/types.ts` 的 `InstrumentDetailVariant`），但 page 变体只作为
   **浮层**出现（`instrument/overlay.tsx`），没有一个"宿主级整页"的承载面。
   **现状：分成了三条承载面**（不是"一个变体"了）：
   - **全局实例**（`instrumentDetail.open()`）：`variant: 'page'` + 模态，渲染在
     `shell.overlay` 的 `dsh-invest.instrument-detail` 席位（`instrument/overlay.tsx`，
     `z-index: 30`），是**帧级浮层**，不是 tab 内；
   - **页面栈里的页**：`pages.open({kind:'instrument'})`（`pages/instrument-page.tsx`）
     与 market 自己的 `market:instrument`（`variant: 'page'`、非模态）；
   - **pane / dock**：自选页的分栏详情（`variant: 'pane'`，
     `dsh-invest-watchlist/src/client/components/watchlist-surface.tsx`）与图表侧栏的
     `variant: 'dock'`（`src/client/chart/stock-detail-panel.ts`）。
3. **没有宿主级页面栈**（当时）：core 只有一级 nav（`src/client/invest/nav.ts`：
   `register`/`show`，页面落在投资 tab 的正文里），窗口层是浮窗不是页面；
   DSH 的页面原语是 `sidebar.panellist`（list）+ `main`（keyed）与 `shell.overlay`（list），
   都不提供插件可 push/pop 的栈。
   **现状：已有。** `src/client/invest/pages.ts` 提供 register/open/back/closeAll/top/stack/
   subscribe/registration/setSeat/seat；栈是纯内存（不写 URL）。
4. 结果：每个插件自己造壳（home 的详情栈、core 的 dock），没有统一的 back/focus/scroll/标题，
   也无法让插件打开「新页面」。
   **现状：统一外壳已存在，但"页面自己画 header"** —— 栈只提供整页层、焦点/滚动/Esc；
   `PageHeader` 是可复用件，插件不用也可以（见 §2.2）。

## 1. 决策（D-18）

- **D-18**：页面管理归 **dsh-invest 核心**（它是 home/market/watchlist/asset 的宿主），经
  `ctx.invest.pages` 暴露给插件；不放到 DSH 本体（跨仓库）也不做 URL 路由（详见 §3）。
  ✅ **已实现**：`src/client/invest/pages.ts`，`createPages` 在 `apply` 里建一份，
  `invest.pages` 与 `InvestWorkbenchServiceLike.pages` 都指向它。
- **A2**：页面盖住**整个 workbench**（一级 nav/tab 条让位），不是只替换内容区；host 统一画 header（back/标题/actions），插件只画内容。
  ✅ **覆盖范围已实现**（`.dsh-invest-page-stack` 是 `position:absolute; inset:0`，
  相对 `.dsh-invest-page-root`，底页 `inert` + `aria-hidden`）。
  ⚠️ **header 的归属改了**：宿主**不**画 header；`PageStackView` 只给 `back`/`t`/`locale`/
  `sessionId`/`workspace`/`sharedId`，页面自己画（可复用 `pages/page-header.tsx` 的
  `PageHeader`）。理由是页面差异大（卡详情、标的详情、执行会话、引导），统一 header 反而要
  每个页面再传一次配置。
- **无 URL**：页面栈是内存栈（push/pop/back），不写 URL；未来需要深链/刷新恢复时再加薄层（§3.2）。
  ✅ 现状如此：`PageEntry` 只带可序列化的 `kind`/`params`，没有任何 `history`/`location` 读写。
- 页面栈在一级 nav **之上**：nav 页（chart/market/watchlist/assets/strategy）是底，`pages.open` 的页面压在上面，back 回到底与进入前的滚动位置。
  ✅ **已实现**：底页不 `display:none`、不卸载，所以滚动位置天然保留；back 后焦点还给触发元素（`PageStackView` 的 `previousFocus` + rAF）。
- **卡详情恒整页**；**标的详情窄容器走整页、宽容器保留 dock**；`openCardDetail`/`openInstrument` 统一走 `pages`。
  ✅ 卡详情恒整页（home 的 `openCardDetail`）。
  ⚠️ **标的详情没有宽度分支**：`invest.openInstrument()` 无条件 `pages.open({kind:'instrument'})`
  （`invest/service.ts`）；`instrumentDetail.open()` 仍走全局浮层；dock/pane 只在图表侧栏与
  自选页内部由**各自插件**创建，不由宽度切换。原计划的 720px 分流**未实现**（§2.4）。
- 两个席位（右栏 tab 与左栏 `main`）**共享同一栈**；DSH 外层（侧栏、聊天）不动。
  ✅ 两个席位确实是**同一个 `pages` 单例**（`apply` 建一次，两处 `InvestTab` 都收），
  且**两个席位都承载整页**：`ShellBody` 用 `pages.retainSeat(seat)` 声明在场，最后挂上的
  席位是活动席位，`PageStackView` 只在 `activeSeat === seat` 时出内容。切换席位不清栈，
  也不会同一页画两遍。

## 2. 设计

### 2.1 API（`ctx.invest.pages`）

**实际签名**（`src/client/invest/pages.ts`；`PageEntry` 在 `src/shared/pages.ts`）：

```ts
type PageSeat = 'tab' | 'main';

interface PageEntry<P = unknown> {
  readonly id: string;            // `page:<n>`，open 时生成
  readonly kind: string;          // 'home-card' | 'instrument' | 'market:instrument' | 'executor-session' | 'onboarding' | 'symbol-search'
  readonly params: P;
  readonly title: string;         // 已解析的标题
  readonly sharedId?: string;     // 共享元素 layoutId（卡片标题 ↔ 页面 header）
}

interface PageRegistration<P = unknown> {
  readonly kind: string;
  readonly title?: (params: P, env: PageEnv) => string;   // 可选；open 的 title 优先，否则回落 kind
  readonly component: (props: PageRenderProps<P>) => ReactNode;
  readonly actions?: (params: P, env: PageEnv) => ReactNode; // 已声明，PageStackView 不渲染它
  readonly sharedId?: (params: P) => string;
}

interface PageRenderProps<P> {
  readonly params: P;
  readonly back: () => void;
  readonly t: Translate;
  readonly locale?: LocaleId;
  readonly sessionId?: string;
  readonly workspace?: string;
  readonly sharedId?: string;     // 入口带的共享元素 id
}

interface InvestPagesApi {
  register<P>(reg: PageRegistration<P>): () => void;   // 同 kind 重复注册会抛（createRegistry）
  open<P>(args: { kind: string; params: P; title?: string; sharedId?: string }): string; // 未知 kind 抛
  back(): boolean;
  closeAll(): void;                 // 已实现，但生产上没人调（卸载/离开不自动清栈）
  top(): PageEntry | undefined;
  stack(): readonly PageEntry[];
  subscribe(listener: () => void): () => void;
  registration(kind: string): PageRegistration | undefined; // 渲染时用；注册被撤后 undefined
  retainSeat(seat: PageSeat): () => void; // 席位在场声明（ShellBody 挂载时），末项是活动席位
  setSeat(seat: PageSeat): void;          // 显式指定（宿主请求「在 tab 展示」等非挂载驱动场合）
  seat(): PageSeat;
}
```

- **数据仍由页面所属插件取**：`pages` 只管栈与渲染；卡详情用 home 的 `useCardData`，
  标的详情用 detail API。页面组件是插件的组件，`params` 足以定位。
- **过渡页（`transient`）**：注册时写 `transient: true` 的页（标的搜索）不是目的地。
  栈顶是它时，下一次 `open` **替换**它而不是压新页：栈深度不变，焦点/滚动由新的
  整页接管，浏览器历史桥也不会把「选中 → 打开详情」记成两次前进。搜索页自己的
  `pick` 包装先跑回调、再判断是否还在栈顶 —— 回调没有压页才退栈。
- **注册按 kind**：home 注册 `home-card`（内部按 cardId 分发到 `HOME_CARD_DETAILS_SLOT`）；
  core 注册 `instrument` / `executor-session` / `onboarding`；market 注册 `market:instrument`
  （自己注册而不是复用 `instrument`，为了把卡上已有的报价作为 `quoteHint` 带进首屏）。
- **标题**：注册的 `title(params, env)` 或 `open` 的显式 `title`；都没有时回落 `kind`。
- **焦点/滚动**：open 时记录 `document.activeElement`，focus 到整页 `section`（`tabIndex=-1`）；
  Esc = back（`event.defaultPrevented` 时让给菜单/Modal）；back 后把焦点还给触发元素。
  正文滚动容器是 `.dsh-invest-page-stack-body`；底页不卸载、也不改滚动，所以返回时位置还在。
  `aria-label` 用 `title`（不是 `aria-labelledby`：header 由页面自己画，栈拿不到它的 id）。
- **`actions` 是空壳**：类型里有、`PageStackView` 不调用；要 header 动作的页面自己画
  （`PageHeader` 也接 `actions?: ReactNode`，那是组件级的，不是注册表驱动的）。

### 2.2 渲染与覆盖

**已实现**（`src/client/components/invest-tab.tsx` 的 `ShellBody` + `pages/page-stack-view.tsx`）：

- `PageStackView` 挂在 `ShellBody` 的 `.dsh-invest-page-root` 里，与底页 `.dsh-invest-page-shell` 并列；
  栈非空时 `.dsh-invest-page-stack` 以 `position:absolute; inset:0; z-index:20` 覆盖
  **整个 workbench**（导航组也在 `.dsh-invest-page-shell` 内，所以一起让位）。
- 底页**不 `display:none`、不卸载**，只加 `inert` + `aria-hidden`（`inert` 用 DOM 属性写，
  因为宿主 React 版本不一定把它当 prop 渲染）。这样 nav 的宽度响应式仍然有效，滚动位置也不丢。
- 注意 `container-type` 会让 `position:fixed` 的后代以容器为包含块（AGENTS「样式」条）：
  页面层用 `absolute`（相对 `.dsh-invest-page-root` 的 `position:relative`）而不是 `fixed`；
  `.dsh-invest-page-stack` 自己 `container-type: inline-size`，页面内可以用容器查询。
- **两个席位都承载页面，但同一时刻只有一个在渲染**：`ShellBody` 挂载时
  `pages.retainSeat(seat)` 声明在场，最后挂上的席位是活动席位；活动席位卸载后回到仍在场的
  最近一个（`invest/pages.ts`）。`PageStackView` 因 `activeSeat === seat` 才出内容，所以
  左栏全局面板压栈能看见、两个席位都挂上时同一页也只画一份、Esc 只退一格。
  两个席位同时可见时，点击/聚焦（栈空时）把活动席位带过去，随后的 `open` 落在这一边；
  栈非空时不抢，已打开的页面不因点了别处就搬家。
  席位互斥在宿主那一侧也有保证：全局 panel 激活时右栏 `active=false`，tab 正文卸载。
- 页面正文独立滚动（`.dsh-invest-page-stack-body { overflow:auto }`）；header 由页面自己画，
  可复用 `PageHeader` —— 它是 `position:sticky; top:0`（固定住），但**只有用了这个组件才有**；
  页面自定义 header 时自己负责。`overscroll-behavior: contain` 没加在 `.dsh-invest-page-stack-body` 上。

### 2.3 转场与共享元素（Motion）

**已实现**（`pages/page-stack-view.tsx`、`pages/motion.ts`、`pages/page-header.tsx`）：

- **Motion v12（`motion/react`）**：`PageStackView` 用 `AnimatePresence` 做 enter/exit
  （进入 `x: ±24 → 0` + 淡入 120ms；退出反向 180ms；方向由栈长度变化决定），
  `useReducedMotion()` 为真时全部降为 0ms。
- **共享元素**：首页卡片标题 `layoutId = card-<id>-title`
  （`home/discover/card-frame.tsx`）与页面 `PageHeader` 的 `layoutId`（来自
  `pages.open({sharedId})`）配对，`home` 注册 `home-card` 时给的
  `sharedId: (params) => 'card-${params.cardId}-title'` 就是这条链。
- **单份 Motion**：`src/client/pages/motion.ts` 只 re-export
  `motion`/`AnimatePresence`/`LayoutGroup`/`MotionConfig`/`useReducedMotion`；core 的
  `index.ts` 再导出给子插件（home 从 `dsh-invest/client` 取）。
- **未实现**：`LayoutGroup` / `MotionConfig` 只导出，**没有任何地方挂载**；
  一级 nav 切页没有 cross-fade（`AnimatePresence` 只用在栈层）；原计划的
  `mode="popLayout"` 没有显式传（默认行为）。
- **仍然成立的约束**：`useReducedMotion()` 为真时必须直接切换（已接）；
  流式/异步数据到达**不参与** layout 动画（页面自己管 loading/error，共享元素只对 header）；
  席位切换时旧席位的退场与活动席位的入场可能短暂重叠（各自渲染同一页 ~180ms）；
  `LayoutGroup` 未挂载，所以 `layoutId` 不会跨席位打架；以后挂载它时要按席位分 id。

### 2.4 响应式

- 卡详情：恒 `pages.open({kind:'home-card', params:{cardId, card}})`（home 的
  `openCardDetail`，`discover/shell.tsx`）。
- 标的详情：**没有宽度分支**（原计划的 720px 分流未实现）。实际有三条独立入口：
  - `ctx.invest.openInstrument({ instrumentId, ticker, venue?, market? }, template?)` →
    无条件 `pages.open({kind:'instrument'})`（`invest/service.ts`）；`ticker` 必填，
    上游不再只传 id。home 的 openers 优先用它，旧核心没有它时才退回
    `instrumentDetail.open()`（全局浮层）。
  - `ctx.invest.instrumentDetail.open(...)` → 全局 **page 变体 + 模态**，
    渲染在 `shell.overlay`（`instrument/overlay.tsx`）。
  - 图表侧栏的 `variant: 'dock'` 与自选页的 `variant: 'pane'` 由**那些插件自己**在
    窄/宽时切换（`watchlist-surface.tsx` 用 `SPLIT_MIN_WIDTH` 判窄），不是页面栈分流。
- 窄屏页面与 dock/pane 复用同一份 detail 组件/数据（`instrumentDetail.create`，
  只换 `variant` 与外壳）—— 这一条成立且已实现。

### 2.5 迁移（✅ 已完成，2026-11-27）

- **home**：`discover/detail-stack.tsx` 与 shell 里的 `detailId`/`DetailStack` 已删除；
  home 注册 `home-card` 页（`src/client/pages/card-page.tsx`，分发
  `HOME_CARD_DETAILS_SLOT` 的组件）；`openCardDetail` → `pages.open`；
  `HOME_CARD_DETAILS_SLOT` 仍由 home 拥有。
  ⚠️ **`docs/home/arch.html` 还没改**：§10.1/§14 仍是 D9（`grep D9 docs/home/arch.html`
  仍命中两处）。这是**遗留的文档任务**，不是已完成的验收项。
- **core 的标的详情**：`instrument` 页注册在 `client/index.ts`
  （`createInstrumentPage(instrumentDetail)`，`pages/instrument-page.tsx`），内容 =
  `instrumentDetail.create({variant:'page', visible:true, onBack: back})`；
  `instrumentDetail` 的 create/templates/slots 没动；全局 page 变体的浮层**保留**
  （`instrumentDetail.open()` 仍走 `shell.overlay`，不是被页面栈取代）。
- **eastmoney/viben**：它们的卡详情本来就走 home 的 `HOME_CARD_DETAILS_SLOT`，随 home
  一起迁；无需新注册。
- **data-center**：`openPage('market')` 是**一级 nav 切页**（不是栈页），保持现状；
  `nav.show(id)` 与 `pages.open({kind})` 并存：前者切底，后者压栈。
- **额外落地（计划外）**：market 注册了自己的 `market:instrument` 页
  （`packages/dsh-invest-market/src/client/pages/market-instrument-page.tsx`），
  为的是把卡上已有的 `price`/`changePct` 作为 `quoteHint` 带进首屏；执行会话整页
  （`executor-session`）与首跑引导整页（`onboarding`）也走了页面栈。
- **测试**：见 §5。home 的详情栈用例改成了页面用例；e2e 有
  `e2e/packages/home/03-page-stack.spec.ts`（卡详情整页 + back）。

### 2.6 与现有原语的关系

- **一级 nav**（`nav.ts`）：不动，仍是底页注册表；页面栈空时 `ShellBody` 渲染当前 nav 页。
  已实现（`nav.attachHost` → `shell.setPage/navigate`）。
- **窗口层**（`window-layer.tsx`/`dsh-invest.windows`）：保持浮窗语义，不复用为页面。
  已实现（两者互不引用）。
- **DSH 的 `shell.overlay`**：不用于页面（那是全 shell 覆盖层，会盖住 DSH 侧栏/聊天）；
  页面只在 workbench 内。已实现：整页层是 tab 正文里的 `absolute`，不是 overlay 席位。
- **DSH 的 `main`/`sidebar.panellist`**：仍是左栏全局面板的落点，不改宿主契约。
  已实现；页面的承载席位也包含这块全局面板（`main`），按 §2.2 的活动席位规则渲染。

### 2.7 窄屏返回手势与浏览器返回（2026-11-28）

**谁在动**：`src/client/pages/back-swipe.ts`（手势）、`src/client/pages/back-history.ts`
（浏览器历史）、`page-stack-view.tsx`（sheet 层与 `data-dragging`）、`styles.ts`
（`.dsh-invest-page-stack-sheet`）。history 桥在 `apply` 里用 `ctx.effect` 挂一次
（`src/client/index.ts`）。

**手势**

- 只认触摸、只从左缘 28px 内起手；轴锁 10px 吞掉起手位移后再 1:1 跟手。位移写在
  `.dsh-invest-page-stack-sheet` 的 inline `transform` 上，不经过 React state；
  section 的 transform 仍归 Motion 的 enter/exit。两层叠加后，退场时页面带着手势
  位移继续滑出去。
- 松手判据：位移 ≥ max(64px, 页宽 30%) **或** 速度 ≥ 0.5px/ms → 退栈；否则 200ms
  弹回。`useReducedMotion` 为真时落位 0ms。速度采样间隔 < 8ms 不更新（同一帧的
  事件时间差可能是 0）。
- 跟手期间 section 带 `data-dragging="true"`：sheet 左缘投影、`user-select:none`、
  `will-change:transform`；`.dsh-invest-page-stack` 用 `overflow: clip` +
  `overscroll-behavior-x: none`，不把横滑串给浏览器历史或底页。

**「UI 已经处理右滑」的判据**（任一成立就让位）：

1. 目标或祖先带 `data-dsh-invest-back-swipe="off"`；
2. 目标或祖先的 `touch-action` 含 `pan-x` / `pan-y` / `none`（`pan-x pan-y` 与
   `manipulation` 除外，那是浏览器全接管）；
3. 目标到页面根之间有能继续向左滚的横向滚动容器（`scrollLeft > 0`）——滚到头了
   才轮到返回；
4. 目标在 `input` / `textarea` / `select` / `[contenteditable]` 里。

现有界面已经按这条契约声明：Vela 挂载时给画布写 `touch-action: none`
（`references/Vela` 0.10.8，`src/renderers/native/core/InputController.ts:277`）；
标的详情的 `.dsh-invest-instrument-body` / switcher 与首页、行情的翻页器写
`touch-action: pan-y`（`packages/dsh-invest/src/client/styles.ts`、
`packages/dsh-invest-home/src/client/styles.ts:391`、
`packages/dsh-invest-market/src/client/styles.ts:219`）。图表、横向列表、翻页器因此
不会在横滑时把整页退掉。

**浏览器返回**

- 每打开一页压一条 `history` 条目，state 带 `{ dshInvestPageDepth: n }`；UI 自己退栈
  （header / Esc / 手势 / `closeAll`）时用 `history.go(-n)` 把游标带回，`selfGo`
  吞掉这次 popstate；真正来自浏览器的 popstate 按目标深度退栈。**不在 popstate 里
  pushState**。
- `pushState` 被拒时记一条 warn 并停用历史桥，页面栈本身照常工作。
- 只做「返回」，不做 URL 路由：条目 URL 与底页相同，刷新/深链仍不恢复页面栈
  （§3.2 的 URL 薄层仍未做）。前进（forward）不重建页面，只把游标深度认下来。
- 手机系统返回（Android 手势/实体键、桌面后退、iOS 边缘返回）都走到这条 popstate；
  页面内的 JS 手势覆盖 WebView、触屏桌面与三键导航这些系统不抢触摸的场合。
  iOS Safari 的左缘右滑是浏览器级手势，网页拦不住（`swipe-pager.tsx` 文件头已有
  同名结论），由原生历史后退兜底。

**为什么不用 Chrome 指南的横向 scroll-snap 栈**

[Modern Web Guidance: Stack Drill Down](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/stack-drill-down)
把「原生 scroll-snap + pushState/popstate + scrollsnapchange」列为首选：手指直接
驱动，有原生惯性与中断。我们没有采用，因为页面栈只挂**当前页**（标的详情/执行会话
各自持有数据与订阅，见 §2.4），DOM 里没有「上一页」可以露出来；把整条栈都挂上会
重复取数、重复轮询并改变现有页面生命周期。JS transform 复刻的是同一套交互判据
（跟手、轴锁、阈值/速度、history 同步），代价是没有原生惯性。

**调研依据（2026-11-28）**

网页：

- [Stack Drill Down](https://developer.chrome.com/docs/modern-web-guidance/guides/ui-components/stack-drill-down)：
  每次下钻 pushState、popstate 驱动、`inert`、焦点回收、`overscroll-behavior-x:none`、
  显式返回键、`prefers-reduced-motion`；并明确「不要在 popstate 里 pushState」。
- [MDN touch-action](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/touch-action)：
  用 Pointer/Touch 事件接管手势时，除了 `preventDefault()` 还应声明 `touch-action`，
  让浏览器在事件监听器之前知道应用意图。

`references/deepseek-harness`（0.2.3-alpha.2）：

- **没有浏览器返回处理**：`popstate` / `pushState` 只在登录页清理 token 与 inspector
  里出现；`packages/client/remote-connection/src/login-page.ts:75` 是
  `history.replaceState(null, '', clean)`。页面级导航是内存路由，没有「返回键退栈」
  的先例可抄。
- **移动端判据是 UA**：`packages/client/ui-primitives/src/focus.ts:12-18`
  `const { userAgent, platform, maxTouchPoints } = navigator` +
  `/Android|iPhone|iPad|iPod/i`；布局断点是视口宽度
  （`packages/client/ui-layout/src/client/columns.ts:21-25`：768 抽屉 / 1024 自动折叠）。
- **触摸只用于「有人开始读了」/终端输入**：
  `packages/client/ui-chat/src/client/chat/use-chat-viewport.ts:73`
  `const READING_INTENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown', 'beforematch'] as const`；
  `packages/client/ui-sidebar-terminal/src/client/terminal.tsx:78` 把 `touchstart`
  当作「刚有输入」。没有滑动手势。
- **拖动统一用 Pointer Events + `setPointerCapture`**：
  `packages/client/ui-layout/src/client/AppFrame.tsx:86-104`（栏杆拖拽，
  `onPointerDown` 里 `e.currentTarget.setPointerCapture(e.pointerId)`）。页面手势
  没有沿用：它要在手势中途 `preventDefault()` 才能从浏览器手里接管滚动，而
  Pointer Events 的 `pointermove` 取消不了滚动；所以用非 passive 的触摸监听，
  只在候选手势期间挂，结束后立即摘掉。
- **能力查询只有一处**：
  `packages/client/ui-sidebar-right/src/client/shell/SidebarRight.module.css:191`
  `@media (pointer: coarse)`。没有横向手势，也没有 back 事件桥。

结论：DSH 本身没有可复用的页面返回实现；页面栈归 dsh-invest 核心（D-18），手势与
历史桥也落在核心里。

## 3. 备选与取舍

### 3.1 为什么不是 B/C、A1、2、3

- **B（DSH 本体提供页面栈）**：最贴「宿主」字面，但跨仓库改 `ui-slots`/`ui-workspace`，且插件契约要重定义；`sidebar.panellist`/`main` 是一次只显示一页的面板，没有栈。
- **C（URL/History 路由）**：刷新/分享可回到详情，但 DSH 的 URL 归属、会话路径、两席位路径都要一起设计；用户当前要的是整页体验，不是深链。留作 §3.2 的薄层。
- **A1（只盖内容区）**：nav/tab 条还在，视觉上仍像「tab 里的面板」，不符合「整体覆盖」。
- **2（core 栈 + hash）**：见 §3.2，先不做。
- **3（第三方 router/nav）**：调研结论见 §3.3。
- **窗口系统**：浮窗不是页面（用户明确要整页）。

### 3.2 未来的 URL 薄层（不在本次范围，仍未做）

需要深链/刷新恢复时，在 core 的栈之上加 `location.hash`/Navigation API 同步：页面 path/params、刷新引导。原语用原生 `History`/`Navigation API`（2026 起新浏览器 baseline），或参考 Obsidian `WorkspaceLeafHistory` 的 per-leaf back/forward 模型。

**浏览器返回已实现（§2.7）**：每页一条 history 条目，popstate 退栈；但条目不带页面
`kind`/`params`，URL 与底页相同，刷新/深链仍不恢复页面栈。真正的 URL 薄层仍未做，
栈的 entry 仍保留可序列化的 `kind`/`params`（`shared/pages.ts` 的 `PageEntry`）。

### 3.3 第三方调研

- [TanStack Router](https://tanstack.com/router/latest/docs/comparison)：类型安全、nested/layout、history/memory/hash 都有；**URL 优先**，适合「路由就是状态」的场景，会与 core 的 nav/`InvestPage` 和 DSH 的 URL 抢所有权。
- [React Router v7 `createHashRouter`](https://beta.reactrouter.com/7.7.1/api/data-routers/createHashRouter)：成熟、nested/data router；同样是 URL 优先。
- [Ionic React 路由](https://github.com/capawesome-team/skills/blob/main/skills/ionic-react/references/routing.md)：`@ionic/react-router` 实际包 **React Router v5**，`IonReactRouter`/`IonRouterOutlet` 才有转场/back；价值是移动端手感，代价是旧 router + Web Components/CSS 侵入。
- [React Navigation Web](https://reactnavigation.org/docs/5.x/web-support/)：要 React Native for Web，stack 在 web 上默认关动画——不适用。
- [Navigation API](https://developer.mozilla.org/zh-CN/docs/Web/API/Navigation)：2026 起新浏览器 baseline，可驱动 canGoBack/历史条目；作为未来 URL 层原语。
- [Obsidian WorkspaceLeafHistory](https://obsidian-typings.github.io/obsidian-typings/catalyst/api/obsidian/internals/workspace-leaf-history/WorkspaceLeafHistory/)：每个 leaf 自带 back/forward 历史——「workbench 页面栈 + 历史」的参考模型。

**结论**：基座用 core 自己的栈（无依赖、完全可控）；URL/深链作为未来薄层；不引入 URL 优先的第三方 router 作为基座；Ionic/React Navigation 不选。

### 3.4 动画方案（Motion）

- [Motion for React](https://motion.dev/docs/react-layout-animations)：`layout`/`layoutId` 的共享布局动画、`AnimatePresence` 的出入场、spring/gesture；当前主线，`motion/react`，React 18/19 可用。
- View Transitions API：同文档 Baseline（2025-10，Chrome 111+/Safari 18+/Firefox 144+），零依赖，但共享元素/exit 的控制与手势不如 Motion，且与 React 状态更新的 `flushSync` 集成更绕；本次不选。
- React Router：URL 优先，用户明确不做 URL；不选。

## 4. 边界与风险

- **两席位**：同一个 `pages` 单例 + 两个 `InvestTab` 实例共享栈；切换席位不清栈。
  **现状**：席位由挂载驱动（`retainSeat`），两个席位都能承载整页；同一时刻只由活动席位
  渲染，不会双画。宿主层面全局 panel 激活时右栏 tab 正文会卸载，所以两席通常不会长期
  同时挂着。`LayoutGroup` 仍未挂载，多席位时不需要按席位分 id。
- **container-type/fixed**：见 §2.2；全屏覆盖必须 `absolute`（相对 workbench）或 portal
  到 body，不能 `fixed` 在容器里。**已按 absolute 实现**。
- **焦点/滚动**：back 后恢复触发元素焦点（已实现，`previousFocus` + rAF）。
  滚动容器是 `.dsh-invest-page-stack-body`；底页不卸载、不改滚动，所以不需要显式保存/恢复
  滚动位置 —— 这也意味着**页面内的滚动位置在页面被替换时不会自动回到顶部**（新页面是新节点，
  天然从 0 开始）。
- **header 动作**：注册的 `actions` 已声明但**不渲染**；`PageHeader` 有组件级
  `actions?: ReactNode`，页面可以自己用。没有统一按钮风格。
- **迁移风险**：home 的 `DetailStack` 已删除，Esc/焦点/滚动/`?dsh-invest-home=default`
  的行为逐条对到了页面层（`?dsh-invest-home=default` 仍在 `discover/shell.tsx`）；
  e2e 的 `02-discover` 断言已改用页面类名 `.dsh-invest-home-detail[data-card-id=…]`，
  整页链路另有 `03-page-stack.spec.ts`。
- **数据**：页面组件取数失败要落可重试状态（沿用 `useCardData`/detail API 的错误面），
  不要落在永久转圈。
- **发布**：core 的 `ctx.invest.pages` 是服务面；旧版本的 home/market 不认识它 ——
  它们都带 `pages === undefined` 的降级路径（home 退回 `target` 兜底，market 不注册页），
  所以**老核心 + 新插件**不会崩，只是没有整页。
  反向的「新 core + 旧插件」也成立：旧插件不知道 `retainSeat`，行为不变。
  **新 market + 旧 core** 时 `pages` 在但 `retainSeat` 不在：market 用它作为「两席位
  都承载整页」的版本标记，`seat === 'main'` 仍退回窗口级浮层，不会压进看不见的栈。
- **动画**：共享元素 `layoutId` 在同一 id 的卡片与页面 header 之间；`AnimatePresence`
  的 enter/exit 已接；rapid open/back 不残留（exit 层由 AnimatePresence 管）；
  `useReducedMotion` 时不跑动画（已接）；home 的 bundle 不重复打包 Motion（build 断言 external）。

## 5. 验收（落地情况，2026-11-27；手势/返回 2026-11-28）

- **单测（已存在）**：
  - `packages/dsh-invest/tests/client/invest-pages.spec.ts` —— 注册表/栈
    （register/open/back/closeAll/top/stack/subscribe/registration、未知 kind 抛、
    重复 kind 抛、disposer 幂等、title/sharedId 解析）；
  - `page-stack-view.spec.tsx` / `page-stack-base.spec.tsx` / `page-stack-exit.spec.tsx` /
    `page-stack-motion.spec.tsx` —— 整页覆盖、底页 `inert`、Esc、焦点归还、
    seat 判定、AnimatePresence 进出场、`useReducedMotion`；
  - `page-stack-gesture.spec.tsx` —— 左缘跟手、阈值/速度退栈、弹回、非左缘/左滑
    不抢、`touch-action: pan-y` 让位、`data-dsh-invest-back-swipe="off"` 与横向
    滚动容器让位；
  - `page-back-history.spec.ts` —— 每页一条历史、UI 退栈 `go(-n)`、popstate 按深度
    退栈、一次退多级、`closeAll`、`pushState` 失败降级、卸载清理；
  - `view-request.spec.ts` —— 宿主请页面自动展示执行会话时的压栈与去重；
  - `executor-session-page.spec.tsx` / `executor-session-page-view.spec.tsx`、
    `onboarding-page.spec.tsx` —— 两个额外整页；
  - `page-stack-seat.spec.tsx` —— 左栏面板压栈后整页画在面板里、两个席位都挂着时只画
    一份、活动席位卸载后换另一边、点哪边就把空栈的活动席位带过去；
  - home：`discover/card-page.spec.tsx`、`discover/detail.spec.tsx`、
    `discover/shell.spec.tsx` —— `home-card` 页与卡详情内容；
  - market：`tests/client/instrument-page.spec.tsx` —— `market:instrument` 页。
- **未覆盖（仍是计划）**：core 的 `instrument` 页**没有**窄/宽分支用例（因为没有分支）；
  `actions` 的渲染用例不存在（功能未实现）。
- **e2e（已存在）**：`e2e/packages/home/03-page-stack.spec.ts` —— 卡详情整页、`inert`、back、
  退场层消失；`e2e/packages/home/02-discover.spec.ts` 用页面类名断言卡详情内容；
  `e2e/packages/home/12-page-stack-gesture.spec.ts`（390×844 + `hasTouch`，CDP 真触摸）——
  左缘跟手/松手退栈、非左缘不误触、浏览器后退退栈。
  **未覆盖**：标的详情窄/宽分流（功能未实现）、back 后滚动位置断言、左栏席位。
- **文档**：本设计已按代码更新；⚠️ `docs/home/arch.html` §10.1/§14 的 D9 → D-18 **仍未改**
  （`grep D9` 仍命中 2 处）；AGENTS 的布局段落**没有** `src/client/pages/` 这一行。

## 6. 已落地（2026-11-27）

原 2026-11-19 的拍板逐条对照现状：

| 拍板项 | 现状 |
|---|---|
| 窄屏阈值 720px（标的详情分流） | ❌ **未实现**：`openInstrument` 无条件压栈，没有宽度判断（§2.4） |
| header 只做 back + 标题（`actions` 留 API 不实现 UI） | ✅ 现在更进一步：**header 由页面自己画**，`PageHeader` 提供 back + 标题 + 可选 `actions`；注册表的 `actions` 仍是空壳 |
| 动画用 Motion v12（`AnimatePresence` 页面 enter/exit、`layoutId` 共享元素、nav cross-fade、`useReducedMotion`、core 导出 home external 复用） | ✅ 除 **nav cross-fade** 外都实现了（§2.3）；`LayoutGroup`/`MotionConfig` 未挂载 |
| 两席位共享栈、页面只在活动席位渲染 | ✅ 单例共享；席位由挂载驱动（`retainSeat`），两个席位都承载整页，同一时刻只画一份 |
| `openPage`（nav）与 `pages.open`（栈）并存；data-center 的 market 仍走 nav | ✅ 已实现（`nav.show` vs `pages.open`） |
| 页面深度不设硬上限 | ✅ 栈是数组，没有上限 |
| 不做 URL，entry 保留可序列化 `kind`/`params`，深链留作以后 | ✅ 已实现（`shared/pages.ts` 的 `PageEntry`） |

**计划外但已落地**：`executor-session` 与 `onboarding` 两个整页；market 的
`market:instrument` 页（带 `quoteHint` 的首屏）。

## 7. 实施

实际实施顺序：`shared/pages.ts` 类型 → `invest/pages.ts` 注册表/栈 →
`pages/page-stack-view.tsx`（整页 + 焦点/Esc）→ `pages/motion.ts` + 转场 →
home 迁移（`pages/card-page.tsx`）→ core `instrument` 页 → market/executor/onboarding 页
→ e2e。历史计划与任务拆分见 `docs/superpowers/plans/2026-11-19-page-stack.md`
（**实施记录，不是现状**；其中"窄/宽分流"仍未做，"两席位渲染"已于 2026-11-28 补上）。
