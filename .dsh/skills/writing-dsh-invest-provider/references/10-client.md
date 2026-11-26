# 10 · 浏览器半

只有「要在界面里加东西」才需要它。纯数据源的图表是**自动发现**的：客户端读 `/sources`，
按 venue 建设 provider，调用 `/router/history`（[`04`](./04-bars.md)）—— 一行客户端代码都不用写。

> 引用一律仓库根相对路径 + 行号，核实于 2026-11-27。行号会随代码漂移，它只回答「去哪找」。
> 没写前缀的 `shared/…` / `host/…` / `client/…` 都在 `packages/dsh-invest/src/` 下；`integrations/…` 是仓库根相对路径。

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

`entrySeated` 读**原始账本**（`slots.entries(name)`），`id` 或 `key` 命中都算
（`packages/dsh-invest/src/client/services.ts:43-57`）。真实调用点在
`packages/dsh-invest/src/client/index.ts:192,691,719,854,901,971,982` 与
`packages/dsh-invest/src/client/plugin-page.tsx:818,835,845,862`。

### 服务面成员与 `features`

契约：`packages/dsh-invest/src/client/invest/types.ts:246-348`（`InvestWorkbenchServiceLike`）。
实现：`packages/dsh-invest/src/client/invest/service.ts:382-448`。

| 成员 | 契约 | 用途 / 怎么探测 |
|---|---|---|
| `version` | `packages/dsh-invest/src/client/invest/types.ts:248` | 只给诊断；**能力探测用 `features`**，不比较版本号 |
| `charts` | `:255` | 图表 provider 注册面（§4） |
| `chart` | `:262` | 图表贡献 14 个接缝（§3） |
| `features` | `:264` | 能力清单，见下表 |
| `data?` | `:271` | dataset 推送面；能力名是 `datasets` |
| `quotes?` | `:279` | 批量报价订阅；**不在 `features` 里**，只能 `typeof` 探测（§5.1） |
| `pages?` | `:285` | 页面栈；能力名 `pages`（§10） |
| `openInstrument` | `:287` | 打开标的详情（压 `instrument` 页，§7） |
| `watchlist` | `:294` | 自选扩展面（§5） |
| `nav` | `:301` | 一级页面（§6） |
| `onboarding` | `:303` | 重开首次引导 |
| `report` | `:312` | 浏览器侧事件（只收标量） |
| `update?` | `:318` | 插件更新面；能力名 `update` |
| `instrumentDetail?` | `:320` | 标的详情服务面（§7） |
| `registerWindowType` / `registerWidget` / `registerDataView` | `:322` / `:324` / `:326` | 工作台三件套（§2） |
| `providerConfigPanels` | `:333` | 自定义配置面板；**不在 `features` 里**，只能 `typeof` 探测（§8） |
| `openWindow` / `closeWindow` / `focusWindow` / `updateWindow` | `:335-341` | 窗口实例读写；无独立能力名 |
| `setActiveInstrument` / `getSnapshot` / `subscribe` | `:343-347` | 联动位与快照面；无独立能力名 |

`features` 当前 **33 项**（`packages/dsh-invest/src/client/invest/service.ts:60-127`）：

| 面 | 能力名 |
|---|---|
| 工作台 | `windowType` `widget` `dataView` `windowGeometry` `linkInstrument` `scopeGlobal` |
| 详情 | `instrumentDetail` `instrumentDetailFactory` `instrumentDetailTemplate` `instrumentDetailSlots` `instrumentDetailGlobal` |
| 图表 | `chartProvider` `chartPanel` `chartAction` `chartIcon` `symbolRanking` `chartState` `chartType` `nativeIndicator` `rendererLayer` `layout` `legendAction` `legendCallout` `defaultEngine` `attachment` `keybinding` `marks` |
| 其它 | `update` `watchlist` `nav` `onboarding` `datasets` `pages` |

**不在表里的面**：`quotes`、`providerConfigPanels`、`openInstrument`、`report` 都没有能力名。
前三者只能按形状/返回值探测（`typeof invest.quotes?.subscribe === 'function'`、
`openInstrument` 返回 `false`），**不要**写 `features.includes('quotes')` —— 它永远 false。
`descriptor.requires` 用的就是这张表（`packages/dsh-invest/src/client/invest/service.ts:308-311`）；详情模板/插槽的 `requires`
也按它校验（`packages/dsh-invest/src/client/index.ts:278-287`），不是第二张表。

## 2 · 工作台三件套

契约：`packages/dsh-invest/src/client/invest/types.ts:203-238`（描述符）与 `:246-348`（服务面）。

| 注册 | 何时用 | 你要给什么 |
|---|---|---|
| `registerDataView` | **默认选它** | `request(state): DataRequest` + `component(props)` —— 取数、缓存、单飞、三态、重试都由核心负责 |
| `registerWidget` | 不取数、或自己管数据的块 | `component(props)`，`props` 里有 `visible` |
| `registerWindowType` | 一种可以多开的窗口 | `component` + 可选 `singleton`/`geometry`/`caps`/`instrumentAware` |

`DataViewProps`（`client/invest/types.ts:187-200`）的三态是 **`loading | ready | unavailable`**，
外加 `error` / `retry()` / `refresh()` / `stale`。**用 DataView 就别自己再写一套 loading** ——
自己实现三态的结局一定是有个人漏了某一支，而漏掉的那一支会变成「永恒转圈」。

