# 其它界面面：工作台 / 自选 / 图表 / 执行会话 / 插件页

这一页收的是「不属于首页与详情页」的插入点。每一个都先给结论，再给契约与先例。

## 1 · 工作台三件套

契约：描述符 `packages/dsh-invest/src/client/invest/types.ts:204-240`；
注册在 `packages/dsh-invest/src/client/invest/service.ts:416-418`。

| 注册 | 什么时候用 | 你给什么 | 核心替你做什么 |
|---|---|---|---|
| `registerDataView` | **默认选它**：要取数的面板/表格 | `request(state): DataRequest`（纯函数）+ `component(props)` | 取数、缓存、单飞、三态、重试 |
| `registerWidget` | 不取数，或自己管数据的块 | `component(props)`，props 有 `visible` | 窗口几何与显隐 |
| `registerWindowType` | 一种可以多开的窗口 | `component` + 可选 `singleton` / `geometry` / `caps` / `instrumentAware` | 窗口实例、焦点、几何 |

- `DataViewProps`（`packages/dsh-invest/src/client/invest/types.ts:188-202`）：
  `status: 'loading' | 'ready' | 'unavailable'`、`data?`、`error?`、`retry()`、`refresh()`、
  `stale?`。**用 DataView 就别自己再写一套 loading** —— 自己实现一定漏一支，漏掉的那支
  就是「永恒转圈」。
- `visible === false` 时**必须**停掉轮询/动画/定时器：Widget 从 props 拿 `visible`；
  DataView 的 props **没有** `visible`，要停就改用 Widget 或自己订阅 `getSnapshot()`。
- `requires` 在**打开窗口时**再查一次（`packages/dsh-invest/src/client/invest/service.ts:350-353`），
  与详情插槽「注册时抛」不同。
- 先例：asset 的 `asset:overview`（`packages/dsh-invest-asset/src/client/index.tsx:377-394`）、
  watchlist 的窗口（`packages/dsh-invest-watchlist/src/client/index.tsx:455-474`）。
  **`registerWidget` / `registerDataView` 在本仓库没有生产先例**（只有测试）。

## 2 · 自选（watchlist）

契约 `WatchlistRegistry`：`packages/dsh-invest/src/client/invest/watchlist.ts:143-170`。

| 方法 | 注册什么 | 先例 |
|---|---|---|
| `registerColumn` | 表格列：`id` / `title` / `width`（40–600）/ `align?` / `data?`（≤16 个字段 id）/ `cell(props)` | watchlist 自己的内建列（`packages/dsh-invest-watchlist/src/client/index.tsx:140-157`） |
| `registerRowAction` | 行/右键动作：`label` / `when?(item)` / `run(item, api)` | 无生产先例 |
| `registerDetailTab` | 详情页 tab —— ⚠️ **桥接进核心详情，且桥接对象是合成数据** | 无生产先例 |
| `registerPanelView` | 富面板（挂进 Vela 侧栏）；`panelView()` 取**最后**注册的那个 | watchlist 自己的面板（`packages/dsh-invest-watchlist/src/client/index.tsx:465-546`） |
| `on` / `emit` | 事件：`select` / `add` / `remove` / `move` / `import` | 无生产先例 |

**`registerDetailTab` 的合成数据**（`packages/dsh-invest/src/client/invest/watchlist.ts:209-243`）：
`groupId:'default'`、`order:0`、`addedAt:0`；`quote` 只从 `ctx.quoteHint` 造，
`prevClose = price`、`chg = 0`、`asOf = 0`、`stale:false`。**渲染期的实时 `ctx.quote` 不会进来**。
需要实时报价的 tab 不要走这条桥，直接用核心详情插槽。

`watchlist.features` 是**另一张**能力表（`WATCHLIST_FEATURES`，`packages/dsh-invest/src/shared/watchlist.ts:38`），
与 `invest.features` 不通用。列的数据来自报价行的 `cells`（见
[`../02-provide-data/detail-quote-stream.md`](../02-provide-data/detail-quote-stream.md) §2）：
**`quote.caps.fields` 没声明的字段，核心会丢掉**，列永远是空的。

