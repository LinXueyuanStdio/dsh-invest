# 图表与自选的「分时」设计

**Status:** implemented（2026-12-04；Vela 原生实现，真实新浪 A 股 e2e 通过）
**Date:** 2026-12-04
**范围:** 核心图表页、标的详情页图表、自选表的分时列
**相关:** [个股分时：dataset + 详情页 tab](../plans/2026-11-27-symbol-intraday-tab.md)、
[实时拓扑](../../architecture/29-realtime-topology.md)


## 0 · 2026-12-04 修正：分时在 Vela workspace 内实现

**独立 React/SVG 视图是错误的分层**。分时本质是「1m 周期上的一种价格画法」，现在改成
Vela 的公开插件面，模式就是 `priceStyle` + `timeframe=1m`：

- `registerChartType({ id: 'dsh-intraday', basePainting: 'none', barTransform })`：
  `barTransform.full/next` 把每根 1m bar 的 `high/low` 换成 `昨收 ± half`，让
  autoscale 关于昨收对称；`close`/时间/量不动。昨收由 host provider 随 1m bar 带下来
  （自定义 `prevClose`），不解析 instrument 串。
- `registerRendererLayer({ id: 'dsh-intraday', repaintOnCursor: true })`：画价格线/面积、
  VWAP 均价、昨收虚线、量柱、左侧价格刻度、顶部事实条、十字线数据窗、最新价点。
- **原生右侧价格轴**由 `chart.renderer.set('priceAxisTicks', fn)` 换成以昨收为基线的
  涨跌幅；**左侧价格轴**由 layer 在绘图区内自绘（Vela 公开 API 不能给第二条 gutter 轴）。
- 顶栏 `dsh-invest.intraday` 动作：`ctx.setPriceStyle('dsh-intraday')` +
  `ctx.setTimeframe('1')`，取昨收后设百分比刻度，600ms 后把可见范围收到 session 的
  `[start,end)`；`dsh-invest.kline` 动作清刻度并恢复进入前的 style/timeframe。
- 模式随 `chart.json.priceStyle`/`timeframe` 持久化；不再有 `extensions.dshInvest.intraday`、
  隐藏 canvas、空状态卡和单图 toast；多 cell/详情图天然支持。
- **时间轴（2026-12-04 修正）**：接受 Vela 原生真实时间轴。刻度按真实时间生成，
  午休会保留 `12:00` 刻度与空档（截图可见）；**不做 session 压缩**。`setVisibleRange`
  只做进入时的当前场取景。压缩需要重映射 bar 时间 + 隐藏原生轴标签（`axisLabels`
  会连价格轴一起关）+ layer 自绘时间/价格/百分比轴，当前不做。
- **交互锁**：分时期间在绘图 canvas 的**父层**捕获
  `pointerdown`/`wheel`/`touchstart`/`touchmove`/`dblclick`，同时关 `axisDrag`/`keyboard`；
  topbar 在父层之外，「K线」按钮照常可点。退出时全部恢复。
- **数据层不变**：1m history 一次给齐、hub `bars`/`ticker`、后端 `intraday-watch` 落盘、
  前端缓存；自选列仍是 host quotes 的 spark + average。

已知限制（公开 SDK 的边界）：

1. 原生 OHLC 状态行是 workspace cell 的 `statuslineParts`，没有 per-part 的 live setter；
   `ChartController.setStatuslineOhlc` 用 `workspace.getState()/applyState()` 把
   `statuslineParts.ohlc=false` 写回并重建 cell（会换掉 chart，所以百分比刻度/取景在
   重建之后写）。详情图同一条路。
2. 时间轴是 Vela 原生真实时间：午休空档和 `12:00` 刻度保留，未压缩。
3. 左侧价格轴画在绘图区内（gutter 是 chrome，layer 画不到）。
4. 量柱与价格线共用价格 pane，量柱区域是 overlay，不是独立 pane。
5. 交互锁只拦绘图 canvas；Vela 底栏的取景/缩放按钮仍在（它们是显式按钮，不是滑动）。

旧的独立 React/SVG 视图（`IntradayView`/`intraday-series`/`intraday-live`/`intraday-cache`）
及其 e2e（17/18/19/20/21/22）已删除；现行 e2e 是 `16-intraday-vela.spec.ts`。

下文 §6 的 D 方案否定、§8 的独立视图实现均为**历史记录**，现行实现以本节为准。

## 1 · 问题与目标

三个地方要看到同一条分时：

1. **图表 tab**（`nav.chart`）的 Vela 图表；
2. **标的详情页的 Vela 图表**（详情「图表」tab）；
3. **自选表的分时列**——这里只要折线 + 均线。

数据其实都在：1 分钟历史走 `history` 切面；实时分钟 bar 由宿主订阅 1m `bars` 并落盘，头部最新价走 `ticker`。
分时要做的是**把它们按「一场交易」组织起来**，并把同一份序列喂给三种渲染。

四条硬约束（本设计的骨架）：

- **开盘不轮询 HTTP**：整场历史一次给齐 + 后端 watch 落盘 + hub 的 `bars`/`ticker` 展示；只在断线/可见性
  恢复/大缺口时**重读整场**，不做分页。
- **休市先读前端缓存，再读后端缓存**：命中最近一场就 0 请求。
- **复用现有 hub**，不新增 WS 通道。
- **字段传够，不解析 instrument 串**：所有读取/订阅/渲染都吃结构化的
  `{ venue, ticker, market?, type?, family?, contract? }`；串只作为 HTTP 的传输写法
  在边界拼一次。

## 2 · 现有实现盘点

### 2.1 分时画法（复用为基准）

