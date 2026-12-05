# 模拟盘维持保证金与强制平仓 · 设计

- 状态：accepted（2026-12-06 用户批准；实现见同名 plan）
- 日期：2026-12-06
- 落点：`integrations/dsh-invest-provider-binance`（账户数学）+
  `packages/session/*`（journal / projection）+ `packages/dsh-invest`（宿主接线）
- 关联：
  - [`2026-11-02-local-paper-exchange-design.md`](./2026-11-02-local-paper-exchange-design.md) §5.4（维持保证金与强平的既有口径）
  - [`2026-11-27-session-execution-events-design.md`](./2026-11-27-session-execution-events-design.md)（agent 的订单/成交唤醒）

## 1 · 意图

模拟盘现在能开仓、挂单、收资金费，但**永远不会强平**：价格穿到保证金不够时，
`equity` 可以变成负数，仓位还在，风控/权益/agent 看到的都是不可能的成绩。
本轮要补上：

1. 永续模拟盘按维持保证金率检查账户；
2. 触发时**强制平仓**（先按标记价全平，收强平费，坏账封顶为 0）；
3. 这笔平仓**不是用户下的单**，但必须进 journal，且能解释「为什么」；
4. agent / UI / 审计能读到同一个事实，不出现「账本平了、日志没有」。

用户已选定的 journal 扩展方式：**新增一类 `risk/liquidation` + 合成
`order/filled` + `fill/fill`**。强平仍走现有成交/盈亏链路，原因与保证金数值放在
新事件里，而不是伪装成一张普通订单。

## 2 · 目标 / 非目标 / 反目标

### 目标

- 永续（USDⓈ-M、COIN-M）按**维持保证金**判断强平；现货没有保证金，不参与。
- 强平事实进 journal：合成订单、成交、`risk/liquidation`、`book/snapshot` 与
  `plugin:executor-state` 成组出现，顺序确定、可重放。
- 账户快照给出 `liquidationPrice`（单持仓时精确；多持仓时不编聚合值）。
- 强平可被 agent 感知（`session-execution-events` 增加这一类），可被 UI 标注
  （订单 `kind: 'liquidation'`）。
- 同一笔强平在重试/重启后**不重复记账**（按稳定的 `effectId` 去重）。

### 非目标

- 不搬 Binance 的完整风险档位表（维护保证金率/维持保证金金额分档）。模拟盘用一个
  可配置的单一费率，文档里明确它是近似值，不是交易所原值。
- 不做逐仓、双向持仓、组合保证金、保险基金、ADL、自动减仓。
- 不做 live/testnet 的强平采集。`TradingExecutor` 的接缝保持通用，但本轮只有
  paper 实现。
- 不做「只平到维持保证金刚好够」的部分强平。沿用旧设计：`equity <= maintenance`
  → 按标记价**全平**。
- 不把强平做成风控规则的一条 `deny`。强平是场所动作，不能被规则作者关掉。

### 反目标

- **执行器直接写 journal**：provider 不认识 seq/at，也不能绕开 guard。
- **只用 `plugin:` 事件**：`plugin:` 必须 `ignorable: true`
  （`packages/session/dsh-invest-executor-session-format/src/envelope.ts:71-76`），
  投影会整条忽略（`.../session-projection/src/snapshot.ts:4`），强平会从账本消失。
- **把强平伪装成普通订单**：`kind` 不标注、`source` 写 `session`，agent 会以为
  是自己下的单。
- **在 `snapshot` 里顺手改账本**：读路径不得产生会计事实；强平只在周期推进里发生。

## 3 · 现状与约束（已核）

