# 本地交易所（paper venue）与回放执行器 · 架构设计 v1

- 状态：草案 v1（待评审；**尚未实现**）
- 日期：2026-11-02
- 落点：`integrations/dsh-invest-provider-binance`
- 关联：
  - [`2026-10-26-market-data-lake-design.md`](./2026-10-26-market-data-lake-design.md)（湖的目录、读取、`BarStore` 接缝）
  - [`docs/architecture/11-layering.md`](../../architecture/11-layering.md)（一套策略 × 三种执行器）
  - [`docs/architecture/14-backtest.md`](../../architecture/14-backtest.md)（撮合、成本、防前视）
  - [`e2e/autotrading/README.md`](../../../e2e/autotrading/README.md)（市场抽象、回放模拟、湖管理、自动化任务监听日志）
  - `U-18`（`paper` / `live` 由谁实现）、`BU-3`（backtest 与 sandbox 共用撮合）

## 0 · 一句话

在 Binance 集成包里实现一个**只读本地行情湖、账户与撮合都在进程内、由 agent 显式逐帧推进**的本地交易所；再用同一套核心包成**两个** `TradingExecutor`：

- `binance-spot-paper` —— 现货账户模型（quote cash + base 持仓，不允许做空）；
- `binance-futures-usdm-perp-paper` —— USDⓈ-M 永续账户模型（钱包 + 有符号持仓 + 杠杆/保证金/强平）。

两者都是 `mode: paper`，`trade.place` 仍然经过订单门/风控/journal，而“下一帧”由 `paper.advance` 手动播放。

## 1 · 为什么现有 paper 不够

核心的 paper 执行器是刻意做成极简的：

| 事实 | 证据 |
|---|---|
| 它“确定性、无 IO、立即成交” | [`paper.ts:2`](../../../packages/dsh-invest/src/host/trading/paper.ts) |
| 价格就是订单自己的价格（限价取限价、市价取参考价） | [`paper.ts:132-135`](../../../packages/dsh-invest/src/host/trading/paper.ts) |
| 没有行情、没有时钟、没有手续费、没有滑点 | 全文件；`place` 只做现金/持仓与 `insufficient-funds` / `insufficient-position` 两个检查（`:138`、`:143`） |
| 没有挂单（`cancel` 永远 `false`） | [`paper.ts:172`](../../../packages/dsh-invest/src/host/trading/paper.ts) |
| 它是运行时**硬编码**注册的，不经过插件注册表 | [`runtime.ts:492-500`](../../../packages/dsh-invest/src/host/trading/runtime.ts) |

它回答不了这次要问的问题：

> 我在**看到第 T 帧收盘后**下这张限价单，播放到第 T+1 / T+2 帧时，它会不会成交、成交价多少、扣多少手续费、账户还剩多少保证金？

这需要四样现有 paper 没有的东西：**本地行情、可注入的时钟、撮合规则、成本模型**。湖已经把前三样的原材料备齐了：`Bar` 按 `(venue, marketType, symbol, kind, tf)` 存在本地（[`types.ts:28-34`](../../../packages/dsh-invest/src/host/lake/types.ts)、[`types.ts:59`](../../../packages/dsh-invest/src/host/lake/types.ts)），读服务会把热表、part、tail 合成有序序列（[`read.ts:37`](../../../packages/dsh-invest/src/host/lake/read.ts)），合约元数据里有 `tickSize` / `stepSize` / `minQty` / `minNotional`（[`instrument.ts:22-32`](../../../packages/dsh-invest/src/host/lake/instrument.ts)）。

**一个关键的现实约束**：湖的 v1 只注册了 Binance USDⓈ-M 永续驱动（`venue: 'binance'`、`marketTypes: ['usdm']`、`kinds: ['trade']`，[`binance-usdm.ts:81-85`](../../../integrations/dsh-invest-provider-binance/src/host/binance-usdm.ts)），`instrumentId` 形如 `binance:usdm:BTCUSDT`（[`:47`](../../../integrations/dsh-invest-provider-binance/src/host/binance-usdm.ts)）。现货湖驱动还没有。

两个 paper 执行器都需要**本地序列**：

| 执行器 | 湖里的序列 | v1 现状 |
|---|---|---|
| `binance-spot-paper` | `binance:spot:<SYMBOL>:trade:<tf>` | **缺 spot 驱动**，P0 要补 |
| `binance-futures-usdm-perp-paper` | `binance:usdm:<SYMBOL>:trade:<tf>` | 已有 `binance-usdm.ts` |

所以 provider 的 P0 里要加一个 `binance-spot-lake.ts` 湖驱动（镜像 `binance-usdm.ts` 的 `BarSource` 形状：`id: 'binance'`、`marketTypes: ['spot']`、`kinds: ['trade']`、`/api/v3/klines` + `/api/v3/exchangeInfo`、`instrumentId: 'binance:spot:<symbol>'`）。没有它，`binance-spot-paper` 只能诚实地报 `paper-no-series`，不能偷偷走网络。

## 2 · 目标 / 非目标 / 反目标

### 目标

1. **回放可复现**：同一份湖数据 + 同一份配置 + 同一串订单，得到逐字节相同的状态（除会话 id 等元数据）。
2. **完全本地**：创建、连接、读状态、下单、推进帧都不出网；行情只来自湖。
3. **帧由 agent 显式推进**：`paper.advance` 播放 1 帧或 N 帧；不靠墙钟、不靠定时器。
4. **模拟一个交易所，而不是一个“立即成交器”**：市价/限价/止损限价、挂单、撤单、手续费、精度/最小名义、保证金、强平（简化）。
5. **与现有交易链路同构**：账户、Run、订单门、风控、journal、`result.json` 都复用；paper 只是换了一个执行器。
6. **agent 能自己把流程跑起来**：`list_actions` 能看到 `paper.*`；创建/连接/读状态/推进/关闭都可通过 `invest_action` 完成。

### 非目标（v1 明确不做）

- 不做 tick / L2 / 订单簿队列位置；帧就是一根 `Bar`。
- 不做成交量分配的部分成交；v1 全成或不成。
- 不做资金费率的历史序列（湖的 `DATA_KINDS` 没有 fundingRate）；只允许一个固定 `fundingBps8h` 配置，默认 0。
- 不做逐仓、双向持仓、组合保证金；永续 v1 只做全仓单向。现货不做融资/融券，因此**不允许做空**（卖出不得超过持仓）。
- 不做多账户净额/跨账户撮合；一个会话一个账户。
- 不做现货（湖没有现货序列时）。接口留位，不写死。
- 不做网页 UI；v1 是 agent 动作面 + 账户页已有的通用展示。
- **不做“实时跟随”的 paper**：这两个执行器是**冻结窗口的回放**，不会因为湖追加了新 bar 就自动推进。`e2e/autotrading/README.md` 里“线上数据 → 湖 → 本地模拟账户”的实时 paper 是另一种使用方式；同一个 `LocalExchange` 将来可以加 `follow` 模式（按湖的 tail 自动前进），但不是 v1（Q-20）。

### 反目标

- **策略/agent 不知道自己在回放里**：不下发“现在是 paper”这类分支；订单形状与 live 完全一样。
- **不用墙钟推进**：`setInterval` / `Date.now` 不参与撮合。墙钟只用于日志的 `loggedAt`。
- **不静默回退到网络**：湖没有数据就报错，不去打 Binance。
- **不产生第二份订单真相**：订单的唯一入口仍是 `trade.place`；不提供绕过订单门/风控的 raw 下单动作。
- **不在核心写 Binance 字段**：`klines` / `exchangeInfo` / `BTCUSDT` / 手续费档位都留在 provider 里。

## 3 · 关键判断（PD-xx）

| # | 判断 | 理由 |
|---|---|---|
| **PD-01** | **本地交易所是模型，executor 是适配器，`paper.*` 动作是控制面。** | 交易所不认识 Run/策略；executor 只把 `place/snapshot/...` 翻译成交易所调用；动作负责和 runtime 编排（喂价、同步 journal）。 |
| **PD-02** | **帧只由 `paper.advance` 推进。** | 回放的可复现性来自“时钟是参数”，不是“时钟是环境”。墙钟只写日志。 |
| **PD-03** | **没有前视**：T 帧收盘后才可见 T 帧 OHLC；T 帧之后下的单，限价最早在 T+1 帧撮合。 | 与湖的 as-of 纪律一致；否则“回测/paper 可比”不成立。 |
| **PD-04** | **市价单在 v1 立即按当前 mark ± 滑点成交，不返回挂单。** | `RestingOrder.type` 目前只允许 `'limit'`（[`types.ts`](../../../packages/dsh-invest/src/shared/trading/types.ts) 的 `RestingOrder`；[`order-state.ts:120`](../../../packages/dsh-invest/src/host/trading/order-state.ts) 的 `restingOrderOf` 也把它硬钉成 `'limit'`）。把市价挂单塞进这个形状会撒谎。零延迟成交是诚实的简化。 |
| **PD-05** | **数据窗口在 `paper.create` 时冻结并写指纹**；`connect` 只做会话绑定；恢复时指纹不一致就拒绝继续。 | 湖会压实、追加；冻结窗口 + 指纹才能说“这次回放用的是哪一代数据”。 |
| **PD-06** | **交易所只预热 bar；指标预热留在策略/指标引擎。** | 仓库已经有一条 Pine 指标链；再实现第二份指标就是第二个真相。交易所把 warmup 窗口通过 `history` 交出去即可。 |
| **PD-07** | **订单唯一入口是 `trade.place`（Run + 订单门 + 风控 + journal）。** | 绕过它的“本地交易所直连下单”会让账户状态和 journal 分叉。交易所内部的 `submit` 只给 executor 用。 |
| **PD-08** | **v1 实现两个执行器：`binance-spot-paper`（现货）与 `binance-futures-usdm-perp-paper`（USDM 永续，all-cross、one-way）。** 两者共用 `LocalExchange` 核心，账户模型按 `marketType` 切换。 | 用户明确要两个；现货需要 provider 补一个 `binance:spot` 湖驱动。 |
| **PD-09** | **交易所状态是账户事实；journal 是决策/订单日志；`snapshot` 是投影。** | 与 core 的 `fills → positions` 关系一致；不新增第二套账本。 |
| **PD-10** | **executor 按工作区常驻，session 按账户绑定，状态落盘。** | 与 `ExecutorFactory` / `ExecutorScope` 的现有形状一致；插件卸载/宿主重启后能恢复。 |
| **PD-11** | **核心只加“通用回放能力”和“湖只读面”，不加任何 Binance 知识。** | 微内核纪律：交易所协议只出现在 `integrations/dsh-invest-provider-*`。 |

## 4 · 总体结构

```
agent
  │  invest_action(name, args)
  ▼
core host actions（registerTradingActions）
  ├─ paper.create / connect / state / advance / reset / close / list
  │        │
  │        ▼
  │  TradingExecutor.simulation（可选能力，provider 实现）
  │        │
  │        ▼
  │  LocalExchange（provider）
  │    ├─ ReplayClock（cursor / frames / warmup）
  │    ├─ Account（wallet / positions / margin / liquidation）
  │    ├─ OrderBook（open orders / fills）
  │    ├─ Matching（bar OHLC / maker-taker / stop）
  │    ├─ Fees & Filters（bps / tick / step / minNotional）
  │    └─ MarketWindow（冻结的 bars + fingerprint）
  │        │
  │        ▼
  │  LakeReader（core 提供，只读；热表 → part + tail）
  │        │
  │        ▼
  │  <lake root>（完全本地）
  │
  └─ trade.place
           │
           ▼
     order gate（风控 / 审批 / intent 落盘）
           │
           ▼
     executor.place ───────────────► 同一个 LocalExchange
           │
           ▼
     journal / result.json
```

两条路径**必须落到同一个 `LocalExchange`**：`trade.place` 走订单门后调用 `executor.place`；`paper.advance` 只推进交易所时钟并同步 journal，不另开一套撮合。

## 5 · 本地交易所

### 5.1 生命周期

```
created ──connect──► connected ──advance*──► connected（atEnd）
   │                     │                        │
   │                     └──────close────────────►closed
   └────────────────────────reset─────────────────┘
```

| 状态 | 含义 | 允许 |
|---|---|---|
| `created` | 配置已校验、会话目录已写、湖窗口已冻结、账户/时钟/warmup 已初始化、指纹已写；但还没绑定 agent 会话 | `state`（完整可读）、`connect`、`close` |
| `connected` | 已绑定 agent 会话；可下单/推进 | `state`、`advance`、`place`、`cancel`、`reset`、`close` |
| `closed` | 只读归档 | `state`、`list` |

- `created` 时 `place` / `advance` 一律 `paper-not-connected`，不静默自动连接。
- `close` 不删状态；它只是把 `status` 写成 `closed`，并把所有未成交单标成 `expired`。
- `reset` 把账户/时钟/订单恢复到初始值（`config.initialCash`），保留窗口/标的/费率配置；若显式给了 `initialCash` 就更新 `config.initialCash`。窗口重新读湖并更新指纹（见 §7.1）。

### 5.2 时钟与帧

**帧 = 一根 `eventTime = t` 的 `Bar` 的完整周期 `[t, t + tf)`。** 一根 `Bar` 的 `eventTime` 是**起始**时刻（[`series.ts`](../../../packages/dsh-invest/src/shared/market/series.ts) 的 `Bar` 注释逐字：“这根线的**起始**时刻”）。

时间轴：

```
warmup bars（已知，可读）                    replay frames（逐帧揭示）
... t[-3] t[-2] t[-1] │ f[0] f[1] f[2] ... f[n-1]
                     ▲
                create 时的 now：
                lastWarmup.eventTime + tf
                （没有 warmup 时 = f[0].eventTime）
```

