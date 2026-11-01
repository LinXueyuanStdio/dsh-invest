# 本地回放市场（spot / USDM perp）· 架构设计 v2

- 状态：草案 v2（待评审；**尚未实现**）
- 日期：2026-11-02
- 落点：`integrations/dsh-invest-provider-binance`
- 关联：
  - [`2026-10-26-market-data-lake-design.md`](./2026-10-26-market-data-lake-design.md)（湖的目录、读取、`BarStore` 接缝）
  - [`e2e/autotrading/README.md`](../../../e2e/autotrading/README.md)（市场抽象、回放模拟、湖管理、自动化任务监听日志）
  - [`docs/architecture/11-layering.md`](../../architecture/11-layering.md)（一套策略 × 三种执行器；本设计**不**沿用它的统一执行器入口）
  - [`docs/architecture/14-backtest.md`](../../architecture/14-backtest.md)（撮合、成本、防前视）
  - `U-18`（`paper` / `live` 由谁实现）、`BU-3`（backtest 与 sandbox 共用撮合）

> **v2 的修订原因**（用户 2026-11-02 的三条指示）：
>
> 1. 不是 `binance-paper`，而是 **`binance-spot-paper`** 与 **`binance-futures-usdm-perp-paper`** 两个市场；
> 2. **不要一个统一的下单入口**：每个交易所、每个品种都有自己的一套下单入口，相应地有自己的一套持仓；
> 3. **缺数据默认报错**；执行器**只做回放**。
>
> 因此 v1 里“把本地交易所包成 `TradingExecutor`、走 `trade.place`/订单门/`TradingRun`”的那条路**整体删掉**。本地的每个市场是独立的模拟器：自己的账户、自己的持仓、自己的订单入口、自己的时钟。

## 0 · 一句话

在 Binance 集成包里实现**两个独立的本地回放市场**：

| 市场实例 | 动作命名空间 | 账户/持仓 |
|---|---|---|
| `binance-spot-paper` | `binance-spot-paper.*` | `quoteCash` + 每个 base 的多头持仓（不可做空） |
| `binance-futures-usdm-perp-paper` | `binance-futures-usdm-perp-paper.*` | `wallet` + 每个 symbol 的有符号持仓（可多可空，带保证金） |

每个市场有自己的 `create/connect/state/order/cancel/positions/advance/reset/close` 动作；**没有**跨市场的 `order`，没有共享的 `TradingAccount`/`TradingRun`，也没有 `trade.place` 那条统一入口。两者只共享底层的 `ReplayClock` / `MarketWindow` / `Matching` / `Fees` / `Filters` 纯函数，以及同一份本地湖。

## 1 · 为什么不再走统一执行器

core 现有的统一路径是给 live/testnet/内置 paper 用的：

| 事实 | 证据 |
|---|---|
| 订单只有一个入口 `trade.place`，经订单门/风控/journal | [`actions.ts:579`](../../../packages/dsh-invest/src/host/trading/actions.ts) 的 `trade.place`；[`order-gate.ts`](../../../packages/dsh-invest/src/host/trading/order-gate.ts) |
| 执行器契约是 `TradingExecutor`，按账户的 `executorId` 选 | [`executors.ts:15`](../../../packages/dsh-invest/src/host/trading/executors.ts) |
| 账户是资金/权限边界，持仓是账户的派生 | [`types.ts`](../../../packages/dsh-invest/src/shared/trading/types.ts) 的 `TradingAccount` / `HoldingView` |
| 内置 paper 无行情、按订单价立即成交 | [`paper.ts:2`](../../../packages/dsh-invest/src/host/trading/paper.ts)、`:132-143` |

这套形状适合“一个账户、一个策略、一条 Run”的实盘/模拟盘，但它把**所有市场塞进同一个订单入口**，并且持仓挂在 `TradingAccount` 上。用户要的是相反的：

> 每个交易所、每个品种都有自己的一套下单入口，相应地有自己的一套持仓。

所以本地回放**不进** `TradingExecutor` 注册表，也不走订单门：

- `binance-spot-paper.order` 只改 spot 市场的 `quoteCash` 与 base 持仓；
- `binance-futures-usdm-perp-paper.order` 只改 perp 市场的 `wallet` 与有符号持仓；
- 两个市场各有自己的 `state.json`/`events.jsonl`，互不共享账户、保证金或持仓；
- agent 要交易哪个市场，就调那个市场的 `*.order`；没有“默认市场”。

live/testnet 仍然走 `trade.place`/`TradingExecutor` —— 本设计**不改**那条路。两套入口并存是刻意的：一个是**实盘执行**，一个是**本地回放市场**。

## 2 · 目标 / 非目标 / 反目标

### 目标

1. **每个市场独立**：spot 与 perp 各自一个账户、一套持仓、一套订单、一套时钟、一套日志；没有跨市场净额。
2. **每个市场独立入口**：`binance-spot-paper.order` 与 `binance-futures-usdm-perp-paper.order` 是两个动作，不是同一个动作加参数。
3. **回放可复现**：同一份湖 + 同一份配置 + 同一串动作，得到逐字节相同的市场状态（除会话 id / 墙钟日志字段）。
4. **完全本地**：创建、连接、读状态、下单、撤单、推进帧都不出网；行情只来自湖。
5. **帧由 agent 显式推进**：`*.advance` 播放 1..N 帧；不靠墙钟、不靠定时器。
6. **模拟交易所而不是“立即成交器”**：市价/限价/止损限价、挂单、撤单、手续费、精度/最小名义；perp 还有保证金/强平/资金费。
7. **spot / perp 类型解耦**：spot 的配置与账户类型里**不存在** `leverage` / `marginMode` / `positionMode` / `funding`；这些字段只属于 perp 类型。不是“可选字段袋”。

### 非目标

- 不做 tick / L2 / 订单簿队列位置；帧就是一根 `Bar`。
- 不做成交量分配的部分成交；v1 全成或不成。
- 不做逐仓、双向持仓、组合保证金；perp v1 只做全仓单向。
- 不做资金费率的真实序列（湖的 `DATA_KINDS` 没有 fundingRate）；只允许固定 `fundingBps8h`，默认 0。
- 不做跨市场组合/净额/统一权益；每个市场自己记自己的。
- 不做“实时跟随湖”的 paper（湖追加新 bar 自动推进）；**只做冻结窗口的回放**。
- 不做网页 UI；v1 是 agent 动作面。

### 反目标

- **不共用订单入口**：不接受“加一个 `market` 参数到统一 `order`”的做法；动作名本身就是入口。
- **不共用持仓**：不接受 spot 与 perp 共用一个 `positions` 表；两边的 `kind`/字段/账本都不同。
- **不静默出网**：湖没有数据就报错，不去打 Binance。
- **不按墙钟推进**：`setInterval` / `Date.now` 不参与撮合；墙钟只写 `events.loggedAt`。
- **不把本地回放塞进 `TradingRun`**：那会把“每个市场独立”重新耦合成“一个账户一条 Run”。回放的“run”就是市场 session 目录。

## 3 · 关键判断（PD-xx）

