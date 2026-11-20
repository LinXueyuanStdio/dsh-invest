# 10 · 浏览器半

只有「要在界面里加东西」才需要它。纯数据源的图表是**自动发现**的：客户端读 `/sources`，
按 venue 建设 provider，调用 `/router/history`（[`04`](./04-bars.md)）—— 一行客户端代码都不用写。

## 1 · 注入纪律（先读这段，它能省掉整类 bug）

```ts
export const inject = ['slots'];                 // 静态：只有外壳核心

export function apply(ctx: ClientCtx): void {
  // 其它服务一律动态注入 + 形状再证
  ctx.inject(['invest'], (injected) => {
    const invest = injected.get('invest') as InvestWorkbenchServiceLike;
    if (!invest.features.includes('nav')) return;          // 旧宿主少一个功能
    return ctx.effect(() => invest.nav.register(myPage), 'acme:page');
  });
}
```

| 规则 | 为什么 |
|---|---|
| 静态 `inject` **只有** `['slots']` | cordis 的静态 inject 是「必须等到位」，其它服务缺席会挡住整条启动链（整个 Web UI 起不来） |
| 动态 `ctx.inject([...], cb)` + 再证形状 | 服务晚到也能接上；证不过就当没有这个能力 |
| 每个注册都在 `ctx.effect` 里 | 否则二次挂载 `already registered` |
| `entrySeated()` 去重 | runner 每次挂载都换 shadowing priority，注册表自带的同 id 去重**跨挂载永不触发** |
| 不 value-import 核心 / Vela | 两份核心 = 两份注册表（构建期有纯度门与自检拦） |

`entrySeated` 读**原始账本**（`slots.entries(name)`），`id` 或 `key` 命中都算。
真实调用点在 `packages/dsh-invest/src/client/index.ts:143,420,448,531,641,651`。

## 2 · 工作台三件套

契约：`packages/dsh-invest/src/client/invest/types.ts:202-236`。

| 注册 | 何时用 | 你要给什么 |
|---|---|---|
| `registerDataView` | **默认选它** | `request(state): DataRequest` + `component(props)` —— 取数、缓存、单飞、三态、重试都由核心负责 |
| `registerWidget` | 不取数、或自己管数据的块 | `component(props)`，`props` 里有 `visible` |
| `registerWindowType` | 一种可以多开的窗口 | `component` + 可选 `singleton`/`geometry`/`caps`/`instrumentAware` |

`DataViewProps`（`client/invest/types.ts:186-199`）的三态是 **`loading | ready | unavailable`**，
外加 `error` / `retry()` / `refresh()` / `stale`。**用 DataView 就别自己再写一套 loading** ——
自己实现三态的结局一定是有个人漏了某一支，而漏掉的那一支会变成「永恒转圈」。

描述符公共字段（`client/invest/types.ts:47-66`）：`id`（**必须** `<插件短名>:<局部 id>`）、`title`（写成 thunk
才会跟随语言）、`description`、`icon`、`scope`、`requires`（能力不满足则注册被拒，
是 `features` 之外的第二道闸）。

`visible === false` 时**必须**暂停轮询/动画/定时器。两处来源不同：`registerWidget` 的 props 里有 `visible`
（`client/invest/types.ts:160`）；`registerDataView` 的 props **没有**它（`:184-198`），窗口的可见性在
`getSnapshot()` 的窗口条目上（`:109`）。要停轮询就用 Widget，或自己订阅 snapshot。

## 3 · 图表 14 个接缝

契约：`packages/dsh-invest/src/shared/chart-contributions/types.ts:313-328`；
实现：`packages/dsh-invest/src/client/chart/contributions/registry.ts:88-108`。