- `cursor = -1` 表示还没有揭示任何 replay frame；`state.clock.cursor = -1`。
- `advance(1)`：`cursor += 1`，揭示 `frames[cursor]`。该帧的 OHLC 在**揭示后**才可见；同一帧的撮合发生在帧收盘（`frames[cursor].eventTime + tf`）。
- `clock.now` = 最后已揭示帧的收盘时刻；`cursor = -1` 时是 warmup 最后一根的收盘时刻（或 `f[0]` 的起始时刻）。
- `state` 只暴露 `lastBar`（最后已揭示/预热）与 `recentBars`（最后 N 根，含 warmup）；**绝不暴露 `frames[cursor+1]`**。
- `clock.nextFrameAt` 是 `frames[cursor+1]?.eventTime`（下一帧的**起始**时刻）；到末尾时缺席。`staleMs = clock.now - (lastBar.eventTime + tf)`，缺帧的 symbol 会大于 0。
- `advance(n)` 在 `n` 超过剩余帧时**截断**，返回 `advanced < n` 与 `atEnd: true`；不是抛错。已经在末尾时 `advanced = 0`。
- `frames` 必须是 `0..maxAdvanceFrames`（默认 10000）的整数；超过上限 → `bad-args`（不让一次动作跑十万帧），需要更长就循环调用。
- **初始下单窗口**：`connect` 之后、第一次 `advance` 之前，agent 只能看到 warmup 的收盘价（`create` 已经把它读好）。此时：
  - 市价单按 warmup 最后一根收盘价成交（没有 warmup 则 `paper-no-price`）；
  - 限价单挂上，等第一次 `advance` 用 `f[0]` 的 OHLC 撮合。
  这正是“看到 T 帧收盘后下单、下一帧才成交”的语义。

### 5.3 市场数据窗口

`paper.create` 时按配置加载并冻结（`connect` 不再读湖）：

```
for each symbol:
  bars = lake.readSeries({ venue, marketType, symbol, kind: 'trade', tf },
                         { from: firstFrame - warmupBars*tf, to: resolvedTo })
  warmup = bars.filter(b => b.eventTime < firstFrame).slice(-warmupBars)
  frames = bars.filter(b => b.eventTime >= firstFrame && b.eventTime <= resolvedTo)
```

- `from` / `to` 是**整场回放共用**的两个值，不是每个 symbol 各算一份：
  - `from` 缺省：取所有 symbol 中“第一根 bar + `warmupBars` 之后的第一个对齐帧”的**最大值**（保证每个 symbol 都有尽可能多的 warmup）；
  - `to` 缺省：取所有 symbol 中“连接时最后一根**已收盘** bar”的**最小值**（保证每个 symbol 都有数据）；
  - 显式给 `from/to` 时以它为准；某个 symbol 在窗口内一根 bar 都没有 → `paper-no-series`（不把它当“一直停牌”）；
- `tf` 必须在湖的 `TIMEFRAMES` 里（[`types.ts:34`](../../../packages/dsh-invest/src/host/lake/types.ts)）；`kind` v1 固定 `trade`；
- 所有 symbol 用**同一个** `tf` 与同一个 `from/to`；帧时间取各 symbol `eventTime` 的并集，按升序；
- 某个 symbol 在某帧没有 bar：**不合成 OHLC**；它的 mark 保持上一次收盘，`state.market[].staleMs` 如实显示；
- `warmupBars` 默认 200，上限 5000；不足时 `warnings: ['warmup-short']`，`requireWarmup: true` 才拒绝；
- 候选 part / 行数超过湖的护栏（`readSeries` 的 `MAX_LAST` / `MAX_PARTS` / 30s 预算）时，把 `LakeRangeError` 折成 `paper-window-too-large`，不截断；
- 窗口帧数超过 `maxFrames`（默认 100000）或 symbol 数超过 20 → `paper-window-too-large`；这是内存护栏，不是湖的护栏。1m × 90 天 ≈ 129600 帧，用 5m 或缩短窗口；
- **缺段先由 `LakeReader.ensure` 检查**：`dataPolicy: 'require-complete'` 直接 `paper-data-incomplete`；`'backfill'` 排队/等待；任何情况下都不在 `paper.create` 里偷偷出网；
- 加载是**一次性的显式 IO**（`paper.create`），按 symbol 顺序读，失败整体失败；`advance` / `place` 里绝不再读湖；
- **冻结**：`create` 加载完就不再读湖；之后湖再追加/压实都不影响这次回放。`dataFingerprint` 存在 `state.json`，恢复/`reset` 时重算比对。

`recentBars` 默认 20、上限 500；它只包含 `cursor` 之前的 bar（含 warmup）。

### 5.4 账户（spot / usdm 两套）

两个执行器共用 `LocalExchange`，但 `marketType` 决定账户模型：

| | `spot` | `usdm`（perp） |
|---|---|---|
| 现金 | `quoteCash`（USDT） | `wallet`（USDT） |
| 持仓 | 每个 base 一笔 `qty >= 0`（不可做空） | 每个 symbol 一笔有符号 `qty`（可多可空） |
| 权益 | `quoteCash + Σ qty*mark` | `wallet + Σ qty*(mark-entry)` |
| 杠杆/保证金 | 无（1x） | `leverage` / 初始保证金 / 维持保证金 |
| 强平 | 无 | 有（简化，按 mark 全平） |
| 资金费 | 无 | 可选固定 `fundingBps8h`，默认 0 |
| `reduceOnly` | 只允许“卖出减仓”；买入 reduce-only 拒绝 | 会增仓/翻仓就拒绝/撤单 |

**`spot`（`binance-spot-paper`）**：

- 买：`quoteCash -= notional + fee`；`baseQty += qty`；按加权平均更新 `avgPrice`；
- 卖：`baseQty >= qty` 才允许；`quoteCash += notional - fee`；`baseQty -= qty`；减到 0 删掉该持仓；
- `equity = quoteCash + Σ baseQty*mark`；`snapshot.cash = quoteCash`；`snapshot.equity` 也给（与现货口径相同，但显式给，避免 runtime 猜）；
- `leverage` / `marginMode` / `positionMode` 对现货不适用：`paper.create` 不写这些字段；如果账户上带了非默认值，`paper.create`/`place` 返回 `paper-unsupported-leverage`（或忽略并写 `leverage-ignored` 警告——Q-18）；
- 手续费默认 **maker 10 bps / taker 10 bps**（Binance 现货标准档），可覆盖；费用始终按计价币计；
- `funding` 不实现（`funding-unsupported`）；`liquidationPrice` 永远缺席。

**`usdm`（`binance-futures-usdm-perp-paper`）**：

- 钱包 + 一张有符号持仓，不是现货的“现金 + 资产”：

| 概念 | 定义 |
|---|---|
| `wallet` | 钱包余额（USDT）；初始 = `config.initialCash` |
| `qty` | 有符号持仓；`> 0` 多，`< 0` 空，`0` 空仓 |
| `entryPrice` | 持仓均价 |
| `mark` | 最后已揭示 `trade` bar 的 `close`（v1 不用 `markPrice` 序列） |
| `unrealizedPnl` | `qty * (mark - entryPrice)` |
| `equity` | `wallet + unrealizedPnl` |
| `initialMargin` | `abs(qty) * mark / leverage` |
| `openOrderMargin` | `Σ 未成交挂单 abs(remainingQty) * limitPrice / leverage` |
| `maintenance` | `abs(qty) * mark * maintenanceMarginBps / 10000` |
| `available` | `equity - initialMargin - openOrderMargin` |
| `realizedPnl` | 平仓/减仓累计已实现盈亏 |
| `fees` / `funding` | 累计手续费 / 资金费 |

`HoldingView` 的 `qty` 保持**有符号**（空头为负），`notional` 取**绝对值**（`|qty| * mark`）—— 与现有 Binance 永续执行器的输出一致（[`binance-futures.ts:383-397`](../../../integrations/dsh-invest-provider-binance/src/host/binance-futures.ts) 的 `positionAmt` / “空头 qty 为负，但敞口是正的：notional 不跟着符号走”）。`liquidationPrice` 只有单持仓时给；多持仓不给聚合值。

开仓/加仓：

```
notional = orderQty * fillPrice
fee = notional * feeBps / 10000
要求：成交后的 available >= 0 且 wallet >= fee
wallet -= fee
position.qty / position.entryPrice 按加权平均更新
```

减仓/平仓（`position.qty` 是带符号的当前持仓，`orderQty` 是本次数量）：

```
closed = min(abs(position.qty), orderQty)
realized = closed * (fillPrice - position.entryPrice) * sign(position.qty)
wallet += realized - fee
position.qty -= closed * sign(position.qty)
```

反向开仓（多翻空/空翻多）：手续费按**整张单**的 `notional` 计一次；已实现盈亏只按被平掉的那部分算，剩余数量按新方向、以本次成交价开仓。

强平（简化）：

```
if equity <= maintenance:
  以 mark 平掉全部持仓；realized 入账；wallet = max(0, equity - liquidationFee)
  account.liquidated = true；后续 order 一律 paper-liquidated
```

- **仅 usdm**：`leverage` 优先用订单上的 `intent.leverage`，否则账户 `leverage`，再否则 1；上限 125。会话内改变杠杆时，若已有持仓则拒绝（`paper-leverage-locked`），空仓时可以改。
- **仅 usdm**：`marginMode` 只接受 `cross`；`isolated` → `paper-unsupported-margin-mode`。
- **仅 usdm**：`positionMode` 只接受 `one-way`；`hedge` → `paper-unsupported-position-mode`。
- `reduceOnly`：如果订单会增加绝对持仓或反向翻仓，拒绝 `paper-reduce-only-would-increase`；在成交时再检查一次，若不满足则撤单。现货只允许“卖出减仓”，买入 reduce-only 直接拒绝。
- **仅 usdm**：`liquidationPrice` 单持仓时按公式算（多：`(qty*entry - wallet)/(qty*(1-mmr))`；空：`(qty*entry - wallet)/(qty*(1+mmr))`），作为 `HoldingView.liquidationPrice` 输出；多持仓 v1 只给 `undefined`（不发明一个假的聚合强平价）。
- **仅 usdm**：`funding` 可选 `fundingBps8h`，默认 0。每帧统计 `(frameStart, frameClose]` 里跨过的 00:00 / 08:00 / 16:00 UTC 次数 `n`（1d 帧会是 3 次），结算 `n * qty * mark * rate`；正费率多头付、空头收。湖没有真实费率，这是配置近似，`state.warnings` 要写 `funding-approximated`。

### 5.5 撮合

v1 的撮合是**逐帧、逐 symbol、确定性**的：

| 订单 | 何时成交 | 成交价 | 费率 |
|---|---|---|---|
| 市价 | `place` 立即 | `mark * (1 ± slippageBps/10000)`，取整到 tick | taker |
| 限价（下单时已穿越：买价 ≥ mark / 卖价 ≤ mark） | `place` 立即 | `mark` 再按滑点方向，**不优于限价**：买 `min(limit, mark*(1+slip))`，卖 `max(limit, mark*(1-slip))` | taker |
| 限价（挂单） | 某帧收盘 `advance` | 买：`open <= limit ? open : limit`（且 `low <= limit` 才成交）；卖：`open >= limit ? open : limit`（且 `high >= limit` 才成交） | maker |
| 止损限价（未触发） | 某帧 `advance` 触发，**下一帧起**才按限价撮合 | 触发帧不成交（避免同一根 bar 内“先触发还是先穿价”的路径假设） | maker |
| 止损限价（已触发） | 同限价挂单 | 同限价挂单 | maker |

- **spot 与 usdm 共用这张撮合表**；区别只在账户模型：spot 卖出不得超过持仓、无杠杆/强平/资金费。
- **成交顺序**：同一帧同一 symbol 的挂单按 `seq` 升序处理；先处理先产生的订单。账户更新是顺序的，后成交的单如果保证金/现金不够就撤单（`paper-insufficient-margin` / `paper-insufficient-cash`），不是静默跳过。
- **全成或不成**：v1 不做部分成交；`filledQty` 只有 0 或 `qty`。
- **止损触发**：买止损 `bar.high >= stopPrice`；卖止损 `bar.low <= stopPrice`。下单时已经穿越的止损，标记为 `triggered`，下一帧起生效（不立即成交）。
- **reduceOnly**：成交前再检查；会增仓/翻仓就撤单，写 `order-closed`（`canceled`）与原因。
- **同帧买卖**：同一账户同一 symbol 可以同时有买/卖挂单；按 `seq` 顺序成交，账户按顺序更新。v1 不做自成交防护（单账户净额，不涉及对手方）。
- **窗口末尾**：最后一帧 `advance` 后，所有未成交单标记 `expired`，`state` 与 `orderStatus` 都如实反映。

### 5.6 手续费与精度

**手续费**：

```ts
interface FeeSchedule {
  makerBps: number;   // 挂单成交，默认 2（0.02%）
  takerBps: number;   // 市价/穿越限价，默认 5（0.05%）
  quotePrecision?: number; // 默认 8
}
```

- `feeNotional = round(notional * bps / 10000, quotePrecision)`；币种固定为计价币（USDT），v1 不做 BNB 抵扣/基础币扣费。
- `OrderFill.feeNotional` 就是这个值；`result.json` 的 `metrics.fees` 会从 journal 的 `fill.feeNotional` 汇总（[`runtime.ts:713-716`](../../../packages/dsh-invest/src/host/trading/runtime.ts)），不需要另算。
- 手续费在成交时立即从 `wallet` 扣；持仓均价**不含**手续费（手续费是现金流，不是价格的一部分）。

