# Executor Session UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the five-tab executor-session shell, the account filter, the three-mode chat, the four-KPI trade view, flat order/fill records, and the collapsible product-aware composer dock.

**Architecture:** `state.ts` is the only UI state (pure reducer + selectors); `SessionShell` renders header/tabs/body/dock; `views.tsx` maps the API view + UI state to the three dock panes and the five body views; `ChatView`/`TrajectoryView`/`TradeView`/`RecordsView` are read-only presentations. Data comes only from `ExecutorSessionView` and callbacks; this package never calls the API and never reads a session log.

**Tech Stack:** TypeScript 7, React 18, Vitest 3 + jsdom, `react-dom/server` + `react-dom/client`, workspace packages `dsh-invest-executor-api`, `dsh-invest-executor-ticket`, `dsh-invest-executor-action-ui`.

**Spec:** `docs/invest/index.html` §05.0–§05.7, `docs/invest/ui.html`, `docs/invest/user_needs.md` 06/08/10/13/14/15/16/19/20/21/23/24/25.

## Global Constraints

- 示例 executorId 必须沿用现有 `<mode>:<venue>:<marketType>[:<timeframe>]` 范式：`paper:binance:usdm`、`paper:binance:spot`、`live:longbridge:stock`、`paper:huatai:stock`；不要用 `e1` / `exec-*` / `executor-*` 这类合成 id。
- Five view tabs, in order: 对话 / 轨迹 / 交易详情 / 订单历史 / 成交历史. No numeric counts, no live/seq/venue metadata in the tab strip; only a label and a 2px active underline.
- The account filter sits immediately after the title, multi-selects, filters 对话 / 交易详情 / 订单历史 / 成交历史, and **never** changes the executor selection.
- Chat has three modes: `detailed` / `balanced` / `compact`; default `balanced`. The 对话 text switches the tab; the separate chevron opens the mode menu. Neither triggers the other.
- Composer body is above the bottom header; collapsed body height is 0 with a 240ms transition. The fold button, the collapsed card, and the header blank area toggle; clicking the ticket/body or the executor picker does not.
- A bottom tab click while collapsed auto-expands **and** switches in one reducer action (one render, one open).
- The executor picker always has ≥1 selection; the last selected item cannot be unchecked; select-all is `checked` when all are selected, `indeterminate` when partial, and clearing all keeps the first declared executor.
- Pending approval lives in the 下单 pane (yellow dot on the tab); the chat shows one merged thread. After 下单 or a decision the composer collapses and the ticket must not mount until the user expands again.
- Trade details has exactly four KPIs (组合权益 / 未实现盈亏 / 敞口 / 挂单·审批) and an equity placeholder; no positions/orders.
- Order history and fill history are flat rows with four filters each; no card-in-card, no table.
- Responsive: 1440 / 1024 / 390 have no horizontal overflow; ≤1000 hides the main agent column, ≤560 wraps the title, scrolls tabs horizontally, and stacks the ticket (book below submit). All rules are container queries, never viewport media queries.
- Touch targets ≥40px, inputs ≥16px, no autofocus.
- `sessionView()` fills every required `ExecutorSessionView` field, including `clock: ClockView` (plan 10 declares it as required, not optional). No UI surface in this plan reads clock; the fixture carries the seven clock fields only so the package typechecks against the API wire contract.

## Review Focus

- Removing the last executor is impossible at both the picker (disabled input) and the reducer (no-op).
- A collapsed tab click expands once and switches exactly once; clicking the dock body never toggles.
- The approval decision render contains neither 待审批 nor the ticket, so no form flashes before collapsing.
- The account filter must not hide a live approval: approvals are never filtered by account/executor selection.
- A mode change returns the chat to the newest page; programmatic scroll-to-bottom must not trigger "load earlier".
- At 390 the composer header stays one row (fold + scrollable tabs + picker) and the ticket is one column.

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `packages/client/dsh-invest-executor-session-ui/package.json` | plan 00 skeleton + `dependencies` on `dsh-invest-executor-api`, `dsh-invest-executor-ticket`, `dsh-invest-executor-action-ui` (`workspace:*`), React peers/devDeps | — | — |
| `.../tsconfig.json` | `jsx: react-jsx`, DOM libs, includes `src/**` + `tests/**` | — | — |
| `.../vitest.config.ts` | plan 00's jsdom project; this plan adds `setupFiles: ['tests/setup.ts']` (which sets the act flag and clears `document.body` after each test, because menus portal to `body`) | — | — |
| `src/state.ts` | types, `createSessionUiState`, `reduceSessionUi`, `executorPickerState`, account selectors | `dsh-invest-executor-api` (types) | `ChatMode`, `SessionView`, `DockTab`, `SessionUiState`, `SessionUiAction`, `createSessionUiState`, `reduceSessionUi`, `ExecutorPickerState`, `executorPickerState`, `visibleAccountIds` |
| `src/labels.ts` | `executorLabel`, `kindLabel`, status labels | — | `executorLabel`, `kindLabel`, `SESSION_STATUS_LABEL` |
| `src/SessionHeader.tsx` | title, account filter, session badge, utilities slot | `src/state.ts`, `src/labels.ts` | `AccountFilterProps`, `AccountFilter`, `SessionHeaderProps`, `SessionHeader` |
| `src/ViewTabs.tsx` | five tabs + pause/stop + chat mode menu | — | `ViewTabsProps`, `ViewTabs` |
| `src/ExecutorPicker.tsx` | multiselect + select-all + §indeterminate | `src/state.ts`, `src/labels.ts` | `ExecutorPickerProps`, `ExecutorPicker` |
| `src/ComposerDock.tsx` | body/bar geometry, fold + auto-expand tabs | `src/state.ts`, `src/ExecutorPicker.tsx` | `ComposerDockProps`, `ComposerDock` |
| `src/views.tsx` | `buildDockViews` + `pendingApprovalOf` | api, ticket, action-ui, `src/state.ts` | `DockOrderKind`, `DockViews`, `pendingApprovalOf`, `buildDockViews` |
| `src/ChatView.tsx` | rows, three modes, pagination, natural language | `src/state.ts`, `dsh-invest-executor-action-ui` | `ChatRow`, `buildChatRows`, `ChatViewProps`, `ChatView` |
| `src/TrajectoryView.tsx` | deterministic action ledger | `src/state.ts` | `TrajectoryViewProps`, `TrajectoryView` |
| `src/TradeView.tsx` | exactly four KPIs + equity placeholder | — | `TradeViewProps`, `TradeView` |
| `src/RecordsView.tsx` | flat order/fill rows + four filters | `dsh-invest-executor-api` | `RecordKind`, `RecordFilters`, `filterOrders`, `filterFills`, `RecordsViewProps`, `RecordsView` |
| `src/SessionShell.tsx` | the four-part skeleton | all of the above | `SessionShellProps`, `SessionShell` |
| `src/styles.ts` | `SESSION_UI_CSS` + `ensureSessionUiStyles()` | DOM only | `SESSION_UI_CSS`, `ensureSessionUiStyles` |
| `src/index.ts` | barrel | all | all names above |
| `tests/helpers.ts` | session view fixture (including the required `ClockView`) + mount kit | api | `sessionView()`, `executor()`, `account()`, `mount`, `flush` |
| `tests/state.spec.ts` | Task 1 | | |
| `tests/header-tabs.spec.tsx` | Task 2 | | |
| `tests/composer.spec.tsx` | Task 3 | | |
| `tests/views.spec.tsx` | Task 4 | | |
| `tests/content.spec.tsx` | Task 5 | | |
| `tests/responsive.spec.tsx` | Task 6 | | |