| 方法 | 交什么 | 生效时机 / 坑 |
|---|---|---|
| `panel` | `mount(container, PanelApi)` 返回清理函数 | 立即。有 `fill` 字段（面板自己管滚动） |
| `action` | 顶栏 / 右键菜单项，`run(api)`，可选 `when` | 立即 |
| `icon` | `{ id, svg }` | 只是把一段 SVG 注册进 Vela 的图标表，**不可点击** |
| `rank` | `(symbol) => number \| undefined` | 打开选择器时；**纯函数**，不联网 |
| `state` | `global` / `cell` 两段 `serialize`/`restore` | 下一次写盘/载入。没有版本字段，你自己给 payload 版本 |
| `chartType` | 价格样式（`barTransform`/`settings`/`dataEngine`） | 下次打开样式选择器 |
| `nativeIndicator` | `inputsSchema` + `create` | 下次打开指标选择器 |
| `layer` | 纯绘制，**没有 api** | 下一张图 |
| `layout` | 布局定义 | 立即 |
| `legendAction` | `run(api, indicator)` —— **拿得到 api** | 立即 |
| `legendCallout` | `callout(indicator)` —— 纯数据 | 立即 |
| `defaultEngine` | 某语言的默认脚本引擎 | 下一次建图 |
| `attachment` | `mount(api)` 返回清理 | 立即 |
| `keybinding` | `{ keys, when? }` | 立即。**`keys` 的唯一性没人检查** |

三个**只在代码里**的约束（踩了会白画）：

- `panel` 的 `icon` 是**必填**，而且它被当作 **Vela 的图标 id** 用（`shared/chart-contributions/types.ts:181-182`；
  `client/chart/contributions/adapters/panels.ts:58`）。所以要么用内置图标名，要么先
  `chart.icon` 注册一个再引它的 id。
- `mount(container: HTMLElement, api)` 拿到的是**裸 DOM 容器**，核心不提供 React 渲染器；
  核心自己的面板就是手写 DOM（`client/chart/extensions.ts:990-999`）。要用 React 就得自己
  `createRoot`，并把 `react`/`react-dom` 加进 peer 与构建的 external。
- **面板拿不到 dataset**：`PanelApi`/`ChartApi` 只有 `market` / `marks`（`shared/chart-contributions/types.ts:91-118`），
  没有 `invest.data`。要展示 dataset，就在 `apply` 时把 `ctx.invest`（或 `data` 面）闭包进
  `mount`，或者干脆用工作台的 `registerDataView`（那里核心负责取数）。

规则：

- **id 必须 `<plugin>:<local>`**；核心派生 DOM id（`:` → `--`）。重复 id 抛错。
- 回调拿到的是**核心的** `ChartApi`/`PanelApi`/`EngineApi` —— 没有 `chart`、没有裸 `fetch`；
  行情只经 `api.market`。
- **失败只让一条缺席**：`when` 抛错按 `false`；`run`/`mount`/`serialize` 抛错只 `warn`。
- **`api.marks` 不是第 15 个注册方法**：它是每次挂载拿到的实例能力，换标的/周期时被**清空**
  并由 `api.onMarketChange` 通知。标记不持久化。
- 晚注册：注册表变化后核心调 `workspace.refreshActions()`，动作/面板/附件/图例立即生效；
  渲染层只对**之后**挂载的 renderer 生效。

## 4 · `charts`（浏览器直连 provider）

```ts
invest.charts.register({ id: 'acme', timeframes: { '1d': 'D' } });
```

⚠️ 现实是：**`create` 字段没有消费者**，只有 `timeframes` 真在起作用；而且
`ChartProviderRegistry` / `ClientChartProvider` **没有从任何公开入口导出**
（`packages/dsh-invest/src/client/chart/provider-registry.ts:16-42`，不在 `src/index.ts`
也不在 `src/client/service.ts`），所以真实插件是**自己重声明一份局部类型**
（`integrations/dsh-invest-provider-longbridge/src/client/index.ts:37-46`）。

**判据**：能在 host 侧取数就别用这个面；只有「数据只在浏览器里」或「要覆盖周期表」才用。

## 5 · watchlist（自选页）

`packages/dsh-invest/src/client/invest/watchlist.ts:141-167`：