**精度**：

- 从湖的 `instrument.json` 读 `tickSize` / `stepSize` / `minQty` / `minNotional`（[`instrument.ts:22-32`](../../../packages/dsh-invest/src/host/lake/instrument.ts)）；没有它就 `paper-instrument-missing`，不静默用一套默认过滤器。
- 价格：四舍五入到 `tickSize`；数量：向下取整到 `stepSize`；取整后 `qty <= 0` 或 `notional < minNotional` → `paper-order-too-small`。
- 所有金额在每次状态更新后 round 到 8 位小数；数量 round 到 `stepSize` 的精度。用同一个 `roundTo` 函数，避免不同路径的浮点尾差。

### 5.7 不变量

1. `wallet >= 0`（强平后不足部分记 `badDebt`，不写负钱包）。
2. `equity = wallet + Σ unrealized`；`snapshot.equity` 必须由交易所给出，不能让 runtime 用 `cash + Σ notional` 猜（那是现货口径）。
3. 同一 `clientOrderId` 只产生一张本地订单；重复提交返回第一次的结果（与 core paper 的幂等语义一致）。
4. `filledQty` 单调不减；`OrderStatusView` 的 `filledQty` / `filledNotional` / `feeNotional` 都是累计值。
5. 同一帧的所有成交 `at` 相同（帧收盘时刻）；`clientOrderId` + `seq` 唯一。
6. 任何状态变更先写盘、再返回（copy-on-write；见 §9.3）。
7. 任何 `advance` / `place` 都不读墙钟、不发网络、不读湖（湖只在 `create` / `reset` 读）。

### 5.8 内部接口（provider 内部，不进 core）

本地交易所是纯状态机，executor 只是它的适配器；两者之间用下面这组形状，避免 executor 直接操作状态字段：

```ts
// integrations/dsh-invest-provider-binance/src/host/paper/exchange.ts
export interface LocalExchange {
  readonly id: string;
  /** created：校验配置、读湖、冻结窗口、初始化账户/时钟/warmup、写指纹。 */
  create(config: PaperCreateConfig, accountId: string): Promise<ExchangeState>;
  /** connected：绑定 agent 会话（operatorSessionId）并标记 connected。幂等。 */
  connect(): Promise<ExchangeState>;
  state(options?: { recentBars?: number }): ExchangeState;
  /** 交易所的订单接口。市价/穿越限价返回 fill；挂单返回 order。 */
  submit(order: ExchangeOrder): Promise<ExchangeAck>;
  cancel(clientOrderId: string): boolean;
  /** 推进 n 帧；返回本次交易所撮合出的 fills。 */
  advance(frames: number): { advanced: number; fills: readonly OrderFill[] };
  reset(initialCash?: number): Promise<ExchangeState>;
  close(): Promise<void>;
}
```

- `ExchangeOrder` 是 `TradingExecutor.place` 的 `OrderIntent` 去掉 runId/basis 后的核心字段（`clientOrderId/instrumentId/side/qty/type/limitPrice/stopPrice/reduceOnly/leverage`）；`ExchangeAck` 是 `{ fill: OrderFill } | { order: RestingOrder }`。
- `ExchangeState` 是 `ReplaySessionView` 的内部超集（多 `config/resolved`），executor 只做投影与 `snapshot` 折算；不把 `TradingAccount` 传进交易所。
- **`marketType` 在构造时固定**（`spot` 或 `usdm`），账户模型按它选；两个 executor 各 new 一个 `LocalExchange`，不共享可变状态。
- 交易所不 import core 的实现，只用 `import type`（`Bar` / `OrderFill` / `RestingOrder` / `HoldingView` / `Timeframe` / `InstrumentFile`）。

## 6 · Executor 设计

### 6.1 与现有契约的关系

`TradingExecutor` 是交易运行时唯一认识的执行器面（[`executors.ts:15`](../../../packages/dsh-invest/src/host/trading/executors.ts)）：

```ts
interface TradingExecutor {
  id: string;
  modes: readonly ExecutionMode[];
  orderTypes?: readonly OrderType[];
  market?: 'spot' | 'perp';
  credentialFields?: readonly CredentialField[];
  place(...): Promise<unknown>;
  orderStatus?(...): Promise<OrderStatusView>;
  snapshot?(...): Promise<{ cash; positions; equity? }>;
  openOrders?(...): Promise<readonly unknown[]>;
  cancel?(...): Promise<boolean>;
  reconcile?(...): Promise<{ ok; message? }>;
  probe?(...): Promise<{ state; message? }>;
  funding?(...): Promise<FundingView>;
}
```

本地交易所实现**这个**契约，而不是 `14-backtest.md` §2.1 里回测引擎内部的 `Executor`（`submit/cancel/ledger`）。理由：

- 订单门已经只认 `place`（[`order-gate.ts`](../../../packages/dsh-invest/src/host/trading/order-gate.ts)），Run/journal/风控都在这一条路径上；
- 回测的 `Executor` 是第二级插件的内部契约，还没有落地；现在把 paper 塞进去会让“回测引擎是交易环节地基”的边界提前固化；
- 两者将来可以共用**撮合核心**（`matching.ts` 的纯函数），但适配器分开：回测里同步撮合，paper 里是“异步交易所 + 手动帧”。

**这不是 `11-layering.md` §6 说的“实时模拟盘”，也不裁决 `U-18`。** 它新增的是一个 **replay paper** 执行器：

- core 的 `paper`（即时成交、无行情）继续存在；
- 同一个 `mode: 'paper'` 下现在有**三个**执行器：core `paper`、`binance-spot-paper`、`binance-futures-usdm-perp-paper`，靠账户的 `executorId` 区分；
- `RunExecution.kind` 仍是 `'paper'`，没有新枚举。若产品上要把“回放”做成一等的、和实时模拟盘分开的模式，需要另加字段/模式（Q-15）；本设计不擅自改 `ExecutionMode`；
- `U-18`（paper/live 由谁实现）仍然待裁决：本设计只是 provider 的一个实现，不声称“回测引擎不该带 paper”。将来回测引擎若要带 paper，应复用 `matching.ts`，不要写第二套撮合。

### 6.2 新增的可选面：`SimulationControl`

在 `TradingExecutor` 上加一个可选能力，**不改现有方法的语义**：

```ts
/** 本地订单在会话视图里的形状；与 `OpenOrderView` 分开，因为这里要能看已成交/已撤。 */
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
  /** 被撤/被拒的原因（reduce-only、margin、窗口末尾……）。 */
  readonly reason?: string;
}

export interface ReplaySessionView {
  readonly sessionId: string;
  readonly accountId: string;
  readonly executorId: string;
  /** 创建它的 agent 会话；用于 advance/reset/close 的操作者门。 */
  readonly operatorSessionId?: string;
  readonly status: 'created' | 'connected' | 'closed';
  readonly venue: string;
  readonly marketType: string;
  readonly timeframe: Timeframe;
  readonly symbols: readonly string[];
  readonly clock: {
    readonly now: number;
    readonly cursor: number;
    readonly total: number;
    readonly nextFrameAt?: number;
    readonly atEnd: boolean;
  };
  readonly market: readonly {
    readonly instrumentId: string;
    readonly symbol: string;
    readonly mark?: number;
    readonly staleMs?: number;
    readonly lastBar?: Bar;
    readonly recentBars: readonly Bar[];
  }[];
  readonly account: {
    readonly cash: number;
    readonly equity: number;
    readonly available: number;
    readonly marginUsed: number;
    readonly positions: readonly HoldingView[];
    readonly realizedPnl: number;
    readonly fees: number;
    readonly funding: number;
    readonly liquidated: boolean;
  };
  readonly orders: readonly PaperOrderView[];
  readonly fills: readonly OrderFill[];
  readonly dataFingerprint: string;
  /** 这次回放实际读的湖根；与工作区可能不同（§8.7）。 */
  readonly lakeRoot: string;
  readonly warnings: readonly string[];
}

/** 湖里可回放的一格：agent 用它决定 create 的 symbols/timeframe。 */
export interface ReplayCatalogEntry {
  readonly venue: string;
  readonly marketType: string;
  readonly kind: string;
  readonly timeframe: string;
  readonly symbols: readonly string[];
  /** 本地覆盖范围：`firstTs = max(各 symbol 首根)`、`lastTs = min(各 symbol 末根)`，是公共可回放窗口。 */
  readonly firstTs: number;
  readonly lastTs: number;
}

export interface SimulationControl {
  readonly kind: 'replay';
  /** 这个账户当前的模拟时间；不是 simulation 账户/没有 session 时 undefined。§8.6 用。 */
  now(accountId: string): number | undefined;
  /** 只读湖的名录；不需要 session。 */
  /** 按执行器的 market 过滤：spot 执行器只列 spot，perp 只列 usdm。 */
  catalog(input?: { venue?: string; marketType?: string; symbol?: string }): Promise<readonly ReplayCatalogEntry[]>;
  create(input: { accountId: string; operatorSessionId?: string; config: Readonly<Record<string, unknown>> }): Promise<ReplaySessionView>;
  connect(sessionId: string): Promise<ReplaySessionView>;
  state(sessionId: string, options?: { recentBars?: number }): Promise<ReplaySessionView>;
  advance(sessionId: string, frames: number): Promise<{ view: ReplaySessionView; fills: readonly OrderFill[]; advanced: number }>;
  reset(sessionId: string, input?: { initialCash?: number }): Promise<ReplaySessionView>;
  close(sessionId: string): Promise<void>;
  list(): Promise<readonly ReplaySessionSummary[]>;
}
```

- `TradingExecutor.simulation?: SimulationControl`。
- `ReplaySessionSummary` 只含 `{ sessionId, accountId, status, venue, marketType, timeframe, symbols, clock }`。
- **这些类型放 `host/trading/executors.ts`（host-only），不放 `shared/trading/types.ts`**：它们用了湖的 `Timeframe` / `Bar`，而共享层不能 import host 类型（浏览器半也共享那份 `tsconfig`）。客户端将来要展示时再单独投影，不把 host 类型带进去。
- 没有 `simulation` 的执行器完全不受影响；`paper.*` 动作遇到它会返回 `not-implemented`。
- **为什么不新加一个 `investPaperExchanges` 注册表**：executor 已经按工作区实例化、已经持有账户映射、已经知道 `place` 该落到哪；再加一张表会让“同一个账户的订单到底走哪个执行器”出现两个答案。可选能力挂在 executor 上是两者都只有一个真相的最小改动。

### 6.3 方法映射

| `TradingExecutor` 方法 | 本地交易所行为 |
|---|---|
| `place(intent, account)` | 找 `account.id` 绑定的 session；`created` → `paper-not-connected`；`closed` → `paper-session-closed`；账户/配置不一致 → `paper-account-mismatch`（§6.8）；不在 universe → `paper-unknown-instrument`；市价/穿越限价 → 返回 `OrderFill`；挂单/止损 → 返回 `RestingOrder`（`price = limitPrice`，`filledQty = 0`，含 §8.8 的可选 `stopPrice`）；立即写入 `state.json` 后才返回。 |
| `orderStatus(account, order)` | 按 `clientOrderId` 找本地订单；找不到 → `paper-unknown-order`；`created` 也能查（通常查不到），`closed` 返回终态；累计 `filledQty` / `filledNotional` / `feeNotional` / `venueOrderId`，可选 `filledAt`。 |
| `snapshot(account)` | `{ cash: wallet, positions: HoldingView[], equity }`；**`created` / `connected` / `closed` 都能读**，返回初始/当前/终态钱包与空仓/持仓；生命周期的读取绝不抛错，否则 `accountSummary` / `riskSnapshot` / `placeOrder`（它先 await `riskSnapshot`）会在 gate 之前变成 `script-error`。**永续必须给 `equity`**，否则 runtime 会按现货口径算错。 |
| `openOrders(account)` | `created` → `[]`；`connected` / `closed` → 本地 `open` / `partial` / `triggered` 订单，折成 `OpenOrderView`（含可选 `stopPrice` / `triggeredAt`）。 |
| `cancel(account, clientOrderId)` | 仅 `connected` 可撤；已成交/`created`/`closed` 返回 `false`；撤单后释放挂单保证金，写盘。 |
| `reconcile(account)` | `connected` → `{ok:true}`；`created` → `{ok:false, message:'paper-not-connected'}`；`closed` → `{ok:true}`（已归档）。paper 的 runtime 本来也跳过 reconcile（[`runtime.ts:1377`](../../../packages/dsh-invest/src/host/trading/runtime.ts)），这里只是给 `account.test`/诊断用。 |
| `probe(account)` | 有连接中的 session → `{state:'connected'}`；`created` → `{state:'unreachable', message:'paper-not-connected'}`；`closed` → `{state:'unreachable', message:'paper-session-closed'}`。 |
| `funding(account, instrumentId)` | **仅 usdm**：返回配置的固定费率 + mark；没配置 → 抛 `funding-unsupported`。spot 永远抛 `funding-unsupported`（UI 不画这一行）。 |

**读取方法一律不因生命周期抛错**：`snapshot` / `openOrders` / `probe` / `reconcile` 在 `created` / `closed` 也要给出一个可用的答案。只有 `place` / `advance` 会因未连接/已关闭而失败。这条是为了让 `accountSummary`、`riskSnapshot`、`refreshResult` 在 agent 还没 `paper.connect` 时也能工作。

### 6.4 会话 / 账户绑定