## 3 · 图表 14 个接缝

契约：`packages/dsh-invest/src/shared/chart-contributions/types.ts:329-344`；
实现：`packages/dsh-invest/src/client/chart/contributions/registry.ts:88-108`。

| 方法 | 交什么 | 生效时机 |
|---|---|---|
| `panel` | `mount(container, PanelApi)` 返回清理 | 立即；`refreshActions()` 后 |
| `action` | 顶栏 / 右键菜单项，`run(api)`，可选 `when` | 立即 |
| `icon` | `{ id, svg }` | 把一段 SVG 注册进 Vela 图标表；**不可点击、不可撤销** |
| `rank` | `(symbol) => number \| undefined` | 打开选择器时；纯函数，不联网 |
| `state` | `global` / `cell` 两段 `serialize` / `restore` | 下一次写盘/载入；没有版本字段 |
| `chartType` | 价格样式 | 立即进 Vela 表；选择器下次打开可见 |
| `nativeIndicator` | `inputsSchema` + `create` | 同上 |
| `layer` | 纯绘制，**没有 api** | 只对之后挂载的 renderer 生效 |
| `layout` | 布局定义 | 立即 |
| `legendAction` | `run(api, indicator)` —— 拿得到 api | 立即 |
| `legendCallout` | `callout(indicator)` —— 纯数据 | 立即 |
| `defaultEngine` | 某语言的默认脚本引擎 | 立即；同语言只第一个成功 |
| `attachment` | `mount(api)` 返回清理 | 立即 |
| `keybinding` | `{ keys, when? }` | 立即；`keys` 的唯一性**没人检查** |

三条**只在代码里**的约束：

1. **`panel.icon` 必填，而且是 Vela 的图标 id**（`packages/dsh-invest/src/shared/chart-contributions/types.ts:197`）。
   漏填会在 `install` 的逐条 try/catch 里变成 warn + 面板缺席。要么用内置图标名，要么先
   `chart.icon` 注册再引它的 id。
2. **`mount(container, api)` 拿到的是裸 DOM**：核心只给你一个 `div` 与 `PanelApi`。
   要用 React 就自己 `createRoot`，并把 `react`/`react-dom` 加进 peer 与构建 external。
3. **面板拿不到 dataset**：`ChartApi` 只有 `market` / `marks` / `onMarketChange` 等
   （`packages/dsh-invest/src/shared/chart-contributions/types.ts:107-127`）。要展示 dataset 就在 `apply` 时把 `invest.data` 闭包进 `mount`，
   或改用工作台 `registerDataView`。

其余规则：id 必须 `<plugin>:<local>`；失败只让一条缺席（`when` 抛错按 false，
`run`/`mount` 抛错只 warn）；`api.marks` 不是注册方法，换标的/周期会被清空。

先例：pine 的 `defaultEngine`（`packages/dsh-invest-pine/src/client/index.ts:28-66`）；
ccxt / longbridge 的周期表（[`../02-provide-data/bars.md`](../02-provide-data/bars.md) 与
`integrations/dsh-invest-provider-ccxt/src/client/index.ts`）。其余 13 项**没有生产先例**。

### 3.1 `charts`（周期表 / 浏览器直连）

```ts
invest.charts.register({ id: 'acme', timeframes: ['1', '5', '60', 'D'] });
```

契约 `ChartProviderRegistry`：`packages/dsh-invest/src/client/chart/provider-registry.ts:30-42`
（`register` / `list` / `get`；id 小写化、同 id 抛错）。

- **本仓库的裁定是「前端不取数」**：`ccxt` / `longbridge` 都只登记 `timeframes`，数据一律
  走宿主 `/data/:venue/*`（`integrations/dsh-invest-provider-ccxt/src/client/index.ts`）。
  除非数据只在浏览器里，否则**不要**给 `create`。
- 它是宿主 `/sources` 到达前的**兜底周期表**；常规路径以 `venue.timeframes` 为准
  （`packages/dsh-invest/src/client/chart/host-provider.ts:838`）。