| 方法 | 注册什么 |
|---|---|
| `registerColumn` | 表格列（`width` 与 `cell` 会被校验） |
| `registerRowAction` | 行/右键动作，`run` 拿到 `WatchlistApi` |
| `registerDetailTab` | 详情页 tab —— ⚠️ 会**桥接**进核心详情页，且桥接对象是**合成数据**（`client/invest/watchlist.ts:313-327`） |
| `registerPanelView` | 富面板（挂进 Vela 侧栏）；`panelView()` 取最后注册的那个 |
| `on` / `emit` | 事件总线：`select`/`add`/`remove`/`move`/`import` |

`watchlist.features` 是**另一张**能力表（`WATCHLIST_FEATURES`），与 `INVEST_FEATURES` 不通用。

**数据不要另起一份**：自选报价走核心的 `dsh-invest:feed`（同一份 settings/缓存/限速），
或 host 半 `investWatchlists.registerQuoteSource`（[`00-map.md`](./00-map.md) §3）。

## 6 · nav（一级页面）

```ts
invest.nav.register({
  id: 'acme',                                     // id 就是路径
  order: 40,
  title: () => t('acme.title'),                   // thunk 才跟随语言
  description: () => t('acme.desc'),
  icon: (size, selected) => <MyIcon size={size} selected={selected} />,
  component: (props) => <MyPage {...props} />,
});
```

`InvestNavEntry`：`packages/dsh-invest/src/client/invest/nav.ts:57-70`；`list()` 按 `order` 稳定排序。
`nav.show(id)` 可用代码切页（没有宿主时返回 false）。

这是**一级导航**（换整个页面）。「在投资面板里打开一整页、带返回键」是另一条路 ——
页面栈，见 §10。

## 7 · instrumentDetail（详情页）

- `templates.register`：换详情页的**布局模板**（`client/instrument/types.ts:338-354,400-406`）。
- `slots.register*`：八个插槽 —— `Tab` `TabFilter` `Header` `HeaderAction` `Fact` `Chart`
  `ChartOverlay` `ChartToolbar`（`client/instrument/types.ts:421-432`）。
- `open/close/create/focused/global`：全局实例 + 给别处开独立实例。

这是「在别人已经画好的详情页里加一块」的唯一正路 —— 不要自己再造一个详情面板。

## 8 · 其它两个小面

- `providerConfigPanels.register({ id, component })`：自定义配置面板，props 与通用表单同一份视图
  （[`08`](./08-config-credentials.md)）。
- `data.subscribe(...)`：dataset 的推送面（[`07`](./07-dataset.md)）。**没有 `read`** ——
  读是宿主的事。
- `onboarding.request()`：请求重开首次引导。

## 9 · 界面纪律（与核心同一套，不因为你是插件就放宽）

| 主题 | 规则 | 出处 |
|---|---|---|
| 样式命名 | 每个顶层选择器以 `.dsh-invest-*` 开头（扁平命名空间）；裸元素或与宿主撞名会污染整个 DSH | `AGENTS.md`「样式」 |
| 主题令牌 | 只用宿主**声明过**的名字，并且都带 fallback | 同上 |
| 响应式 | 一律**容器查询**，不用视口 media query（面板宽度随侧栏变，视口不动） | 同上 |
| 全屏层 | `container-type` 元素会成为 `position: fixed` 后代的包含块 → 覆盖层要 portal 到 `body` | 同上 |
| 数据态 | 三态 + 可重试 + 每个状态都有**可断言的文本**（转圈和空白在测试里长得一样） | `AGENTS.md`「数据态约定」 |
| 快捷键 | **不声明默认键位**（`defaults: {}`）：宿主默认值重叠时直接抛错，会炸掉整页启动 | `AGENTS.md`「快捷键」 |

## 10 · 页面栈（`ctx.invest.pages`）

「在投资面板里打开一整页」的唯一正路：核心负责整页层、返回、焦点与 Esc，插件只做两件事
——**注册一种页面**、**按 kind 压栈**。