描述符公共字段（`client/invest/types.ts:54-67`）：`id`（**必须** `<插件短名>:<局部 id>`）、
`title`（写成 thunk 才会跟随语言）、`description`、`icon`、`scope`、`requires`（能力不满足则
注册被拒——`registerWindowType` 的 `requires` 在 `openWindow` 时再查一次，`packages/dsh-invest/src/client/invest/service.ts:348-351`）。

`visible === false` 时**必须**暂停轮询/动画/定时器。两处来源不同：`registerWidget` 的 props 里有 `visible`
（`client/invest/types.ts:162`）；`registerDataView` 的 props **没有**它（`:187-200`），窗口的可见性在
`getSnapshot()` 的窗口条目上（`:111`）。要停轮询就用 Widget，或自己订阅 snapshot。

## 3 · 图表 14 个接缝

契约：`packages/dsh-invest/src/shared/chart-contributions/types.ts:328-344`（`CONTRIBUTION_KINDS`
也是这 14 项，`:347-350`）；实现：`packages/dsh-invest/src/client/chart/contributions/registry.ts:88-108`。
数字是 **14**，不是 15：`api.marks` 是每次挂载拿到的实例能力，不是注册方法（`AGENTS.md` 那句
「15 个接缝」把它算进去了）。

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

- `panel` 的 `icon` 是**必填**，而且它被当作 **Vela 的图标 id** 用（`shared/chart-contributions/types.ts:196-198`；
  `client/chart/contributions/adapters/panels.ts:58`）。所以要么用内置图标名，要么先
  `chart.icon` 注册一个再引它的 id。
- `mount(container: HTMLElement, api)` 拿到的是**裸 DOM 容器**，核心不提供 React 渲染器；
  核心自己的面板就是手写 DOM（`client/chart/extensions.ts:959-1000`）。要用 React 就得自己
  `createRoot`，并把 `react`/`react-dom` 加进 peer 与构建的 external。
- **面板拿不到 dataset**：`ChartApi`/`PanelApi` 只有 `market` / `marks`（`shared/chart-contributions/types.ts:107-134`），
  没有 `invest.data`。要展示 dataset，就在 `apply` 时把 `ctx.invest`（或 `data` 面）闭包进
  `mount`，或者干脆用工作台的 `registerDataView`（那里核心负责取数）。

规则：

- **id 必须 `<plugin>:<local>`**（两段小写字母/数字/`-`，`shared/chart-contributions/ids.ts:17`）；核心派生 DOM id（`:` → `--`）。重复 id 抛错。
- 回调拿到的是**核心的** `ChartApi`/`PanelApi`/`EngineApi` —— 没有 `chart`、没有裸 `fetch`；
  行情只经 `api.market`。
- **失败只让一条缺席**：`when` 抛错按 `false`；`run`/`mount`/`serialize` 抛错只 `warn`
  （`client/chart/contributions/install.ts:230-237`）。
- **`api.marks` 不是第 15 个注册方法**：它是每次挂载拿到的实例能力，换标的/周期时被**清空**
  并由 `api.onMarketChange` 通知。标记不持久化。
- 晚注册：注册表变化后核心调 `workspace.refreshActions()`（`client/chart/contributions/install.ts:1-10,265`），
  动作/面板/附件/图例立即生效；渲染层只对**之后**挂载的 renderer 生效。

## 4 · `charts`（周期表 / 浏览器直连）

```ts
invest.charts.register({ id: 'acme', timeframes: ['1', '5', '60', 'D'] });
```

契约 `ChartProviderRegistry`：`packages/dsh-invest/src/client/chart/provider-registry.ts:31-42`
（`register` / `list` / `get`；id 小写化、同 id 抛错，`:47-52`）。

- **`create` 有消费者，不是死字段**：给了 `create` 就走浏览器直连（`vela-controller.ts:210-218`、
  `:229-242`）；不给就落到宿主的 `host-provider`（`providerFactoryOf` 的 else 分支）。
- **但本仓库的裁定仍是「前端不取数」**：`ccxt` / `longbridge` 都只登记 `timeframes`，并在注释里
  写明数据一律走宿主 `/data/:venue/*`（`integrations/dsh-invest-provider-ccxt/src/client/index.ts:1-5,48-65`、
  `integrations/dsh-invest-provider-longbridge/src/client/index.ts:71-74`）。所以除非「数据只在浏览器里」，
  否则不要用 `create`。
- `timeframes` 是宿主 `/sources` 元数据到达前的**兜底周期表**（`client/chart/host-provider.ts:837`）；
  常规路径以 `venue.timeframes` 为准。
- 注册的 `id` 还有第二个消费者：交易面板把它并进「候选 provider」表去解析标的
  （`client/chart/order-panel.ts:968-977`）。所以只登记真正能被 Vela 解析的 provider id，
  不要拿它当任意命名空间用。
- 类型没有独立导出：`ChartProviderRegistry`/`ClientChartProvider` 不在 `client/service.ts` 的
  type barrel 里（`packages/dsh-invest/src/client/service.ts:21-45`），只能经
  `InvestWorkbenchServiceLike['charts']` 间接拿到，或自己重述一份最小切面
  （`integrations/dsh-invest-provider-longbridge/src/client/index.ts:38-48`）。

