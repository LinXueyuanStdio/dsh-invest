# 图表页与标的详情页拆包：包体积与启动

Status: proposed
日期：2026-12-02
范围：`packages/dsh-invest` 浏览器半的图表页、标的详情页；新增
`packages/dsh-invest-chart`、`packages/dsh-invest-instrument-detail` 两个包。
host 数据面（`/charts*`、`/detail*`、图库存储、detail 合并）本期留在核心。

## 1. 结论

1. **DSH 的客户端插件不会因为拆包而晚加载。** 所有非 script-isolated 的
   `dsh.client` entry 都在启动时进 application batch，由宿主页 preload；`immediately`
   只决定 stage-one 预取，不改变「启动时全部到达并 import」。因此拆包本身不省启动。
2. 真正省启动只有一条路：**薄入口 + 包内 `require.async` chunk**。入口只注册导航、
   页面/浮层席位和动作，页面组件树与重型依赖在第一次打开时取回。`dsh-invest-market`
   与 `dsh-invest-watchlist` 已经按这条做，可以直接复用。
3. 体积大头不是页面源码，而是页面拖着的运行时：`@luxalgo/vela` 约 2.0 MB、
   CodeMirror 约 0.55 MB、图表/详情 CSS 与 i18n 若干。只搬 `chart-page.tsx` 与
   `instrument/*`，核心包几乎不会变小。
4. 边界按「**数据与契约留核心，渲染进包**」切：核心保留 `/charts*`、`/detail*`
   与所有注册表；图表包只拿 Vela 渲染、图表页外壳与脚本编辑器；详情包只拿详情视图
   与页面外壳。
5. 两个包都不静态 import 核心运行期；核心也不静态 import 它们。二者通过
   `ctx.invest` 的注册面与 `investActions` 服务互相发现，缺包时降级。

## 2. 现状测量

`packages/dsh-invest/lib/client.js` 构建产物 5.78 MB，按输入拆分：

| 组成 | 体积 | 说明 |
|---|---:|---|
| `@luxalgo/vela`（含 zh-Hans locale） | 1.99 MB | 图表页、详情内嵌图、执行器订单图、权益曲线、通知 toaster |
| `@codemirror/*` | 约 0.55 MB | 只在图表设置里的脚本编辑器用 |
| `src/client/styles.ts` | 478 KB | 18.8k 行；图表段从 `/* ---------- 图表页 ---------- */` 起，详情样式另有一段 |
| 核心 i18n（zh+en） | 约 190 KB | `chart.*` / `chartTabs.*` / `layouts.*` / `detail.*` / `vela.*` 合计约 240 个 key |
| 其余 | 约 3.0 MB | 工作台、执行器 UI、自选、首页等 |

Vela 进入核心的入口不止图表页：`notifications.ts` 顶层 import
`@luxalgo/vela`、`@luxalgo/vela/ui`、`@luxalgo/vela-ui/toast`；执行器的
`executor-order-chart.tsx`、`session-equity-chart.tsx` 也用 Vela。**这些消费者不迁走，
Vela 就带不走。**

按当前构成，两个包落地后核心 `lib/client.js` 的目标是 2.6–2.8 MB；图表 chunk 约
2.4–2.6 MB，首次打开图表页时加载；详情 chunk 约 0.3 MB（不含 Vela，图表复用图表包）。

## 3. 包边界

### 3.1 核心 `dsh-invest`

保留：

- **host 数据面**：`src/host/charts/*`、`src/host/document/*`、`src/host/detail/*`、
  `src/host/detail-chart-store.ts`、`/charts*`、`/detail*`、`/detail-chart*` 路由；
  `chart.*` 宿主动作。理由：这些是文件/上游数据，后台会话与 CLI 不依赖页面存在。
- **客户端契约与注册表**：`ctx.invest`（`nav`、`pages`、`watchlist`、`quotes`、
  `data`、`instrumentDetail` 的模板/插槽注册表、`charts` provider 注册表、
  `chart` 贡献注册表）、`investActions`（host/client）、`investIndicatorEngines`。
- **共享纯模型**：`shared/document.ts`、`shared/charts.ts`、`shared/detail.ts`、
  `shared/invest/identity.ts`、`shared/invest/timeframe.ts`、`shared/market/ids.ts`。
