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

契约：`packages/dsh-invest/src/client/invest/types.ts:200-236`。

| 注册 | 何时用 | 你要给什么 |
|---|---|---|
| `registerDataView` | **默认选它** | `request(state): DataRequest` + `component(props)` —— 取数、缓存、单飞、三态、重试都由核心负责 |
| `registerWidget` | 不取数、或自己管数据的块 | `component(props)`，`props` 里有 `visible` |
| `registerWindowType` | 一种可以多开的窗口 | `component` + 可选 `singleton`/`geometry`/`caps`/`instrumentAware` |

`DataViewProps`（`client/invest/types.ts:184-198`）的三态是 **`loading | ready | unavailable`**，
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

`InvestNavEntry`：`packages/dsh-invest/src/client/invest/nav.ts:49-70`；`list()` 按 `order` 稳定排序。
`nav.show(id)` 可用代码切页（没有宿主时返回 false）。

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

## 10 · 有客户端半的包要多做四件事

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