---

### Task 1: Pure UI state reducer and selectors

**Files:**
- Modify: `packages/client/dsh-invest-executor-session-ui/package.json` (workspace dependencies + React peers/devDeps; schema from plan 00)
- Modify: `packages/client/dsh-invest-executor-session-ui/vitest.config.ts` (add `setupFiles: ['tests/setup.ts']`; plan 00 already set the jsdom project and `tests/**/*.spec.{ts,tsx}`)
- Create: `packages/client/dsh-invest-executor-session-ui/tests/setup.ts`
- Create: `packages/client/dsh-invest-executor-session-ui/src/state.ts`
- Create: `packages/client/dsh-invest-executor-session-ui/src/labels.ts`
- Create: `packages/client/dsh-invest-executor-session-ui/src/index.ts`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/state.spec.ts`

**Interfaces:**
- Produces:

```ts
import type { ExecutorSessionView, ExecutorView } from 'dsh-invest-executor-api'

export type ChatMode = 'detailed' | 'balanced' | 'compact'
export type SessionView = 'chat' | 'trajectory' | 'trade' | 'history' | 'fills'
export type DockTab = 'order' | 'positions' | 'orders'

export interface SessionUiState {
  readonly executorIds: readonly string[]
  readonly accountIds: readonly string[]
  readonly selectedExecutorIds: readonly string[]
  readonly selectedAccountIds: readonly string[]
  readonly collapsed: boolean
  readonly dockTab: DockTab
  readonly activeView: SessionView
  readonly chatMode: ChatMode
  readonly pendingApproval: boolean
  readonly pendingApprovalIds: readonly string[]
  readonly decidedApprovalIds: readonly string[]
}

export type SessionUiAction =
  | { readonly type: 'toggle-collapse' }
  | { readonly type: 'open' }
  | { readonly type: 'close' }
  | { readonly type: 'select-tab'; readonly tab: DockTab }
  | { readonly type: 'select-view'; readonly view: SessionView }
  | { readonly type: 'toggle-account'; readonly id: string }
  | { readonly type: 'select-all-accounts' }
  | { readonly type: 'toggle-executor'; readonly id: string }
  | { readonly type: 'select-all-executors' }
  | { readonly type: 'clear-all-executors' }
  | { readonly type: 'set-chat-mode'; readonly mode: ChatMode }
  | { readonly type: 'approval-pending'; readonly actionId: string }
  | { readonly type: 'approval-decided'; readonly actionId: string }
  | { readonly type: 'order-submitted' }

export interface CreateSessionUiStateOptions {
  readonly executorIds: readonly string[]
  readonly accountIds?: readonly string[]
  readonly pendingApprovalIds?: readonly string[]
}
export function createSessionUiState(options: CreateSessionUiStateOptions): SessionUiState
export function reduceSessionUi(state: SessionUiState, action: SessionUiAction): SessionUiState
export interface ExecutorPickerState {
  readonly checked: boolean
  readonly indeterminate: boolean
  readonly selectedCount: number
  readonly total: number
  readonly label: string
}
export function executorPickerState(state: SessionUiState, executors: readonly ExecutorView[]): ExecutorPickerState
export function visibleAccountIds(state: SessionUiState): readonly string[]
export function executorLabel(executor: Pick<ExecutorView, 'pluginId' | 'kind'>): string
export function kindLabel(kind: string): string
export const SESSION_STATUS_LABEL: Readonly<Record<string, string>>
```

Rules pinned by the tests:
1. `createSessionUiState` throws `new Error('executorIds must not be empty')` for `[]`; `selectedExecutorIds = [executorIds[0]]`, `selectedAccountIds = accountIds ?? []`, `collapsed: false`, `dockTab: 'order'`, `activeView: 'chat'`, `chatMode: 'balanced'`.
2. `toggle-executor` on a selected id with length 1 is a **no-op**; otherwise toggles; the result is always filtered to `executorIds` order (declaration order, not click order).
3. `clear-all-executors` keeps `[executorIds[0]]`; `select-all-executors` restores all in declared order.
4. `select-tab` sets `dockTab` and `collapsed: false`; `select-view` only sets `activeView`; neither touches the executor/account sets.
5. `toggle-account` never touches the executor set; `select-all-accounts` selects all declared accounts.
6. `approval-pending` adds the id, sets `pendingApproval: true`, does **not** auto-expand; it is ignored if the id is already decided.
7. `approval-decided` removes the id from pending, appends it to `decidedApprovalIds` (unique), sets `pendingApproval` from the remaining pending list, and sets `collapsed: true`.
8. `order-submitted` sets `collapsed: true`.
9. Reducer is pure: never mutates the input, returns the same object for a no-op only when nothing changed (it is fine to return a new object; arrays that did not change are reused).

- [ ] **Step 1: Write the failing test**

`tests/setup.ts`:

```ts
import { afterEach } from 'vitest'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
afterEach(() => { document.body.replaceChildren() })
```

`tests/helpers.ts` is the one fixture every spec in this package uses; write it first:

```ts
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type {
  AccountView, ActionView, ApprovalView, ExecutorSessionView, ExecutorView, InboxView,
} from 'dsh-invest-executor-api'

export function executor(id: string, pluginId: string, kind: string, accountId: string, mode: 'paper' | 'live' = 'paper'): ExecutorView {
  return { executorId: id, pluginId, kind, mode, accountId, venue: pluginId, health: 'ok' }
}

export function account(id: string, executorId = id, currency = 'USDT', equity = '1000'): AccountView {
  return { accountId: id, executorId, label: executorId, mode: 'paper', venue: executorId, equity, currency }
}

function actionView(executorId: string, accountId: string, kind: string, pluginId: string, mode: 'paper' | 'live'): ActionView {
  return {
    actionId: `act-order-${executorId}`, name: 'order.place', owner: 'executor',
    inputSchema: { type: 'object' }, riskClass: 'write',
    target: { kind: 'executor', executorId, accountId }, executorId, accountId,
    available: true, kind, pluginId, mode,
    capabilities: { instruments: [{ symbol: kind === 'perp' || kind === 'spot' ? 'BTCUSDT' : kind === 'hk' ? '0700.HK' : '600519.SH' }] },
  }
}

