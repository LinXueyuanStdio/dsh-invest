# 图表与自选的「分时」设计

**Status:** draft（待评审）
**Date:** 2026-12-04
**范围:** 核心图表页、标的详情页图表、自选表的分时列
**相关:** [个股分时：dataset + 详情页 tab](../plans/2026-11-27-symbol-intraday-tab.md)、
[实时拓扑](../../architecture/29-realtime-topology.md)

## 1 · 问题与目标

三个地方要看到同一条分时：

1. **图表 tab**（`nav.chart`）的 Vela 图表；
2. **标的详情页的 Vela 图表**（详情「图表」tab）；
3. **自选表的分时列**——这里只要折线 + 均线。

数据其实都在：1 分钟历史走 `history` 切面，实时更新走现有 hub 的实时通道（ticker/bars/trades）。
分时要做的是**把它们按「一场交易」组织起来**，并把同一份序列喂给三种渲染。

四条硬约束（本设计的骨架）：

- **开盘不轮询 HTTP**：整场历史一次给齐 + hub 的实时通道（按上游选）；只在断线/可见性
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
- **实时更新**：hub 的实时通道，按 venue 的 `stream.caps.channels` 选
  `ticker` / `bars` / `trades`，**不是只有 `bars`**。分时的 1 分钟是**点的
  粒度**，推送频率取决于上游：东财 `ticker` 5 秒、Binance/长桥的 `ticker` 是真
  推送、Finnhub 只有 `trades`。hub 的连接/主题复用仍然成立，但复用的是**通道**，
  不是某一条 `bars` 通道。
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

### 3.1 开盘日内

```
挂载/换标的
  ├─ 读前端缓存（最近一场）→ 先画
  ├─ 整场历史：一次 /router/history 1m [sessionStart, sessionEnd]
  │   limit 取传输上限（5000；一场最多 390 分钟，远低于它）
  └─ 订阅实时源：pickLiveSource(caps.stream.channels)
        ticker（首选）→ 每帧更新当前分钟的价格 + 累计量额增量
        bars（无 ticker）→ 形成中的 1 分钟 bar
        trades（只有逐笔）→ 每笔聚合进当前分钟
        none → 实时不可用（仅历史）
```

- **1 分钟是点粒度，不是刷新频率**。`ticker` 每来一帧（东财 5 秒、真推送源每个
  报价）就更新**当前分钟**的价格；当前点的 `time` 用帧的 `timestamp`，所以线尾
  连续地往右走；跨分钟时开新点。`bars` 退路的线尾停在分钟起点，这是它的限制。
- **当前分钟的量与额**：
  - `ticker`：用累计 `baseVolume`/`quoteVolume` 的**增量**（第一帧只建基线，
    不把整天的量算进当前分钟）；累计值回退说明换场/重置 → 重读整场。
  - `bars`：用 bar 自带的 `volume`/`quoteVolume`。
  - `trades`：每笔 `amount`（基础量）累加，额按 `price × amount`。
- **均价**：合并后的点用 `vwapOf` 算（历史点的 `quoteVolume` + 实时增量），
  与详情页/自选同一个定义。源没有成交额时只更新价格，均价停在最后一次已知的
  累计值，**不拿 close×volume 冒充**。
- **历史一次给齐**：x 轴固定为这一场（按 sessions 压缩午休），视图不提供缩放、
  拖动、分页回填，也不监听视口去取更多。
- **重读整场的时机**（每次一个请求，替换）：
  1. 实时源断线重连 / `onStatus(false→true)`；
  2. 页面由隐转显；
  3. 帧与最后一个点之间出现大的洞；
  4. `ticker` 的累计量额回退；
  5. 用户手动刷新。
- **收盘**用会话窗口的 `end` 设一个定时器，到点退订。视图里唯一的定时器是
  「开/收盘」，没有 `setInterval` 去 GET。
- **历史被上游截断**（`HistoryData.truncated`）：画出拿到的尾部并在头部说明，
  不自动翻页；分时的整场远小于上限，正常不会发生。
- **没有 mux / 源没有任何实时通道**：不轮询；显示「实时不可用，数据截至 HH:MM」+
  手动刷新（手动刷新才发一次整场历史读）。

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

### 3.3 实时源选择（hub 通道复用）

| 通道 | 帧字段 | 更新什么 | 频率 |
|---|---|---|---|
| `ticker` | `last` / `prevClose` / `baseVolume` / `quoteVolume` / `timestamp` | 当前分钟价格、量额增量、昨收 | 上游推送或轮询（东财 5s；推送源每 tick） |
| `bars` | 1m OHLCV + `quoteVolume` | 当前分钟收盘/量/额 | 上游推送或服务端轮询（东财 5s） |
| `trades` | 每笔 `price` / `amount` / `timestamp` | 当前分钟价格与量额累加 | 上游逐笔 |
| 无 | — | 只有历史 | — |

