# 图表页「分时」设计（按实时数据面重写）

**Status:** draft（待评审）
**Date:** 2026-12-04
**范围:** 核心图表页（`nav.chart`）
**相关:** [个股分时：dataset + 详情页 tab](../plans/2026-11-27-symbol-intraday-tab.md)、
[分时与分钟级 provider 覆盖设计](2026-11-26-intraday-provider-coverage-design.md)、
[实时拓扑](../../architecture/29-realtime-topology.md)

## 1 · 问题

图表 tab 的周期条是 Vela 的 `1/5/15/30/60/240/D/W/M`，没有用户熟悉的「分时」。
数据其实都在：1 分钟历史走 `history` 切面，实时尾巴走现有的 hub `bars` 通道。
上一版设计新增 `intraday` 切面 + `/router/intraday` + 30 秒轮询，是错的——
它给已有能力又包了一层，还在开盘时用 HTTP GET 轮询。

同时，新图默认 pin 的 chips 是 `15/60/240/D/W`，1 分档默认不露面。

## 2 · 现有实现盘点

### 2.1 分时画法（复用为基准）

`integrations/dsh-invest-provider-eastmoney/src/client/intraday-tab.tsx` 的
`TrendChart` 已经做对四件事：昨收中轴（左价格右百分比）、按交易时段铺横轴
（午休压缩）、分钟量柱、五档网格与时间刻度。它缺十字线/数据窗、量柱按分钟着色、
最新价标签、键盘/触屏——这正是「现代分时交互」要补的。

### 2.2 数据面（这次不新增切面）

- **1 分钟历史**：`history` 切面 + `/router/history?timeframe=1m`
  已经存在；东财的 1m 走 `trends2`，返回 `quoteVolume`（成交额）与 `volume`，
  `FeedBar` 把它带上 wire（`host/feed/index.ts:69-78`）。
- **实时尾巴**：hub 的 `bars` 通道 + 客户端 `sharedMarketStream().subscribe`
  （`client/chart/market-stream.ts`）已经存在。东财的 `bars` 驱动每 5 秒读一次
  尾部两根、只发变化帧、按 `(venue,symbol,timeframe)` 共享一条上游
  （`integrations/.../host/bars-stream.ts`）。这就是「最新价订阅」，且是现成的。
- **缓存**：`/router/history` 已经经过 bars 缓存/湖/单飞（`host/feed/bars-cache.ts`）；
  前端再加一层「最后一场分时」的 localStorage，用于休市直接秒开。
- **交易时段**：`host/feed/session.ts` 的 `openWindows()` 是纯函数（只依赖
  `shared/venue-clock.ts`），能算周末/节假日/午休/半日市。客户端要用它，把它
  搬到 `shared/`，host 侧保留 re-export。
- **上一场收盘价**：`/router/history?timeframe=1d` 的最后几根日线即可；按 venue
  时钟取「交易日早于当前场」的最后一根。

**结论：不需要新切面、不需要新路由、不需要新 WS 通道。** 1m `history` 就是
「分段日内历史」，hub 的 `bars` 通道就是「最新价订阅」。新增切面只会把这两样
各复制一份，并重新引入客户端轮询。

## 3 · 数据路径（核心）

### 3.1 开盘日内

```
挂载/换标的
  ├─ 读前端缓存（同一场）→ 先画出来
  ├─ 分段历史：/router/history 1m [sessionStart, now]（一次 GET；命中后端缓存则更快）
  └─ 订阅：sharedMarketStream().subscribe({timeframe:'1m'})  ← hub 的 bars 通道
        └─ 每帧 1 分钟 bar：按分钟替换/追加，重算 VWAP 与事实条
```

- **只在开盘时订阅**。帧里形成中的那一分钟会反复来，按 `time` 替换；新的一分钟
  追加。价格、量、成交额都来自帧。
- **均价**用会话累计 VWAP：`ΣquoteVolume / Σvolume`（东财 `f58` 的定义就是它；
  A 股/港美股 1m 都带成交额）。流帧没有成交额时，价格/量照更新，均价停在上一次
  分段历史的累计值，**不拿 close×volume 冒充**。
- **分段补齐**只在这些时机发一次历史读（不是定时器）：
  1. 订阅晚于首帧（首帧是 `from=sessionStart`，之后正常不需要）；
  2. 订阅断线重连 / `onStatus(false→true)`；
  3. 页面重新可见（`observePanelVisibility` 由隐转显）；
  4. 帧与最后一个点之间出现 >1 分钟的洞。
  读的窗口是 `[lastPoint + 60s, min(now, sessionEnd)]`，不是整天。
