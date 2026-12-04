# 图表页「分时」设计（重写）

**Status:** draft（待评审）
**Date:** 2026-12-04
**范围:** 核心图表页（`nav.chart`）+ 东财 provider
**相关:** [个股分时：dataset + 详情页 tab](../plans/2026-11-27-symbol-intraday-tab.md)、
[分时与分钟级 provider 覆盖设计](2026-11-26-intraday-provider-coverage-design.md)

## 1 · 问题

图表 tab 的周期条是 Vela 的 `1/5/15/30/60/240/D/W/M`，没有用户熟悉的「分时」。
provider 已经有分时数据（东财 `trends2`：价格 + `f58` 均价 + 昨收 + 分钟量），
但图表页从没读过它；它只出现在行情页指数卡、详情页「分时」tab 和自选 spark 里。

同时，新图默认 pin 的周期 chips 是 `15/60/240/D/W`，1 分档默认不露面。

## 2 · 现有实现盘点（这次先看代码）

### 2.1 已经有的分时画法

`integrations/dsh-invest-provider-eastmoney/src/client/intraday-tab.tsx` 的
`TrendChart` 已经解决了分时图最容易做错的四件事，**应当作为新视图的基准**：

- **昨收中轴**：纵轴以昨收为中心上下等距（`scaleOf`），左轴价格、右轴涨跌幅，
  涨 2% 与跌 2% 的线离中线一样远；
- **按交易时段铺横轴**：x 是「第 i 分钟 / 该市场连续竞价分钟数」，午休被压缩，
  当前 10:00 只画左边一段；
- **量柱**：下方约 24% 高度画每分钟成交量；
- **五档网格 + 时间刻度**：首、25%、50%、75%、末五个时间点。

它**没有**：十字线/数据窗、按分钟涨跌给量柱上色、最新价轴标签、键盘/触屏操作。
这些正是「现代分时交互」要补的，而不是换一套渲染引擎。

### 2.2 已经有的数据与图表交互

- 东财 `trends2` 的单标的解析在 `integrations/.../src/host/trends.ts`（`ndays=1`、
  北京时间、空 `trends` 是合法空页），dataset `eastmoney:symbol-trends` 与
  详情页 tab 已用它；**时间戳是北京时间，港美股也一样**（`facets.ts` 的 `timeOf`）。
- `shared/venue-clock.ts` 有 venue 时钟（时区 + 多段 sessions + 节假日），
  `/sources` 的 `ProviderVenueInfo.clock` 已把它送到浏览器；A 股午休、港股午休、
  美股单段都在这里，**不需要再按市场写死分钟数**。
- 图表页（`chart-page.tsx`）是 Vela workspace：K 线、指标、画线、缩放、十字线、
  数据窗都是 Vela 的。分时如果做成 Vela 的图表类型/渲染层，就只能拿到价格 pane
  的自动缩放（不以昨收为中轴）、Vela 的真实时间轴（不压缩午休）、Vela 的十字线
  读数（OHLC，不是分时值）——三样都与分时相反。
- 标题页/详情页的 Vela 顶栏动作、`msg()` 文案、`refreshActions()`、容器查询样式、
  `client/session.ts` 的会话头、`/router/*` 的信封与错误码，都是现成可复用的。

### 2.3 结论

**分时不是一种 K 线周期，而是一张自己的图。** 把它做成独立的 React/SVG 视图，
按分时该有的方式画和交互；数据走新的 venue `intraday` 切面（provider 中立），
不复用东财的 dataset id。图表页只在「分时模式」下把 Vela 画布让出来。

## 3 · 现代分时交互规格

### 3.1 版式

```
┌──────────────────────────────────────────────────────────────┐
│ 贵州茅台 600519 · SH    ● 分时   K线        更新 14:59  ↻    │ 模式条
│ 1450.00  +12.30 +0.86%   均价 1448.2  昨收 1437.7  今开 1440 │ 事实条
│  最高 1455.0  最低 1439.2  成交量 2.31万手                    │
│ ┌──────┬──────────────────────────────────────────┬──────┐   │
│ │价格  │ 价格线 + 面积 / 均价虚线 / 昨收虚线        │  %   │   │
│ │      │                                          │      │   │
│ │      ├──────────────────────────────────────────┤      │   │
│ │      │ 分钟量柱（按分钟涨跌着色）                 │      │   │
│ └──────┴──────────────────────────────────────────┴──────┘   │
│  09:30      10:30      11:30/13:00      14:00      15:00     │
└──────────────────────────────────────────────────────────────┘
```