| 事实 | 位置 |
|---|---|
| journal 是封闭的 69 类目录，`plugin:` 必须 ignorable | `session-format/src/events.ts:11`、`envelope.ts:71-76` |
| `order/*` 与 `fill/fill` 允许执行器自定义字段（只校验 JSON 无损） | `session-format/src/payloads-account.ts:261-280` |
| 投影只消费一等事件，`plugin:` 与未知组被忽略 | `session-projection/src/snapshot.ts:4` |
| 投影的订单 `kind` 只有 `standard` / `protective` | `session-projection/src/snapshot.ts:30` |
| 持仓已经有 `liquidationPrice`，且 `bookSnapshotOf` 会原样透传 | `shared/trading/types.ts:674`、`host/trading/executor-adapter.ts:146` |
| 旧设计已定义维持保证金与强平口径 | `docs/superpowers/specs/2026-11-02-local-paper-exchange-design.md` §5.4 |
| 核心每个 tick 只对 paper 账户同步挂单；**当前没有挂单时会跳过同步** | `packages/dsh-invest/src/host/trading/executor-session-host.ts` 的 `evaluateTick` / `recoveryOrdersOf` |
| 适配器写盘顺序：`fill` → `book/snapshot` → `plugin:executor-state` | `packages/dsh-invest/src/host/trading/executor-adapter.ts` 的 `place` / `writeSnapshot` |

两条由此得出的硬约束：

1. **没有挂单也必须推进**。持仓期间通常没有 open order；如果只在有挂单时调
   `advance`，强平永远不会发生。这是本轮要修的现存缺陷。
2. **强平需要「先产生事实、再落账」的顺序**。provider 记账与 journal append
   不在一个事务里，所以 effect 必须可重放、按稳定 id 去重。

## 4 · 方案比较

### A. 只用合成 `order/fill`，不新增事件类型

把强平写成 `source: 'external'`、`kind: 'liquidation'` 的合成订单与成交，保证金
数值塞进订单/成交的自定义字段。

- 优点：核心改动最小；现有成交/PnL/持仓链路完全复用。
- 缺点：强平的「原因」藏在执行器自定义字段里，没有 typed 事件；agent 的
  `session-execution-events` 只能看到一张「已成交」的单；审计与 UI 都要靠解析
  JSON 猜语义。

### B. 新增 `risk/liquidation` + 合成 `order/fill`（**已选**）

账本事实用合成订单/成交，原因与保证金数值用一条一等事件。

- 优点：强平是一等事实，有 guard、有类型、可订阅；成交/PnL 链路不变；
  `risk/liquidation` 与 `risk/kill-switch` 同组，语义一致。
- 缺点：事件目录从 69 变 70，要同步 payload guard、投影/API/UI、测试与文档。

### C. 新增通用 `effect/*` 事件组

用 `effect/liquidation` 承载所有执行器发起的账户事件（强平、ADL、到期结算）。

- 优点：未来加事件不用再改目录。
- 缺点：payload 变成 lossless JSON，失去类型安全；所有消费者按 `kind` 分支；
  新增一组、一套 guard 与投影规则。对一个已知事实来说过度设计。

**选择 B**：journal 不是通用事件总线，而是有类型的日志。新事实如果是核心
关心的（强平会影响风控、审计、agent 决策），就给它一个一等类型；执行器私有的
细节仍走 `order/fill` 的扩展字段。这样既没有打开 schema，也没有把语义埋进 JSON。

## 5 · 设计（B）

### 5.1 `risk/liquidation` 事件

新增第 70 个一等类型，归 `risk` 组（`payloads-execution.ts` 的 guard）：

| 字段 | 必填 | 类型 | 含义 |
|---|---|---|---|
| `executorId` / `accountId` | 是 | text | 归属，供 `validateTargets` 校验 |
| `instrument` | 是 | text | 被平的标的（交易面 id） |
| `currency` | 是 | text | 金额单位：USDⓈ-M 是 `USDT`，COIN-M 是 `BTC` |
| `side` | 是 | `buy`/`sell` | **平仓方向**（多仓平为 sell，空仓平为 buy） |
| `qty` | 是 | positive | 平掉的绝对数量 |
| `price` | 是 | positive | 强平成交价（标记价） |
| `reason` | 是 | `maintenance-margin`/`adl`/`settlement` | 本轮只会出现第一种 |
| `clientOrderId` | 是 | text | 对应合成订单的 id |
| `fee` | 否 | nonnegative | 强平费（与 `currency` 同单位） |
| `markPrice` | 否 | positive | 触发时的标记价 |
| `equity` | 否 | amount | 触发时的权益（可为负） |
| `maintenanceMargin` | 否 | nonnegative | 触发时的维持保证金 |
| `liquidationPrice` | 否 | positive | 单持仓时的理论强平价 |
| `badDebt` | 否 | nonnegative | 权益不够付费时的坏账（封顶后记 0） |
| `at` | 否 | time | 场所时间；拿不到时缺省 |

