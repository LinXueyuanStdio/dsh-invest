# dsh-invest-executor-session-projection

[English](README.en.md) | 中文

执行会话日志的只读投影层：把一份按 `seq` 有序的 `ExecutorEvent` 流 fold 成 inbox、orders / fills / positions、accounts / portfolio、approvals、reconcile、clock，再合成一个带 `asOfSeq` 的 `ExecutorSessionSnapshot`。它只消费内存里的事件数组，不含任何 IO，也不持有一份自己的状态。消费方是 executor 核心（取 `InboxItem`）、api 的 wire 快照与核心插件的交易工作台（只读）。它不是 Cordis 插件、不发布（`private: true`），是从 `src/index.ts` 直接导出的工作区内联库。

## 职责

它拥有三样东西。

**投影契约与注册表**：`Projection<T>` 的 `(state, event) => state` 形状、按名字登记 reducer 的 `createProjectionRegistry`（同名立即抛错，disposer 只删同一个实例）、有序 fold 的 `foldEvents`，以及唯一的错误类型 `ProjectionError`（`code` 只有 `duplicate` / `unknown`）。

**六个纯 fold 与一个展示口径**：inbox 读 `action/call` / `action/result` / `action/rejected`，并按 target 分成 `compose` 与 `byExecutor` 两桶；trades 读 `order/*` / `fill/fill` / `position/snapshot` 得到订单、成交与持仓；accounts 读 `account/snapshot`；approvals 读 `risk/assess`（只在 `verdict: 'ask'` 时建行）与 `action/result.approval`；reconcile 读 `reconcile/started|drift|assigned|resolved|failed`；clock 只读 `clock/*`；`buildPortfolio` 把 accounts + orders + approvals 聚成按币种分开的展示切片。

**一个聚合快照**：`projectExecutorSession` 先校验 `seq` 严格递增，再各自独立 fold，最后合成 `ExecutorSessionSnapshot`（`asOfSeq` 取最后一个事件的 `seq`）。

它不拥有这些：事件 schema 与载荷校验（`session-format`，本包只 import 它的类型）；持久化、锁、撕裂尾部恢复（`session-persistence*`）；claim、分发与执行（`dsh-invest-executor` 的运行时 overlay）；`compose.actions()` 能力目录（在 core/executor，本包不派生任何 action 目录）；UI 的 wire view model（那是 `dsh-invest-executor-api` 的 `snapshot-map.ts` / `view.ts` 负责的，它把 `clock.schedule` 压成 `scheduleKind`、把金额字符串化）；cron / rrule 求值（本包只把 `schedule` 原样存进 `ClockProjectionState`）。

失败时怎样：所有载荷不合规都抛 `ProjectionError`，`message` 以 `code` 开头（`duplicate: …` / `unknown: …`），所以 `toThrow('duplicate')` 这类断言是稳定的。fold 遇到不认识的 `type` 静默返回原 state —— 这不算失败，历史日志里本来就有别的组的事件。

## 在依赖图中的位置

| 方向 | 包 | 说明 |
|---|---|---|
| 上游 | `dsh-invest-executor-session-format` | 事件 schema 的类型：`ExecutorEvent`、`ExecutorEventV2`、`ActionTarget`、`ClockSchedule`、`ClockTickCause`，全部是 `import type` |
| 上游 | `dsh-invest-executor-session` | 唯一的 value import：v2 状态机 `reduceExecutorSessionStateV2`（v2 快照的 `state`） |
| 下游 | `dsh-invest-executor` | `InboxItem as ProjectedInboxItem`，用于 `src/contract.ts`、`compose.ts`、`executor-inbox.ts`、`registry.ts` |
| 下游 | `dsh-invest-executor-api` | `projectExecutorSession`（`api.ts`）与 `ExecutorSessionSnapshot`（`snapshot-map.ts`） |
| 下游 | `dsh-invest`（核心插件） | `src/host/trading/executor-session-compose.ts` 用 `projectExecutorSession`；`executor-adapter.ts` 用 `ProjectedInboxItem` |

运行期只有一个 value import：`dsh-invest-executor-session` 的 `reduceExecutorSessionStateV2`；对 `session-format` 的 import 全是类型，编译后消失。反方向不存在——本包不 import core、api、client 或任何 host 模块。

## 公共出口

### 投影契约