**判据**：能在 host 侧取数就别用这个面；只有「数据只在浏览器里」或「要覆盖周期表」才用。

## 5 · watchlist（自选页）

`packages/dsh-invest/src/client/invest/watchlist.ts:141-167`：

| 方法 | 注册什么 |
|---|---|
| `registerColumn` | 表格列（`width` 与 `cell` 会被校验，`packages/dsh-invest/src/client/invest/watchlist.ts:291-300`） |
| `registerRowAction` | 行/右键动作，`run` 拿到 `WatchlistApi` |
| `registerDetailTab` | 详情页 tab —— ⚠️ 会**桥接**进核心详情页，且桥接对象是**合成数据**（`client/invest/watchlist.ts:206-235,308-327`） |
| `registerPanelView` | 富面板（挂进 Vela 侧栏）；`panelView()` 取最后注册的那个 |
| `on` / `emit` | 事件总线：`select`/`add`/`remove`/`move`/`import` |

`watchlist.features` 是**另一张**能力表（`WATCHLIST_FEATURES`，`packages/dsh-invest/src/shared/watchlist.ts:38`），与 `INVEST_FEATURES` 不通用。
`registerDetailTab` 的 id 同时要过核心详情 tab 的 `<plugin>:<local>` 校验；桥接失败只 `warn`，旧 tab 仍留着。

**数据不要另起一份**：自选报价走核心的 `GET /dsh-invest/watchlist/quotes`（`host/watchlist/routes.ts:7,206`），
背后是通用报价面 `manifest.facets.quote` → ticker 聚合 → bars（`host/quotes/service.ts:1-6`）。旧的
`registerQuoteSource` 已删除；有推送面时优先订阅 `ctx.invest.quotes`（下节）。

### 5.1 · `quotes`（批量报价推送）

契约：`packages/dsh-invest/src/client/quotes-api.ts:24-41`。

```ts
const stop = invest.quotes?.subscribe(
  ids,                                   // 顺序无关，宿主按排序后的集合归并
  { refreshSec: 5 },                     // 宿主侧节流下限；不传用宿主默认 5
  (quotes) => { /* 与 HTTP 的 { quotes } 同形 */ },
  (code, message) => { /* 可重试；订阅还在 */ },
  (status) => { /* 'live' | 'retrying' | 'down' */ },
);
if (stop === undefined) { /* 这个部署不支持订阅 → 自己轮询 HTTP */ }
```

- `subscribe` 返回 **`undefined` = 这个部署没有订阅能力**（没有 mux 端口 / 没有 socket 载体），
  不是空订阅（`quotes-api.ts:32,60-62`）。这一面**不在 `features` 里**，只能按形状探测。
- 帧与 HTTP `/watchlist/quotes` 的 `{ quotes }` 同形（`quotes-api.ts:29`、
  `client/mux/port.ts:749-750`）；所以订阅/轮询可以共用同一份渲染。
- 宿主侧一个身份（workspace + 排序后的 ids + `refreshSec`）只查一次上游，多个订阅者共用一帧；
  `refreshSec` 是**下限**（`host/mux/kinds/quotes.ts:1-15`）。
- 回退写法照自选 store：拿不到订阅（`undefined`）或 `status === 'down'` 就摘掉订阅、
  回到 HTTP 防抖轮询，且**推送在管时一次 HTTP 都不发**
  （`packages/dsh-invest-watchlist/src/client/store.ts:297-346,349-351`）。
- 目前**只有自选接线**（`watchlist-surface.tsx:826-843`）；资产页不消费这一面，它读组合
  `/asset`、保留自己的轮询（`packages/dsh-invest-asset/src/shared/prefs.ts:7-8`），
  尽管 `packages/dsh-invest/src/client/invest/types.ts:273` 的注释写着「自选与资产共用」。
- 不可见时停订阅，可见时按「节奏 + 作用域 + ids」重订（`packages/dsh-invest-watchlist/src/client/store.ts:285-346`）。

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

`InvestNavEntry`：`packages/dsh-invest/src/client/invest/nav.ts:60-89`；`list()` 按 `order` 稳定排序
（`packages/dsh-invest/src/client/invest/nav.ts:147-153`）。`nav.show(id)` 可用代码切页（没接线或没这一项时返回 false，`packages/dsh-invest/src/client/invest/nav.ts:164-175`）。

这是**一级导航**（换整个页面）。「在投资面板里打开一整页、带返回键」是另一条路 ——
页面栈，见 §10。

## 7 · instrumentDetail（详情页）

这是「在别人已经画好的详情页里加一块」的唯一正路 —— 不要自己再造一个详情面板。
服务面 `InstrumentDetailFace`：`packages/dsh-invest/src/client/instrument/types.ts:205-220`。

| 成员 | 语义 | 实现 |
|---|---|---|
| `open(input?)` | 打开全局实例；无参恢复最后一只标的；失败是**返回值**（`bad-args` / `ui-not-ready`，`packages/dsh-invest/src/client/instrument/types.ts:196-202`） | `instrument/global.ts:136-182` |
| `close()` / `isOpen()` / `getSnapshot()` / `subscribe()` | 全局实例的显隐与快照；`close` 只改可见性，实例与图表都留着 | `global.ts:100-102,183-189` |
| `create(options?)` | 工厂：给自选分栏 / dock / 别的页面开独立实例；`variant` 是 `page/pane/dock` | `global.ts:190-202`；`packages/dsh-invest/src/client/instrument/types.ts:71-101` |
| `templates` / `slots` | 两张注册表（见下） | `global.ts:203-204` |
| `focused()` / `global()` | 最后交互的实例 / 全局浮层实例（还没 open 过是 `undefined`） | `global.ts:205-206` |

