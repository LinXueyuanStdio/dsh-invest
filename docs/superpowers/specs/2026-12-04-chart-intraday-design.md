# 图表页「分时」与 1 分钟档设计

**Status:** draft（待评审）
**Date:** 2026-12-04
**范围:** 核心图表页（`nav.chart`）+ 东财 provider
**相关:** [分时与分钟级 provider 覆盖设计](2026-11-26-intraday-provider-coverage-design.md)、
[个股分时：dataset + 详情页 tab](../plans/2026-11-27-symbol-intraday-tab.md)

## 1 · 问题与动机

图表 tab 的周期条（Vela 顶栏）只有 `1/5/15/30/60/240/D/W/M` 这些「时长」档，
没有用户熟悉的「分时」。A/H/US 的 provider 其实已经有分时数据（东财
`trends2`：价格 + `f58` 均价 + 昨收），但图表页从来没读过它；它只出现在
行情页指数卡、标的详情页「分时」tab 和自选 spark 里。

同时，默认 pin 在周期条上的 chips 是 `15/60/240/D/W`，**1 分钟档默认不露面**，
用户要展开下拉才能选到 1 分。这条和「分时」是两件事，一起放出来。

## 2 · 现状（为什么不能只加一个周期）

- **图表页的周期表是 Vela 的**：`chart-page.tsx` 建 `VelaWorkspace` 时没传
  `timeframes`，走 Vela 的 `DEFAULT_TIMEFRAMES`；各 venue 的
  `history.caps.timeframes` 只负责把不支持的档位置灰
  （`src/client/chart/host-provider.ts` 的 `timeframesOfVenue`）。
- **分时不是周期**：它是「当天一条价格线 + 均价线 + 昨收基线 + 分钟量柱」，
  横轴按交易日铺，纵轴以昨收为中轴。把它当 `'1D'`/`'D'` 之类会与日线撞名；
  当一个非时长字符串塞进 Vela 的周期表，Vela 的 `timeframeToMs` 会得到 `NaN`，
  区间估算、回填与「首帧深度」都会失真（`chunk-4RHDE7YW.js` 的
  `fetchRange`/`barIntervalMs` 都读它）。
- **东财已有现成的分时读取**：`integrations/dsh-invest-provider-eastmoney/src/host/trends.ts`
  的 `fetchSymbolTrend` 对任意 `secid` 回「时间/价/均价/量 + preClose」；
  `eastmoney:symbol-trends` dataset 与详情页 tab 用的就是它。
- **核心没有 venue 级的分时契约**：`shared/invest/manifest.ts` 的八个切面里
  没有 intraday；`dataset` 是 provider 命名空间（`eastmoney:symbol-trends`），
  核心不能硬编码它，否则微内核破功。

## 3 · 目标 / 非目标

**目标**

1. 图表 tab 顶栏出现「分时」入口；只在该标的的 venue 声明了分时能力时出现。
2. 选中后画：价格线（按昨收上色）、均价线、昨收虚线；成交量沿用 Vela 的
   成交量栏（1 分钟量）。
3. 分时数据走新的 **venue `intraday` 切面**，东财先实现（A 股 / 场内基金 /
   港股 / 美股个股）。
4. 默认周期 chips 放出 `1`（1 分钟）；venue 不支持的档不 pin。

**非目标**

- 不压缩午休/隔夜的时间轴（Vela 的轴按真实时间；详情页分时 tab 的压缩轴是
  它自己的 SVG，不复用）。这是 v1 的已知差异。
- 不改详情页「分时」tab，也不迁移 `eastmoney:symbol-trends` dataset。
- 不接指数分时（`eastmoney:trends` 的四指数载荷不动；`000001` 的股票/指数
  歧义由「只给股票与 ETF venue 挂切面」规避）。
- 不接东财以外的 provider（腾讯/Yahoo 的分钟线以后按同一份切面加）。
- 不做逐笔/Level-2/盘口。
- 不动预测市场、宏观、期货（这些没有分时）。

## 4 · 方案取舍