`amount` / `nonnegative` 是 `payloads-execution.ts` 新增的两个字段类型：
前者是任意有限数，后者是 `>= 0` 的有限数。`positive` 已有同形实现可抄
（`payloads-account.ts:87`）。

事件顺序（一次强平）：

1. `order/filled`：合成订单，`status:'filled'`、`source:'external'`、
   `kind:'liquidation'`、`orderType:'market'`、`reduceOnly:true`、
   `qty`/`price`/`filledQty`；
2. `fill/fill`：`orderId` 与 `clientOrderId` 都是合成单号，`source:'external'`，
   `qty`/`price`/`fee`；
3. `risk/liquidation`：原因与保证金数值；
4. `order/canceled` × N：强平同时撤掉的挂单（`canceledOrderIds`）；
5. `book/snapshot`：强平后的现金/持仓；
6. `plugin:executor-state`：provider 的账本（含 `liquidated`/`badDebt`/
   `pendingEffects`）。

「一次强平」的日志是一个**组**：强平单 + 原因 + 被撤挂单 + 快照 + 状态，
不是固定五条。

**为什么成交在前、原因在后**：成交是会计事实，原因是解释。崩在 2 与 3 之间时，
账本仍然对（有一笔强平成交），只是少了一条解释；反过来会留下一条没有成交的
「强平原因」。合成订单本身带 `kind:'liquidation'`，所以即使原因事件缺失，
这条成交也不会被误认为用户单。

`source` 用 `external` 而不是新造 `venue`：`payloads-account.ts` 的 `SOURCES`
只认 `session` / `external` / `reconciled`，而这张单确实不是本会话动作发起的。
`kind:'liquidation'` 才是「这是强平」的判据，`source` 只回答「谁发起的」。

### 5.2 执行器接缝：`advance` 与 effect

`TradingExecutor` 增加可选方法：

```ts
advance?(
  account: TradingAccount,
  executorSessionId: string,
  input: { readonly acknowledged: readonly string[] },
): Promise<readonly TradingEffect[]>;
```

`Executor.syncOrders` 的入参同步扩一个可选字段，让宿主把「日志里已经存在的
订单 id」交给适配器：

```ts
syncOrders?(input: {
  readonly orders: readonly RecoveryOrder[];
  /** 投影里已存在的订单 id（含已 filled 的合成强平单），用于 effect 去重。 */
  readonly knownOrderIds?: readonly string[];
}): Promise<void>;
```

- `advance` 是**唯一**发生强平的地方：结算资金费、更新标记、检查维持保证金、
  必要时平仓、把 effect 放进账本的 `pendingEffects`，然后返回。
- `acknowledged` 是宿主已经写进 journal 的 effect id。provider 用它清掉
  `pendingEffects`；这样重启后不会重复返回同一条事实。它和 `orders` 是**两个
  列表**：`orders` 只含还开着的单，`acknowledged` 只用于去重，绝不会被当成
  挂单再查一遍。
- `place` / `orderStatus` / `snapshot` **不**触发强平，只更新估值与游标。读路径
  不产生会计事实。
- 强平时**同时撤掉所有 open orders**（按 `clientOrderId` 标记 canceled，并从
  provider 的订单簿删除），把 id 放进 effect 的 `canceledOrderIds`，避免残留
  挂单在强平后继续成交、也避免 UI 等下一个 tick 才看到撤销。

`TradingEffect`（本轮只有一个成员，但留出判别联合）：