| # | 判断 | 理由 |
|---|---|---|
| **PD-01** | **市场（exchange × product）是执行单元**：`binance-spot-paper` / `binance-futures-usdm-perp-paper` 各自一个实例、一套动作、一套持仓。 | 用户明确要求；也符合 `e2e/autotrading/README.md` 的“市场”抽象。 |
| **PD-02** | **没有统一 `order`**：`*.order` 是每个市场自己的动作，参数里没有 `runId`/`accountId`/`market`。 | “不要一个统一的下单入口”。 |
| **PD-03** | **每个市场自己的账户/持仓**：spot 是 `quoteCash` + base 多头；perp 是 `wallet` + 有符号持仓 + 保证金。两者不共享账本。 | “相应地有自己的一套持仓”。 |
| **PD-04** | **不进 `TradingExecutor` / `TradingAccount` / `TradingRun`**；回放 session = 市场目录，不是 core 的 Run。 | 避免把统一订单门/账户体系重新带进来；也避开 `observePrice`/`clockFor`/`syncRun` 那些账户级耦合。 |
| **PD-05** | **只做回放**：冻结窗口 + 手动 `*.advance`；不做 `follow`。 | 用户 2026-11-02 指示；与“实时 paper”分开。 |
| **PD-06** | **缺数据默认报错**：`require-complete` 是默认；`backfill` 只在显式传 `dataPolicy` 时。 | 用户 2026-11-02 指示；不把“本地数据”变成隐式网络操作。 |
| **PD-07** | **spot / perp 类型是判别联合，不共享可选字段**。 | spot 不可能有杠杆/保证金/持仓模式；类型上就不该允许。 |
| **PD-08** | **共享的只有纯函数**：`ReplayClock` / `MarketWindow` / `Matching` / `Fees` / `Filters`；账户数学不写 `if (marketType)`。 | 复用撮合与数据，但不把两个账户模型揉成一个。 |
| **PD-09** | **core 只加两个接缝**：`investActions`（插件注册动作）与 `investLake`（只读湖）。 | 每个市场自己的动作需要注册；动作需要读本地湖。 |
| **PD-10** | **日志就是自动化接口**：每个市场写自己的 `state.json` / `events.jsonl`；引擎不按墙钟推进。 | `e2e/autotrading/README.md` 的约定。 |

## 4 · 总体结构

```
agent
  │  invest_action(name, args)
  ├─ "binance-spot-paper.order" ─────────┐
  ├─ "binance-spot-paper.advance" ───────┤
  ├─ "binance-futures-usdm-perp-paper.order" ─┐
  └─ "binance-futures-usdm-perp-paper.advance"┤
                                              ▼
                             provider 注册的 per-market actions
                                              │
                    ┌─────────────────────────┴─────────────────────────┐
                    ▼                                                   ▼
        SpotPaperMarket                                   UsdmPerpPaperMarket
        ├─ SpotAccount（quoteCash + base 多头）            ├─ PerpAccount（wallet + 有符号持仓）
        ├─ ReplayClock / MarketWindow（spot 序列）          ├─ ReplayClock / MarketWindow（usdm 序列）
        ├─ Matching / Fees / Filters（共享纯函数）          ├─ Matching / Fees / Filters（共享纯函数）
        └─ paper/binance-spot-paper/runs/<id>/             └─ paper/binance-futures-usdm-perp-paper/runs/<id>/
                    │                                                   │
                    └──────────────────────┬────────────────────────────┘
                                           ▼
                                    investLake（core 只读面）
                                           │
                                           ▼
                                   <lake root>（完全本地）
```

两个市场**没有**共同的账户/持仓/时钟；它们只共用湖读取和撮合纯函数。

## 5 · 本地市场核心（两个市场共享的纯函数层）

### 5.1 帧与时钟

**帧 = 一根 `eventTime = t` 的 `Bar` 的完整周期 `[t, t + tf)`。** `Bar.eventTime` 是**起始**时刻（[`series.ts`](../../../packages/dsh-invest/src/shared/market/series.ts) 的 `Bar` 注释逐字：“这根线的**起始**时刻”）。

```
warmup bars（已知，可读）                    replay frames（逐帧揭示）
... t[-3] t[-2] t[-1] │ f[0] f[1] f[2] ... f[n-1]
                     ▲
                create 时的 now：
                lastWarmup.eventTime + tf
                （没有 warmup 时 = f[0].eventTime）
```

- `cursor = -1`：还没有揭示任何 replay frame。
- `advance(1)`：`cursor += 1`，揭示 `frames[cursor]`；该帧 OHLC 只有揭示后才可见；撮合发生在帧收盘（`eventTime + tf`）。
- `clock.now` = 最后已揭示帧的收盘时刻；`cursor = -1` 时是 warmup 最后一根的收盘时刻（或 `f[0]` 的起始时刻）。
- `state` 只暴露 `lastBar` 与 `recentBars`（含 warmup）；**绝不暴露 `frames[cursor+1]`**。
- `advance(n)` 超过剩余帧时截断，返回 `advanced < n` 与 `atEnd: true`；末尾时 `advanced = 0`。
- `frames` 必须是 `0..maxAdvanceFrames`（默认 10000）的整数；超过上限 → `bad-args`。
- **没有前视**：`connect` 之后、第一次 `advance` 之前，agent 只能看到 warmup 收盘价；此时市价单按 warmup 最后收盘成交（无 warmup 则 `no-price`），限价单挂上等第一次 `advance` 用 `f[0]` 撮合。

### 5.2 市场数据窗口

`*.create` 时按配置读湖（一次性的显式 IO），之后 `advance` / `order` 绝不再读湖：

```
for each symbol:
  bars = lake.readSeries({ venue, marketType, symbol, kind: 'trade', tf },
                         { from: firstFrame - warmupBars*tf, to: resolvedTo })
  warmup = bars.filter(b => b.eventTime < firstFrame).slice(-warmupBars)
  frames = bars.filter(b => b.eventTime >= firstFrame && b.eventTime <= resolvedTo)
```

- `from` / `to` 是**整场回放共用**的两个值：
  - `from` 缺省：所有 symbol 的“第一根 + `warmupBars` 之后的第一个对齐帧”的**最大值**；
  - `to` 缺省：所有 symbol 的“最后一根已收盘 bar”的**最小值**；
  - 显式给 `from/to` 时以它为准；某个 symbol 在窗口内一根 bar 都没有 → `no-series`；
- `tf` 必须在湖的 `TIMEFRAMES` 里（[`types.ts:34`](../../../packages/dsh-invest/src/host/lake/types.ts)）；`kind` v1 固定 `trade`；
- 所有 symbol 用同一个 `tf` 与同一个 `from/to`；帧时间取各 symbol `eventTime` 的并集，按升序；
- 某个 symbol 在某帧没有 bar：**不合成 OHLC**；mark 保持上一次收盘，`staleMs` 如实显示；
- `warmupBars` 默认 200、上限 5000；不足时 `warnings: ['warmup-short']`，`requireWarmup: true` 才拒绝；
- 候选 part / 行数超过湖的护栏（`MAX_LAST` / `MAX_PARTS` / 30s 预算）→ `window-too-large`，不截断；
- 窗口帧数超过 `maxFrames`（默认 100000）或 symbol 数超过 20 → `window-too-large`；
- **缺段默认报错**：`LakeReader.ensure` 检查 `[from, to]` 覆盖；`dataPolicy: 'require-complete'`（默认）发现缺段 → `data-incomplete`（带 `missing` 区间）；`backfill` 是显式选项（§8.2）；
- **冻结**：`create` 加载完就不再读湖；之后湖再追加/压实都不影响这次回放。`dataFingerprint` 存 `state.json`，恢复时重算比对。

