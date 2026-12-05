# Executor Chat List & Dock Interaction — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 把 `docs/invest/ui-next.html` 的运行日志列表落到 `dsh-invest-executor-session-ui`，只实现 chat 列表本身以及 chat 列表与底部 dock 的交互。

**Architecture:** 继续使用现有 `ExecutorSessionView` / conversation snapshot，不新增后端字段。`ChatRow` 补齐轮次触发、结束时间与运行期计数，`ChatView` 用两行轮次头、角色头像和底部运行行重排列表；审批摘要复用 action-ui 的 `ApprovalThread`，通过回调把“去底部处理”接到 composer 席位。`SessionHeader`、顶部运行状态条、场景选择器、演示用 tick 文案不进入实现范围。

**Tech Stack:** React 18、TypeScript、Vitest + jsdom、现有 `SESSION_UI_CSS` 容器查询。

**Spec:** `docs/invest/ui-next.html`

## Global Constraints

- 只改 `packages/client/dsh-invest-executor-session-ui`；不改 `ExecutorSessionView`、投影、轮询、SSE。
- 不实现 `SessionHeader` 的运行状态、tick 文案、`主路径` 场景选择器。
- `ChatView` 的滚动、历史窗口、折叠、turn navigator、node renderer 注册表保持现有行为。
- 文案只进 `i18nZh.ts` / `i18nEn.ts`；组件不写中文字面量。
- 样式只进 `SESSION_UI_CSS`；顶层选择器以 `.dsh-invest-executor-session` 开头；响应式只用 `@container`。
- 不做防御性测试；只测当前行为。
- 每个任务独立跑 `pnpm --filter dsh-invest-executor-session-ui exec tsc --noEmit -p tsconfig.json` 和对应 vitest 文件，最后跑整包 vitest。
- 在 `main` 上直接改；只提交本计划涉及的文件。

## File Structure

| 文件 | 职责 |
|---|---|
| `src/chat-turn-header.tsx` | 轮次头：触发行、状态/时间行、折叠按钮、待办角标 |
| `src/chat-avatar.tsx` | 角色头像：执行器/操作者/审批/对账/Agent/交易所/会话 |
| `src/chat-row-model.ts` | `ChatRow` 的轮次触发、结束时间、计数 |
| `src/chat-row-view.tsx` | 行 anatomy、头像、审批摘要的 dock 入口 |
| `src/ChatView.tsx` | 轮次头接入、运行行、审批/ dock 回调透传 |
| `src/SessionShell.tsx` | 把 dock 打开/切 tab/聚焦审批传给 ChatView |
| `src/styles.ts` | 列表、头像、轮次头、运行行、dock 链接样式 |
| `src/i18nZh.ts` / `src/i18nEn.ts` | 新增标签 |
| `tests/chat-turn-header.spec.tsx` | 轮次头行为 |
| `tests/chat-row-view.spec.tsx` | 头像/审批入口 |
| `tests/chat-running.spec.tsx` | 运行行 |
| `tests/approval-dock-link.spec.tsx` | chat → dock 回调 |

## Task 1: 轮次数据

**Files:** `src/chat-row-model.ts`, `tests/chat-row-model.spec.ts` (or existing model specs)

- [x] 给 `ChatRow` 增加 `turnCause?: 'schedule' | 'bar' | string`、`turnBars?: number`、`turnEndTime?: number`。
- [x] `cycle/start` 写入 `turnCause` / `turnBars`；`mergeTurnRows` 把最后一个 turn 事件的 `time` 写入 `turnEndTime`（只有 `turnClosed === true`）。
- [x] 测试：start 行有 cause/bars；closed 合并行有 endTime；open 行没有 endTime。

## Task 2: 两行轮次头

**Files:** `src/chat-turn-header.tsx`, `src/ChatView.tsx`, `src/i18nZh.ts`, `src/i18nEn.ts`, `src/styles.ts`, `tests/chat-turn-header.spec.tsx`

- [x] 新组件 `ChatTurnHeader`，props：`row`、`t`、`open`、`collapsible`、`status`、`pending`、`onToggle`、`onHeaderAnchor`。
- [x] 第一行：触发标签 + cause 文案 + bars；没有 cause 时退回 `row.title`。
- [x] 第二行：状态（进行中/已完成/失败）、`HH:MM–HH:MM`、`用时 X`；进行中不显示用时，显示审批/对账角标。
- [x] 头部不显示轮次序号/「第几轮」；`turn` 行 title 不再渲染。
- [x] `ChatView.renderTurnControl` 和 tick header 都改用 `ChatTurnHeader`；折叠按钮保留 `aria-expanded` 与现有 fold 行为。
- [x] 测试：两行文本、无「第 1 轮」、进行中无「用时」、审批/对账角标、折叠点击回调。

## Task 3: 运行行

**Files:** `src/ChatView.tsx`, `src/styles.ts`, `tests/chat-running.spec.tsx`

- [x] `ChatRunningRow` 改为 loader + `执行器正在执行` + 计时；不再带「第 N 轮」。
- [x] 运行行挂在当前 open turn 的末尾；`data-chat-running` 保留。
- [x] 计时每秒更新；`view.status !== 'running'` 时整行消失。
- [x] 测试：文本、计时、无轮次号、非 running 消失。

## Task 4: 角色头像与行 anatomy

**Files:** `src/chat-avatar.tsx`, `src/chat-row-view.tsx`, `src/styles.ts`, `tests/chat-row-view.spec.tsx`

- [x] `ChatAvatar` 按 `row.kind` 输出执行器（终端提示符）、Agent（星芒）、审批（盾）、对账（天平）、交易所（建筑）、会话（电源）、用户（用户）。
- [x] `ChatRowView` 的行首放头像；审批/对账行复用头像，不再用文字徽标。
- [x] 行仍是现有 bubble/aside 结构，不改 node renderer、不改 ApprovalThread 内部。
- [x] 测试：每种 kind 有 `data-chat-avatar` 与对应 role；无文本字形。

## Task 5: Chat 与 dock 的交互

**Files:** `src/ChatView.tsx`, `src/chat-row-view.tsx`, `src/SessionShell.tsx`, `src/i18nZh.ts`, `src/i18nEn.ts`, `src/styles.ts`, `tests/approval-dock-link.spec.tsx`

- [x] `ChatView` 增加可选 `onOpenDock?(tab: 'order' | 'positions' | 'orders'): void`、`onFocusApproval?(): void`。
- [x] 审批摘要底部加「去底部审批」按钮，只在 `outcome === undefined` 时出现；点击调用 `onFocusApproval`。
- [x] 订单/持仓相关行如果有「查看挂单 / 查看持仓」入口，调用 `onOpenDock`；没有现成入口就不新造。
- [x] `SessionShell` 传入：`onFocusApproval` 聚焦/滚动 composer 席位；`onOpenDock` 调 `onUi({type:'select-tab',tab})` + `onUi({type:'open'})`。
- [x] 审批 composer 已经接管 dock，保持 `ComposerDock hidden` 规则，不改。
- [x] 测试：审批 pending 时按钮存在、点击回调；已决定时不渲染按钮。

## Task 6: 验证

- [x] `pnpm --filter dsh-invest-executor-session-ui exec tsc --noEmit -p tsconfig.json`
- [x] `pnpm --filter dsh-invest-executor-session-ui exec tsc --noEmit -p tsconfig.tests.json`
- [x] `pnpm --filter dsh-invest-executor-session-ui exec vitest run`
- [x] 只提交本计划涉及的文件；`git diff --stat` 确认。
