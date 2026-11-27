# Executor Session 执行事件：agent 的订单/成交唤醒提示

Status: accepted（设计已定，实施未开始）
Date: 2026-11-27
Decision: D-73（`docs/architecture/27-frontend-subscription-plane.md`）
替代：`docs/invest/next.html` §14.1 M1 的旧口径（「订阅 orders / positions」）

## 1. 用户侧问题

agent 通过 `executor.link` 接到一条执行会话后，没有任何办法**及时知道自己的单发生了什么**：
成交、部分成交、撤单、拒单、未知状态、对账采纳的外部单，都只在日志里。

文档写了 M1「agent 订阅 orders / positions」，但库里这两个名字已经是**交易所私有 user-data 流**：
key 是 `venue + credentialRef + symbol…`，没有 `accountId`、没有 `executorSessionId`；
paper 账户没有 credentialRef，订阅会在 planner 直接 `forbidden`；宿主侧也没有任何
「日志事件 → 订阅帧」的扇出。于是 agent 只能二选一：

- 每轮自己 `executor.snapshot` 轮询全量；或
- 订阅 `session-journal` / `exec-journal`，收到整条日志（含 trigger、inject、scheduler、审批），
  1 秒轮询、完整帧，噪声和体积都远超「我的单变了」这件事。

需要一条**只给 agent、只包含订单/成交、最小字段、即时唤醒**的通道。

## 2. 方案

core-owned dataset **`dsh-invest:session-execution-events`**（`kind: 'dataset'`）：

- agent 用 `subscribe{kind:'dataset', key:{dataset:'dsh-invest:session-execution-events', params}}` 订阅；
- `params = { sessionId, accountId? }`；`accountId` 缺省 = 整个会话，给了就只看该账户；
- 写侧 append 成功后立刻通知 dataset（不轮询 `api.journal`）；同一 `clientOrderId` 在
  **100ms 窗口**内的事件合并成一条提示；
- 提示只带身份/归属/状态，不含量价费；agent 收到后自行 `executor.snapshot`，投影仍是唯一权威；
- 不补历史：订阅从注册监听那一刻起，只收未来事件；
- dataset 声明 v1 形状（字段稳定，`eventType` 是字符串而不是封闭枚举，新增事件类型不需要 v2）。

## 3. 契约

### 3.1 身份

`identity = workspace + dataset id + canonical(params)`，沿用 dataset 的既有公式；
`accountId` 进身份（它改变投递内容）；**不**放 `fromSeq`、agent/page/订阅 id、版本。

- `sessionId`：必填非空字符串；
- `accountId`：可选非空字符串；
- 其它参数：拒绝（`bad-args`），避免同一语义出现多个身份。

### 3.2 提示 v1

| 字段 | 类型 | 出现条件 | 含义 |
|---|---|---|---|
| `seq` | number | 总是 | 合并后该组最大事件的日志 seq |
| `eventType` | string | 总是 | 代表事件的完整类型（见 §3.3） |
| `at` | number | 总是 | 代表事件的日志时间 |
| `executorId` | string? | 事件带就带 | 执行器 |
| `accountId` | string? | 事件带就带 | 账户 |
| `instrument` | string? | 事件带就带 | 标的 |
| `clientOrderId` | string? | 订单事件必带；成交事件尽量带 | 会话侧订单身份 |
| `orderId` | string? | 成交必带；订单有 venue 单号时带 | 成交所归属的订单号 |
| `fillId` | string? | 成交必带 | 成交身份 |
| `status` | string? | 订单事件必带 | `partial/filled/canceled/rejected/unknown/adopted` |
| `source` | string? | 事件带就带 | `session/external/reconciled` |

明确**不出现**：`qty`、`price`、`notional`、`fee`、`funding`、`leverage`、任何余额/持仓数值。
订单实体归执行器（`docs/invest/next.html` §09 的既有口径），这些字段不进提示，避免提示变成第二份账本。

### 3.3 事件集合与合并

产生提示的事件：

- `order/partial`、`order/filled`、`order/canceled`、`order/rejected`、`order/unknown`、`order/adopted`
- `fill/fill`