`integrations/dsh-invest-provider-eastmoney/src/client/intraday-tab.tsx` 的
`TrendChart` 已经做对：昨收中轴（左价格右百分比）、按交易时段铺横轴（午休压缩）、
分钟量柱、五档网格与时间刻度。缺十字线/数据窗、量柱按分钟着色、最新价标签、
键盘/触屏——这是要补的交互。

### 2.2 数据面（不新增切面）

- **1 分钟历史**：`history` 切面 + `/router/history?timeframe=1m`；东财 1m 走
  `trends2`，bar 带 `quoteVolume`（成交额）与 `volume`，`FeedBar` 把它带上 wire
  （`host/feed/index.ts:69-78`）。
- **实时更新分两路**：分钟 bar 由**后端**订阅 1m `bars` 并落盘（客户端只展示服务端
  bar）；头部最新价走 `ticker`（东财 5 秒、推送源每 tick）。客户端**不把 ticker
  聚合成分钟点**，也不写行情库。
- **缓存**：`/router/history` 已经过 bars 缓存/湖/单飞；前端再加一层「最近一场」
  的 localStorage。
- **交易时段**：`host/feed/session.ts` 的 `openWindows()` 是纯函数（只依赖
  `shared/venue-clock.ts`），能算周末/节假日/午休/半日市；客户端要用，搬到
  `shared/`，host 侧 re-export。
- **上一场收盘**：`/router/history?timeframe=1d` 的最后几根日线，按 venue 时钟取
  「当地交易日早于当前场」的最后一根。

**结论**：不需要 `intraday` 切面、不需要 `/router/intraday`、不需要新 WS 通道。
上一版的切面方案会把 1m `history` 与 hub 的实时通道各复制一份，并重新引入轮询。

## 3 · 数据路径

### 3.1 开盘日内（后端落盘，前端只读）

```
客户端 mount
  ├─ 读前端缓存（最近一场，后端数据的副本）→ 先画
  ├─ 整场历史：一次 /router/history 1m [sessionStart, sessionEnd]
  │   → 命中宿主 bars 缓存/湖；同时让宿主开始 watch 这个标的（若还没盯）
  ├─ 订阅 hub 的 bars(1m)  ← 展示用：服务端产出的 bar，客户端只按 time 合并
  └─ 订阅 hub 的 ticker     ← 只更新头部「最新价」，不生成任何分钟点
```

- **1 分钟 bar 的所有权在后端**：宿主在获取 1m 历史时启动 `intraday-watch`，
  自己订阅该标的的 1m `bars`，把**已收盘**的 bar 写进
  `cache/bars.sqlite`（复用 `host/trading/live-bar-recorder.ts` 的写路径）。
  watch 在会话结束时停；同一标的只一条上游。
- **客户端不做任何要落库的计算**：
  - 分钟点只来自服务端 bar（历史 + `bars` 推送），客户端按 `time` 合并，不做
    tick→bar 聚合；
  - `ticker` 只用于头部最新价与最新价标签，**不写进点、不生成分钟**；
  - 前端缓存只是后端 bar 的副本，供休市/重开秒开。
- **ticker 的频率不是 bar 的频率**：头部价格按 ticker 的节奏更新（东财 5s、
  推送源每 tick）；分时线的分钟点按服务端 bar 的节奏更新（东财 bars 5s）。两者
  互不替代。
- **均价**：由服务端 bar 的 `quoteVolume`/`volume` 累计（`vwapOf`），与详情页/
  自选同一定义；没有成交额的源不画均价线，不拿 close×volume 冒充。
- **历史一次给齐**：x 轴固定为这一场（按 sessions 压缩午休），视图不提供缩放、
  拖动、分页回填，也不监听视口去取更多。
- **重读整场的时机**（每次一个请求，替换）：实时连接断线重连、页面由隐转显、
  帧与最后一个点之间出现大的洞、用户手动刷新。
- **收盘**：会话 `end` 到点退订 bars/ticker；后端 watch 也停。需要的最后一次
  整场读（把服务端尚未推送的最后一根取回）在收盘后发一次，并写前端缓存。
- **历史被上游截断**（`HistoryData.truncated`）：画出拿到的尾部并在头部说明，
  不自动翻页；分时的整场远小于上限，正常不会发生。
- **没有 bars 通道的源**：没有实时分钟点，只显示历史 + ticker 最新价，头部标
  「实时不可用」；不轮询、不拿 ticker 造 bar。

### 3.2 休市 / 盘前

```
- 读前端缓存（venue:ticker:sessionDate）
  ├─ 命中且就是最近一场 → 直接画，0 请求
  └─ 未命中 → 一次 /router/history 1m [sessionStart, sessionEnd]
        （后端 bars 缓存/湖优先；都没有才打上游）
```

- 前端缓存按「最近一场」存（sessionDate 由 venue 时钟算），值
  `{ previousClose, points, savedAt }`；LRU 20 条；写失败静默。
- 盘前（今天是交易日但未开盘）显示上一场并标日期；开市定时器到点切到今天。
- 周末/节假日同理。

### 3.3 后端 `intraday-watch`

- **触发**：`/router/history` 的一次 1m 读取（分时首屏/重读）在**开盘会话**内时，
  宿主确保该 `(venue,ticker)` 有一条 1m watch。同一个标的复用；会话结束或超过
  TTL（例如 10 分钟无读）自动停。
- **动作**：用现有的 `liveSourceFor(root)`（hub `bars` 通道）订阅 1m bars；
  把**已收盘**的 bar 通过 `LiveBarRecorder.record` 写进 bars 缓存（按序列节流）。