- **收盘**：用会话窗口的 `end` 设一个定时器，到点退订（hub 的 bars 驱动会按休市
  降频，但没必要留着）；退订前不需要再读——最后那根形成中的 bar 会在收盘后
  被驱动的下一枪定稿。
- **不开市**：不订阅，不设定时器；只显示最近一场（见 §3.2）。
- **没有 mux / 源没有 bars 流**：不轮询。显示「实时不可用，数据截至 HH:MM」+
  手动刷新；手动刷新才发一次分段历史读。

**明确不做的事**：视图里没有 `setInterval` 去 GET。唯一的定时器是「开/收盘」。

### 3.2 休市 / 盘前

```
读前端缓存（venue:ticker:sessionDate）
  ├─ 命中且就是最近一场 → 直接画，0 请求
  └─ 未命中 → 一次 /router/history 1m [sessionStart, sessionEnd]
        （后端缓存/湖优先；都没有才打上游）
```

- 前端缓存按「最近一场」存（sessionDate 由 venue 时钟算），存
  `{previousClose, points, savedAt}`；LRU 保留 20 条，写失败静默忽略。
- 盘前（今天是交易日但未开盘）显示上一场，并标它的日期；开市定时器到点切到
  今天这一场（重新走 §3.1）。
- 周末/节假日同理：显示上一场，带日期。

### 3.3 复用 hub 的具体口径

- 用 `client/chart/market-stream.ts` 的 `sharedMarketStream()`，与 K 线共用
  页面唯一那条 mux 连接、同一个 `bars` kind、同一份 hub 主题。
- 订阅的 `timeframe` 是**契约写法 `'1m'`**（`host-provider.subscribe` 也是把
  Vela 的 `'1'` 翻成 `'1m'` 再发），`family/contract` 与 K 线同源
  （`marketIdentityOfTicker(ticker)`）。
- 同一个 `(venue,symbol,timeframe,session,workspace)` 的订阅在 hub 里是**一个**
  上游：分时视图与隐藏的 K 线图（若它也在 1m）拿同一份帧。
- 宿主侧仍是东财驱动每 5 秒读一次上游（服务端轮询、去重、共享）；这是现有
  `bars` 通道的行为，不是客户端 HTTP。

### 3.4 交易时段与「最近一场」

把 `host/feed/session.ts` 的 `openWindows()` 搬到 `shared/venue-session.ts`
（纯函数、只依赖 `shared/venue-clock.ts`），新增：

