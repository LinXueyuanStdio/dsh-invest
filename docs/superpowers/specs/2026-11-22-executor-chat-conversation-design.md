# Executor Chat ↔ ui-chat Conversation Core 对齐设计

- **Status:** Proposed（访谈已收敛；实现前等待确认）
- **Date:** 2026-11-22
- **Decision:** [D-45](../../architecture/26-executor-chat-conversation.md#d-45)
- **Spec context:** [docs/invest/index.html](../../invest/index.html) §5、§6；[docs/invest/ui.html](../../invest/ui.html)；[docs/invest/user_needs.md](../../invest/user_needs.md) §16
- **Reference baseline:** `references/deepseek-harness` @ `39163dd` / `0.2.2-rc.3`

## 1. 问题

executor 的对话 currently 是一个“事件流渲染器”：

- `ChatView` 每次从 `ActivityEventView[]` 和 `ExecutorSessionView` 重新构建 `ChatRow[]`；
- 分页由页面级 `executor-session-history` store 单独维护；
- SSE 发送 `view/replace` / `view/patch`，没有 journal cursor、generation 或 live-entry 并发合并；
- Turn 折叠是 UI 从行数组回推，不是 conversation group definition；
- 历史请求没有 page 级 Chat baseline。

这套实现能画出页面，但和官方 `ui-chat` 的结构性保证不同：

- `ui-chat` 的 Node 有稳定 key、per-key source、`anchorSeq` 和 location；
- group definition 是纯状态机，不是 renderer 里的 `filter/group/sort`；
- `RemoteJournalStream` 对 opening cursor、prepend 连续性、gap repair 和并发 live entry 有明确所有权；
- page 的 projections baseline 在 opening snapshot 一次性建立，older page 只带 entries。

用户要求把 executor chat 对齐到这套**设计和接口**，而不是继续补 UI。

## 2. 目标 / 非目标

### 目标

1. 用 keyed NodeStore 取代 `ChatRow[]` 作为对话数据层。
2. 用 conversation group definition 产生 Turn process group，支持分页 prepend 和稳定 key。
3. 用 reference-shaped journal window 取代 `view/patch` 的整块覆盖。
4. 为 executor 的 `clock/tick` / Turn / approval / order / fill 建立确定的 Node 身份。
5. 保留 executor 的领域语义：Turn 由 clock tick 开启、没有 LLM/assistant、approval 在 composer 但对话里有非 placeholder 线程、详细/平衡/精简三档。
6. 页面、SSE、单测和 e2e 都能验收，不依赖 host 的 ui-chat bundle。

### 非目标

- 不复用官方 `ChatView` / composer / slot 绑定；executor 仍是自己的页面壳和交易 dock。
- 不引入官方 `user/message` / `assistant/step` / `tool/call` 语义；这些在 executor 日志里不存在。
- 不重写订单历史、成交历史、交易详情 tab。
- 不把 `portfolio`、账户汇总、行情全量投影逐页重算。
- 不做跨 executor session 的全局 journal。

## 3. 已定决策

| # | 决策 | 理由 | 放弃的方案 |
|---|---|---|---|
| D1 | executor 自建 reference-shaped conversation core；不 value-import 官方 ui-conversation/ui-chat | executor 没有 LLM 消息语义；官方是应用级 target，绑 host 服务与版本 | 直接复用官方 target：耦合高、composer/shell 不适用 |
| D2 | `clock/tick` 是 Turn 之外的边界 Node，代表上一轮 assistant 结果 + 下一轮 user 触发 | 与 `clock/tick → turn/start` 的日志顺序一致，且只渲染/计数一次 | 把 tick 归入某一轮：破坏边界语义 |
| D3 | opening snapshot 带完整 projections；older page 带 Chat baseline | 完整投影逐页重算太重；只带 entries 会让历史卡片缺状态 | 每页完整 projections / 每页零 baseline |
| D4 | 不伪造 assistant stream；用 `turnBaseline` 表示未闭合 Turn 的已提交前缀 | executor 没有 partial assistant；伪造会造成错误的状态机 | 造 assistant Node / 直接忽略 baseline |
| D5 | 详细模式不折 completed Turn；平衡/精简折 | 现有产品文档明确“详细都列出来”；对齐的是机制不是 mode 策略 | 照官方所有 mode 都折 |
| D6 | Node key 混合：生命周期用业务 id，单例用 seq | 分页 prepend 与 live append 都不能改变 key；action/order 需要跨事件合并 | 全部 seq / 全部业务 id |
| D7 | `turn-process` 是合成控制 Node；`turn/start+turn/end` 不直接当消息 | 与官方 TurnProcessNodeView 对应；折叠是整轮控制，不是行内 details | 保留 turn 行 + 另加 tick |
| D8 | Chat baseline = turns + openTurn + openActions + openOrders + activeApprovals + projectionAsOfSeq | 覆盖 page 首屏可能缺失的前缀状态，不带 portfolio/行情 | 只 turns / 全量投影 |
| D9 | SSE 改为 `opened` / `entry` 帧，history 仍走 unary GET | 需要 cursor、重连、并发 live entry 合并；view/patch 无法表达 | 保留 view/patch 在客户端模拟 |
| D10 | 核心放 `session-ui/src/conversation-core/`；ChatView 只做 renderer；shadow parity 后删旧 builder | 不新增包，纯模块可测；避免长期双实现 | 新包 / 长期兼容层 |
| D11 | Turn anchor = tick；同时保留 `turnSeq` | 导航和 page cut 都按 tick 边界；turn/start 只用于触发/状态 | 只锚 turn/start |
| D12 | 每个 Turn 的视觉是 header（tick）+ footer（turn-process fold control，有内容时才出现） | header 是 Turn 锚点；footer 是整轮折叠入口 | 单行控件 / 只画 turn-process |
| D13 | group 单层，Turn 内所有 low/normal process 行归一组；step 只是组内 Node；approval/user/error/high 在组外 | 现有产品是整轮折叠，不做 step drill-down | Turn→Step 两层 / 按类别分组 |
| D14 | host 用 prefix checkpoint 缓存 Chat baseline/turns；page 从最近检查点增量 fold | 长会话 O(n) 重放不可接受；checkpoint 只存 Chat 子集 | 每页全量 fold / 客户端推导 |
| D15 | 详细模式仍构建 group snapshot，只是 renderer 全展开/隐藏组头 | mode 是 presentation，不应重建 key/disclosure | 详细模式跳过分组 |
| D16 | wire 类型在 API 包；Node/Group/Journal 类型在 client core | host 只认识 events/baseline；client 组装不污染 API | 全放 API / 全放 client |
| D17 | 先 shadow parity，再删旧 `ChatRow` builder；开发期可用 query flag 切换，不进发布配置 | 降低一次性切换风险；验收数据/顺序而非视觉 | 直接切换 / 长期双跑 |
| D18 | 账户筛选只做 presentation visibility；NodeStore/Group 全量，group key 稳定；approval 永远不受筛选 | 过滤不重置 journal/scroll；避免 key churn | 筛选参与分组 / 重建 store |
| D19 | projection-only Node：`session-status`、`approval`、`account` 用合成 key，authority 是 projection；不重复生成 activity Node | approval 状态由 projection 决定；session/account 没有对应事件 | 全部 activity 化 / renderer 额外拼行 |

## 4. 核心模型


### 4.0 术语边界：executor Turn/Step ≠ Agent Turn/Step

- `turn/start`、`turn/end`、`step/start`、`step/end` 属于 **executor session 自己的 loop**；
  它们不是 agent session 的 Turn/Step，也不代表 LLM 正在思考。
- 一个 `clock/tick` 开启一个 executor Turn；Turn 内的 step 是 observe/action/dispatch 等执行步骤。
- 只有 `action/call.actor = 'agent'` 的动作才允许在对话里显示 Agent 身份；executor 的 step
  必须显示为 **执行器步骤**，不得出现 “Agent started step”。
- Node kind `step` 的 presentation category 是 `executor`，不是 `agent`。

### 4.1 分层

```
host API
  executor-session-api
    ├─ snapshot / history page
    └─ journal frames (SSE)
          │
client conversation-core (pure)
  ├─ event-to-node builder
  ├─ NodeStore (keyed source, order, location)
  ├─ group definition (turn process)
  ├─ journal window (cursor, generation, repair)
  └─ chat baseline / turn baseline
          │
session-ui
  └─ ChatView / TurnNavigator / history control / renderers
```

`conversation-core` 不 import React，不读 DOM，不直接 fetch；只接受 entries、baseline 和 page fetcher 注入。

### 4.2 Node kinds

- `clock-tick`：Turn 边界（tick 是上一轮 assistant 结果 + 下一轮 user 触发）
- `turn-process`：整轮控制（turn、trigger、start/end、reason、计数）
- `step`
- `action`（call/result/rejected 合并）
- `order`（intent/submitted/ack/partial/filled/canceled/rejected/expired/unknown 合并）
- `fill`
- `approval`（projection-backed）
- `account`（projection-backed 汇总卡）
- `reconcile`
- `system`（session/clock/connection/status）
- `error`

### 4.3 Node key

| 来源 | key | anchor |
|---|---|---|
| tick | `tick:<tickSeq>`，tickSeq 从紧随的 `turn/start.trigger.tickSeq` 回填；缺失时 `tick:seq:<seq>` | tick seq |
| turn process | `turn-process:<turn>` | tick anchor |
| step | `step:<turn>:<step>` | step seq |
| action | `action:<actionId>` | 第一次 call seq |
| order | `order:<clientOrderId>` | 第一次 order seq |
| fill | `fill:<fillId>` | fill seq |
| approval | `approval:<actionId>` | 最早 risk/assess seq；没有则 baseline seq |
| account | `account:<executorId>:<accountId>` | 0 / 初始快照 |
| 单例 | `event:<seq>` | seq |

生命周期 Node 由最后一次写入合并，`anchorSeq` 保留第一次出现位置。所有 key 在 prepend 后保持稳定；不允许用数组索引或当前页首行作为身份。

### 4.4 Tick 边界与 Turn 视觉

一次 tick 的日志顺序：

```
clock/tick
turn/start { turn, trigger:{kind:'clock',tickSeq} }
step/start ...
turn/end
```

- `clock-tick` 是 Turn 外 Node，不进入 process group。
- 它是 Turn 的**header**：`Turn N · 时间 · trigger · cause/barCount`。
- `turn-process` 是 **footer**：只在有 process 内容时出现，负责整轮折叠；详细模式下显示但不可折。
- `turn/start`/`turn/end` 合并进 `turn-process` 的 data；不再单独生成消息行。
- `tickSeq` 不在 `clock/tick` payload 里，host 构建 Turn outline 时按 `turn/start.trigger.tickSeq` 回填；缺失时 fallback 到 tick seq。

### 4.5 Group definition

- 只按 Turn 分组，单层。
- 组内成员：Turn 内 `step/action/order/fill/account/system/reconcile` 等 low/normal process Node。
- 组外：`clock-tick`、`turn-process`、`approval`、user/high/error Node。
- 空 tick/heartbeat Turn 也产生一个组（类别 system/heartbeat）。
- group key 必须按官方 `extendedGroup` 规则复用：旧组成员必须完整地成为新组的连续后缀，否则新 key。
- 详细模式仍构建 group snapshot；renderer 展开所有成员并隐藏组头/组体切换。
- 账号筛选不参与 group 成员资格；组头计数按可见成员。

### 4.6 Chat baseline

```ts
interface ExecutorChatBaseline {
  projectionAsOfSeq: number
  turns: readonly ExecutorTurnView[]
  openTurn: ExecutorOpenTurnBaseline | null
  openActions: readonly ExecutorActionBaseline[]
  openOrders: readonly ExecutorOrderBaseline[]
  activeApprovals: readonly ApprovalView[]
}
```

- **Opening snapshot**：完整 `ExecutorSessionView` projections + `chatBaseline`。
- **Older page**：entries + `chatBaseline`（不重算 portfolio/market）。
- `openTurn` 不是 assistant stream，是 `turn/start` 之后尚未闭合的已提交前缀。
- `activeApprovals` 的 authority 是 projection；`risk/assess` 只提供 anchor/reason。

### 4.7 Journal protocol

`GET /executor-sessions/:id/stream?fromSeq=...`（SSE）发送：

```ts
type ExecutorJournalFrame =
  | {
      type: 'opened'
      cursor: number
      entries: readonly ActivityEventView[]
      hasMore: boolean
      projections: ExecutorProjectionsBaseline
      chatBaseline: ExecutorChatBaseline
    }
  | {
      type: 'entry'
      entry: ActivityEventView
    }
```

- `opened` 是 tail window；cursor 是最后一条 entry 的 seq。
- 重连时服务端重新 `opened`；客户端 JournalWindow 比对 cursor：
  - overlap：只接受 `seq > 当前 cursor` 的 entry；
  - gap：unary `GET history` 读 page，补齐后让排队 live entry 继续；
  - 旧于当前窗口：忽略。
- 不再发 `view/replace` / `view/patch`；投影变化通过 entry 的 seq 和 baseline 重新 fold。
- `history` page 请求保持 unary，新增 `throughSeq`/`beforeSeq` 和 `ChatBaseline`；`loadThrough` 走同一 page。

### 4.8 JournalWindow

纯客户端状态机，职责：

- 持有连续 `entries`、`firstSeq/lastSeq`、`hasMore`、generation；
- 单飞 page 请求，一页最多一个 pending；
- page 请求期间 live entry 进入 queue，不直接改窗口；
- page 返回后先校验 tail 连续，再 prepend/consume；live queue 合并；
- gap 时按 cursor 向后读 page，直到接上当前 head 或历史耗尽；
- 错误状态保留窗口，可 retry；不静默丢洞。

### 4.9 账户筛选

- NodeStore 永远保存全量窗口；group definition 也按全量成员计算 key。
- renderer 按 `selectedAccountIds` 隐藏可见 Node；无 accountId 的 system Node 保留；approval 永远保留。
- 组头计数只数可见成员；切换筛选不重置 journal、跳页、scroll anchor 或 group disclosure。

### 4.10 Page baseline 的 host 计算

- 每个 session 维护按 lastSeq 失效的 `turns` outline 缓存。
- 按事件数维护 Chat baseline checkpoint（建议 256/512 条），LRU 限每 session/全局。
- page 从最近 checkpoint 增量 fold 到 `beforeSeq`；没有 checkpoint 时从 0 fold。
- 只缓存 Chat 子集；不缓存 portfolio/market/账户汇总。
- checkpoint 的结构与 expiry 必须可通过单测重建；缓存 miss 仍必须产生正确 page，只是慢。

## 5. UI 契约

- Turn header：tick Node；TurnNavigator 锚 tick。
- Turn footer：`turn-process`；有 process 内容才显示；详细模式禁用折叠。
- Process group：单层；组头显示分类摘要；组体限高内部滚动；`approval/user/error/high` 在组外。
- 历史控制：`more/loading/processing/error/start` 五态；complete 窗口隐藏；输入按住时 more，松开后 processing。
- 回底：只要不在跟随 tail 就显示；带 unread 时文案附加计数。
- TurnNavigator：固定间距 tick rail，loaded/unloaded 均可见；preview 显示 Turn/状态；窄容器隐藏。
- 模式：
  - detailed：不折 Turn；process 全展开；Turn footer 显示但不可折。
  - balanced：折 low/normal process；保留关键节点；默认。
  - compact：只留必要节点/状态点。
- 账户筛选是 visibility，不是数据重载。

## 6. 迁移

1. **Wire first (dark)**：API 增加 `ExecutorTurnView`、`ExecutorChatBaseline`、journal frames；旧 snapshot/view patch 保留到 Chat 切换完成。
2. **Shadow builder**：同一窗口同时构建旧 `ChatRow[]` 与新 NodeSnapshot；比较 Node 顺序/id/visibility/group membership；不比较视觉。
3. **JournalWindow**：接入 `opened/entry`，重连/gap/repair 单测；旧 `executor-session-history` 保留为历史 page fetcher。
4. **Switch ChatView**：ChatView 改吃 NodeStore/GroupSnapshot；旧 builder 变成 adapter 仅用于 shadow；TurnNavigator/history control 已有行为迁移。
5. **Delete old**：e2e 与 shadow 全部绿后删旧 `ChatRow` 构建/本地分页路径；不保留发布期双实现。

开发期可用 query flag 切换 shadow/新模型；不进入用户配置。

## 7. 验收

### 单测

- Node key 合并：action call/result、order 全生命周期、approval decision、tick 边界。
- Group：Turn 内单层、空 tick、approval/high 组外、prepend 后 `extendedGroup` key 稳定、模式不影响 key。
- Journal：opening overlap、gap repair、page 期间 live entry queue、连续性失败、retry、reconnect。
- Baseline：checkpoint 与从头 fold 的结果一致；open action/order/approval 跨页恢复。
- 账户筛选：group key 不变、计数按可见、approval 不过滤、scroll 不重置。

### 真 e2e

- 50+ tick、6+ Turn；page/loadThrough；TurnNavigator 跳最早 Turn。
- 重连制造 tail gap，确认补洞后无重复/无空洞。
- 空 tick / heartbeat Turn、审批在折叠外、detail/balanced/compact。
- 账户筛选、tab 切换 scroll 恢复、历史五态、回底。
- 截图只作为视觉证据，不替代数据断言。

### 性能/边界

- 长会话（至少 10k events / 200 Turns）page 首屏与 loadThrough 不出现整段 O(n) 卡死；checkpoint 命中可观测。
- 500 tick/page 上限、无进展、断页、服务端 500、重连循环都要有终态和可重试文案。

## 8. 明确不做

- 官方 ChatView / Markdown / composer / slots 的复用。
- LLM assistant stream、token usage、tool call 语义。
- 跨 session 聚合 journal。
- 把 portfolio/账户汇总做成逐页 projection baseline。
- 用账户筛选重建 NodeStore 或重置 journal。

## 9. 难以回退的决策

1. **D1**：自建 core 会把 Node/Group/Journal 的所有权固定在 executor 包内；以后改回 host 复用需要重写 wire 和 renderer 接口。
2. **D2**：tick 作为边界 Node 决定 Turn 归属、page cut、TurnNavigator anchor 和 group 树；改回“tick 归下一轮”会改变 page 边界与导航。
3. **D6**：key 规则一旦落库/进入 e2e，分页 prepend 的稳定性和 disclosure 保存都依赖它；改 key 会重置用户折叠状态。
4. **D9**：`opened/entry` 替换 `view/patch` 是 wire 断代；旧客户端/页面需要同时切换。
5. **D14**：checkpoint 格式进入 host cache；改格式需要重建缓存。

## 10. 下一步

- 本文件确认后，用 `/to-spec` 转成实现 spec，再由 `/to-tickets` 切分为可执行 ticket。
- 不在本文件阶段改代码。