- **写者唯一**：bars 缓存仍只有一个写者（`LiveBarRecorder`），客户端不写；
  读路径不成为第二个写者。
- **来源**：venue 必须有 `bars` 通道；没有就只读历史，不起 watch。`bars` 通道
  的 provider 节奏（东财 5s、推送源每根）由 provider 决定，不是 1 分钟。
- 与执行会话的实时落盘共用同一个 `BarsDiskCache` 实例（注释里的「三个消费者
  共用一份」），不新建缓存。

### 3.4 交易时段与「最近一场」

把 `openWindows()` 搬到 `shared/venue-session.ts`，新增：

```ts
export interface VenueSession {
  readonly start: number;
  readonly end: number;
  /** 当地 `YYYY-MM-DD`。 */
  readonly date: string;
  readonly open: boolean;
}
export function sessionAt(clock: VenueClock | undefined, now: number): VenueSession | undefined;
export function nextOpenAt(clock: VenueClock | undefined, now: number): number | undefined;
```

- 24x7 / 无时钟 → `undefined`，分时入口不出现。
- 周末、`holidays`、多段 sessions、半日市由 `openWindows` 决定。
- host 的 `host/feed/session.ts` 改 re-export，现有 import/测试不动。

### 3.5 上一场收盘价

`/router/history?timeframe=1d&limit=3`，按 venue 时钟取「当地日期 < 当前场日期」
的最后一根收盘；随分时载荷一起缓存。

### 3.6 三个消费场景与共用层

| 场景 | 渲染 | 数据 |
|---|---|---|
| 图表 tab 的 Vela 图 | 完整分时视图（轴/量柱/十字线/数据窗/事实条） | `useIntradaySeries(subject)`：缓存 + 整场历史 + hub `bars`（展示）+ `ticker`（头部最新价） |
| 详情页的 Vela 图 | 同一份完整分时视图 | 同一个 hook；subject 来自 `DetailContext.target` |
| 自选的分时列 | 只要价格折线 + 均价虚线（无轴/量柱/十字线） | 宿主已有的批量报价：`spark` + 新增 `sparkAverage` |

共用的是**纯函数与渲染**：

- `shared/invest/intraday.ts` 的 `pointsOfBars` / `mergeIntraday` / `vwapOf` /
  `sessionTimelineOf` / `intradayScaleOf` / `intradayFactsOf`；
- `client/chart/intraday-live.ts` 的 `subscribeBars`/`subscribeTicker` 包装；
  客户端只按 `time` 合并服务端 bar，**不把 ticker 聚合成分钟点**；
- 完整视图组件 `IntradayView`（两个 Vela 图共用）；
- 自选的迷你图复用 `vwapOf`（宿主算）与现有 `sparkDataUri`（加均价线）。

自选不走每行一个订阅：40 行的批量报价本来就已经读了 1m bar
（`host/quotes/bar-quotes.ts`），在宿主把均价一起算出来是零额外请求；每行开一个
hub 主题会把「一张表」变成 40 条上游。

## 4 · 现代分时交互

### 4.1 版式

```
┌──────────────────────────────────────────────────────────────┐
│ 贵州茅台 600519 · SH    ● 分时   K线        数据 14:59  ↻    │ 模式条
│ 1450.00  +12.30 +0.86%   均价 1448.2  昨收 1437.7  今开 1440 │ 事实条
│  最高 1455.0  最低 1439.2  成交量 2.31万手                    │
│ ┌──────┬──────────────────────────────────────────┬──────┐   │
│ │价格  │ 价格线 + 面积 / 均价虚线 / 昨收虚线        │  %   │   │
│ │      ├──────────────────────────────────────────┤      │   │
│ │      │ 分钟量柱（按分钟涨跌着色）                 │      │   │
│ └──────┴──────────────────────────────────────────┴──────┘   │
│  09:30      10:30      11:30/13:00      14:00      15:00     │
└──────────────────────────────────────────────────────────────┘
```

- 纵轴以昨收为中轴，左价格右涨跌幅；无昨收时退回数据范围、不画右轴。
- 横轴按 venue 时钟的 sessions 铺，午休压缩；刻度每段首/中/尾，交界合并。
- **横轴固定为整场**：没有缩放、水平拖动、视口回填；分时是「一屏看完」的图，
  交互只有十字线/数据窗与刷新。
- 量柱按该分钟价格相对上一分钟的方向着色（第一根对昨收）。
- 最新点实心点 + 右侧价格标签。
- 事实条的今开/最高/最低/成交量从 points 派生。

### 4.2 十字线与数据窗

- 竖线吸附最近一分钟（按点的 x 位置），横线吸附该分钟价格。
- 左右轴与时间轴显示标签；数据窗显示时间、价格、涨跌幅、均价、成交量；
  缺失字段整行不显示。
- 跟随指针/手指，靠边翻侧；鼠标离开隐藏；触屏抬手保留到下一次点击。
- 键盘：图可聚焦，←/→/Home/End/Esc；数据窗是 `aria-live="polite"` 的可见文本。
- 十字线用独立 `<g>`/DOM 覆盖层，只重画这一层。

### 4.3 状态

| 状态 | 界面 | 字典 key |
|---|---|---|
| 加载中 | 「分时加载中…」 | `chart.intraday.loading` |
| 无点 | 「暂无分时数据。」+ 刷新 | `chart.intraday.empty` |
| 历史读取失败 | 「分时不可用」+ 原因 + 重试 | `chart.intraday.unavailable` |
| 实时不可用 | 「实时不可用，数据截至 HH:MM」+ 刷新 | `chart.intraday.stale` |
| 该源不分时 | 「该源没有分时」+ 回 K 线 | `chart.intraday.unsupported` |
| 无昨收 | 图照画；不画基线/右轴；不写涨跌 | — |

