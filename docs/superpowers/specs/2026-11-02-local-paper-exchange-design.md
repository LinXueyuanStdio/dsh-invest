# 本地回放市场（spot / USDM perp）· 架构设计 v3

- 状态：草案 v3（待评审；**尚未实现**）
- 日期：2026-11-02
- 落点：`integrations/dsh-invest-provider-binance`
- 关联：
  - [`2026-10-26-market-data-lake-design.md`](./2026-10-26-market-data-lake-design.md)
  - [`e2e/autotrading/README.md`](../../../e2e/autotrading/README.md)（市场抽象、回放模拟、湖管理、自动化任务监听日志）
  - [`docs/architecture/11-layering.md`](../../architecture/11-layering.md)、[`docs/architecture/14-backtest.md`](../../architecture/14-backtest.md)
  - `U-18`（`paper` / `live` 由谁实现）、`BU-3`（backtest 与 sandbox 共用撮合）

> **v3 的修订**（用户 2026-11-02 的后续裁定）：
>
> 1. 动作名带连字符，和 id 一一对应：`binance-spot-paper.*` / `binance-futures-usdm-perp-paper.*`；
> 2. spot 的 `positions` 只返回有仓的（`qty > 0`）；
> 3. 同一个 agent 会话里可以**同时在多个市场交易**，但**各市场共享同一个回放时钟**；
> 4. `investLake` 开放给其他插件；
> 5. 本地回放要**投影到 core 的 Run/Portfolio 视图**。
>
> 因此 v2 的“每个市场各自 `advance`、各自时钟”改为：**一个 ReplaySession 持有一个共享时钟；每个市场有自己的账户、持仓、订单入口；`replay.advance` 推进共享时钟，所有市场一起前进。**

## 0 · 一句话

在 Binance 集成包里实现一个 **ReplaySession（共享时钟）** 和挂在它下面的两个独立市场：

| 市场 | 自己的订单入口 | 自己的账户/持仓 |
|---|---|---|
| `binance-spot-paper` | `binance-spot-paper.order` | `quoteCash` + 每个 base 的多头（`qty > 0` 才返回） |
| `binance-futures-usdm-perp-paper` | `binance-futures-usdm-perp-paper.order` | `wallet` + 每个 symbol 的有符号持仓 + 保证金 |

- **时钟是共享的**：`replay.advance` 一帧，所有市场在同一帧上撮合、更新、记账；
- **订单/持仓是各市场自己的**：没有统一 `order`，没有共享 `TradingAccount`，spot 与 perp 的持仓类型不共享；
- **只做回放**：冻结窗口 + 手动 `replay.advance`；
- **缺数据默认报错**；
- **投影到 core Run/Portfolio**：每个市场一个只读的合成账户 + Run，UI 能看；下单仍然只走市场自己的 `*.order`。

## 1 · 为什么是“共享时钟 + 各市场独立账本”

用户的两句话同时成立：

> 允许同一个 agent 会话里同时在多个市场进行交易。但是各自时钟共享。

> 每个交易所、每个品种都有自己的一套下单入口，相应地有自己的一套持仓。

所以时间轴是**会话级**的，账本是**市场级**的：

```
ReplaySession（一个 from/to、一个 timeframe、一个 cursor、一个 now）
  ├─ binance-spot-paper      : quoteCash + base 多头；binance-spot-paper.order
  └─ binance-futures-usdm-perp-paper : wallet + 有符号持仓；binance-futures-usdm-perp-paper.order
```

- `replay.advance` 是**唯一的时间入口**；它不碰订单，只推时钟。
- 每个市场的 `*.order` 是**唯一的订单入口**；它不碰别的市场，也不推时钟。
- 每个市场有**自己的**账户/持仓/订单/成交；`state`/`positions` 只回自己的切片。
- 没有跨市场净额、共享保证金、统一权益；spot 的 0.1 BTC 与 perp 的 0.1 BTC 是两条独立持仓。

## 2 · 目标 / 非目标 / 反目标

### 目标

1. **共享时钟**：同一 ReplaySession 下的所有市场共享 `cursor`/`now`/`frames`；一次 `replay.advance` 全部前进。
2. **各市场独立入口/持仓**：spot 与 perp 各自一个账户、一套持仓、一套订单；没有统一 `order`。
3. **spot / perp 类型解耦**：spot 的配置/账户类型里**不存在** `leverage/marginMode/positionMode/funding/maintenance`；这些只属于 perp 类型。
4. **回放可复现**：同一份湖 + 同一份 session/market 配置 + 同一串动作，`state.json` 逐字节相同（除 id/墙钟日志字段）。
5. **完全本地**：行情只来自湖；不偷偷出网。
6. **帧由 agent 显式推进**：`replay.advance`；不靠墙钟、不靠定时器。
7. **投影到 core 视图**：每个市场一个只读合成账户 + Run，Portfolio/Run 页能看；视图不是订单入口。
8. **spot 只返回有仓的**：`positions` / `state.positions` 不返回 `qty = 0` 的行。

### 非目标

- 不做 tick / L2 / 订单簿队列位置；帧就是一根 `Bar`。
- 不做部分成交；v1 全成或不成。
- 不做逐仓、双向持仓、组合保证金；perp v1 只做全仓单向。
- 不做跨市场组合/净额/统一权益。
- **不做资金费的实时网络拉取**；资金费从**本地 funding 序列**读（见 §5.6）。本地缺段默认报错，不偷偷出网。
- 不做“实时跟随湖”的 paper（`follow`）；**只做冻结窗口的回放**。
- 不做网页 UI；v1 是 agent 动作面 + core 现有 Run/Portfolio 视图的投影。

### 反目标

- **不共用订单入口**：不接受“统一 `order` 加 `market` 参数”。
- **不共用持仓**：spot 与 perp 的账户/持仓是两套类型、两套对象。
- **不把市场时钟拆开**：同一个 ReplaySession 内不允许某市场单独 `advance`。
- **不静默出网**：湖没有数据就报错。
- **不按墙钟推进**：`setInterval`/`Date.now` 不参与撮合。
- **不把投影当订单入口**：合成账户的 `trade.place` 必须失败，并提示用市场自己的 `*.order`。

## 3 · 关键判断（PD-xx）

| # | 判断 | 理由 |
|---|---|---|
| **PD-01** | **ReplaySession 持有时钟；市场持有账本/订单入口。** | 用户：时钟共享、入口独立。 |
| **PD-02** | **`replay.advance` 是唯一时间入口**；每个市场没有 `advance`。 | 共享时钟不能让某市场单独走。 |
| **PD-03** | **每个市场自己的 `*.order`**；没有统一 `order`，参数里没有 `market`/`runId`/`accountId`。 | 用户：每个市场一套下单入口。 |
| **PD-04** | **spot / perp 判别联合**：`SpotMarketConfig` 没有 perp 字段；`SpotAccountView` 没有保证金/强平/资金费。 | 类型解耦；spot 不可能有杠杆。 |
| **PD-05** | **只做回放**：冻结窗口 + 手动 `replay.advance`；不做 `follow`。 | 用户裁定。 |
| **PD-06** | **缺数据默认报错**：`dataPolicy` 默认 `require-complete`；`backfill` 是显式选项。 | 用户裁定。 |
| **PD-07** | **一个 session 一个 state 文件**（含各市场切片），`advance` 原子写。 | 共享时钟的一次推进不能出现“spot 已走、perp 没走”的半帧。 |
| **PD-08** | **投影是只读视图**：合成账户 + 只读 executor + 投影 Run；`place/cancel` 直接抛 `replay-order-entry`。 | 满足 Run/Portfolio 可见，又不把统一订单入口带回来。 |
| **PD-09** | **core 加三个接缝**：`investActions`、`investLake`、`investRunProjection`。`investLake` 同时承担**驱动注册**（bar + funding 的 `VenueDriver`）与**读取**；不再有 `investLakeFunding`。 | 湖只有一个面；funding 是湖的一种 kind，不是第二个服务。 |
| **PD-10** | **共享的只有纯函数**：`ReplayClock` / `MarketWindow` / `Matching` / `Filters`；账户数学在 `SpotAccount` / `PerpAccount` 两个模块。 | 复用撮合与窗口，不揉账户。 |
| **PD-11** | **手续费不是共享的**：spot 与 perp 各有自己的 `FeeModel` / `FeeConfig` / `FeeResult`，扣费资产、取整、返佣、最低费都可以不同；共享层不出现 `makerBps/takerBps` 这种“通用手续费”类型。 | 不同品种的手续费算法差别很大；一个共享的 bps 模型会逼着两边互相将就。 |
| **PD-12** | **perp 交易费固定；资金费从本地 funding 序列读**，按 `eventTime` 结算，进 `funding` 现金流而不是 `fee`。 | Binance 永续交易费是固定档；资金费是时变数据，必须本地化才能回放。 |