契约 `InvestPagesApi`：`packages/dsh-invest/src/client/invest/pages.ts:57-73`。
它是 seam 上的**可选**成员（`packages/dsh-invest/src/client/invest/types.ts:272-276`），
能力位 `pages` 同时在 `features` 里（`client/invest/service.ts:124`）。

| 方法 | 用途 |
|---|---|
| `register({ kind, title?, component, actions?, sharedId? })` | 注册一种页面，返回 disposer；**同 kind 再注册抛错**（复用 `shared/registry.ts`） |
| `open({ kind, params, title?, sharedId? })` | 压栈，返回 entry id；**未知 kind 抛错**，不静默失败 |
| `back()` / `closeAll()` / `top()` / `stack()` / `subscribe()` | 退栈与观察面 |
| `registration(kind)` | 渲染期取注册；被撤后 undefined（渲染器据此不画） |
| `setSeat()` / `seat()` | 由核心的 `InvestPage` 调：这个栈画在哪个席位 |

三条硬规则：

1. **栈只画在右栏 tab 里。** `PageSeat` 是 `'tab' | 'main'`（`shared/pages.ts:11-12`），但核心
   只在 tab 席位挂 `PageStackView`。从左栏全局面板压栈 = 压进一个没在渲染的栈，
   表现是「点了没反应」。market 插件的取舍逐字写了这条
   （`packages/dsh-invest-market/src/client/index.tsx:152-154`）：全局面板里改用窗口级浮层。
2. **老宿主没有 `pages` 时降级，不抛。** 形状再证（`typeof pages?.register === 'function'`），
   没有就退回窗口级/浮层。现成写法：`dsh-invest-market/src/client/services.ts:51` 的 `pagesOf`。
3. **注册在 `ctx.effect` 里，并且 catch。** 同 kind 冲突是抛错（和窗口注册表同一条规则）；
   一个页面注册不上，不该让同一个 `apply` 里的其它面也挂掉。

页面**自己画 header**：`PageHeader` 由 `dsh-invest/client` 导出
（`packages/dsh-invest/src/client/pages/page-header.tsx:16-51`），返回键的无障碍文案走字典
`pageStack.back`。`PageRenderProps` 给 `params / back / t / locale / sessionId / workspace / sharedId`。

`kind` 用 `<plugin>:<local>`：核心是 `instrument`、首页是 `home-card`
（`packages/dsh-invest-home/src/client/pages/card-page.tsx:38`）、market 是 `market:instrument`
（`dsh-invest-market/src/client/pages/market-instrument-page.tsx:27`）。`sharedId` 是入口卡片标题 ↔ 页面标题的
Motion `layoutId`，不做共享元素就留空。

最小写法（首页卡片页是完整先例：`packages/dsh-invest-home/src/client/index.tsx:500-508`）：

```ts
const pages = (invest as { pages?: InvestPagesApi }).pages;
if (pages?.register === undefined) return;            // 老宿主：降级到窗口/浮层
ctx.effect(() => pages.register({
  kind: 'acme:record',
  title: (p: { id: string }) => p.id,
  component: ({ params, back, t }) => <MyRecordPage id={params.id} back={back} t={t} />,
}), 'acme:page');
// 打开：pages.open({ kind: 'acme:record', params: { id } })
```

Esc、焦点归还、滚动都在栈里（`client/pages/page-stack-view.tsx:61-84`），页面里**不要**再写一份。

## 11 · 插件详情页（`plugins.*` 席位 + `PROVIDER_CATALOG`）

宿主插件页里「一个 bundle / 一行 provider」的详情内容由**席位**贡献，一共三个：