展示上游最近一场（周末/盘前是上一场），用最后一个点 + venue 时钟标当地交易日；
等于今天写「分时」，否则写「分时 · 07-18」「上一交易日」。「数据 HH:MM」用最后
一个点的时间，不是取数时刻。

### 4.4 响应式与移动端

- 图表页已是 `container: dsh-invest-chart`（`styles.ts:1843`），只用容器查询。
- 容器 < 420px：事实条折两行、隐藏次要项、时间刻度减到 3 枚；最小高 180px，
  量柱 18%。
- 触屏：`touch-action: pan-y`，命中区 ≥ 40px，不依赖 hover。

## 5 · 目标 / 非目标

**目标**

1. 三个场景共用一份分时序列与画法；两种 Vela 图用完整视图，自选用折线+均线。
2. 开盘：整场历史一次给齐 + 后端 1m watch 落盘 + hub `bars`（展示）+ `ticker`（头部）；**没有定时 HTTP 轮询、没有分页**。
3. 休市：前端缓存 > 后端缓存（`/router/history` 的 bars 缓存/湖）> 上游一次。
4. 所有读取/订阅/渲染吃结构化字段；不在新代码里拆 instrument 串。
5. 模式可持久化（主图）；「K线」一键回原周期；默认 chips 放出 `1` 分。
6. agent 可用 `chart.open_intraday` / `chart.close_intraday` 切换分时；进入前的一对
   画法/周期记在 `chart.json.intradayPrevious` 里，退出不依赖页面内存。

**非目标**

- 不新增 `intraday` 切面 / `/router/intraday` / 新 WS 通道。
- **不做缩放/拖动/按视口分页回填**：日内走势一屏完全可见，历史一次给齐；视图
  不监听视口变化去请求更多历史。
- 不做 5 日分时、副图指标。
- 不接 24x7 市场（加密、预测市场）——没有「一场交易」。
- 详情图的模式**不持久化**（v1 仅在本次打开内有效；详情状态行保持现有形状）。
- 不改详情页「分时」tab（继续用 `eastmoney:symbol-trends` dataset）。
- 不做逐笔列表/Level-2/盘口；**客户端不做 tick→分钟 bar 聚合、不写行情库**，
  bar 由后端订阅并落盘。

## 6 · 方案取舍

| 方案 | 做法 | 结论 |
|---|---|---|
| A · 1m history + 后端 watch 落盘 + hub bars/ticker + 前端缓存 | 复用现有 history/stream/cache/recorder | **选它**。零新增契约，开盘零轮询，休市零请求 |
| B · 新增 `intraday` 切面 + 路由 + 30s 轮询 | 上一版 | 否：复制已有能力，开盘仍在 GET |
| C · 直接订阅 `eastmoney:symbol-trends` dataset | 用 dataset 推送 | 否：核心绑死东财；dataset 是横截面面 |
| D · Vela 图表类型/渲染层 | 在 Vela 里画 | 否：纵轴由 bar 定、时间轴不压缩、十字线读 OHLC |

## 7 · 模块与契约（结构化字段）

### 7.1 `IntradaySubject`（唯一身份）

```ts
// shared/invest/intraday.ts
export interface IntradaySubject {
  readonly venue: string;
  readonly ticker: string;            // 源侧 ticker，不含 venue/市场段
  readonly market?: string;           // 规范市场键（stock / spot / linear-usdt …）
  readonly type?: string;             // 目录资产类别（equity / crypto …）
  readonly family?: MarketFamily;     // 派生不出来的调用方可以显式给
  readonly contract?: ContractSpec;
  readonly session?: 'regular' | 'extended';
}
```

- 图主页从 `ChartDocument.instrument` 构造；详情页从 `DetailContext.target`
  （`venue/ticker/market/assetClass`）构造；都**不拆 `instrumentId` 串**。
- `family/contract` 优先用 subject 显式给的，否则由 `marketOfKey(subject.market)`
  推（解析的是市场键，不是 instrument 串），再退回 `venueMarketOf(meta)`。
- 自选列不需要 subject：宿主已经有行的 instrumentId 与 1m bars。

### 7.2 `/router/history` 接受结构化字段

`Host/invest/router.ts` 的 `HistoryRequest` 早就支持
`{ venue, ticker, market, type }`（`structuredRefOf` + `resolveHistoryRefCandidates`）；
HTTP 层 `routes.ts` 的 `seriesParams` 目前只读 `instrument`。改成：

- `venue`+`ticker` 与 `instrument` 二选一；两者都给时以结构化字段为准；
- `market`/`type` 原样透传；
- 缺任一必填 → 400（消息写清楚）。

客户端 `readSession(subject, session)` 发
`venue=…&ticker=…&market=…&type=…&timeframe=1m&from=<sessionStart>&to=<sessionEnd>&limit=5000`，
**不拼 instrument 串、不分页**。旧调用方继续用 `instrument`，行为不变。

### 7.3 纯函数（双半共享）

`shared/invest/intraday.ts`：