老核心没有 `openInstrument` 时可退回 `instrumentDetail.open()`：先例
`packages/dsh-invest-home/src/client/index.tsx:193-211`。⚠️ `packages/dsh-invest/src/client/instrument/types.ts:286` 的注释说
「窄容器走页面栈、宽容器走浮层」，但实现只有页面栈一条路（`client/invest/service.ts:397-409`）：
`openInstrument` 永远压 `instrument` 页，不做宽度分支。

### 7.1 · 模板（`templates`）

`InstrumentDetailTemplate`：`instrument/types.ts:355-370`；注册表 `:416-422`。

| 字段 | 规则 |
|---|---|
| `id` | 内置名（`stock`/`etf`/`index`/`crypto-spot`/`crypto-perp`/`default`/`dock`，`builtin/templates.tsx:77-102`）或 `<plugin>:<local>`；`packages/dsh-invest/src/client/instrument/registry.ts:35` 的正则会拒绝带大写/多冒号的 id |
| `requires` | 不满足时**注册抛错**（`packages/dsh-invest/src/client/instrument/registry.ts:67-70`），不是静默跳过 |
| `match` | `priority` 降序、`order` 升序（`resolution.ts:124-136`）；声明式 `assetClasses`/`families`/`venues` 任一存在且都通过就命中；`test` 返回 `true` 直接命中、`false` 直接否决（`:100-118`） |
| `defaults.tabs` | 核心 tab 的**包含集合**（不是排序）——`core` tab 只有在列出的模板里出现（`packages/dsh-invest/src/client/instrument/controller.ts:334-339`） |
| `defaults.chart` / `defaults.chrome` | 类型里有（`packages/dsh-invest/src/client/instrument/types.ts:342-351`），但代码里读 `defaults` 的唯一位置只读 `tabs`（`packages/dsh-invest/src/client/instrument/controller.ts:334`）——**目前没有消费者**，别指望它改图表周期或 chrome |
| `render(props)` | 拿到 `{ ctx, state, controller, slots }`（`packages/dsh-invest/src/client/instrument/types.ts:385-390`）；`slots` 是 8 个渲染器 `header/headerActions/facts/chart/chartOverlay/chartToolbar/tabs/tabBody`（`:373-382`）。**模板不调 `slots.*()`，插件贡献就不会出现** |

判定顺序：显式 `template` > `match` 链 > `assetClass` > venue 投影 > catalog > `default`
（`resolution.ts:1-4,165-168,233-235`）。显式模板**没注册时不会 warn**，会静默落回判定链
（`resolution.ts:165-168`；`packages/dsh-invest/src/client/instrument/types.ts:59` 的注释说会 warn，与代码不符）。

### 7.2 · 插槽（`slots`）

`InstrumentDetailSlotRegistry`：`instrument/types.ts:437-448`。**8 个注册方法 + `snapshot()` + `subscribe()`**：

| 方法 | 参数 | 排序 |
|---|---|---|
| `registerTab(tab)` | `DetailTabContribution`（`title` thunk、`icon?`、`render`，`packages/dsh-invest/src/client/instrument/types.ts:271-281`） | `order` 升序，缺省 100 |
| `registerTabFilter(filter)` | `DetailTabFilter`（`hide(tab, ctx) => boolean`，返回 true 隐藏，`:284-286`） | `order` 升序 |
| `registerHeader(header)` | `DetailHeaderContribution`（chain：`render(ctx, parts)`，`:300-303`） | `priority` 降序，其次注册序 |
| `registerHeaderAction(action)` | `icon` + `label` thunk + `run(ctx)`（`:324-328`） | `order` 升序 |
| `registerFact(fact)` | `render(ctx)`（`:319-321`） | `order` 升序 |
| `registerChart(chart)` | chain：`render(ctx)`（`:306-309`） | `priority` 降序 |
| `registerChartOverlay(overlay)` | `render(ctx)`；`interactive` 缺省 false（不吃指针，`:312-316`） | `order` 升序 |
| `registerChartToolbar(action)` | `icon` + `label` + `run(ctx)` + `active?`（`:331-336`） | `order` 升序 |

公共字段（`packages/dsh-invest/src/client/instrument/types.ts:257-268`）：`id`（**必须** `<plugin>:<local>`；`core:` 是核心保留）、`order?`、
`templates?`、`requires?`、`when?`。

- **id**：`packages/dsh-invest/src/client/instrument/registry.ts:32,114-116` 的同一个正则；不带命名空间、`requires` 不满足都在注册时**抛错**。
- **`templates` 过滤**：不给或 `'*'` = 所有模板；给数组 = 只在列出的模板 id 下出现
  （`packages/dsh-invest/src/client/instrument/types.ts:480-487`；用在 `instance.tsx:192` 与 `packages/dsh-invest/src/client/instrument/controller.ts:337`）。过滤的是**解析后的模板 id**，
  所以自带模板的插件要写自己的 `acme:foo` 或省略。
