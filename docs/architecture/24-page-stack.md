# 24 — 宿主页面栈（Page Stack）

> 状态：**已落地（2026-11-27 核对）**。D-18 的栈、整页层、Motion 转场、home 卡详情迁移、
> core 的 `instrument` 页都已实现；**仍属计划**的条目在正文里逐条标了「未实现」。
>
> 实现文件（相对 `packages/dsh-invest/`）：
> `src/client/invest/pages.ts`（注册表 + 栈 + seat）、`src/client/pages/page-stack-view.tsx`
> （整页层 + Esc/焦点 + AnimatePresence）、`src/client/pages/page-header.tsx`（可选 header）、
> `src/client/pages/motion.ts`（Motion 唯一入口）、`src/client/pages/instrument-page.tsx`、
> `src/client/pages/executor-session-page.tsx`、`src/client/pages/onboarding-page.tsx`、
> `src/shared/pages.ts`（`PageEntry` / `PageSeat` / kind 常量）；
> home：`packages/dsh-invest-home/src/client/pages/card-page.tsx`；
> market：`packages/dsh-invest-market/src/client/pages/market-instrument-page.tsx`；
> 装配：`src/client/index.ts` 的 `createPages` 与三处 `pages.register`，
> `src/client/components/invest-tab.tsx` 的 `ShellBody` 挂 `PageStackView`。
> e2e：`e2e/home/03-page-stack.spec.ts`。
>
> 历史计划：`docs/superpowers/plans/2026-11-19-page-stack.md`（实施记录，不是现状）。
> 触发：卡片详情与标的详情都塞在 tab 的小块里；用户要求详情作为整页，窄屏的标的详情走页面管理。
> 前置阅读：`04-window-manager.md`、`06-plugin-contract.md`、`13-layout-state.md`、`docs/home/arch.html` §10.1（D9）。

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
  ✅ 两个席位确实是**同一个 `pages` 单例**（`apply` 建一次，两处 `InvestTab` 都收）。
  ⚠️ **页面只在 tab 席位渲染**：`ShellBody` 调 `pages.setSeat('tab')`（硬编码），
  `PageStackView` 只在 `activeSeat === seat` 时出内容。左栏全局面板不承载整页。

## 2. 设计

### 2.1 API（`ctx.invest.pages`）

**实际签名**（`src/client/invest/pages.ts`；`PageEntry` 在 `src/shared/pages.ts`）：

```ts
type PageSeat = 'tab' | 'main';

interface PageEntry<P = unknown> {
  readonly id: string;            // `page:<n>`，open 时生成
  readonly kind: string;          // 'home-card' | 'instrument' | 'market:instrument' | 'executor-session' | 'onboarding'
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
  setSeat(seat: PageSeat): void;
  seat(): PageSeat;
}
```

- **数据仍由页面所属插件取**：`pages` 只管栈与渲染；卡详情用 home 的 `useCardData`，
  标的详情用 detail API。页面组件是插件的组件，`params` 足以定位。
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
- **只有一个席位**承载页面：`ShellBody` 里 `pages.setSeat('tab')` 是硬编码的
  （`invest-tab.tsx`），左栏 `main` 席位拿到的 `pages` 一样，但 `PageStackView` 因
  `activeSeat !== 'main'` 不渲染。原设计的"两席位都渲染同一栈"**未实现**。
  外部证据：market 的 `openInstrument(target, seat)` 自己按席位分流 ——
  `seat === 'main'` 时走窗口级浮层，因为压进栈里没人渲染（`packages/dsh-invest-market/src/client/index.tsx`）。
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
  若将来两个席位都渲染页面，`LayoutGroup` 要按席位分 id，否则同一个 `layoutId` 会打架。

### 2.4 响应式

- 卡详情：恒 `pages.open({kind:'home-card', params:{cardId, card}})`（home 的
  `openCardDetail`，`discover/shell.tsx`）。
- 标的详情：**没有宽度分支**（原计划的 720px 分流未实现）。实际有三条独立入口：
  - `ctx.invest.openInstrument(id, template?)` → 无条件 `pages.open({kind:'instrument'})`
    （`invest/service.ts`）；home 的 openers 优先用它，旧核心没有它时才退回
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
  `e2e/home/03-page-stack.spec.ts`（卡详情整页 + back）。

### 2.6 与现有原语的关系

- **一级 nav**（`nav.ts`）：不动，仍是底页注册表；页面栈空时 `ShellBody` 渲染当前 nav 页。
  已实现（`nav.attachHost` → `shell.setPage/navigate`）。
- **窗口层**（`window-layer.tsx`/`dsh-invest.windows`）：保持浮窗语义，不复用为页面。
  已实现（两者互不引用）。