```ts
/** 最近一场（进行中就给到收盘）与当地交易日。 */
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

- 24x7 / 无时钟 → `undefined`，分时入口不出现（分时是「一场交易」的图）。
- 周末、`holidays`、多段 sessions、半日市都由 `openWindows` 决定。
- host 的 `host/feed/session.ts` 改为 re-export，现有 import 与测试不动。

### 3.5 上一场收盘价

`/router/history?timeframe=1d&limit=3`，按 venue 时钟取
「当地日期 < 当前场日期」的最后一根收盘。日线在 UTC 零点、按当地日期比较，
避免把今天形成中的日线当昨收。随分时载荷一起缓存。

## 4 · 现代分时交互规格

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
- 横轴按 venue 时钟的 sessions 铺；午休压缩；时间刻度由 sessions 生成（每段首/
  中/尾，交界合并为一枚 `11:30/13:00`）。半日市照常铺满全天，线早收。
- 量柱按该分钟价格相对上一分钟的方向取涨/跌色（第一根对昨收）。
- 最新点实心点 + 右侧价格标签。
- 事实条的「今开/最高/最低/成交量」都从 points 派生，不另读接口。

### 4.2 十字线与数据窗

- 竖线吸附最近的一分钟（按点的 x 位置，不是像素平均）；横线吸附该分钟价格。
- 左右轴与时间轴显示标签；**数据窗**显示时间、价格、涨跌幅、均价、成交量；
  缺失字段整行不显示，不补 0。
- 数据窗跟随指针/手指，靠边翻侧；鼠标离开隐藏；触屏抬手保留到下一次点击。
- 键盘：图可聚焦，←/→/Home/End/Esc；数据窗是 `aria-live="polite"` 的可见文本。
- 十字线用独立 `<g>`/DOM 覆盖层，只重画这一层，不重算折线。

### 4.3 状态

| 状态 | 界面 | 字典 key |
|---|---|---|
| 加载中 | 「分时加载中…」 | `chart.intraday.loading` |
| 无点 | 「暂无分时数据。」+ 刷新 | `chart.intraday.empty` |
| 历史读取失败 | 「分时不可用」+ 原因 + 重试 | `chart.intraday.unavailable` |
| 实时不可用 | 「实时不可用，数据截至 HH:MM」+ 刷新 | `chart.intraday.stale` |
| 该源不分时 | 「该源没有分时」+ 回 K 线 | `chart.intraday.unsupported` |
| 无昨收 | 图照画；不画基线/右轴；不写涨跌 | — |

展示的是上游最近一场（周末/盘前是上一场），用最后一个点 + venue 时钟标出当地
交易日；等于今天写「分时」，否则写「分时 · 07-18」「上一交易日」。**「数据
HH:MM」用最后一个点的时间**，不是取数时刻。

### 4.4 响应式与移动端

- 图表页已经是 `container: dsh-invest-chart`（`styles.ts:1843`），只用容器查询。
- 容器 < 420px：事实条折两行、隐藏次要项、时间刻度减到 3 枚；图表最小高 180px，
  量柱 18%。
- 触屏：`touch-action: pan-y`，命中区 ≥ 40px，不依赖 hover。

## 5 · 目标 / 非目标

**目标**

1. 图表 tab 的周期条旁出现「分时」；只在该 venue 有真实交易时段且支持 1m 时出现。
2. 开盘：一次分段历史 + hub `bars` 订阅；**没有任何定时 HTTP 轮询**。
3. 休市：前端缓存 > 后端缓存（`/router/history` 的 bars 缓存/湖）> 上游一次。
4. 分时视图按 §4 画和交互，视觉以详情页 `TrendChart` 为基准并补齐交互。
5. 模式可持久化；「K线」一键回到原周期；默认 chips 放出 `1` 分。

**非目标**

- 不新增 `intraday` 切面 / `/router/intraday` / 新 WS 通道（上一版方案作废）。
- 不做 5 日分时、副图指标。
- 不接 24x7 市场（加密、预测市场）——没有「一场交易」。
- 不改详情页「分时」tab（它继续用 `eastmoney:symbol-trends` dataset）。
- 不让 agent 动作驱动分时模式（后续可加 `chart.open_intraday`）。
- 不做逐笔/Level-2/盘口。

## 6 · 方案取舍

| 方案 | 做法 | 结论 |
|---|---|---|
| A · 1m history + hub bars + 前端缓存 | 复用现有 history/stream/cache | **选它**。零新增契约，开盘零轮询，休市零请求 |
| B · 新增 `intraday` 切面 + 路由 + 30s 轮询 | 上一版 | 否：复制已有能力，开盘仍在 GET |
| C · 直接订阅 `eastmoney:symbol-trends` dataset | 用 dataset 推送 | 否：核心绑死东财；dataset 是横截面面，不装时间序列 |
| D · Vela 图表类型/渲染层 | 在 Vela 里画 | 否：纵轴由 bar 定、时间轴不压缩、十字线读 OHLC |

## 7 · 模块与契约

### 7.1 纯函数（双半共享）

`shared/venue-session.ts`：`openWindows()`（从 host 搬来）+ `sessionAt()` +
`nextOpenAt()` + re-export。

`shared/invest/intraday.ts`：

```ts
export interface IntradayPoint {
  readonly time: number;        // epoch ms
  readonly price: number;
  readonly average?: number;    // 会话累计 VWAP
  readonly volume?: number;
  readonly amount?: number;     // quoteVolume
}
export interface IntradaySeries {
  readonly previousClose?: number;
  readonly points: readonly IntradayPoint[];
  readonly session: { readonly start: number; readonly end: number; readonly date: string };
}

/** 合并帧/分段：按 time 去重，后者赢；升序。 */
export function mergeIntraday(previous: readonly IntradayPoint[], incoming: readonly IntradayPoint[]): IntradayPoint[];
/** 由 bars 算 points（price=close，amount=quoteVolume，累计 VWAP）。 */
export function pointsOfBars(bars: readonly IntradayBar[]): IntradayPoint[];
/** 会话时间轴：x 比例（午休压缩）、刻度、最近点。 */
export function sessionTimelineOf(clock: VenueClock | undefined, series: IntradaySeries): Timeline;
/** 昨收中轴 + 五档刻度。 */
export function intradayScaleOf(points, previousClose): Scale;
/** 事实条与当地交易日标签。 */
export function intradayFactsOf(series): Facts;
/** 前端缓存 key。 */
export function intradayCacheKey(instrument: string, sessionDate: string): string;
```

`IntradayBar` 是 `/router/history` 返回的 `FeedBar`（含 `quoteVolume`）。

### 7.2 客户端读取与订阅（`client/chart/intraday-series.ts`）

```ts
/** 分段历史：一次 GET，可带 from/to/limit；命中宿主的 bars 缓存/湖。 */
readSegment(instrument: ChartInstrument, window: { from: number; to: number }, signal?: AbortSignal):
  Promise<readonly FeedBar[]>;