`recentBars` 默认 20、上限 500；只包含 `cursor` 之前的 bar（含 warmup）。

### 5.3 撮合（共享纯函数）

| 订单 | 何时成交 | 成交价 | 费率 |
|---|---|---|---|
| 市价 | `order` 立即 | `mark * (1 ± slippageBps/10000)`，取整到 tick | taker |
| 限价（下单时已穿越：买价 ≥ mark / 卖价 ≤ mark） | `order` 立即 | 买 `min(limit, mark*(1+slip))`，卖 `max(limit, mark*(1-slip))`；不优于限价 | taker |
| 限价（挂单） | 某帧收盘 `advance` | 买：`open <= limit ? open : limit`（且 `low <= limit`）；卖：`open >= limit ? open : limit`（且 `high >= limit`） | maker |
| 止损限价（未触发） | 某帧 `advance` 触发，**下一帧起**才按限价撮合 | 触发帧不成交（避免同一根 bar 内“先触发还是先穿价”的路径假设） | maker |
| 止损限价（已触发） | 同限价挂单 | 同限价挂单 | maker |

- 同一帧同一 symbol 的挂单按 `seq` 升序处理；账户更新顺序进行；后成交的单如果现金/保证金不够就撤单（`insufficient-cash` / `insufficient-margin`），不是静默跳过。
- v1 全成或不成，不做部分成交。
- 止损触发：买止损 `bar.high >= stopPrice`；卖止损 `bar.low <= stopPrice`；下单时已穿越的止损标记 `triggered`，下一帧起生效。
- **窗口末尾**：最后一帧 `advance` 后，所有未成交单标记 `expired`，`state` 与 `order-status` 都如实反映。
- **spot 与 perp 共用这张表**；差别只在账户模型（§5.4），不在撮合规则。

### 5.4 账户：spot 与 perp 两套，类型上不共享

#### spot（`binance-spot-paper`）

```ts
interface SpotAccountView {
  readonly kind: 'spot';
  readonly cash: number;        // quote cash（USDT）
  readonly equity: number;      // cash + Σ qty*mark
  readonly positions: readonly {
    readonly instrumentId: string;
    readonly qty: number;       // >= 0，不可做空
    readonly avgPrice: number;
    readonly markPrice: number;
    readonly notional: number;
  }[];
  readonly realizedPnl: number;
  readonly fees: number;
}
```

- 买：`cash -= notional + fee`；`baseQty += qty`；加权平均 `avgPrice`。
- 卖：`baseQty >= qty` 才允许；`cash += notional - fee`；`baseQty -= qty`；减到 0 删掉该持仓。
- `equity = cash + Σ qty*mark`；`snapshot` 也显式给 `equity`，不让 runtime 猜。
- **没有** `leverage` / `marginMode` / `positionMode` / `available` / `marginUsed` / `liquidationPrice` / `funding` / `liquidated`。这些字段在 spot 的账户类型里不存在。
- `reduceOnly`：只允许“卖出减仓”；买入 reduce-only 直接拒绝（`reduce-only-would-increase`）。
- 手续费默认 **maker 10 bps / taker 10 bps**（Binance 现货标准档），可覆盖；费用按计价币计。
- `funding` 动作不存在（spot 市场没有这个动作，不是“返回 unsupported”）。

#### USDM perp（`binance-futures-usdm-perp-paper`）

```ts
interface PerpAccountView {
  readonly kind: 'usdm';
  readonly cash: number;        // wallet（USDT）
  readonly equity: number;      // wallet + Σ unrealized
  readonly available: number;
  readonly marginUsed: number;
  readonly positions: readonly HoldingView[]; // qty 有符号
  readonly realizedPnl: number;
  readonly fees: number;
  readonly funding: number;
  readonly liquidated: boolean;
}
```

| 概念 | 定义 |
|---|---|
| `wallet` | 钱包余额（USDT）；初始 = `config.initialCash` |
| `qty` | 有符号持仓；`> 0` 多，`< 0` 空 |
| `entryPrice` | 持仓均价 |
| `mark` | 最后已揭示 `trade` bar 的 `close` |
| `unrealizedPnl` | `qty * (mark - entryPrice)` |
| `equity` | `wallet + unrealizedPnl` |
| `initialMargin` | `abs(qty) * mark / leverage` |
| `openOrderMargin` | `Σ 未成交挂单 abs(remainingQty) * limitPrice / leverage` |
| `maintenance` | `abs(qty) * mark * maintenanceMarginBps / 10000` |
| `available` | `equity - initialMargin - openOrderMargin` |
| `liquidationPrice` | 单持仓时按公式算；多持仓不给聚合值 |

开/加仓：

```
notional = orderQty * fillPrice
fee = notional * feeBps / 10000
要求：成交后的 available >= 0 且 wallet >= fee
wallet -= fee
position.qty / position.entryPrice 按加权平均更新
```

减/平仓（`position.qty` 带符号，`orderQty` 是本次数量）：

```
closed = min(abs(position.qty), orderQty)
realized = closed * (fillPrice - position.entryPrice) * sign(position.qty)
wallet += realized - fee
position.qty -= closed * sign(position.qty)
```

反向开仓：手续费按整张单的 `notional` 计一次；已实现盈亏只按被平掉的部分算，剩余数量按新方向、以本次成交价开仓。

强平（简化）：

```
if equity <= maintenance:
  以 mark 平掉全部持仓；realized 入账；wallet = max(0, equity - liquidationFee)
  account.liquidated = true；后续 order 一律 liquidated
```

- `leverage`：优先订单上的 `leverage`，否则 config，再否则 1；上限 125；有持仓时改杠杆 → `leverage-locked`。
- `marginMode`：只接受 `cross`；`isolated` → `unsupported-margin-mode`。
- `positionMode`：只接受 `one-way`；`hedge` → `unsupported-position-mode`。
- `reduceOnly`：会增仓/翻仓 → 拒绝/撤单。
- `funding`：可选固定 `fundingBps8h`，默认 0；每帧统计跨过 00/08/16 UTC 的次数 `n`，结算 `n * qty * mark * rate`；湖没有真实费率，`warnings` 写 `funding-approximated`。

### 5.5 手续费与精度

```ts
interface FeeSchedule {
  makerBps: number;   // spot 10，perp 2
  takerBps: number;   // spot 10，perp 5
  quotePrecision?: number; // 默认 8
}
```

