# 行情页分类 Tab 版式 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `dsh-invest-market` 从单页改造成与 `dsh-invest-home` 同源的 tabbed 版式（header + 粘滞 tablist + 滚动视差 + 指针/触控板翻页手势），tablist 为「全球 / A 股 / 港股 / 美股 / 加密货币 / ETF / 期货 / 黄金 / 可转债 / 全部分类」十项；原单页拆成全球页与 A 股页，其余分类页按当前数据源给出诚实内容或缺口说明，全部分类页做索引。

**Architecture:** 首页那套「根滚动容器 + hero + 粘滞 tab 条 + transform 翻页轨道」是**纯客户端结构**，与首页业务无关；把它复制进 market 并改名为 `dsh-invest-market-*` 命名空间（子插件之间不横向依赖，所以不 import home 包）。数据侧不动：每个分类页自己订阅 dataset，模块仍走既有的 `useDataset` 五态与缓存；壳只额外持有 `tencent:index-quotes` 一条用于页头的市场状态，并把 `nonce`（一键刷新）与 `onDataTime`（页头「更新于」）传给当前分类页。

**Tech Stack:** TypeScript、React 18、Vitest + jsdom、Playwright（真实 DSH e2e）、esbuild。

> **执行状态（2026-11-20）**：Task 1–15 全部落地。十个分类 tab、全球/A 股两页、部分覆盖页
> 与缺口页、全部分类索引、懒挂载/惰性焦点、粘滞/视差/手势与样式不变量都在；
> `pnpm --filter dsh-invest-market run check:all`（用仓库钉住的 pnpm 11）与
> `DSH_E2E_PATH=e2e/market pnpm run e2e:run`（11 passed / 1 skipped）通过。

**Spec:** 用户需求（2026-11-20）+ `docs/market/行情-全球*.jpg`、`docs/market/行情-A 股.jpg`、`docs/market/行情设置*.jpg`；既有契约见 `docs/instrument-detail/plugin-guide.md`、`docs/architecture/06-plugin-contract.md`、上一轮计划 `docs/superpowers/plans/2026-11-20-instrument-detail-data-tabs.md`。

## Global Constraints

- 直接在 `main` 上改；**不开 worktree / 分支**。
- **只 `git add` 本任务自己的文件路径**；工作树里其他 agent 的 WIP 原地不动（`git status` 里不是本计划 File Map 的路径一律不碰）。
- 只跑自己那部分测试：`pnpm --filter dsh-invest-market exec vitest run <file>`；收尾跑 `pnpm --filter dsh-invest-market run check:all` 与 market e2e。
- 子插件不 import home 包；market 运行期**不许** import 核心（只允许 `import type`）——`scripts/build.mjs` 的 `CORE_IMPORT` 会把任何值导入判红。
- 静态 `inject` 保持为空；服务一律动态注入 + 形状再证；注册都在 `ctx.effect` 里；二次挂载去重。
- 顶层样式选择器一律 `.dsh-invest-market-*`；响应式只用**容器查询**；主题令牌必须是宿主声明过的名字并带 fallback。
- 触屏目标 ≥40px；涨红跌绿；`prefers-reduced-motion` 下不播位移。
- 数据态：`loading | ready(cached/stale) | empty | closed | unavailable | error`；**每个状态都有可断言文本**；错误自带重试；空不是错误；缓存命中不先闪骨架。
- 占位分类页是「尚未覆盖」的**说明**，不是 error，也不是永恒转圈。
- 不新增运行时依赖；不声明默认快捷键（`defaults: {}`）。
- 注释中文、只写「为什么」；`styles.ts` 在模板字符串里，**不许出现游离反引号**。
- 页头 + tab 条 + 视差 + 手势的**结构不变量**由 `tests/client/styles.spec.ts` 钉住，调样式时连同断言一起改。

## Review Focus

1. **手势与纵向滚动抢方向**：轴锁 8px、`touch-action: pan-y`、横向滚动子区域让路、端点阻尼 —— 任一失效的表现是「滑动时页面乱跳/翻不动」；Task 2 的用例逐个钉。
2. **切 tab 后第一屏**：必须回到顶部（`scrollTop = 0` 且同步写滚动变量），且新页第一帧从缓存画出来，不先闪骨架 —— Task 12 的用例与 Task 14 的 e2e。
3. **懒挂载的无障碍**：相邻页挂载但 `inert` + `aria-hidden`，焦点与读屏不能落进去；已访问页保留状态但同样 inert —— Task 12 的用例。
4. **占位分类不说假话**：加密货币/ETF/可转债没有数据源时必须说清「缺哪个 provider、装完会出现」，不能画 0、不能报 error —— Task 10 的用例。
5. **详情返回的落点**：标的详情走核心页面栈（上一轮已改），返回后要回到**原来那个分类 tab** 与原滚动位置，不能被重置回全球 —— Task 12/14 的用例。
6. **深色/窄栏**：hero 光晕、粘滞条、涨跌色在深色主题与 390px 下都要可读 —— Task 13 的样式断言 + Task 14 的截图。

