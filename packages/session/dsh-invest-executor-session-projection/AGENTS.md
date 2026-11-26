# AGENTS.md — dsh-invest-executor-session-projection

执行会话日志 → 派生视图的纯 fold 层。executor 核心（取 `InboxItem`）、api（合成 wire 快照）与核心插件的交易工作台都读它；它自己不持有任何状态、不写任何文件。行为与出口见 [README](./README.md)，这一节只写改代码时会踩的坑。

## 边界

- 依赖只有两条，且都必须是纯函数：`dsh-invest-executor-session-format`（v1/v2 事件类型，全部 `import type`）与 `dsh-invest-executor-session`（**唯一的 value import** 是 v2 状态机 `reduceExecutorSessionStateV2` —— v2 快照的 `state` 必须与日志读侧同一份折叠，复制一份状态机等于允许两处漂移）。不要 import `dsh-invest-executor`、`dsh-invest-executor-api`、client 包、host、React 或 Node 内置 —— 本包是纯函数，任何 IO 都属于 `session-persistence*`。
- 事实所有权：日志是权威（`session-format` + persistence），本包只派生。不要在这里加缓存、加文件、加 `ctx.*`：它不是 Cordis 插件，没有 `apply`。
- 公共出口只从 `src/index.ts` 增加，`exports` 只有 `"."`；下游按包名 import，任何 `src/*` deep import 都算破坏边界。
- 改 manifest 形状会撞上 `packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts`：它把 14 个包的 `private` / `version` / `type` / `exports` / scripts 与两个 tsconfig 的形状钉住。**但它不校验本包的依赖边**（只单独校验 clock 的两条），所以「不许加依赖」这条只能靠 review 守。

## 不变量

- **`asOfSeq` 只来自事件**：它是「最后一个被应用事件的 `seq`」，每个 unit 自己的 `asOfSeq` 也只在真的应用了事件时前进（idle 时的 `clock/tick` 被忽略）。任何 `Date.now()` 都会同时破坏这条与前缀重放的确定性。
- **键字符串是可观测接口**：账户 `${executorId}|${accountId}|${mode}`、持仓 `${executorId}|${accountId}|${mode}|${instrument}`、订单直接以 `clientOrderId` 为键，`packages/dsh-invest/tests/host/trading/legacy-session-migrator.spec.ts` 就按 `snapshot.orders['c1']` 查，README 的示例也按字面拼法查表。改分隔符或字段顺序不是内部重构。
- **`order/*` 是按前缀进入的**：新增一条 `order/xxx` 会落进 trades 的同一分支，它要求 `data.status` 属于 `ORDER_STATUSES`（`order/reconciled` 例外），否则 fold 直接抛错。加事件类型与扩 `ORDER_STATUSES` 必须同时做。
- **`unknown` 的锁定不能被新分支绕开**：一旦某订单落到 `status:'unknown'`，除 `order/reconciled` 外任何 order 事件都返回原 state。新写一个 order 分支时先过这一句。
- **`approvals.ts` 里有两个 approval fold，别合并**：导出的 `approvalProjection` 每次 `apply` 都重建内部 `calls` 表，`risk/assess` 拿不到上一次 `action/call` 留下的 `calls[actionId]`，所以它 fold 一份日志永远是空数组；`projectApprovals` 用的是带 `calls` 的内部实现。把 `projectApprovals` 改成走导出那个，会让所有 approval 静默消失。
- **持仓不能从 fill 的形状里猜**：权威 `fill/fill` 没有 `instrument` / `side`，`instrument === ''` 的成交刻意不派生持仓（否则空标的被记成真实标的）。另外 `FillState.clientOrderId` 存的是载荷里的 `orderId`（venue 单号），只有它恰好等于订单的 `clientOrderId` 时才更新该订单的 `filledQty`。这两条是已知落差，不是可以顺手对齐的 bug。
- **clock 的四个转移**：`clock/started` 重置 tick 字段与计数；`clock/tick` 只在 `at > lastTickAt` 时生效；`clock/coalesced` 只改 `coalescedCount`；`clock/stopped` 终态。把 coalesced 也当 tick 用会让重复 tick 的计数翻倍；让 stopped 之后的 `clock/started` 生效，会把 `snapshot.clock.status` 从 `stopped` 改回 `running`，终态就没了。
- **纯 fold**：不改输入 state、不改事件数组、不为未知 `type` 抛错（历史日志里有别组事件）。任何按引用修改数组或 map 的「优化」都会让前缀重放与快照深比较失效。
- **v2 快照的 `state` 来自状态机，不是事件拼出来的**：`projectExecutorSessionV2` 直接调 `reduceExecutorSessionStateV2`，非法转换照样抛 `SessionLifecycleError`；不要在校验前吞掉或改写成默认状态。
- **v2 subscribe 的 pending 行会被失败结果撤回**：`action/rejected` 与 `action/result{status:'rejected'|'unknown'}` 命中 pending 行时整行删除（`subscriptionByAction` 的行号表要重建），已 `open` 的行绝不动；`agent-closed` / 会话终态把行关成 `closed`，迟到的 accepted 不能复活它们。
- **v2 `order/unknown` 同样是锁**：锁定后只有 `order/adopted` 能改状态（v2 没有 `order/reconciled`），其它 order 事件整条忽略，连字段都不合并。
- **v2 的 `orders` / `fills` 不许用 `obj[key] =`**：内部是 `Map`，出口经 `Object.fromEntries`；`__proto__` 这样的 id 只能是普通自有键（用 `{}` 赋值会改原型）。
- **`InboxStatus` 里的 `claimed` 不能删**：冷 fold 确实不产出它，但 core 的 runtime overlay（`executor-inbox.ts`、`compose.ts`）会把 `ProjectedInboxItem` 复制成 `status:'claimed'`，api 的 view 也声明了这个值。