**一个完整的 tab 注册**（客户端半；`t` 是你自己的翻译函数）：

```tsx
export function apply(ctx: ClientCtx): void {
  ctx.inject(['invest'], (injected) => {
    const invest = injected.get('invest') as InvestWorkbenchServiceLike;
    if (!invest.features.includes('instrumentDetailSlots')) return;   // 老宿主：少一个 tab
    ctx.effect(() => invest.instrumentDetail!.slots.registerTab({
      id: 'acme:fund-flow',              // 必须 <plugin>:<local>；不带命名空间注册时抛错
      title: () => t('acme.fundFlow'),   // thunk 才跟随语言
      icon: (size) => createElement(Activity, { size }),
      order: 60,                         // 缺省 100
      templates: ['stock'],              // 省略 / '*' = 所有模板
      when: (ctx) => ctx.target.instrumentId.startsWith('tencent.sh:'),  // 每次渲染求值；抛错按隐藏
      render: (ctx) => createElement(FundFlow, {
        instrument: ctx.target,          // InstrumentDetailTarget：instrumentId / code? / provider? / market? / assetClass?
        visible: ctx.visible,            // false 时必须停订阅
        onOpen: ctx.openSymbol,          // 换标的
      }),
    }), 'acme:fund-flow-tab');
  });
}
```

tab 正文要拿自己的数据只有两条路：`ctx.market`（只读行情端口）或浏览器半 `ctx.invest.data`
（dataset 订阅）。**没有「tab 专属取数面」**，所以一块 JSON 卡片的正路是先注册 dataset，
再在 tab 里订阅它（[`07`](./07-dataset.md) §8）。

- **`when`**：每次渲染求值，抛错按隐藏处理并 `warn`（`instance.tsx:191-197`；
  tab 的 `when` 在 `packages/dsh-invest/src/client/instrument/controller.ts:339-346`；filter 抛错只忽略这一条，`packages/dsh-invest/src/client/instrument/controller.ts:348-355`）。
  tab 解析用的 ctx **没有 `quote`**（`packages/dsh-invest/src/client/instrument/controller.ts:300-326`），别按价格决定 tab 是否出现。
- **`core` 标记**：`core: true` 必须配 `core:` id，反之亦然，否则注册抛错（`packages/dsh-invest/src/client/instrument/registry.ts:132-138`）；
  `core` tab 还要模板 `defaults.tabs` 列出（`packages/dsh-invest/src/client/instrument/controller.ts:337-338`）。**插件不要设置它**。

### 7.3 · `DetailContext` 里能用什么

字段：`instrument/types.ts:223-254`；由 `instance.tsx:146-182` 构造（渲染用），tab 解析另有一份
`packages/dsh-invest/src/client/instrument/controller.ts:300-326`。

| 字段 | 说明 |
|---|---|
| `target` / `symbols` / `quoteHint?` | 标的与横向序列；`quoteHint` 是主表先拿到的价格 |
| `quote?` | ticker 投影（`detailQuoteOf`，`instrument/quote.ts:16-39`）；渲染期才在（`instance.tsx:141-145`） |
| `locale` / `template` / `variant` / `tab` | 语言、模板 id、`page/pane/dock`、当前 tab |
| `visible` | 可见性；**false 时停掉自己的订阅** |
| `sections` | `news` / `announcements` / `profile` 三段状态（`shared/detail.ts:21`；`DetailSectionState` 是 `loading|ready|empty|error` + `data/asOf/stale/message`，`detail-model.ts:23-34`） |
| `market` | 只读行情端口（与图表贡献同一个 `MarketApi`） |
| `colors` / `chrome` | 涨跌色与返回/搜索/翻页开关 |
| `setTab` / `openSymbol` / `refresh` / `back` / `search` / `pager` / `loadMore` / `attachChart` | 实例动作 |
| `toast(message, kind?)` | 当前装配里落到 `log.warn`（`packages/dsh-invest/src/client/index.ts:301`）——**不是可见的 toast**，别拿它当用户反馈 |
| `headerSlot?` / `tabTitle?` | 只有 dock 变体/自定义 tab 条用 |

### 7.4 · 注册纪律

- **注册放 `ctx.effect`**：disposer 撤销插槽/模板；不放会在重挂后留下第二条。
- **不要用 `entrySeated` 查详情插槽**：它只读宿主的 `ctx.slots.entries(name)`（`packages/dsh-invest/src/client/services.ts:43-57`），
  而详情插槽是核心自己 `createRegistry` 的账本（`packages/dsh-invest/src/client/index.ts:284-287`），永远查不到。
  去重靠注册表自己的「同 id 抛错」；要防自家人重复注册就先看 `slots.snapshot()`。
- `templates` / `slots` 在核心 `apply` 里各建一份（`packages/dsh-invest/src/client/index.ts:278-287`），所以同一份 core 上二次注册
  同 id 会抛错——先 dispose 再注册。

## 8 · 其它两个小面

- `providerConfigPanels.register({ id, component })`：自定义配置面板，props 与通用表单同一份视图
  （`shared/provider-config.ts:92-113`）。⚠️ `id` 要等于 **provider 配置后端的 id**（不是包名；
  编辑面按 `panel.id === view.id` 匹配，`client/components/provider-settings.tsx:270`），
  例如 binance 的两张卡是 `binance` / `binance-testnet`（`integrations/dsh-invest-provider-binance/src/index.ts:255-258`）。
  这一面不在 `features` 里，只能 `typeof` 探测。