不产生：`order/intent`、`order/ack`、`book/snapshot`，以及所有其它组的事件。

合并规则（每个订阅、每个 100ms 窗口）：

1. 按 `clientOrderId`（缺失时用 `orderId`）分组；
2. 组内如果出现 `fill/fill`，代表事件取**最后一条 fill**；
3. 否则代表事件取**最后一条订单事件**；
4. `seq` 取组内最大 seq；
5. 窗口从该组第一条事件开始计时，**不重置**；到点发一条提示；窗口内没有事件的组不发。
6. 订阅 stop 时丢弃未发出的待发提示（不补发）。

100ms 不是性能参数，是**合并窗口**；它同时覆盖一个竞态：`subscribe` 的 `action/result`
在 `port.open()` 返回后才落盘，若订单事件恰好在两者之间到达，立即投递会被闸门判
`unknown-subscription`；100ms 之后 result 已落盘。

### 3.4 归属与账户过滤

- 事件带 `accountId`：`accountId` 参数匹配才投；不匹配不投。
- 事件不带 `accountId`（历史 adopted、或缺归属的第三方写入）：**只投给不带 `accountId` 的会话订阅**，
  不投给任何账户收窄的订阅（避免把别的账户的单算到当前账户）。
- `accountId` 参数不在会话 header 的账户列表里：静默无帧（不报错）。

### 3.5 生命周期

- **不补历史**：注册监听之后的事件才算；订阅前已有的挂单/成交不产生提示，agent 用 snapshot 读现状。
- **不存在的 sessionId**：订阅成功、永远没有帧、也不报错；agent 的 snapshot 会得到 `not-found`，
  这是它该看到的错误。
- **stop**：订阅随会话停止而关闭（既有 `closeSessionSubscriptions`），待发提示丢弃；
  停止过程中的 `order/canceled` 在关闭之前仍可能产生提示。
- **恢复**：running 会话重启后，既有订阅恢复逻辑按 `status:open` 重开 dataset；provider
  重新注册监听。恢复期间漏掉的提示不补，snapshot 兜底。

### 3.6 dataset 表面

- `delivery: 'journal'`；`subscribe` 是 push，**不经过 5 秒 dataset 地板**
  （`DatasetHub.emit` 对 journal 直接 publish），实际延迟 = 合并窗口；
- `read()`：抛 `not-implemented`（只支持订阅，与 `session-journal` 一致）；
- `current: 1`，声明 `versions[1]`：字段稳定；`eventType`/`status` 用字符串，
  新增事件类型/状态值不改形状、不需要 v2；删除/改名必须换 dataset id；
- 面向 agent；页面可以订阅，但不是它的验收面。

## 4. 写侧与实现接缝

1. **append 监听**：`ExecutorSessionService` 增加 `watchAppend(sessionId, listener): () => void`；
   注册排进本会话的写链（注册前已落盘/在途的事件都算历史），`appendAll` 在
   `handle.append()` 成功之后、`maybeCheckpoint` 之前逐个事件通知；监听器同步、抛错被吞并
   `warn`，**绝不阻断写链**。不校验 session 是否存在（§3.5）。
2. **host 面**：`ExecutorSessionHost.watchAppend` 透传；`createExecutorDatasets` 增加
   `watchAppend(workspace, sessionId, listener)`，由 `index.ts` 用 `executorHostFor(workspace)`
   接上（只创建/复用 stack，不 attach、不抢锁）。
3. **dataset provider**：`host/trading/executor-datasets.ts` 新增第三个 provider；
   `subscribe` 注册监听、过滤事件、账户过滤、100ms 合并、emit；`stop` 清定时器并摘监听。
4. **日志补字段**（执行器已知道、不需要额外 IO）：
   - `fill/fill`：补 `clientOrderId` 与 `instrument`；
   - `order/adopted`（对账）：补 `executorId`、`accountId`、`instrument?`。
   两者都是 `order/*` / `fill/fill` 允许的执行器自定义字段，不改既有必填 schema；
   其中 adopted 的归属同时修正投影/UI 的归因。