---

## 背景与决策

### 现状（上一轮之后）

`dsh-invest-market` 仍是一个长页：`.dsh-invest-market-root`（自己滚动、自己粘页头）里依次是 全球 / A 股指数 / 脉搏 / 排行 / 热点 / 资讯 六个分区；九条 dataset 各自独立。`dsh-invest-home` 已经有成熟的「hero + 粘滞 tab 条 + 翻页轨道」：`components/home-page.tsx`、`components/tab-strip.tsx`（102 行）、`components/pager.tsx`（433 行）、`scroll.ts`（42 行，只写 CSS 变量），配套 e2e 在 `e2e/home/01-home.spec.ts`（拖拽/触控板/粘滞/视差的断言可直接照搬）。

### 参考截图（`docs/market/`）

| 截图 | 采用 | 放弃/推迟与原因 |
|---|---|---|
| 行情-全球 1 | 顶部十个分类 tab（可横滑、当前项下划线）；「全球指数」按 亚太市场 / 欧非中东 / 美洲市场 三组竖排 | 「更多 >」链到不存在的一级页，本轮不做 |
| 行情-全球 2 | 全球分类页的信息层级：指数组 → 外盘异动 → A 股指数 → 全球指数（我们把「A 股指数」留在 A 股页，避免同页两份） | 「异动外盘股票」「股指期货」没有对应 dataset（见覆盖矩阵） |
| 行情-A 股 | A 股页：收盘状态 + 三个指数卡 + 涨跌家数红绿条 + 成交额与较上日增量 | 「大盘/板块/个股」二级 tab 与快捷入口（选股/打新/ETF基金/热榜）依赖不存在的页面或 dataset，推迟到 P2 |
| 行情设置 1/2 | 记录为 P2「行情设置」（模块开关 + 拖动排序），本轮只做分类索引 | 模块显隐/排序协议要在壳里加一层持久化，单独计划 |

### 决策

- **D1：复制，不引用。** 布局 kit 复制进 market（改类名与模块名），不 import `dsh-invest-home`：子插件之间不横向依赖，而且 home 的构建白名单不适用于 market。复制的内容只有纯结构（scroll/pager/tab-strip）+ 它们的单测；将来出现第三个消费者再抽到核心（单独计划）。
- **D2：分类注册表固定十项。** `category-meta`（纯数据：id / 文案 key / 覆盖度 / dataset id / 资产 id）+ `categories.tsx`（配 icon 与页面组件）。本轮不做可注入 tab 席位；等 provider 需要自己加分类时再开插槽。
- **D3：数据覆盖按现有 provider 实话实说。** 只有 全球（`sina:global`）与 A 股（`tencent`+`eastmoney`+`ths`）是完整页；港股/美股/黄金/期货是**部分覆盖**（各自只有一条 `sina:global` 资产）；加密货币/ETF/可转债**无覆盖**，出缺口说明。ETF 的 venue 目录在宿主侧，浏览器半没有列表 dataset，不假装有。
- **D4：默认落在「全球」。** 与 tab 顺序一致；「A 股」是第二项。用户点过之后以用户选择为准。
- **D5：懒挂载沿用首页策略**（已访问 ∪ 相邻），**暂不暂停隐藏页的订阅**：港股/美股/黄金/期货共享 `sina:global` 一条 key（宿主按 key 去重），A 股仍是最多 6 条；订阅规模与今天单页相当，不会因为十个 tab 翻十倍。等某个分类页接上重 dataset 再加 `useDataset(active)` 暂停（P2）。
- **D6：页头只保留本地市场状态。** hero = 「行情」+ A 股交易状态 + 当前分类页的「更新于」+ 刷新。没有搜索（核心没有给子插件搜索面）与消息（属于首页）。
- **D7：重复的 A 股指数不重复画。** `sina:global` 里的 `sse` 只在全球页的「亚太市场」出现，A 股页用 `tencent:index-quotes`（带分时），两页各自一行说明数据来源。
- **D8：详情不变。** 分类页里点卡片仍走上轮实现的 `market:instrument` 页面栈详情；壳在页面栈打开时保持挂载（active tab 与滚动位置都在）。

### 分类与数据覆盖矩阵