- 纵轴以昨收为中轴，左价格右涨跌幅；无昨收时退回数据范围、不画右轴。
- 横轴按 venue 时钟的 sessions 铺：A 股 `09:30–11:30, 13:00–15:00`（240 分钟）、
  港股 `09:30–12:00, 13:00–16:00`、美股 `09:30–16:00`。午休压缩，不画空白。
- 时间刻度由 sessions 生成：每段的首、中、尾；两段交界合并成一枚
  `11:30/13:00`。半日市照常画满全天，线早收在中间。
- 量柱按该分钟价格相对上一分钟的方向取涨/跌色（第一根按对昨收），
  比整日同色更容易读出抛压/买盘。
- 最新点画一个实心点 + 右侧价格标签（随价格轴位置）。
- 线上方不画额外图例：事实条已经回答「是什么/多少」。

### 3.2 十字线与数据窗

指针（鼠标/触屏/键盘）停在图上时：

- **竖线**吸附到最近的一分钟（按点的 x 位置，不是按像素平均）；
- **横线**吸附到该分钟的价格；
- 左轴显示价格标签、右轴显示涨跌幅标签、底轴显示时间标签；
- **数据窗**显示：时间、价格、涨跌幅、均价、成交量（没有均价/量的字段就不显示
  这一行，不补 0）；
- 数据窗跟着手指/指针走，靠近边缘时翻到另一侧，不超出容器；
- 鼠标离开隐藏；触屏抬手后保留到下一次点击（可读数字），点空白处消失；
- 键盘：图可聚焦，←/→ 移动一分钟，Home/End 到首/尾，Esc 关闭；数据窗是
  `aria-live="polite"` 的可见文本，读屏可用；
- 十字线用独立的 `<g>`/DOM 覆盖层，移动时只重画这一层，不重算折线。

### 3.3 状态

| 状态 | 界面 | 字典 key |
|---|---|---|
| 加载中 | 「分时加载中…」 | `chart.intraday.loading` |
| 无点 | 「暂无分时数据。」+ 刷新（不说「今日」，周末/盘前也可能是空） | `chart.intraday.empty` |
| 读取失败 | 「分时不可用」+ 原因 + 重试 | `chart.intraday.unavailable` |
| 该源没有切面 | 「该源没有分时」+ 回 K 线 | `chart.intraday.unsupported` |
| 无昨收 | 图照画；不画基线/右轴；事实条不写涨跌 | — |

**展示的是上游最近一场，不一定是今天。** `trends2` 没有「只要今天」的参数，周末/
节假日/盘前会回上一场；这是正常的，也是手机端分时通常的表现。视图用最后一个点
+ venue 时钟算出**当地交易日**：等于今天就写「分时」，否则写「分时 · 07-18」
（并在事实条标「上一交易日」）。点为空时只说「暂无分时数据」，不冒充今天。

**「更新」用最后一个点的时间，不用响应的 `asOf`**：`asOf` 是 Router 取数时刻，
收盘后它会一直往前走，而线停在 15:00。头部写数据本身的最后时刻（`HH:MM`），
日期由上面的交易日标签回答。

每次读取失败都自带重试；重试换一次请求。所有状态都有可断言的文本。

### 3.4 响应式与移动端

- 图表页已经是 `container: dsh-invest-chart`（`styles.ts:1843`），分时视图只用
  **容器查询**，不用视口 media query。
- 容器 < 420px：事实条折成两行、隐藏「今开/最高/最低」中的次要项、时间刻度减到
  3 枚；图表最小高度 180px，量柱 18%。
- 触屏：`touch-action: pan-y`（竖向滚动仍归页面，横向拖动给十字线）；命中区域
  至少 40px；不依赖 hover。

### 3.5 数据节奏

- 进入/换标的读一次；可见时每 30 秒刷新（与东财 dataset 的地板一致）。
- 可见性复用 `client/panel-visibility.ts` 的 `observePanelVisibility(rootRef)`：
  右侧栏 tab 被切走、浮动窗口被遮挡、`document.hidden` 都能停表；失败开放
  （探测不了就当可见）。
- 头部「数据 HH:MM」用最后一个点的时间；手动刷新按钮立刻重读。
- 不伪造：没有点就是空页；上一场的数据带自己的日期，不标成今天。