- **平台工具**：`shell`（会话头、settings、trading、`documentsFor`、`charts`、绑定、
  display 事件）、`diagnostics`、`notifications`、`panel-visibility`、`color-scheme`、
  `use-data-need`、`mux/needs`、`detail-api`、`detail-stream`、`detail-bars`、
  `catalog-api`、`symbol-catalog`、`symbol-search-panel`、`PageHeader`、motion、
  `PreferencesDialog`、执行票据与订单面板（执行会话页也在用）。
- **动作定义**：`chart.screenshot`、`detail.open/close/state/set_tab` 的注册留在
  核心，执行体委托给注册进来的运行时；包缺席时如实回 `client-unavailable`。

### 3.2 `dsh-invest-chart`

- 图表页：`chart-page.tsx`、`chart-tabs-page.tsx`、`chart-quick-switch.tsx`、
  `chart-avatar.ts`、`charts-tab-strip.tsx`、`charts-menu.tsx`、
  `import-chart-dialog.tsx`、`all-charts-dialog.tsx`、`chart-empty-state.tsx`、
  `layout-dialog.tsx`、`use-change-toast.ts`。
- Vela 运行时：`chart/vela-controller.ts`、`controller.ts`、`extensions.ts`、
  `contributions/`（adapter/install/seams/market/marks/api）、`drawings.ts`、
  `alternatives.ts`、`config-theme.ts`、`theme.ts`、`vela-locale.ts`、
  `layout-presets.ts`、`order-chart.ts`、`order-chart-model.ts`、`order-panel.ts`、
  `equity-chart.ts`、`candle-overlay.ts`、`prediction-*.ts`、`symbol-search/panel.ts`、
  `stock-detail-panel.ts`。
- 详情内嵌图：`instrument-detail-chart.tsx`、`detail-chart-state.ts`、
  `detail-preload.ts`、`detail-vela-colors.ts`；通过
  `ctx.invest.instrumentDetail.slots.registerChart()` 注册，详情包不反向依赖它。
- 执行器图表：`executor-order-chart.tsx`、`session-equity-chart.tsx`，通过核心的
  `chartRuntime` 注册面提供（见 §4.2）。
- 依赖：`@luxalgo/vela`、`@luxalgo/vela-ui`、`codemirror`、`@codemirror/*`。
- 入口只做：注册 `nav` 的 `chart` 项（component 是懒加载壳）、注册
  `chartRuntime`、注册客户端动作（chunk 到达后）、订阅 chart activation。

### 3.3 `dsh-invest-instrument-detail`

- `instrument/*`（types 除外）、`pages/instrument-page.tsx`、`detail-model.ts`、
  `detail-bars.ts`、`detail-format.ts`、`detail-section-body.tsx`。
- 入口只做：注册页面 kind `instrument`（懒加载壳）、注册 `shell.overlay` 的详情席位、
  向 `ctx.invest.instrumentDetail` 提供实例工厂、注册内置模板与详情 i18n。
- 图表作为贡献消费：详情页渲染 `snapshot().charts`；没有图表包时该区域为空，
  不报错。

### 3.4 留在核心、两个包共享的

`detail-api`、`detail-stream`、`mux/port` 与 `mux/needs` 是数据面；`detail-bars`
把详情数据接成 `MarketApi`，图表贡献也用同一条。它们留在核心并从
`dsh-invest/client` 值导出，两个包共用一份。

## 4. 需要新增/调整的抽象

### 4.1 客户端平台出口

子插件现在不能 value-import 核心源码。两个包需要的平台能力必须从
`dsh-invest/client`（运行期外部模块）显式导出，类型继续走
`dsh-invest/client/service`：

- `getShell()`（或窄化后的 `clientPorts()`）：settings、trading、`documentsFor`、
  `charts`、`onDisplayApplied`、`getBinding`。
- `getSessionId`、`withSessionHeader`、`reportToHost`、`showToast`/`dismissToast`、
  `observePanelVisibility`、`translateWith`/`fallbackTranslate`、`useDataNeed`、
  `entrySeated`、`currentInvestService`、`PreferencesDialog`、`ErrorBoundary`。

导出面按「两个包实际用到」逐项加，不做一个大而全的 SDK。`getShell` 如果直接导出，
在文档里写明：它返回的是单例，子插件只读，不改写 shell 状态。

### 4.2 图表运行时注册面

Vela 离开核心后，核心自己的执行器订单图与权益曲线没有渲染器。在 `ctx.invest` 上加
一个可选的运行时注册：

