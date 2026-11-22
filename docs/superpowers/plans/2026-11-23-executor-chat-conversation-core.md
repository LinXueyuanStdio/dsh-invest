# Executor Chat Conversation Core — 实现计划

- **Design:** [2026-11-22-executor-chat-conversation-design.md](../specs/2026-11-22-executor-chat-conversation-design.md)
- **Decision:** [D-45](../../architecture/26-executor-chat-conversation.md#d-45)
- **Status:** In progress
- **验收总则:** 每个任务先写失败测试，再实现；ticket 内只跑相关测试，最后跑真实 e2e。

## Task 1: Projection-only Node + Chat baseline 消费

**问题:** `session-status`、`approval`、`account` 仍由 ChatView 用 view 额外拼行；baseline 的 openActions/openOrders/activeApprovals 没有进入 NodeStore。

**文件**

- Modify `packages/client/dsh-invest-executor-session-ui/src/conversation-core/types.ts`
- Modify `packages/client/dsh-invest-executor-session-ui/src/conversation-core/build-nodes.ts`
- Modify `packages/client/dsh-invest-executor-session-ui/src/conversation-core/conversation-controller.ts`
- Modify `packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx`
- Tests: `tests/chat-projection-nodes.spec.ts`

**步骤**

1. 给 `ExecutorConversationSnapshot` 增加 `baseline?: ExecutorChatBaseline` 和 projection-only 输入（当前 `view` 由 page 传入，core 不依赖 view 的 React 类型）。
2. Node 类型增加 `source: 'activity' | 'projection'`；`buildExecutorNodes` 接受 `projectionNodes`：
   - `session:<executorSessionId>` (anchor 0)
   - `approval:<actionId>` (anchor = risk/assess seq，否则 baseline seq)
   - `account:<executorId>:<accountId>` (anchor 0)
3. 这些 Node 不进入 group；approval 永远不被账户筛选。
4. ChatView 不再额外拼 session/approval/account 行；改为从 Node 渲染。
5. baseline 的 `openActions/openOrders/activeApprovals` 转换成 Node seed，page 从 journal opened/history 把 baseline 传给 controller。
6. 先写失败测试：projection Node key/顺序、approval 不进 group、baseline open action/order/approval 在 NodeStore 中可见、ChatView 不重复。

**验收:** core 测试 + page 测试 + e2e 审批/状态不重复。

## Task 2: Journal 生命周期 + checkpoint

**问题:** page 只订阅一次 journal，error 后不重连；baseline 每页从头 fold。

**文件**

- Modify `packages/dsh-invest/src/client/executor-session-page.tsx`
- Modify `packages/client/dsh-invest-executor-session-ui/src/conversation-core/journal-window.ts`
- Add `packages/client/dsh-invest-executor-session-ui/src/conversation-core/journal-supervisor.ts`
- Modify `packages/api/dsh-invest-executor-api/src/chat-baseline.ts` / `api.ts`
- Tests: journal supervisor, API baseline cache.

**步骤**

1. `JournalSupervisor`: opened/entry/error/retry/backoff；连续 3 次失败后降级轮询/快照；页面 unmount 取消。
2. JournalWindow 暴露 `fail/retry`，保留窗口；reconnect opened 走 overlap/gap/repair。
3. Host baseline cache：per-session lastSeq + checkpoint（建议 256 事件）；page baseline 从最近 checkpoint 增量 fold；cache 失效/上限测试。
4. 失败测试覆盖：断线后重连补洞、重复 entry 去重、checkpoint 与从头 fold 等值、10k page baseline 时间边界。

**验收:** journal e2e（断线/恢复）+ API 单测 + page baseline 性能。

## Task 3: Keyed renderer / seats（删除 ChatRow adapter）

**问题:** ChatView 仍 per-node `buildChatRows`，不是 reference 的 keyed node seat。

**文件**

- Add `conversation-core/node-seat.ts`
- Modify `ChatView.tsx`
- Delete per-node `ChatRow` adapter path after parity
- Tests: `tests/chat-node-seat.spec.tsx`

**步骤**

1. 定义 `NodeSeat`：每个 key 订阅 `node.source(key)`；renderer by kind。
2. 迁移现有 cards：turn header/turn-process/step/action/order/fill/approval/session/account/reconcile/system/error。
3. 保留旧 `ChatRow` 只作为 fallback 直到 parity；shadow 比较 Node/order/group 与旧 rows。
4. 先写失败测试：source 只通知对应 key、prepend 不 remount、approval/account 不重复、turn header/footer 各一次。

**验收:** content tests + e2e screenshot + prepend 稳定性。

## Task 4: TurnNavigator / scroll reading

**问题:** rail 仍是简化列表；scroll memory 是 sessionStorage；active turn/reading 简化。

**文件**

- Modify `ChatView.tsx`
- Modify `chat-history-scroll.ts`
- Add `use-chat-reading` 等价纯模块（若需要）
- Tests: rail active/busy/preview, semantic restore, 2-screen/500ms, back-to-bottom.

**步骤**

1. TurnNavigator 固定 pitch + virtual window（小规模可不用 virtual）、preview、active/busy、focus。
2. scroll memory 改为 `{anchorKey, anchorTop, scrollTop}` 的 session-owned map；group header anchor；tab switch restore。
3. 历史控制保持五态/held/processing；回底 always when not following。
4. 测试：切 tab 恢复、组内滚动、anchor prepend、reduced motion。

**验收:** e2e scroll/rail + unit。

## Task 5: Visual + e2e + acceptance

**问题:** Turn header/footer、mini rows、approval composition 与 mock 有差距。

**文件**

- `ChatView.tsx`, `styles.ts`, `i18nZh/En.ts`
- `e2e/trading/36-chat-history.spec.ts`

**步骤**

1. 对齐 `docs/invest/ui.html` 的 `.turn-sep` / `.chat-mini` / `.chat-line` / `.chat-load` / approval。
2. 增加 e2e：empty tick、heartbeat、approval decision、account filter、reconnect、10k 慢会话（可选）。
3. 跑 focused tests、build、10k perf、real e2e。
4. 删除不再使用的旧 `buildChatRows` / `chat-fold` 路径（若已被 NodeSeat 取代）。

**最终验收**

- NodeStore/Group/Journal/Baseline 有单测与 shadow parity。
- 10k events / 200 Turns 的 core 和 page baseline 有边界证据。
- 真实 e2e 通过并保存截图。
- 设计文档/D-45 与实现一致；specs/plans 提交。