- **一个账户最多一个未关闭的 session**；`paper.create` 发现账户已有 session → `paper-account-bound`。
- session 目录名是 `sessionId`（`paper_<12 hex>`），`state.json` 里带 `accountId`；executor 首次访问时扫描目录、按 `accountId` 建内存映射（没有单独的 index 文件，少一个会坏的第二真相）。
- `paper.create` 接收 `accountId`：校验 `account.mode === 'paper'`、`account.executorId === executorId`；把 `config.initialCash` 写回 `account.balance`。**只有 usdm** 再写 `config.leverage / marginMode / positionMode`（见 §7.1），保证 runtime 的 `startingEquityFor`（[`runtime.ts:687-689`](../../../packages/dsh-invest/src/host/trading/runtime.ts)）与 `placeOrder` 解析出的 `intent.leverage` 和交易所的钱包/杠杆一致。账户上已有 `running` Run 时 `paper.create` 也返回 `paper-run-active`。
- `paper.connect` 再校验一次账户，并把 `balance`（usdm 还有 `leverage / marginMode / positionMode`）对齐到 session 配置（防止 create 与 connect 之间被 `account.update` 改掉）；账户上已有 `running` Run 时返回 `paper-run-active`。
- **两个 `ExecutorFactory`，共用 `LocalExchange` 核心**：

```ts
{
  id: 'binance-spot-paper',
  // 刻意不声明 venue：回放 Run 不该订阅实时行情
  create: (scope) => createBinanceSpotPaperExecutor({
    root: scope.root, lake: scope.lake, now: scope.now,
  }),
}
{
  id: 'binance-futures-usdm-perp-paper',
  create: (scope) => createBinanceFuturesUsdmPerpPaperExecutor({
    root: scope.root, lake: scope.lake, now: scope.now,
  }),
}
```

| 执行器 | `market` | `marketType` | 账户模型 | `funding` |
|---|---|---|---|---|
| `binance-spot-paper` | `'spot'` | `'spot'` | quote cash + base 多头 | 不实现 |
| `binance-futures-usdm-perp-paper` | `'perp'` | `'usdm'` | wallet + 有符号持仓 + 保证金 | 固定 `fundingBps8h`，默认 0 |

- 两者都声明 `modes: ['paper']`、`orderTypes: ['limit','market']`、`credentialFields: []`；`id` 与工厂 id 一致。
- `paper.create` 的 `config.marketType` 必须与执行器一致（spot 执行器只接 `spot`，perp 执行器只接 `usdm`）；不一致 → `paper-market-mismatch`。

### 6.5 持久化

```
<workspace>/.dsh-invest/paper/sessions/<sessionId>/
  config.json     # create 时的配置 + 解析后的 resolvedFrom/resolvedTo；reset 只可能更新 initialCash
  state.json      # 可变：status/clock/account/orders/fills/fingerprint/warnings
  events.jsonl    # 追加：advance / order / fill / cancel / liquidation / reset（人读）
```

- **状态是权威**；`events.jsonl` 是审计与调试，不参与恢复。`state.json` 损坏 → `paper-state-corrupt`，要求 `paper.reset`（不猜）。
- **copy-on-write**：每个变更先构造 `next`，写 `state.json`（tmp + `fsync` + rename），成功后才替换内存状态。写盘失败 → 内存不变、动作抛错。
- `config.json` 与 `state.json` 都带 `schemaVersion: 1`；读入时做结构校验，坏字段 → `paper-state-corrupt`。
- `state.json` 里的 `dataFingerprint` 是窗口内容的 SHA-256；`create` 时写，恢复时用湖重算比对；不一致 → `paper-data-changed`（提示 `paper.reset`，不静默用新数据）。
- `events.jsonl` 的 `loggedAt` 用墙钟，`at` 用模拟时钟；前者只给人看。

### 6.6 错误码

`place` 抛出的错误会经订单门变成 `OrderResult.message`；`paper.*` 动作抛出的错误会经 broker 折成 `script-error`（除非码在 `ActionErrorCode` 封闭集合里，[`broker.ts:742`](../../../packages/dsh-invest/src/host/actions/broker.ts)）。v1 的约定：

| 场景 | 码 |
|---|---|
| 配置非法 / 参数非法 | `bad-args`（动作层）/ `paper-bad-config`（executor 内部） |
| 湖读面缺席 | `paper-lake-unavailable` |
| 湖没有该序列 | `paper-no-series` |
| 缺 `instrument.json` | `paper-instrument-missing` |
| 窗口超过湖护栏 | `paper-window-too-large` |
| 窗口为空 | `paper-empty-window` |
| 本地缺段、`dataPolicy: require-complete` | `paper-data-incomplete`（带 `missing` 区间） |
| 已排队回填 | `paper-backfill-queued`（带 `jobId` / `missing`；不是失败） |
| 回填等待超时 | `paper-backfill-timeout` |
| 执行器与 `config.marketType` 不匹配 | `paper-market-mismatch` |
| 未连接 | `paper-not-connected` |
| session 不存在 | `paper-session-missing` |
| 已关闭 | `paper-session-closed` |
| 到窗口末尾 | `paper-at-end`（`advance` 不抛，返回 `atEnd`；`place` 可以挂单但不会成交） |
| 未知标的 | `paper-unknown-instrument` |
| 还没有价格（无 warmup 时下市价） | `paper-no-price` |
| 精度/最小名义 | `paper-order-too-small` |
| 保证金不足 | `paper-insufficient-margin` |
| 现货现金不足 | `paper-insufficient-cash` |
| reduceOnly 会增仓 | `paper-reduce-only-would-increase` |
| 不支持的保证金/持仓 | `paper-unsupported-margin-mode` / `paper-unsupported-position-mode` |
| 现货账户被设了杠杆/保证金 | `paper-unsupported-leverage`（或按 Q-18 忽略并警告） |
| 有持仓时改杠杆 | `paper-leverage-locked` |
| 账户已绑定别的 session | `paper-account-bound` |
| 账户不存在 | `paper-account-missing` |
| 有 running Run 时 reset/close | `paper-run-active` |
| 未知的本地订单 | `paper-unknown-order`（`orderStatus` / `cancel`） |
| 已强平 | `paper-liquidated` |
| 数据指纹变了 | `paper-data-changed` |
| 状态损坏 | `paper-state-corrupt` |
| 重复 | 不抛，返回第一次结果 |

**不扩 `ActionErrorCode`**：v1 让 `paper.*` 的失败走 `script-error` + 明确 message；等这些码在界面上真的需要分支时再加。`trade.place` 的失败本来就走 `OrderResult.code`，不受影响。

### 6.7 与 runtime 的接缝

| 接缝 | 处理 |
|---|---|
| `snapshotOf` | `executor.snapshot` 优先（[`runtime.ts:785`](../../../packages/dsh-invest/src/host/trading/runtime.ts)）；永续必须返回 `equity`。 |
| `startingEquityFor` | paper 用 `account.balance`（[`runtime.ts:687-689`](../../../packages/dsh-invest/src/host/trading/runtime.ts)）；`paper.create` / `paper.reset` 保证 `account.balance === config.initialCash`。 |
| `savePaper` | 仍然写 core 的 `paper.json`；plugin paper 的状态不在里面。`rebuildPaperFromJournals` 只会重建 core paper，plugin paper 以 `state.json` 为准。 |
| `recover` | runtime 恢复 Run/checkpoint；executor 在第一次 `place`/`snapshot` 时懒加载 session。Run 恢复后仍在同一 `sessionId` 与同一 `cursor`。**恢复后先 `paper.connect`（或 `paper.state`）再 `trade.place`**：`simulation.now(accountId)` 是同步的，session 还没加载时它会回落墙钟，第一张单的风控 `at` 就会错。`paper.connect` 的 `warnings` 写 `session-recovered`。 |
| `market-watch` | **回放 Run 必须跳过实时行情**。除 `ExecutorFactory.venue` 不声明外，`venueForRun` 还要在 executor 有 `simulation` 时直接返回 `undefined`（否则 agent 传了 `sourceId` 就会把真实 Binance 价格喂进回放）。 |
| `observePrice` | `paper.connect` 先把 warmup 最后的 mark 喂一次（`accountId` + `at: clock.now`），给保护单一个 `previous`；`paper.advance` 每次推进后再喂新 mark。两者都带 `accountId`（§8.5）、都按模拟时间，不按墙钟。 |
| `syncRun` | `paper.advance` 在喂价之前对每个运行中的、绑定该账户的 Run 调 `runtime.syncRun(runId)`，把交易所已成交的挂单差额写进 journal（[`runtime.ts:2079`](../../../packages/dsh-invest/src/host/trading/runtime.ts)）。 |
| `openOrders` | runtime 会把本地 journal 的挂单与 executor 的挂单合并；本地订单的 `clientOrderId` 命中时以本地为准（[`runtime.ts:2042-2069`](../../../packages/dsh-invest/src/host/trading/runtime.ts)）。 |
| `positions(accountId)`（同步） | core 只回内置 paper；plugin paper 的持仓走 `accountPositions` / `snapshotOf`。这条同步方法在 v1 不新增用途，保持现状。 |

**`paper.advance` 的动作编排顺序**（在 core action 里，不在 executor 里）：

```
1) simulation.advance(sessionId, n)   // 交易所撮合、更新账户、写盘
2) for each Run on this account with open orders（**任何状态**：running/paused/
   interrupted/stopped）：runtime.syncRun(runId)  // 挂单成交/撤单/过期 → journal
3) for each mark: runtime.observePrice({ accountId, instrumentId, price, at: clock.now })
    // 只喂这个账户的 mark、保护单/触发器；刷新该账户的 result.json
4) simulation.state(sessionId)  // 因为 3) 可能下市价保护单，重新取最终状态
5) return { advanced, fills, state }
```

第 2 步刻意**不按 Run 状态过滤**：`syncRun` 本身不检查状态（[`runtime.ts:2079-2094`](../../../packages/dsh-invest/src/host/trading/runtime.ts)），而 `paused` / `interrupted` / `stopped` Run 的挂单仍可能被交易所撮合、撤掉或过期。只同步 running 会让 journal 永远停在 `resting`，`trade.open_orders` 也永远显示它。第 3 步只对 running Run 触发保护单/触发器（`observePrice` 自己的判断），但 mark 仍然按账户更新。

`fills` 是第 1 步里**交易所自己撮合出来**的成交；第 3 步保护单触发的市价成交不在里面（它们在 `state.fills` 与 journal 里）。agent 要“这一轮所有新成交”就看 `state.fills` 的尾部。

`paper.connect` 的编排更短：`simulation.connect(sessionId)` 成功之后，把 `state.market[].mark` 逐个喂一次 `observePrice({ accountId: state.accountId, instrumentId, price, at: state.clock.now })`，让保护单/触发器的“上一价”有值；然后返回 `state`。没有 mark（没有 warmup）时不喂，第一次 `advance` 之后才有。

两条边界必须写清：

- **交易所不知道 Run 状态。** `advance` 会撮合交易所里所有挂单，包括 `paused` / `interrupted` / `stopped` Run 留下的单；第 2 步会把它们全部 `syncRun` 回 journal，所以停止/恢复期间的成交、撤单、过期都有记录。`trade.place` 仍然只接受 `running` Run；宿主重启后 Run 是 `interrupted`，要下单先 `run.resume`（现有语义）。`paper.state.warnings` 会对绑定的非 running Run 写 `run-interrupted` / `run-paused`。
- **`paper.advance` 不跑 Pine 信号脚本。** 它不评估策略，只推进市场与订单同步；谁决定下单由 agent 或外部 runner 负责。否则“手动逐帧”会变成“自动策略 + 手动”，两种语义混在一个动作里。
- **宿主侧保护单按帧收盘触发**（`observePrice` 用的是 mark），不是 bar 内 high/low；要 bar 内触发就用交易所侧 `stopPrice`（止损限价）。这条与 live 的保护单语义一致，不是回放引入的。

### 6.8 账户 vs session 配置：谁说了算

`paper.create` 把 `balance / leverage / marginMode / positionMode` 写进账户，但 `account.update` / 账户路由之后还能改它们（甚至改 `mode` / `executorId`）；而 runtime 的 `placeOrder` 会先从账户/策略解析 `intent.leverage`（[`runtime.ts:1496-1503`](../../../packages/dsh-invest/src/host/trading/runtime.ts)），`startingEquityFor` 又读 `account.balance`（[`:687-693`](../../../packages/dsh-invest/src/host/trading/runtime.ts)）。不把规则写死，就会出现“交易所按旧杠杆算保证金、runtime 按新杠杆下单”的两个答案。

**规则（v1）：session 的冻结配置是钱包/杠杆/保证金模式的唯一真相；账户是它的投影。**

- `paper.create` / `paper.connect` / `paper.reset` 把账户对齐到 session 配置（§8.3）；
- `place` 入口检查：`account.mode === 'paper'`、`account.executorId === session.executorId`、`account.balance === session.initialCash`；usdm 还要 `account.marginMode / positionMode` 与 session 一致。不一致 → `paper-account-mismatch`（不静默按哪一个算）；spot 的 `leverage/marginMode/positionMode` 不参与，带了非默认值见 Q-18；
- `snapshot` / `paper.state` 不因不一致而抛错（账户页不能崩），但在 `warnings` 里写 `account-mismatch`，并给出“用 `paper.reset` 或 `account.update` 对齐”的提示；
- **杠杆**：`effective = intent.leverage ?? session.leverage`。空仓时接受 1..125 并把 session 的杠杆更新为 `effective`（写盘）；有持仓时 `effective` 必须等于该持仓的杠杆，否则 `paper-leverage-locked`。账户上的 `leverage` 只是投影/默认值，不单独决定保证金；
- **余额**：账户余额被改过时，`startingEquityFor` 会对**新 Run** 用新值，而 session 钱包还是旧的——所以 `place` 必须拒绝，直到 `paper.reset` 把两边对齐。旧 Run 的 `result.json` 已有 `startingEquity`，不受影响。