## 改动判据

- 改 v1 fold 规则、加 unit、改 `ExecutorSessionSnapshot` 字段：属于本包，但同一改动要过 `dsh-invest-executor-api` 的 `snapshot-map.ts` / `api.ts` 与核心插件的 `src/host/trading/executor-session-compose.ts` —— 它们直接读快照字段。
- 改 v2 fold 规则（`src/v2/**`）：v2-only cutover 期间与 v1 并存；读侧是 `dsh-invest-executor-session` 的 `reduceExecutorSessionStateV2`（状态）与后续 Task 5 的 API/UI 改造，别让两份快照对同一批事件给出不同的 `state`。
- 改事件形状、载荷键、`seq` 规则：去 `packages/session/dsh-invest-executor-session-format`。本包只消费，不定义。
- 改 claim、分发、`compose.actions()`、owner inbox 的运行时语义：去 `packages/core/dsh-invest-executor`。本包只给冷 fold 出来的 `pending` / `settled`。
- 改 wire 形状（`ClockView.scheduleKind`、字符串化金额、`ProjectedSession`）：去 `packages/api/dsh-invest-executor-api`。本包只给 `ClockProjectionState.schedule` 与数值。
- 改持久化、generation、flush、锁：去 `packages/session/dsh-invest-executor-session-persistence-jsonl`。
- 想把 `PortfolioState` 改成跨币种求和、或加 FX 换算：那不是本包的改动 —— 「不跨币种相加」是 plan 的全局约束，`mixedCurrency` 就是为了让调用方知道这件事。

## 验证

```bash
pnpm --filter dsh-invest-executor-session-projection exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-session-projection exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-session-projection exec vitest run
```

- 基线是 10 个 spec / 74 条用例全绿，两条 tsc 零错误。三条命令都在仓库根跑；不要在根目录 `npx vitest`（pnpm isolated linker 让根目录看不到本包的 vitest）。
- README / AGENTS / locale 的改动不进任何一条的 include，所以文档改完这三条仍应是 74 条全绿。
- `tsconfig.tests.json` 的 `include` 被 `packages/dsh-invest/tests/host/executor-workspace-layout.spec.ts` 钉住，别靠扩 `include` 补 src 检查：`src/**` 与 `tests/**` 本来就由上面两条 tsc 分别负责。
- 断言行为而不是日志文本：用返回值、`toEqual` 与抛出的 `ProjectionError.code`，不要 spy `console`（本包不写 console）。快照的确定性用例（同一份事件重放深相等）比逐字段断言更能挡住回归。

## 相关文档

- spec：`docs/invest/index.html` §08.3（投影与冷读）、§11（对象所有权与基数）
- plan：[`2026-11-21-invest-executor-05-session-projection.md`](../../../docs/superpowers/plans/2026-11-21-invest-executor-05-session-projection.md)
- 相邻包：`../dsh-invest-executor-session-format`（事件 schema）、`../dsh-invest-executor-session-persistence-jsonl`（日志读写）、`../../core/dsh-invest-executor`（claim / 分发）、`../../api/dsh-invest-executor-api`（wire view model）