| 宿主席位 | 什么时候用 | 注册形状 |
|---|---|---|
| `plugins.detail.actions` | 详情页 header 的动作（核心的「打开投资面板」在这里） | `register({ name, id, locale })` |
| `plugins.detail.badge` | 标题旁的短标签（**list** 席位，按 subject 自己认领） | `register({ name, id, locale })` |
| `plugins.bundle.config` | 一个 bundle 的配置区（核心在这画 workbench 总览） | `register({ name, key: bundle, locale })` |
| `plugins.row.config` | 每个 provider 的行页（key 是 `bundle#package`） | `register({ name, key, locale })` |
| `plugins.detail.section` | 正文末尾的分区（**list** 席位，按 subject 自己认领） | `register({ name, id, locale })` |

⚠️ **`detail.*` 是 list 席位、`bundle/row.config` 是 keyed 席位**，两者的去重判断也不同：
list 用 `entrySeated(ctx, name, id)`；keyed 用 `entrySeated(ctx, name, key)`（key 必须与
宿主算出来的 key 一致：`<bundle 包名>#<row id>`，而本仓库的 patch 行 `id === name === 包名`）。

**subject 分派**（list 席位的核心）：宿主把整页的 subject 递进来，只有三种
（`references/deepseek-harness/packages/client/ui-plugin-manager/src/client/slot-contract.ts:62-66`）：

| `subject.kind` | 什么时候 | 你该做什么 |
|---|---|---|
| `'bundle'` | 某个 bundle 的详情页 | 认领自己的包名（`subject.pkg.name`），否则 `null` |
| `'row'` | 某个 bundle 里一行（provider 行页） | `subject.row.rowId` 就是 patch 行 id（= 包名）；不在你的清单里就 `null` |
| `'item'` | 宿主官方插件页 | 一般不认领，`null` |

**认不领就返回 `null`**（不是空 div、不是占位）：宿主会把 null 当「没东西」处理。
参考实现：`packages/dsh-invest/src/client/plugin-detail.tsx`（徽章给
「已配置 + N 个行情源 + N 个数据面」，分区给「注册内容：venue/dataset id + 最近成败」）。

**同一份读数还有第二个消费面**：投资面板「设置 → 数据源」的管理板
（`packages/dsh-invest/src/client/components/provider-board.tsx`）—— 摘要行 + 搜索/筛选 +
按 `PROVIDER_CATALOG` 的七个分组折叠 + 每源一行（chips/说明/状态/在用/齿轮）+ 展开详情 +
配置弹窗（`Modal` + `ProviderConfigEditor`）。两条面共用
`packages/dsh-invest/src/client/provider-status-hook.ts`（3 秒、按 api 实例的缓存），
所以不会各打一次 `/provider-status`。

**接管理面时的三条判据**：

1. **不要加开关**（除非你在做 M3）：启停要宿主 `remote.pluginManager`，且要先算影响面；
   画一个按下去没反应的控件比不画更糟（doc 24 §12）。
2. **配置字段按需读**：板子挂载时只读 `/provider-status`；某个源的配置视图在**打开弹窗时**
   才 `providerConfigs.list()` 过滤出来，别在列表里把全部配置拉一遍。
3. **状态词表是封闭的**（doc 24 §5.3）：`running` / `closed` / `needs-config` /
   `failed` / `app-only` / `unknown`，文案进字典、颜色只做辅助（颜色不是唯一信号）。

出入：`packages/dsh-invest/src/client/plugin-page.tsx:779-821`。宿主的席位声明可以对着看：
`references/deepseek-harness/packages/experimental/client-ui-cot-translation/src/client/mount.ts:105`
（同一个 `plugins.bundle.config`，一份「bundle 给自己加表单」的完整先例）。

**provider 插件通常不写这段代码**：核心的 `installPluginPage` 按 `PROVIDER_CATALOG` 自动给
每个包注册行页（`plugin-page.tsx:810-821`）。你要做的是**把包登记进那张表** ——
`packages/dsh-invest/src/client/provider-catalog.ts`（`ProviderCatalogEntry`，`:21-34`）：

- `package` / `title`（双语）/ `group`（`a-share` … `workbench` 七个之一）/ `order`（组内顺序）
- `chips`：行里标的能力（`quote` `catalog` `detail` `news` `filing` `rank` `profile`
  `trading` `community` `snapshot`）