```ts
interface InvestChartRuntime {
  readonly ExecutorOrderChart: ComponentType<...>;
  readonly SessionEquityChart: ComponentType<...>;
  /** chart.screenshot 的执行体；页面没挂载时返回 undefined。 */
  screenshot?(): Promise<string | undefined>;
  controller?(): unknown;
}
// 注册面：同 id 覆盖/抛错由实现定；返回 disposer。
ctx.invest.registerChartRuntime(port: InvestChartRuntime): () => void;
ctx.invest.chartRuntime?: InvestChartRuntime;
```

图表包在薄入口里注册一个**懒组件**（内部 `require.async` 自己的 chunk）；核心页面
渲染时取 `chartRuntime`，缺席就画占位并停掉相关交互。注册面只此一个，不再为
订单图/权益曲线各开一个服务。

### 4.3 详情实现反转

核心保留 `instrumentDetail` 的**注册表与面**（模板、插槽、`open/close/focused`），
但实例工厂由详情包提供：

- 核心建 `templates`、`slots`、`persistence` 与 face 代理；`open()` 在实现未到位时
  返回 false。
- 详情包调用 `ctx.invest.instrumentDetail.provide({ create })`，`create` 内部懒加载
  自己的 chunk 并建实例。
- 详情包注册页面 kind `instrument`（与 `openInstrument` 的 kind 常量一致）与
  `shell.overlay` 的详情席位；核心删除这两个注册。
- 核心的 `openInstrument` 不改签名；实现缺席时返回 false，调用方（首页、自选、
  行情、画布、执行器）必须把 false 变成一句可读提示，不能静默。

### 4.4 图表贡献面

`ctx.invest.chart` 的**注册表留核心**：它是公开契约，第三方插件（指标引擎、画法、
侧栏面板）以后要能只依赖核心就注册，不能让它们被迫装图表包；Vela 的
adapter/install/seams 随图表包走。图表包安装 Vela 时把注册表里的描述符编译成 Vela
的注册项；没有图表包时注册表只是装着描述符，没人渲染。

### 4.5 动作

host 与 client 的 `investActions` 都是现成服务（`src/host/actions/invest-actions.ts`、
`src/client/shell.ts`）。`chart.screenshot`、`detail.*` 的动作名与 schema 留在核心，
执行体改成调用注册面；包缺席时 `client-unavailable`/`ui-not-ready`，不是 404。
宿主动作上的 `autoOpen: 'chart'` 需要在目标页面未注册时降级到当前可用页面，不能
把会话切到一个空路径。

### 4.6 路由

`/dsh-invest` 前缀在 `webServer` 里只有一个属主，重复注册直接抛错。本期
`/charts*`、`/detail*` 留在核心，两个新包不碰 HTTP，避免路径贡献协议。若后续把
host 半也迁走，先加 `ctx.invest.http.register(segment, handler)`，由核心的
`/dsh-invest` 处理器分派，路由清单与 404 仍由核心生成。

### 4.7 共享模型与值导入

`ChartDocument`、`ChartSummary`、`DetailSection`、identity 同时被 host 与 client
使用。短期全部留核心：数据面还在核心，搬走会制造 host→包 的反向依赖。子插件按
现有纪律 `import type`；需要运行期常量（`DEFAULT_CHART_DOCUMENT`、`openedCharts`、
`symbolOfInstrument`）时，核心要么值导出，要么新增一个纯值子路径（照
`dsh-invest/identity` 的形状），不能复制第二份。

### 4.8 样式

- 图表与详情 CSS 从 `src/client/styles.ts` 按选择器整段搬进各自包的 `styles.ts`，
  由 chunk 首次挂载时 `ensureStyles()` 注入；核心样式表不再包含这些选择器。
- 类名保持 `.dsh-invest-chart-*` / `.dsh-invest-instrument-*` 前缀；跨包同名类不会
  被单包构建检查发现，需要一条跨包类名清单检查。
- 继续用容器查询；`container-type` 会成为 `position: fixed` 后代的包含块，浮层仍
  portal 到 `document.body`。

### 4.9 i18n

- 核心字典只留跨面文案（`nav.chart`、`nav.chartDescription`、导航浮层、错误/重试）。
- 图表包、详情包各持自己的 `i18nZh.ts` / `i18nEn.ts`，命名空间分别是
  `dsh-invest-chart`、`dsh-invest-instrument-detail`，在 chunk 到达时注册。