| tab | id | 覆盖 | 数据源 | 页面内容 |
|---|---|---|---|---|
| 全球 | `global` | 完整 | `sina:global`、`eastmoney:headlines`、`eastmoney:flash` | 全球指数（亚太/欧非中东/美洲）+ 要闻 + 快讯 |
| A 股 | `a-share` | 完整 | `tencent:index-quotes`、`eastmoney:trends`、`eastmoney:breadth`、`tencent:turnover`、`eastmoney:movers`、`eastmoney:hotspots` | 指数卡（含分时）+ 市场脉搏 + 个股排行 + 板块热点 |
| 港股 | `hk` | 部分 | `sina:global`（恒生） | 恒生指数卡 + 「更多港股需要长桥凭据」 |
| 美股 | `us` | 部分 | `sina:global`（纳斯达克） | 纳斯达克卡 + 「更多美股需要 FMP Key」 |
| 加密货币 | `crypto` | 无 | — | 缺口说明（Binance/CCXT 装好后出现） |
| ETF | `etf` | 无 | — | 缺口说明（场内 ETF 目录在自选/图表里，行情页暂无列表 dataset） |
| 期货 | `futures` | 部分 | `sina:global`（布伦特、纽约金） | 外盘主连两张卡 + 「内盘期货未接」 |
| 黄金 | `gold` | 部分 | `sina:global`（纽约金） | 纽约金主连卡 + 「更多贵金属未接」 |
| 可转债 | `convertible` | 无 | — | 缺口说明 |
| 全部分类 | `all` | — | — | 九类索引（覆盖度徽标）+ 数据源引导 |

## File Map

**新建（market）**

- `src/client/scroll.ts` — 滚动侧：只写 `--market-scroll` / `--market-fade` / `data-scrolled`
- `src/client/components/pager.tsx` — 指针/触控板翻页手势、轴锁、端点阻尼、邻居高度
- `src/client/components/tab-strip.tsx` — 粘滞 tablist（WAI-ARIA tabs、键盘、reveal）
- `src/client/category-meta.ts` — 十项的纯数据（id / 文案 key / 覆盖度 / dataset / assets）
- `src/client/categories.tsx` — 注册表：meta + icon + `component`
- `src/client/components/modules/shared.tsx` — Section/SectionBody/Card/Chip/EmptyState/RetryNotice/Skeleton/EmptyCard/useReportDataTime
- `src/client/components/modules/index-board.tsx` — A 股指数卡（含分时面积图）
- `src/client/components/modules/global-indices.tsx` — 全球指数（按区域分组）
- `src/client/components/modules/breadth.tsx` — 涨跌家数
- `src/client/components/modules/turnover.tsx` — 两市成交额
- `src/client/components/modules/movers.tsx` — 四张个股榜
- `src/client/components/modules/hotspots.tsx` — 两组板块热点
- `src/client/components/modules/news.tsx` — 要闻（导语式）+ 快讯（时间轴）
- `src/client/tabs/global-tab.tsx` — 全球页
- `src/client/tabs/a-share-tab.tsx` — A 股页
- `src/client/tabs/category-tab.tsx` — 港股/美股/黄金/期货（`sina:global` 资产卡 + 缺口说明）
- `src/client/tabs/placeholder-tab.tsx` — 加密货币/ETF/可转债（缺口说明）
- `src/client/tabs/all-categories-tab.tsx` — 全部分类
- `tests/client/scroll.spec.ts`、`pager.spec.tsx`、`tab-strip.spec.tsx`、`categories.spec.ts`
- `tests/client/modules/*.spec.tsx`（含 `shared.spec.tsx`）、`tests/client/tabs/*.spec.tsx`
- `docs/market/13-market-layout.md` — 分类↔dataset 矩阵与版式不变量

**修改（market）**

- `src/client/components/market-surface.tsx` — 从「长页」改成壳（hero + 条 + 轨道 + 懒挂），`MarketSurface` 名字与 props 不变
- `src/client/types.ts` — `OpenInstrumentTarget`、`MarketCategoryId`、`MarketCategory`、`MarketTabProps`
- `src/client/index.tsx` — 只改 import 与空态动作接线（props 不变）
- `src/client/i18nZh.ts` / `i18nEn.ts` — 十个分类、区域名、页面文案、缺口说明
- `src/client/styles.ts` — hero/stick/tab/pager/panel/分类索引 + 现有分区样式
- `tests/client/market-surface.spec.tsx` — 改写成壳的测试
- `tests/client/styles.spec.ts` — 增加粘滞/视差/`pan-y`/flex/减少动效断言
- `tests/client/apply.spec.tsx` — 导航页组件仍返回 `MarketSurface`（props 不变，只改断言里的页面文本）
- `e2e/market/01-market.spec.ts`、`e2e/market/helpers.ts`、`e2e/market/README.md`
- `README.md`、`CHANGELOG.md`

**不改**：provider 包、核心包、`pnpm-lock.yaml`、workbench 组合包。

---

## Task 1: 滚动视差层 `scroll.ts`

**Files:**
- Create: `packages/dsh-invest-market/src/client/scroll.ts`
- Test: `packages/dsh-invest-market/tests/client/scroll.spec.ts`

**Interfaces:**
- Produces: `CONTENT_PARALLAX = 0.35`、`GLOW_PARALLAX = 0.18`、`FADE_DISTANCE = 64`、`applyScroll(node: HTMLElement, top: number): void`、`scrollTopOf(node: HTMLElement): number`。

- [ ] **Step 1: 写失败用例**（照 `packages/dsh-invest-home/tests/client/scroll.spec.ts` 改）