```ts
export interface IntradayPoint {
  readonly time: number;
  readonly price: number;
  readonly average?: number;
  readonly volume?: number;
  readonly amount?: number;
}
export interface IntradaySeries {
  readonly previousClose?: number;
  readonly points: readonly IntradayPoint[];
  readonly session: { readonly start: number; readonly end: number; readonly date: string };
  /** ticker 带来的当日事实；有就用，没有才从 points 推（分钟收盘不含盘中极值）。 */
  readonly day?: { readonly open?: number; readonly high?: number; readonly low?: number; readonly volume?: number };
}

export function pointsOfBars(bars: readonly IntradayBar[]): IntradayPoint[];
export function vwapOf(points: readonly IntradayPoint[]): readonly (number | undefined)[];
export function mergeIntraday(previous, incoming): IntradayPoint[];
export function sessionTimelineOf(clock, series): Timeline;
export function intradayScaleOf(points, previousClose): Scale;
export function intradayFactsOf(series): Facts;
export function intradayCacheKey(subject, sessionDate): string;
```

`IntradayBar` 是 `FeedBar`（含 `quoteVolume`）。自选的宿主侧也用 `vwapOf`，
保证两处的均价是同一个定义。

### 7.4 客户端读取与订阅（`client/chart/intraday-series.ts` / `intraday-live.ts`）

```ts
readSession(subject: IntradaySubject, session: { start: number; end: number }, signal?): Promise<FeedBar[]>;
readPreviousClose(subject: IntradaySubject, sessionDate: string): Promise<number | undefined>;

/** 展示用：服务端产出的 1m bar；客户端只按 time 合并，不聚合。 */
subscribeBars(subject: IntradaySubject, onBar: (bar: FeedBar) => void, onError): () => void;
/** 展示用：只更新头部最新价/最新价标签；不写点。 */
subscribeTicker(subject: IntradaySubject, onTicker: (ticker: StreamTicker) => void, onError): () => void;

useIntradaySeries(
  subject: IntradaySubject,
  clock: VenueClock | undefined,
  channels: readonly StreamChannel[] | undefined,
): IntradaySeriesState;
```

- `readSession` 走 §7.2 的结构化参数；窗口是整场 `[start,end]`，`limit: 5000`，
  一次读完，不做多页。它同时让宿主确保该标的的 1m `intraday-watch`（§3.3）。
- `subscribeBars` → `sharedMarketStream().subscribeSeries`（`timeframe: '1'`），
  收到的是服务端 bar（含形成中的那根）；客户端只做 `mergeIntraday` 的按
  `time` 替换/追加，**不做 tick→bar 聚合、不写缓存**。
- `subscribeTicker` → `sharedMarketStream().subscribeTicker`（topic 不含周期），
  只更新头部的 `last` 与最新价标签；调用方用
  `caps.stream.channels.includes('ticker')` 决定要不要订。
- `useIntradaySeries` 负责缓存/整场读/两条展示订阅/开收盘/断线重读/可见性；
  视图与两个 Vela 图共用它。它**没有视口监听**：图固定整场，不需要为了拖动去
  取更多。收盘定时器到点退订，并（可选）发一次整场历史读让后端把最后一根落盘。

### 7.5 前端缓存（`client/chart/intraday-cache.ts`）

- localStorage，键 `dsh-invest:intraday:v1:<venue>:<ticker>:<sessionDate>`。
- 值 `{ previousClose, points, savedAt }`；读取校验形状，坏数据丢弃。
- LRU 20 条；写失败静默；无 localStorage 时无缓存（fail open）。

## 8 · 两个 Vela 图

### 8.1 图表 tab

- 模式存文档扩展 `extensions.dshInvest.intraday === true`；不写
  `chart.json.timeframe`（Vela 会把非时长值算成 `NaN`）。
- 入口：Vela 顶栏动作，钉在周期 chips 后
  （`left: ['symbol','timeframes','dsh-invest.intraday','style',...]`）。
  `label: VELA_MESSAGES.intraday`、`align:'left'`、`mobile:'menu'`。
  `run` 在 `ctx.host` 上派发**冒泡** DOM 事件 `dsh-invest:open-intraday`。
- **`when` 不解析 `ctx.symbol`**：每个容器（主图页/详情图）在 subject 或 venue
  元数据变化时，把「这个 host 支不支持分时」写进模块级
  `WeakMap<HTMLElement, boolean>`（key 是 `ctx.host`），再
  `controller.refreshActions()` / `workspace.refreshActions()`。动作的
  `when(ctx)` 只查这张表；查不到按 false（fail closed），元数据晚到时刷新会补上。
  这样不需要从 `VENUE:TICKER` 串里恢复 venue。
  - 主图：`ChartController` 增 `workspaceHost()`（转 `workspace.context().host`），
    页面把可用性与它一起写表。
  - 详情图：组件内部用 `workspace.context().host` 写同一张表。
- 分时模式：`.dsh-invest-chart-canvas` 加 `is-intraday-hidden`（不卸载 Vela），
  视图绝对定位盖住画布；隐藏页面的 K 线空状态卡；模式条提供「K线」退出。
- `/sources` 晚到后 `controller.refreshActions()`；动作 `when` 会在换标的/切 cell
  时由 Vela 的 `onCellMarketChanged` / `projectActiveCell` 重新求值。
- 多 cell 布局：入口点击时 toast「分时只支持单图布局」，不切。

### 8.2 详情页的 Vela 图

- `CoreChart`（`instrument/builtin/chart.tsx`）把 `ctx.target` 一起传给
  `InstrumentDetailChart`；详情图**不再用** `parseDetailSymbol` 恢复身份，
  只把 `symbol` 交给 Vela，分时视图用结构化的 target 建 subject。
- 详情图的顶栏 composition 加 `'dsh-invest.intraday'`；它监听自己容器上的
  同一个冒泡事件（事件在 `ctx.host` 上派发，只有事件源所在的那个容器收到，
  主图与详情图不会串）。