- **选择顺序 `ticker` > `bars` > `trades`**：`ticker` 字段最全、最轻（不带周期），
  才是「最新价订阅」；`bars` 受 timeframe 与 provider 的 bars 实现限制，作为退路；
  `trades` 逐笔量大，最后。
- 三条都是现有 `MarketPort` 的通道（`subscribeTicker` / `subscribeSeries` /
  `subscribeTrades`）；`ticker`/`trades` 的 topic 不含周期，`bars` 含周期。
  页面唯一那条 mux 连接与 hub 主题复用不变。
- venue 声明了哪条通道由 `/sources` 的 `caps.stream.channels` 给出；没有
  `caps`（旧宿主）按 `capabilities.stream` 粗判，再不行就只显示历史。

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
| 图表 tab 的 Vela 图 | 完整分时视图（轴/量柱/十字线/数据窗/事实条） | `useIntradaySeries(subject)`：缓存 + 整场历史 + hub 实时通道（ticker/bars/trades） |
| 详情页的 Vela 图 | 同一份完整分时视图 | 同一个 hook；subject 来自 `DetailContext.target` |
| 自选的分时列 | 只要价格折线 + 均价虚线（无轴/量柱/十字线） | 宿主已有的批量报价：`spark` + 新增 `sparkAverage` |

共用的是**纯函数与渲染**：

- `shared/invest/intraday.ts` 的 `pointsOfBars` / `mergeIntraday` / `vwapOf` /
  `sessionTimelineOf` / `intradayScaleOf` / `intradayFactsOf`；
- `client/chart/intraday-live.ts` 的 `pickLiveSource` / `applyLiveFrame`（实时帧
  聚合成分钟点，ticker/bars/trades 三条分支都可单测）；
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
2. 开盘：整场历史一次给齐 + hub 实时通道（按上游选 `ticker`/`bars`/`trades`）；**没有定时 HTTP 轮询、没有分页**。
3. 休市：前端缓存 > 后端缓存（`/router/history` 的 bars 缓存/湖）> 上游一次。
4. 所有读取/订阅/渲染吃结构化字段；不在新代码里拆 instrument 串。
5. 模式可持久化（主图）；「K线」一键回原周期；默认 chips 放出 `1` 分。

**非目标**

- 不新增 `intraday` 切面 / `/router/intraday` / 新 WS 通道。
- **不做缩放/拖动/按视口分页回填**：日内走势一屏完全可见，历史一次给齐；视图
  不监听视口变化去请求更多历史。
- 不做 5 日分时、副图指标。
- 不接 24x7 市场（加密、预测市场）——没有「一场交易」。
- 详情图的模式**不持久化**（v1 仅在本次打开内有效；详情状态行保持现有形状）。
- 不改详情页「分时」tab（继续用 `eastmoney:symbol-trends` dataset）。
- 不让 agent 动作驱动分时模式（后续可加 `chart.open_intraday`）。
- 不做逐笔列表/Level-2/盘口；`trades` 只作为分时聚合的实时源之一，不是逐笔 UI。

## 6 · 方案取舍

| 方案 | 做法 | 结论 |
|---|---|---|
| A · 1m history + hub 实时通道 + 前端缓存 | 复用现有 history/stream/cache | **选它**。零新增契约，开盘零轮询，休市零请求 |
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

/** 按 venue 声明的通道选实时源：ticker > bars > trades > 无。 */
export type LiveSource = 'ticker' | 'bars' | 'trades';
export function pickLiveSource(channels: readonly StreamChannel[] | undefined): LiveSource | undefined;

export type LiveFrame =
  | { readonly channel: 'ticker'; readonly ticker: StreamTicker }
  | { readonly channel: 'bars'; readonly bar: IntradayBar }
  | { readonly channel: 'trades'; readonly trade: StreamTrade };

subscribeLive(subject: IntradaySubject, source: LiveSource, onFrame: (frame: LiveFrame) => void, onError): () => void;