| 方案 | 做法 | 结论 |
|---|---|---|
| A · 切面 + 原生图表类型 + 顶栏入口 | 新 `intraday` 切面；核心用 Vela 的 `registerChartType` + `registerRendererLayer` 画；顶栏按钮切换 | **选它** |
| B · 复用 dataset + 页面级覆盖层 | 图表页盖一个 SVG 分时组件，读 `eastmoney:symbol-trends` | 否：核心会绑死东财；多 cell 布局下面板归属不清；Vela 的坐标/主题/十字线全要自己重做 |
| C · 把「分时」塞进 Vela 周期表 | venue 声明一个非时长周期值 | 否：`timeframeToMs` 变 `NaN`，区间/回填/深度失真；下拉里的自定义值也没有语言与排序语义 |

A 的三块职责：

1. **切面**决定「能不能供、供什么」——provider 只写自己的协议。
2. **图表类型**决定「怎么画」——核心注册一次，任何有切面的 venue 都能用，
   且跟着 cell 走（多图布局天然正确）。
3. **顶栏入口**决定「在哪点」——Vela 的 topbar action，钉在周期条右边。

## 5 · 契约

### 5.1 `shared/invest/manifest.ts`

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
  /** 升序。空数组是「今天还没有成交」，不是失败。 */
  readonly points: readonly IntradayPoint[];
}

export interface IntradayFacet {
  readonly caps: IntradayCaps;
  read(q: IntradayQuery, port: EgressPort): Promise<IntradayPage>;
  classifyError?(error: unknown): 'rate-limited' | 'not-covered' | 'upstream-error' | undefined;
}
```

`Facets` 增加 `readonly intraday?: IntradayFacet;`。`VenueCaps`
（`shared/invest/projection.ts`）增加 `readonly intraday?: IntradayCaps;`，
由 `projectVenueInfo` 投影；`project.ts` 的 `SUPPORTED_FACETS` 加 `'intraday'`。

**校验规则**（`shared/invest/validation.ts`）：声明 `intraday` 的 manifest
必须同时有 `history` 且 `caps.timeframes` 含 `'1m'`；`intraday.caps.markets`
必须是声明市场的子集。理由：图表的分时画在 1 分钟 bar 的坐标轴上，没有
1 分钟历史就没有横轴与成交量。

### 5.2 HTTP

`GET /dsh-invest/router/intraday?instrument=&market=&session=`

```jsonc
{ "ok": true, "asOf": 1760000000000,
  "data": { "venue": "eastmoney.sh.stock", "symbol": "600519",
            "previousClose": 1700.0,
            "points": [{ "time": 1760000000000, "price": 1701.2,
                         "averagePrice": 1700.8, "volume": 12000 }] } }
```

- 失败码沿用数据面封闭码表；没有切面 → `not-covered`（404）。
- `points` 上限 2000 点；超出按尾部截断（一天最多 390 分钟，正常到不了）。
- 路由层只做参数解析与状态码映射，业务在 `router.intraday()`。
- 路由清单的真源是 `packages/dsh-invest/scripts/http-routes.mjs`：加
  `{ methods: ['GET'], path: '/router/intraday', group: 'data' }`，
  `src/generated/http-route-index.ts` 随构建再生成。

### 5.3 Router

`InvestRouter` 增加：

```ts
intraday(q: { instrument: string; market?: string; session?: 'regular' | 'extended' }):
  Promise<DataResult<IntradayData>>;
```

构造参数增加可选：

```ts
readonly intraday?: {
  readonly facetOf: (venue: string) => IntradayFacet | undefined;
  readonly portFor: (workspace?: string) => Promise<EgressPort>;
};
```

选源：`directory.resolveInstrument(instrument)`（旧实现退回 `resolveQuote`）
→ 取 `facetOf(venue.id)` → 没有就 `not-covered` → `facet.read` 拿
`portFor(workspace)`（与 quote 服务同一处 `hubPortFor ?? hubFallbackPort`）。
错误按 `facet.classifyError` 折码，未声明时按 `upstream-error`。

运行时（`host/invest/runtime.ts`）增加 `intradayOf(venue)`；装配侧构造 router
时传 `{ facetOf: (v) => investRuntime.intradayOf(v), portFor: ... }`。
`/health` 的 facets 计数加 `intraday`。

### 5.4 客户端 wire 与 provider

新增 `shared/invest/intraday.ts`（双半共用）：wire 点/载荷类型、校验
（有限数、升序、去重、裁窗口）与纯几何 helper（见 §6.3）。

`host-provider.ts` 的 `HostProvider` 增加可选自定义方法（不放进 Vela 的
`DataProvider` 接口，靠文档允许的 `providerInstance` 扩展面读取）：

```ts
getIntraday(ticker: string, options?: { session?: 'regular' | 'extended' }):
  Promise<IntradayWire | undefined>;   // undefined = 该 venue 没有切面