```ts
it('写入滚动距离、淡出进度与 data-scrolled', () => {
  const node = document.createElement('div');
  applyScroll(node, 32);
  expect(node.style.getPropertyValue('--market-scroll')).toBe('32px');
  expect(node.style.getPropertyValue('--market-fade')).toBe('0.500');
  expect(node.dataset['scrolled']).toBe('true');
});
it('负数与 NaN 归零；顶部的 fade 是 0', /* ... */);
it('scrollTopOf 对 NaN 返回 0', /* ... */);
```

- [ ] **Step 2: 跑测试确认失败** `pnpm --filter dsh-invest-market exec vitest run tests/client/scroll.spec.ts`
- [ ] **Step 3: 实现**（复制 home 的 `scroll.ts`，变量名改 `--market-*`，文件头注明「与首页同源，复制而来；第三个消费者出现时再抽走」）
- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交** `git add packages/dsh-invest-market/src/client/scroll.ts packages/dsh-invest-market/tests/client/scroll.spec.ts && git commit -m "feat(market): add scroll parallax primitives"`

## Task 2: 翻页手势 `pager.tsx`

**Files:**
- Create: `packages/dsh-invest-market/src/client/components/pager.tsx`
- Test: `packages/dsh-invest-market/tests/client/pager.spec.tsx`

**Interfaces:**
- Produces: `decideSwipe(dx: number, width: number, velocity: number): -1 | 0 | 1`、`decideWheel(accX: number, deltaX: number, deltaY: number): -1 | 0 | 1`、`wheelPixels(delta: number, deltaMode: number): number`、`tallerOf(a: number, b: number): number`、`WHEEL_SHIFT_PX = 48`、`WHEEL_GESTURE_GAP_MS = 250`、`Pager({ index, count, onShift, children })`。
- Consumes: 无（纯浏览器手势层，不认 dataset）。

- [ ] **Step 1: 把 home 的 `tests/client/pager.spec.tsx`（358 行）复制过来，改类名与 import 路径**；先跑一遍确认全红（模块不存在）。
- [ ] **Step 2: 实现**（复制 home 的 `pager.tsx`，类名改 `.dsh-invest-market-pager*`，`data-dragging`/`data-instant` 保留）。注释里 iOS 浏览器级返回手势那条警告保留。
- [ ] **Step 3: 跑全部 pager 用例确认通过**（阈值、甩动、慢拖、量不到宽度、纵向手势、端点阻尼、邻居高度、触控板累积、空白处横滑、横向滚动子区域让路、纵向漂移、`deltaMode`、跨页不播位移、一次手势只翻一页、轴锁补偿、拖动中不读布局/无过渡、邻居拖中长高）。
- [ ] **Step 4: 提交** `git add ... && git commit -m "feat(market): add swipe pager"`

## Task 3: 分类注册表与文案

**Files:**
- Create: `packages/dsh-invest-market/src/client/category-meta.ts`
- Modify: `src/client/types.ts`（加 `MarketCategoryId` / `MarketCategory` / `MarketTabProps` / `OpenInstrumentTarget` 类型）
- Modify: `src/client/i18nZh.ts`、`src/client/i18nEn.ts`
- Test: `packages/dsh-invest-market/tests/client/categories.spec.ts`、现有 `tests/client/i18n.spec.ts` 自动覆盖奇偶性

**Interfaces:**
- Produces: `MARKET_CATEGORY_IDS`（顺序常量）、`CATEGORY_META: readonly CategoryMeta[]`、`DEFAULT_CATEGORY_ID = 'global'`，以及 `src/client/types.ts` 里的下列类型（后续所有任务只消费这一份定义）。

```ts
export type MarketCategoryId = 'global' | 'a-share' | 'hk' | 'us' | 'crypto' | 'etf' | 'futures' | 'gold' | 'convertible' | 'all';
export type CategoryCoverage = 'full' | 'partial' | 'none';
export interface CategoryMeta {
  readonly id: MarketCategoryId;
  readonly titleKey: DictKey;
  readonly summaryKey: DictKey;
  readonly providerKey?: DictKey;      // partial / none 时必有
  readonly coverage: CategoryCoverage;
  readonly datasets: readonly string[]; // 该页实际订阅的 dataset id；空 = 不订阅
  readonly assets?: readonly GlobalAssetId[]; // sina:global 里属于这一类的资产
}
export interface MarketCategory extends CategoryMeta {
  readonly icon: (size: number) => ReactNode;
  readonly component: (props: MarketTabProps) => ReactNode;
}
export interface MarketTabProps {
  readonly data: InvestDataApi;
  readonly localeSource: LocaleSource;
  readonly cache: DatasetCache;
  readonly nonce: number;
  readonly active: boolean;
  readonly activeId: MarketCategoryId;
  readonly categories: readonly MarketCategory[];
  readonly selectTab: (id: MarketCategoryId) => void;
  readonly onDataTime?: (asOf: number | undefined) => void;
  readonly onOpenInstrument?: (target: OpenInstrumentTarget) => void;
  readonly onRestartGuide?: () => void;
  readonly now?: () => number;
}
```

- [ ] **Step 1: 写失败用例**