- `data.subscribe(dataset, params, onData, onError?, onStatus?)`：dataset 的推送面
  （`client/data-api.ts:38-71`）。**没有 `read`** —— 读是宿主的事；另有 `refresh`/`peek`/`status`。
- `onboarding.request()`：请求重开首次引导（`client/onboarding-request.ts:14-20`）。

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
它是 seam 上的**可选**成员（`packages/dsh-invest/src/client/invest/types.ts:280-285`），
能力位 `pages` 同时在 `features` 里（`client/invest/service.ts:125-126`）。

| 方法 | 用途 |
|---|---|
| `register({ kind, title?, component, actions?, sharedId? })` | 注册一种页面，返回 disposer；**同 kind 再注册抛错**（复用 `shared/registry.ts`） |
| `open({ kind, params, title?, sharedId? })` | 压栈，返回 entry id；**未知 kind 抛错**，不静默失败 |
| `back()` / `closeAll()` / `top()` / `stack()` / `subscribe()` | 退栈与观察面 |
| `registration(kind)` | 渲染期取注册；被撤后 undefined（渲染器据此不画） |
| `setSeat()` / `seat()` | 由核心的 `InvestPage` 调：这个栈画在哪个席位 |

三条硬规则：

1. **栈只画在右栏 tab 里。** `PageSeat` 是 `'tab' | 'main'`（`shared/pages.ts:11-12`），但核心
   只在 tab 席位挂 `PageStackView`（`client/components/invest-tab.tsx:328,406-414`）。从左栏全局面板压栈 =
   压进一个没在渲染的栈，表现是「点了没反应」。market 插件的取舍逐字写了这条
   （`packages/dsh-invest-market/src/client/index.tsx:152-154`）：全局面板里改用窗口级浮层。
2. **老宿主没有 `pages` 时降级，不抛。** 形状再证（`typeof pages?.register === 'function'`），
   没有就退回窗口级/浮层。现成写法：`packages/dsh-invest-market/src/client/services.ts:54` 的 `pagesOf`。
3. **注册在 `ctx.effect` 里，并且 catch。** 同 kind 冲突是抛错（和窗口注册表同一条规则）；
   一个页面注册不上，不该让同一个 `apply` 里的其它面也挂掉。

页面**自己画 header**：`PageHeader` 由 `dsh-invest/client` 导出
（`packages/dsh-invest/src/client/pages/page-header.tsx:17-56`），返回键的无障碍文案走字典
`pageStack.back`。`PageRenderProps` 给 `params / back / t / locale / sessionId / workspace / sharedId`
（`client/invest/pages.ts:30-40`）。

`kind` 用 `<plugin>:<local>`：核心是 `instrument`、首页是 `home-card`
（`packages/dsh-invest-home/src/client/index.tsx:514-519`）、market 是 `market:instrument`
（`packages/dsh-invest-market/src/client/pages/market-instrument-page.tsx:27`）。`sharedId` 是入口卡片标题 ↔ 页面标题的
Motion `layoutId`，不做共享元素就留空。

最小写法（首页卡片页是完整先例：`packages/dsh-invest-home/src/client/index.tsx:512-522`）：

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

Esc、焦点归还、滚动都在栈里（`client/pages/page-stack-view.tsx:63-88`），页面里**不要**再写一份。

## 11 · 执行会话页签（executor session tabs）

给**打开中的执行会话**加一个 tab。它和 §10 的整页栈、§3 的图表接缝不是一层：
页签坐在会话标题下的 tablist 里，正文只拿只读快照，**不取数、不提交、不轮询**。

契约在 `dsh-invest-executor-ui`（`export * from './session-tabs.ts'`，主出口可用）：
`packages/client/dsh-invest-executor-ui/src/session-tabs.ts:72-125`、`packages/client/dsh-invest-executor-ui/src/types.ts:114-151`。

| 符号 | 用途 |
|---|---|
| `registerExecutorSessionTab({ id, label, order?, component })` | 注册一个页签，返回幂等 disposer；同 id 重复注册**抛错** |
| `executorSessionTabs()` | 当前快照，按 `order` 升序、平手按注册顺序；变更之间引用稳定 |
| `subscribeExecutorSessionTabs(listener)` | 注册/撤销通知；session-ui 用 `useSyncExternalStore` 订阅 |
| `ExecutorSessionTabContribution` | 贡献形状（下表） |
| `ExecutorSessionTabProps` | 正文入参：`{ view, selectedAccountIds, stats? }` |

| 字段 | 规则 |
|---|---|
| `id` | **`<plugin>:<local>`**，两段小写字母/数字/`-`（`^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$`）。它是跨 bundle、跨重挂的身份；改一个字会在重挂后多出一个页签 |
| `label` | **非空最终文案**，不是字典 key。provider 自己决定中英；换语言要**先撤后注**（见下） |
| `order` | 升序；内建五页是 0/10/20/30/40，缺省 100。平手按注册顺序 |
| `component` | `ComponentType<ExecutorSessionTabProps>`；切到它时由 session-ui 挂载，切走即卸载 |

最小写法（真实先例：`packages/dsh-invest-executor-context/src/client/index.tsx`，两个页签）：