```

实现：`GET /router/intraday?instrument=<venueId>:<ticker>`，带上
`applySymbolMeta` 的 `market/type`、`withSessionHeader()`；404 →
`undefined`（入口本该隐藏，这里是兜底）；其余失败抛出可读错误。
`registerHostVenue` 之后新增 `hostVenueHasIntraday(venueId)`，读
`metaOf(venueId)?.caps?.intraday !== undefined`。

## 6 · 图表侧

### 6.1 注册（核心直接调 Vela，不进贡献面）

新增 `src/client/chart/intraday.ts`：

- `INTRADAY_STYLE_ID = 'dsh-invest-intraday'`
- `ensureIntradayChart()`（幂等）：
  `registerChartType({ id, label: VELA_MESSAGES.intraday, basePainting: 'none',
  dataEngine })` + `registerRendererLayer({ id, placement: 'above-data', create })`。
- 在 `extensions.ts` 的 `configureVelaExtensions` 里调用（与
  `registerNativeIndicator(candleOverlayDescriptor)` 同一位置、同一理由：
  必须在 workspace 构造之前注册）。
- 用核心直接调 Vela 而不是 `ctx.invest.chart.chartType`：类型文案要走 Vela 的
  `msg()`（跟随图表语言），而贡献面的 `label` 是纯字符串；核心本来就可以
  value-import Vela（`extensions.ts` 已经在用 `registerWidgetAction`）。

### 6.2 数据引擎

`dataEngine()` 返回一个按图实例的引擎：

- `start(host)`：解析出 provider —— 先看 `host.symbol` 是否带 `venue:` 前缀；
  否则 `host.data.resolve(host.symbol)`；再不行 `host.data.canonicalSymbol()`。
  `host.data.providerInstance(name)` 拿实例，用类型守卫确认
  `getIntraday` 存在；没有就 push `{ status: 'unavailable' }`。
- 拉一次 `getIntraday(ticker, { session })`，push
  `{ status: 'ready', previousClose, points }`。
- `live` 时每 30 秒重拉；`onBars()` 时如果最后一根 bar 比最后一个分时点新，
  追加一个 `{ time, price: bar.close, volume: bar.volume }` 的临时点（均价线
  等下一轮）。
- `suspend()/stop()` 清定时器；push 只在未挂起时到达（Vela 自己保证）。
- 失败 push `{ status: 'error', message }`。
- 引擎不读 `host.timeframe` 来改行为——周期由入口按钮固定为 `1`。

### 6.3 渲染层

**纵轴用价格 pane 自己的缩放，不给分时单独定标。** 渲染层的 `scale`/`bounds`
来自 pane，由可见 bar 自动缩放；层不参与定标（Vela 的公开接缝里没有
「让某个 series 参与 autoscale」的入口）。所以：

- **不做**「以昨收为中轴」——那是详情页 SVG 的做法，搬进 Vela 会让线、右轴
  刻度和十字线读数对不上。昨收虚线画在它真实的 y 上；跳空大时基线会靠近边缘。
  这是 v1 与详情页 tab 的已知视觉差异，后续若要做，得走原生指标/独立 pane 或
  等 Vela 提供参与定标的接口。
- 纯函数放 `shared/invest/intraday.ts`，便于 jsdom 里单测；
  `polylineOf(points, coords, scale, bounds)` 用 `coords.timeToX` +
  `coords.priceToY`。
- 画法：先清空；`priceStyle !== INTRADAY_STYLE_ID` 直接返回。
  1. 昨收虚线（`theme.textColor` 40% 透明度）；
  2. 价格折线 + 线下面积填充（`theme.upColor`/`downColor`，按最后一点对昨收）；
  3. 均价虚线（`averagePrice` 存在时才画）；
  4. `status === 'error'` 时在左上角用 `i18n` 画「分时不可用」；
     `status === 'unavailable'` 画「该源没有分时」。
- 不画成交量（Vela 的成交量指标已经读 1 分钟 bar 的量）。
- 每帧重画自己的 canvas，不缓存坐标。

### 6.4 顶栏入口、模式与编排

**模式定义**：分时 = `priceStyle === 'dsh-invest-intraday'` 且 `timeframe === '1'`。
没有单独的 `intraday: true` 文档字段；样式与周期照常落进 `chart.json`
（`priceStyle` / `timeframe` 已有持久化路径）。

- `installVelaIntradayAction()`（`extensions.ts`，幂等）：
  `registerWidgetAction({ id: 'dsh-invest.intraday', target: 'topbar',
  label: VELA_MESSAGES.intraday, align: 'left', order: -5, mobile: 'menu',
  when: (ctx) => hostVenueHasIntraday(venueOfSymbol(ctx.symbol)),
  run: (ctx) => 见下 })`。
- 主 workspace 的 `topbar.left` 改为
  `['symbol', 'timeframes', 'dsh-invest.intraday', 'style', 'dsh-invest.layout', ...]`，
  让「分时」紧跟在周期 chips 后面。
- `run`（退出）：当前已是分时 → `ctx.setPriceStyle('candles')`。
- `run`（进入）：
  1. 从 `ctx.chart.data` 解析出 provider（`resolve(ctx.symbol)` +
     `providerInstance`），取一次分时点（`HostProvider.getIntraday` 带 30 秒
     短缓存，引擎随后那次是命中）；
  2. `ctx.setTimeframe('1')`，再 `ctx.setPriceStyle(INTRADAY_STYLE_ID)`；
  3. **把可视区间钉到这场分时**：`from = 第一个点 - 5 分钟`、
     `to = 最后一个点 + 5 分钟`，用 `ctx.chart.renderer.setVisibleRange`。
     1 分钟 bar 是异步加载的，所以再挂一次 `history:complete` 后补钉一次
     （3 秒超时放弃），避免首次被夹到旧 bar 的范围里。没有点就不钉，
     交给 Vela 的默认视图。
  4. 不重新钉区间（用户拖动/缩放后不再抢回）。
- **按下态**：`chart-page` 在 `onPriceStyleChange` 里给
  `[data-action-id="dsh-invest.intraday"]` 写 `aria-pressed`；
  `styles.ts` 用 `.dsh-invest-chart-root [data-action-id="dsh-invest.intraday"]`
  加选中底色。`refreshActions()` 会重建按钮，所以补写要挂在样式变化/动作刷新
  之后，而不是只写一次。
- **可用性刷新**：动作的 `when` 依赖 `/sources` 登记后的 venue 能力。
  给 `ChartController` 加 `refreshActions()`（转 `workspace.refreshActions()`），
  `chart-page` 在 `registerHostVenue(...)` 之后调一次。
- **不支持时的退路（含恢复）**：分时是全局注册的图表类型，样式菜单在任何标的
  都会列出。Vela 的 `supports(facts)` 拿不到 venue 能力（`symbolFactsOf` 只复制
  `mintick`/`ohlc`/`volume`，`SymbolInfo` 上的自定义键不会透过去），所以不做置灰。
  - 事件路径：`onPriceStyleChange` / `onMarketChange` 里检查当前标的是否有分时
    能力；没有就把 `setPriceStyle('candles')` 并 toast「该源没有分时」。
  - 恢复路径：带 workspace 的恢复不经过上面两个回调，所以 `/sources` 登记完成
    （`refreshActions()` 那一步）后再归一一次：当前样式是分时、但 venue 没能力
    **或周期不是 `1`** → 改回 `candles`。这样换机器/换源/旧文档都不会停在空白
    画布上（`basePainting: 'none'` 会什么都不画）。
- **周期联动**：进入分时后用户若把周期切到非 `1`，在 `onMarketChange` 里退出
  分时（回到 candles），避免「5 分钟蜡烛上叠分时线」。退出分时**不还原**进入前
  的周期：1 分已经是正式档位（§7），跟用户其它周期选择一样留在 `1`。

### 6.5 失败态与文案

| 状态 | 界面 | 字典 key |
|---|---|---|
| 加载中 | 什么都不画（bar 还在加载） | — |
| 该源没有分时 | 层内文字「该源没有分时」；入口本不该出现 | `chart.intraday.unavailable` |
| 今天没有点 | 层内文字「今日暂无分时」 | `chart.intraday.empty` |
| 读取失败 | 层内文字「分时不可用」+ 顶栏 toast | `chart.intraday.error` |

字典进 `i18nZh/En.ts`（`chart.intraday.*`）；Vela chrome 的入口标签进
`VELA_MESSAGES.intraday` + `vela-locale.ts` 的 `ZH` 映射。

## 7 · 默认周期放出 1 分

- `shared/document.ts` 的 `DEFAULT_TIMEFRAME_FAVORITES` 改为
  `['1', '15', '60', '240', 'D', 'W']`。
- `chart-page.tsx` 新图铺 chips 时，若已登记该 venue 的周期表，就按
  `supported.includes(tf)` 过滤一遍；过滤后为空则保留默认（fail open）。
  这样只供日线的 venue（SSE/SZSE 的 ETF、期货）不会出现点了就报错的 1 分 chip。
- 已有图表保留用户自己的 chips 集合，不覆盖。

## 8 · 东财实现

新增 `integrations/dsh-invest-provider-eastmoney/src/host/intraday.ts`：

- 复用 `trends.ts` 的 secid 归一（`trendSecidsOf`）与 `trends2` 端点；
  把「列序解析」抽成一个共用函数（`time, open, close, high, low, volume,
  amount, average` 里的第 3 列与第 8 列），让 `parseSymbolTrend`（dataset）
  与新切面不再各写一份。
- 时间：`trends2` 的 `YYYY-MM-DD HH:mm` 是**北京时间，港美股也一样**
  （`facets.ts` 的 `timeOf` 同一口径），所以切面里统一用 +08 转 epoch；
  这样与同 venue 的 1 分钟 history 对得上。
- `read()`：`ndays=1`；空 `trends` 回 `{ points: [] }`；代码不认识
  → `not-covered`；429 → `rate-limited`。
- 挂到哪些 manifest：`eastmoneyManifests()` 的股票/ETF venue
  （`VENUES`，`marketType` 为 stock / etf）、`eastmoney.hk.stock`、
  `eastmoney.us.stock`。**不挂**指数 venue（`000001` 的股票/指数歧义）。
- `caps.markets` 用该 venue 的声明市场。

## 9 · 测试

只跑各自相关用例，不跑全量。

- `packages/dsh-invest/tests/host/invest/intraday.spec.ts`：有切面读成功、
  无切面 404、坏参数 400、429/上游失败折码、市场/时段透传、points 截断。
- `tests/host/invest/validation.spec.ts`（补）：intraday 无 history/无 1m
  被拒；markets 子集校验。
- `tests/host/invest/project.spec.ts`（补）：`caps.intraday` 进投影与 `/sources`。
- `tests/client/chart/intraday.spec.ts`：
  - 纯几何 helper（折线坐标、空点、无昨收）；
  - 引擎：假 host + 假 provider，push `ready` / `error` / `unavailable`；
    30s 轮询与 `stop` 清理（假定时器）；
  - 动作：`when` 在无能力 venue 为 false；`run` 先设 `1` 再设样式并钉区间
    （点来自假 provider）；退出只改样式不还原周期；
  - 退路：无能力 venue 选到分时样式被改回 candles；恢复路径（已持久化分时 +
    无能力 venue）同样归一。
- `tests/client/instrument-chart-favorites.spec.tsx`（或就近）：新图 chips
  过滤掉不支持档；`DEFAULT_TIMEFRAME_FAVORITES` 含 `'1'`。
- `integrations/dsh-invest-provider-eastmoney/tests/intraday.spec.ts`：
  列序（第 3 列价 / 第 8 列均价）、北京时间转换、空页、A/H/US secid、
  429 分类、指数 venue 不注册切面。
- 可选 e2e：复用 `EASTMONEY_TRENDS_ORIGIN` 替身，打开图表页点「分时」，
  断言 canvas 外露状态文本与截图。

## 10 · 风险与已知差异

| 风险 | 处理 |
|---|---|
| Vela 的图表类型是全局的，样式菜单会在无能力标的列出「分时」 | 入口按能力隐藏；误选自动退回 candles 并提示；恢复路径同样归一。Vela 的 `supports(facts)` 只拿得到 `mintick`/`ohlc`/`volume`（`symbolFactsOf` 不复制自定义键），做不到按 venue 置灰 |
| 纵轴跟随 bar 的自动缩放，不以昨收为中轴 | v1 接受；跳空大时昨收线会偏。后续走原生指标/独立 pane 或等 Vela 的定标接缝 |
| 时间轴不压缩午休，和详情页分时 tab 视觉不同 | 设计上接受；后续若要做，需 Vela 侧提供 session 压缩轴 |
| 进入/恢复时可视区间 | 进入时钉到这场分时的首尾（一次，`history:complete` 后补钉）；恢复时用文档里存的 view，不重钉，不跟用户拖动抢 |
| `providerInstance` 拿不到（自定义 feed/旧 Vela） | 引擎 push `unavailable`，层内说明；入口仍可用但无图，属于降级 |
| 东财按 IP 限流 | 走 `pacedFetchJson`/现有出站闸；失败码与详情页 tab 同一套 |
| 旧宿主没有 `/router/intraday` | `HostProvider.getIntraday` 404 → `undefined`；入口因 `caps.intraday` 缺失而不出现 |
| 1 分钟 chip 在只供日线的 venue 上 | 新图 chips 按 venue 过滤；已有图保留用户选择 |

## 11 · 落地清单

| # | 文件 | 内容 |
|---|---|---|
| 1 | `shared/invest/manifest.ts` | `IntradayFacet/Caps/Query/Point/Page` + `Facets.intraday` |
| 2 | `shared/invest/projection.ts` | `VenueCaps.intraday` 投影 |
| 3 | `shared/invest/validation.ts` | intraday 的 history/1m/markets 校验 |
| 4 | `host/invest/runtime.ts` | `intradayOf`、clone/FEATURES/stats |
| 5 | `host/invest/project.ts` | `SUPPORTED_FACETS` 加 intraday |
| 6 | `host/invest/router.ts` | `intraday()` + 构造参数 |
| 7 | `host/invest/routes.ts` | `/router/intraday` 解析与信封 |
| 8 | `packages/dsh-invest/scripts/http-routes.mjs` | 路由清单加 `/router/intraday`（生成物随构建） |
| 9 | `src/index.ts` | 装配 router 的 `intraday`，端口复用 |
| 10 | `shared/invest/intraday.ts` | wire 类型 + 校验 + 几何 helper |
| 11 | `client/chart/host-provider.ts` | `getIntraday`（30s 短缓存）、`hostVenueHasIntraday` |
| 12 | `client/chart/intraday.ts` | 图表类型 + 渲染层 + 引擎 |
| 13 | `client/chart/extensions.ts` | `ensureIntradayChart()`、顶栏动作 |
| 14 | `client/chart/vela-controller.ts` | composition 钉位、`refreshActions()` |
| 15 | `client/chart/controller.ts` | 端口加 `refreshActions?()` |
| 16 | `client/components/chart-page.tsx` | venue 登记后刷新动作与归一、区间钉住、退路/周期联动、chips 过滤 |
| 17 | `shared/document.ts` | `DEFAULT_TIMEFRAME_FAVORITES` 加 `'1'` |
| 18 | `client/chart/vela-locale.ts` / `i18nZh/En.ts` | 文案 |
| 19 | `client/styles.ts` | 分时按钮按下态 |
| 20 | `integrations/.../host/intraday.ts` + manifest | 东财切面 |
| 21 | 测试（§9） | 各自相关用例 |

## 12 · 留给实现者的判断

- 引擎轮询间隔（30s）、临时点追加策略、面积填充透明度：按现有图表节流与主题
  取值定，不必再问。
- 层内错误文字的排版：沿用 Vela 层的左上角基线，字体取自 `theme.fontFamily`。
- `refreshActions()` 的调用时机：`registerHostVenue` 之后一次即可，不做订阅。