- 注册的 id 直接就是 Vela 的 provider 段（图表标的 `<ID>:<TICKER>` 的前缀），
  别拿它当任意命名空间（`packages/dsh-invest/src/client/chart/vela-controller.ts:262-280`）。
- 类型不在 `dsh-invest/client/service` 的 type barrel 里，只能经
  `InvestWorkbenchServiceLike['charts']` 间接拿到，或自己重述最小切面。

## 4 · 执行会话页签

给**打开中的执行会话**加一个 tab。正文只拿只读快照，**不取数、不提交、不轮询**。

契约包是 `dsh-invest-executor-ui`（`packages/client/dsh-invest-executor-ui/src/session-tabs.ts:72-126`）。
⚠️ 它是 **private 包**、入口直接指向 `src/index.ts`（`packages/client/dsh-invest-executor-ui/package.json:4-12`），
所以只有**本仓库内**的插件能消费，外部第三方无法从 npm 安装。

```tsx
import {
  executorSessionTabs, registerExecutorSessionTab, type ExecutorSessionTabProps,
} from 'dsh-invest-executor-ui';
import { createElement, type ReactElement } from 'react';

const TAB_ID = 'acme:depth';
// 组件身份只造一次：换语言重注册时 React 不会把正文状态整棵重挂
const Tab = (props: ExecutorSessionTabProps): ReactElement => createElement(DepthTab, props);

ctx.effect(() => {
  if (executorSessionTabs().some((tab) => tab.id === TAB_ID)) return;   // 失败开放
  try {
    return registerExecutorSessionTab({ id: TAB_ID, label: '盘口深度', order: 25, component: Tab });
  } catch (error) {
    console.warn(`[acme] executor tab 注册被拒：${String(error)}`);
    return undefined;
  }
}, 'acme:executor-tab');
```

| 字段 | 规则 |
|---|---|
| `id` | `<plugin>:<local>`；跨 bundle、跨重挂的身份，改一个字会多出一个页签 |
| `label` | **注册时求值的最终文案**，不是字典 key；换语言要**先撤后注**并复用同一个 `component` |
| `order` | 升序；内建五页是 0/10/20/30/40，缺省 100；平手按注册序 |
| `component` | 切到它时挂载，切走即卸载 |

**页签出现在哪**：与内建五页**混排在同一个 tablist**（`packages/client/dsh-invest-executor-session-ui/src/session-tabs.ts:73-92`、
`packages/client/dsh-invest-executor-session-ui/src/ViewTabs.tsx:160-180`）。More 菜单里只有「浏览插件 / 创建插件」，**没有页签**
（`packages/client/dsh-invest-executor-session-ui/src/ViewTabs.tsx:181-222`）。不要自己再画一个 tab 条。

正文 props：`{ view, selectedAccountIds, stats? }`（`packages/client/dsh-invest-executor-ui/src/types.ts:121-131`）。
不要提交动作、不要写 session 文件；实时快照由 session-ui 轮询传入。先例：
`packages/dsh-invest-executor-context/src/client/index.tsx:49-100`。

## 5 · 宿主插件页与分类表

### 5.1 五个席位

宿主插件页里「一个 bundle / 一行 provider」的详情由**席位**贡献：

| 宿主席位 | kind | 什么时候用 |
|---|---|---|
| `plugins.detail.actions` | list | 详情页 header 的动作 |
| `plugins.detail.badge` | list | 标题旁的短标签 |
| `plugins.bundle.config` | keyed（key = bundle 包名） | 一个 bundle 的配置区 |
| `plugins.row.config` | keyed（key = `<bundle>#<行 id>`） | 每个 provider 的行页 |
| `plugins.detail.section` | list | 正文末尾的分区 |

去重：list 用 `entrySeated(ctx, name, id)`，keyed 用 `entrySeated(ctx, name, key)`
（`packages/dsh-invest/src/client/plugin-page.tsx:817-868`）。subject 只有三种：
`bundle` / `row` / `item`；**认不领就返回 `null`**，不要画空 div。

参考实现：`packages/dsh-invest/src/client/plugin-detail.tsx`（徽章 + 分区）。

### 5.2 provider 插件通常不写这段