export function sessionView(): ExecutorSessionView {
  const executors = [
    executor('e1', 'binance', 'perp', 'a1'),
    executor('e2', 'binance', 'spot', 'a2', 'live'),
    executor('e3', 'longbridge', 'hk', 'a3', 'live'),
  ]
  const accounts = [account('a1', 'e1'), account('a2', 'e2'), account('a3', 'e3', 'HKD', '42500')]
  const inbox: InboxView[] = [
    { actionId: 'act-1', name: 'order.place', status: 'settled', result: 'accepted', actor: 'human', admission: 'next-step', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' }, executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', kind: 'perp', pluginId: 'binance', time: 1 },
    { actionId: 'act-2', name: 'order.place', status: 'pending', actor: 'agent', admission: 'next-step', target: { kind: 'executor', executorId: 'live:longbridge:stock', accountId: 'a3' }, executorId: 'live:longbridge:stock', accountId: 'a3', mode: 'live', kind: 'hk', pluginId: 'longbridge', time: 2 },
  ]
  const approvals: ApprovalView[] = [
    { actionId: 'act-2', target: { kind: 'executor', executorId: 'live:longbridge:stock', accountId: 'a3' }, order: 'BUY 100 0700.HK · limit 380.20', notional: 'HK$38,020', reason: '超过本会话单笔上限 HK$30,000', remainingMs: 300_000, policy: 'human-approval', deadline: 300_002 },
  ]
  return {
    executorSessionId: 'es_1', asOfSeq: 2, status: 'running', title: '多市场组合',
    // plan 10 的 ClockView 是 ExecutorSessionView 的必填字段；UI 不渲染它，fixture 仍要补齐七个字段。
    clock: {
      status: 'running', scheduleKind: 'every',
      nextAt: 60_000, lastTickAt: 2, lastCause: 'schedule',
      coalescedCount: 0, barCount: 0,
    },
    executors, accounts,
    actions: [
      actionView('e1', 'a1', 'perp', 'binance', 'paper'),
      actionView('e2', 'a2', 'spot', 'binance', 'live'),
      actionView('e3', 'a3', 'hk', 'longbridge', 'live'),
    ],
    inbox,
    orders: [
      { clientOrderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', status: 'ack', qty: '0.05', price: '68420', instrument: 'BTCUSDT', time: 1 },
      { clientOrderId: 'c2', executorId: 'live:binance:spot', accountId: 'a2', mode: 'live', status: 'partial', qty: '0.08', price: '67900', instrument: 'BTCUSDT', time: 2 },
      { clientOrderId: 'c3', executorId: 'live:longbridge:stock', accountId: 'a3', mode: 'live', status: 'filled', qty: '100', price: '380.20', instrument: '0700.HK', time: 2 },
    ],
    fills: [
      { fillId: 'f1', orderId: 'c3', executorId: 'live:longbridge:stock', accountId: 'a3', mode: 'live', qty: '100', price: '380.20', fee: '5', source: 'session', time: 2 },
    ],
    positions: [
      { executorId: 'live:longbridge:stock', accountId: 'a3', instrument: '0700.HK', mode: 'live', qty: '100', avg: '380.20', mark: '381', unrealizedPnl: '80', notional: '38100' },
    ],
    portfolio: {
      asOfSeq: 2, currency: 'mixed', equity: '233292', unrealizedPnl: '104.56', exposure: '3421',
      openOrders: 2, pendingApprovals: 1,
      byAccount: [
        { executorId: 'paper:binance:usdm', accountId: 'a1', currency: 'USDT', equity: '10842.20', unrealizedPnl: '12', exposure: '3421' },
        { executorId: 'live:binance:spot', accountId: 'a2', currency: 'USDT', equity: '12450', unrealizedPnl: '0', exposure: '0' },
        { executorId: 'live:longbridge:stock', accountId: 'a3', currency: 'HKD', equity: '42500', unrealizedPnl: '92.56', exposure: '38100' },
      ],
    },
    approvals,
    reconcile: [],
  }
}

`clock` is not optional: plan 10 declares `ExecutorSessionView.clock: ClockView` (no `?`), so every `sessionView()` caller would fail typecheck without it. The fixture pins `status: 'running'` with a `scheduleKind: 'every'`; `nextAt`/`lastTickAt`/`lastCause`/`coalescedCount`/`barCount` only need to satisfy the required shape. No component in this plan reads clock — the UI stays a projection of title/executors/accounts/actions/orders/fills/positions/portfolio/approvals.

/** 确保有且只有一条待决审批；已决定的那条被替换回 pending。 */
export function withPendingApproval(view: ExecutorSessionView): ExecutorSessionView {
  const pending: ApprovalView = {
    actionId: 'act-2', target: { kind: 'executor', executorId: 'live:longbridge:stock', accountId: 'a3' },
    order: 'BUY 100 0700.HK · limit 380.20', notional: 'HK$38,020',
    reason: '超过本会话单笔上限 HK$30,000', remainingMs: 300_000, policy: 'human-approval', deadline: 300_002,
  }
  return { ...view, approvals: [pending] }
}

/** n 条 human 动作、无审批，用于分页断言。 */
export function withManyActions(count: number, view: ExecutorSessionView): ExecutorSessionView {
  const inbox: InboxView[] = Array.from({ length: count }, (_, i) => ({
    actionId: `act-${i}`, name: 'order.place', status: 'settled', result: 'accepted',
    actor: 'human', admission: 'next-step',
    target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' },
    executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', kind: 'perp', pluginId: 'binance', time: i,
  }))
  return { ...view, inbox, approvals: [], fills: [], reconcile: [] }
}

export function mount(element: ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  let root: Root | undefined
  act(() => { root = createRoot(container); root.render(element) })
  return {
    container,
    text: () => container.textContent ?? '',
    // 菜单 portal 到 document.body，所以先查容器、再查文档；queryAll 仍然只数一份。
    query: (selector: string) => container.querySelector(selector) ?? document.querySelector(selector),
    queryAll: (selector: string) => {
      const inside = [...container.querySelectorAll(selector)]
      return inside.length > 0 ? inside : [...document.querySelectorAll(selector)]
    },
    rerender(next: ReactElement) { act(() => root?.render(next)) },
    unmount() { act(() => root?.unmount()); container.remove() },
  }
}

export async function flush(fn: () => void | Promise<void>): Promise<void> {
  await act(async () => { await fn() })
}
```

Then `tests/state.spec.ts`:

```ts
import { expect, it } from 'vitest'
import { createSessionUiState, executorPickerState, reduceSessionUi, visibleAccountIds } from '../src/state.ts'
import type { ExecutorView } from 'dsh-invest-executor-api'

const executors: ExecutorView[] = [
  { executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok' },
  { executorId: 'live:binance:spot', pluginId: 'binance', kind: 'spot', mode: 'live', accountId: 'a2', venue: 'binance', health: 'ok' },
  { executorId: 'live:longbridge:stock', pluginId: 'longbridge', kind: 'hk', mode: 'live', accountId: 'a3', venue: 'longbridge', health: 'ok' },
]

it('starts with one executor, all accounts, expanded, order tab, chat, balanced', () => {
  const s = createSessionUiState({ executorIds: ['e1', 'e2', 'e3'], accountIds: ['a1', 'a2'] })
  expect(s).toMatchObject({
    selectedExecutorIds: ['e1'], selectedAccountIds: ['a1', 'a2'], collapsed: false,
    dockTab: 'order', activeView: 'chat', chatMode: 'balanced', pendingApproval: false,
  })
  expect(() => createSessionUiState({ executorIds: [] })).toThrow('executorIds must not be empty')
})

it('never unchecks the last executor and clears back to the declared first', () => {
  let s = createSessionUiState({ executorIds: ['e1', 'e2', 'e3'] })
  s = reduceSessionUi(s, { type: 'toggle-executor', id: 'e1' })
  expect(s.selectedExecutorIds).toEqual(['e1'])
  s = reduceSessionUi(s, { type: 'select-all-executors' })
  expect(s.selectedExecutorIds).toEqual(['e1', 'e2', 'e3'])
  s = reduceSessionUi(s, { type: 'toggle-executor', id: 'e2' })
  expect(s.selectedExecutorIds).toEqual(['e1', 'e3'])
  s = reduceSessionUi(s, { type: 'clear-all-executors' })
  expect(s.selectedExecutorIds).toEqual(['e1'])
})

it('auto-expands on a dock tab but not on a view tab', () => {
  let s = createSessionUiState({ executorIds: ['e1', 'e2'] })
  s = reduceSessionUi(s, { type: 'close' })
  s = reduceSessionUi(s, { type: 'select-tab', tab: 'positions' })
  expect([s.collapsed, s.dockTab]).toEqual([false, 'positions'])
  s = reduceSessionUi(s, { type: 'close' })
  s = reduceSessionUi(s, { type: 'select-view', view: 'trade' })
  expect([s.collapsed, s.activeView, s.dockTab]).toEqual([true, 'trade', 'positions'])
})

it('collapses on a decision and on submit, and keeps live approvals pending', () => {
  let s = createSessionUiState({ executorIds: ['e1'], pendingApprovalIds: ['act-1'] })
  expect(s.pendingApproval).toBe(true)
  s = reduceSessionUi(s, { type: 'order-submitted' })
  expect(s.collapsed).toBe(true)
  s = reduceSessionUi(s, { type: 'approval-decided', actionId: 'act-1' })
  expect(s).toMatchObject({ collapsed: true, pendingApproval: false, pendingApprovalIds: [], decidedApprovalIds: ['act-1'] })
  s = reduceSessionUi(s, { type: 'approval-pending', actionId: 'act-1' })
  expect(s.pendingApproval).toBe(false)
})

it('keeps the account filter out of the executor set', () => {
  let s = createSessionUiState({ executorIds: ['e1', 'e2'], accountIds: ['a1', 'a2'] })
  s = reduceSessionUi(s, { type: 'toggle-account', id: 'a2' })
  expect(s.selectedAccountIds).toEqual(['a1'])
  expect(s.selectedExecutorIds).toEqual(['e1'])
  expect(visibleAccountIds(s)).toEqual(['a1'])
})

it('computes checked/indeterminate and the 1-or-N label', () => {
  let s = createSessionUiState({ executorIds: ['e1', 'e2', 'e3'] })
  expect(executorPickerState(s, executors)).toMatchObject({ checked: false, indeterminate: true, label: 'Binance Perp', selectedCount: 1, total: 3 })
  s = reduceSessionUi(s, { type: 'select-all-executors' })
  expect(executorPickerState(s, executors)).toMatchObject({ checked: true, indeterminate: false, label: '3 个账户' })
  s = reduceSessionUi(s, { type: 'clear-all-executors' })
  expect(executorPickerState(s, executors)).toMatchObject({ selectedCount: 1, indeterminate: false })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/state.spec.ts`
Expected: FAIL — package and `src/state.ts` do not exist.

- [ ] **Step 3: Implement the manifest, config, reducer, and selectors**

Plan 00 already created the manifest, both tsconfigs, and the jsdom Vitest project. Add the three `workspace:*` dependencies (ticket/action-ui/api), React devDeps/peers, and `setupFiles: ['tests/setup.ts']`; run `pnpm install`. `executorLabel` uses `kindLabel`: `perp→Perp`, `spot→Spot`, `hk→HK`, `ashare→A 股`, `kind` unknown→the raw kind (this is a display fallback, not a wire name). Label formatting: `Binance Perp` (capitalize the plugin id's first letter only), `3 个账户` for ≥2, and the count `1 / 4` is rendered by the picker, not embedded in the label.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/state.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui
git commit -m "feat(executor): add session UI state reducer"
```

---

### Task 2: Header, account filter, and five tabs

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/SessionHeader.tsx`
- Create: `packages/client/dsh-invest-executor-session-ui/src/ViewTabs.tsx`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/header-tabs.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { AccountView, ExecutorSessionView } from 'dsh-invest-executor-api'
import type { ChatMode, SessionUiAction, SessionUiState, SessionView } from './state.ts'

export interface AccountFilterProps {
  readonly accounts: readonly AccountView[]
  readonly selected: readonly string[]
  readonly onToggle(id: string): void
  readonly onAll(): void
}
export function AccountFilter(props: AccountFilterProps): React.ReactElement

export interface SessionHeaderProps {
  readonly view: ExecutorSessionView
  readonly ui: SessionUiState
  readonly onUi(action: SessionUiAction): void
}
export function SessionHeader(props: SessionHeaderProps): React.ReactElement

export interface ViewTabsProps {
  readonly active: SessionView
  readonly chatMode: ChatMode
  readonly onView(view: SessionView): void
  readonly onChatMode(mode: ChatMode): void
  readonly onPause?(): void
  readonly onStop?(): void
}
export function ViewTabs(props: ViewTabsProps): React.ReactElement
```

- `AccountFilter` trigger: `[data-account-filter]` with dots (one per account, dimmed when unselected) and `${selected.length} 个账户`; menu `[data-account-menu]` with `[data-account-toggle="<accountId>"]`, each row showing plugin/kind, mode (paper/live), account id and balance. `onAll` is offered as `[data-account-all]`. Zero accounts renders `暂无账户` instead of a fake row.
- `SessionHeader` renders `<header data-session-header>` with an `<h1>` = `view.title`, `AccountFilter`, badge `已连接到当前会话` for `running` (otherwise `已停止` / `连接失败`), and a utilities slot.
- `ViewTabs` renders `role="tablist"` with five buttons in order, `aria-selected`, no counts; `[data-chat-trigger]` (text) and `[data-chat-mode-trigger]` (chevron) are **separate** buttons; the mode menu `[data-chat-mode-menu]` is local state with three `[data-chat-mode-option]` (详细/平衡/精简) and `aria-checked`.

- [ ] **Step 1: Write the failing test**

```tsx
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { AccountFilter, SessionHeader } from '../src/SessionHeader.tsx'
import { ViewTabs } from '../src/ViewTabs.tsx'
import { createSessionUiState } from '../src/state.ts'
import { account, mount, sessionView } from './helpers.ts'

it('renders five tabs without counts and keeps the chat text separate from the chevron', () => {
  const html = renderToStaticMarkup(<ViewTabs active="chat" chatMode="balanced" onView={() => {}} onChatMode={() => {}} />)
  for (const label of ['对话', '轨迹', '交易详情', '订单历史', '成交历史']) expect(html).toContain(label)
  expect(html).not.toMatch(/对话\s*(·\s*)?\d/)
  expect(html).toContain('data-chat-trigger')
  expect(html).toContain('data-chat-mode-trigger')

  const onView = vi.fn()
  const view = mount(<ViewTabs active="chat" chatMode="balanced" onView={onView} onChatMode={() => {}} />)
  ;(view.query('[data-chat-trigger]') as HTMLButtonElement).click()
  expect(onView).toHaveBeenCalledWith('chat')
  expect(view.query('[data-chat-mode-menu]')).toBeNull()
  ;(view.query('[data-chat-mode-trigger]') as HTMLButtonElement).click()
  expect(onView).toHaveBeenCalledTimes(1)
  expect(view.query('[data-chat-mode-menu]')).not.toBeNull()
  expect(view.queryAll('[data-chat-mode-option]')).toHaveLength(3)
})

it('filters accounts without touching the executor selection', () => {
  const onToggle = vi.fn()
  const view = mount(<AccountFilter accounts={[account('a1'), account('a2')]} selected={['a1']} onToggle={onToggle} onAll={() => {}} />)
  expect(view.text()).toContain('1 个账户')
  ;(view.query('[data-account-filter]') as HTMLButtonElement).click()
  expect(view.query('[data-account-menu]')).not.toBeNull()
  ;(view.query('[data-account-toggle="a2"]') as HTMLInputElement).click()
  expect(onToggle).toHaveBeenCalledWith('a2')
  expect(renderToStaticMarkup(<AccountFilter accounts={[]} selected={[]} onToggle={() => {}} onAll={() => {}} />)).toContain('暂无账户')
})

it('renders the title, accounts, and a status badge in the header', () => {
  const view = sessionView()
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), accountIds: view.accounts.map((a) => a.accountId) })
  const html = renderToStaticMarkup(<SessionHeader view={view} ui={ui} onUi={() => {}} />)
  expect(html).toContain('多市场组合')
  expect(html).toContain('已连接到当前会话')
  expect(html).toContain('data-account-filter')
  expect(html).toContain('<h1')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/header-tabs.spec.tsx`
Expected: FAIL — the two components do not exist.

- [ ] **Step 3: Implement header, filter, and tabs**

The account menu is `hidden` until the trigger is clicked (local state), closes on Escape and on a document `pointerdown` outside (effect with cleanup), and returns focus to the trigger. The chat mode menu is the same pattern but anchored to the chevron and toggled only by it. Both menus portal to `document.body` (the composer's `container-type` would otherwise become the containing block). Do not autofocus the first menu item (the no-autofocus rule) but do move focus to the menu container with `tabIndex={-1}`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/header-tabs.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/SessionHeader.tsx packages/client/dsh-invest-executor-session-ui/src/ViewTabs.tsx packages/client/dsh-invest-executor-session-ui/tests/header-tabs.spec.tsx
git commit -m "feat(executor): render the session header and five tabs"
```

---

### Task 3: Executor picker and collapsible composer dock

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/ExecutorPicker.tsx`
- Create: `packages/client/dsh-invest-executor-session-ui/src/ComposerDock.tsx`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/composer.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { ExecutorView } from 'dsh-invest-executor-api'
import type { SessionUiAction, SessionUiState } from './state.ts'

export interface ExecutorPickerProps {
  readonly executors: readonly ExecutorView[]
  readonly selected: readonly string[]
  readonly onToggle(id: string): void
  readonly onAll(): void
  readonly onClear(): void
}
export function ExecutorPicker(props: ExecutorPickerProps): React.ReactElement

export interface ComposerDockProps {
  readonly executors: readonly ExecutorView[]
  readonly ui: SessionUiState
  readonly pendingApproval: boolean
  readonly onUi(action: SessionUiAction): void
  readonly onToggleExecutor(id: string): void
  readonly onAllExecutors(): void
  readonly onClearExecutors(): void
  readonly children?: React.ReactNode
}
export function ComposerDock(props: ComposerDockProps): React.ReactElement
```

DOM order is body first, bar second: `<section data-dock data-collapsed>` → `<div data-dock-body>` → `<div data-dock-bar>`. The body has no click handler. The bar's click handler returns early when `(event.target as Element).closest('button, input, label, [data-dock-interactive]')` is non-null; the fold button, tabs, and picker each carry their own handler. Tabs render `下单` with `[data-dock-alert]` when `pendingApproval`. `data-dock-tab` values are `order|positions|orders`.

- [ ] **Step 1: Write the failing test**

```tsx
import { expect, it, vi } from 'vitest'
import { ComposerDock } from '../src/ComposerDock.tsx'
import { ExecutorPicker } from '../src/ExecutorPicker.tsx'
import { createSessionUiState } from '../src/state.ts'
import { executor, mount } from './helpers.ts'

const executors = [executor('e1', 'binance', 'perp', 'a1'), executor('e2', 'binance', 'spot', 'a2'), executor('e3', 'longbridge', 'hk', 'a3')]

it('puts the body before the bar and never lets the body toggle the dock', () => {
  const onUi = vi.fn()
  const ui = createSessionUiState({ executorIds: ['e1', 'e2', 'e3'], accountIds: ['a1'] })
  const dock = mount(
    <ComposerDock executors={executors} ui={ui} pendingApproval={false} onUi={onUi}
      onToggleExecutor={() => {}} onAllExecutors={() => {}} onClearExecutors={() => {}}>
      <div data-dock-pane>ticket</div>
    </ComposerDock>,
  )
  const html = dock.container.innerHTML
  expect(html.indexOf('data-dock-body')).toBeLessThan(html.indexOf('data-dock-bar'))
  ;(dock.query('[data-dock-pane]') as HTMLElement).click()
  expect(onUi).not.toHaveBeenCalled()
  ;(dock.query('[data-dock-bar]') as HTMLElement).click()
  expect(onUi).toHaveBeenCalledWith({ type: 'toggle-collapse' })
})

it('toggles once from the fold button and switches tabs from the bar', () => {
  const onUi = vi.fn()
  const ui = createSessionUiState({ executorIds: ['e1'] })
  const dock = mount(
    <ComposerDock executors={[executors[0]!]} ui={{ ...ui, collapsed: true }} pendingApproval onUi={onUi}
      onToggleExecutor={() => {}} onAllExecutors={() => {}} onClearExecutors={() => {}} ><div /></ComposerDock>,
  )
  ;(dock.query('[data-dock-fold]') as HTMLButtonElement).click()
  expect(onUi.mock.calls).toEqual([[{ type: 'toggle-collapse' }]])
  onUi.mockClear()
  ;(dock.query('[data-dock-tab="positions"]') as HTMLButtonElement).click()
  expect(onUi).toHaveBeenCalledWith({ type: 'select-tab', tab: 'positions' })
  expect(dock.query('[data-dock-alert]')).not.toBeNull()
})

it('never lets the executor picker or its trigger toggle the dock', () => {
  const onUi = vi.fn()
  const ui = createSessionUiState({ executorIds: ['e1', 'e2'] })
  const dock = mount(
    <ComposerDock executors={executors.slice(0, 2)} ui={ui} pendingApproval={false} onUi={onUi}
      onToggleExecutor={() => {}} onAllExecutors={() => {}} onClearExecutors={() => {}} ><div /></ComposerDock>,
  )
  ;(dock.query('[data-executor-trigger]') as HTMLButtonElement).click()
  ;(dock.query('[data-executor-all]') as HTMLInputElement).click()
  expect(onUi).not.toHaveBeenCalled()
})

it('marks select-all indeterminate for a partial selection and disables the last checked row', () => {
  const picker = mount(<ExecutorPicker executors={executors} selected={['e1']} onToggle={() => {}} onAll={() => {}} onClear={() => {}} />)
  ;(picker.query('[data-executor-trigger]') as HTMLButtonElement).click()
  const all = picker.query('[data-executor-all]') as HTMLInputElement
  expect(all.indeterminate).toBe(true)
  expect(all.checked).toBe(false)
  expect((picker.query('[data-executor-toggle="e1"]') as HTMLInputElement).disabled).toBe(true)
  picker.rerender(<ExecutorPicker executors={executors} selected={['e1', 'e2', 'e3']} onToggle={() => {}} onAll={() => {}} onClear={() => {}} />)
  expect((picker.query('[data-executor-all]') as HTMLInputElement).checked).toBe(true)
  expect((picker.query('[data-executor-all]') as HTMLInputElement).indeterminate).toBe(false)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/composer.spec.tsx`
Expected: FAIL — the two components do not exist.

- [ ] **Step 3: Implement picker and dock**

`ExecutorPicker` computes its state with `executorPickerState` (never from props arithmetic in the component, so the checked/indeterminate rule has one implementation). JSX cannot set the `indeterminate` property, so bind it with a callback ref: `ref={(el) => { if (el !== null) el.indeterminate = state.indeterminate }}`. The menu is `fixed` + portal, 240px wide (210px under 560 via container query on the dock), opens upward, and the trigger shows the single executor's `Name Kind` or `N 个账户`. The all row shows `1 / 4`; clicking it calls `onAll` when partial/empty and `onClear` when full (the "取消全选保留当前项" rule lives in the reducer: `clear` keeps one). A selected row is `disabled` when it is the only selected item. **Never** apply `disabled` to the all row.

`ComposerDock` renders the bar even when collapsed (only the body is 0-height). It exposes `aria-expanded` on the fold button and `aria-controls` pointing at the body id. The tab click always calls `select-tab` (the reducer expands); the dock does not call `open` first, so there is exactly one state update per click.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/composer.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/ExecutorPicker.tsx packages/client/dsh-invest-executor-session-ui/src/ComposerDock.tsx packages/client/dsh-invest-executor-session-ui/tests/composer.spec.tsx
git commit -m "feat(executor): add the collapsible composer dock"
```

---

### Task 4: Dock view composition (approval → ticket → prompt)

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/views.tsx`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/views.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { ActionCall, ApprovalView, ExecutorSessionView } from 'dsh-invest-executor-api'
import type { SessionUiState } from './state.ts'

export type DockOrderKind = 'approval' | 'ticket' | 'prompt' | 'hidden'
export type DockPromptReason = 'multi-executor' | 'no-executor' | 'no-ticket'
export interface DockViews {
  readonly orderKind: DockOrderKind
  /** Only set when `orderKind === 'prompt'`. */
  readonly orderPrompt?: DockPromptReason
  readonly order: React.ReactNode
  readonly positions: React.ReactNode
  readonly orders: React.ReactNode
}
export function pendingApprovalOf(view: ExecutorSessionView, ui: SessionUiState): readonly ApprovalView[]
export function buildDockViews(input: {
  view: ExecutorSessionView
  ui: SessionUiState
  onDecide(actionId: string, outcome: 'approved' | 'rejected'): void
  onSubmitTicket(call: ActionCall): void
  busy?: boolean
}): DockViews
```

Decision order for `order` (each branch is a pinned test):
1. Any pending approval (outcome undefined, `actionId` not in `decidedApprovalIds`) → `approval` with `ApprovalRequest` (busy passed through). Ignore `selectedAccountIds`/`selectedExecutorIds`: a live approval must never disappear because of a filter.
2. Else `ui.collapsed` → `hidden` (nothing mounted, so no form flash before the collapse).
3. Else selected executors length 0 or ≥2 → `prompt` (`no-executor` / `multi-executor`) with the copy 「下单一次只针对一个执行器」.
4. Else the single executor's `order.place` action with `available` and `kind` in the four ticket kinds → `ticket` (model from `createTicketModel`; submit goes through `onSubmitTicket`).
5. Otherwise → `prompt` (`no-ticket`).

`positions` groups `view.positions` by executor, then renders one ledger section per selected executor with account rows (equity/available, market value, unrealized PnL, exposure, ratio bar, book rows) — no nested cards; an executor with no rows shows 「这个执行器在这里没有记录。」 and an all-empty selection shows 「暂无持仓」.
`orders` is a flat list of `view.orders` filtered by selected executors/accounts; protective orders are rows in the same list (no 算法 tab).

- [ ] **Step 1: Write the failing test**

```tsx
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { buildDockViews, pendingApprovalOf } from '../src/views.tsx'
import { createSessionUiState, reduceSessionUi } from '../src/state.ts'
import { sessionView, withPendingApproval } from './helpers.ts'

function render(views: ReturnType<typeof buildDockViews>) {
  return renderToStaticMarkup(<>{views.order}</>)
}

it('shows the approval first and never mounts a ticket while pending', () => {
  const view = withPendingApproval(sessionView())
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId) })
  expect(pendingApprovalOf(view, ui)).toHaveLength(1)
  const views = buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} })
  expect(views.orderKind).toBe('approval')
  const html = render(views)
  expect(html).toContain('待审批')
  expect(html).not.toContain('data-ticket-submit')
})

it('mounts one ticket only for a single selected executor with an available action', () => {
  const view = { ...sessionView(), approvals: [] }
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId) })
  expect(buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} }).orderKind).toBe('ticket')
  const multi = reduceSessionUi(ui, { type: 'select-all-executors' })
  expect(buildDockViews({ view, ui: multi, onDecide: () => {}, onSubmitTicket: () => {} }))
    .toMatchObject({ orderKind: 'prompt', orderPrompt: 'multi-executor' })
  const done = reduceSessionUi(ui, { type: 'approval-decided', actionId: 'act-2' })
  expect(buildDockViews({ view, ui: done, onDecide: () => {}, onSubmitTicket: () => {} }).orderKind).toBe('hidden')
})

it('hides the ticket after a decision and after submit until the user expands', () => {
  const view = withPendingApproval(sessionView())
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), pendingApprovalIds: ['act-2'] })
  let views = buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} })
  expect(views.orderKind).toBe('approval')
  const decided = reduceSessionUi(ui, { type: 'approval-decided', actionId: 'act-2' })
  views = buildDockViews({ view, ui: decided, onDecide: () => {}, onSubmitTicket: () => {} })
  expect(views.orderKind).toBe('hidden')
  expect(render(views)).not.toContain('待审批')
  expect(render(views)).not.toContain('data-ticket-submit')
  expect(render(buildDockViews({ view, ui: reduceSessionUi(decided, { type: 'open' }), onDecide: () => {}, onSubmitTicket: () => {} }))).toContain('data-ticket-submit')
})

it('never hides a live approval because of the account filter', () => {
  const view = withPendingApproval(sessionView())
  const ui = { ...createSessionUiState({ executorIds: view.executors.map((e) => e.executorId) }), selectedAccountIds: [] as string[] }
  expect(pendingApprovalOf(view, ui)).toHaveLength(1)
  expect(buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} }).orderKind).toBe('approval')
})

it('groups positions by executor and keeps orders flat', () => {
  const view = sessionView()
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId) })
  const views = buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} })
  expect(renderToStaticMarkup(<>{views.positions}</>)).toContain('data-pos-group')
  expect(renderToStaticMarkup(<>{views.orders}</>)).toContain('data-dock-order-row')
  expect(renderToStaticMarkup(<>{views.orders}</>)).not.toContain('data-card')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/views.spec.tsx`
Expected: FAIL — `src/views.tsx` does not exist.

- [ ] **Step 3: Implement the composition**

`buildDockViews` is pure: it reads `view`/`ui`, constructs `TicketModel` via `createTicketModel(action)` inside a `try`, and maps `TicketModelError('unsupported-kind'|'missing-instruments'|'missing-target')` to the `no-ticket` prompt. The ticket's `onSubmit` calls `onSubmitTicket` and nothing else; dispatching `order-submitted` is the shell's job (single place that binds state and callback). The approval card calls `onDecide(actionId, outcome)`; it does not decide locally. Use `ApprovalRequest`/`ActionCard` from action-ui and `Ticket`/`OrderBook` from ticket; no second form anywhere.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/views.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/views.tsx packages/client/dsh-invest-executor-session-ui/tests/views.spec.tsx
git commit -m "feat(executor): compose approval, ticket, and ledger panes"
```

---

### Task 5: Chat, trajectory, trade, and record views

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx`
- Create: `packages/client/dsh-invest-executor-session-ui/src/TrajectoryView.tsx`
- Create: `packages/client/dsh-invest-executor-session-ui/src/TradeView.tsx`
- Create: `packages/client/dsh-invest-executor-session-ui/src/RecordsView.tsx`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/content.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { ExecutorSessionView, FillView, OrderView } from 'dsh-invest-executor-api'
import type { ChatMode } from './state.ts'

export interface ChatRow {
  readonly id: string
  readonly kind: 'user' | 'agent' | 'venue' | 'system' | 'approval' | 'reconcile'
  readonly time: number
  readonly title: string
  readonly body?: string
  readonly actionId?: string
}
export function buildChatRows(view: ExecutorSessionView): readonly ChatRow[]
export interface ChatViewProps {
  readonly view: ExecutorSessionView
  readonly mode: ChatMode
  readonly onMode(mode: ChatMode): void
  readonly pageSize?: number
}
export function ChatView(props: ChatViewProps): React.ReactElement

export interface TrajectoryViewProps { readonly view: ExecutorSessionView }
export function TrajectoryView(props: TrajectoryViewProps): React.ReactElement
export interface TradeViewProps { readonly view: ExecutorSessionView }
export function TradeView(props: TradeViewProps): React.ReactElement

export type RecordKind = 'orders' | 'fills'
export interface RecordFilters {
  readonly status?: string
  readonly side?: string
  readonly symbol?: string
  readonly date?: string
  readonly liquidity?: string
}
export function filterOrders(rows: readonly OrderView[], filters: RecordFilters, visibleAccountIds?: readonly string[]): readonly OrderView[]
export function filterFills(rows: readonly FillView[], filters: RecordFilters, visibleAccountIds?: readonly string[]): readonly FillView[]
export interface RecordsViewProps {
  readonly view: ExecutorSessionView
  readonly kind: RecordKind
  readonly filters: RecordFilters
  readonly onFilters(filters: RecordFilters): void
  readonly visibleAccountIds?: readonly string[]
}
export function RecordsView(props: RecordsViewProps): React.ReactElement
```

`buildChatRows` rules: human `inbox` rows → `user` (right); agent/loop/automation `inbox` rows → `agent` (left); `fills` → `venue`; `reconcile` → `reconcile`; approvals → one `approval` row per `actionId` (last wins), sorted by `time` then `id`. Titles come from `describeAction` (action-ui) / `成交回报` / `对账` / `审批`; **no raw event or action name**.

- [ ] **Step 1: Write the failing test**

```tsx
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ChatView, buildChatRows } from '../src/ChatView.tsx'
import { TradeView } from '../src/TradeView.tsx'
import { RecordsView, filterOrders } from '../src/RecordsView.tsx'
import { TrajectoryView } from '../src/TrajectoryView.tsx'
import { mount, sessionView, withManyActions } from './helpers.ts'

it('puts user actions on the right, agents on the left, and never prints raw names', () => {
  const view = sessionView()
  const rows = buildChatRows(view)
  const html = renderToStaticMarkup(<ChatView view={view} mode="balanced" onMode={() => {}} />)
  expect(html).toContain('data-align="end"')
  expect(html).toContain('data-align="start"')
  expect(html).not.toContain('order.place')
  expect(html).not.toContain('stream/disconnected')
  expect(rows.filter((r) => r.kind === 'approval')).toHaveLength(1)
})

it('shows eight rows, loads earlier, and resets to the newest page on a mode change', () => {
  const view = withManyActions(20, sessionView())
  const chat = mount(<ChatView view={view} mode="balanced" onMode={() => {}} />)
  expect(chat.queryAll('[data-chat-row]')).toHaveLength(8)
  ;(chat.query('[data-load-earlier]') as HTMLButtonElement).click()
  expect(chat.queryAll('[data-chat-row]')).toHaveLength(16)
  chat.rerender(<ChatView view={view} mode="compact" onMode={() => {}} />)
  expect(chat.queryAll('[data-chat-row]')).toHaveLength(8)
})

it('renders exactly four KPIs and no positions/orders', () => {
  const html = renderToStaticMarkup(<TradeView view={sessionView()} />)
  expect(html.match(/data-kpi=/g) ?? []).toHaveLength(4)
  for (const label of ['组合权益', '未实现盈亏', '敞口', '挂单 · 审批']) expect(html).toContain(label)
  expect(html).toContain('data-equity-placeholder')
  expect(html).not.toContain('data-position-row')
  expect(html).not.toContain('data-order-row')
})

it('renders flat records with four filters and applies the account filter', () => {
  const view = sessionView()
  const html = renderToStaticMarkup(
    <RecordsView view={view} kind="orders" filters={{}} onFilters={() => {}} visibleAccountIds={[view.accounts[0]!.accountId]} />,
  )
  expect(html.match(/data-filter=/g) ?? []).toHaveLength(4)
  expect(html).toContain('data-record-row')
  expect(html).not.toContain('data-record-card')
  expect(html).not.toContain('<table')
  const filtered = filterOrders(view.orders, {}, [view.accounts[0]!.accountId])
  expect(filtered.every((o) => o.accountId === view.accounts[0]!.accountId)).toBe(true)
})

it('renders one trajectory row per action with seq/time/status', () => {
  const html = renderToStaticMarkup(<TrajectoryView view={sessionView()} />)
  expect((html.match(/data-trajectory-row/g) ?? []).length).toBe(sessionView().inbox.length)
  expect(html).toContain('data-trajectory-seq')
  expect(html).not.toContain('data-chat-row')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/content.spec.tsx`
Expected: FAIL — the four views do not exist.

- [ ] **Step 3: Implement the four views**

`ChatView` keeps local `visibleCount` (`useState(pageSize ?? 8)`) and a root scrollport; a `useEffect` on `[mode, pageSize]` resets it to `pageSize`. `data-load-earlier` is rendered only when `visibleCount < rows.length`; clicking it increases the count (prepend) and the component does not call `scrollIntoView` (jsdom has none and the real anchor preservation belongs to the shell). `Turn` separators are derived by grouping consecutive rows with the same `Math.floor(time / 60_000)`; compact collapses non-high-priority groups into one line.

`TradeView` renders four `<div data-kpi="equity|pnl|exposure|open">` with sub-lines from `portfolio.byAccount` (unique currencies joined by ` · `) and `portfolio.openOrders`/`pendingApprovals`. A `''` value is the API's "not projected yet": render `尚未读到`, never `0`, and never compute it in the view. The equity area is a `<div data-equity-placeholder>` with the text `权益曲线（等待数据）` and **no** SVG path.

`RecordsView` renders a filter row (`data-filter="status|side|symbol|date"` for orders, `liquidity|side|symbol|date` for fills), then flat `[data-record-row]` rows: orders show side/qty/instrument/price/status/executor; fills add fee/liquidity/source. Filter menus are local (open state) and call `onFilters({...filters, [key]: value})`. No `<table>`, no nested card.

`TrajectoryView` is the diagnostic ledger: one `[data-trajectory-row]` per `view.inbox` entry with `data-trajectory-seq` (`view.asOfSeq` at the header), time, human label, target, admission, status. It is allowed to show the raw action name in `title` because it is the diagnostic view; the chat is the narrative one.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/content.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx packages/client/dsh-invest-executor-session-ui/src/TrajectoryView.tsx packages/client/dsh-invest-executor-session-ui/src/TradeView.tsx packages/client/dsh-invest-executor-session-ui/src/RecordsView.tsx packages/client/dsh-invest-executor-session-ui/tests/content.spec.tsx
git commit -m "feat(executor): add chat, trajectory, trade, and records views"
```

---

### Task 6: Shell, styles, responsive rules, and export surface

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/SessionShell.tsx`
- Create: `packages/client/dsh-invest-executor-session-ui/src/styles.ts`
- Modify: `packages/client/dsh-invest-executor-session-ui/src/index.ts`
- Create: `e2e/trading/27-executor-session-ui.spec.ts` (the three-width proof; see Step 5)
- Test: `packages/client/dsh-invest-executor-session-ui/tests/responsive.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { ActionCall, ExecutorSessionView } from 'dsh-invest-executor-api'
import type { SessionUiAction, SessionUiState } from './state.ts'

export interface SessionShellProps {
  readonly view: ExecutorSessionView
  readonly ui: SessionUiState
  readonly onUi(action: SessionUiAction): void
  readonly onDecideApproval?(actionId: string, outcome: 'approved' | 'rejected'): void
  readonly onSubmitTicket?(call: ActionCall): void
  readonly busy?: boolean
  readonly now?: () => number
}
export function SessionShell(props: SessionShellProps): React.ReactElement
export const SESSION_UI_CSS: string
export function ensureSessionUiStyles(doc?: Document): () => void
```

`SessionShell` layout: `<header>` (SessionHeader) → `<nav>` (ViewTabs) → `<main data-session-body>` (the five views switch on `ui.activeView`) → `<ComposerDock>` (the three dock panes switch on `ui.dockTab`). It is the only place that binds `onDecideApproval` to `{ type: 'approval-decided' }`, `onSubmitTicket` to `{ type: 'order-submitted' }`, and executor picker callbacks to `toggle-executor`/`select-all-executors`/`clear-all-executors`.

`SESSION_UI_CSS` requirements (each asserted):
- every top-level selector starts with `.dsh-invest-executor-session`;
- `@container (max-width: 1000px)` hides the main column and gives the shell full width;
- `@container (max-width: 560px)` wraps the title, makes the tab strip horizontally scrollable (`overflow-x: auto`), and turns the ticket body into one column (`grid-template-columns: 1fr`);
- the dock body selector is rooted at the namespace (`.dsh-invest-executor-session [data-dock-body]`) with `max-height: min(58vh, 520px)` and `transition: max-height 240ms`; the collapsed rule is `.dsh-invest-executor-session [data-collapsed="true"] [data-dock-body] { max-height: 0; opacity: 0 }`;
- the bar selector is rooted the same way, with `min-height: 42px` and `flex-wrap: nowrap`; touch targets inside it are ≥40px;
- no `@media (max-width` anywhere, and no selector starts with a bare attribute/type (every rule is rooted at `.dsh-invest-executor-session`).

- [ ] **Step 1: Write the failing test**

```tsx
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { SESSION_UI_CSS, SessionShell, ensureSessionUiStyles } from '../src/index.ts'
import { createSessionUiState, reduceSessionUi } from '../src/state.ts'
import { mount, sessionView, withPendingApproval } from './helpers.ts'

it('renders the four-part skeleton and five tabs with no counts', () => {
  const view = sessionView()
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), accountIds: view.accounts.map((a) => a.accountId) })
  const html = renderToStaticMarkup(<SessionShell view={view} ui={ui} onUi={() => {}} />)
  for (const marker of ['data-session-header', 'role="tablist"', 'data-session-body', 'data-dock']) expect(html).toContain(marker)
  expect(html).not.toMatch(/对话\s*(·\s*)?\d/)
})

it('drops the ticket on the decision render, before the user expands', () => {
  const view = withPendingApproval(sessionView())
  const base = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), pendingApprovalIds: ['act-2'] })
  const shell = mount(<SessionShell view={view} ui={base} onUi={() => {}} />)
  expect(shell.query('[data-approval-panel]')).not.toBeNull()
  expect(shell.query('[data-ticket-submit]')).toBeNull()
  const decided = reduceSessionUi(base, { type: 'approval-decided', actionId: 'act-2' })
  shell.rerender(<SessionShell view={view} ui={decided} onUi={() => {}} />)
  expect(shell.query('[data-approval-panel]')).toBeNull()
  expect(shell.query('[data-ticket-submit]')).toBeNull()
  expect(shell.query('[data-dock]')!.getAttribute('data-collapsed')).toBe('true')
})

it('binds decision and submit to one reducer action each', () => {
  const view = withPendingApproval(sessionView())
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), pendingApprovalIds: ['act-2'] })
  const onUi = vi.fn()
  const shell = mount(<SessionShell view={view} ui={ui} onUi={onUi} />)
  ;(shell.query('[data-approval-action="allow"]') as HTMLButtonElement).click()
  expect(onUi).toHaveBeenCalledTimes(1)
  expect(onUi.mock.calls[0]![0]).toMatchObject({ type: 'approval-decided' })
})