## 4 · 总体结构

```
agent
  │ invest_action(name, args)
  ├─ replay.create / connect / state / advance / reset / close
  ├─ binance-spot-paper.create / state / order / cancel / positions
  └─ binance-futures-usdm-perp-paper.create / state / order / cancel / positions
        │
        ▼
  ReplaySession（共享时钟 / frames / 窗口）
        ├─ SpotPaperMarket      : SpotAccount + spot orders
        └─ UsdmPerpPaperMarket  : PerpAccount + perp orders
        │
        ├─ paper/replays/<replayId>/state.json     # clock + markets 切片（一次原子写）
        ├─ paper/replays/<replayId>/events.jsonl   # market 标记的事件
        │
        └─ investRunProjection（core）
              ├─ 合成 account（只读 executor，place/cancel 抛错）
              └─ 投影 Run（journal/result/position.csv 由投影写）

  investLake（core，只读）─── <lake root>
```

## 5 · 本地市场核心（共享纯函数层）

### 5.1 ReplaySession 与帧

**帧 = 一根 `eventTime = t` 的 `Bar` 的完整周期 `[t, t + tf)`。** `Bar.eventTime` 是起始时刻（[`series.ts`](../../../packages/dsh-invest/src/shared/market/series.ts) 的 `Bar` 注释）。

```
warmup bars（已知，可读）                    replay frames（逐帧揭示）
... t[-3] t[-2] t[-1] │ f[0] f[1] f[2] ... f[n-1]
                     ▲
                create/join 时的 now：
                lastWarmup.eventTime + tf
                （没有 warmup 时 = f[0].eventTime）
```

- `ReplaySession` 持有 `timeframe`、`from/to`、`warmupBars`、`frames`、`cursor`、`now`。
- `cursor = -1`：还没有揭示任何 frame。
- `replay.advance(n)`：`cursor += n`（截断到末尾），揭示 `frames[cursor]`；所有市场在同一帧上撮合；`now = frame.eventTime + tf`。
- `state` 只暴露 `lastBar` 与 `recentBars`（含 warmup）；**绝不暴露 `frames[cursor+1]`**。
- 没有前视：`replay.connect` 之后、第一次 `advance` 之前，agent 只能看到 warmup 收盘价；市价单按最后收盘成交（无 warmup → `no-price`），限价单等第一次 `advance` 撮合。
- `advance` 超过剩余帧时截断，`atEnd: true`；末尾时 `advanced = 0`。
- `frames` 数量必须是 `0..maxAdvanceFrames`（默认 10000）的整数。

**共享时钟的帧集合** = 所有已加入市场的 bar 时间在 `[from, to]`、`tf` 上的**并集**，升序。某个市场在某帧没有 bar：不合成 OHLC，mark 保持上一次收盘，`staleMs` 如实显示。

### 5.2 窗口与湖

- `replay.create` 时给 `timeframe/from?/to?/warmupBars?/dataPolicy?`；
- `from/to` 缺省时，在**第一个市场加入**时解析并锁定：
  - `from` = 该市场第一个“有足够 warmup 的帧”；
  - `to` = 该市场连接时最后一根已收盘 bar；
- 后续市场加入时，必须覆盖 `[from, to]`；缺段 → `data-incomplete`（默认）或 `backfill`（显式）；不偷偷出网；
- 市场加入后，`frames` 重新取并集；**`replay.connect` 之后不允许再加入市场**（`replay-locked`），避免“半场加入”破坏共享时钟；
- `warmupBars` 默认 200、上限 5000；不足 `warnings: ['warmup-short']`；
- 窗口帧数超过 `maxFrames`（默认 100000）或市场 symbol 总数超过 20 → `window-too-large`；
- **冻结**：`replay.connect` 之后不再读湖；`dataFingerprint` 存 `state.json`，恢复/`reset` 时比对。

`recentBars` 默认 20、上限 500；只含 `cursor` 之前的 bar。

### 5.3 撮合（共享纯函数）

| 订单 | 何时成交 | 成交价 | 费率 |
|---|---|---|---|
| 市价 | `*.order` 立即 | `mark * (1 ± slippageBps/10000)`，取整到 tick | taker |
| 限价（下单时已穿越） | `*.order` 立即 | 买 `min(limit, mark*(1+slip))`，卖 `max(limit, mark*(1-slip))`；不优于限价 | taker |
| 限价（挂单） | 某帧 `advance` | 买：`open <= limit ? open : limit`（且 `low <= limit`）；卖：`open >= limit ? open : limit`（且 `high >= limit`） | maker |
| 止损限价（未触发） | `advance` 触发，**下一帧起**按限价 | 触发帧不成交 | maker |
| 止损限价（已触发） | 同限价挂单 | 同限价挂单 | maker |

- 同帧同 symbol 按 `seq` 升序；后成交现金/保证金不足 → 撤单（`insufficient-cash`/`insufficient-margin`）。
- v1 全成/不成。
- 止损：买 `high >= stopPrice`；卖 `low <= stopPrice`；下单时已穿 → `triggered`，下一帧生效。
- 窗口末尾：最后一帧后所有未成交单 `expired`。
- spot 与 perp 共用这张表；差别只在账户模型。

### 5.4 账户：spot 与 perp 两套类型

#### spot

```ts
interface SpotAccountView {
  readonly kind: 'spot';
  readonly cash: number;        // quote cash
  readonly equity: number;      // cash + Σ qty*mark
  readonly positions: readonly {
    readonly instrumentId: string;
    readonly qty: number;       // > 0；0 仓不返回
    readonly avgPrice: number;
    readonly markPrice: number;
    readonly notional: number;
  }[];
  readonly realizedPnl: number;
  readonly fees: number;
}
```

- 买/卖的扣费由 `SpotFeeModel` 决定（§5.5）：`feeAsset === 'quote'` 时改 `cash`；`'base'` 时改 `baseQty`。成交价/数量更新不变。
- 买：`baseQty += qty`（base 费再减 `feeQty`）；加权均价。
- 卖：`baseQty >= qty`（base 费要额外扣 `feeQty`）；`baseQty -= qty`；减到 0 从 `positions` 删除。
- `reduceOnly`：只允许卖出减仓；买入 reduce-only 拒绝。
- **没有** `leverage/marginMode/positionMode/available/marginUsed/liquidationPrice/funding/liquidated`。
- 手续费默认 10/10 bps；可覆盖。

#### USDM perp

```ts
interface PerpAccountView {
  readonly kind: 'usdm';
  readonly cash: number;        // wallet
  readonly equity: number;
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
| `wallet` | 钱包余额；初始 = `initialCash` |
| `qty` | 有符号持仓 |
| `entryPrice` | 均价 |
| `mark` | 最后 `trade` bar 的 `close` |
| `unrealizedPnl` | `qty * (mark - entryPrice)` |
| `equity` | `wallet + unrealizedPnl` |
| `initialMargin` | `abs(qty) * mark / leverage` |
| `openOrderMargin` | `Σ 未成交挂单 abs(remainingQty) * limitPrice / leverage` |
| `maintenance` | `abs(qty) * mark * maintenanceMarginBps / 10000` |
| `available` | `equity - initialMargin - openOrderMargin` |
| `liquidationPrice` | 单持仓时给；多持仓不给聚合值 |

- 开/加：`notional = orderQty*fillPrice`；`fee` 来自 `PerpFeeModel`（§5.5）；成交后 `available >= 0` 且 `wallet >= fee`；`wallet -= fee`；均价更新。
- 减/平：`closed = min(abs(qty), orderQty)`；`realized = closed*(fillPrice-entry)*sign(qty)`；`wallet += realized - fee`；`qty -= closed*sign(qty)`。
- 反向：手续费按整张单 `notional` 计一次；已实现只算平掉部分；剩余按新方向开仓。
- 强平：`equity <= maintenance` → 按 mark 全平；`wallet = max(0, equity - liquidationFee)`；`liquidated = true`；后续 `order` 一律 `liquidated`。
- 杠杆：订单 `leverage` > config > 1；上限 125；有持仓改杠杆 → `leverage-locked`。
- `marginMode`: `cross` only；`positionMode`: `one-way` only。
- `funding`：从**本地 funding 序列**读（§5.6）；按每条记录的 `eventTime` 结算，不按 00/08/16 硬编码（不同合约可能是 8h/4h/1h）。`wallet -= qty * mark * rate`（正费率多头付、空头收）；`funding` 单独累计，不进 `fee`。

### 5.5 手续费：两个品种两套模型（不共享）

> 不同品种的手续费算法差别很大：spot 可以是计价币/基础币/BNB 抵扣/阶梯/VIP、还有最低费；perp 是**固定档** maker/taker + 强平费，**资金费不是手续费**、是另一条时变现金流。**不做一个共享的 `FeeSchedule`**。

**spot**（`src/host/paper/spot-fee.ts`）：

```ts
interface SpotFeeConfig {
  readonly makerBps: number;
  readonly takerBps: number;
  readonly feeAsset?: 'quote' | 'base';   // 默认 quote
  readonly quotePrecision?: number;        // 默认 8
  readonly basePrecision?: number;         // feeAsset=base 时用
  readonly minFee?: number;
  readonly bnbDiscountBps?: number;        // 可选；v1 可不用
  readonly tiers?: readonly { readonly from: number; readonly makerBps: number; readonly takerBps: number }[];
}