这是 Q-16（如果你更希望“账户赢”，那就反过来在 `place` 里把 session 重设为账户值；但不建议，因为 session 的 `state.json` 才是可复现的那一份）。

## 7 · Agent 控制面

### 7.1 动作清单

全部注册在 core 的 `registerTradingActions`（[`actions.ts:121`](../../../packages/dsh-invest/src/host/trading/actions.ts)），`side: 'host'`，无需新工具：

| 动作 | 参数 | 语义 |
|---|---|---|
| `paper.list` | `{ executorId? }` | 列出会话摘要（`sessionId/accountId/status/clock/symbols`）。 |
| `paper.catalog` | `{ executorId?, venue?, marketType?, symbol? }` | 列湖里可回放的 `(venue, marketType, kind, timeframe, symbols, firstTs, lastTs)`；agent 据此填 `paper.create` 的 `from/to/dataPolicy`。 |
| `paper.create` | `{ executorId, accountId, config }` | 建会话目录、校验配置、按 `config.dataPolicy` 检查/回填、读湖并冻结窗口、初始化本地账户/时钟/warmup、写指纹、绑定账户；状态 `created`。`executorId` 决定 spot 还是 usdm perp。 |
| `paper.connect` | `{ executorId, sessionId }` | 绑定调用方会话（`operatorSessionId`）、标记 `connected`、把初始 mark 喂给 runtime；状态 `connected`。 |
| `paper.state` | `{ executorId, sessionId, recentBars? }` | 只读状态；含 `market/account/orders/fills/clock`。 |
| `paper.advance` | `{ executorId, sessionId, frames? }` | 推进 1..N 帧（默认 1，单次上限 10000），并执行 §6.7 的编排。 |
| `paper.reset` | `{ executorId, sessionId, initialCash? }` | 回到初始值；保留窗口/标的/费率配置；若给 `initialCash` 就更新 `config.initialCash`（否则用它原来的）；重新读湖并更新指纹（显式接受当前数据）；同步 `account.balance`。 |
| `paper.close` | `{ executorId, sessionId }` | 归档；未成交单 `expired`；状态 `closed`。 |

- `paper.create` 的 `config` 形状（provider 校验，core 只透传）：

```ts
interface PaperCreateConfig {
  venue?: string;          // 默认 'binance'
  marketType?: string;     // 按执行器：spot → 'spot'，perp → 'usdm'；不匹配 → paper-market-mismatch
  symbols: readonly string[]; // 'BTC/USDT' 或 'BTCUSDT'；1..20 个，v1 要求以 USDT 结尾
  timeframe: Timeframe;
  from?: number;           // epoch ms；缺省由所有 symbol 的公共窗口推（见 §5.3）
  to?: number;             // epoch ms；缺省连接到所有 symbol 的最后一根已收盘 bar
  warmupBars?: number;     // 默认 200，上限 5000
  requireWarmup?: boolean; // 默认 false
  initialCash?: number;    // 缺省 account.balance ?? 10000
  leverage?: number;       // 缺省 account.leverage ?? 1；上限 125
  marginMode?: 'cross';    // 默认 cross
  positionMode?: 'one-way';// 默认 one-way
  fee?: { makerBps?: number; takerBps?: number; quotePrecision?: number }; // spot 10/10，perp 2/5
  slippageBps?: number;    // 默认 0
  fundingBps8h?: number;   // 默认 0
  maintenanceMarginBps?: number; // 默认 50
  maxAdvanceFrames?: number;     // 默认 10000（单次动作）
  maxFrames?: number;            // 默认 100000（整个窗口；内存护栏）
  dataPolicy?: 'require-complete' | 'backfill'; // 默认 require-complete
  waitMs?: number;               // backfill 后最多等多久（默认 0 = 不等待）
}
```

- `symbols` 接受 Binance 写法（`BTCUSDT`）或交易写法（`BTC/USDT`）；内部统一成 `symbol = 'BTCUSDT'` + `instrumentId = 'BTC/USDT'`。前者用于湖键，后者用于 `OrderIntent` / `HoldingView` / UI。
- `leverage / marginMode / positionMode / fundingBps8h / maintenanceMarginBps` 只对 perp 执行器有效；spot 执行器收到它们 → `paper-unsupported-leverage` / `paper-unsupported-margin-mode`（Q-18）。`fee` 的默认值按执行器不同：spot 10/10 bps，perp 2/5 bps。
- `dataPolicy` / `waitMs` 是**回放引擎管理湖**的入口（README：“回放引擎可以对 lake 进行管理，确保数据 backfill 完成”）：
  - `require-complete`（默认）：`ensure` 发现缺段 → `paper-data-incomplete`，返回 `missing` 区间；不偷偷下网络。
  - `backfill`：把缺段 `syncer.enqueue` 排队，返回 `paper-backfill-queued` + `jobId`/`missing`；`waitMs > 0` 时轮询 `coverage` 到齐或超时（`paper-backfill-timeout`）。`waitMs = 0` 时 agent 稍后重试 `paper.create`（先看 `paper.catalog` 的 `firstTs/lastTs`）。
- `config.initialCash` 与 `account.balance` 的关系：`paper.create` 以 config 为准写回账户（缺省用账户的），返回值里带 `account.cash`，所以只有一个真相。
- **`paper.create` 不会隐式创建账户**：账户是资金与风控的边界，仍由 `account.create` 建（`mode: 'paper'`、`executorId: 'binance-spot-paper'` 或 `'binance-futures-usdm-perp-paper'`，且不带 `connectionId`）。`paper.create` 负责校验它、读湖初始化、并把它绑定到 session。
- **会话操作者**：`paper.create` 记下调用方会话 id（`ActionRunContext.sessionId`）。`paper.advance` / `paper.reset` / `paper.close` 默认要求同一会话；创建者会话已经消失（`sessionAlive` 返回 `false`）时允许领养，与 `run.resume` 的处置一致。`paper.state` / `paper.list` 只读，不设操作者门。
- **有运行中的 Run 时不做破坏性操作**：`paper.reset` / `paper.close` 在该账户还有 `running` Run 时返回 `paper-run-active`，先 `run.stop` / `run.pause`；否则重置保证金基线会让 running Run 的 PnL 失去意义。
- **`reset` / `close` 先把 journal 的挂单收干净**：对每个非 running Run 先 `rt.syncRun(runId)`（把交易所已经成交/过期/撤掉的单写成 `order-closed`），再对仍然 open 的单 `rt.cancelOrder(runId, clientOrderId)`，最后才 `simulation.reset/close`。顺序不能反：直接 cancel 一个已经 `expired` 的单会返回 `false`、不写 journal，随后 reset 清掉本地订单，journal 里的 `resting` 就永远悬着。

### 7.2 三步流程（用户给的那条）

先 `paper.catalog` 看本地有哪些 `binance:spot` / `binance:usdm` 序列与 `firstTs/lastTs`；选 `executorId`（spot 还是 perp）与窗口。

```jsonc
// 1. 创建本地交易所实例（先有 paper 账户；账户是资金/风控边界）
{"name":"account.create","args":{
  "label":"BTC 本地回放","mode":"paper","executorId":"binance-futures-usdm-perp-paper",
  "balance":10000,"leverage":3,"marginMode":"cross","positionMode":"one-way"
}}
// → { "value": { "id":"acct_btc-paper", ... } }

{"name":"paper.create","args":{
  "executorId":"binance-futures-usdm-perp-paper","accountId":"acct_btc-paper",
  "config":{
    "symbols":["BTC/USDT"],"timeframe":"5m",
    "from":1735689600000,"to":1738368000000,
    "warmupBars":200,"initialCash":10000,"leverage":3,
    "fee":{"makerBps":2,"takerBps":5},"slippageBps":2
  }
}}
// → { "sessionId":"paper_ab12cd34ef56", "status":"created",
//     "market":[{"instrumentId":"BTC/USDT","mark":...}],   // warmup 已读好
//     "clock":{"now":...,"cursor":-1,"total":...,"atEnd":false},
//     "account":{"cash":10000,"equity":10000,...}, "warnings":[] }

// 2. 连接（绑定 agent 会话；行情/账户/时钟在 create 时已经初始化）
{"name":"paper.connect","args":{"executorId":"binance-futures-usdm-perp-paper","sessionId":"paper_ab12cd34ef56"}}
// → { "status":"connected", "market":[...], "clock":{...}, "account":{...} }

// 3. 读状态 → 下单 → 手动播放
{"name":"paper.state","args":{"executorId":"binance-futures-usdm-perp-paper","sessionId":"paper_ab12cd34ef56","recentBars":30}}
{"name":"trade.place","args":{
  "runId":"run_...","instrumentId":"BTC/USDT","side":"buy","type":"limit",
  "qty":0.01,"limitPrice":95000,"basis":"回放第 0 帧挂单","reduceOnly":false
}}
{"name":"paper.advance","args":{"executorId":"binance-futures-usdm-perp-paper","sessionId":"paper_ab12cd34ef56","frames":1}}
// → { "advanced":1, "fills":[...], "state":{...} }
```

现货回放只是换 id 与账户字段；**不要**给 spot 账户传 `leverage` / `marginMode` / `positionMode`：

```jsonc
{"name":"account.create","args":{
  "label":"BTC 现货回放","mode":"paper","executorId":"binance-spot-paper","balance":10000
}}
{"name":"paper.create","args":{
  "executorId":"binance-spot-paper","accountId":"acct_btc-spot-paper",
  "config":{
    "marketType":"spot","symbols":["BTC/USDT"],"timeframe":"5m",
    "warmupBars":200,"initialCash":10000,
    "fee":{"makerBps":10,"takerBps":10},"slippageBps":2
  }
}}
```

- 在 `paper.connect` 之后、第一次 `advance` 之前，`trade.place` 就能下；限价单会挂在 warmup 之后的第一个帧上，等 `advance` 撮合。
- `trade.place` 之前仍要有 `strategy.create` / `run.create` / `run.start`（现有的 Run 流程）；用户故事 14 的那条链不变。**“连接”不是“绕过 Run”**。
- 如果用户只想看回放不下单，`paper.create/connect/state/advance` 就够了；`trade.place` 是可选的下单步骤。

### 7.3 为什么没有 `paper.order`

用户的原话是“调用本地交易所的订单接口”。在实现上，这个接口**就是** `executor.place` → `LocalExchange.submit`；agent 侧仍然走 `trade.place`，因为：

- 订单门是风控/审批/kill switch 的唯一落点；绕过它等于让 paper 账户出现“journal 里没有的持仓”；
- 账户摘要/权益/journal 都从同一条路径来；raw 下单会让 `result.json` 与交易所状态对不上；
- 回放的价值是“和回测/实盘同一套决策路径”，raw 下单恰好破坏了这一点。

如果将来确实需要“交易所 API 的裸测试”，再加一个显式的 `paper.order`，并在名字/描述里写明“不过风控、不写 journal”；v1 不做。

### 7.4 `list_actions` 可见性

- `paper.*` 是 `side: 'host'`；`paper.catalog / state / list` 是 `headless`（`catalog` / `state` / `list` 的 `idempotency: 'pure'`），`paper.create / connect / advance / reset / close` 是 `display`（账户/持仓变了，通知页面重读）；没有页面也能跑。
- `paper.create` 的 `args` schema 只声明 `executorId/accountId/config`，`config` 是开放对象（与 `riskRuleConfig` 同一种做法）；provider 负责逐字段校验并把可读错误写进 message。
- `executor.list` 会列出 `binance-spot-paper`（`market: 'spot'`）与 `binance-futures-usdm-perp-paper`（`market: 'perp'`），`modes: ['paper']`、`credentialFields: []`；建议同时带上 `simulation: 'replay'`（当 `executor.simulation` 存在时），让 agent 一眼看出这两个执行器支持 `paper.*`。

## 8 · 核心需要的接缝

> 这一节是实现前必须先合入的**前置改动**；没有它们，provider 无法读湖、也无法被 agent 控制。

### 8.1 `ExecutorScope.lake`：行情湖只读面

现在 `ExecutorScope` 只有 `root` / `egress` / `now`（[`executors.ts:66`](../../../packages/dsh-invest/src/host/trading/executors.ts)），provider 拿不到湖。新增一个**晚绑定**的只读面：

```ts
export interface LakeReader {
  readonly root: string;
  listSeries(query: { venue?: string; symbol?: string }): Promise<readonly SeriesSummary[]>;
  readSeries(key: SeriesKey, range: RangeSpec): Promise<readonly Bar[]>;
  readInstrument(key: Pick<SeriesKey, 'venue' | 'marketType' | 'symbol'>): Promise<InstrumentFile | undefined>;
  coverage(key: SeriesKey): Promise<SeriesCoverage | undefined>;
  /**
   * 回放前置：这段区间是否已在本地。缺段用 `backfill: true` 时调 `syncer.enqueue`
   * 排队（不阻塞），返回 jobId 与缺失段；由 agent 稍后重试 create / catalog 看覆盖。
   */
  ensure(key: SeriesKey, range: { from: number; to: number }, options?: { backfill?: boolean }): Promise<{
    readonly complete: boolean;
    readonly missing: readonly { readonly from: number; readonly to: number }[];
    readonly jobId?: number;
  }>;
}

export interface ExecutorScope {
  readonly root: string;
  readonly egress: (connectionId?: string) => Promise<EgressFetch>;
  readonly now: () => number;
  /**
   * 湖只读面。湖运行时在 webServer 注入回调里才建好；未就绪时返回 undefined。
   * 调用方（两个 paper 执行器）必须在真正读的时候调用，不能在建 executor 时定死。
   */
  readonly lake?: () => LakeReader | undefined;
}
```