- 详情图的分时视图盖住它的 stage；模式在组件内（v1 不持久化）。
- 详情图自己按需读 `/sources` 的 venue 时钟（`venueClockOf`，与主图共用缓存），
  并把「这个 host 支不支持分时」写进 §8.1 的 WeakMap，再
  `workspace.refreshActions()`。

## 9 · 自选的分时列（折线 + 均线）

- `WatchlistQuote` 增 `sparkAverage?: readonly number[]`（与 `spark` 同长，
  缺省 = 没有均价线，不补）。
- `host/quotes/bar-quotes.ts`：已经读了 1m bar；用 `vwapOf` 算均价，只在
  `spark` 来自 **1 分钟** bar 时给（退回小时线时不给）。
- 主表（Glide）：
  - `grid.ts:793` 的 spark 单元值从 `spark.join(',')` 扩成两段
    `price;average`（均价段可空）；formatter 拆两段。
  - `sparkDataUri` 加 `average?: number[]` 与 `area?: boolean`；分时列传
    `{ average, area: false }` → 价格折线 + 均价虚线。添加标的弹窗等既有调用
    不传，保持面积。
  - `grid-render.ts` 的自定义 spark 渲染（若仍在用）同样读两段并画虚线。
  - 自选列是**可见窗口**（`SPARK_BARS` 根），所以它的均价是这段窗口的 VWAP
    （同一个 `vwapOf`），不是全天累计；不能把窗口均价写成「全天均价」。
- 自选详情面板的分时用 `spark`/`sparkAverage` 画两条线（可选，同一份数据）。
- **推送帧只带价格字段**：`spark`/均价是 HTTP 批量报价里的慢字段。spark 列可见时，
  每个报价窗口补一次 HTTP 快照（`fetchQuotes(false, true)`），推送帧继续负责价格；
  store 合并时保留上一份的 `spark`/`sparkAverage`，不让价格帧把它们冲掉。不是轮询。
- **自选的 HTTP 批量报价改用 `bar-quotes`**：核心报价服务按 provider 的 `quote`
  切面只给价格，没有 `spark`/均价；`bar-quotes` 同时读 1m，正好补两段。真实
  Binance 的走势格因此才画得出来。
- 不改自选的订阅路径：批量报价一次读 1m bar，没有每行一个 hub 主题。

## 10 · 默认 chips 放出 1 分

- `DEFAULT_TIMEFRAME_FAVORITES` 改为 `['1','15','60','240','D','W']`。
- 新图铺 chips 时按 venue 支持的周期过滤；为空则保留默认（fail open）。
- 已有图表保留用户自己的 chips。

## 11 · 测试

只跑各自相关用例，不跑全量。

- `tests/shared/venue-session.spec.ts`：`sessionAt`/`nextOpenAt` 的周末、节假日、
  午休、半日市、24x7、无时钟；`openWindows` 既有用例保持绿。
- `tests/client/chart/intraday-series.spec.ts`：`pointsOfBars`/`vwapOf`（有/无
  `quoteVolume`）、合并去重、上一场收盘挑选、缓存 key、**全部走结构化 subject**。
- `tests/host/invest/routes.spec.ts`（补）：`/router/history` 的结构化
  `venue/ticker/market/type` 与 `instrument` 等价；缺字段 400。
- `tests/host/invest/intraday-watch.spec.ts`：开盘会话内的 1m 历史读会启动 watch
  （同一标的只一条）；watch 把已收盘 bar 交给 `LiveBarRecorder` 写缓存；会话结束
  或 TTL 后停；没有 `bars` 通道的 venue 不起 watch；写者仍只有 recorder 一个。
- `tests/client/chart/intraday-live.spec.ts`：`subscribeBars` 收到服务端 bar 后
  只按 `time` 合并（形成中的那根替换）；`subscribeTicker` 只更新头部最新价，
  **不产生/修改任何分钟点**；没有通道时不订。
- `tests/client/chart/intraday-io.spec.ts`：`readSession` 只发**一次**请求，参数
  带 `venue/ticker/market/type`（**不含 instrument**）、`from=sessionStart`、
  `to=sessionEnd`、`limit=5000`；venue 有 ticker 通道时订 ticker，帧按上游节奏
  到达（假定时器推两帧 5 秒，断言当前分钟价格更新两次）；没有 ticker 通道时
  只显示历史并标「实时不可用」；断线/可见性恢复**重读整场一次**；
  **推进 30 秒假定时器后历史请求数仍是 1**。
- `tests/client/chart/intraday-cache.spec.ts`：命中/未命中、坏数据、LRU、
  localStorage 不可用。
- `tests/client/components/intraday-view.spec.tsx`：状态文本、双轴/线/量柱/时间
  刻度、十字线与数据窗、键盘、刷新/重试、无昨收、不把上一场标成今天。
- `tests/client/components/instrument-detail-chart.spec.tsx`（补）：详情图入口切
  分时、用结构化 target（不被 `venue:ticker` 串影响）、退出回 K 线。
- `tests/client/components/chart-page-intraday.spec.tsx`：入口切模式并持久化；
  「K线」不动 timeframe；多 cell 不切并 toast；`/sources` 未到不清标记；
  K 线空状态卡不覆盖；`refreshActions` 晚到补投影；**动作 `when` 只查 host 表、
  不拆 `ctx.symbol`**（给一个带市场段的 symbol 也不影响可用性）。
- `tests/host/quotes/bar-quotes.spec.ts`（补）：`sparkAverage` 与 `spark` 同长、
  由 1m 的成交额/量算；小时线退路不给均价。