interface SpotFeeInput {
  readonly side: 'buy' | 'sell';
  readonly qty: number;
  readonly price: number;
  readonly notional: number;
  readonly liquidity: 'maker' | 'taker';
}

interface SpotFeeResult {
  readonly feeAsset: 'quote' | 'base';
  readonly feeQty: number;        // 在 feeAsset 上的数量
  readonly feeNotional: number;   // 折成计价币；OrderFill.feeNotional / 投影用
  readonly feeBps: number;
}

interface SpotFeeModel {
  compute(input: SpotFeeInput): SpotFeeResult;
}
```

spot 账户按 `feeAsset` 扣费：

- `quote`：买 `cash -= notional + feeNotional`；卖 `cash += notional - feeNotional`；
- `base`：买 `baseQty += qty - feeQty`；卖 `baseQty -= qty + feeQty`（fee 也要从持仓里出）；
- `feeNotional` 始终折成计价币，供 `OrderFill`/投影/统计使用；原始 `feeAsset/feeQty` 进 `PaperOrderView` 与 `events.jsonl`。

**perp**（`src/host/paper/perp-fee.ts`）：

```ts
interface PerpFeeConfig {
  readonly makerBps: number;       // 固定档
  readonly takerBps: number;       // 固定档
  readonly quotePrecision?: number;
  readonly minFee?: number;
  readonly liquidationFeeBps?: number;
  // 不做 tiers/VIP/rebate：永续交易费是固定档；资金费是另一条现金流（§5.6）。
}

interface PerpFeeInput {
  readonly side: 'buy' | 'sell';
  readonly qty: number;
  readonly price: number;
  readonly notional: number;
  readonly liquidity: 'maker' | 'taker';
  readonly kind: 'trade' | 'liquidation';
}

interface PerpFeeResult {
  readonly feeNotional: number;   // USDT
  readonly feeBps: number;
}

interface PerpFeeModel {
  compute(input: PerpFeeInput): PerpFeeResult;
}
```

- perp 的交易费/强平费都走 `PerpFeeModel`；资金费是**另一条**现金流，不进 `fee`（`funding` 单独累计）。
- 两个模型各自读自己的 config；`MarketConfig` 里没有共享的 `fee` 类型：
  - `SpotMarketConfig.fee?: SpotFeeConfig`；
  - `PerpMarketConfig.fee?: PerpFeeConfig`。
- 两个模型都必须是**确定性纯函数**；不得读时钟/账户余额做费率（阶梯用 config 里的 `from` 或调用方传入的 tier；v1 先不接账户 VIP）。
- 复杂费率（VIP、BNB 抵扣、返佣、基础币费）在各自模型里加；**不要在共享层加 `makerBps/takerBps`**。

**精度**（这部分是 instrument 级的，不是手续费级的）：

- `tickSize/stepSize/minQty/minNotional` 从湖的 `instrument.json` 读（[`instrument.ts:22-32`](../../../packages/dsh-invest/src/host/lake/instrument.ts)）；没有 → `instrument-missing`。
- 价格 `roundTo(tick)`；数量 `floorTo(step)`；`qty <= 0` 或 `notional < minNotional` → `order-too-small`。
- 金额每次 round 到 8 位；数量按 `stepSize` 精度；手续费的 round 用各自 `FeeConfig` 的 precision。

### 5.6 资金费：本地 funding 序列（不是 Bar，也不是 fee）

> Binance 永续的**交易费是固定档**；**资金费是时变数据**，必须从本地读。**资金费是湖的一部分，不是 provider 的 sidecar**：湖的 `fundingRate` 是一个独立的非 OHLCV kind（湖设计已包含它；`Bar` 装不下，见 [`2026-10-26-market-data-lake-design.md:70`](./2026-10-26-market-data-lake-design.md)），它走湖自己的 series/part/tail/coverage/回填，和 `trade` bar 一样受单写者/指纹约束。

```ts
// 湖的 fundingRate record；Binance 的 fundingTime 映射到湖的 eventTime
interface FundingRecord {
  readonly eventTime: number;     // epoch ms，资金费结算时刻
  readonly fundingRate: number;   // 小数；0.0001 = 0.01%
  readonly markPrice?: number;    // 记录里带就用；否则回放时用帧 mark
}

// 逻辑键 = 湖的 SeriesKey 在 kind:'fundingRate' 上的投影；
// 湖内部怎么用 tf 占位是湖的实现，paper 侧不关心。
interface FundingSeriesKey {
  readonly venue: string;
  readonly marketType: string;    // 'usdm'
  readonly symbol: string;
}

interface FundingPage {
  readonly records: readonly FundingRecord[];
  readonly nextFrom?: number;
}

interface FundingSource {
  readonly id: string;            // 'binance'
  readonly marketTypes: readonly string[]; // ['usdm']
  fetchFunding(request: { key: FundingSeriesKey; from: number; to: number; limit: number }): Promise<FundingPage>;
  classifyError(error: unknown): VenueErrorKind;
}
```

**存储**：走湖的 fundingRate 序列（parquet / tail / `_cache` / coverage），**不是** `<symbol>/funding/rates.jsonl` sidecar。`recordFunding` 复用湖的写编排：校验/去重 → tail fsync → 一个事务写热行与水位；`eventTime` 是去重/排序键。写入受湖的单写者锁约束。

**读取**：`LakeReader` 增加

```ts
readFunding(key: FundingSeriesKey, range: { from: number; to: number }): Promise<readonly FundingRecord[]>;
fundingCoverage(key: FundingSeriesKey): Promise<{ firstTime: number; lastTime: number; records: number } | undefined>;
ensureFunding(key: FundingSeriesKey, range: { from: number; to: number }, options?: { backfill?: boolean }): Promise<{
  complete: boolean;
  missing: readonly { from: number; to: number }[];
  jobId?: number;
}>;
```

**覆盖判断**：资金费没有“每 tf 一根”的概念；用记录本身的间隔判断。`maxGapMs` 默认取最近记录间隔的 1.5 倍（或 config）；`[from,to]` 内出现大于 `maxGapMs` 的空洞 → `funding-data-incomplete`（默认报错）。`fundingDataPolicy` 与 bar 的 `dataPolicy` 同义：默认 `require-complete`，`backfill` 是显式选项。

**驱动**：湖的 `BarSource` 是 OHLCV 专用的，不能硬塞 funding；`FundingSource` 是 `VenueDriver` 的 `funding` 字段，通过唯一的 `investLake.registerVenue` 注册，**没有第二个注册表**。provider 的 `binance-usdm` 驱动同时提供：

- bar：现有的 `/fapi/v1/klines`；
- funding：`/fapi/v1/fundingRate`（`symbol/startTime/endTime/limit`，翻页）；`fundingTime` 映射成 `eventTime`。

资金费的 backfill/sync 走**湖自己的 fundingRate 队列**（与 bar 的同步/压实同一条写编排，但独立的 series）；不是 provider 的 JSONL。

**回放里的结算**：

- perp 市场在 `*.create` / `replay.connect` 时，为每个 symbol 从湖读 `[from - maxGap, to]` 的资金费；缺段默认 `funding-data-incomplete`；加载后按 `eventTime` 排序、去重；
- `replay.advance` 推进到新帧时，对每个 symbol 找出 `(prevClock, newClock]` 内的所有 `FundingRecord`，按时间顺序逐条结算：

```
amount = position.qty * mark * record.fundingRate
wallet -= amount
funding += amount        // 单独累计，不进 fee
```

  正费率多头付、空头收（`qty < 0` 时 `amount < 0`，钱包增加）。`mark` 优先用 `record.markPrice`；没有就用该帧的收盘 mark，并写 `warnings: ['funding-mark-frame']`。
- **bar 级近似**：资金费时间落在帧内时，帧内成交可能跨过它。v1 约定在**该帧撮合之前**按“帧开始前的持仓”结算，保证确定性；如果同帧有成交，写 `warnings: ['funding-position-approximated']`（§13 第 8 条）。
- 资金费事件进 `events.jsonl`：`{ market, symbol, type:'funding', eventTime, rate, mark, amount }`；`PerpAccountView.funding` 是累计值。
- spot 市场**没有** funding 动作/字段/读取；`SpotMarketConfig` 里也没有 `fundingDataPolicy`。

### 5.7 不变量

1. spot `cash >= 0`、`baseQty >= 0`；perp `wallet >= 0`（强平不足记 `badDebt`）。
2. spot `equity = cash + Σ qty*mark`；perp `equity = wallet + Σ unrealized`。
3. 同一市场同一 `clientOrderId` 只产生一张订单；重复返回第一次结果。
4. `filledQty` 单调不减；累计字段。
5. 同一帧所有成交 `at` 相同；`clientOrderId + seq` 唯一。
6. 状态先写盘再返回（copy-on-write）。
7. `order`/`advance` 不读墙钟、不发网络、不读湖。
8. `positions` 只返回非零仓：spot 是 `qty > 0`，perp 是 `qty != 0`；0 仓不是持仓。

## 6 · ReplaySession 与市场执行器（provider 内部）

### 6.1 类型：session、市场、判别联合

```ts
// src/host/paper/types.ts
export interface ReplaySessionConfig {
  readonly timeframe: Timeframe;
  readonly from?: number;
  readonly to?: number;
  readonly warmupBars?: number;
  readonly dataPolicy?: 'require-complete' | 'backfill'; // 默认 require-complete
  readonly waitMs?: number;
  readonly maxAdvanceFrames?: number;
  readonly maxFrames?: number;
  /** 投影：默认 true；false 时只做纯模拟，不创建 Run/Portfolio。 */
  readonly project?: boolean;
  /** 投影用哪个策略；缺省时创建一个合成策略。 */
  readonly strategyId?: string;
}