- `summary`（一句话）/ `coverage`（覆盖说明）/ `docs`（GitHub 包目录）
- `configurable: true`：**只有它为 true，行页才去读 `providerConfigs` 并画字段**
  （`plugin-page.tsx:670-673,684`）。注册了 `provideProviderConfig` 的包**必须**置 true，
  否则 Token 只出现在「投资设置」里，插件页永远是 `providerPage.noFields`。
- `chips` 的词表是**封闭的**（`quote` `catalog` `detail` `news` `filing` `rank` `profile`
  `trading` `community` `snapshot` `index` `fundamental`）。加一个新词要同时改
  `ProviderChip` 类型与两本字典的 `chip.*`（英文那份是 `satisfies DictKey`，少一条是编译错误）。

宿主的徽章/分区里也能数这两类东西（`plugin-detail.tsx`），但**数据源仍只有一处**：
`/provider-status`。

状态行同时数**两类东西**（`plugin-page.tsx:551-559`）：

| 状态 | 来源 | 谁需要 |
|---|---|---|
| `{count} 个行情源` | `ProviderStatusEntry.venues` | 有 venue 的包 |
| `{count} 个数据面` | `ProviderStatusEntry.datasets` | 榜单 / 快照 / 指数成分这类**只有 dataset** 的包 |

⚠️ 所以注册 dataset 时**必须带 `plugin: <包名>`**（venue 的 manifest 同理，
`shared/invest/manifest.ts` 的 `plugin` 字段）。不带的表现不是报错，而是插件页那一行
「未注册（可能已停用）」—— 数据面明明在跑，页面上却什么都没有。`/provider-status` 就是按
这三处 `plugin` 归属建表的（`shared/provider-status.ts:25-31`）。

漏登记的后果**不是报错**：包落到「其它数据源」，没有 coverage / chips / 文档链接，
行页只剩覆盖与状态 —— 用户看不到「这个源能干什么、去哪配」。`ALL_PROVIDER_PACKAGES`
由这张表派生（`provider-catalog.ts:240`），登记一处就同时得到分组行与行页。

开箱装的自检会**双向对账**：`apps/dsh-invest-workbench/scripts/verify.mjs` 拿着
`dependencies` 里的每个 `dsh-invest-provider-*` 去这张表里找，漏一个就红
（`插件页分类表` 那两行 ✓）。所以「新加 provider 忘了登记」现在会在 CI 上被抓住。

⚠️ 这张表有**计数断言**（`packages/dsh-invest/tests/client/plugin-page.spec.tsx:423,626-632`）：
provider 总数、`CONFIGURABLE_PROVIDERS`、A 股组总数、总览摘要的 `Sources: N`。
新增一个 provider 要一起改，并且只跑那一个 spec 文件（别跑全量）。

## 12 · 有客户端半的包要多做四件事

1. `src/client/index.ts` + 构建双入口（`lib/index.js` + `lib/client.js`），客户端产物还要加
   加载器 banner/footer（抄 `integrations/dsh-invest-provider-ccxt/scripts/build.mjs:37-48`，
   常量在 `packages/dsh-invest/scripts/esbuild-config.mjs`）。
2. `package.json`：`exports["./client"]`、`dsh.client.platform = "web"`、`files` 里加 `lib/client.js`。
3. `scripts/verify-pack.mjs` 换成带客户端半的版本（多两条断言：见
   `integrations/dsh-invest-provider-ccxt/scripts/verify-pack.mjs:27-29`）。
4. 类型从 `dsh-invest/client/service` **type-only** import；`lib/client.js` 是运行期入口，
   别在 host 半里引它。

验证：`pnpm --filter <pkg> run check:all`；界面本身走 e2e（[`12`](./12-testing.md) §4 是**数据源**的故事，
界面故事按 [`checklists/07-client-plugin.md`](./checklists/07-client-plugin.md) §6 与技能 `writing-e2e-ui-checks`）。