```ts
export type TradingEffect = {
  readonly kind: 'liquidation';
  /** 稳定 id，也是合成订单的 clientOrderId；重放同一条事实时不变。 */
  readonly effectId: string;
  readonly accountId: string;
  readonly instrumentId: string;
  readonly side: 'buy' | 'sell';
  readonly qty: number;
  readonly price: number;
  /** 合约面名义；COIN-M 是 USD，USDⓈ-M 是 USDT。 */
  readonly notional: number;
  /** 结算币（USDⓈ-M `USDT` / COIN-M `BTC`）；`detail` 里的金额都用它。 */
  readonly currency: string;
  readonly feeNotional?: number;
  readonly at: number;
  readonly reason: 'maintenance-margin' | 'adl' | 'settlement';
  /** 强平同时撤掉的挂单 id；适配器据此写 `order/canceled`。 */
  readonly canceledOrderIds?: readonly string[];
  readonly detail: {
    readonly markPrice: number;
    readonly equity: number;
    readonly maintenanceMargin: number;
    readonly liquidationPrice?: number;
    readonly badDebt?: number;
  };
};
```

`effectId` 的生成规则：`liq:<executorId>:<executorSessionId>:<instrumentId>:<openedSeq>`。
`openedSeq` 是这笔持仓建立（或反手）时的账本序号，落在 provider 的 checkpoint 里，
所以**同一笔持仓在崩溃重放后仍然生成同一个 id**。它同时是 `clientOrderId`，
所以 journal 的订单表与 effect 表天然一一对应。一批强平多个持仓时，每个持仓一条
effect，id 按标的分开。

**幂等**：`advance` 返回后不删除 effect；只有下一次调用时出现在 `acknowledged`
里的 id 才被清掉。宿主在写 journal 前用投影里的订单 id 去重；因此：

- 崩在 append 之前：effect 还在，下一 tick 重放；
- 崩在 append 之后、ack 之前：effect 还在，宿主看到订单已存在，跳过写入并 ack；
- 重复的 `risk/liquidation` 不会出现。

### 5.3 适配器与宿主接线

**适配器**（`executor-adapter.ts`）：

- `syncOrders` 的入口不再以 `orderStatus` 存在为前提；顺序是：
  1. 先同步 open orders（让止损/减仓先成交，别把本可以自救的单一起强平）；
  2. 再调 `input.trading.advance`（若存在），把 effect 写成事件。
  如果没有任何 open orders，第 1 步是空循环，第 2 步仍然执行。
- 新增一个只给强平用的写入路径，复用 `write`/`writeSnapshot`/`writeState`：
  - `writeOrder(..., { source: 'external', kind: 'liquidation', orderType: 'market', reduceOnly: true })`
  - `writeFill(..., { source: 'external' })`
  - `write({ type: 'risk/liquidation', data: {...} })`
  - `writeOrder(id, 'canceled', ...)` for each `canceledOrderIds`
- `writeOrder` / `writeFill` 增加可选的 `source` 与 `kind`；默认值保持
  `'session'` / 不写，旧调用点不变。
- 写完 effect 后把 id 记在进程内 `writtenEffectIds`；下一次 `syncOrders` 把它
  与宿主给的 `knownOrderIds` 合并成 `acknowledged` 传给 `advance`。重启后进程内
  集合为空，但宿主会把投影里已有的订单 id 一起传进来，所以仍能 ack。
- 写盘顺序沿用现有 `place` 的约定：先 `order/filled` + `fill/fill`，再
  `risk/liquidation`，再 `book/snapshot`，最后 `plugin:executor-state`。
- **去重命中不是整组都跳过**：如果订单 id 已在 journal 里，跳过
  `order/filled` / `fill/fill` / `risk/liquidation`（订单的 `kind` 已经标记了
  强平），但**仍要写** `book/snapshot` 与 `plugin:executor-state`，让 provider
  的 `liquidated`/`badDebt`/空仓落盘。否则崩在 fill 与 state 之间时，日志已经
  平仓、恢复出来的书还是强平前，下一次重放又被去重，UI 会一直显示幽灵持仓。
  这条是「重放不重复记账」与「账本最终收敛」的折中：事实只写一次，状态每轮
  都可以重写。

**宿主**（`executor-session-host.ts` 的 `evaluateTick`）：

- 对 paper 账户**无条件**调用 `syncOrders`（`orders` 可以为空）。这是 5.1 里
  那条「没有挂单也必须推进」的修复。
- 把投影里所有订单 id（包括已 filled 的合成强平单）作为 `knownOrderIds` 与
  open orders 一起传给 `syncOrders`，由适配器转成 `acknowledged`。