- `packages/dsh-invest-watchlist/tests/client/grid.spec.ts` / `grid-render.spec.ts`
  （补）：两段单元值（`price;average`）解析；`sparkDataUri({average, area:false})`
  同时画价格线与均价虚线；默认调用仍是面积；均价段为空时只画价格线。
- e2e：`EASTMONEY_TRENDS_ORIGIN` 替身；分别打开图表 tab 与详情页图表点「分时」
  → 事实条/图/时间刻度 → 悬停数据窗 → 截图；自选表的分时列截图。拦截
  `/router/history`：开盘等 10 秒断言没有新历史请求；休市先预热缓存再刷新，
  断言 0 次。

## 12 · 风险与已知差异

| 风险 | 处理 |
|---|---|
| 实时源没有量/额（只有价格） | 只更新价格与线尾；均价停在上一次整场读，不伪造 |
| `ticker` 的累计量额回退（换场/重置） | 重读整场；首帧只建基线，不把整日量算进当前分钟 |
| 服务端 bar 在收盘边界上的最后一根 | 后端 watch 落盘 + 收盘后一次整场读；客户端只展示服务端 bar |
| 没有 mux 的部署 | 不轮询；显示「实时不可用」+ 手动刷新 |
| 详情图模式不持久化 | v1 明确；详情状态行形状不动 |
| 主图与详情图可能同时存在 | 事件在各自 `ctx.host` 上冒泡，只有源容器收到；缓存/hub 按 subject 共享 |
| 自选 40 行 | 走批量报价，不开每行订阅 |
| 隐藏 Vela 期间 K 线自身仍轮询 | 与分时无关；后续给控制器加 pause |
| 分时只支持单图布局 | 多 cell 点入口 toast 不切 |
| 1 分钟历史深度 | 分时只要当天/上一场，够用 |
| 东财 A/ETF 的 `ticker` 5 秒服务端轮询；没有 ticker 的 venue（如东财港美股）没有实时 | 现有 hub 行为，不是客户端 GET；无 ticker 时显示「实时不可用」，历史仍可看 |

## 13 · 落地清单

| # | 文件 | 内容 |
|---|---|---|
| 1 | `shared/venue-session.ts` | 搬入 `openWindows` + `sessionAt`/`nextOpenAt` |
| 2 | `host/feed/session.ts` | re-export |
| 3 | `host/invest/routes.ts` | `seriesParams` 接受结构化 `venue/ticker`；1m 读触发 watch |
| 3b | `host/invest/intraday-watch.ts` | 后端订阅 1m bars，经 `LiveBarRecorder` 落盘；会话结束/TTL 停 |
| 4 | `shared/invest/intraday.ts` | subject/point/series、VWAP、合并、时间轴、刻度、事实、缓存 key |
| 5 | `client/chart/intraday-series.ts` | `readSession`/`readPreviousClose`/`useIntradaySeries` |
| 5b | `client/chart/intraday-live.ts` | `subscribeBars`（展示）/`subscribeTicker`（头部）；只合并不聚合 |
| 6 | `client/chart/intraday-cache.ts` | localStorage 缓存 |
| 7 | `client/chart/venue-timeframes.ts` | `venueClockOf`（复用 `/sources` 缓存） |
| 8 | `client/components/intraday-view.tsx` | 模式条/事实条/图/十字线/数据窗/状态 |
| 9 | `client/components/chart-page.tsx` | 模式读写、入口事件、隐藏画布/空状态 |
| 10 | `client/components/instrument-detail-chart.tsx` + `instrument/builtin/chart.tsx` | 结构化 target、详情图入口/模式 |
| 11 | `client/chart/extensions.ts` | `VELA_MESSAGES.intraday`、`installVelaIntradayAction()`（主图/详情图都装）、`ctx.host` 冒泡事件、host→支持与否 的 WeakMap |
| 12 | `client/chart/vela-controller.ts` / `controller.ts` | composition 钉位、`refreshActions()`、`workspaceHost()` |
| 13 | `shared/watchlist.ts` + `host/quotes/bar-quotes.ts` | `sparkAverage`（VWAP） |
| 14 | `packages/dsh-invest-watchlist/src/client/grid.ts` + `grid-render.ts` | spark 单元值 `price;average`、`sparkDataUri` 的均价线与 `area:false` |
| 15 | `shared/document.ts` | `DEFAULT_TIMEFRAME_FAVORITES` 加 `'1'` |
| 16 | `client/chart/vela-locale.ts` / `i18nZh/En.ts` | 文案 |
| 17 | `client/styles.ts` | `.dsh-invest-intraday-*`、隐藏画布、容器查询 |
| 18 | 测试（§11） | 各自相关用例 |

## 14 · 实现备注（2026-12-04）

- 入口动作注册抽成 `installVelaIntradayAction()`：主图由 `configureVelaExtensions`
  调用，详情图由 `createVelaChart` 调用；两处的 composition 都钉了
  `dsh-invest.intraday`。支持与否只写 `intraday-entry.ts` 的 WeakMap，控制器建好后
  再写一次（元数据可能先到）。
- 客户端只展示**服务端 bar**：`intraday-live.ts` 的 `subscribeBars`/`subscribeTicker`
  不做聚合；`useIntradaySeries` 在开盘且没有 `bars` 通道时把 `stale` 置真，头部显示
  「实时不可用」。
- `host/invest/intraday-watch.ts` 只通过 `LiveBarRecorder` 落盘；`router.history` 在
  1m 读成功后调 `watchIntraday`（旁路失败不影响读）。
- 自选的 `sparkAverage` 由 `bar-quotes.ts` 用同一份 `vwapOf` 算；只有分钟线带
  `quoteVolume` 时才给，小时线退路不给。