export interface SpotMarketConfig {
  readonly marketType: 'spot';
  readonly symbols: readonly string[];
  readonly initialCash: number;
  readonly fee?: SpotFeeConfig;          // spot 自己的模型，不是共享 FeeSchedule
  readonly slippageBps?: number;
}

export interface PerpMarketConfig {
  readonly marketType: 'usdm';
  readonly symbols: readonly string[];
  readonly initialCash: number;
  readonly fee?: PerpFeeConfig;          // perp 自己的模型
  readonly slippageBps?: number;
  readonly leverage?: number;
  readonly marginMode?: 'cross';
  readonly positionMode?: 'one-way';
  /** 资金费从本地 funding 序列读；缺段默认报错，backfill 仅显式。 */
  readonly fundingDataPolicy?: 'require-complete' | 'backfill';
  readonly maintenanceMarginBps?: number;
}

export type MarketConfig = SpotMarketConfig | PerpMarketConfig;
```

**判别联合**：spot 的配置里结构上不存在 `leverage/marginMode/positionMode/funding/maintenance`；传给 spot 解析器是编译错误，运行时是 `bad-config`（严格拒绝未知字段）。

### 6.2 ReplaySession / PaperMarket

```ts
export interface PaperOrderView {
  readonly clientOrderId: string;
  readonly instrumentId: string;
  readonly side: 'buy' | 'sell';
  readonly type: 'limit' | 'market';
  readonly qty: number;
  readonly limitPrice?: number;
  readonly stopPrice?: number;
  readonly filledQty: number;
  readonly filledNotional: number;
  readonly feeNotional: number;
  readonly status: 'open' | 'triggered' | 'partial' | 'filled' | 'canceled' | 'expired' | 'rejected';
  readonly venueOrderId?: string;
  readonly createdAt: number;
  readonly reason?: string;
}

export type MarketId = 'binance-spot-paper' | 'binance-futures-usdm-perp-paper';
export type MarketAccount = SpotAccountView | PerpAccountView;

/** 共享会话视图：只有时钟/市场摘要，不含各市场明细。 */
export interface ReplayView {
  readonly replayId: string;
  readonly status: 'created' | 'connected' | 'closed';
  readonly config: ReplaySessionConfig;
  readonly clock: { now: number; cursor: number; total: number; nextFrameAt?: number; atEnd: boolean };
  readonly markets: readonly {
    readonly id: MarketId;
    readonly market: 'spot' | 'perp';
    readonly symbols: readonly string[];
    readonly cash: number;
    readonly equity: number;
    readonly positions: number;
    readonly openOrders: number;
  }[];
  readonly dataFingerprint: string;
  readonly lakeRoot: string;
  readonly warnings: readonly string[];
}

/** 单市场视图：只含这个市场的账户/订单/成交；clock 是共享的。 */
export interface MarketView<A extends MarketAccount> {
  readonly replayId: string;
  readonly marketId: MarketId;
  readonly market: 'spot' | 'perp';
  readonly status: 'created' | 'connected' | 'closed';
  readonly clock: ReplayView['clock'];
  readonly account: A;
  readonly orders: readonly PaperOrderView[];
  readonly fills: readonly OrderFill[];
  readonly recentBars: readonly { symbol: string; bar?: Bar }[];
  readonly warnings: readonly string[];
}

export type MarketFill = OrderFill & { readonly marketId: MarketId };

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
  readonly leverage?: number; // 仅 perp 读；spot 的 order 参数里没有
}

export type MarketAck = { readonly fill: MarketFill } | { readonly order: RestingOrder };

export interface MarketBar {
  readonly symbol: string;
  readonly bar?: Bar; // 该帧这个 symbol 没有 bar 时缺席
}

export interface ReplaySession {
  readonly id: string;
  readonly scope: MarketScope;
  create(config: ReplaySessionConfig): Promise<ReplayView>;
  connect(): Promise<ReplayView>;
  state(): ReplayView;
  advance(frames: number): { advanced: number; fills: readonly MarketFill[]; state: ReplayView };
  reset(): Promise<ReplayView>;
  close(): Promise<void>;
  addMarket<C extends MarketConfig, A extends MarketAccount>(
    market: PaperMarket<C, A>, config: C, options?: { runName?: string },
  ): Promise<MarketView<A>>;
  market(id: MarketId): PaperMarket<MarketConfig, MarketAccount> | undefined;
}

export interface PaperMarket<C extends MarketConfig, A extends MarketAccount> {
  readonly id: 'binance-spot-paper' | 'binance-futures-usdm-perp-paper';
  readonly market: 'spot' | 'perp';
  readonly marketType: C['marketType'];
  state(session: ReplaySession, options?: { recentBars?: number }): MarketView<A>;
  order(session: ReplaySession, order: MarketOrder): Promise<MarketAck>;
  cancel(session: ReplaySession, clientOrderId: string): boolean;
  positions(session: ReplaySession): A['positions'];
  orders(session: ReplaySession): readonly PaperOrderView[];
  onAdvance(session: ReplaySession, frame: number, bars: readonly MarketBar[]): readonly OrderFill[];
  reset(session: ReplaySession): void;
}
```

- `ReplaySession` 持有 `clock`、`frames`、`markets`、`state`；`advance` 遍历所有 market 的 `onAdvance`，然后一次性写 `state.json`。
- 每个 market 只实现自己的账户/订单/positions/`FeeModel`；共享 `Matching`/`Filters`。
- `MarketScope = { root: string; lake: LakeReader; now: () => number }`；`root` 来自动作的 `context.cwd`；`lake` 来自 `investLake`；`now` 只写 `events.loggedAt`。
- 两个 market 实例在 provider 启动时创建，**不共享可变状态**；只在 `ReplaySession` 的 `advance` 里被同一个时钟驱动。
- 每个 market 持有自己的 `feeModel`（`SpotFeeModel` / `PerpFeeModel`），在 `order` / `onAdvance` / 强平里调用；`PaperMarket` 的共享接口不暴露费率类型。spot 的 base 费会改 base 持仓，perp 的费改 `wallet`，两条路径不共用实现。

### 6.3 持久化：一个 session 一个状态文件

```
<workspace>/.dsh-invest/paper/replays/<replayId>/
  session.json     # session 配置 + resolved from/to/frames/warmup + 每个 market 的 config（含 FeeModel 配置）
  state.json       # { clock, markets: { binance-spot-paper: SpotMarketState, ... } }（一次原子写）
  events.jsonl     # { market, type, at, ... }