```tsx
import {
  executorSessionTabs, registerExecutorSessionTab, type ExecutorSessionTabProps,
} from 'dsh-invest-executor-ui';
import { createElement, type ReactElement } from 'react';

const TAB_ID = 'acme:depth';
// 组件身份只造一次：换语言重注册时 React 不会把正文状态整棵重挂。
const Tab = (props: ExecutorSessionTabProps): ReactElement => createElement(DepthTab, props);

export function apply(ctx: ClientCtx): void {
  ctx.effect(() => {
    // 别的挂载（HMR、第二个 bundle）已经注册过时不再抢；失败开放。
    if (executorSessionTabs().some((tab) => tab.id === TAB_ID)) return;
    try {
      return registerExecutorSessionTab({
        id: TAB_ID, label: '盘口深度', order: 25, component: Tab,
      });
    } catch (error) {
      // 同 id 竞争是唯一的失败面；不要让一个页签拖垮同一次 apply 的其它注册。
      console.warn(`[acme] executor tab 注册被拒：${String(error)}`);
    }
  }, 'acme:executor-tab');
}
```

### 页签出现在哪里

内建五页（对话/轨迹/交易详情/订单历史/成交历史）留在 tablist 里；**插件页签收进 tablist
末尾的 More 菜单**（`ViewTabs` 用 `component !== undefined` 区分内建与插件，不猜 id）。
当前插件页签在 More 里带勾、More 触发器高亮；活动插件页签被撤销后，session-ui 自动回退
「对话」。所以不要在插件里再画一个 tab 条，也不要指望它占一个固定的 tablist 槽位。

### 生命周期与语言

- **注册放在 `ctx.effect` 里**；disposer 会撤销页签。页面已经打开时注册也有效
  （registry 通知 → session-ui 重渲染）。
- **换语言**：`label` 是注册时求值的字符串。用本地 `t` 重新求值后，先 `dispose()` 再
  `registerExecutorSessionTab` 一次；**复用同一个 `component` 引用**，正文的筛选/滚动状态
  才不会丢。先例的 `createLocaleHub().subscribe(sync)` 就是这条。
- 语言服务是**可选**的：`ctx.inject(['locale'], …)` + 形状再证，缺席时用本地字典
  （`createLocaleHub` / `DICT_ZH|EN`）；不要把 `locale` 写进静态 `inject`。
- `entrySeated()` 是 **slots** 的二次挂载判据，不要拿来查这张表；这张表的重复由
  `executorSessionTabs()` 的存在性 + `register` 的抛错负责。

### 正文里能做什么

- 只读 `props.view`（`ExecutorSessionView`）与 `selectedAccountIds`；账户汇总需要时读
  `props.stats?.[accountId]`，缺席就回退 view 里的字段。
- **不要**在页签里提交动作、打开自己的轮询或写 session 文件；提交仍走 composer dock，
  实时快照由 session-ui 轮询传入。页签只是「这一页怎么读」。
- 数据为空要有**可断言的空态文本**；不要画一个永远转圈的占位。
- 样式按 §9：每个顶层选择器 `.dsh-invest-*`，容器查询，主题令牌带 fallback。
- 包需要客户端半（`lib/client.js`、banner、`dsh.client.platform = "web"`），见 §13。
  `dsh-invest-executor-ui` 放在 **`devDependencies`**（构建时会被打进你的 client 产物；靠
  `globalThis` 上的 Symbol 与核心/其它插件共享同一张表），不是核心的运行期 import。

### 验证

```ts
// 单测：注册 → 打开会话 → 切到页签 → 正文拿到 view/筛选
dispose = registerExecutorSessionTab({ id: 'acme:depth', label: '盘口深度', component: DepthTab });
// 再渲染 SessionShell，断言 More 菜单里有这一项、切过去后正文出现
dispose();
```

真实页面走 e2e（[`writing-e2e-ui-checks`](../../writing-e2e-ui-checks/SKILL.md)）：
打开执行会话 → More → 点你的页签 → 断言正文里的真实文本 / 计数，截图自己看过。

## 12 · 插件详情页（`plugins.*` 席位 + `PROVIDER_CATALOG`）

宿主插件页里「一个 bundle / 一行 provider」的详情内容由**席位**贡献，一共五个：

| 宿主席位 | 什么时候用 | 注册形状 |
|---|---|---|
| `plugins.detail.actions` | 详情页 header 的动作（核心的「打开投资面板」在这里） | `register({ name, id, locale })` |
| `plugins.detail.badge` | 标题旁的短标签（**list** 席位，按 subject 自己认领） | `register({ name, id, locale })` |
| `plugins.bundle.config` | 一个 bundle 的配置区（核心在这画 workbench 总览） | `register({ name, key: bundle, locale })` |
| `plugins.row.config` | 每个 provider 的行页（key 是 `bundle#package`） | `register({ name, key, locale })` |
| `plugins.detail.section` | 正文末尾的分区（**list** 席位，按 subject 自己认领） | `register({ name, id, locale })` |

⚠️ **`detail.*` 是 list 席位、`bundle/row.config` 是 keyed 席位**，两者的去重判断也不同：
list 用 `entrySeated(ctx, name, id)`；keyed 用 `entrySeated(ctx, name, key)`（key 必须与
宿主算出来的 key 一致：`<bundle 包名>#<row id>`，而本仓库的 patch 行 `id === name === 包名`，
例如 `integrations/dsh-invest-provider-binance/cordis.patch.yml:9-10`）。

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