useIntradaySeries(
  subject: IntradaySubject,
  clock: VenueClock | undefined,
  channels: readonly StreamChannel[] | undefined,
): IntradaySeriesState;
```

- `readSession` 走 §7.2 的结构化参数；窗口是整场 `[start,end]`，`limit: 5000`，
  一次读完，不做多页。
- `pickLiveSource` 只读 venue 的 `caps.stream.channels`（结构化），不猜。
- `subscribeLive`：
  - `ticker` → `sharedMarketStream().subscribeTicker`（topic 不含周期）；
  - `bars` → `subscribeSeries`，`timeframe: '1'`；
  - `trades` → `subscribeTrades`。
  `family/contract` 来自 subject（§7.1）。
- `useIntradaySeries` 负责缓存/整场读/实时帧聚合/开收盘/断线重读/可见性；视图与
  两个 Vela 图共用它。它**没有视口监听**：图固定整场，不需要为了拖动去取更多。
  聚合是纯函数：`applyLiveFrame(points, frame, state) → { points, state }`
  （当前分钟替换/追加、累计量额增量、时间戳推进线尾），放在共享层可单测。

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
- `tests/client/chart/intraday-live.spec.ts`（纯函数）：`pickLiveSource` 的顺序
  （ticker > bars > trades > 无）；`ticker` 同分钟多帧只一个点、价格按帧更新、
  线尾时间推进；跨分钟开新点；累计 `baseVolume/quoteVolume` 增量（首帧只建基线）；
  累计回退触发重读；`bars` 退路的分钟对齐；`trades` 逐笔累加。
- `tests/client/chart/intraday-io.spec.ts`：`readSession` 只发**一次**请求，参数
  带 `venue/ticker/market/type`（**不含 instrument**）、`from=sessionStart`、
  `to=sessionEnd`、`limit=5000`；有 `ticker` 时**订 ticker 而不是 bars**，帧按
  上游节奏到达（假定时器推两帧 5 秒，断言当前分钟价格更新两次）；断线/可见性
  恢复**重读整场一次**；**推进 30 秒假定时器后历史请求数仍是 1**；没有任何实时
  通道时不轮询、显示「实时不可用」。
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
| `bars` 退路的线尾停在分钟起点 | 已知限制；`ticker`/`trades` 路径线尾连续 |
| venue 只声明 `trades` | 支持逐笔聚合；只声明 `orderbook` 的源没有实时，显示「实时不可用」 |
| 没有 mux 的部署 | 不轮询；显示「实时不可用」+ 手动刷新 |
| 详情图模式不持久化 | v1 明确；详情状态行形状不动 |
| 主图与详情图可能同时存在 | 事件在各自 `ctx.host` 上冒泡，只有源容器收到；缓存/hub 按 subject 共享 |
| 自选 40 行 | 走批量报价，不开每行订阅 |
| 隐藏 Vela 期间 K 线自身仍轮询 | 与分时无关；后续给控制器加 pause |
| 分时只支持单图布局 | 多 cell 点入口 toast 不切 |
| 1 分钟历史深度 | 分时只要当天/上一场，够用 |
| 东财 A/ETF 的 `ticker` 5 秒服务端轮询、港美股走 `bars` 5 秒 | 现有 hub 行为，不是客户端 GET；共享、去重、休市降频 |

## 13 · 落地清单

| # | 文件 | 内容 |
|---|---|---|
| 1 | `shared/venue-session.ts` | 搬入 `openWindows` + `sessionAt`/`nextOpenAt` |
| 2 | `host/feed/session.ts` | re-export |
| 3 | `host/invest/routes.ts` | `seriesParams` 接受结构化 `venue/ticker` |
| 4 | `shared/invest/intraday.ts` | subject/point/series、VWAP、合并、时间轴、刻度、事实、缓存 key |
| 5 | `client/chart/intraday-series.ts` | `readSession`/`readPreviousClose`/`useIntradaySeries` |
| 5b | `client/chart/intraday-live.ts` | `pickLiveSource`、`subscribeLive`（ticker/bars/trades）、`applyLiveFrame` |
| 6 | `client/chart/intraday-cache.ts` | localStorage 缓存 |
| 7 | `client/chart/venue-timeframes.ts` | `venueClockOf`（复用 `/sources` 缓存） |
| 8 | `client/components/intraday-view.tsx` | 模式条/事实条/图/十字线/数据窗/状态 |
| 9 | `client/components/chart-page.tsx` | 模式读写、入口事件、隐藏画布/空状态 |
| 10 | `client/components/instrument-detail-chart.tsx` + `instrument/builtin/chart.tsx` | 结构化 target、详情图入口/模式 |
| 11 | `client/chart/extensions.ts` | `VELA_MESSAGES.intraday`、顶栏动作（`ctx.host` 冒泡事件）、host→支持与否 的 WeakMap |
| 12 | `client/chart/vela-controller.ts` / `controller.ts` | composition 钉位、`refreshActions()`、`workspaceHost()` |
| 13 | `shared/watchlist.ts` + `host/quotes/bar-quotes.ts` | `sparkAverage`（VWAP） |
| 14 | `packages/dsh-invest-watchlist/src/client/grid.ts` + `grid-render.ts` | spark 单元值 `price;average`、`sparkDataUri` 的均价线与 `area:false` |
| 15 | `shared/document.ts` | `DEFAULT_TIMEFRAME_FAVORITES` 加 `'1'` |
| 16 | `client/chart/vela-locale.ts` / `i18nZh/En.ts` | 文案 |
| 17 | `client/styles.ts` | `.dsh-invest-intraday-*`、隐藏画布、容器查询 |
| 18 | 测试（§11） | 各自相关用例 |