- core 在 `executorsForRoot` 里传 `lake: () => lakeReader`；`lakeReader` 由 `lakeRuntime.deps()` 包出来（`readSeries` 用 `deps.root` + `deps.cache`；`readInstrument` 用 `deps.root`；`listSeries` 用 `deps.listSeries`；`coverage` 用 `coverageOf`；`ensure` 用 `coverageOf` + `deps.syncer.enqueue`）。
- `ensure` 是**回放引擎管理湖**的那个接缝（`e2e/autotrading/README.md`：“回放引擎可以对 lake 进行管理，确保数据 backfill 完成”）：`paper.create` 先用它检查窗口，缺段按 `dataPolicy` 报错或排队；`paper.catalog` 把 `firstTs/lastTs` 显示给 agent，让它知道本地有什么。
- 晚绑定与 `egress` 同一条纪律：湖运行时没起来时报 `paper-lake-unavailable`，不静默换数据源。
- 不新开 `ctx.provide('investLakeRead')`：v1 的消费者只有这个执行器；等第二个插件需要时再抽服务面，避免提前造一张没人用的表。
- 核心的公开类型面要补：`LakeReader`、`SeriesKey`、`SeriesSummary`、`SeriesCoverage`、`RangeSpec`、`SimulationControl`、`ReplaySessionView`、`ReplaySessionSummary`、`PaperOrderView`（`src/index.ts` 的 `export type` 区）。provider 只用 `import type`，产物里不出现核心。

### 8.2 `TradingExecutor.simulation`

见 §6.2。这是**可选**字段；core 的所有现有代码路径在它缺席时行为不变。

### 8.3 `paper.*` 动作

在 `registerTradingActions` 里新增 §7.1 的 7 个动作，全部通过 `rt.executors.list()` / `executors.get(executorId)` 找 `simulation`；不出现任何 Binance 字段。

- `paper.create` 需要写账户的 `balance`（**仅 `executor.market === 'perp'`** 还有 `leverage / marginMode / positionMode`）：用 `rt.updateAccount(accountId, patch)`；如果已经相等则跳过写。spot 不写杠杆/保证金/持仓模式。**顺序**：先找执行器并确认 `simulation` 存在（没有就 `not-implemented`，不写账户），再校验并 `updateAccount`（幂等），最后 `simulation.create`（读湖）。create 失败时账户只是换了初始值、没有 session，可直接重试；反过来先 create 再写账户，写失败会留下一个账户不一致的 session。
- `paper.advance` 需要 `rt.syncRun` / `rt.observePrice`；这两个都是现有运行时方法。
- 账户归属校验：`paper.create` 要求 `account.mode === 'paper' && account.executorId === executorId`；`paper.connect` 再确认一次（账户可能被改过）。
- Run 的归属：`paper.advance` 只碰 `execution.accountId === session.accountId` 的 Run（任何状态，只要它有挂单/挂单历史），不碰别的账户/回测 Run。同步是**任何状态的 Run**，不是只有 running（见 §6.7 第 2 步）。

### 8.4 `venueForRun` 跳过回放 Run

`venueForRun` 现在按“执行器声明的 venue > Run 的 provenance > 设置里的源”解析（[`index.ts:1871`](../../../packages/dsh-invest/src/index.ts) 的 `venueForRun`）。回放 Run 必须**完全不订阅实时行情**，否则 `sourceId: 'binance'` 会把真实价格喂进 `observePrice`。改动：

```ts
const executorId = await runtime?.accountExecutor(accountId).catch(() => undefined);
if (executorId !== undefined) {
  // simulation 是执行器实例上的能力，不是工厂上的；查工厂查不到它。
  if (runtime?.executors.get(executorId)?.simulation !== undefined) return undefined;
  const declared = tradingExecutors.factories().find((factory) => factory.id === executorId)?.venue;
  if (declared !== undefined) return declared;
}
```

这是 v1 里唯一一处 core 需要“认识 simulation 能力”的地方；它不认识交易所，只认识“这个执行器自己推进时钟”。

### 8.5 账户级价格观察（**P0，否则回放会碰别人的账户**）

现在 `PriceObservation` 只有 `{ instrumentId, price, at }`（[`trigger.ts:29-33`](../../../packages/dsh-invest/src/shared/trading/trigger.ts)），`marks` / `protectivePrevious` 都是**按 instrument 的全局表**（[`runtime.ts:503`](../../../packages/dsh-invest/src/host/trading/runtime.ts)、`:508`）；`observePrice` 会：

- 覆盖全局 mark（`:1752`）；
- **不按账户过滤**地评估该 instrument 上所有 armed 保护单（`:1758-1766`），必要时下一张市价单；
- `refreshResult` 所有 running Run（`:1813-1818`）。

如果 `paper.advance` 直接调它，一条回放 mark 可能停掉同一工作区里**另一个 live/testnet 账户**的保护单，并把它的 mark 改掉。这不是可接受的“模拟”。修法：

```ts
export interface PriceObservation {
  readonly instrumentId: string;
  readonly price: number;
  readonly at: number;
  /** 只喂给这个账户的 mark/保护单/触发器；缺省是全局（现有行情推送行为不变）。 */
  readonly accountId?: string;
}
```

- `marks` / `protectivePrevious` 的键改成 `(accountId ?? '', instrumentId)`；
- `observePrice` 有 `accountId` 时：只评估该账户 Run 的保护单/触发器，只 `refreshResult` 该账户的 Run；没有时保持现状；
- `snapshotOf(account)` / `riskSnapshot` / `refreshResult` 取 mark 时先取 `(account.id, instrument)`，没有才回落全局；
- `paper.connect` / `paper.advance` 的 `observePrice` 必须带 `accountId`。

这是 v1 的**第 5 个 core 接缝**；不做的话，回放只能在一个“没有别的账户/没有 live Run”的工作区里跑，否则就是错的。它不认识交易所，只认识“价格观察可以按账户分”。

### 8.6 按账户的模拟时钟（**P0，否则“回放决策”不可复现**）

交易所自己的时间已经是模拟的，但**runtime 的时间还是墙钟**：

| 位置 | 现状 |
|---|---|
| 订单门风控 `at` | `now()`（[`order-gate.ts:115`](../../../packages/dsh-invest/src/host/trading/order-gate.ts)） |
| 风控“当日”窗口 | `new Date(now())` + journal 顶层 `at`（[`runtime.ts:798-817`](../../../packages/dsh-invest/src/host/trading/runtime.ts)） |
| journal 顶层 `at` | `RunJournal.append` 写 `now()`（[`journal.ts:207`](../../../packages/dsh-invest/src/host/trading/journal.ts)） |
| 挂单成交 journal `at` | `syncRecord` 写 `now()`（[`runtime.ts:947-961`](../../../packages/dsh-invest/src/host/trading/runtime.ts)） |
| `result.json` `asOf` / `position.csv` `at` | `now()`（[`runtime.ts:727-731`](../../../packages/dsh-invest/src/host/trading/runtime.ts)） |

后果不是“日志时间不好看”，而是**决策不可复现**：一个模拟 30 天的回放在一个墙钟小时里跑完，`maxDailyOrders` / `maxDailyNotional` / 日亏损上限全部算成同一天，超过 20 单后 `trade.place` 会被拒；换个时间跑，拒单点又不同。

**修法**：给 `SimulationControl` 加一个同步的 `now(accountId)`，runtime 用 `clockFor(accountId)` 收敛：

```ts
export interface SimulationControl {
  ...
  /** 这个账户当前的模拟时间；不是 simulation 账户时 undefined。 */
  now(accountId: string): number | undefined;
}

// runtime
const clockFor = (accountId?: string): number => {
  if (accountId === undefined) return now();
  const account = accountById.get(accountId); // runtime 在每次读账户时维护的只读缓存
  return account === undefined
    ? now()
    : (executors.get(account.executorId)?.simulation?.now(accountId) ?? now());
};
```

- `createOrderGate({ now: () => clockFor(account.id) })`；
- `journalOf(run)` 的 `now` 用 `() => clockFor(accountIdOf(run))`；
- `syncRecord` 的 `fill.at` 用 `status.filledAt ?? clockFor(account.id)`（给 `OrderStatusView` 加可选 `filledAt`）；
- `refreshResult` / `accountStats` / `position.csv` / `result.json` 的 `asOf` 用 `clockFor(account.id)`；
- `startRun` / `pauseRun` / `stopRun` 的 `startedAt` / `stoppedAt` 也按账户时钟（live 账户回落墙钟）；
- `run.createdAt` 仍是墙钟（它在 session 之前创建），不影响 replay 的“现在”。

`accountById` 是 runtime 在 `startRun` / `placeOrder` / `snapshotOf` 读账户时顺手维护的 `Map<id, TradingAccount>`；恢复期第一次读账户前回落墙钟。该缓存只影响时间戳，不参与风控金额。

> 若不做这一条：回放的**交易所状态**仍可逐字节复现，但**风控判决/成交时间戳**不可；必须用一条 replay 专用风控规则（把 `maxDailyOrders` / `maxDailyNotional` / `maxDailyLoss` 调高或置为极大值）并在文档里写明。这是 Q-13。

### 8.7 湖的作用域与无 `webServer` 部署

- 湖按 2026-10-26 的决定是**机器一份**（`~/.dsh/invest/lake`；工作区里存在 `.dsh/invest/lake` 时优先，[`paths.ts:39-46`](../../../packages/dsh-invest/src/host/lake/paths.ts)）。`createLakeRuntime` 的 `workspace` 取 `DSH_INVEST_WORKSPACE ?? process.cwd()`（[`index.ts:2220-2221`](../../../packages/dsh-invest/src/index.ts)），**不是会话的工作区**。所以 `ExecutorScope.root`（工作区 A）与湖根（机器/进程 cwd）可能不同——这是湖的现有语义，不是 paper 引入的。
- `LakeReader.root` 要能被 agent 看见：`paper.catalog` / `paper.state` 带 `lakeRoot`（见 §6.2 的 `ReplaySessionView` 增补）。
- 湖运行时目前建在 `ctx.inject(['webServer'])` 回调里（[`index.ts:2218-2228`](../../../packages/dsh-invest/src/index.ts)）；**没有 `webServer` 的部署没有湖运行时**，`paper.create` 会 `paper-lake-unavailable`。v1 假定宿主是 Web/Desktop（有 `webServer`）；若要支持 headless，P0 要把湖运行时的创建移出这个回调，并改 `scripts/verify.mjs` 与相关测试对 disposer 顺序的断言。这是 Q-14。
- 不按 `ExecutorScope.root` 各建一个湖：湖是单写者 + 全局 SQLite；按工作区建会立刻违反单写者。要做“每工作区一个湖”是湖的设计变更，不是 paper 的。

### 8.8 止损限价的表示

`RestingOrder` 没有 `stopPrice`，`OrderStatusView.status` 没有 `triggered`，`venueOrderViewOf` 把外部挂单强行标成 `'venue'` 并丢掉其余字段（[`runtime.ts:898-926`](../../../packages/dsh-invest/src/host/trading/runtime.ts)）。所以如果只改 executor，止损单在 `trade.open_orders` / 账户页上会**看起来像普通限价单**，agent 也分不清“已挂/已触发”。

v1 的取舍（**推荐**，向后兼容）：

- `RestingOrder` 加可选 `stopPrice?: number`、`triggeredAt?: number`；`OpenOrderView` 加同名可选字段；
- `restingOrderOf` 保留这两个字段（不再丢掉）；`viewOfRecord` / `venueOrderViewOf` 透传；
- `OrderStatusView` 加可选 `filledAt?: number`（给 §8.6 的成交时间用）；
- `paper.state` 的 `PaperOrderView` 仍然是最完整的一份（含 `status: 'triggered'`）；runtime 的挂单表至少能显示“这是一张止损单/已触发”。

若不想动共享类型：v1 可以只把止损信息放在 `paper.state`，并在 `trade.place` 的返回/`paper.state.warnings` 里提示“止损触发状态看 paper.state”。这是 Q-17。

### 8.9 兼容性

- 旧插件不受影响：`simulation` 可选、`LakeReader` 只加在 `ExecutorScope`（可选）、`venueForRun` 只在 `simulation` 存在时改道。
- `TradingAccount` / `RunExecution` / `OrderIntent` 的形状**不改**；`RestingOrder` / `OpenOrderView` / `OrderStatusView` 只加**可选**字段（§8.8），旧的读写路径不变。
- 市价挂单限制用 PD-04 的“立即成交”绕过。
- `paper.json` 仍是 core paper 的文件；plugin paper 用 `paper/sessions/**`，两者不共享路径。

## 9 · 数据布局与确定性

### 9.1 目录

```
<workspace>/.dsh-invest/
  accounts.json                    # 账户（含 executorId: 'binance-spot-paper' 或 'binance-futures-usdm-perp-paper'）
  strategies/<slug>/runs/<run>/    # Run / journal / result.json（现有）
  paper/sessions/<sessionId>/
    config.json
    state.json
    events.jsonl
```

**不要**和湖的 `<workspace>/.dsh/invest/lake` 混：湖是 `.dsh/invest/lake`（无连字符、`invest` 在 `.dsh` 下），交易运行时是 `.dsh-invest`（有连字符）。这是两个不同的根，设计里必须写死。

### 9.2 `state.json` 形状（摘要）