- `syncOrders` 的内部仍只对 paper 账户调用；live/testnet 不轮询。

`Executor.syncOrders` 的方法名保留（它已经是「周期同步」），语义扩展为
「推进 + 同步挂单」。宿主不需要认识 effect。

### 5.4 维持保证金与强平算法（provider）

沿用旧设计 `2026-11-02-local-paper-exchange-design.md` §5.4，但**两种合约的
记账单位不同，不能套同一个公式**：

```
USDⓈ-M（现金是 USDT）：
  maintenance = Σ |qty| × mark × mmr / 10000
  equity      = cash + Σ qty × (mark − avgPrice)

COIN-M（现金是币；名义是 USD）：
  maintenance = Σ |qty| × contractSize × mmr / 10000 / mark
  equity      = cash + Σ qty × contractSize × (1/avg − 1/mark)
```

COIN-M 的 `maintenance`、`fee`、`badDebt`、`equity` 全部以**币**计；事件里的
`currency` 写明是 `BTC`，避免读侧把币数和 USDT 混在一起。

- `equity > maintenance`：正常，更新 `liquidationPrice`（单持仓时）。
- `equity <= maintenance`：按标记价**全平**所有持仓：
  - 逐仓算已实现盈亏；
  - 强平费 `= Σ |qty| × mark × liquidationFeeBps / 10000`（COIN-M 再折成币）；
  - `cash = max(0, equity − fee)`；`badDebt = max(0, fee − equity)`；
  - `liquidated = true`；记 `liquidationAt`；
  - **撤掉所有 open orders**（标记 canceled）；
  - 之后 `place` 一律以 `error.code='rejected'`、`message='liquidated'` 拒绝
    （直到新会话）。
- `liquidationPrice`：只有**恰好一个持仓**时给精确值（多持仓时跨仓保证金会互相
  影响，算出来的单仓数字会骗人）。多持仓时省略，UI 画 `—`。单持仓解
  `equity = maintenance`：
  - USDⓈ-M 多头：`p = (qty×avg − cash) / (qty×(1−mmr))`；空头：分母换
    `(1+mmr)`（`qty` 带符号）。
  - COIN-M：`p = contractSize×(qty + |qty|×mmr) / (cash + qty×contractSize/avg)`
    （`qty` 带符号；分母为 0 或 `p<=0` 时省略）。
  解不出来（分母 0、价格为负）就省略，不编一个数字。
- 现货没有维持保证金；spot 执行器不实现 `advance`。
- 费率默认（**模拟盘近似值，不是交易所档位表**）：
  - `maintenanceMarginBps = 50`（0.5%）；
  - `liquidationFeeBps = 125`（1.25%）。
  两者都可从执行器构造参数覆盖；测试里用显式值，不依赖默认。
- 资金费先结算，再检查保证金；检查用的标记价与 `snapshot` 同一来源（湖的最后
  一根 bar），不读墙钟、不出网。

### 5.5 投影 / API / UI

- `session-projection/src/snapshot.ts` 的 `ORDER_KINDS` 增加 `'liquidation'`；
  `Order.kind` 变成三值。投影不新增数组、不把 `risk/liquidation` 折成状态
  （它是事件事实，不是待办）。
- `packages/api/dsh-invest-executor-api/src/view.ts`：`OrderView` 增加
  `kind?: 'standard' | 'protective' | 'liquidation'`，从投影透传。
- 执行器 UI 的 `OrderCard`：`kind === 'liquidation'` 时画「强平」徽标；中英文
  各一条 key。`PositionCard` 继续用已有的 `liquidationPrice`（本轮开始 paper
  会真的给值）。
- `session-execution-events`：把 `risk/liquidation` 加入
  `SESSION_EXECUTION_EVENT_TYPES`，`hintOf` 加一条专门分支（不能落进现有
  `order/*` 的 `slice('order/'.length)`，否则 status 会变成 `quidation`）；
  提示里 `eventType: 'risk/liquidation'`、`status: 'liquidated'`、带
  `clientOrderId`，不含量价费（与现有提示一致）。
  合并规则也要改：合成 fill 与 `risk/liquidation` 共享 `clientOrderId`，而现有
  `rank()` 让 fill 压过一切（`execution-events.ts:112-124`）—— 不改的话 agent
  永远只看到 `fill/fill`。把 `risk/liquidation` 的 rank 提到 fill 之上（4），
  让代表事件是强平；量价费仍由 agent 自己 `executor.snapshot` 取。