- **DSH 的 `shell.overlay`**：不用于页面（那是全 shell 覆盖层，会盖住 DSH 侧栏/聊天）；
  页面只在 workbench 内。已实现：整页层是 tab 正文里的 `absolute`，不是 overlay 席位。
- **DSH 的 `main`/`sidebar.panellist`**：仍是左栏全局面板的落点，不改宿主契约。
  已实现，但**页面栈只在 tab 席位**（§2.2）。

## 3. 备选与取舍

### 3.1 为什么不是 B/C、A1、2、3

- **B（DSH 本体提供页面栈）**：最贴「宿主」字面，但跨仓库改 `ui-slots`/`ui-workspace`，且插件契约要重定义；`sidebar.panellist`/`main` 是一次只显示一页的面板，没有栈。
- **C（URL/History 路由）**：刷新/分享可回到详情，但 DSH 的 URL 归属、会话路径、两席位路径都要一起设计；用户当前要的是整页体验，不是深链。留作 §3.2 的薄层。
- **A1（只盖内容区）**：nav/tab 条还在，视觉上仍像「tab 里的面板」，不符合「整体覆盖」。
- **2（core 栈 + hash）**：见 §3.2，先不做。
- **3（第三方 router/nav）**：调研结论见 §3.3。
- **窗口系统**：浮窗不是页面（用户明确要整页）。

### 3.2 未来的 URL 薄层（不在本次范围，仍未做）

需要深链/刷新恢复时，在 core 的栈之上加 `location.hash`/Navigation API 同步：页面 path/params、浏览器 back、刷新引导。原语用原生 `History`/`Navigation API`（2026 起新浏览器 baseline），或参考 Obsidian `WorkspaceLeafHistory` 的 per-leaf back/forward 模型。**本次不实现**，但栈的 entry 保留可序列化的 `kind`/`params`（已兑现：`shared/pages.ts` 的 `PageEntry`）。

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
  **现状**：`ShellBody` 硬编码 `pages.setSeat('tab')`，页面只在 tab 席位渲染；
  左栏面板拿得到同一个栈但看不见它。若将来要两席位都渲染，必须先把 `setSeat`
  改成由真实席位驱动，并给 `LayoutGroup` 分 id（§2.3）。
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
- **动画**：共享元素 `layoutId` 在同一 id 的卡片与页面 header 之间；`AnimatePresence`
  的 enter/exit 已接；rapid open/back 不残留（exit 层由 AnimatePresence 管）；
  `useReducedMotion` 时不跑动画（已接）；home 的 bundle 不重复打包 Motion（build 断言 external）。

## 5. 验收（落地情况，2026-11-27）

- **单测（已存在）**：
  - `packages/dsh-invest/tests/client/invest-pages.spec.ts` —— 注册表/栈
    （register/open/back/closeAll/top/stack/subscribe/registration、未知 kind 抛、
    重复 kind 抛、disposer 幂等、title/sharedId 解析）；
  - `page-stack-view.spec.tsx` / `page-stack-base.spec.tsx` / `page-stack-exit.spec.tsx` /
    `page-stack-motion.spec.tsx` —— 整页覆盖、底页 `inert`、Esc、焦点归还、
    seat 判定、AnimatePresence 进出场、`useReducedMotion`；
  - `view-request.spec.ts` —— 宿主请页面自动展示执行会话时的压栈与去重；
  - `executor-session-page.spec.tsx` / `executor-session-page-view.spec.tsx`、
    `onboarding-page.spec.tsx` —— 两个额外整页；
  - home：`discover/card-page.spec.tsx`、`discover/detail.spec.tsx`、
    `discover/shell.spec.tsx` —— `home-card` 页与卡详情内容；
  - market：`tests/client/instrument-page.spec.tsx` —— `market:instrument` 页。
- **未覆盖（仍是计划）**：core 的 `instrument` 页**没有**窄/宽分支用例（因为没有分支）；
  `actions` 的渲染用例不存在（功能未实现）；两席位共享栈的用例不存在。
- **e2e（已存在）**：`e2e/home/03-page-stack.spec.ts` —— 卡详情整页、`inert`、back、
  退场层消失；`e2e/home/02-discover.spec.ts` 用页面类名断言卡详情内容。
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
| 两席位共享栈、页面只在活动席位（`pages.setSeat`）渲染 | ⚠️ **单例已共享，但页面只在 tab**：`setSeat('tab')` 是硬编码，左栏面板不承载整页 |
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
（**实施记录，不是现状**；其中"窄/宽分流"与"两席位渲染"两项没有做）。