```

- **一个 state 文件**是 PD-07 的落地：`advance` 先构造所有 market 的 `next`，一次写 `state.json`；不会出现“spot 已走、perp 没走”的半帧。
- `session.json` 存不可变配置（含各市场 `fee` 配置）与解析后的窗口；`state.json` 是可变账本；`events.jsonl` 是审计与自动化输入。
- 每个 market 的 `state`/`positions` 只投影自己那一片；两个市场在 JSON 里是不同键，**不共享对象**。
- copy-on-write + `fsync` + rename；写失败 → 内存不变、动作抛错。
- `dataFingerprint` 在 `connect` 时写；恢复/`reset` 时比对；不一致 → `data-changed`。

## 7 · 动作面

### 7.1 动作清单

动作由 provider 通过 core 的 `investActions` 注册。`replay.*` 只管理**共享时钟/会话**；`binance-*-paper.*` 管理**各自市场**。

| 动作 | 参数 | 语义 |
|---|---|---|
| `replay.create` | `{ config: ReplaySessionConfig }` | 建 session；解析/锁定窗口；状态 `created`。 |
| `replay.connect` | `{ replayId }` | 锁定数据、标记 connected；可交易。 |
| `replay.state` | `{ replayId }` | 共享时钟 + 各市场摘要（不含各自明细）。 |
| `replay.advance` | `{ replayId, frames? }` | **唯一时间入口**；推进 1..N 帧，所有市场一起撮合/更新。 |
| `replay.reset` | `{ replayId }` | 全部市场回到初始值；重读湖并更新指纹。 |
| `replay.close` | `{ replayId }` | 归档整个 session；未成交单 `expired`；投影 Run 结束。 |
| `binance-spot-paper.create` | `{ replayId, config: SpotMarketConfig, runName? }` | 把 spot 市场加入 session；自己初始化 `quoteCash`；投影 Run。 |
| `binance-spot-paper.state` | `{ replayId, recentBars? }` | spot 自己的账户/持仓/订单/成交 + 共享时钟。 |
| `binance-spot-paper.order` | `{ replayId, instrumentId, side, qty, type, limitPrice?, referencePrice?, stopPrice?, reduceOnly?, clientOrderId? }` | **spot 自己的下单入口**。 |
| `binance-spot-paper.cancel` | `{ replayId, clientOrderId }` | 撤 spot 订单。 |
| `binance-spot-paper.positions` | `{ replayId }` | 只读 spot 的 `qty > 0` 持仓。 |
| `binance-futures-usdm-perp-paper.create` | `{ replayId, config: PerpMarketConfig, runName? }` | 加入 perp 市场；初始化 `wallet`；投影 Run。 |
| `binance-futures-usdm-perp-paper.state` | 同上 | perp 自己的账户/持仓/订单/成交 + 共享时钟。 |
| `binance-futures-usdm-perp-paper.order` | 同 spot，但读 `leverage`/`reduceOnly` | **perp 自己的下单入口**。 |
| `binance-futures-usdm-perp-paper.cancel` | 同上 | 撤 perp 订单。 |
| `binance-futures-usdm-perp-paper.positions` | 同上 | 有符号持仓。 |

- 所有动作 `side: 'host'`；`state/positions` 是 `headless` + `pure`；`create/connect/order/cancel/advance/reset/close` 是 `display` + `mutable`。
- `*.order` **没有** `runId`/`accountId`/`market` 参数：市场由动作名决定，账户由 `replayId` + 市场决定。
- 进程内一个工作区可以有多个 `replayId`（不同 agent 会话/不同回放）；每个 session 独立共享时钟。
- **加入市场必须在 `replay.connect` 之前**；`connect` 之后或第一次 `advance` 之后加入 → `replay-locked`。`connect` 要求至少一个市场（`no-markets`）。

### 7.2 三步流程（用户给的那条）

```jsonc
// 0. 先看本地有什么（spot/perp 各自的 catalog；也可直接建）
{"name":"binance-spot-paper.catalog","args":{}}
{"name":"binance-futures-usdm-perp-paper.catalog","args":{}}

// 1. 建共享时钟，再加入两个市场
{"name":"replay.create","args":{
  "config":{"timeframe":"5m","warmupBars":200,"dataPolicy":"require-complete","project":true}
}}
// → { "replayId":"replay_ab12cd34ef56", "status":"created", "clock":{...} }

{"name":"binance-spot-paper.create","args":{
  "replayId":"replay_ab12cd34ef56",
  "config":{"marketType":"spot","symbols":["BTC/USDT"],"initialCash":10000,
            "fee":{"makerBps":10,"takerBps":10},"slippageBps":2}
}}
{"name":"binance-futures-usdm-perp-paper.create","args":{
  "replayId":"replay_ab12cd34ef56",
  "config":{"marketType":"usdm","symbols":["BTC/USDT"],"initialCash":10000,
            "leverage":3,"marginMode":"cross","positionMode":"one-way",
            "fee":{"makerBps":2,"takerBps":5},"slippageBps":2}
}}

// 2. 连接（锁定共享窗口）
{"name":"replay.connect","args":{"replayId":"replay_ab12cd34ef56"}}

// 3. 读状态 → 各市场自己的下单入口 → 共享时钟手动播放
{"name":"replay.state","args":{"replayId":"replay_ab12cd34ef56"}}
{"name":"binance-spot-paper.state","args":{"replayId":"replay_ab12cd34ef56","recentBars":30}}
{"name":"binance-futures-usdm-perp-paper.state","args":{"replayId":"replay_ab12cd34ef56","recentBars":30}}

{"name":"binance-spot-paper.order","args":{
  "replayId":"replay_ab12cd34ef56","instrumentId":"BTC/USDT",
  "side":"buy","type":"limit","qty":0.01,"limitPrice":95000
}}
{"name":"binance-futures-usdm-perp-paper.order","args":{
  "replayId":"replay_ab12cd34ef56","instrumentId":"BTC/USDT",
  "side":"sell","type":"limit","qty":0.01,"limitPrice":96000,"reduceOnly":false
}}