## 4 · 目标 / 非目标

**目标**

1. 图表 tab 的周期条旁出现「分时」；只在该标的 venue 声明了 `intraday` 切面时出现。
2. 分时视图按 §3 画和交互，视觉以详情页已有的 `TrendChart` 为基准并补齐交互。
3. 数据走 venue `intraday` 切面；东财先实现 A 股 / 场内基金 / 港股 / 美股个股。
4. 模式可持久化：重开图表仍是分时；「K线」一键回到原周期。
5. 默认 chips 放出 `1` 分；venue 不支持的档不 pin。

**非目标**

- 不做 5 日分时 / 多日连续；不做副图指标（MACD/KDJ）。
- 不接指数分时（`eastmoney:trends` 的四指数载荷不动；`000001` 的股票/指数
  歧义用「只给股票与 ETF venue 挂切面」规避）。
- 不接东财以外的 provider（腾讯/Yahoo 以后按同一份切面加）。
- 不改详情页「分时」tab，也不迁移 `eastmoney:symbol-trends` dataset。
  （新视图与它有算法上的重复，见 §11 的后续项。）
- 不让 agent 动作驱动分时模式（`chart.set_timeframe('intraday')` 不在 v1 口径；
  模式在文档扩展里，见 §7）。这是后续可以补的一条动作。
- 不做逐笔/Level-2/盘口。

## 5 · 方案取舍

| 方案 | 做法 | 结论 |
|---|---|---|
| A · 独立分时视图（React/SVG） | 图表页在分时模式下渲染自己的视图；数据走 `intraday` 切面 | **选它**。唯一能同时做到昨收中轴、午休压缩、分时十字线/数据窗 |
| B · Vela 图表类型 + 渲染层 | `registerChartType` + `registerRendererLayer` | 否：pane 缩放由 bar 决定、轴不压缩、十字线读 OHLC；`basePainting: none` 还会让不支持时白屏 |
| C · Vela 原生指标 + 自有 pane | 原生指标 `ownScale` + 层绘制 | 否：分时要占据主图；独立 pane 只能做副图，且时间轴仍是 Vela 的 |
| D · 继续用东财 dataset | 直接订阅 `eastmoney:symbol-trends` | 否：核心绑死东财；用户已选「venue 切面」 |

## 6 · 契约

### 6.1 `shared/invest/manifest.ts`

```ts
export interface IntradayCaps {
  readonly markets?: readonly MarketKey[];
}

/** 一次分时读取。`symbol` 是源侧 ticker（市场前缀已剥掉）。 */
export interface IntradayQuery {
  readonly symbol: string;
  readonly market?: MarketKey;
  readonly session?: 'regular' | 'extended';
}

export interface IntradayPoint {
  /** epoch 毫秒，与 K 线 `eventTime` 同口径。 */
  readonly time: number;
  readonly price: number;
  /** 均价（上游权威值）；缺席时只少一条均价线，不由核心自己算。 */
  readonly averagePrice?: number;
  readonly volume?: number;
}

export interface IntradayPage {
  readonly previousClose?: number;
  /** 升序。空数组是「这场还没有成交」，不是失败。 */
  readonly points: readonly IntradayPoint[];
}
```

**不另给 sessionDate**：最后一个点 + venue 时钟（`Intl` 按 `clock.timezone`）就能
算出当地交易日；多一个字段就多一处要跟时区对齐的真源。

export interface IntradayFacet {
  readonly caps: IntradayCaps;
  read(q: IntradayQuery, port: EgressPort): Promise<IntradayPage>;
  classifyError?(error: unknown): 'rate-limited' | 'not-covered' | 'upstream-error' | undefined;
}
```

`Facets` 加 `intraday?`；`VenueCaps`（`shared/invest/projection.ts`）加
`intraday?: IntradayCaps`；`project.ts` 的 `SUPPORTED_FACETS` 加 `'intraday'`；
`runtime.ts` 的 clone/FEATURES/stats 跟上。

**校验**（`shared/invest/validation.ts`）：声明 `intraday` 的 manifest 必须同时
有 `history` 且 `caps.timeframes` 含 `'1m'`（分时的 x 轴与量柱来自 1 分钟历史，
虽然视图不画 K 线，1 分钟数据仍是「这场交易」的权威刻度）；`caps.markets`
必须是声明市场的子集。

### 6.2 HTTP

`GET /dsh-invest/router/intraday?instrument=&market=&session=`

```jsonc
{ "ok": true, "asOf": 1760000000000,
  "data": { "venue": "eastmoney.sh.stock", "symbol": "600519",
            "previousClose": 1700.0,
            "points": [{ "time": 1760000000000, "price": 1701.2,
                         "averagePrice": 1700.8, "volume": 12000 }] } }