- 入口事件监听在 `document` 上按「目标就是本图的 workspace host」认领：Vela 的
  host 可能是 portal，不在 `.dsh-invest-chart-root` 里；页面根容器仍作兜底。
- 分时视图在自身作用域内钉住深色画布的调色板（`--dsw-alias-label-*` 等）：宿主页面
  可能是浅色，直接继承会让深色画布上的文字变成近黑。视图还有最新点圆点/右侧价格
  标签、十字线左右轴标签、时间轴游标标签；无昨收时右轴整列不画。
- 已跑的相关用例：shared/venue-session、host 的 session/routes/intraday-watch/
  bar-quotes、client 的 chart page/extensions/intraday-\*/detail/view/live/entry、
  watchlist 的 grid/grid-render；核心与 watchlist 的 build（含类名覆盖）通过。
- **e2e 已跑**：`e2e/packages/chart/17-intraday.spec.ts`（route 拦截 1m/1d；截图
  `us20-intraday.png`/`us20-intraday-view.png`/`us20-intraday-cached.png`）。断言：
  1m 请求带结构化 `venue/ticker` 且无 `instrument`；视图 ready、价格线 >2 点、
  时间刻度含 15:00；休市刷新由文档恢复模式，前端缓存命中，0 次新增 1m 请求。
- **e2e 详情图**：`e2e/packages/watchlist/21-intraday-chart.spec.ts`（seed 自选 →
  整页详情 → 详情图顶栏「分时」）。窄档（详情分栏）事实条只留 4 项、时间刻度 3 枚、
  模式条换行；截图 `us22-detail-intraday*.png`。
- **e2e 自选分时列**：`e2e/packages/watchlist/25-spark-average.spec.ts`（替身
  `watchlist/quotes`，价格线 + 虚线均价；快照 `spark;sparkAverage` 两段）。
  截图 `us23-watchlist-spark.png`（走势格）/`us23-watchlist.png`。
- **真实联网 e2e**：`18-intraday-real.spec.ts`（Tiingo `AAPL` 1m，美股上一场
  `Intraday · 12-03`；无 route 替身，48.6s）、`20-intraday-alpaca.spec.ts`
  （Alpaca `AAPL` 1m，15.2s；只有成交量 → 价格线 + `Avg —`，不伪造均价）与
  `26-spark-real.spec.ts`（真实 Binance BTCUSDT 走势格，25.2s）都通过。
- **provider 可用性矩阵（实测）**：Tiingo ✅ 1m；Alpaca ✅ 1m（仅 volume）；
  **Sina ✅ A 股 1m + amount（新增 `sina.cn` history-only venue）**；
  TuShare ✅ `stk_mins` 返回 amount，但低档权限 **1 次/小时**，只留
  `TUSHARE_MINS_E2E=1` 手动故事；Polygon 1m 真实但当日配额用完；Infoway 1m
  支持但 Key 返回 401；东财空响应、腾讯 WAF 501、Yahoo 429、FMP 旧 1m 403，
  均未写成通过。
- **真实均价线**：`22-intraday-sina.spec.ts`（A 股 `sh600519`，7.5s）已跑出
  `Avg 1505.36` 与虚线均价——1m 的 `amount` 经 `Bar.amount → FeedBar.quoteVolume`
  进入 `vwapOf`；Tiingo/Alpaca 没有成交额，视图明确显示 `Avg —`，不伪造。
- **`sina.cn` 补齐为完整 A 股源**：history（1m–1w，1m 带 amount）+ catalog
  （`Market_Center.getHQNodeDataSimple` 的 `hs_a`，只收 sh/sz）+ quote
  （`hq.sinajs.cn`，GBK；价格/昨收/量额/开高低）+ **stream**。
- **A 股 stream**（`stock-stream.ts`）：
  - `ticker`：上游 WS `wss://w.sinajs.cn/wskt?list=sh600519`，一条连接一个标的；
    帧映射成 `StreamTicker`（价/昨收/开高低/量额/时间）；
  - `bars`：provider 自己每 5s 轮询 1m history（`limit: 4`），只发内容变化的 bar，
    帧形状 `{time,open,high,low,close,volume,quoteVolume}`；不把 `push` 声明成
    true（它确实是轮询），但浏览器只收 Hub 帧、不再发 GET；
  - `connKey` 带通道 + 标的，`unwatch: true`；`bars` 的 period 规范化 `1`→`1m`；
  - `StreamCaps.channelPush`：混合驱动按通道覆盖整体 `push`。新浪 A 股
    `ticker: true`（WS）/`bars: false`（轮询）；核心的报价订阅
    （`host/quotes/subscription.ts`）改读 `channelPush.ticker ?? push`，所以自选
    的 ticker 快路径真的走 WS，期货 ticker 也显式声明 `push: true`；
  - `init.openSocket` 新增可选握手 `headers`：核心 `openProxiedSocket` 透传给 `ws`
    的握手；新浪 WS 缺 `Referer`/`Origin` 会 403，A 股与期货两条流都用
    `SINA_WS_HEADERS`（实测 `sh600519=贵州茅台,...` 能推）；
  - 开盘时后端 `intraday-watch` 会因为 `bars` 通道存在而起 watch，收盘后的
    分时视图仍只读历史。实时 e2e 需要 A 股开盘，当前只做了单元测试与真实 WS
    握手/帧探测。
- A 股自选列真实 e2e：`24-spark-sina.spec.ts`——`sina.cn:sh600519` 走势格
  价格线 + 虚线均价都在；补 `channelPush` 后重跑 **18.0s** 通过，证明报价订阅
  走的是新浪 ticker WS（握手 headers 也一起走了）。