```ts
it('十项、顺序固定：全球/A 股/港股/美股/加密货币/ETF/期货/黄金/可转债/全部分类', /* 断言 ids 数组 */);
it('每项的文案 key 在中文与英文字典里都存在', /* 遍历 DICT_ZH/DICT_EN */);
it('覆盖度与数据源自洽：none 没有任何 dataset，且有 providerKey', /* ... */);
it('全球与 A 股覆盖完整；港股/美股/黄金/期货部分；加密货币/ETF/可转债无', /* ... */);
```

- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 写 `types.ts` 的类型、`category-meta.ts` 与两份字典**。新增文案 key：`category.<id>`、`category.<id>.summary`、`category.<id>.provider`（部分/无覆盖）、`tabs.label`、`region.asiaPacific`、`region.europe`、`region.americas`；除已经没有任何消费者的旧 key，不删现有文案。
- [ ] **Step 4: 跑测试确认通过**（`categories.spec.ts` + `i18n.spec.ts`）
- [ ] **Step 5: 提交** `commit -m "feat(market): register market categories"`

## Task 4: 粘滞 tab 条 `tab-strip.tsx`

**Files:**
- Create: `packages/dsh-invest-market/src/client/components/tab-strip.tsx`
- Test: `packages/dsh-invest-market/tests/client/tab-strip.spec.tsx`

**Interfaces:**
- Produces: `MarketTabStrip(props: { categories: readonly MarketCategory[]; activeId: MarketCategoryId; onSelect: (id: MarketCategoryId) => void; label: string; titleOf: (c: MarketCategory) => string; idOf: (index: number) => string; panelIdOf: (index: number) => string }): ReactElement`
- Consumes: Task 3 的 `MarketCategory` / `MarketCategoryId` 类型（`src/client/types.ts`）。

- [ ] **Step 1: 写失败用例**

```tsx
it('role=tablist，十项按注册顺序，只有当前项 aria-selected', /* 断言 role、name、count、controls */);
it('键盘：ArrowRight/ArrowLeft 循环、Home/End 到端点，并调用 onSelect', /* fireEvent.keyDown */);
it('roving tabindex：只有选中项可 Tab 到', /* tabIndex 0/-1 */);
it('点击标签调用 onSelect(id)', /* click */);
```

- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**（复制 home 的 `tab-strip.tsx`：键盘、`reveal`、roving tabindex；`useEffect` 里切页后 `scrollIntoView({ block: 'nearest', inline: 'nearest' })`）
- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交** `commit -m "feat(market): add sticky category tab strip"`

## Task 5: 抽出共享模块外壳与资讯

**Files:**
- Create: `src/client/components/modules/shared.tsx`、`src/client/components/modules/news.tsx`
- Modify: `src/client/components/market-surface.tsx`（改成 import，单页顺序不变）
- Test: 现有 `tests/client/market-surface.spec.tsx` 保持全绿；新增 `tests/client/modules/news.spec.tsx`

**Interfaces:**
- Produces（shared）：`Section({ kind, title, chips, retry, children })`、`SectionBody({ state, t, closed, skeleton, children })`、`Card({ title, module, tone, className, chips, retry, t, children })`、`Chip({ spec })`、`dataChip(t, state, locale)`、`maybeChip(spec)`、`RetryNotice({ t, retry })`、`SkeletonRows({ rows })`、`EmptyState({ t, closed })`、`EmptyCard({ title, body, action? })`、`useReportDataTime(states, report?)`、`toneClass(tone)`、`errorText(t, code, message)`、`listOf(value)`。
- Produces（news）：`NewsList({ value, t, closed, variant: 'lead' | 'wire' })`。

- [ ] **Step 1: 先把现有 `market-surface.tsx` 里对应代码原样搬进 `shared.tsx` / `news.tsx`**（不行为变化），`market-surface.tsx` 改成 import；`NewsList` 的四个用例从 `market-surface.spec.tsx` 搬到 `modules/news.spec.tsx`。
- [ ] **Step 2: 跑现有测试 + 新测试确认全绿**
- [ ] **Step 3: 给 `shared.tsx` 补 `useReportDataTime` 的用例**（`tests/client/modules/shared.spec.tsx`）：`max(asOf)` 变化才回调、空数组回调 `undefined`、回调身份变化不重复触发。
- [ ] **Step 4: 提交** `commit -m "refactor(market): extract shared module frame and news"`

## Task 6: 抽出指数卡与脉搏

**Files:**
- Create: `src/client/components/modules/index-board.tsx`（`IndexTile`、`IndexBoard`）、`modules/breadth.tsx`（`BreadthBody`）、`modules/turnover.tsx`（`TurnoverBody`）
- Modify: `src/client/components/market-surface.tsx`
- Test: `tests/client/modules/index-board.spec.tsx`、`modules/breadth.spec.tsx`、`modules/turnover.spec.tsx`

**Interfaces:**
- Produces: `IndexBoard({ quotes, unavailable, trends, trendsLoading, t, locale, onOpen? })`；`BreadthBody({ value, t, locale, closed })`；`TurnoverBody({ value, t, locale, closed })`。