/** 上一场收盘：1d 日线里按当地日期挑。 */
readPreviousClose(instrument: ChartInstrument, sessionDate: string): Promise<number | undefined>;

/** 最新价订阅：复用页面唯一 mux 连接的 hub bars 通道（1m）。 */
subscribeMinutes(instrument: ChartInstrument, onBar: (bar: StreamBar) => void, onError): () => void;
```

- `readSegment` 走 `/router/history`（`venue`/`ticker`/`market`/`type`/`from`/`to`/
  `limit`），解析出 `FeedBar`；`quoteVolume` 保留。
- `subscribeMinutes` 走 `sharedMarketStream().subscribe`，`timeframe: '1m'`，
  `family/contract` 与 K 线同源；帧类型是 `OHLCV & { quoteVolume?: number }`。
- 两者都不在视图里开定时器。

### 7.3 前端缓存（`client/chart/intraday-cache.ts`）

- localStorage，键 `dsh-invest:intraday:v1:<venue>:<ticker>:<sessionDate>`。
- 值 `{ previousClose, points, savedAt }`；读取校验形状，坏数据丢弃。
- LRU 20 条；写失败静默；没有 localStorage 时退化为无缓存（fail open）。

## 8 · 图表页接线

### 8.1 模式

分时不是 Vela 周期，也不写 `chart.json.timeframe`；模式在文档扩展：

```jsonc
"extensions": { "dshInvest": { "intraday": true } }
```

- 挂载时只认 `=== true`；**不因 `/sources` 未到就清标记**（未知 ≠ 没有）。
- 已知不支持（会话语义不成立 / 无 1m）时视图显示「该源没有分时」+ 回 K 线，
  标记保留，由用户决定退出。
- 挂载不写文档；只有用户点「分时」/「K线」才写一次。

### 8.2 入口

- K 线模式：Vela 顶栏动作，钉在周期 chips 后
  （`left: ['symbol','timeframes','dsh-invest.intraday','style',...]`）。
  `label: VELA_MESSAGES.intraday`、`align: 'left'`、`mobile: 'menu'`。
  `when`：`hostVenueSession(venue)` 有真实时段（非 24x7）且
  `hostVenueTimeframes(venue)` 含 `'1'`；`run` 派发
  `dsh-invest:open-intraday` 事件，由 `chart-page` 切模式并持久化。
- 分时模式：视图自己的模式条：`● 分时` + `K线` + 数据时刻 + 刷新。
- Vela 的 `when` 会在换标的/切活动 cell 时重新求值（`onCellMarketChanged` /
  `projectActiveCell` 都调 `renderActions()`）；`/sources` 晚到时由
  `controller.refreshActions()` 补一次。

### 8.3 画布与状态

- 分时模式下 `.dsh-invest-chart-canvas` 加 `is-intraday-hidden`
  （`visibility:hidden; pointer-events:none`），**不卸载** Vela。
- 分时视图绝对定位盖住画布区；背景不透明；z-index 低于页面弹窗。
- 分时模式下隐藏页面自己的 K 线空状态卡，否则它会盖住视图。
- 关闭分时：去掉隐藏类，Vela 用它现在的状态（周期、指标、画线都没动）。

### 8.4 换标的 / 推送

- `onActiveCellChange`/`onMarketChange` 把新 instrument 传给视图；视图重读
  （先缓存，再分段，再订阅）。新 venue 没有时段/1m → 退化到 K 线 + toast。
- `followDisplayAction` 不处理分时扩展；它照旧同步 symbol/timeframe。

## 9 · 默认 chips 放出 1 分

- `DEFAULT_TIMEFRAME_FAVORITES` 改为 `['1','15','60','240','D','W']`。
- 新图铺 chips 时按 venue 支持的周期过滤；过滤后为空则保留默认（fail open）。
  只供日线的 venue 不出现点了就报错的 1 分 chip。
- 已有图表保留用户自己的 chips。

## 10 · 测试

只跑各自相关用例，不跑全量。

- `tests/shared/venue-session.spec.ts`：`sessionAt`/`nextOpenAt` 的周末、节假日、
  午休、半日市、24x7、无时钟；`openWindows` 的既有用例保持绿。
- `tests/client/chart/intraday-series.spec.ts`（纯函数）：合并去重、VWAP
  （有/无 quoteVolume）、上一场收盘挑选（UTC 日线 + 当地日期）、缓存 key。
- `tests/client/chart/intraday-timeline.spec.ts`：CN/HK/US 的 x 映射与午休压缩、
  半日市、无 clock 回退、昨收中轴、刻度、最近点二分、事实条、当地交易日。
- `tests/client/chart/intraday-series-io.spec.ts`：`readSegment` 只发一次请求；
  订阅走 `sharedMarketStream` 的 `1m`；断线/可见性恢复只补一段；**推进 30 秒
  假定时器后历史请求数仍是 1**；没有 mux 时不轮询、显示「实时不可用」。
- `tests/client/chart/intraday-cache.spec.ts`：命中/未命中、坏数据丢弃、LRU、
  localStorage 不可用。
- `tests/client/components/intraday-view.spec.tsx`：状态文本、双轴/线/量柱/时间
  刻度、十字线与数据窗、键盘、刷新/重试、无昨收、不把上一场标成今天。
- `tests/client/components/chart-page-intraday.spec.tsx`：入口事件切模式并持久化；
  「K线」不动 timeframe；多 cell 布局不切并 toast；`/sources` 未到不清标记；
  分时模式下 K 线空状态卡不覆盖；`refreshActions` 晚到补投影。
- e2e：`EASTMONEY_TRENDS_ORIGIN` 替身 + 图表页点「分时」→ 事实条/图/时间刻度
  → 悬停数据窗 → 截图；拦截 `/router/history`，开盘场景等 10 秒断言没有新的
  历史请求（订阅在推）；休市场景先预热缓存再刷新页面，断言 0 次历史请求。
  产物落 `artifacts/e2e`，自己打开看。

## 11 · 风险与已知差异

| 风险 | 处理 |
|---|---|
| 流帧没有 `quoteVolume` 的源，均价只能停在上一次分段 | 不伪造；东财的 `frameBarOf` 已带 quoteVolume；其它源后续补 |
| 没有 mux 的部署 | 不轮询；显示「实时不可用」+ 手动刷新 |
| 隐藏 Vela 期间仍在轮询（K 线自身） | 与分时无关；后续给控制器加 pause |
| 分时只支持单图布局 | 多 cell 布局点入口 toast 不切 |
| 模式不能被 agent 驱动 | v1 非目标；后续加动作 |
| 详情页 tab 与新视图的算法重复 | 后续把分时图提成核心渲染器共用 |
| 1 分钟历史深度（Yahoo 7 天、东财 5 天） | 分时只要当天/上一场，够用 |
| 东财 bars 驱动 5 秒服务端轮询 | 这是现有 hub 行为，不是客户端 GET；共享、去重、休市降频 |

## 12 · 落地清单

| # | 文件 | 内容 |
|---|---|---|
| 1 | `shared/venue-session.ts` | 搬入 `openWindows` + `sessionAt`/`nextOpenAt` |
| 2 | `host/feed/session.ts` | 改为 re-export |
| 3 | `shared/invest/intraday.ts` | 类型、合并/VWAP、时间轴、刻度、事实、缓存 key |
| 4 | `client/chart/intraday-series.ts` | 分段历史、上一场收盘、`subscribeMinutes` |
| 5 | `client/chart/intraday-cache.ts` | localStorage 缓存 |
| 6 | `client/chart/host-provider.ts` | `hostVenueSession`/`hostVenueClock` 读侧 |
| 7 | `client/components/intraday-view.tsx` | 模式条/事实条/图/十字线/数据窗/状态 |
| 8 | `client/components/chart-page.tsx` | 模式读写、入口事件、隐藏画布/空状态、推送 |
| 9 | `client/chart/extensions.ts` | `VELA_MESSAGES.intraday`、顶栏动作 |
| 10 | `client/chart/vela-controller.ts` | composition 钉位、`refreshActions()` |
| 11 | `client/chart/controller.ts` | 端口加 `refreshActions?()` |
| 12 | `shared/document.ts` | `DEFAULT_TIMEFRAME_FAVORITES` 加 `'1'` |
| 13 | `client/chart/vela-locale.ts` / `i18nZh/En.ts` | 文案 |
| 14 | `client/styles.ts` | `.dsh-invest-intraday-*`、隐藏画布、容器查询 |
| 15 | 测试（§10） | 各自相关用例 |