```

- 没有切面 → `not-covered`（404）；坏参数 400；429/上游 502。
- `points` 上限 2000；超出按尾部截断（一天最多 390 分钟）。
- 路由清单真源 `packages/dsh-invest/scripts/http-routes.mjs` 加
  `{ methods: ['GET'], path: '/router/intraday', group: 'data' }`。

### 6.3 Router

`InvestRouter.intraday(q)` 选源：`directory.resolveInstrument(instrument)`
（旧实现退回 `resolveQuote`）→ `intraday.facetOf(venue.id)` → `portFor`
（与 quote 服务同一处 `hubPortFor ?? hubFallbackPort`）→ `facet.read`。
构造参数增加可选的 `{ facetOf, portFor }`；装配侧传
`investRuntime.intradayOf`。错误按 `classifyError` 折码。

### 6.4 客户端 wire

`shared/invest/intraday.ts`：wire 点/载荷、校验（有限数、升序、去重、尾部截断）、
以及纯函数（§8）。`client/chart/intraday-api.ts` 负责
`GET /router/intraday`（`withSessionHeader` + 超时 + 可读错误），返回 wire 载荷。

## 7 · 图表页接线

### 7.1 模式，而不是周期

分时**不是 Vela 周期**（Vela 的 `timeframeToMs` 会把非时长值算成 `NaN`，区间/
回填/深度都会失真），也**不写进 `chart.json.timeframe`**（那会让不认识的宿主
把文档当成坏周期）。模式存在文档扩展里：

```jsonc
// chart.json
"extensions": { "dshInvest": { "intraday": true } }
```

- 页面挂载时读 `dshExtensionsOf(document).intraday === true` 决定是否进分时。
  **不因为 `/sources` 还没到就清掉它**：`caps` 缺失只表示「还不知道」，与
  「确定没有」是两件事；清标记是一次破坏性写盘，不能在一次失败/晚到的读上做。
  - 已知没有能力（`/sources` 明确说这个 venue 没有 `caps.intraday`，或路由回
    `not-covered`）时，视图显示「该源没有分时」+ 回 K 线，模式仍留在扩展里，
    由用户决定退出；入口 chip 此时不出现。
  - 挂载时**不写文档**；只有用户点「分时」/「K线」才写一次扩展。
- 进入/退出用 `configureVelaExtensions` 已有的 `update` 写扩展；写失败只 toast，
  视图仍然切换（乐观）。
- 原 `timeframe` 一律不动：退出「分时」即回到进来之前的周期，不需要另存。

### 7.2 入口

- **K 线模式**：Vela 顶栏动作，钉在周期 chips 后面：
  `left: ['symbol','timeframes','dsh-invest.intraday','style',...]`。
  `label: VELA_MESSAGES.intraday`（`msg()`，跟随图表语言）、`align: 'left'`、
  `mobile: 'menu'`、`when: (ctx) => hostVenueHasIntraday(venueOfSymbol(ctx.symbol))`。
  `run` 派发窗口事件 `dsh-invest:open-intraday`（与布局/设置按钮同一套做法），
  由 `chart-page` 切模式并持久化。
- **分时模式**：视图自己的模式条：`● 分时` + `K线`（退出）+ 数据时刻 + 刷新。
  Vela 的整体（含顶栏）被隐藏，所以模式条要自己承担「我在哪、怎么回去」。
- `/sources` 登记 venue 之后调 `controller.refreshActions()`（端口新增可选方法），
  让 `when` 在能力晚到时重新求值。
- 动作的 `when` **会在换标的/切活动 cell 时重新求值**：Vela 的
  `onCellMarketChanged` 与 `projectActiveCell` 都调 `topbar.renderActions()`
  （`chunk-4RHDE7YW.js` 的两处），所以不需要在这两条路径上额外刷。
- **分时只支持单图布局**：页面在收到 `dsh-invest:open-intraday` 时检查
  `workspaceInfo().cells === 1`；多 cell 布局（2/4/6…）toast「分时只支持单图
  布局」并保持现状。不做「把整个网格藏起来只显示一个 cell」的动作。

### 7.3 画布与状态

- 分时模式下 Vela 的 `.dsh-invest-chart-canvas` 加 `is-intraday-hidden`
  （`visibility: hidden; pointer-events: none`），**不卸载**：控制器、文档订阅、
  画线同步都还在，退出时不需要重建 Vela。Vela 的轮询在隐藏期间可能继续，
  这是已知的小浪费（不阻塞验收）。
- 分时视图绝对定位盖住画布区（`.dsh-invest-chart-root` 是 `position: relative`），
  背景不透明，z-index 高于画布、低于页面弹窗。
- 分时模式下**隐藏页面自己的 K 线空状态卡**（`blocking` 分支），否则 K 线数据
  不可用时那张卡会盖住分时视图。
- 文档里的 `priceStyle`/指标/画线/workspace 原样保留；退出分时后 Vela 直接用它
  现在的那份状态。

### 7.4 换标的 / 宿主推送

- 换标的走现有的 `onActiveCellChange`/`onMarketChange`：分时视图按新的
  `instrument` 重读；新 venue 没有切面 → 退出分时 + toast。
- 宿主侧 `display` 动作落盘后的 `followDisplayAction` 不处理分时扩展（v1 不让
  agent 切分时）；它照旧同步 symbol/timeframe，分时视图按新 symbol 重读。

## 8 · 分时视图

### 8.1 纯函数（`shared/invest/intraday.ts`，jsdom 可单测）

- `sessionTimelineOf(clock, points)`：
  - 用 `Intl.DateTimeFormat` 按 `clock.timezone` 取每个点的当地分钟；
  - 把 sessions 折算成「当天已交易分钟数 / 总分钟数」，得到 x 比例（0..1）；
  - 午休压缩；半日市仍铺满全天；点落在时段外时收敛到边界；
  - 无 clock 时退回按索引平均铺（`i/(n-1)`）。
- `intradayScaleOf(prices, previousClose)`：有昨收时以昨收上下等距；否则 min/max
  加 6% 留白。
- `axisTicksOf(scale, previousClose)`：5 档价格 + 对应百分比；无昨收时只有价格。
- `timeLabelsOf(clock)`：每段首/中/尾，交界合并；最多 6 枚。
- `nearestPointIndex(fractions, ratio)`：二分找最近的分钟。
- `factsOf(points, previousClose)`：最新/涨跌/涨幅/均价/今开/最高/最低/成交量。

### 8.2 组件（`client/components/intraday-view.tsx`）

`IntradayView` props：

```ts
{
  instrument: string;            // venue:ticker
  venueLabel: string;            // 来源展示名
  clock?: VenueClock;            // 来自 /sources 的 venue 投影
  locale: 'zh' | 'en';
  t: Translate;                  // 页面已有的翻译函数
  onClose(): void;               // 回 K 线
}
```

内部：

- `useIntraday(instrument)`：读一次 + 30s 轮询 + 手动刷新 + 重试；
  三态 `loading | ready | empty | error`；`AbortController` 取消在途；
  可见性用 `observePanelVisibility` 自带，不劳页面传。
- 渲染：模式条 → 事实条 → 图（左/右轴 + SVG + 量柱）→ 时间轴 → 底部说明
  （来源 · 更新于）。
- 十字线：SVG 覆盖 `<g>`（线 + 标签）与一个 DOM 数据窗；`pointerdown/move/
  leave`、`keydown`；`tabIndex=0`；`aria-label` 带标的与「分时」。
- 数据窗与轴标签的文本全部走 `t`，没有硬编码中文。
- 样式进核心 `styles.ts`，类名 `.dsh-invest-intraday-*`，只用容器查询与带
  fallback 的主题令牌；涨跌色用 `--dsh-invest-up/down`。

### 8.3 文案

`chart.intraday.*` 进 `i18nZh/En.ts`；Vela chrome 的入口标签进
`VELA_MESSAGES.intraday` + `vela-locale.ts` 的 `ZH` 映射。

## 9 · 东财实现

新增 `integrations/dsh-invest-provider-eastmoney/src/host/intraday.ts`：

- 复用 `trends.ts` 的 `trendSecidsOf` + `trends2` 端点；把列序解析抽成共用函数
  （`time, open, close, high, low, volume, amount, average` 的第 3/6/8 列），
  dataset 与切面不再各写一份。
- 时间：`trends2` 的 `YYYY-MM-DD HH:mm` 按**北京时间**解释（`facets.ts` 的
  `timeOf` 的 `+08`，代码注释写明「实测美股首根 `22:30` = 09:30 ET」；美股的
  1 分钟 history 生产路径已经依赖这个读法）。`intraday-tab.tsx` 里「市场本地
  时间」那句注释与这条冲突，按实现与生产路径采信北京时间，并顺手把那条注释改掉。
  这是**唯一需要核实的外部事实**（本机网络到不了东财）：加一条 US 的
  manual e2e（真实上游）和一条冬季 fixture（`22:30` → 09:30 ET）；如果实测是
  市场本地时间，只改切面这一处转换，视图的 timeline 不用动。
- `ndays=1`；空 `trends` → `{ points: [] }`；代码不认识 → `not-covered`；
  429 → `rate-limited`。
- 挂到 `eastmoneyManifests()` 的股票/ETF venue、`eastmoney.hk.stock`、
  `eastmoney.us.stock`；不挂指数 venue。`caps.markets` 用该 venue 的声明市场。

## 10 · 默认 chips 放出 1 分

- `DEFAULT_TIMEFRAME_FAVORITES` 改为 `['1','15','60','240','D','W']`。
- 新图铺 chips 时，若已登记该 venue 的周期表，按 `supported.includes(tf)` 过滤；
  过滤后为空则保留默认（fail open）。只供日线的 venue（SSE/SZSE 的 ETF、期货）
  不会出现点了就报错的 1 分 chip。
- 已有图表保留用户自己的 chips，不覆盖。

## 11 · 复用与后续

- 新视图的分时算法（昨收中轴/时段横轴/量柱）与东财详情页 tab 的 `TrendChart`
  有重复。v1 先各自保留：详情页 tab 是插件 UI，核心组件不能 value-import 插件，
  为它开一个 UI 插槽不值得。后续可以把「分时图」提成核心的详情 tab 渲染器，
  两边共用一份。
- 5 日分时：切面以后可加 `days?: 1 | 5`，视图的时间轴改成多日 sessions；
  v1 不做。
- agent 动作：以后可加 `chart.open_intraday` / `chart.close_intraday`（写文档
  扩展并由页面推送），v1 不做。

## 12 · 测试

只跑各自相关用例，不跑全量。

- `tests/host/invest/intraday.spec.ts`：有切面读成功、无切面 404、坏参数 400、
  429/上游折码、市场/时段透传、points 截断。
- `tests/host/invest/validation.spec.ts`（补）：intraday 无 history/无 1m 被拒；
  markets 子集。
- `tests/host/invest/project.spec.ts`（补）：`caps.intraday` 进投影与 `/sources`。
- `tests/client/chart/intraday-timeline.spec.ts`：CN/HK/US 时钟的 x 映射与午休
  压缩、半日市、无 clock 回退、昨收中轴、刻度、最近点二分、事实条、**当地交易日
  推导（今天 vs 上一场）**。
- `tests/client/components/intraday-view.spec.tsx`：四种状态的可读文本（含
  「暂无分时数据」「该源没有分时」）；不把上一场标成今天；价格/均价/基线/量柱/
  双轴/时间刻度元素；指针移动出十字线、轴标签与数据窗文本；键盘 ←/→/Home/End/Esc；
  刷新与重试；无昨收不画右轴；量柱按分钟涨跌着色；隐藏时停轮询（假定时器）。
- `tests/client/components/chart-page-intraday.spec.tsx`：入口派发事件后切模式并
  持久化扩展；「K线」退出且不动 timeframe；**多 cell 布局不切**并 toast；
  `/sources` 未到/失败时**不清**已存的模式，已知无能力时显示「该源没有分时」；
  分时模式下 K 线空状态卡不覆盖视图；`refreshActions` 在 `/sources` 之后被调用。
- `integrations/.../tests/intraday.spec.ts`：列序（第 3 列价 / 第 8 列均价）、
  北京时间转换（含冬季 US `22:30` → 09:30 ET fixture）、空页、A/H/US secid、
  429 分类、指数 venue 不注册切面。
- e2e（按 `writing-e2e-ui-checks` 的纪律）：`EASTMONEY_TRENDS_ORIGIN` 替身 +
  图表页点「分时」→ 断言事实条/图/时间刻度 → 悬停出数据窗 → 截图；再点「K线」
  回 K 线并截图。产物落 `artifacts/e2e`，自己打开看。真实 US 上游另设 manual
  故事，用来核实 `22:30` 结论。
- e2e（按 `writing-e2e-ui-checks` 的纪律）：`EASTMONEY_TRENDS_ORIGIN` 替身 +
  图表页点「分时」→ 断言事实条/图/时间刻度 → 悬停出数据窗 → 截图；再点「K线」
  回 K 线并截图。产物落 `artifacts/e2e`，自己打开看。

## 13 · 风险与已知差异

| 风险 | 处理 |
|---|---|
| `trends2` 的美股时间戳是北京时间还是市场本地时间，本机网络核实不了 | 按实现（`timeOf` +08、美股 1 分钟 history 的生产路径）采信北京时间；加冬季 fixture 与一条 manual 真实上游 e2e；若实测相反，只改切面转换一处 |
| 分时只支持单图布局 | 多 cell 布局点入口直接 toast 不切；不做隐藏整个网格的动作 |
| 隐藏 Vela 期间仍在轮询 | 已知小浪费；不阻塞。以后给控制器加 pause |
| 分时视图与详情页 tab 的算法重复 | §11 后续项 |
| 隐藏整张 Vela 后不能在分时里切 cell/改布局 | 单图限制；模式条只提供「K线」回去，布局仍在 K 线里改 |
| `/sources` 失败/晚到 | 不清已存模式（只显示状态），入口 chip 晚到后由 `refreshActions` 补投影 |
| 分时模式不能被 agent 驱动 | v1 明确非目标；后续加 `chart.open_intraday`/`close_intraday` |
| 东财按 IP 限流 | 走 `pacedFetchJson`；429 折 `rate-limited` |
| 旧宿主没有 `/router/intraday` 或 `caps.intraday` | 入口不出现；已存模式显示「该源没有分时」并可回 K 线 |
| 1 分钟 chip 在只供日线的 venue 上 | 新图 chips 按 venue 过滤 |
| 模式扩展被外部写坏 | 挂载时只认 `=== true`；其余按 K 线 |

## 14 · 落地清单

| # | 文件 | 内容 |
|---|---|---|
| 1 | `shared/invest/manifest.ts` | `IntradayFacet/Caps/Query/Point/Page` + `Facets.intraday` |
| 2 | `shared/invest/projection.ts` | `VenueCaps.intraday` |
| 3 | `shared/invest/validation.ts` | intraday 的 history/1m/markets 校验 |
| 4 | `host/invest/runtime.ts` | `intradayOf`、clone/FEATURES/stats |
| 5 | `host/invest/project.ts` | `SUPPORTED_FACETS` 加 intraday |
| 6 | `host/invest/router.ts` | `intraday()` + 构造参数 |
| 7 | `host/invest/routes.ts` | `/router/intraday` |
| 8 | `packages/dsh-invest/scripts/http-routes.mjs` | 路由清单（生成物随构建） |
| 9 | `src/index.ts` | 装配 router 的 `intraday` 与端口 |
| 10 | `shared/invest/intraday.ts` | wire 类型 + 校验 + timeline/scale/facts 纯函数 |
| 11 | `client/chart/intraday-api.ts` | 客户端读取（会话头、超时、错误） |
| 12 | `client/chart/host-provider.ts` | `hostVenueHasIntraday`、`hostVenueClock` |
| 13 | `client/components/intraday-view.tsx` | 模式条 / 事实条 / 图 / 十字线 / 数据窗 / 状态 |
| 14 | `client/components/chart-page.tsx` | 模式读写、入口事件、隐藏画布/空状态、推送处理 |
| 15 | `client/chart/extensions.ts` | `VELA_MESSAGES.intraday`、顶栏动作 |
| 16 | `client/chart/vela-controller.ts` | composition 钉位、`refreshActions()` |
| 17 | `client/chart/controller.ts` | 端口加 `refreshActions?()` |
| 18 | `shared/document.ts` | `DEFAULT_TIMEFRAME_FAVORITES` 加 `'1'` |
| 19 | `client/chart/vela-locale.ts` / `i18nZh/En.ts` | 文案 |
| 20 | `client/styles.ts` | `.dsh-invest-intraday-*`、隐藏画布、容器查询 |
| 21 | `integrations/.../host/intraday.ts` + manifest | 东财切面 |
| 22 | 测试（§12） | 各自相关用例 |