- 导航标题在薄入口里就要能显示，所以这些 key 留核心；页面内部 key 不许再回读核心
  字典。`tests/build/client-i18n-keys.spec.ts` 的扫描面扩到两个新包。

### 4.10 懒加载契约

薄入口 + `lib/client.chart.js` / `lib/client.instrument-detail.js`：

- banner 用 `clientChunkBanner(pkg.name, 'client.chart.js')`，父 bundle 只出现一次
  `require.async('./client.chart.js')`。
- 加载壳给 loading/error/retry 三态（照 `LazyMarketSurface`），成功后模块级缓存，
  同页并发共用一次请求。
- `verify.mjs` 断言父 bundle 走 `require.async`、chunk banner 的包名/文件名、chunk
  里没有 `dsh-invest` 运行期 import。
- 可选优化：导航悬停时预取，用户点下去时 chunk 已到；不做启动时预取。

## 5. 处理步骤

1. **基线**：加一个产物体积报告脚本（按输入分组）与「核心产物不得含
   `@luxalgo/vela`/`codemirror`」的门禁；记录当前 5.78 MB 与首屏注入的 CSS 字节。
2. **去 Vela 化核心通知**：`notifications.ts` 改成不依赖 Vela 的轻量 toaster（保留
   `showToast`/`dismissToast`/`showDetailToast` 签名与配色语义）；否则 Vela 永远
   留在核心。
3. **图表包**：按 market 模板建包；先搬 Vela 运行时 + 图表页 + chunk，再删核心
   注册；把执行器订单图/权益曲线接到 `chartRuntime`，核心页面加占位。
4. **详情包**：搬详情视图与页面；实现 face 反转、overlay 席位、页面 kind；把
   `openInstrument` 的 false 接到提示。
5. **清理消费者**：watchlist「在图表打开」、画布 `openPage('chart')`、首页/行情的
   详情入口、onboarding 的图库读取、宿主动作 `autoOpen`。
6. **构建与发布**：依赖从核心移到图表包；`files` 加 chunk；workbench 的
   `cordis.patch.yml` 与 `dependencies` 双向加行；`release:order` 确认核心先发、
   详情不依赖图表包版本；e2e 增加「未装图表包」「未装详情包」两条降级用例。

## 6. 验收

- `lib/client.js` ≤ 3 MB，且不含 `@luxalgo/vela`、`codemirror`、`client.chart.js`、
  `instrument-page` 的字符串。
- 首屏网络请求里没有两个 chunk；第一次打开图表页/详情页才各请求一次；第二次打开
  不再请求。
- 图表页：切图先 flush、文档失败用默认文档、截图动作可用。
- 详情页：首页/自选/行情/画布/`detail.open` 五条入口都能打开；插件注册的 tab
  仍在；`detail.chart.*` 动作仍能拿到 chart port。
- 缺图表包：执行器订单图显示占位，`chart.screenshot` 回 `client-unavailable`，
  面板落到当前可用页；缺详情包：`openInstrument` 返回 false 且界面有提示。
- `pnpm --filter dsh-invest-chart run check:all`、`dsh-invest-instrument-detail`
  各跑自己的链；核心只跑受影响的那部分测试（按仓库约定）。
- e2e 截图人工看过。

## 7. 风险

- **初始化顺序**：详情 face 的 `provide` 晚于 `ctx.invest` 提供；`openInstrument`
  可能在包 apply 之前被调用。代理必须允许「先开放、后填实现」。
- **重复注册**：迁移期核心与包同时注册 `chart` 导航项、`instrument` 页面、
  详情席位都会抛错。全量迁移按仓库约定不做兼容分支，必须同一次改完。
- **Vela locale**：`registerLocale` 只能注册一次；两个 chunk 各自 import
  `vela-locale` 时要共用模块级守卫。
- **chunk 失败**：`verify.mjs` 的替身 window 没有真实网络；加载壳的 error/retry
  要在测试里注入可控 promise，不能只靠真实 e2e。
- **样式重复**：两个包各带一份 CSS 时，同名类会静默覆盖；前缀检查与构建期的
  「类名都有样式」检查要扩到包。
- **发布顺序**：chart/detail 都是 workbench 的组件；`release:order` 要求核心先上，
  两个新包之间本期没有依赖边（详情通过注册表拿图表），不要制造假的依赖。