- `feeNotional = round(notional * bps / 10000, quotePrecision)`；币种固定计价币（USDT）；不做 BNB 抵扣/基础币扣费。
- `tickSize` / `stepSize` / `minQty` / `minNotional` 从湖的 `instrument.json` 读（[`instrument.ts:22-32`](../../../packages/dsh-invest/src/host/lake/instrument.ts)）；没有 → `instrument-missing`，不静默用默认过滤器。
- 价格四舍五入到 `tickSize`；数量向下取整到 `stepSize`；取整后 `qty <= 0` 或 `notional < minNotional` → `order-too-small`。
- 所有金额每步 round 到 8 位；数量 round 到 `stepSize` 精度；用同一组 `roundTo`/`floorTo`。

### 5.6 不变量

1. spot 的 `cash >= 0` 且 `baseQty >= 0`；perp 的 `wallet >= 0`（强平后不足部分记 `badDebt`，不写负钱包）。
2. spot `equity = cash + Σ qty*mark`；perp `equity = wallet + Σ unrealized`。
3. 同一 `clientOrderId` 在同一市场只产生一张订单；重复提交返回第一次结果。
4. `filledQty` 单调不减；`filledQty/filledNotional/feeNotional` 都是累计值。
5. 同一帧所有成交 `at` 相同（帧收盘时刻）；`clientOrderId + seq` 唯一。
6. 任何状态变更先写盘再返回（copy-on-write）。
7. `advance` / `order` 不读墙钟、不发网络、不读湖（湖只在 `create` / `reset` 读）。

## 6 · 市场执行器（provider 内部）

### 6.1 两个实例，不是一个泛型加参数

```ts
// integrations/dsh-invest-provider-binance/src/host/paper/market.ts
export interface MarketScope {
  readonly root: string;            // 工作区根
  readonly lake: LakeReader;        // core 提供的只读湖
  readonly now: () => number;       // 仅 events.loggedAt
}

/** 对外投影就是 `ReplaySessionView<A>`；`MarketState` 多带 config/resolved 给 store 用。 */
export type MarketState<A extends PaperAccountView> = ReplaySessionView<A> & {
  readonly config: PaperConfig;
  readonly resolved: { readonly from: number; readonly to: number; readonly frames: number; readonly warmup: number };
};

export type MarketAck = { readonly fill: OrderFill } | { readonly order: RestingOrder };

export interface MarketOrder {
  readonly clientOrderId: string;
  readonly instrumentId: string;
  readonly side: 'buy' | 'sell';
  readonly qty: number;
  readonly type: 'limit' | 'market';
  readonly limitPrice?: number;
  readonly referencePrice?: number;
  readonly stopPrice?: number;
  readonly reduceOnly?: boolean;
  readonly leverage?: number; // 仅 perp 读
}

export interface PaperMarket<C extends PaperConfig, A extends PaperAccountView> {
  readonly id: 'binance-spot-paper' | 'binance-futures-usdm-perp-paper';
  readonly market: 'spot' | 'perp';
  readonly marketType: C['marketType'];
  create(config: C, scope: MarketScope): Promise<MarketState<A>>;
  connect(sessionId: string, operatorSessionId?: string): Promise<MarketState<A>>;
  state(sessionId: string, options?: { recentBars?: number }): MarketState<A>;
  order(sessionId: string, order: MarketOrder): Promise<MarketAck>;
  cancel(sessionId: string, clientOrderId: string): boolean;
  positions(sessionId: string): A['positions'];
  orders(sessionId: string): readonly PaperOrderView[];
  advance(sessionId: string, frames: number): { advanced: number; fills: readonly OrderFill[]; state: MarketState<A> };
  reset(sessionId: string, initialCash?: number): Promise<MarketState<A>>;
  close(sessionId: string): Promise<void>;
  catalog(input?: { venue?: string; symbol?: string }): Promise<readonly ReplayCatalogEntry[]>;
}
```

- `SpotPaperMarket` 只实现 `PaperMarket<SpotPaperConfig, SpotAccountView>`；
- `UsdmPerpPaperMarket` 只实现 `PaperMarket<PerpPaperConfig, PerpAccountView>`；
- 两者各 new 一个实例、各自持有自己的 session 表；**不共享可变状态**。
- 共享的只有 `ReplayClock` / `MarketWindow` / `Matching` / `Fees` / `Filters` 纯函数；账户数学在 `SpotAccount` / `PerpAccount` 两个模块里，运行期没有 `if (marketType === 'spot')` 分支。
- `MarketScope.root` 来自动作的 `ActionRunContext.cwd`（调用方会话的工作区）；没有 `cwd` → `bad-args`（不知道 session 该写哪）。`lake` 来自 core 的 `investLake` 服务；`now` 只用于 `events.loggedAt`，不参与撮合。

### 6.2 类型：判别联合，不是可选字段袋

```ts
// src/host/paper/types.ts
interface PaperConfigBase {
  readonly venue?: 'binance';           // 默认 'binance'；v1 只有这一个
  readonly symbols: readonly string[];   // 1..20；BTCUSDT 或 BTC/USDT
  readonly timeframe: Timeframe;
  readonly from?: number;
  readonly to?: number;
  readonly warmupBars?: number;
  readonly requireWarmup?: boolean;
  readonly initialCash: number;
  readonly fee?: { makerBps?: number; takerBps?: number; quotePrecision?: number };
  readonly slippageBps?: number;
  readonly maxAdvanceFrames?: number;
  readonly maxFrames?: number;
  readonly dataPolicy?: 'require-complete' | 'backfill'; // 默认 require-complete
  readonly waitMs?: number;
}

/** spot：没有 leverage / marginMode / positionMode / funding / maintenance。 */
export interface SpotPaperConfig extends PaperConfigBase {
  readonly marketType: 'spot';
}

/** perp：只有这一支有杠杆/保证金/资金费。 */
export interface PerpPaperConfig extends PaperConfigBase {
  readonly marketType: 'usdm';
  readonly leverage?: number;
  readonly marginMode?: 'cross';
  readonly positionMode?: 'one-way';
  readonly fundingBps8h?: number;
  readonly maintenanceMarginBps?: number;
}

export type PaperConfig = SpotPaperConfig | PerpPaperConfig;
```

两条纪律：

1. **`marketType` 是判别字段**：`SpotPaperConfig` 结构上不存在 perp 字段；把带 `leverage` 的对象传给 spot 解析器，是 TypeScript 编译错误；运行时是 `bad-config`（严格拒绝未知字段）。
2. **spot 账户不可能有 `leverage/marginMode/positionMode`**：`SpotAccountView` 里没有这些字段；spot 市场的 `order` 也不读它们。core 的通用 `TradingAccount` 与本设计无关——本地回放不使用它。

### 6.3 会话 / 持久化

每个市场、每个 session 一个目录：

```
<workspace>/.dsh-invest/paper/<marketId>/runs/<sessionId>/
  config.json     # create 时的配置 + resolvedFrom/resolvedTo
  state.json      # status/clock/account/orders/fills/fingerprint/warnings
  events.jsonl    # advance / order / fill / cancel / liquidation / reset（含模拟 at）
```