```jsonc
{
  "schemaVersion": 1,
  "sessionId": "paper_ab12cd34ef56",
  "accountId": "acct_btc-paper",
  "executorId": "binance-futures-usdm-perp-paper",
  "status": "connected",
  "config": { /* 冻结的 PaperCreateConfig */ },
  "resolved": { "from": 1735689600000, "to": 1738368000000, "frames": 8000, "warmup": 200 },
  "dataFingerprint": "sha256:...",
  "clock": { "cursor": 0, "now": 1735689900000, "atEnd": false },
  "account": {
    "wallet": 10000, "realizedPnl": 0, "fees": 0, "funding": 0,
    "liquidated": false,
    "positions": { "BTC/USDT": { "qty": 0.01, "entryPrice": 95000 } },
    "seq": 3
  },
  "orders": [ /* 本地订单，含 fills / stopPrice / triggered / reason */ ],
  "fills": [ /* 最近 N 笔，OrderFill 形状 */ ],
  "warnings": []
}
```

- `state.json` 不存 bars（太大）；恢复时按 `config + resolved + fingerprint` 重读湖并重算指纹。
- `fills` 在状态里只留最近 500 笔；完整流水在 `events.jsonl` 与 Run journal 里。
- `orders` 保留整个会话的订单（含已成交/已撤），否则 `orderStatus` 查不到；上限 10,000，超过时把最老的**终态**订单折进 `events.jsonl` 并移出状态（v1 可不做，先只设上限并拒绝新订单）。

### 9.3 确定性规则

| 项 | 规则 |
|---|---|
| 时间 | 交易所状态（`state.json` / `OrderFill.at` / `PaperOrderView.createdAt`）全部用 `clock.now` / `frame.eventTime + tf`；墙钟只进 `events.loggedAt`。 |
| Run 的元数据 | 若做 §8.6：`result.json` / `position.csv` 的 `asOf` / `at` 用 `clockFor(account)`（模拟时间）；不做则仍是墙钟（Q-11 / Q-13 的备选）。 |
| 挂单成交的 journal `at` | 若做 §8.6：`syncRecord` 用 `status.filledAt ?? clockFor(account.id)`（`OrderStatusView.filledAt` 是 §8.8 新增的可选字段）；不做则 `now()` 墙钟。 |
| 顺序 | 帧按 `eventTime` 升序；同帧订单按 `seq` 升序；symbol 按配置顺序。 |
| 取整 | 价格 `roundTo(tick)`、数量 `floorTo(step)`、金额 `roundTo(1e-8)`；所有路径共用同一组函数。 |
| id | `venueOrderId = 'paper-' + seq`；`fillId = clientOrderId + ':' + fillSeq`；不引入随机数。 |
| 浮点 | 每步状态更新后 round 到 8 位；不在中间步骤留无限精度尾差。 |
| 数据 | `create` 冻结窗口 + 指纹；恢复/`reset` 不一致就拒绝/接受（显式）。 |
| 测试 | 同一配置/同一订单序列跑两遍，`state.json` 除 `sessionId`/`loggedAt` 外逐字节相同。 |

**已知崩溃窗口（刻意接受）**：`place` / `advance` 先写交易所的 `state.json`，订单门/`syncRun` 随后写 journal。若进程恰好在两者之间崩溃，交易所已有一笔成交、journal 没有。v1 以交易所状态为账户事实（PD-09）：`paper.state` 会显示这笔成交，Run 的 `result.json` 可能少一笔；`paper.reset` 是唯一干净的恢复方式。这与 live 的“先写日志再发单”不是同一类要求 —— paper 是模拟，不承诺跨进程 exactly-once；若将来要 journal 也做权威，需要订单门给执行器一个“先落 journal 再返回”的回调，v1 不做。

### 9.4 日志与自动化任务

`e2e/autotrading/README.md` 的约定是：**引擎自动写 run 里的日志文件，自动化任务监听这些文件，把数据和指标推给 agent，agent 再往引擎里发布交易动作。** 本设计不新增推送通道，日志就是接口：

| 文件 | 谁写 | 内容 |
|---|---|---|
| `strategies/<slug>/runs/<run>/transactions.csv` | runtime（订单门/`syncRun`） | intent / fill / order-accepted / order-closed / unknown |
| `strategies/<slug>/runs/<run>/audit.csv` | runtime | 风控/审批/拒绝/对账 |
| `strategies/<slug>/runs/<run>/events.csv` | runtime | 信号/准入门 |
| `strategies/<slug>/runs/<run>/result.json` | runtime | 权益/PnL/fees/orders/trades（`refreshResult`） |
| `strategies/<slug>/runs/<run>/position.csv` | runtime | 持仓历史采样 |
| `paper/sessions/<sessionId>/events.jsonl` | 本地交易所 | advance / order / fill / cancel / triggers / liquidation / reset（含模拟 `at`） |
| `paper/sessions/<sessionId>/state.json` | 本地交易所 | 当前账户/时钟/订单/指纹 |

- **自动化任务读 Run journal / result 就够了**：agent 下单和 `paper.advance` 都会写进去；交易所的 `events.jsonl` 是更细的补充（例如“这一帧触发了止损”）。
- **引擎不按墙钟自动推进**：`paper.advance` 只能由 agent/自动化任务调用；这是“回放”与“实时”的分界。
- **回放引擎管理湖**：`paper.catalog` 给出本地 `firstTs/lastTs`，`paper.create` 的 `dataPolicy: 'backfill'` 通过 `LakeReader.ensure` 排队回填；不另造回放队列。
- **图表**：`strategies/<slug>/chart.json` / `runs/<slug>/chart.json` 是既有图表面，本引擎不写它；需要看图就读 `result.json` / `position.csv` 的现有视图。统一的“本地回放数据管理界面”属于湖控制面（`/lake/*`），不在本 executor 的范围。

## 10 · 失败模式

| 故障 | 表现 | 恢复 |
|---|---|---|
| 湖运行时未就绪 | `paper-lake-unavailable` | 等 `/dsh-invest/lake/status` 可用后重试 `paper.create` |
| 湖没有该序列 | `paper-no-series` + 可用 series 列表 | 先下载/订阅该序列，或改 config |
| 缺 `instrument.json` | `paper-instrument-missing` | 触发一次名录同步，或 `allowMissingFilters`（v1 不提供） |
| 窗口超过护栏 | `paper-window-too-large` | 缩小 `from/to` 或换更大 `tf` |
| 窗口为空 | `paper-empty-window` | 放宽 `from/to` 或先把该序列下到本地 |
| 本地缺段 | `paper-data-incomplete`（`missing`） | 用 `dataPolicy: 'backfill'` 排队，或先手动 backfill；不要偷偷走网络 |
| 回填排队/等待超时 | `paper-backfill-queued` / `paper-backfill-timeout` | 看 `paper.catalog.firstTs/lastTs`，稍后重试 `paper.create` |
| 恢复时数据变了 | `paper-data-changed` | `paper.reset`（显式接受新数据）或换一份湖 |
| `state.json` 损坏 | `paper-state-corrupt` | `paper.reset`；不猜 |
| 写盘失败（磁盘满） | 动作抛错，内存不变 | 释放空间后重试；不静默丢状态 |
| `created` 时下单 | `paper-not-connected` | 先 `paper.connect` |
| 帧到尾 | `advance` 返回 `advanced:0, atEnd:true`；挂单在最后一帧后 `expired` | `paper.reset` 或新 session |
| 保证金不足 | `paper-insufficient-margin` | 减仓/降杠杆/入金（`reset`） |
| 现货现金/持仓不足 | `paper-insufficient-cash` / `paper-insufficient-position` | 减小数量或先卖出；现货不能做空 |
| 强平 | `account.liquidated=true`；后续订单 `paper-liquidated` | `paper.reset` |
| 账户已被别的 session 绑定 | `paper-account-bound` | 先 `paper.close` 旧 session |
| 账户被删 / 找不到 | `paper-account-missing` | 重建账户；旧 session 留在磁盘上供审计 |
| `reset` / `close` 时账户还有 running Run | `paper-run-active` | 先 `run.stop` / `run.pause` |
| Run 带了实时 `sourceId` | `venueForRun` 因 `simulation` 返回 undefined，不订阅 | 无需处理；这是设计行为 |

## 11 · 测试

### 11.1 provider 单测（不碰湖、不碰网络）

- `tests/paper/clock.spec.ts`：`cursor=-1` 初始、`advance(0)`、`advance(1)`、`advance(n)` 截断、`atEnd`、warmup 边界、多 symbol 缺帧、recentBars 不含未来。
- `tests/paper/matching.spec.ts`：市价买卖 ± 滑点、穿越限价、挂单买/卖的价格改善、止损触发保守规则、reduceOnly、同帧多单 `seq` 顺序、末尾过期。
- `tests/paper/account-spot.spec.ts`：买入/卖出、`quoteCash`、加权均价、卖出超仓、`paper-insufficient-cash`、无杠杆/保证金/强平、`equity`、reduce-only 买拒绝。
- `tests/paper/account-perp.spec.ts`：开/加/减/平/翻仓、手续费、realized/unrealized、equity、available、强平、liquidationPrice、funding。
- `tests/paper/filters.spec.ts`：tick/step/minQty/minNotional、买不起手续费、精度取整、`paper-order-too-small`；spot 与 perp 的 `instrument.json` 过滤器都用同一套。
- `tests/paper/exchange.spec.ts`：spot / usdm 两种 `marketType` 的 create/connect/state/place/cancel/advance/reset/close；`catalog` 分组；重复 `clientOrderId`；`orderStatus` 累计值；状态损坏/指纹不一致；`dataPolicy` 缺段/回填。
- `tests/paper/executor.spec.ts`：两个执行器的 `TradingExecutor` 契约（mode/orderTypes/market/snapshot 带 equity/openOrders/cancel/probe/funding）；spot 的 `funding` 抛 `funding-unsupported`；`place` 市价返回 fill、挂单返回 `RestingOrder`；重复提交幂等。
- `tests/paper/store.spec.ts`：原子写、copy-on-write、恢复、session 扫描、账户绑定冲突。

### 11.2 core 测试

- `tests/host/trading/paper-actions.spec.ts`：用假 simulation executor 测 `paper.catalog/create/connect/state/advance/reset/close/list`；缺 `simulation` → `not-implemented`；账户模式/执行器不匹配；`paper.advance` 的编排顺序（advance → **任何状态的挂单 syncRun** → 带 `accountId` 的 observePrice → state）；`venueForRun` 对 simulation 返回 undefined。
- `tests/host/trading/account-observation.spec.ts`：同一 instrument 上两个账户（一个 simulation、一个 live），回放 mark 不改 live 的 mark、不触发 live 的保护单；`clockFor` 对 simulation 账户返回模拟时间、对 live 回落墙钟。
- `tests/host/trading/restart-replay.spec.ts`：`recover()` 把 Run 变 `interrupted` 后，`paper.advance` 仍把交易所侧的成交/过期写进 journal；`trade.place` 在 `run.resume` 之前仍拒绝。
- `tests/host/lake/read-service.spec.ts`：`LakeReader` 从临时湖读出 `readSeries/readInstrument/coverage/listSeries`；热缓存/part/tail 三条路径。
- `tests/host/trading/executors.spec.ts`：`simulation` 可选、旧执行器不受影响。

### 11.3 e2e（脚本化模型）

`e2e/trading/19-paper-replay.spec.ts` 覆盖两条：

**A. usdm 永续**：

1. `account.create`（`executorId: 'binance-futures-usdm-perp-paper'`，balance/leverage）
2. `paper.create` + `paper.connect`（`dataPolicy: 'require-complete'`，本地 fixture 已覆盖）
3. `strategy.create` + `run.create` + `run.start`
4. `trade.place` 限价（远离 mark，确保挂单）
5. `paper.advance` 到穿越帧
6. 断言：`paper.state.orders` 有成交、`trade.history` / journal 有同一笔 `fill`、`result.json` 的 `fees` > 0、`equity` 与成交价一致、保证金/强平价存在。

**B. spot**：

1. `account.create`（`executorId: 'binance-spot-paper'`，balance；**不传** leverage/margin）
2. `paper.create` + `paper.connect`（`marketType: 'spot'`）
3. 同样的 strategy/run/`trade.place` / `paper.advance`
4. 断言：买入后 `quoteCash` 减少、base 持仓增加；再卖出一部分后 `quoteCash` 增加；卖出超过持仓 → `paper-insufficient-position`；`HoldingView` 没有 `leverage/liquidationPrice`。

### 11.4 确定性

同一份 fixture 湖 + 同一串动作跑两遍，比较 `state.json`（去掉 `sessionId` 与 `events.loggedAt`）逐字节相同；这是本设计的**最低**验收门。

做了 §8.6 之后再加一条：同一串动作 + 同一模拟时钟，两遍的 `journal`（去掉纯墙钟字段）与 `result.json` 也相同；风控判决（`maxDailyOrders` 的日切）按模拟日算，不随“你什么时候跑”变化。没做 §8.6 时这一条只能测 `state.json`，并在设计/README 里写明“风控日切是墙钟”。

## 12 · 实施顺序