- 动态页暂不新增「强平次数」KPI；订单 `kind` 已足够让历史可读。以后要 KPI 再
  从投影加，不阻塞本轮。

### 5.6 兼容与迁移

- 新事件类型是**追加**：旧日志没有它，投影/API 不受影响。
- 旧 paper checkpoint 没有 `liquidated` / `pendingEffects` / `badDebt`：
  `parseState` 把它们当 `false` / `[]` / `0`，不迁移、不丢仓位。
- 旧日志里的订单 `kind` 仍然只有 `standard`/`protective`；新增值不改变旧数据。

## 6 · 测试

| 层 | 用例 |
|---|---|
| `session-format` | 70 类目录；`risk/liquidation` 必填/可选/枚举/未知键；`amount`/`nonnegative` 的边界；非 ignorable |
| `session-projection` | 合成订单 `kind:'liquidation'` 保留；`fill/fill` 归到同一 `orderId`；`risk/liquidation` 不产生状态 |
| `executor-api` | `OrderView.kind` 透传；旧 fixture 缺 `kind` 仍可读 |
| `session-execution-events` | 强平事件产生一条带 `clientOrderId` 的提示；不含量价费 |
| provider | 维持保证金计算；`equity == maintenance` 触发；单持仓 `liquidationPrice`；多持仓省略；强平费/坏账；`place` 后 `liquidated` 拒绝；COIN-M 币本位；spot 不参与；effect 重放幂等 |
| adapter | 先同步挂单再 `advance`；effect → `order/filled` → `fill/fill` → `risk/liquidation` → `order/canceled` → `book/snapshot` → `plugin:state` 的顺序；`acknowledged` 去重；空 orders 也调 `advance` |
| host | tick 在没有挂单时仍调用 `syncOrders`；强平后下个 tick 不再重复写 |
| e2e | **本轮不作为验收门**：现有 paper journey 不固定价格，也没有可脚本化的湖 fixture；强平数学与事件组在 provider/adapter/host 层钉住，UI 徽标用组件测试钉住。要补 e2e 时先加「可脚本化的 lake/paper bar」fixture，再走真实页面。 |

## 7 · 我的代拍（可被推翻）

1. **强平后会话不自动停**：`liquidated` 锁住新开仓，但会话继续跑；用户要重来
   就新建会话。理由：强平是风险收敛，不是用户停止；自动停会掩盖「还剩多少现金」。
2. **默认费率 0.5% / 1.25%**：只是模拟盘默认值，不是交易所档位表；两者可配。
3. **只给单持仓算 `liquidationPrice`**：多持仓时跨仓保证金互相影响，给一个单仓
   数字比不给更容易误导。
4. **`risk/liquidation` 进 agent 提示**：强平是 agent 必须知道的事实，不应只靠
   订单/成交提示间接发现。
5. **`source` 用 `external`，不新增第四个 source**：`kind:'liquidation'` 已经
   是更强的判据；改 source 枚举会同时动 format/projection/API/UI/测试。
6. **强平后撤掉所有挂单**：否则残留的保护单/限价单会在仓位归零后继续尝试成交，
   agent 会收到无法解释的拒单。
7. **事件带 `currency`**：COIN-M 的权益/维持保证金/强平费都是币，读侧不能靠
   `settleCurrency` 猜；显式写出来。
8. **e2e 后置**：先把 provider/adapter/host/组件测试做绿；没有脚本化湖之前不写
   「希望价格跌到强平」的假 e2e。

## 8 · 实施顺序（批准后）

1. `session-format`：新事件类型 + guard + 测试。
2. `session-projection` / API：`kind` 透传。
3. provider：维持保证金/强平/effect + 测试。
4. adapter / host：`advance` 接线、空 orders 推进、去重 ack。
5. `session-execution-events` + UI 徽标 + 组件测试。
6. 文档：包 README、CHANGELOG、`docs/architecture` 的事件目录说明。