- `<marketId>` 是 `binance-spot-paper` 或 `binance-futures-usdm-perp-paper`；两个市场的目录不交叉。
- **没有** `accounts.json` / `strategies/` / core Run 目录：本地回放的“run”就是 `runs/<sessionId>`。
- **状态是权威**；`events.jsonl` 是审计与自动化任务的输入，不参与恢复。`state.json` 损坏 → `state-corrupt`，要求 `reset`。
- **copy-on-write**：每个变更先构造 `next`，写 `state.json`（tmp + `fsync` + rename），成功后才替换内存；写盘失败 → 内存不变、动作抛错。
- `dataFingerprint` 是窗口内容的 SHA-256；`create` 时写，恢复/`reset` 时重算比对；不一致 → `data-changed`。
- `events.loggedAt` 用墙钟，`at` 用模拟时钟；前者只给人看。

## 7 · 动作面：每个市场一套

### 7.1 动作清单

动作由 provider 通过 core 的 `investActions` 注册；`invest_action` 只是传输层。**没有** `paper.*` 统一前缀，**没有** `order` 统一入口。

| 动作 | 参数 | 语义 |
|---|---|---|
| `binance-spot-paper.catalog` | `{ venue?, symbol? }` | 列本地可回放的 spot 序列与 `firstTs/lastTs`。 |
| `binance-spot-paper.create` | `{ config, sessionId? }` | 建 spot 回放市场；初始化 `quoteCash`/时钟/warmup；返回 `sessionId` 与状态。 |
| `binance-spot-paper.connect` | `{ sessionId }` | 标记 connected（可交易）。 |
| `binance-spot-paper.state` | `{ sessionId, recentBars? }` | 读 spot 市场状态（账户/持仓/订单/成交/时钟）。 |
| `binance-spot-paper.order` | `{ sessionId, instrumentId, side, qty, type, limitPrice?, referencePrice?, stopPrice?, reduceOnly?, clientOrderId? }` | **spot 自己的下单入口**；只改 spot 账户。 |
| `binance-spot-paper.cancel` | `{ sessionId, clientOrderId }` | 撤 spot 订单。 |
| `binance-spot-paper.positions` | `{ sessionId }` | 只读 spot 的 base 持仓。 |
| `binance-spot-paper.advance` | `{ sessionId, frames? }` | 推进 1..N 帧；撮合、更新 spot 账户、写日志。 |
| `binance-spot-paper.reset` | `{ sessionId, initialCash? }` | 回到初始值；重读湖并更新指纹。 |
| `binance-spot-paper.close` | `{ sessionId }` | 归档；未成交单 `expired`。 |

perp 市场同构，把前缀换成 `binance-futures-usdm-perp-paper`；`create` 的 config 用 `PerpPaperConfig`，`state` 的 `account` 是 `PerpAccountView`，`positions` 是有符号持仓，另有 perp 才有的字段（`available`/`marginUsed`/`liquidationPrice`/`funding`）。**perp 没有** `funding` 动作之外的额外统一入口；它也是自己的 `*.order`。

- 所有动作 `side: 'host'`；`catalog/state/positions` 是 `headless` + `idempotency: 'pure'`；`create/connect/order/advance/reset/close` 是 `display` + `mutable`。
- `order` **没有** `runId` / `accountId` / `market` 参数：市场由动作名决定，账户由 `sessionId` 决定。
- `create` 的 `config` 由对应市场的解析器严格校验：spot 解析器拒绝 `leverage` 等未知字段（`bad-config`）；perp 解析器只接受 `PerpPaperConfig`。

### 7.2 三步流程（用户给的那条）

```jsonc
// 0. 先看本地有什么
{"name":"binance-spot-paper.catalog","args":{}}
// → [{"venue":"binance","marketType":"spot","kind":"trade","timeframe":"5m",
//      "symbols":["BTC/USDT"],"firstTs":...,"lastTs":...}]

// 1. 创建本地交易所实例（spot；初始化本地账户、时钟、warmup）
{"name":"binance-spot-paper.create","args":{
  "config":{
    "marketType":"spot","symbols":["BTC/USDT"],"timeframe":"5m",
    "from":1735689600000,"to":1738368000000,
    "warmupBars":200,"initialCash":10000,
    "fee":{"makerBps":10,"takerBps":10},"slippageBps":2
  }
}}
// → { "sessionId":"paper_ab12cd34ef56", "status":"created",
//     "clock":{...}, "account":{"kind":"spot","cash":10000,...}, "warnings":[] }

// 2. 连接
{"name":"binance-spot-paper.connect","args":{"sessionId":"paper_ab12cd34ef56"}}

// 3. 读状态 → 调 spot 自己的下单入口 → 手动播放
{"name":"binance-spot-paper.state","args":{"sessionId":"paper_ab12cd34ef56","recentBars":30}}
{"name":"binance-spot-paper.order","args":{
  "sessionId":"paper_ab12cd34ef56","instrumentId":"BTC/USDT",
  "side":"buy","type":"limit","qty":0.01,"limitPrice":95000
}}
{"name":"binance-spot-paper.advance","args":{"sessionId":"paper_ab12cd34ef56","frames":1}}
// → { "advanced":1, "fills":[...], "state":{...} }
```

perp 只是换前缀与 config：

```jsonc
{"name":"binance-futures-usdm-perp-paper.create","args":{
  "config":{
    "marketType":"usdm","symbols":["BTC/USDT"],"timeframe":"5m",
    "warmupBars":200,"initialCash":10000,
    "leverage":3,"marginMode":"cross","positionMode":"one-way",
    "fee":{"makerBps":2,"takerBps":5},"slippageBps":2
  }
}}
{"name":"binance-futures-usdm-perp-paper.order","args":{
  "sessionId":"paper_x","instrumentId":"BTC/USDT","side":"buy","type":"limit",
  "qty":0.01,"limitPrice":95000,"reduceOnly":false
}}
```

- spot 的 `create` 里**没有** `leverage`/`marginMode`/`positionMode`；写了就是 `bad-config`。
- 两个市场可以各自 `create`、各自 `advance`；时钟互不影响。agent 要同时看两个市场，就读两个 `state`。
- **不下单也能回放**：`create/connect/state/advance` 就够复盘；`order` 是可选步骤。

### 7.3 为什么没有统一 `order`

用户的原话：“每个交易所、每个品种都有自己的一套下单入口，相应地有自己的一套持仓。” 统一入口会把两件事重新揉在一起：

1. **账户/持仓**：spot 的 `quoteCash + base` 与 perp 的 `wallet + 有符号持仓 + 保证金` 不是同一张表；一个 `order` 动作必然要么带 `market` 分支，要么把两套字段塞进一个“可选字段袋”。
2. **动作入口**：`binance-spot-paper.order` 与 `binance-futures-usdm-perp-paper.order` 的参数、校验、错误、持仓副作用都不同；分成两个动作后，agent 看到的名字就是它要操作的市场，不需要先选一个 `market` 参数。

所以 v2 **不提供** `paper.order` / `market.order` / `trade.place` 的本地回放版本。live/testnet 的 `trade.place` 保持原样，与本设计无关。

### 7.4 为什么不用 `TradingAccount` / `TradingRun`