{"name":"replay.advance","args":{"replayId":"replay_ab12cd34ef56","frames":1}}
// → { "advanced":1, "fills":[{market:"binance-spot-paper",...}, ...], "state":{...} }
```

- 一个 `replay.advance` 同时推进两个市场；两个市场的订单在同一帧上撮合。
- 两个市场各自的 `order` 只改自己的账户；`replay.state` 只给摘要，明细读各自 `state`。
- spot 的 `create` 里**没有** `leverage/marginMode/positionMode`；写了就是 `bad-config`。

### 7.3 为什么没有统一 `order`、也没有统一 `trade.place`

- 统一 `order` 会把 spot 的 `quoteCash+base` 与 perp 的 `wallet+有符号持仓+保证金` 重新塞进一个可选字段袋；
- `trade.place`/`TradingRun` 会把本地回放重新绑到 core 的账户/订单门/风控上，等于又回到“一个统一入口”；
- 本地回放**不是** core 的 `TradingRun`：它的“run”是 `paper/replays/<replayId>`；它的订单只走市场动作。
- live/testnet 仍走 `trade.place`/`TradingExecutor`；两套入口并存，互不替代。

### 7.4 投影到 core Run/Portfolio（用户要求）

**目标**：Run/Portfolio 页能看到每个市场的账户/持仓/成交/权益；但**不能**因此多出一个可用的统一订单入口。

设计：

1. **每个市场一个合成账户** `acct_replay_<replayId>_<marketId>`：
   - `mode: 'paper'`、`executorId: 'replay-<marketId>'`、`balance = initialCash`；
   - 由 core 的 `investRunProjection` 在 `*.create` 时创建/复用。
2. **每个市场一个只读 executor** `replay-<marketId>`：
   - `modes: ['paper']`、`market: 'spot'|'perp'`、`credentialFields: []`；
   - `snapshot` / `openOrders` / `orderStatus` 读该市场的切片（账户/持仓/订单）；
   - `place` / `cancel` **一律抛 `replay-order-entry`**（“回放订单请用 `binance-*-paper.order`”）；`probe` 返回 session 连接态。
   - 注册进 `investExecutors`，核心 UI/Portfolio 能用 `snapshot` 读到市场持仓；它**不是**可下单执行器。
3. **每个市场一个投影 Run**：
   - `execution: { kind: 'paper', accountId: 合成账户 }`，`strategyId` 用 `ReplaySessionConfig.strategyId`（缺省时由投影创建一个合成策略 `Replay <replayId>`）；
   - Run 的 `transactions`/`result.json`/`position.csv` 由 `investRunProjection.sync` 从市场状态写：订单/成交/持仓/权益；
   - Run 的 `status` 在 session `connected` 时为 `running`，`close` 时为 `stopped`；
   - **`trade.place` 打到这个 Run 会失败**（只读 executor 的 `place` 抛 `replay-order-entry`），agent 必须用市场自己的 `*.order`。
4. **Portfolio**：account 切片来自合成账户的 `snapshot`（只读 executor）；strategy 切片来自投影 Run 的 fills；不新增跨市场净额。
5. **投影是单向的**：市场状态是权威；Run/Portfolio 是读模型。投影失败只影响视图，不影响市场；`project: false` 时完全不投影。

`investRunProjection` 的接口（core）：

```ts
export interface ReplayRunProjection {
  ensure(input: {
    workspace: string; replayId: string; marketId: string;
    executorId: string; label: string; market: 'spot' | 'perp';
    initialCash: number; strategyId?: string;
  }): Promise<{ accountId: string; runId: string; strategyId: string }>;
  sync(input: {
    workspace: string; replayId: string; marketId: string;
    account: SpotAccountView | PerpAccountView;
    orders: readonly PaperOrderView[];
    fills: readonly OrderFill[];
    clock: number;
  }): Promise<void>;
  close(input: { workspace: string; replayId: string; marketId: string }): Promise<void>;
}
```

- core 用 `TradingRuntime` 的 createAccount/createRun/journal/result/position 落盘；`sync` 是幂等的（按 `clientOrderId`/`fillId` 去重）。
- 投影 Run 的 `strategyId` 必须存在；缺省时 core 创建一个合成策略（`name: 'Replay <replayId>'`，无脚本）。
- `run.list`/`portfolio.list` 通过 runtime 在启动时读取；新建的 Run 需要 runtime 的 `recover`/刷新才能出现在列表里 —— `investRunProjection.ensure` 负责把 Run 加进当前 runtime 的内存表（或者写盘后触发一次 `recover`）。这是 P5 的实现细节（Q-16）。
- 投影 Run 的 `trade.place` 失败是**设计行为**；它把“视图”和“订单入口”分开。

## 8 · core 需要的三个接缝

### 8.1 `investActions`

复用现有 `ActionRegistry`（[`shared/actions/registry.ts`](../../../packages/dsh-invest/src/shared/actions/registry.ts)），core 在 `apply` 里 `ctx.provide('investActions', hostActions)`；provider `ctx.inject(['investActions'], cb)` 注册 16 个动作（`replay.*` + 两个市场的 `create/state/order/cancel/positions`）。`ActionRegistry`/`InvestAction`/`InvestActionInfo` 要出现在 core 的公开类型面。

- 注册在 `ctx.effect` 里，卸载撤销；同名抛错；
- `list_actions`/`dispatch` 自然看到；不需要改 broker；
- 动作 `run` 拿 `context.cwd`（工作区）与 `context.sessionId`。

### 8.2 `investLake`（唯一的湖服务：注册 + 读取）

**没有 `investLakeVenues` / `investLakeFunding` 两个面**：`investLake` 同时承担驱动注册与读取。它替代现有的 `investLakeVenues` 注册面，并新增 funding 读取。

```ts
export interface LakeReader {
  readonly root: string;
  listSeries(query: { venue?: string; symbol?: string }): Promise<readonly SeriesSummary[]>;
  readSeries(key: SeriesKey, range: RangeSpec): Promise<readonly Bar[]>;
  readFunding(key: FundingSeriesKey, range: { from: number; to: number }): Promise<readonly FundingRecord[]>;
  readInstrument(key: Pick<SeriesKey, 'venue' | 'marketType' | 'symbol'>): Promise<InstrumentFile | undefined>;
  coverage(key: SeriesKey): Promise<SeriesCoverage | undefined>;
  fundingCoverage(key: FundingSeriesKey): Promise<{ firstTime: number; lastTime: number; records: number } | undefined>;
  ensure(key: SeriesKey, range: { from: number; to: number }, options?: { backfill?: boolean }): Promise<{
    readonly complete: boolean;
    readonly missing: readonly { readonly from: number; readonly to: number }[];
    readonly jobId?: number;
  }>;
  ensureFunding(key: FundingSeriesKey, range: { from: number; to: number }, options?: { backfill?: boolean }): Promise<{
    readonly complete: boolean;
    readonly missing: readonly { readonly from: number; readonly to: number }[];
    readonly jobId?: number;
  }>;
}

/** 一个交易所的一个 marketType：bar 与 funding 同属一个驱动。 */
export interface VenueDriver {
  readonly id: string;              // 'binance'
  readonly marketTypes: readonly string[]; // ['spot'] / ['usdm']
  readonly kinds: readonly string[];       // bar kinds
  readonly bars: BarSource;          // 现有 BarSource
  readonly funding?: FundingSource;  // 仅 usdm；spot 没有
}