```ts
export interface Projection<T> {
  initialState(): T;
  apply(state: T, event: ExecutorEvent): T;
}

export interface ProjectionRegistry {
  register<T>(name: string, projection: Projection<T>): () => void;
  list(): readonly string[];
}

export class ProjectionError extends Error {
  readonly code: 'duplicate' | 'unknown';
  constructor(code: 'duplicate' | 'unknown', detail: string);
}

export function createProjectionRegistry(): ProjectionRegistry;
export function foldEvents<T>(projection: Projection<T>, events: readonly ExecutorEvent[]): T;
```

### 状态与视图类型

`src/types.ts` 导出的全部字段都是 `readonly`：`InboxItem`、`InboxStatus`（`pending` / `claimed` / `settled`）、`InboxResult`、`InboxActor`、`InboxAdmission`、`InboxProjectionState`、`OrderState`、`OrderStatus`、`FillState`、`PositionState`、`TradeProjectionState`、`AccountState`、`PortfolioSlice`、`PortfolioState`、`ApprovalState`、`ReconcileState`、`ReconcileDiff`、`ClockStatus`、`ClockProjectionState`；并把 format 的 `ActionTarget`、`ClockSchedule`、`ClockTickCause` 原样再导出。`InboxItem` 另有别名 `ProjectedInboxItem` —— 下游按这个名字取，别删。

### 每个 unit 的 fold

```ts
export const inboxProjection: Projection<InboxProjectionState>;
export function projectInbox(events: readonly ExecutorEvent[]): InboxProjectionState;

export const tradeProjection: Projection<TradeProjectionState>;
export function projectTrades(events: readonly ExecutorEvent[]): TradeProjectionState;

export interface AccountProjectionState {
  readonly accounts: Readonly<Record<string, AccountState>>;
}
export const accountProjection: Projection<AccountProjectionState>;
export function projectAccounts(events: readonly ExecutorEvent[]): AccountProjectionState;

export const approvalProjection: Projection<readonly ApprovalState[]>;
export function projectApprovals(events: readonly ExecutorEvent[]): readonly ApprovalState[];

export const reconcileProjection: Projection<readonly ReconcileState[]>;
export function projectReconcile(events: readonly ExecutorEvent[]): readonly ReconcileState[];

export const clockProjection: Projection<ClockProjectionState>;
export function projectClock(events: readonly ExecutorEvent[]): ClockProjectionState;
```

`InboxProjectionState` 是 `{ items, compose, byExecutor }`：`items` 按 `seq` 排好，`compose` 是 target 为 compose 的桶，`byExecutor` 以 `executorId` 为键。`TradeProjectionState` 是 `{ orders, fills, positions }` 三个 record。

### 聚合

```ts
export interface ExecutorSessionSnapshot {
  readonly asOfSeq: number;
  readonly clock: ClockProjectionState;
  readonly inbox: readonly InboxItem[];
  readonly orders: Readonly<Record<string, OrderState>>;
  readonly fills: Readonly<Record<string, FillState>>;
  readonly positions: Readonly<Record<string, PositionState>>;
  readonly accounts: Readonly<Record<string, AccountState>>;
  readonly approvals: readonly ApprovalState[];
  readonly reconcile: readonly ReconcileState[];
  readonly portfolio: PortfolioState;
}

export function projectExecutorSession(events: readonly ExecutorEvent[]): ExecutorSessionSnapshot;
export function buildPortfolio(input: {
  accounts: Readonly<Record<string, AccountState>>;
  orders: Readonly<Record<string, OrderState>>;
  approvals: readonly ApprovalState[];
}): PortfolioState;
export const accountKey: (executorId: string, accountId: string, m: 'paper' | 'live') => string;
```

`snapshot.inbox` 是扁平表（api 读的就是它）；要按 owner 分组时才用 `projectInbox`。`buildPortfolio` 与 `accountKey` 都单独导出：`accountKey` 就是 `buildPortfolio` 里给账户和订单分组的键构造器。

### v2 投影

v2 日志走独立入口，不复用上面的 v1 fold：

```ts
export function projectExecutorSessionV2(
  events: readonly ExecutorEventV2[],
): ExecutorSessionSnapshotV2;
```

`ExecutorSessionSnapshotV2` 是 `{ asOfSeq, state, title?, agents, subscriptions, approvals, reconcile, orders, fills, book?, injects }`，unit 类型见 `src/v2/types.ts`。`state` 直接由 `dsh-invest-executor-session` 的 `reduceExecutorSessionStateV2` 折叠（非法转换照样抛 `SessionLifecycleError`）——这是本包唯一的运行期 value import；不要为了「零依赖」在 `src/v2/` 里复制一份状态机。