- [ ] **Step 1: 原样搬代码 + 搬用例**（成交额 4 个用例、指数卡 3 个用例从 `market-surface.spec.tsx` 移出）
- [ ] **Step 2: 跑测试确认全绿**
- [ ] **Step 3: 提交** `commit -m "refactor(market): extract index board and pulse modules"`

## Task 7: 抽出排行与热点

**Files:**
- Create: `src/client/components/modules/movers.tsx`、`modules/hotspots.tsx`
- Modify: `src/client/components/market-surface.tsx`
- Test: `tests/client/modules/movers.spec.tsx`、`modules/hotspots.spec.tsx`

- [ ] **Step 1: 原样搬代码 + 搬用例**（资金方向色、热度带、点击打开标的、空/不可用）
- [ ] **Step 2: 跑测试确认全绿**
- [ ] **Step 3: 提交** `commit -m "refactor(market): extract movers and hotspots modules"`

## Task 8: 全球页（含区域分组）

**Files:**
- Create: `src/client/components/modules/global-indices.tsx`、`src/client/tabs/global-tab.tsx`
- Test: `tests/client/tabs/global-tab.spec.tsx`

**Interfaces:**
- Produces: `GlobalIndices({ value, t, locale, now, onOpenInstrument? })`（渲染 亚太 / 欧非中东 / 美洲 三组；每格：名字、价格、涨跌药丸、休市或不可用小字）；`GlobalTab(props: MarketTabProps)`。
- Consumes: `sina:global`、`eastmoney:headlines`、`eastmoney:flash`、shared 的 Section/SectionBody/EmptyCard、`NewsList`。

- [ ] **Step 1: 写失败用例**：三组标题与资产落位（`sse/hangSeng/kospi/nikkei` 在亚太；`brent` 在欧洲；`nasdaq/newYorkGold` 在美洲）、休市标记（`marketTime` 不是当地今天）、点击格调用 `onOpenInstrument` 且 `template: 'market:quote'`（`sse` 是 `index`）、要闻/快讯两卡、全部空时出 `EmptyCard` 且带引导按钮。
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现两组件**（区域网格宽档三列、窄档单列；组标题 12px；`useReportDataTime([global, headlines, flash])`）
- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交** `commit -m "feat(market): add global category page"`

## Task 9: A 股页

**Files:**
- Create: `src/client/tabs/a-share-tab.tsx`
- Test: `tests/client/tabs/a-share-tab.spec.tsx`

**Interfaces:**
- Produces: `AShareTab(props: MarketTabProps)`，四个 Section：`indices`（`IndexBoard`）、`pulse`（`BreadthBody` + `TurnoverBody`）、`movers`、`hotspots`；休市说明只出现一次（页内顶部 `phase-note`）。
- Consumes: 六个 dataset（见矩阵）。

- [ ] **Step 1: 写失败用例**：四个 `section[data-section]` 顺序；分时失败只少曲线不坏报价；休市时 `state.closed` 与 `closedHint` 各出现一次；指数区重试只重订阅 `tencent:index-quotes`；`onDataTime` 报告最新 `asOf`。
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交** `commit -m "feat(market): add A-share category page"`

## Task 10: 部分覆盖页与缺口页

**Files:**
- Create: `src/client/tabs/category-tab.tsx`、`src/client/tabs/placeholder-tab.tsx`
- Test: `tests/client/tabs/category-tab.spec.tsx`、`tests/client/tabs/placeholder-tab.spec.tsx`

**Interfaces:**
- Produces: `CategoryTab(props: MarketTabProps)`（从 `props.activeId` 找 meta 的 `assets`，渲染 1–2 张资产卡 + `providerKey` 说明）；`PlaceholderTab(props: MarketTabProps)`（标题 + 一句「当前没有数据源」+ `providerKey` 说需要哪类 provider + 「让引导检查数据源」按钮，调用 `onRestartGuide`）。

- [ ] **Step 1: 写失败用例**：港股页只有恒生且带缺口说明；期货页有布伦特与纽约金两张卡；黄金页只有纽约金；`sina:global` 缺该资产时显示「暂不可用」而不是 0；占位页**不订阅任何 dataset**（用替身 data 断言 `subscribe` 调用 0 次）、有可断言文案、点按钮触发 `onRestartGuide`。
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交** `commit -m "feat(market): add partial and placeholder category pages"`

## Task 11: 全部分类页

**Files:**
- Create: `src/client/tabs/all-categories-tab.tsx`
- Test: `tests/client/tabs/all-categories-tab.spec.tsx`

**Interfaces:**
- Produces: `AllCategoriesTab(props: MarketTabProps)`：九行（不含自己），每行 icon + 名称 + 一句摘要 + 覆盖度徽标（完整/部分/暂无）；点行调用 `props.selectTab(id)`；底部「数据源」说明 + 引导按钮。