- `TradingAccount` 是**资金/权限边界**，`TradingRun` 是**策略的一次执行**，两者都绑在 core 的订单门/风控/journal 上；本地回放没有策略、没有订单门、没有 core 风控，硬套只会把两套账本拼在一起。
- 本地回放的“账户”是市场 session 里的 `quoteCash`/`wallet`；“run”是 `paper/<marketId>/runs/<sessionId>`。这是**市场自己的**账本，不是 core 的账户系统。
- 如果将来要把本地回放的结果投影到 core 的 Portfolio/Run 视图，那是**另一个适配层**，不是把订单入口统一掉。

## 8 · core 需要的两个接缝

> v2 把 v1 的 `TradingExecutor.simulation`、`paper.*` 动作、`venueForRun`、账户级 `observePrice`、按账户 `clockFor`、`RestingOrder` 扩展等**全部删掉**。本地回放不再经过 core 的交易运行时，因此不再需要那些账户级耦合。

### 8.1 `investActions`：插件注册动作

现在 `invest_action` 的宿主动作由 core 的 `registerTradingActions` 等注册；插件无法注册自己的动作。**不新增类型**：直接复用现有的 `ActionRegistry`（[`shared/actions/registry.ts`](../../../packages/dsh-invest/src/shared/actions/registry.ts)），把它作为 `investActions` 服务提供出去。

- core 在 `apply` 里把 `hostActions`（现有的 `ActionRegistry`）`ctx.provide('investActions', ...)`；
- `ActionRegistry` / `InvestAction` / `InvestActionInfo` 要出现在 core 的公开类型面（`src/index.ts` 的 `export type` 区），provider 只用 `import type`；
- provider 在 `apply` 里 `ctx.inject(['investActions'], cb)`，把两个市场的动作注册进去；
- `invest_action` 的 `list_actions` / `dispatch` 自然看到插件动作；不需要改 tool/broker 的派发逻辑；
- 注册必须在 `ctx.effect` 里，卸载时撤掉；同名动作由注册表抛错（与 `createRegistry` 的纪律一致）；
- 动作的 `run(args, context)` 拿到 `context.cwd`（工作区）与 `context.sessionId`（调用方会话），市场用它定位 session 目录与操作者。

这是“每个市场自己一套入口”的承载面：每个市场注册自己的动作名，不共享 `order`。

### 8.2 `investLake`：只读湖

```ts
export interface LakeReader {
  readonly root: string;
  listSeries(query: { venue?: string; symbol?: string }): Promise<readonly SeriesSummary[]>;
  readSeries(key: SeriesKey, range: RangeSpec): Promise<readonly Bar[]>;
  readInstrument(key: Pick<SeriesKey, 'venue' | 'marketType' | 'symbol'>): Promise<InstrumentFile | undefined>;
  coverage(key: SeriesKey): Promise<SeriesCoverage | undefined>;
  ensure(key: SeriesKey, range: { from: number; to: number }, options?: { backfill?: boolean }): Promise<{
    readonly complete: boolean;
    readonly missing: readonly { readonly from: number; readonly to: number }[];
    readonly jobId?: number;
  }>;
}
```

- core 在湖运行时之上 `ctx.provide('investLake', lakeService)`；`LakeReader` / `SeriesKey` / `SeriesSummary` / `SeriesCoverage` / `RangeSpec` 要出现在 core 的公开类型面；服务是晚绑定的：湖未就绪时方法抛 `lake-unavailable`，不返回空数据；
- `ensure` 用 `coverageOf` + `syncer.enqueue`：`dataPolicy: 'require-complete'`（默认）只检查；`backfill` 才排队；
- 湖是机器一份（`~/.dsh/invest/lake`；工作区里存在 `.dsh/invest/lake` 时优先，[`paths.ts:39-46`](../../../packages/dsh-invest/src/host/lake/paths.ts)）；`LakeReader.root` 让 `state`/`catalog` 如实显示读的是哪一份；
- 无 `webServer` 时湖运行时不存在 → `lake-unavailable`；v1 假定 Web/Desktop（Q-14）。

### 8.3 provider 的 P0.5：补 spot 湖驱动

湖的 v1 只有 USDⓈ-M 永续驱动（[`binance-usdm.ts:81-85`](../../../integrations/dsh-invest-provider-binance/src/host/binance-usdm.ts)）。`binance-spot-paper` 需要 `binance:spot` 序列，所以 provider 要加 `binance-spot-lake.ts`（镜像 `binance-usdm.ts` 的 `BarSource`）：

- `id: 'binance'`、`marketTypes: ['spot']`、`kinds: ['trade']`；
- `/api/v3/klines` + `/api/v3/exchangeInfo`；
- `instrumentId: 'binance:spot:<symbol>'`；
- filters：`PRICE_FILTER.tickSize`、`LOT_SIZE.stepSize/minQty`、`NOTIONAL/MIN_NOTIONAL.minNotional`；
- 注册进 `lakeDrivers`；`VenueRegistry` 的 `binance:spot` 与 `binance:usdm` 不冲突。

没有它，`binance-spot-paper.catalog` 为空、`create` 报 `no-series`，不会偷偷走网络。

## 9 · 日志、自动化与确定性

### 9.1 日志就是接口

`e2e/autotrading/README.md` 的约定是：引擎写日志，自动化任务监听日志、把数据和指标推给 agent，agent 再发布交易动作。v2 的文件：

| 文件 | 内容 |
|---|---|
| `paper/<marketId>/runs/<sessionId>/state.json` | 当前账户/持仓/订单/成交/时钟/指纹 |
| `paper/<marketId>/runs/<sessionId>/events.jsonl` | advance / order / fill / cancel / liquidation / reset（`at` 为模拟时间，`loggedAt` 为墙钟） |
| `paper/<marketId>/runs/<sessionId>/config.json` | 冻结的配置与窗口 |

- 每个市场**自己的**目录；spot 的日志不会写进 perp 的目录。
- 自动化任务读 `state.json` / `events.jsonl`；agent 也可以直接调 `*.state`。
- **引擎不按墙钟自动推进**：`*.advance` 只能由 agent/自动化任务调用；这是“回放”与“实时”的分界。
- 没有 core `TradingRun` 的 `transactions.csv`/`result.json`/`position.csv`：本地回放不是 core 的 Run。如果将来要投影到 Run 视图，是另一个适配层。
- `chart.json` 是既有图表面，本引擎不写；需要看图读 `state.json` 或另一个适配层。统一的湖管理界面属于湖控制面（`/lake/*`），不在本设计范围。

### 9.2 确定性

| 项 | 规则 |
|---|---|
| 时间 | 市场状态（`state.json` / `OrderFill.at` / `PaperOrderView.createdAt`）用 `clock.now` / `frame.eventTime + tf`；墙钟只进 `events.loggedAt`。 |
| 顺序 | 帧按 `eventTime` 升序；同帧订单按 `seq` 升序；symbol 按配置顺序。 |
| 取整 | 价格 `roundTo(tick)`、数量 `floorTo(step)`、金额 `roundTo(1e-8)`；共用同一组函数。 |
| id | `venueOrderId = '<marketId>-' + seq`；`fillId = clientOrderId + ':' + fillSeq`；不引入随机数。 |
| 浮点 | 每步状态更新后 round 到 8 位。 |
| 数据 | `create` 冻结窗口 + 指纹；恢复/`reset` 不一致就拒绝/接受（显式）。 |
| 测试 | 同一配置 + 同一动作序列跑两遍，`state.json` 除 `sessionId`/`loggedAt` 外逐字节相同。 |