核心的 `installPluginPage` 按 `ALL_PROVIDER_PACKAGES` 自动给每个包注册行页
（`packages/dsh-invest/src/client/plugin-page.tsx:858-870`）。你要做的是**登记分类表**。

### 5.3 `PROVIDER_CATALOG`

`packages/dsh-invest/src/client/provider-catalog.ts`：

- `package` / `title`（双语）/ `group` / `order`。
- `group` 是**九个**：`a-share` `global-equity` `crypto` `prediction` `news` `discovery`
  `macro` `futures` `workbench`（`provider-catalog.ts:13,61-71`）；数据源表实际用到 8 个，
  `workbench` 只给组件表用。
- `chips`：`quote` `catalog` `detail` `news` `filing` `rank` `profile` `trading`
  `community` `snapshot` `index` `fundamental`（封闭词表，`provider-catalog.ts:16-22`）。
  加一个新词要同时改类型与两本字典。
- `summary` / `coverage` / `docs`：给人看的说明与文档链接。
- `configurable: true`：**注册了 `provideProviderConfig` 的包必须置 true**，否则行页永远
  显示 `providerPage.noFields`，管理板的齿轮也不出现（`plugin-page.tsx:621-623,692-696,712-716`）。
- `appOnly: true`：只在首页/自己的路由里工作、不注册任何 invest 数据面（目前 Viben）。

**漏登记的后果不是报错，是产品面缺一块**：管理板只画 `PROVIDER_CATALOG`
（`plugin-page.tsx:305`），行页只按 `ALL_PROVIDER_PACKAGES` 注册 —— 没登记的包不在分组板、
没有自己的行页、没有 chips/coverage/docs/齿轮。徽章/分区仍会按 `/provider-status` 给出读数，
但替代不了分类信息。

**计数断言**（新增一个 provider 要一起改，并且只跑那一个 spec）：
`packages/dsh-invest/tests/client/plugin-page.spec.tsx:841-848` 钉住
`ALL_PROVIDER_PACKAGES`（40）、组集合（8）、`WORKBENCH_COMPONENTS`（6）、
`CONFIGURABLE_PROVIDERS`（8）；摘要 `summarySources count:40` 在 `:535`。
开箱装的自检会拿 `dependencies` 与这张表**双向对账**
（`apps/dsh-invest-workbench/scripts/verify.mjs:218-241`）。

## 6 · 三个小面

- **`providerConfigPanels.register({ id, component })`**：自定义配置面板，props 与通用表单
  同一份视图（`packages/dsh-invest/src/shared/provider-config.ts:92-114`）。⚠️ `id` 要等于
  **provider 配置后端的 id**（不是包名）：编辑面按 `panel.id === view.id` 匹配
  （`packages/dsh-invest/src/client/components/provider-settings.tsx:270`），例如 binance 的
  两张卡是 `binance` / `binance-testnet`。这一面不在 `features` 里，只能 `typeof` 探测。
- **`onboarding.request()`**：请求重开首次引导（`packages/dsh-invest/src/client/onboarding-request.ts:14-20`）。
- **`report(event, fields)`**：浏览器侧行为事件，只收低基数标量；不要放标的代码、账户 id、金额
  （`packages/dsh-invest/src/client/invest/types.ts:317`）。

## 7 · 坑

1. **`registerDetailTab` 的桥接是合成数据**：报价只来自 `quoteHint`，`asOf` 是 0。
2. **面板 `icon` 漏填 = 静默缺席**，不是编译错误。
3. **`chart.icon` 不可撤销**：Vela 不导出 unregister。
4. **`rank` 的变更检测只看 id 集合**：同一组 id 的实现改了不会重装。
5. **插件页签不在 More 菜单里**，与内建页混排。
6. **`dsh-invest-executor-ui` 是 private**：外部插件装不上。
7. **DataView 的 props 没有 `visible`**：要停轮询用 Widget 或自己订阅 snapshot。
8. **`entrySeated` 只对宿主 slots 有效**：详情插槽、图表、执行页签各自靠「同 id 抛错」。
9. **自选列的空值**：`quote.caps.fields` 没声明的字段被核心丢弃，不是你没取到。