- [ ] **Step 1: 写失败用例**：九行顺序、徽标文案三态、点行 `selectTab('a-share')`、不含 `all` 自身、`onRestartGuide` 按钮。
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 跑测试确认通过**
- [ ] **Step 5: 提交** `commit -m "feat(market): add all-categories index page"`

## Task 12: 壳（hero + tablist + pager + 懒挂 + 刷新 + 数据时间）

**Files:**
- Modify: `src/client/components/market-surface.tsx`（重写成壳）
- Modify: `src/client/types.ts`（`MarketSurfaceProps` 不变，只补类型引用）
- Modify: `src/client/index.tsx`（import 路径）
- Test: 重写 `tests/client/market-surface.spec.tsx`（壳）；`tests/client/tabs/*.spec.tsx` 保持绿

**Interfaces:**
- Produces: `MarketSurface(props: MarketSurfaceProps)` → `main.dsh-invest-market-root data-testid="market-root" data-scrolled="false"`，内部依次 `hero`（`.dsh-invest-market-hero` + `-inner`，含 `.dsh-invest-market-title`、`.dsh-invest-market-status`、`button[aria-label=<page.refresh>]`、`.dsh-invest-market-updated`）、`MarketTabStrip`、`Pager`；每个面板 `role="tabpanel"` + `aria-labelledby` + `aria-hidden` + `inert`（非当前页）+ `.dsh-invest-market-panel`；挂载策略 `Math.abs(i-active) <= 1 || visited.has(id)`。
- Produces：壳的 `selectTab(id)`（写 `activeId`、`root.scrollTop=0`、`applyScroll`）、`shift(-1|1)`（Pager 的 `onShift`）、`refresh()`（`nonce+1`）、`dataTimes: Record<id, number|undefined>`（页头「更新于」取当前页）、`useDataset('tencent:index-quotes')` 取市场状态。

- [ ] **Step 1: 写失败用例**（新 `market-surface.spec.tsx`）
  - 十个 `role="tab"`，默认 `aria-selected` 在「全球」；点「A 股」后该面板 `aria-hidden` 去掉，全球面板 `inert`。
  - 键盘 ArrowRight 从全球切到 A 股（复用 Task 4 的条）。
  - 拖拽手势：在 `.dsh-invest-market-pager-viewport` 上 `pointerdown/move/up`（宽度够大）→ 切到下一项。
  - 触控板：`wheel(120,0)` 一次只切一页；接着立刻再来一次不切（惯性尾巴）。
  - 切页后 `scrollTop === 0`，且 `--market-scroll` 归零。
  - 懒挂载：只挂当前与相邻；访问过 A 股后切到 ETF，A 股仍挂载（状态保留）。
  - 刷新：当前页的 `subscribe` 计数 +N（替身 data）。
  - 页头「更新于」跟随当前页 `onDataTime`；无数据时显示「等待数据」。
  - 全空时该页出 `EmptyCard`，点按钮触发 `onRestartGuide`。
  - 详情回调透传：A 股点指数卡调用 `onOpenInstrument`。
- [ ] **Step 2: 跑测试确认失败**
- [ ] **Step 3: 实现壳**（hero 用 `--market-scroll`/`--market-fade` 标记；滚动处理器 `applyScroll`；`useLayoutEffect` 首帧同步一次；`resetScroll`）
- [ ] **Step 4: 跑壳测试 + 全部 tab 测试 + `apply.spec.tsx` 确认通过**
- [ ] **Step 5: 提交** `commit -m "feat(market): mount category tabs in the home-style shell"`

## Task 13: 样式（hero / 粘滞条 / 轨道 / 面板 / 分类索引）

**Files:**
- Modify: `src/client/styles.ts`
- Test: `tests/client/styles.spec.ts`（加断言）

**Interfaces:**
- Produces 的 CSS 不变量（测试逐条断言）：
  - `.dsh-invest-market-root`：`display: flex`、`flex-direction: column`、`height: 100%`、`overflow-y: auto`、`container-type: inline-size`
  - `.dsh-invest-market-hero` / `-stick`：`flex: none`
  - `.dsh-invest-market-stick`：`position: sticky`、`top: 0`
  - `.dsh-invest-market-hero::before` 用 `var(--market-scroll, 0px) * 0.18`，`-hero-inner` 用 `* 0.35`；两者 `opacity: calc(1 - var(--market-fade, 0))`
  - `.dsh-invest-market-pager-viewport`：`flex: 1 0 auto`、`touch-action: pan-y`
  - `.dsh-invest-market-pager`：`touch-action: pan-y`，无 `overflow-x: auto`
  - `.dsh-invest-market-panel`：`box-sizing: border-box`、`flex: 0 0 100%`、`padding: 10px 14px 18px`、`display: flex; flex-direction: column; gap: 18px`
  - `data-scrolled='true'` 时粘滞条有下边线与阴影
  - `prefers-reduced-motion: reduce` 时 pager 与 viewport 没有 transition
  - 十个 tab 在窄容器横滑（`flex: none` + `overflow-x: auto`），`@container (min-width: 900px)` 时才均分
  - 区域网格：宽档三列、`@container (max-width: 620px)` 单列
  - 分类索引行：icon + 文案 + 徽标，触屏行高 ≥44px