出入：`packages/dsh-invest/src/client/plugin-page.tsx:799-870`。宿主的席位声明可以对着看：
`references/deepseek-harness/packages/experimental/client-ui-cot-translation/src/client/mount.ts:105`
（同一个 `plugins.bundle.config`，一份「bundle 给自己加表单」的完整先例）。

**provider 插件通常不写这段代码**：核心的 `installPluginPage` 按 `ALL_PROVIDER_PACKAGES`
自动给每个包注册行页，且 workbench 与单装两种组合都覆盖（`plugin-page.tsx:858-870`）。
你要做的是**把包登记进那张表** —— `packages/dsh-invest/src/client/provider-catalog.ts`
（`ProviderCatalogEntry`，`:25-48`）：

- `package` / `title`（双语）/ `group`（`a-share` `global-equity` `crypto` `prediction` `news`
  `discovery` `workbench` 七个之一，`:13,61-69`）/ `order`（组内顺序）
- `chips`：行里标的能力（`quote` `catalog` `detail` `news` `filing` `rank` `profile`
  `trading` `community` `snapshot` `index` `fundamental`，`:16-22`）
- `summary`（一句话）/ `coverage`（覆盖说明）/ `docs`（GitHub 包目录）
- `configurable: true`：**只有它为 true，行页才去读 `providerConfigs` 并画字段**
  （`plugin-page.tsx:621-623,692-696,712-716`）。注册了 `provideProviderConfig` 的包**必须**置 true，
  否则 Token 只出现在「投资设置」里，插件页永远是 `providerPage.noFields`。
  板子上的齿轮也按它出现（`plugin-page.tsx:413-420`）。
- `appOnly: true`：只在首页/自己的路由里工作、不注册任何 invest 数据面（目前是 Viben）。
  它让管理板把它算作「在跑」，状态行说「首页应用」而不是「未注册」（`plugin-page.tsx:310-311,347,672-673`）。
- `chips` 的词表是**封闭的**（`ProviderChip`，`provider-catalog.ts:16-22`）。加一个新词要同时改
  `ProviderChip` 类型与两本字典的 `chip.*`（英文那份是 `satisfies DictKey`，少一条是编译错误）。

这张表现在是 **26 个数据源**（`:72`，`PROVIDER_CATALOG`）**+ 6 个工作台组件**
（`:347`，`WORKBENCH_COMPONENTS`）；`catalogEntryOf` 两张表都查（`:365-368`），
`ALL_PROVIDER_PACKAGES` 只由数据源那张表派生（`:357`），`CONFIGURABLE_PROVIDERS` 现在 8 个（`:360-362`）。

宿主的徽章/分区里也能数这两类东西（`plugin-detail.tsx`），但**数据源仍只有一处**：
`/provider-status`。

状态行同时数**两类东西**（`plugin-page.tsx:562-566`）：

| 状态 | 来源 | 谁需要 |
|---|---|---|
| `{count} 个行情源` | `ProviderStatusEntry.venues` | 有 venue 的包 |
| `{count} 个数据面` | `ProviderStatusEntry.datasets` | 榜单 / 快照 / 指数成分这类**只有 dataset** 的包 |

⚠️ 所以注册 dataset 时**必须带 `plugin: <包名>`**（venue 的 manifest 同理，
`shared/invest/manifest.ts` 的 `plugin` 字段）。不带的表现不是报错，而是插件页那一行
「未注册（可能已停用）」—— 数据面明明在跑，页面上却什么都没有。`/provider-status` 就是按
这三处 `plugin` 归属建表的（`shared/provider-status.ts:25-38`）。

漏登记的后果**不是报错**，是产品面缺一块：管理板只画 `PROVIDER_CATALOG`（`plugin-page.tsx:305`），
行页也只按 `ALL_PROVIDER_PACKAGES` 注册（`:858-870`）——没登记的包**不会出现在分组板里、也没有
自己的行页**（宿主的默认行页），因此没有 chips / coverage / docs / 齿轮。
徽章/分区仍会按 `/provider-status` 给出「未注册」或已注册的读数（`plugin-detail.tsx:89-126`），
但它替代不了分类信息。`ALL_PROVIDER_PACKAGES` 由这张表派生（`provider-catalog.ts:357`），
登记一处就同时得到分组行与行页。

开箱装的自检会**双向对账**：`apps/dsh-invest-workbench/scripts/verify.mjs` 拿着
`dependencies` 里的每个 `dsh-invest-provider-*` 去这张表里找，漏一个就红
（`插件页分类表` 那两行 ✓，`apps/dsh-invest-workbench/scripts/verify.mjs:218-241`）。所以「新加 provider 忘了登记」现在会在 CI 上被抓住。

⚠️ 这张表有**计数断言**（`packages/dsh-invest/tests/client/plugin-page.spec.tsx:842-848`，
另有摘要 `Sources: 26` 与 26 行数据源：`:535,595`）：数据源总数、`WORKBENCH_COMPONENTS`（6）、
`CONFIGURABLE_PROVIDERS`（8）、分组集合。新增一个 provider 要一起改，并且只跑那一个 spec 文件（别跑全量）。

## 13 · 有客户端半的包要多做四件事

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