**已知崩溃窗口（刻意接受）**：`order`/`advance` 先写 `state.json`，`events.jsonl` 随后追加。若在两者之间崩溃，市场状态有成交、events 少一行；v2 以 `state.json` 为权威，`events.jsonl` 是审计。`reset` 是唯一干净的恢复方式。

## 10 · 失败模式

| 故障 | 表现 | 恢复 |
|---|---|---|
| 湖未就绪 | `lake-unavailable` | 等 `/lake/status` 可用后重试 `create` |
| 湖没有 spot 序列 | `no-series` | 先补 spot 湖驱动 + 订阅/回填 |
| 缺段（默认） | `data-incomplete` + `missing` | 放宽 `from/to`，或 `dataPolicy: 'backfill'` |
| 回填排队/超时 | `backfill-queued` / `backfill-timeout` | 看 `catalog.firstTs/lastTs`，稍后重试 `create` |
| 缺 `instrument.json` | `instrument-missing` | 触发一次名录同步 |
| 窗口超过护栏 | `window-too-large` | 缩小窗口或换更大 `tf` |
| 恢复时数据变了 | `data-changed` | `reset`（显式接受）或换湖 |
| `state.json` 损坏 | `state-corrupt` | `reset`；不猜 |
| 写盘失败 | 动作抛错，内存不变 | 释放空间后重试 |
| 未连接下单 | `not-connected` | 先 `connect` |
| 帧到尾 | `advance` 返回 `atEnd`；挂单在最后一帧后 `expired` | `reset` 或新 session |
| spot 现金/持仓不足 | `insufficient-cash` / `insufficient-position` | 减小数量或先卖；spot 不能做空 |
| perp 保证金不足 | `insufficient-margin` | 减仓/降杠杆/`reset` |
| perp 强平 | `liquidated=true`；后续 `liquidated` | `reset` |
| spot config 带杠杆 | `bad-config`（未知字段） | 删掉 `leverage/marginMode/positionMode` |
| 同市场 session 目录冲突 | `session-exists` | 换 `sessionId` 或 `reset` |

## 11 · 测试

### provider 单测（不碰湖、不碰网络）

- `tests/paper/clock.spec.ts`：cursor=-1、advance(0/1/n)、atEnd、warmup、缺帧、recentBars 不含未来。
- `tests/paper/matching.spec.ts`：市价/穿越限价/挂单价格改善/止损保守触发/reduceOnly/seq 顺序/末尾过期。
- `tests/paper/spot-account.spec.ts`：买入/卖出/加权均价/卖出超仓/现金不足/无杠杆字段/reduce-only 买拒绝。
- `tests/paper/perp-account.spec.ts`：开/加/减/平/翻仓、手续费、realized/unrealized、equity/available、强平、liquidationPrice、funding。
- `tests/paper/filters.spec.ts`：tick/step/minQty/minNotional、精度、order-too-small；spot/perp 统一。
- `tests/paper/spot-market.spec.ts` / `tests/paper/perp-market.spec.ts`：create/connect/state/order/cancel/positions/advance/reset/close；两个市场的状态目录隔离；重复 clientOrderId；状态损坏/指纹不一致；dataPolicy。
- `tests/paper/types.spec.ts`（类型级）：`SpotPaperConfig` 接受 `{marketType:'spot', ...}`、**拒绝** `leverage`；`PerpPaperConfig` 接受杠杆字段；`SpotAccountView` 没有 `marginUsed/liquidationPrice`。
- `tests/paper/store.spec.ts`：原子写、copy-on-write、恢复、session 扫描。

### core 测试

- `tests/host/actions/plugin-actions.spec.ts`：`investActions.register` 后 `list_actions` 能看到、`dispatch` 能执行；disposer 撤掉；同名抛错；插件未被注入时不影响 core。
- `tests/host/lake/read-service.spec.ts`：`LakeReader` 从临时湖读 `readSeries/readInstrument/coverage/listSeries/ensure`；缺段/回填排队。
- `tests/host/trading/executors.spec.ts`：确认本设计**没有**改 `TradingExecutor`/订单门/`venueForRun`；旧路径不受影响。

### e2e（脚本化模型）

`e2e/trading/19-paper-replay.spec.ts` 两条：

**A. spot**：`binance-spot-paper.catalog` → `create` → `connect` → `state` → `order`（限价）→ `advance` → 断言 `account.kind === 'spot'`、`cash`/`positions` 变化、卖出超仓被拒、`state.json` 与 `events.jsonl` 落在 spot 自己的目录。

**B. perp**：`binance-futures-usdm-perp-paper.catalog` → `create`（含 leverage）→ `connect` → `state`（有 `available/marginUsed`）→ `order` → `advance` → 断言有符号持仓/保证金/强平价；spot 的 `create` 带 `leverage` 被 `bad-config` 拒绝。

两条都断言：**两个市场各自的 session 目录不交叉**；`advance` 只推进被调用的那个市场的时钟。

## 12 · 实施顺序

| 阶段 | 内容 | 验收 |
|---|---|---|
| **P0** | core：`investActions` 服务 + 插件动作注册；`investLake` 只读服务（含 `ensure`）；公开 `InvestAction`/`ActionRegistry`/`LakeReader` 类型 | 插件动作能被 `list_actions` 看到并派发；`LakeReader` 单测；旧交易路径不受影响 |
| **P0.5** | provider：`binance-spot-lake.ts` 湖驱动（`marketTypes: ['spot']`、`/api/v3/klines` + `exchangeInfo`、filters），注册进 `lakeDrivers` | fixture 测 spot 驱动解析；`binance-spot-paper.catalog` 能看到 spot |
| **P1** | provider 纯函数层：`filters` / `fees` / `matching` / `spot-account` / `perp-account` / `clock` | 单测覆盖 §11；不动 IO |
| **P2** | 两个市场状态机 + `store`（config/state/events、原子写、指纹、session 扫描）+ `ensure` 接线 | 两个市场的 create/connect/order/advance/cancel/reset 单测；确定性测试；缺段/回填 |
| **P3** | 动作注册：`binance-spot-paper.*` 与 `binance-futures-usdm-perp-paper.*`；`catalog`、`create`、`connect`、`state`、`order`、`cancel`、`positions`、`advance`、`reset`、`close` | `list_actions` 能看到 18 个动作；两个市场的 `order` 互不影响；spot 不接受 perp 字段 |
| **P4** | e2e + 文档 | 两条 e2e 绿；`state.json` 逐字节复现 |

每一步只跑本包/本层测试，不跑全量（AGENTS.md）。

## 13 · 已定与待裁决

### 已定（用户 2026-11-02）