- [ ] **Step 1: 改 `styles.spec.ts` 加断言（先红）**
- [ ] **Step 2: 写 CSS**（hero 光晕用 `color-mix` 的 `--market-accent`；沿用现有令牌；标签页移除旧 root padding，改到 panel）
- [ ] **Step 3: 跑 `styles.spec.ts` 确认通过**
- [ ] **Step 4: 跑 `pnpm --filter dsh-invest-market exec vitest run` 全量（本包）**
- [ ] **Step 5: 提交** `commit -m "feat(market): style the tabbed market layout"`

## Task 14: e2e 重写

**Files:**
- Modify: `e2e/market/01-market.spec.ts`、`e2e/market/helpers.ts`、`e2e/market/README.md`

**Interfaces:**
- Produces（helpers）：`openMarket(page)`（打开行情页、返回根节点）、`marketTabs(page)`、`openMarketTab(page, /全球|Global/)`（点 tab、等 `aria-selected` 与面板可见）。

- [ ] **Step 1: 写故事**（沿用 `test.describe('US-17 …')` 编号风格，全部用真实行情，不绑具体数字）
  1. **US-17 布局**：十个 tab 文案齐全；默认全球；全球页三组标题 + 至少一条 `sina:global` 报价；`data-scrolled=false`；截图。
  2. **US-17b A 股**：点 A 股 → 四个分区、指数价有数字、无 loading；滚到排行/热点各截一张。
  3. **US-17c 手势**：拖拽翻页到下一项；触控板横滑再翻一页；键盘 Home 回全球；每次断言 `aria-selected`。
  4. **US-17d 粘滞与视差**：滚动 ≥360px 后量 stick 顶边距根顶 ≤1px、`data-scrolled=true`、hero-inner 的 `transform !== 'none'` 且 `opacity < 0.2`；截图。
  5. **US-17e 分类页**：港股有恒生、期货有两张外盘卡、黄金有纽约金；加密货币/ETF/可转债是缺口说明（含 provider 名字），不是 error。
  6. **US-17f 全部分类**：九行 + 徽标；点「A 股」切过去。
  7. **US-17g 详情**：A 股点指数卡 → `.dsh-invest-page-stack` 可见、`.dsh-invest-instrument-overlay` 计数 0；返回后仍在 A 股（`aria-selected`）且滚动位置未丢。
  8. **US-17h 深色主题**：`emulateMedia({ colorScheme: 'dark' })` 后全球页与 A 股页各一张截图。
  9. **US-17i 窄栏**：720px 与 390px 下 tab 条可横滑、面板单列、刷新按钮在视口内。
- [ ] **Step 2: 跑 `DSH_E2E_PATH=e2e/market pnpm run e2e:run`，打开每张截图逐一检查**（不只看断言通过）
- [ ] **Step 3: 提交** `commit -m "test(e2e): cover the tabbed market layout"`

## Task 15: 文档与收尾

**Files:**
- Create: `docs/market/13-market-layout.md`
- Modify: `packages/dsh-invest-market/README.md`、`CHANGELOG.md`

- [ ] **Step 1: 写 `docs/market/13-market-layout.md`**：分类↔dataset 矩阵、覆盖度的含义、布局不变量（粘滞/视差/手势/懒挂/`data-section` 钩子）、P2 列表（A 股二级 tab、资金/涨停/北向模块、行情设置、`useDataset(active)`）。
- [ ] **Step 2: README 改「版式」与「点击与详情」**；CHANGELOG 加一条。
- [ ] **Step 3: `pnpm --filter dsh-invest-market run check:all`**（`verify:plugin` 若因本机 pnpm 8 不支持 `pack --dry-run --json` 失败，用仓库钉住的 pnpm 11 复跑同一条命令确认是环境问题）。
- [ ] **Step 4: 提交** `commit -m "docs(market): document the tabbed market layout"`

---

## 自检

**Spec 覆盖**：用户要求的四项（复刻布局 / 十项 tablist / 原页拆分 / 参考截图）分别落在 Task 1–3、4、8–12、14；截图的「更多」「异动外盘」「股指期货」「大盘/板块/个股」「行情设置」都在矩阵或 P2 里明确写出不做的理由，没有被悄悄忽略。

**类型一致性**：`MarketCategoryId`/`MarketCategory`/`MarketTabProps` 只在 Task 4 定义一次；`Section`/`SectionBody` 在 Task 5 定义，Task 8–11 只消费；壳（Task 12）是唯一调用 `MARKET_CATEGORIES` 与 `Pager` 的地方。`market:instrument` 详情页（上一轮）不动。

**P2（本轮不做，写进 `13-market-layout.md`）**：A 股二级 tab（大盘/板块/个股）、资金流向/涨停池/北向模块、行情设置（模块开关 + 拖动排序）、`useDataset(active)` 隐藏页暂停、分类页接入 FMP/长桥、provider 自注册分类。