逐 unit 的规则写在 `src/v2/snapshot.ts` 顶部与 AGENTS，读侧最容易被改坏的几条：

- subscribe 的 pending 行在 `action/rejected` 或 `rejected|unknown` 结果上整行撤回，已 `open` 的行不受影响；`agent-closed` / 会话终态把行关成 `closed`，迟到的 accepted 不能复活。
- `order/unknown` 是锁定态，只有 `order/adopted` 能改它；期间的 order 事件整条忽略。
- `orders` / `fills` 内部是 `Map`，出口经 `Object.fromEntries`，`__proto__` 只是普通自有键。

## 使用

下面这段从 `tests/snapshot.spec.ts` 的用例裁剪而来（事件减到两条），输入是普通事件对象，输出直接可读：

```ts
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';

const events = [
  { seq: 1, time: 1_760_000_000_001, type: 'action/call', data: {
    actionId: 'a', name: 'order.place', actor: 'human', admission: 'next-step',
    target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' }, args: { qty: 1 },
  } },
  { seq: 2, time: 1_760_000_000_002, type: 'account/snapshot', data: {
    executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper',
    venue: 'binance', currency: 'USDT', equity: 1000, cash: 1000, balances: {},
  } },
] as const satisfies readonly ExecutorEvent[];

const snapshot = projectExecutorSession(events);
snapshot.asOfSeq;                                  // 2
snapshot.inbox[0]?.status;                         // 'pending'
snapshot.accounts['paper:binance:usdm|a1|paper']?.equity; // 1000
snapshot.portfolio.equity;                         // 1000
```

需要分组 inbox 时：

```ts
import { projectInbox } from 'dsh-invest-executor-session-projection';

const { items, compose, byExecutor } = projectInbox(events);
byExecutor['paper:binance:usdm']; // 该 executor 的 item；compose 目标永远不在这里
```

`seq` 重复或乱序时 `projectExecutorSession` 会抛 `ProjectionError`；空数组得到 `asOfSeq: 0` 与 idle 的 clock。

## 不变量

- **纯 fold**：`apply` 不改输入 state，也不改事件数组；同一份事件重放得到深相等的快照，前缀重放等于直接 fold 那个前缀（`tests/snapshot.spec.ts` 的「is deterministic…」）。
- **`seq` 严格递增**：`projectExecutorSession` 对 `seq <= previous` 抛 `ProjectionError('unknown', …)`；空日志得到 `asOfSeq: 0`、`clock` 的 idle 初值、各 unit 的空表。
- **`asOfSeq` 不是墙钟**：快照的 `asOfSeq` 是最后一个事件的 `seq`；每个 unit 自己的 `asOfSeq` 只在它真的应用了事件时前进。idle 时来的 `clock/tick` 被忽略，不会推 `clock.asOfSeq`。
- **未知 `type` 不是错误**：fold 原样返回 state，不抛错、不产行。
- **inbox**：一行一个 `actionId`，重复 `action/call` 不新增行；`action/result` 只结算自己的 `actionId`（`accepted` 与 `filled` 都归成 `accepted`）；`action/rejected` 在没见过的 call 上会补一行 `settled/rejected`，所以未知 action 不会被丢掉；`compose` 目标的 item 永远不进 `byExecutor`。冷 fold 只产出 `pending` / `settled` —— claim 不是事件，`claimed` 只出现在 core 的运行时 overlay 里。
- **键**：订单按 `clientOrderId`、成交按 `fillId`；重复 `fillId` 直接忽略，不会重复累加持仓或 `filledQty`。账户键是 `executorId|accountId|mode`，持仓键是 `executorId|accountId|mode|instrument`；`paper` 与 `live` 永不合并。
- **订单状态机**：`order/unknown` 只能被 `order/reconciled` 关闭，期间任何其它 `order/*` 都返回原 state。`order/reconciled` 记 `status: 'reconciled'` 并把 `diff` 留在 `OrderState.diff`；缺的字段沿用已有行（`qty` / `price` / `filledQty` 在两者都没有时取 0，`executorId` / `accountId` / `mode` 缺了会抛错）。
- **持仓均价**：`nextQty === 0` 时均价归零；同号且来源是 `snapshot` 时沿用快照均价；变号或从 0 开始时重置为成交价；其余情况按成交量加权。`position/snapshot` 直接替换 `qty` / `avg` 并标 `source: 'snapshot'`，其后的成交继续累加。
- **approval 没有自己的事件**：只从 `risk/assess`（`verdict: 'ask'`）与 `action/result.approval` 派生；已 `decided` 的行不会被后来的结果覆盖；不带 `approval` 的结果不会动任何 pending 行，也不会凭空造一行。
- **clock 只读 `clock/*`**：`clock/started` 重置 tick 字段与计数；`clock/tick` 只在 `at > lastTickAt` 时生效（重复或迟到的 tick 被忽略）；`clock/coalesced` 只改 `coalescedCount`；`clock/stopped` 是终态，之后所有 clock 事件（含 `clock/started`）都被忽略。`nextAt` 初值来自 `clock/started`；之后每个 `clock/tick` 在 `every` 调度下推进到 `at + everyMs`（与 live clock 的 `nextAfter(max(at, due))` 一致），cron / rrule 仍只取 `clock/started` 的值；`barCount` 是 tick 载荷里的数字，本包不物化任何 bar，也不读 `market/*`。
- **portfolio 只做展示**：`totals` 按币种分别累加，绝不跨币种相加；`currency` 是第一条 slice 的币种，`equity = totals[currency] ?? 0`，`mixedCurrency` 表示出现了多于一个币种。`openOrders` 统计未终结状态，`pendingApprovals` 统计 `status: 'pending'`。没有 account 时 portfolio 是空切片 + `asOfSeq: 0`。
- **错误码是契约**：`ProjectionError.code` 只会是 `duplicate` 或 `unknown`，`message` 以它开头。
- **v2 的 `state` 只来自状态机**：`projectExecutorSessionV2` 不自己拼状态；subscribe 的 pending 行会被失败结果撤回，`order/unknown` 锁定后只有 `order/adopted` 能改，`orders` / `fills` 的键（含 `__proto__`）都是普通自有属性。