1. **两个市场**：`binance-spot-paper` 与 `binance-futures-usdm-perp-paper`。
2. **每个市场自己的下单入口与持仓**：没有统一 `order`/`trade.place`；spot 与 perp 的账户/持仓类型不共享。
3. **缺数据默认报错**：`dataPolicy` 默认 `require-complete`。
4. **只做回放**：不做 `follow`/实时跟随。

### 我代拍的

| # | 决定 | 理由 |
|---|---|---|
| **Q-01** | 动作命名空间用市场 id：`binance-spot-paper.*` / `binance-futures-usdm-perp-paper.*` | 名字本身就是入口；agent 不需要再选 `market`。 |
| **Q-02** | spot 账户类型里**没有** `leverage/marginMode/positionMode/funding`；config 里也没有 | 类型解耦；spot 解析器拒绝未知字段。 |
| **Q-03** | 两个市场共享 `ReplayClock/MarketWindow/Matching/Fees/Filters` 纯函数，但各自一个账户模块 | 复用撮合但不揉账户。 |
| **Q-04** | 本地回放不进 `TradingExecutor`/`TradingAccount`/`TradingRun` | 避免统一订单门把市场重新耦合。 |
| **Q-05** | spot 默认 10/10 bps，perp 默认 2/5 bps | Binance 常见档位；可覆盖。 |
| **Q-06** | 市价单立即按当前 mark ± 滑点成交 | 与 v1 一致；不改 `RestingOrder`。 |
| **Q-07** | 全成/不成，不做部分成交 | v1 简化；留 `fillModel` 扩展点。 |
| **Q-08** | 指标预热只预热 bar；指标由策略/Pine 引擎算 | 不写第二份指标实现。 |
| **Q-09** | 每个市场写自己的 `state.json`/`events.jsonl`；没有 core Run 日志 | 回放的“run”就是市场 session 目录。 |

### 还需要你确认

| # | 问题 | 我的建议 |
|---|---|---|
| **Q-10** | 动作名是否就用 `binance-spot-paper.*` / `binance-futures-usdm-perp-paper.*`（带连字符），还是改成 `binance.spot.paper.*`？ | 用市场 id 原样；与执行器 id 一一对应。 |
| **Q-11** | spot 的持仓展示：`State.positions` 只给 `qty > 0` 的 base，还是也保留“曾经持有、现在为 0”的行？ | 只给 `qty > 0`；0 仓不是持仓。 |
| **Q-12** | 两个市场是否要能在**同一个 agent 会话**里同时 `advance`、各自独立时钟？ | **要**；这正是“每个市场一套”的体现。 |
| **Q-13** | 湖的 `investLake` 服务是只给 provider，还是也开放给其他插件？ | v2 先按 `ctx.provide('investLake')` 开放；它只是只读，风险低。 |
| **Q-14** | 无 `webServer` 的部署要不要支持？ | v1 假定 Web/Desktop；headless 要先把湖运行时移出 `webServer` 回调。 |
| **Q-15** | 本地回放要不要投影到 core 的 Run/Portfolio 视图？ | **v2 不投**；保持“市场自己的账本”。将来要投是另一个适配层。 |

## 14 · 证据索引

| 事实 | 位置 |
|---|---|
| 现有 paper 无行情/无时钟/立即成交 | [`packages/dsh-invest/src/host/trading/paper.ts:2`](../../../packages/dsh-invest/src/host/trading/paper.ts)、`:132-143` |
| 统一订单入口 `trade.place` | [`packages/dsh-invest/src/host/trading/actions.ts:579`](../../../packages/dsh-invest/src/host/trading/actions.ts) |
| 订单门/执行器契约 | [`packages/dsh-invest/src/host/trading/order-gate.ts`](../../../packages/dsh-invest/src/host/trading/order-gate.ts)、[`executors.ts:15`](../../../packages/dsh-invest/src/host/trading/executors.ts) |
| `TradingAccount` 是资金/权限边界 | [`packages/dsh-invest/src/shared/trading/types.ts`](../../../packages/dsh-invest/src/shared/trading/types.ts) |
| 湖的序列键与 kind/tf 白名单 | [`packages/dsh-invest/src/host/lake/types.ts:28-34`](../../../packages/dsh-invest/src/host/lake/types.ts)、`:59` |
| 湖读服务（热表 → part + tail、护栏） | [`packages/dsh-invest/src/host/lake/read.ts:31-65`](../../../packages/dsh-invest/src/host/lake/read.ts) |
| 湖的合约元数据（tick/step/min） | [`packages/dsh-invest/src/host/lake/instrument.ts:22-32`](../../../packages/dsh-invest/src/host/lake/instrument.ts) |
| 湖的 `BarStore` 接缝 | [`packages/dsh-invest/src/host/lake/record.ts:64`](../../../packages/dsh-invest/src/host/lake/record.ts) |
| 湖是机器一份；工作区有 `.dsh/invest/lake` 时优先 | [`packages/dsh-invest/src/host/lake/paths.ts:39-46`](../../../packages/dsh-invest/src/host/lake/paths.ts) |
| Binance 湖驱动只覆盖 `usdm` / `trade`（spot 驱动是 P0.5 要补的） | [`integrations/.../binance-usdm.ts:81-85`](../../../integrations/dsh-invest-provider-binance/src/host/binance-usdm.ts) |
| 湖驱动的 `instrumentId` 形状 | 同文件 `:47` |
| provider 当前注册的四个面 | [`integrations/.../src/index.ts:113-126`](../../../integrations/dsh-invest-provider-binance/src/index.ts) |
| `Bar.eventTime` 是起始时刻 | [`packages/dsh-invest/src/shared/market/series.ts`](../../../packages/dsh-invest/src/shared/market/series.ts) 的 `Bar` 注释 |
| 动作错误码封闭集合 | [`packages/dsh-invest/src/shared/actions.ts:51`](../../../packages/dsh-invest/src/shared/actions.ts)；broker 在 `broker.ts:742` 折 `script-error` |
| 湖是 `.dsh/invest/lake`，交易是 `.dsh-invest` | [`packages/dsh-invest/src/host/lake/paths.ts`](../../../packages/dsh-invest/src/host/lake/paths.ts) 的 `WORKSPACE_LAKE_SEGMENTS`；`runtime` 的 `join(root, '.dsh-invest')` |
| 回放引擎管理湖/写日志、自动化任务监听日志 | [`e2e/autotrading/README.md`](../../../e2e/autotrading/README.md) |

## 15 · 一句话验收

> 给一份本地的 `binance:spot` 与 `binance:usdm` 湖，agent 分别调 `binance-spot-paper.create` 与 `binance-futures-usdm-perp-paper.create`，各自得到自己的账户/持仓/时钟；调各自市场的 `.order` 下一条限价单，再调各自市场的 `.advance` 一帧，它按该帧 OHLC 成交；两个市场的 `state.json` 落在各自目录，互不影响。spot 的 config 带 `leverage` 会被 `bad-config` 拒绝；缺数据默认 `data-incomplete`，不会偷偷出网；同样的动作再跑一遍，`state.json` 逐字节相同。