export interface InvestLake extends LakeReader {
  registerVenue(factory: (http: FetchJson) => VenueDriver): () => void;
  listVenues(): readonly VenueDriver[];
}
```

- core `ctx.provide('investLake', lakeService)`；**开放**给其他插件（用户裁定）；原来的 `investLakeVenues` 被它取代（provider 的 `lakeDrivers` 注册改成 `lake.registerVenue(() => ({ bars, funding }))`）；
- `VenueDriver` 的 `bars` 是现有 `BarSource`，`funding` 是 `FundingSource`；湖的 syncer 用 `.bars`，funding 队列用 `.funding`；两者共用同一个 `(venue, marketType)` 键，不再有第二个注册表；
- provider 的 `binance-usdm` 驱动返回 `{ id:'binance', marketTypes:['usdm'], kinds:['trade'], bars: createBinanceUsdmDriver(http), funding: createBinanceUsdmFunding(http) }`；funding 用 `/fapi/v1/fundingRate`，`fundingTime` 映射成 `eventTime`；
- funding 写进湖的 fundingRate 序列（`recordFunding` 复用湖的写编排），不是 sidecar JSONL；
- 晚绑定：湖未就绪时抛 `lake-unavailable`，不返回空数据；
- `ensure`/`ensureFunding` 各自走湖的 bar/funding 队列；`dataPolicy` 默认 `require-complete`，`backfill` 才排队；
- 湖是机器一份（`~/.dsh/invest/lake`；工作区有 `.dsh/invest/lake` 时优先，[`paths.ts:39-46`](../../../packages/dsh-invest/src/host/lake/paths.ts)）；`LakeReader.root` 让 `state`/`catalog` 显示读的是哪一份。
- provider 的 `binance-usdm-funding.ts`（或 `binance-usdm.ts` 内导出）实现 `FundingSource`：`id: 'binance'`、`marketTypes: ['usdm']`、`GET /fapi/v1/fundingRate?symbol=&startTime=&endTime=&limit=`，翻页用最后一条 `eventTime + 1`；
- `FundingRecord` / `FundingSeriesKey` / `FundingSource` / `FundingPage` 要出现在 core 的公开类型面；没有 funding 驱动时，perp 市场报 `funding-data-unavailable`，不回落到固定费率。

### 8.3 `investRunProjection`

core 提供 `ReplayRunProjection`（见 §7.4）；provider 在 `*.create`/`*.order`/`replay.advance`/`replay.close` 时调用。

- 没有这个服务时 `project: true` 的市场仍能跑，但 Run/Portfolio 不可见；`replay.create` 的 `warnings` 写 `projection-unavailable`（或者按 Q-16 拒绝）。
- 该服务不认识 Binance；它只收 `{ workspace, replayId, marketId, account, orders, fills, clock }`，把投影写进 core 的 Run/Portfolio。

### 8.4 provider 的 P0.5：spot 湖驱动

湖 v1 只有 USDⓈ-M 永续驱动（[`binance-usdm.ts:81-85`](../../../integrations/dsh-invest-provider-binance/src/host/binance-usdm.ts)）。`binance-spot-paper` 需要 `binance:spot` 序列，所以 provider 加 `binance-spot-lake.ts`：

- `id: 'binance'`、`marketTypes: ['spot']`、`kinds: ['trade']`；
- `/api/v3/klines` + `/api/v3/exchangeInfo`；
- `instrumentId: 'binance:spot:<symbol>'`；
- filters：`PRICE_FILTER.tickSize`、`LOT_SIZE.stepSize/minQty`、`NOTIONAL/MIN_NOTIONAL.minNotional`；
- 注册进 `investLake.registerVenue`；`binance:spot` 与 `binance:usdm` 不冲突。

没有它，`binance-spot-paper.catalog` 为空、`create` 报 `no-series`，不会偷偷出网。


## 9 · 日志、自动化与确定性

### 9.1 日志就是接口

| 文件 | 内容 |
|---|---|
| `paper/replays/<replayId>/session.json` | 共享配置 + resolved 窗口 + 各市场 config（含 fee） |
| `paper/replays/<replayId>/state.json` | `{ clock, markets: { ... } }`（一次原子写） |
| `paper/replays/<replayId>/events.jsonl` | `{ market, type, at, ... }`（advance/order/fill/cancel/funding/liquidation/reset） |

- 自动化任务读 `state.json` / `events.jsonl`；agent 也可直接调 `replay.state`/市场 `state`。
- **引擎不按墙钟自动推进**：`replay.advance` 只能由 agent/自动化调用。
- 每个市场在 `state.json` 里有自己的键；`events` 带 `market`，但文件是 session 级的（共享时钟）。
- 没有 core `TradingRun` 的日志：本地回放不是 core Run；投影 Run 的日志由 `investRunProjection` 写。
- `chart.json` 是既有图表面，本引擎不写；需要看读 `state.json`/投影 Run。

### 9.2 确定性

| 项 | 规则 |
|---|---|
| 时间 | 市场状态用 `clock.now` / `frame.eventTime + tf`；墙钟只进 `events.loggedAt`。 |
| 顺序 | 帧按 `eventTime` 升序；同帧同市场订单按 `seq`；市场按加入顺序。 |
| 取整 | 价格/数量取整共用；**手续费取整走各自 `FeeModel` 的 precision**，不共用。 |
| 手续费 | `SpotFeeModel` / `PerpFeeModel` 的 config（含 feeAsset）进 `state.json`；同一成交序列费用逐字节相同。 |
| 资金费 | perp 市场的 `funding` 记录（`eventTime/rate/markPrice`）来自本地；同一记录序列的结算逐字节相同；`fundingDataFingerprint` 进 `state.json`。 |
| id | `venueOrderId = '<marketId>-' + seq`；`fillId = clientOrderId + ':' + fillSeq`。 |
| 数据 | `connect` 冻结窗口 + 指纹（bar + 各 symbol 的 funding 记录指纹）；恢复/`reset` 不一致就拒绝/接受（显式）。 |
| 测试 | 同一配置 + 同一动作序列跑两遍，`state.json` 除 `replayId`/`loggedAt` 外逐字节相同。 |

**共享时钟的原子性**：`replay.advance` 一次写 `state.json`（含所有市场切片）；写失败 → 整个 advance 不提交；不会出现“spot 前进、perp 没前进”。

## 10 · 失败模式

| 故障 | 表现 | 恢复 |
|---|---|---|
| 湖未就绪 | `lake-unavailable` | 等 `/lake/status` 后重试 `replay.create` |
| 湖没有 spot 序列 | `no-series` | 补 `binance-spot-lake.ts` + 订阅/回填 |
| 缺段（默认） | `data-incomplete` + `missing` | 放宽窗口，或显式 `dataPolicy: 'backfill'` |
| perp 本地缺 funding 记录 | `funding-data-incomplete` + `missing` | `fundingDataPolicy: 'backfill'` 或先补 funding |
| 没有 funding 驱动/序列 | `funding-data-unavailable` | 把 funding 驱动挂到 `investLake` 的 `VenueDriver.funding` 并回填 |
| 回填排队/超时 | `backfill-queued` / `backfill-timeout` | 看 `catalog.firstTs/lastTs`，稍后重试 |
| 缺 `instrument.json` | `instrument-missing` | 触发名录同步 |
| 窗口超过护栏 | `window-too-large` | 缩小窗口或换更大 `tf` |
| 恢复时数据变了 | `data-changed` | `replay.reset` 或换湖 |
| `state.json` 损坏 | `state-corrupt` | `replay.reset`；不猜 |
| 写盘失败 | 动作抛错，内存不变 | 释放空间后重试 |
| 未连接下单 | `not-connected` | 先 `replay.connect` |
| `connect` 后加市场 | `replay-locked` | 新 session；市场必须先加入再连接 |
| `connect` 时没有市场 | `no-markets` | 先至少加入一个市场 |
| 帧到尾 | `advance` 返回 `atEnd`；挂单 `expired` | `replay.reset` 或新 session |
| spot 现金/持仓不足 | `insufficient-cash` / `insufficient-position` | 减量或先卖；spot 不能做空 |
| perp 保证金不足 | `insufficient-margin` | 减仓/降杠杆/`reset` |
| perp 强平 | `liquidated=true` | `replay.reset` |
| spot config 带杠杆 | `bad-config` | 删掉 perp 字段 |
| 合成账户 `trade.place` | `replay-order-entry` | 用 `binance-*-paper.order` |
| 投影服务缺席 | `projection-unavailable` | 关 `project:false` 或装投影服务 |

## 11 · 测试

### provider 单测

- `tests/paper/clock.spec.ts`：共享 cursor、advance(0/1/n)、atEnd、warmup、缺帧、recentBars 不含未来。
- `tests/paper/matching.spec.ts`：市价/穿越限价/挂单价格改善/止损保守触发/reduceOnly/seq/末尾过期。
- `tests/paper/spot-account.spec.ts`：买/卖/加权均价/卖出超仓/现金不足/0 仓不返回/无 perp 字段。
- `tests/paper/perp-account.spec.ts`：开/加/减/平/翻仓/手续费/realized/equity/available/强平/liquidationPrice/funding。
- `tests/paper/filters.spec.ts`：tick/step/minQty/minNotional/精度/order-too-small。
- `tests/paper/spot-fee.spec.ts`：quote/base 费、minFee、tier、BNB 折扣（如启用）、取整；**不 import perp 的 fee**。
- `tests/paper/perp-fee.spec.ts`：固定 maker/taker、强平费、minFee；**不 import spot 的 fee**。
- `tests/paper/perp-funding.spec.ts`：本地 funding 记录排序/去重；正费率多头付、空头收；一帧跨多条记录；`markPrice` 缺失回落帧 mark；缺段 `funding-data-incomplete`；spot 没有 funding。
- `tests/paper/session.spec.ts`：两个市场共享时钟；`advance` 同时更新；`state.json` 原子；`connect` 后加市场拒绝；两市场状态目录/切片隔离。
- `tests/paper/market.spec.ts`：spot/perp 的 create/state/order/cancel/positions；两个 `order` 互不影响；重复 clientOrderId；spot 配置拒绝 perp 字段。
- `tests/paper/types.spec.ts`（类型级）：`SpotMarketConfig` 拒绝 `leverage`；`SpotAccountView` 无 `marginUsed/liquidationPrice`；`PerpMarketConfig` 接受杠杆。
- `tests/paper/store.spec.ts`：原子写、copy-on-write、恢复、session 扫描。
- `tests/paper/projection.spec.ts`：合成账户/只读 executor；`place/cancel` 抛 `replay-order-entry`；`snapshot` 读市场切片；投影 Run 的 fills/result 与市场一致。

### core 测试

- `tests/host/actions/plugin-actions.spec.ts`：`investActions.register` 后 `list_actions`/`dispatch`；disposer；同名抛错。
- `tests/host/lake/read-service.spec.ts`：`LakeReader` 的 `readSeries/readInstrument/coverage/listSeries/ensure`；缺段/回填。
- `tests/host/lake/funding.spec.ts`：`FundingSource` 驱动解析 `/fapi/v1/fundingRate`；fundingRate 序列写入/去重/读取；`fundingCoverage`；`ensureFunding` 排队；bar 路径不受影响。
- `tests/host/trading/replay-projection.spec.ts`：`investRunProjection.ensure/sync/close`；合成账户/Run；`trade.place` 返回 `replay-order-entry`；Portfolio 能看到市场持仓。
- `tests/host/trading/executors.spec.ts`：本设计只注册只读 projection executor，不改 `trade.place`/`venueForRun` 的旧路径。

### e2e

`e2e/trading/19-paper-replay.spec.ts`：

1. `binance-spot-paper.catalog` / `binance-futures-usdm-perp-paper.catalog`。
2. `replay.create` → 两个市场 `create` → `replay.connect`。
3. 各自 `*.order` 限价 → `replay.advance` → 断言两个市场同一帧成交、各自 `state`/`positions` 独立、spot 只返回有仓。
4. 断言 core `run.list`/`portfolio.list` 能看到两个投影 Run/账户；`trade.place` 到合成账户返回 `replay-order-entry`。
5. 断言 `state.json` 一次原子写、两个市场切片不交叉；同一动作序列两遍逐字节相同（除 id/loggedAt）。

## 12 · 实施顺序

| 阶段 | 内容 | 验收 |
|---|---|---|
| **P0** | core：`investActions`；`investLake`（唯一湖服务：`registerVenue` + bar/funding 读取）；`LakeReader` 类型公开 | 插件动作能注册/派发；`LakeReader`/funding 单测；旧路径不受影响 |
| **P0.5** | provider：`binance-spot-lake.ts` 湖驱动 | fixture 测 spot 解析；`binance-spot-paper.catalog` 可见 |
| **P0.6** | core + provider：湖 fundingRate 序列存储、`VenueDriver.funding`、`binance-usdm` 的 `/fapi/v1/fundingRate` 驱动、`ensureFunding` 队列 | fixture 测 funding 解析/覆盖/回填；bar 路径不变 |
| **P1** | provider 纯函数：`replay-clock` / `filters` / `matching` / `spot-account` + `spot-fee` / `perp-account` + `perp-fee` + `perp-funding`（两个 fee 模型分开，funding 独立） | 单测覆盖 §11；spot/perp fee 互不 import |
| **P2** | `ReplaySession` + 两个市场状态机 + `store`（一个 state 文件、原子写、指纹、`ensure`） | 共享时钟/两市场/缺段/回填单测；确定性 |
| **P3** | 动作注册：`replay.*` + 两个市场的 `create/state/order/cancel/positions` | `list_actions` 16 个；两市场互不影响；spot 拒绝 perp 字段 |
| **P4** | 投影：只读 executor + `investRunProjection` + 合成账户/Run | `run.list`/`portfolio.list` 可见；`trade.place` 失败；投影与市场一致 |
| **P5** | e2e + 文档 | 两条 e2e 绿；`state.json` 逐字节复现 |

每一步只跑本包/本层测试（AGENTS.md）。

## 13 · 已定与待裁决

### 已定（用户 2026-11-02）

1. 动作名带连字符，和 id 一一对应：`binance-spot-paper.*` / `binance-futures-usdm-perp-paper.*`。
2. spot 的 `positions` 只返回有仓的（`qty > 0`）。
3. 同一 agent 会话可同时在多个市场交易；**共享回放时钟**（`replay.advance`）。
4. `investLake` 开放给其他插件。
5. 投影到 core Run/Portfolio 视图。
6. 缺数据默认报错；只做回放。
7. **资金费走湖的 fundingRate 序列**（非 Bar；走湖的 series/coverage/回填），不用 provider 的 sidecar JSONL。
8. 资金费结算：`markPrice` 优先用记录值，缺失回落帧 mark；按帧撮合前持仓结算，同帧有成交写近似 warning。
9. perp 固定交易费默认 maker 2 bps / taker 5 bps，强平费可配；不做 tiers。
10. funding 缺段默认报错；`fundingDataPolicy: 'backfill'` 仅显式。
11. funding 记录在湖边用 `eventTime`（湖的惯例）；Binance 的 `fundingTime` 映射成 `eventTime`。

### 我代拍的

| # | 决定 | 理由 |
|---|---|---|
| **Q-01** | 一个 ReplaySession 一个 `state.json`（含各市场切片），`advance` 原子写 | 共享时钟不能出现半帧；市场切片仍是独立对象/动作 |
| **Q-02** | 加入市场必须在 `replay.connect` 之前 | 避免半场加入破坏共享帧集合；v1 简化 |
| **Q-03** | `replay.connect` 后才可下单；`create` 阶段只读 | 与“连接本地交易所”流程一致 |
| **Q-04** | spot/perp 共享 `Matching/Filters`，账户与 `FeeModel` 分开 | 复用撮合，不揉账户/手续费。 |
| **Q-05** | 投影 Run 的 `trade.place` 抛 `replay-order-entry` | 视图不是订单入口；防止统一入口复辟 |
| **Q-06** | 投影默认开（`project: true`），可关 | 用户要求可见；纯模拟可关 |
| **Q-07** | spot 10/10 bps，perp 2/5 bps | Binance 常见档位 |
| **Q-08** | 市价立即按 mark ± 滑点 | 不改 `RestingOrder` |
| **Q-09** | 全成/不成 | v1 简化 |
| **Q-10** | 指标预热只预热 bar | 不写第二份指标 |
| **Q-11** | 投影 Run：传了 `strategyId` 就用它；没传自动建 `Replay <replayId>` 合成策略；Run 名用市场 id。 | 视图要能落到 Run 页，但不强制用户先建策略。 |
| **Q-12** | 投影 Run 状态：`replay.connect` → `running`，`replay.close` → `stopped`；不回放 `pause`。 | 回放没有 wall-clock 暂停。 |
| **Q-13** | 同一工作区允许多个 `replayId`；每个 session 独立共享时钟；投影 Run 按 replayId 分组。 | 不同复盘/不同配置互不干扰。 |
| **Q-14** | v1 假定 Web/Desktop（有 `webServer`）；headless 不支持。 | 湖运行时目前建在 `webServer` 回调里；移出去是单独的基础设施改动。 |
| **Q-15** | 投影在每个状态变化（`*.order` / `replay.advance` / `replay.close`）同步写，`ensure/sync/close` 幂等。 | UI 及时；幂等保证重试安全。 |
| **Q-16** | 投影用 runtime 的 `createAccount` / `createRun` 进入内存表，不另写文件后等 `recover`。 | 新建 Run 立即出现在 `run.list`。 |


## 14 · 证据索引

| 事实 | 位置 |
|---|---|
| 现有 paper 无行情/无时钟/立即成交 | [`packages/dsh-invest/src/host/trading/paper.ts:2`](../../../packages/dsh-invest/src/host/trading/paper.ts)、`:132-143` |
| 统一订单入口 `trade.place` | [`packages/dsh-invest/src/host/trading/actions.ts:579`](../../../packages/dsh-invest/src/host/trading/actions.ts) |
| `TradingExecutor`/订单门 | [`packages/dsh-invest/src/host/trading/executors.ts:15`](../../../packages/dsh-invest/src/host/trading/executors.ts)、[`order-gate.ts`](../../../packages/dsh-invest/src/host/trading/order-gate.ts) |
| `TradingAccount` 是资金/权限边界 | [`packages/dsh-invest/src/shared/trading/types.ts`](../../../packages/dsh-invest/src/shared/trading/types.ts) |
| 动作注册表 | [`packages/dsh-invest/src/shared/actions/registry.ts`](../../../packages/dsh-invest/src/shared/actions/registry.ts) |
| 湖的序列键与 kind/tf 白名单 | [`packages/dsh-invest/src/host/lake/types.ts:28-34`](../../../packages/dsh-invest/src/host/lake/types.ts)、`:59` |
| 湖设计把 `fundingRate` 列为非 OHLCV kind（装不进 `Bar`，需契约扩字段） | [`2026-10-26-market-data-lake-design.md:70`](./2026-10-26-market-data-lake-design.md)、`:143` |
| 湖读服务 | [`packages/dsh-invest/src/host/lake/read.ts:31-65`](../../../packages/dsh-invest/src/host/lake/read.ts) |
| 湖的合约元数据 | [`packages/dsh-invest/src/host/lake/instrument.ts:22-32`](../../../packages/dsh-invest/src/host/lake/instrument.ts) |
| 湖是机器一份 | [`packages/dsh-invest/src/host/lake/paths.ts:39-46`](../../../packages/dsh-invest/src/host/lake/paths.ts) |
| Binance 湖驱动只覆盖 usdm | [`integrations/.../binance-usdm.ts:81-85`](../../../integrations/dsh-invest-provider-binance/src/host/binance-usdm.ts) |
| provider 当前注册的四个面 | [`integrations/.../src/index.ts:113-126`](../../../integrations/dsh-invest-provider-binance/src/index.ts) |
| `Bar.eventTime` 是起始时刻 | [`packages/dsh-invest/src/shared/market/series.ts`](../../../packages/dsh-invest/src/shared/market/series.ts) |
| 回放引擎管理湖/写日志、自动化任务监听 | [`e2e/autotrading/README.md`](../../../e2e/autotrading/README.md) |

## 15 · 一句话验收

> 给一份本地的 `binance:spot` 与 `binance:usdm` 湖（含 funding 序列），agent 建一个 ReplaySession，把两个市场加入同一个共享时钟；各自用自己的 `*.order` 下单，`replay.advance` 一帧后两个市场在同一帧成交，但 `state`/`positions` 各是各的（spot 只回有仓的 base，perp 回有符号持仓+保证金），手续费分别由 `SpotFeeModel` / `PerpFeeModel` 算（spot 可以是 base 费，perp 固定 USDT 费，互不 import）；perp 的资金费从湖的 fundingRate 序列读，按 `eventTime` 结算，正费率多头付；core 的 `run.list`/`portfolio.list` 能看到两个投影 Run/账户，而对合成账户调 `trade.place` 会得到 `replay-order-entry`。spot 的 config 带 `leverage` 被 `bad-config` 拒绝；bar 或 funding 缺数据默认报错；同样的动作再跑一遍，`state.json` 逐字节相同。