## 已知限制与后续

- **fill 不能自己长出持仓**：权威 `fill/fill` 载荷没有 `instrument` / `side`（见 `session-format` 的 `FILL_KEYS`），所以投影把 `FillState.instrument` 记为 `''`，并且不为这种成交派生持仓——否则空标的会被记成真实标的。持仓由 `position/snapshot` 提供；只有绕过格式校验的夹具（现有 `tests/trades.spec.ts` 就是）才会带 `instrument` / `side`。
- **`approvalProjection` 不能用来 fold 一份完整日志**：这个 `Projection<readonly ApprovalState[]>` 形态每次 `apply` 都会重建内部 `calls` 表，而 `risk/assess` 需要上一次 `action/call` 留下的 `calls[actionId]`。所以 `foldEvents(approvalProjection, events)` 永远得到空数组；完整重建请用 `projectApprovals`。
- **`reconcile/failed` 总是新开一行**：它和 `started` / `drift` 走同一条追加分支，即使载荷带 `taskId` 也不会就地更新已有行；只有 `assigned` / `resolved` 会按 `sourceSeq` / `taskId` 更新。
- **没有 equity 曲线投影**：包里只有 `PortfolioState.equity`（当前汇总）与 `AccountState.equity`（账户快照）两个标量，没有时间序列。
- **没有 protective 投影**：`order/*` 的载荷允许 `kind: 'protective'`（见 `session-format` 的 `ORDER_KEYS`），但 `OrderState` 不带 `kind`，所以保护单在这里与普通订单没有区别。

## 开发

```bash
pnpm --filter dsh-invest-executor-session-projection exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-session-projection exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-session-projection exec vitest run
```

- spec：[`docs/invest/index.html`](../../../docs/invest/index.html) §08.3（投影与冷读）、§11（对象所有权与基数）
- plan：[`2026-11-21-invest-executor-05-session-projection.md`](../../../docs/superpowers/plans/2026-11-21-invest-executor-05-session-projection.md)
- 相邻包：`dsh-invest-executor-session-format`（[目录](../dsh-invest-executor-session-format)）、`dsh-invest-executor-session-persistence-jsonl`（[目录](../dsh-invest-executor-session-persistence-jsonl)）、`dsh-invest-executor`（[目录](../../core/dsh-invest-executor)）、`dsh-invest-executor-api`（[目录](../../api/dsh-invest-executor-api)）