5. **共享契约**：`shared/invest/session.ts` 加 dataset id；提示类型放
   `shared/invest/execution-events.ts`（shared 不引 zod）；v1 schema 放
   `host/trading/execution-events.ts`，由 provider 声明给 dataset 注册表。
6. **无死锁**：监听器在 append 序列链内同步 emit；dataset hub → broker → 订阅端口的
   inject 是异步链，不会在当前 append 上重入 `service.append`。

## 5. 否决的方案

| 方案 | 为什么不 |
|---|---|
| 复用 mux `orders`/`positions` 私有 kind | venue user-data 流：要 credentialRef、无 accountId、paper 直接 `forbidden`，与「本会话的订单」不是一个东西 |
| 新增第 18 个 mux kind | kind 注册权在核心、17-kind 目录与 wire 身份都要动；这是比 dataset 更硬、更难回滚的承诺 |
| 给 `session-journal` 加过滤参数 | 全量日志的 schema 与提示流混在一个 dataset id 里；agent 仍收到完整帧，合并/最小字段无处安放 |
| 轮询 `api.journal`（1 秒） | 用户选定即时推；对 LLM agent 1 秒并非不可接受，但它把延迟写进了产品语义，且每个订阅多一份全量日志重读 |
| 默认把订单事件推给所有 linked agent | 违反「不订阅不推送」；多 agent 会各自被叫醒，风控也说不清谁该处理 |
| 只让 agent 每轮 snapshot | M1 要的是唤醒；没有提示，挂单成交只能等下一次 turn |

## 6. 验收

1. **即时提示**：agent 订阅会话 dataset → 真实 adapter 下单并成交 → 100ms 窗口内收到
   一条 `inject/prepared → sent → delivered` 提示；`eventType=fill/fill`，带 `fillId`、
   `clientOrderId`、`instrument`、`accountId`；agent 随后 snapshot 能看到对应成交。
2. **合并**：同一张单的 `order/partial` + `order/filled` + `fill/fill` 在一个窗口内 → 只发一条提示（代表 fill）。
3. **事件集合**：`order/ack`、`order/intent`、`book/snapshot` 不产生提示。
4. **账户过滤**：`accountId` 收窄的订阅收不到别的账户事件；没有归属的事件只进会话订阅。
5. **adopted 归因**：对账采纳的外部单提示带 `executorId/accountId`，账户订阅能收到。
6. **无回放**：订阅前已发生的事件不产生提示。
7. **缺失会话**：订阅不存在的 sessionId 无帧、无错误。
8. **目录**：`ready.datasets` 出现 `dsh-invest:session-execution-events`，`current=1`，
   带 v1 schema。
9. **恢复**：running 会话重启后，`status:open` 的 dataset 订阅被重开并重新挂监听。
10. **既有行为**：C2/C3/F6 的订阅/注入用例不回归。

## 7. 不在范围

- 持仓/权益/`book/snapshot` 的提示（agent 读 snapshot）；
- 历史回放、`fromSeq`、断线补发；
- 页面 UI 使用这个 dataset；页面继续走 view/journal 投影；
- `orders`/`positions` 私有 kind 的去留（D-68 草案仍然悬着）；
- 跨进程/多宿主；append 监听只覆盖本进程写链。

## 8. 难回头的决定

- **dataset id + v1 字段契约**：agent 会按 id 与字段写死；删字段/改名只能换 dataset id，v1 是长期承诺。
- **无回放 + 只推未来**：以后要补历史只能加新参数/新版本，不能悄悄让老订阅开始收历史。
- **提示不含量价费**：一旦 agent 依赖提示里的数值，就再也不能把它降级成纯唤醒。
- **100ms 窗口**：可调（不是承诺）；但「合并后一条代表事件」的语义一旦有 agent 依赖，就不要再改回逐条。

## 9. 下一步

实现按 §4 的接缝落：先写 dataset provider + append 监听与单测，再接真实 adapter 的场景用例，
最后更新 `docs/invest/next.html` §03/§14.1 M1、`docs/invest/scenarios.story.md` 与
`dsh-invest-trading` skill。D-73 与本文件是验收基准。