it('scopes every selector, uses container queries, and injects once', () => {
  for (const selector of SESSION_UI_CSS.matchAll(/(^|\})\s*([^@{}][^{}]*)\{/g)) {
    for (const part of (selector[2] ?? '').split(',')) {
      const trimmed = part.trim()
      if (trimmed === '' || trimmed.startsWith('@')) continue
      expect(trimmed.startsWith('.dsh-invest-executor-session')).toBe(true)
    }
  }
  expect(SESSION_UI_CSS).toContain('@container (max-width: 1000px)')
  expect(SESSION_UI_CSS).toContain('@container (max-width: 560px)')
  expect(SESSION_UI_CSS).toContain('max-height: 0')
  expect(SESSION_UI_CSS).not.toContain('@media (max-width')
  ensureSessionUiStyles(document)
  ensureSessionUiStyles(document)
  expect(document.querySelectorAll('style[data-dsh-invest-executor="session-ui"]')).toHaveLength(1)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/responsive.spec.tsx`
Expected: FAIL — `SessionShell`/`styles.ts` do not exist.

- [ ] **Step 3: Implement the shell, styles, and barrel**

The decision callback must go through `onUi({ type: 'approval-decided', actionId })` after calling `props.onDecideApproval`; when the callback is absent, the button is still rendered but clicking only dispatches the local collapse (the decision surface is wired by the host later). The submit path calls `props.onSubmitTicket?.(call)` then dispatches `order-submitted`, so the collapse and the ticket removal are the same render. `ensureSessionUiStyles` uses a `WeakSet<Document>`. Export everything from Tasks 1–6 via `src/index.ts`.

- [ ] **Step 4: Run the whole package and typecheck**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run && pnpm --filter dsh-invest-executor-session-ui exec tsc --noEmit -p tsconfig.json`
Expected: PASS (6 spec files), then PASS.

- [ ] **Step 5: Prove the three widths in a real page (not in jsdom)**

jsdom has no layout, so 1440/1024/390 cannot be asserted here. Write `e2e/trading/27-executor-session-ui.spec.ts` with `test.describe('US-EXEC-UI 执行会话五 tab / 折叠 / 审批', ...)`: open the executor session, expand the dock, then for each `{ width: 1440 | 1024 | 390 }` set the viewport, screenshot the shell, and assert `document.documentElement.scrollWidth <= width` (no horizontal overflow). Run:
`DSH_E2E_GREP="US-EXEC-UI" pnpm e2e:run`
Expected: PASS, then **open all three screenshots yourself** and confirm: no horizontal overflow, the title wraps at 390, the ticket is one column with the book below submit at 390, and the composer header is one row. Record the screenshot paths in the story's README (see `writing-e2e-ui-checks`). This is the only step in the plan where 1440/1024/390 is proven.

- [ ] **Step 6: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui e2e/trading
git commit -m "feat(executor): render the five-tab executor session shell"
```