| 阶段 | 内容 | 验收 |
|---|---|---|
| **P0** | core：`ExecutorScope.lake` + `LakeReader`（含 `ensure`）；`TradingExecutor.simulation` 类型；`paper.*` 动作骨架；`venueForRun` 跳过 simulation；**账户级 `observePrice`**；**按账户的 `clockFor`**；`RestingOrder`/`OpenOrderView`/`OrderStatusView` 的可选止损/成交时间字段 | 现有测试全绿；假 executor 能跑通 `paper.*`；`LakeReader`、账户级观察、`clockFor` 单测；旧执行器不受影响 |
| **P0.5** | provider：`binance-spot-lake.ts` 湖驱动（`marketTypes: ['spot']`、`/api/v3/klines` + `exchangeInfo`、filters），注册进 `lakeDrivers`；`paper.catalog` 能看到 `binance:spot` | 用 fixture 测 spot 驱动解析；`binance-spot-paper` 能读到 spot 序列 |
| **P1** | provider 纯函数层：`filters` / `fees` / `matching` / `account`（spot + usdm）/ `clock` | 单测覆盖 §11.1 的纯函数；不动 IO |
| **P2** | `LocalExchange` 状态机 + `store`（config/state/events、原子写、指纹、session 扫描）+ `ensure` 接线 | create/connect/place/advance/cancel/reset/close 单测；确定性测试；缺段/回填测试 |
| **P3** | 两个 executor 适配器（`binance-spot-paper` / `binance-futures-usdm-perp-paper`）+ `SimulationControl` + 注册进 `index.ts` | `TradingExecutor` 契约测试；`executor.list` 能看到两个；账户页 summary 正确 |
| **P4** | 动作编排接 runtime（syncRun/observePrice/clockFor）+ e2e + 文档 | e2e 绿；`paper.advance` 后 journal/result 与交易所状态一致 |

每一步只跑本包/本层测试，不跑全量（AGENTS.md 的测试纪律）。

## 13 · 我代拍的与待你裁决

| # | 决定 / 问题 | 我的建议 | 备选 |
|---|---|---|---|
| **Q-01** | v1 做 `binance-spot-paper` + `binance-futures-usdm-perp-paper` 两个？ | **是**（用户明确要求）。代价是 provider 要补 `binance-spot-lake.ts` 湖驱动；没有 spot 驱动时 spot 执行器只能 `paper-no-series`。 | 只做 perp（少一个驱动，但不满足用户的两个执行器要求） |
| **Q-02** | 市价单立即按当前 mark 成交（PD-04），还是改成“挂到下一帧开盘”并扩 `RestingOrder.type`？ | **立即成交**。不改共享类型，符合现有契约；代价是零延迟的理想化。 | 扩 `RestingOrder` 允许 `type: 'market'`，下一帧 open 成交；更真实，但动 core 契约 |
| **Q-03** | 撮合要全成/不成，还是按 bar volume 做部分成交？ | **v1 全成/不成**；部分成交留 `fillModel` 扩展点。 | 现在就做 `volume * participationRate`；需要定义同帧多单的分配，复杂度高 |
| **Q-04** | 指标预热放哪？ | **交易所只预热 bar**，指标由策略/Pine 引擎算（PD-06）。 | 交易所内置 SMA/EMA/ATR —— 会出现第二份指标实现，不建议 |
| **Q-05** | 要不要 `paper.order` 裸下单？ | **不要**。唯一入口 `trade.place`（PD-07）。 | 加 raw 入口；会让 journal/账户分叉，必须显式标注“不过风控” |
| **Q-06** | session 状态落盘还是只放内存？ | **落盘**（`paper/sessions/**`），可恢复、可审计。 | 只放内存；简单，但宿主重启后回放丢失 |
| **Q-07** | 资金费率 | **v1 只做固定 `fundingBps8h`（默认 0）**，并标 `funding-approximated`。 | 从湖外再拉 funding 序列；湖的 `DATA_KINDS` 目前没有 |
| **Q-08** | 是否接受 core 的前置改动（§8.1–8.6）？ | **必须**；否则 provider 读不到湖、agent 控制不了帧，回放还会误触别的账户的保护单；§8.6 是决策可复现的前提。 | 让 provider 自己读湖文件/自己开 HTTP 口；会破坏微内核与单写者纪律。**不接受 §8.5 就必须限定“回放工作区不能有 live/testnet 账户”；不接受 §8.6 就接受 Q-13 的备选** |
| **Q-09** | 止损限价 v1 做不做？ | **做**，但用保守规则（触发帧不成交，下一帧起按限价撮合）。 | v1 直接 `paper-unsupported-stop`；更简单，但策略用不了止损 |
| **Q-10** | 强平做不做？ | **做简化版**（每帧收盘检查 `equity <= maintenance`，按 mark 全平）。 | 不做；永续没有强平会给出错误的确定感 |
| **Q-11** | Run 的 `result.json` / `position.csv` 时间戳要不要跟着模拟时钟？ | **跟**（§8.6）：给 runtime 一个按账户的 `clockFor`，订单门/journal/result/日切都用模拟时间。否则 30 天回放会塌成一个风控日，`maxDailyOrders` 会错误拒单。 | **不跟**：只保证交易所 `state.json` 可复现；必须用 replay 专用风控规则把日上限调高，并接受 `result.json` 横轴是墙钟。这是 Q-13 的备选 |
| **Q-12** | 默认手续费率？ | **maker 2 bps / taker 5 bps**（Binance USDT-M 常见档位），可在 config 覆盖；不默认 0，否则回放会高估收益。 | 默认 0（与 core paper 一致）；更干净，但“手续费”这件事就被藏起来了 |
| **Q-13** | 墙钟 vs 模拟时钟：接受 §8.6 的按账户时钟吗？ | **接受**。它是“回放决策可复现”的前提；不改的话日上限/日亏损会在墙钟日切上出错。 | 不改 runtime 时钟：交易所状态可复现，风控判决不可；增加一条 replay 专用风控规则 + 文档警告 |
| **Q-14** | 湖的作用域 / 无 `webServer` 部署（§8.7） | **v1 假定 Web/Desktop**（有 `webServer`、湖运行时已启动），湖是机器一份；`paper.state` 回报 `lakeRoot`。 | 把湖运行时移出 `webServer` 回调、支持 headless；要改 `verify.mjs`/测试的 disposer 顺序，且不解决“多工作区一个湖”的语义 |
| **Q-15** | replay 要不要成为一等的执行模式（而不是 `mode:'paper'` + executorId）？ | **v1 不加**。账户的 `executorId` 足够区分；`RunExecution.kind` 不动。 | 加 `replay` 模式/字段，UI 与 Run 列表分开显示；要改 `ExecutionMode`、路由、界面与 e2e，范围大 |
| **Q-16** | 账户 vs session 配置谁赢？ | **session 赢**（§6.8）：账户是投影，不一致时 `place` 拒绝、`paper.state` 警告，`paper.reset` 对齐。 | **账户赢**：`place` 时把 session 重设为账户值；更符合“账户是唯一入口”的直觉，但 `state.json` 的可复现性会被外部编辑破坏 |
| **Q-17** | 止损信息要不要进 runtime 的挂单类型？ | **进**（§8.8）：`RestingOrder` / `OpenOrderView` 加可选 `stopPrice` / `triggeredAt`，`OrderStatusView` 加可选 `filledAt`；向后兼容。 | 只放在 `paper.state`；`trade.open_orders`/账户页看不到“这是止损/已触发”，agent 得另读 `paper.state` |
| **Q-18** | spot 账户上带了 `leverage/marginMode/positionMode` 怎么办？ | **`paper.create` 拒绝**（`paper-unsupported-leverage`），让 agent 知道 spot 是 1x；不静默四舍五入成 1x。 | 忽略并写 `leverage-ignored` 警告；更宽容，但用户以为自己设的杠杆生效了 |
| **Q-19** | 回放前缺数据：报错还是排队回填？ | **默认 `require-complete`**（报 `paper-data-incomplete`，不偷偷出网）；需要时 `dataPolicy: 'backfill'` + `waitMs`。 | 默认自动回填并等待；更省事，但一次动作可能阻塞很久，且会把“本地数据”变成隐式网络操作 |
| **Q-20** | 这两个执行器只做“回放”，还是也要“实时跟随湖”？ | **v1 只做回放**（冻结窗口、手动 `advance`）。实时跟随是另一种执行方式，需要 `follow` 模式 + 自动推进策略。 | 现在就做 `follow`：湖 tail 追加时自动推进（但“agent 手动播放”的语义会变，且自动化任务/时钟要重新设计） |

## 14 · 证据索引

| 事实 | 位置 |
|---|---|
| 现有 paper 无行情/无时钟/立即成交 | [`packages/dsh-invest/src/host/trading/paper.ts:2`](../../../packages/dsh-invest/src/host/trading/paper.ts)、`:132-143` |
| 现有 paper 没有挂单 | 同文件 `:172` |
| core paper 是 runtime 硬编码注册 | [`packages/dsh-invest/src/host/trading/runtime.ts:492-500`](../../../packages/dsh-invest/src/host/trading/runtime.ts) |
| `TradingExecutor` / `ExecutorScope` / `ExecutorFactory` | [`packages/dsh-invest/src/host/trading/executors.ts:15`](../../../packages/dsh-invest/src/host/trading/executors.ts)、`:66`、`:79` |
| `snapshot` 优先于 core paper | [`runtime.ts:785`](../../../packages/dsh-invest/src/host/trading/runtime.ts) |
| paper 的起始权益取 `account.balance` | [`runtime.ts:687-689`](../../../packages/dsh-invest/src/host/trading/runtime.ts) |
| paper 跳过 reconcile | [`runtime.ts:1377`](../../../packages/dsh-invest/src/host/trading/runtime.ts) |
| 订单门只认 `place` | [`order-gate.ts`](../../../packages/dsh-invest/src/host/trading/order-gate.ts) 的 `OrderGateDeps.executor` |
| `RestingOrder.type` 只有 `'limit'` | [`shared/trading/types.ts`](../../../packages/dsh-invest/src/shared/trading/types.ts) 的 `RestingOrder`；`order-state.ts:120` |
| 湖的序列键与 kind/tf 白名单 | [`packages/dsh-invest/src/host/lake/types.ts:28-34`](../../../packages/dsh-invest/src/host/lake/types.ts)、`:59` |
| 湖读服务（热表 → part + tail、护栏） | [`packages/dsh-invest/src/host/lake/read.ts:31-65`](../../../packages/dsh-invest/src/host/lake/read.ts) |
| 湖的合约元数据（tick/step/min） | [`packages/dsh-invest/src/host/lake/instrument.ts:22-32`](../../../packages/dsh-invest/src/host/lake/instrument.ts) |
| 湖的 `BarStore` 接缝 | [`packages/dsh-invest/src/host/lake/record.ts:64`](../../../packages/dsh-invest/src/host/lake/record.ts) |
| Binance 湖驱动只覆盖 `usdm` / `trade`（spot 驱动是 P0.5 要补的） | [`integrations/.../binance-usdm.ts:81-85`](../../../integrations/dsh-invest-provider-binance/src/host/binance-usdm.ts) |
| 湖驱动的 `instrumentId` 形状 | 同文件 `:47` |
| 回放引擎要管理湖/写 run 日志、自动化任务监听日志 | [`e2e/autotrading/README.md`](../../../e2e/autotrading/README.md) |
| provider 当前注册的四个面 | [`integrations/.../src/index.ts:113-126`](../../../integrations/dsh-invest-provider-binance/src/index.ts) |
| `Bar.eventTime` 是起始时刻 | [`packages/dsh-invest/src/shared/market/series.ts`](../../../packages/dsh-invest/src/shared/market/series.ts) 的 `Bar` 注释 |
| 动作错误码封闭集合 | [`packages/dsh-invest/src/shared/actions.ts:51`](../../../packages/dsh-invest/src/shared/actions.ts)；broker 在 `broker.ts:742` 折 `script-error` |
| 湖是 `.dsh/invest/lake`，交易是 `.dsh-invest` | [`packages/dsh-invest/src/host/lake/paths.ts`](../../../packages/dsh-invest/src/host/lake/paths.ts) 的 `WORKSPACE_LAKE_SEGMENTS`；`runtime` 的 `join(root, '.dsh-invest')` |
| 价格观察没有账户维度 | [`shared/trading/trigger.ts:29-33`](../../../packages/dsh-invest/src/shared/trading/trigger.ts)；`runtime.ts:503/508/1752/1758-1766/1813-1818` |
| 风控/日志用墙钟 | `order-gate.ts:115`；`runtime.ts:798-817`、`:947-961`、`:727-731`；`journal.ts:207` |
| `syncRun` 不按 Run 状态过滤 | [`runtime.ts:2079-2094`](../../../packages/dsh-invest/src/host/trading/runtime.ts) |
| `snapshot` 被 `accountSummary`/`riskSnapshot`/`refreshResult` 使用 | `runtime.ts:784-794`、`:854`、`:717`、`:1493` |
| 湖运行时在 `webServer` 回调里创建、`workspace` 不是会话工作区 | [`index.ts:2220-2221`](../../../packages/dsh-invest/src/index.ts) |
| `RestingOrder` 没有 `stopPrice`；`venueOrderViewOf` 丢字段 | [`order-state.ts:120-151`](../../../packages/dsh-invest/src/host/trading/order-state.ts)；`runtime.ts:898-926` |
| `recover()` 把 running 改成 interrupted | [`runtime.ts:1949-1952`](../../../packages/dsh-invest/src/host/trading/runtime.ts) |
| 账户可被 `account.update`/路由改杠杆/保证金 | [`routes.ts:668-712`](../../../packages/dsh-invest/src/host/trading/routes.ts)；`runtime.ts:1496-1503` |

## 15 · 一句话验收

> 给一份本地的 `binance:spot` 和 `binance:usdm` 湖和一段 `[from, to]`，agent 能分别创建并连接 `binance-spot-paper` 与 `binance-futures-usdm-perp-paper`：现货看到 quote cash + base 持仓、卖出不得超仓；永续看到钱包/保证金/强平价。两者各下一条限价单，`paper.advance` 一帧后按该帧 OHLC 成交，手续费、权益与 journal/result 一致；把同样的动作再跑一遍，`state.json` 逐字节相同。缺段时 `paper.create` 不偷偷出网，而是报 `paper-data-incomplete` 或按 `dataPolicy: 'backfill'` 排队。
