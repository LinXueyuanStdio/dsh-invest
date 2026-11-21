# Executor Action UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the read-only action card, the single merged approval thread (chat side), the approval decision surface (下单 side), the reconcile thread, and the ordered action thread that the 对话 tab composes.

**Architecture:** Components consume `InboxView` / `ApprovalView` / `ReconcileView` from `dsh-invest-executor-api` and call callbacks. They never read the session log, never submit an action, and never render a ticket. The approval has exactly two surfaces: `ApprovalThread` (read-only status bubble in the chat) and `ApprovalRequest` (the decision UI in the 下单 tab). `collapseThread` is the pure merge that guarantees one approval row per `actionId`.

**Tech Stack:** TypeScript 7, React 18, Vitest 3 + jsdom, `react-dom/server` + `react-dom/client`.

**Spec:** `docs/invest/index.html` §05.3 (chat rows / modes), §05.3.1 (pending in 下单, one thread in chat), §05.7 (`ApprovalThread` / `ReconcileThread`), `docs/invest/user_needs.md` 10/17/19/21.

## Global Constraints

- The action card shows actor / owner / target and a compact result; it never shows raw event JSON, and the raw action name is visible only in `detailed` density inside a `<details>`.
- The chat surface has **one** approval bubble per action. A pending row and its result are the same row; `collapseThread` keeps the last row per `actionId`.
- `ApprovalThread` is read-only: no `onDecide`, no buttons. `ApprovalRequest` owns 拒绝 / 批准本次 and disables both while `busy` or after `outcome`.
- Pending is `pendingInteraction`; the result is `action/result.approval`. There is no `approval/*` event and no `approval/decided` card.
- A reconcile card keeps its original diff after `resolved`/`failed` and labels external fills `source: external`; it never rewrites history.
- No screenshot, no hidden production data, no fetch, no `node:*` import.
- `ApprovalView.order` / `notional` / `reason` are optional (the projection may not retain them): a missing order renders `详情见动作`, missing rows are omitted, and no amount is ever fabricated.
- Every selector is rooted at `.dsh-invest-executor-action` (data-attribute hooks are written as descendants, never as bare `[data-*]` selectors); the stylesheet is injected once via `ensureActionUiStyles()`.

## Review Focus

- A pending approval without a result renders as pending; a result must replace it, not add a second bubble (`collapseThread` + API dedupe).
- A rejected action stays visible with its reason.
- An external fill/reconcile shows `source: external` and does not masquerade as a local fill.
- A resolved reconcile must not hide the original diff.
- Decision buttons must be disabled while a decision is in flight and after a decision.
- The chat approval thread must not offer a second way to decide (no buttons), or the audit trail gets two decision surfaces.

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `packages/client/dsh-invest-executor-action-ui/package.json` | plan 00 skeleton + `dependencies: { "dsh-invest-executor-api": "workspace:*" }`, React peers/devDeps | — | — |
| `.../tsconfig.json` | `jsx: react-jsx`, DOM libs, includes `src/**` + `tests/**` | — | — |
| `.../vitest.config.ts` | plan 00's jsdom project; this plan adds `setupFiles: ['tests/setup.ts']` (which sets the act flag and clears `document.body` after each test, because menus portal to `body`) | — | — |
| `src/describe.ts` | natural-language labels + `formatRemainingMs` | `dsh-invest-executor-api` (types) | `ACTION_LABELS`, `describeAction`, `formatRemainingMs` |
| `src/ActionCard.tsx` | one action instance as an article | `src/describe.ts` | `ActionCardDensity`, `ActionCardProps`, `ActionCard` |
| `src/ApprovalThread.tsx` | read-only merged approval bubble (3 densities) | `src/describe.ts` | `ApprovalThreadProps`, `ApprovalThread` |
| `src/ApprovalRequest.tsx` | decision surface for 下单 / 决定 | `src/describe.ts` | `ApprovalPolicy`, `ApprovalRequestProps`, `ApprovalRequest` |
| `src/ReconcileThread.tsx` | drift/assigned/resolved/failed + diff table | — | `ReconcileThreadProps`, `ReconcileThread` |
| `src/ActionThread.tsx` | ordered action / approval / reconcile composition | all of the above | `ActionThreadItem`, `ActionThreadProps`, `ActionThread`, `collapseThread` |
| `src/styles.ts` | `ACTION_UI_CSS` + `ensureActionUiStyles()` | DOM only | `ACTION_UI_CSS`, `ensureActionUiStyles` |
| `src/index.ts` | barrel | all | all names above |
| `tests/helpers.ts` | inbox/approval/reconcile fixtures + mount kit | React DOM | helpers |
| `tests/action-card.spec.tsx` | Task 1 | | |
| `tests/approval-thread.spec.tsx` | Task 2 | | |
| `tests/approval-request.spec.tsx` | Task 3 | | |
| `tests/reconcile.spec.tsx` | Task 4 | | |
| `tests/thread.spec.tsx` | Task 5 | | |

---

### Task 1: Package manifest, labels, and action card

**Files:**
- Modify: `packages/client/dsh-invest-executor-action-ui/package.json` (workspace dependencies + React peers/devDeps; schema from plan 00)
- Modify: `packages/client/dsh-invest-executor-action-ui/vitest.config.ts` (add `setupFiles: ['tests/setup.ts']`; plan 00 already set the jsdom project and `tests/**/*.spec.{ts,tsx}`)
- Create: `packages/client/dsh-invest-executor-action-ui/tests/setup.ts`
- Create: `packages/client/dsh-invest-executor-action-ui/tests/helpers.ts`
- Create: `packages/client/dsh-invest-executor-action-ui/src/describe.ts`
- Create: `packages/client/dsh-invest-executor-action-ui/src/ActionCard.tsx`
- Create: `packages/client/dsh-invest-executor-action-ui/src/index.ts`
- Test: `packages/client/dsh-invest-executor-action-ui/tests/action-card.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { InboxView } from 'dsh-invest-executor-api'

export const ACTION_LABELS: Readonly<Record<string, string>>
export interface ActionDescription {
  readonly title: string
  readonly ownerLabel: string
  readonly targetLabel: string
  readonly actorLabel: string
}
export function describeAction(action: InboxView): ActionDescription
export function formatRemainingMs(ms: number): string

export type ActionCardDensity = 'detailed' | 'balanced' | 'compact'
export interface ActionCardProps {
  readonly action: InboxView
  readonly density?: ActionCardDensity
  readonly onOpenTarget?(): void
}
export function ActionCard(props: ActionCardProps): React.ReactElement
```

`ACTION_LABELS` maps at least: `order.place`→提交订单, `order.cancel`→撤销订单, `protective.place`→挂保护单, `session.pause`→暂停会话, `session.stop`→停止会话, `approval.decide`→审批决定, `reconcile.assign`→指派对账. An unknown name yields `title: '交易动作'` (never the raw name). `actorLabel`: human→人, agent→Agent, loop→循环, automation→自动. `ownerLabel`: executor→`Executor · <pluginId>/<kind>`, compose→`Compose`. `targetLabel`: executor→`<accountId> · <mode>`, compose→`组合会话`.

- [ ] **Step 1: Write the failing test**

`tests/setup.ts`:

```ts
import { afterEach } from 'vitest'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
afterEach(() => { document.body.replaceChildren() })
```

`tests/helpers.ts`:

```ts
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { ApprovalView, InboxView, ReconcileView } from 'dsh-invest-executor-api'

export function inbox(overrides: Partial<InboxView> = {}): InboxView {
  return {
    actionId: 'act-1', name: 'order.place', status: 'settled', result: 'accepted',
    actor: 'human', admission: 'next-step',
    target: { kind: 'executor', executorId: 'e-perp', accountId: 'a-perp' },
    executorId: 'e-perp', accountId: 'a-perp',
    mode: 'paper', kind: 'perp', pluginId: 'binance', time: 1_000,
    ...overrides,
  }
}
export function approval(overrides: Partial<ApprovalView> = {}): ApprovalView {
  return {
    actionId: 'act-1', target: { kind: 'executor', executorId: 'e-perp', accountId: 'a-perp' },
    order: 'BUY 100 0700.HK · limit 380.20', notional: 'HK$38,020',
    reason: '超过本会话单笔上限 HK$30,000', remainingMs: 300_000, policy: 'human-approval',
    deadline: 301_000,
    ...overrides,
  }
}
export function reconcile(overrides: Partial<ReconcileView> = {}): ReconcileView {
  return {
    status: 'drift', executorId: 'e-hk', accountId: 'a-hk',
    diff: [{ field: 'position.0700.HK', local: '0', external: '100' }],
    source: 'external',
    ...overrides,
  }
}
export function mount(element: ReactElement) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  let root: Root | undefined
  act(() => { root = createRoot(container); root.render(element) })
  return {
    container,
    text: () => container.textContent ?? '',
    query: (selector: string) => container.querySelector(selector),
    queryAll: (selector: string) => [...container.querySelectorAll(selector)],
    rerender(next: ReactElement) { act(() => root?.render(next)) },
    unmount() { act(() => root?.unmount()); container.remove() },
  }
}
```

```tsx
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ActionCard } from '../src/ActionCard.tsx'
import { describeAction, formatRemainingMs } from '../src/describe.ts'
import { inbox } from './helpers.ts'

it('describes actor, owner, and target without the raw action name', () => {
  expect(describeAction(inbox())).toEqual({
    title: '提交订单', ownerLabel: 'Executor · binance/perp', targetLabel: 'a-perp · paper', actorLabel: '人',
  })
  expect(describeAction(inbox({ name: 'mystery.action' })).title).toBe('交易动作')
})

it('keeps the raw name out of balanced and compact cards', () => {
  const balanced = renderToStaticMarkup(<ActionCard action={inbox()} />)
  expect(balanced).toContain('人')
  expect(balanced).toContain('a-perp · paper')
  expect(balanced).not.toContain('order.place')
  const detailed = renderToStaticMarkup(<ActionCard action={inbox()} density="detailed" />)
  expect(detailed).toContain('order.place')
})

it('shows a rejected reason and a pending state, and only links live executor targets', () => {
  const rejected = inbox({ status: 'settled', result: 'rejected', rationale: '风控拒绝' })
  expect(renderToStaticMarkup(<ActionCard action={rejected} />)).toContain('已拒绝')
  const pending = renderToStaticMarkup(<ActionCard action={inbox({ status: 'pending', result: undefined })} />)
  expect(pending).toContain('待处理')
  const compose = renderToStaticMarkup(<ActionCard action={inbox({ target: { kind: 'compose' }, executorId: undefined, accountId: undefined })} onOpenTarget={() => {}} />)
  expect(compose).not.toContain('data-open-target')
  expect(renderToStaticMarkup(<ActionCard action={inbox()} onOpenTarget={() => {}} />)).toContain('data-open-target')
})

it('formats the approval countdown as mm:ss', () => {
  expect(formatRemainingMs(300_000)).toBe('05:00')
  expect(formatRemainingMs(0)).toBe('00:00')
  expect(formatRemainingMs(-5)).toBe('00:00')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/action-card.spec.tsx`
Expected: FAIL — package and source do not exist.

- [ ] **Step 3: Implement the manifest, labels, and card**

Plan 00 created the manifest (`private`, `type: module`, `exports` → `./src/index.ts`, `test`/`typecheck` scripts), both tsconfigs, and the jsdom Vitest project. Add `dependencies.dsh-invest-executor-api: workspace:*`, React peers + devDeps (`vitest`/`typescript`/`jsdom`/`@types/*`), and `setupFiles: ['tests/setup.ts']`; run `pnpm install`.

`ActionCard` renders `<article data-action-card data-status={action.status}>` with an `<header>` (actor chip, title, status pill), a `<p>` with `targetLabel` and the rationale when present, and a result line (`accepted`→已受理, `filled`→已成交, `rejected`→已拒绝 + reason, `unknown`→状态未知 · 待对账). `density !== 'compact'` shows the target/owner line; `density === 'detailed'` adds `<details><summary>原始动作</summary><code>{action.name}</code></details>` and the mode/kind/time. The open-target button is `<button type="button" data-open-target>` and is rendered only when `action.target.kind === 'executor' && onOpenTarget`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/action-card.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-action-ui
git commit -m "feat(executor): add the action card"
```

---

### Task 2: Read-only approval thread

**Files:**
- Create: `packages/client/dsh-invest-executor-action-ui/src/ApprovalThread.tsx`
- Test: `packages/client/dsh-invest-executor-action-ui/tests/approval-thread.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { ApprovalView } from 'dsh-invest-executor-api'
import type { ActionCardDensity } from './ActionCard.tsx'

export interface ApprovalThreadProps {
  readonly view: ApprovalView
  readonly density?: ActionCardDensity
}
export function ApprovalThread(props: ApprovalThreadProps): React.ReactElement
```

Status text: pending→待审批; `approved`→已批准; `rejected`→已拒绝; `timeout`→已超时（自动处理）. The pending bubble shows order/notional/reason and `剩余 <mm:ss> · 超时后 <policy>`; `balanced` collapses the process into `<details>`, `compact` shows only one status line, `detailed` shows `decidedBy`/`decisionSource`. **No buttons in any density.**

- [ ] **Step 1: Write the failing test**

```tsx
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ApprovalThread } from '../src/ApprovalThread.tsx'
import { approval } from './helpers.ts'

it('renders one bubble whose state replaces pending', () => {
  const pending = renderToStaticMarkup(<ApprovalThread view={approval()} />)
  expect(pending).toContain('待审批')
  expect(pending).toContain('HK$38,020')
  const decided = renderToStaticMarkup(<ApprovalThread view={approval({ outcome: 'approved' })} />)
  expect(decided).toContain('已批准')
  expect(decided).not.toContain('待审批')
  expect(decided).not.toContain('data-approval-action')
})

it('offers no decision button in the chat surface at any density', () => {
  for (const density of ['detailed', 'balanced', 'compact'] as const) {
    const html = renderToStaticMarkup(<ApprovalThread view={approval()} density={density} />)
    expect(html).not.toContain('data-approval-action')
    expect(html).not.toContain('<button')
  }
})

it('collapses the process by density but keeps the timeout policy visible', () => {
  const compact = renderToStaticMarkup(<ApprovalThread view={approval()} density="compact" />)
  expect(compact).not.toContain('超过本会话单笔上限')
  expect(compact).not.toContain('<details')
  const balanced = renderToStaticMarkup(<ApprovalThread view={approval()} density="balanced" />)
  expect(balanced).toContain('<details')
  const detailed = renderToStaticMarkup(<ApprovalThread view={approval({ outcome: 'rejected', decidedBy: 'u-1', decisionSource: 'human' })} density="detailed" />)
  expect(detailed).toContain('u-1')
  expect(detailed).toContain('human')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/approval-thread.spec.tsx`
Expected: FAIL — `ApprovalThread.tsx` does not exist.

- [ ] **Step 3: Implement the thread**

Render `<section data-approval-thread data-outcome={view.outcome ?? 'pending'}>` with a status `<span data-approval-status>` and the order line. Timeout text uses `formatRemainingMs(view.remainingMs)` (imported from `describe.ts`); when the outcome exists, render the decision line instead (`decidedBy ?? —` + `decisionSource ?? —` only in `detailed`). Never branch on `policy` to hide the reason: the reason is the audit evidence.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/approval-thread.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-action-ui/src/ApprovalThread.tsx packages/client/dsh-invest-executor-action-ui/tests/approval-thread.spec.tsx
git commit -m "feat(executor): add the merged approval thread"
```

---

### Task 3: Approval decision surface (下单 tab)

**Files:**
- Create: `packages/client/dsh-invest-executor-action-ui/src/ApprovalRequest.tsx`
- Test: `packages/client/dsh-invest-executor-action-ui/tests/approval-request.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { ApprovalView } from 'dsh-invest-executor-api'

export type ApprovalPolicy = 'auto-reject' | 'auto-accept' | 'agent'
export interface ApprovalRequestProps {
  readonly view: ApprovalView
  readonly onDecide(outcome: 'approved' | 'rejected'): void
  readonly busy?: boolean
  readonly policy?: ApprovalPolicy
  readonly onPolicyChange?(policy: ApprovalPolicy): void
  readonly onSimulateTimeout?(): void
}
export function ApprovalRequest(props: ApprovalRequestProps): React.ReactElement
```

Default `policy` is `'auto-reject'` (user_needs 19). Both decision buttons carry `data-approval-action="reject"|"allow"`, are `type="button"`, and are `disabled` when `busy === true` or `view.outcome !== undefined`. A read-only line `超时后 <自动拒绝|自动接受|Agent 审批>` is always rendered; the editable seg `data-approval-policy="reject|accept|agent"` with `aria-pressed` is rendered only when `onPolicyChange` is provided. `onSimulateTimeout` renders `[data-approval-timeout-now]` and is disabled once decided.

- [ ] **Step 1: Write the failing test**

```tsx
import { expect, it, vi } from 'vitest'
import { ApprovalRequest } from '../src/ApprovalRequest.tsx'
import { approval, mount } from './helpers.ts'

it('decides through one disabled-while-busy pair of buttons', () => {
  const onDecide = vi.fn()
  const view = mount(<ApprovalRequest view={approval()} onDecide={onDecide} />)
  const allow = view.query('[data-approval-action="allow"]') as HTMLButtonElement
  const reject = view.query('[data-approval-action="reject"]') as HTMLButtonElement
  expect(view.text()).toContain('剩余 05:00')
  expect(view.text()).toContain('自动拒绝')
  allow.click(); reject.click()
  expect(onDecide.mock.calls).toEqual([['approved'], ['rejected']])

  view.rerender(<ApprovalRequest view={approval()} onDecide={onDecide} busy />)
  expect((view.query('[data-approval-action="allow"]') as HTMLButtonElement).disabled).toBe(true)
  expect((view.query('[data-approval-action="reject"]') as HTMLButtonElement).disabled).toBe(true)
})

it('removes the buttons once a decision exists and keeps the result visible', () => {
  const html = mount(<ApprovalRequest view={approval({ outcome: 'rejected', decidedBy: 'u-1', decisionSource: 'timeout' })} onDecide={() => {}} />)
  expect(html.query('[data-approval-action]')).toBeNull()
  expect(html.text()).toContain('已拒绝')
  expect(html.text()).toContain('timeout')
})

it('switches the timeout policy and simulates a timeout only before a decision', () => {
  const onPolicyChange = vi.fn()
  const onSimulateTimeout = vi.fn()
  const view = mount(<ApprovalRequest view={approval()} onDecide={() => {}} onPolicyChange={onPolicyChange} onSimulateTimeout={onSimulateTimeout} />)
  ;(view.query('[data-approval-policy="accept"]') as HTMLButtonElement).click()
  expect(onPolicyChange).toHaveBeenCalledWith('auto-accept')
  expect((view.query('[data-approval-policy="reject"]') as HTMLElement).getAttribute('aria-pressed')).toBe('true')
  ;(view.query('[data-approval-timeout-now]') as HTMLButtonElement).click()
  expect(onSimulateTimeout).toHaveBeenCalledOnce()

  view.rerender(<ApprovalRequest view={approval({ outcome: 'timeout' })} onDecide={() => {}} onPolicyChange={onPolicyChange} onSimulateTimeout={onSimulateTimeout} />)
  expect(view.query('[data-approval-timeout-now]')).toBeNull()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/approval-request.spec.tsx`
Expected: FAIL — `ApprovalRequest.tsx` does not exist.

- [ ] **Step 3: Implement the decision surface**

Local state is allowed only for the policy draft (`useState(policy ?? 'auto-reject')`); the effective policy is `props.policy ?? localPolicy` and selecting a button calls `onPolicyChange` and updates local state. The view is read-only: never mutate `view`, never call `onDecide` twice for one click, and never render a ticket or an order form. Keep `data-approval-panel` on the root so the dock can find it.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/approval-request.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-action-ui/src/ApprovalRequest.tsx packages/client/dsh-invest-executor-action-ui/tests/approval-request.spec.tsx
git commit -m "feat(executor): add the approval decision surface"
```

---

### Task 4: Reconcile thread

**Files:**
- Create: `packages/client/dsh-invest-executor-action-ui/src/ReconcileThread.tsx`
- Test: `packages/client/dsh-invest-executor-action-ui/tests/reconcile.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { ReconcileView } from 'dsh-invest-executor-api'
export interface ReconcileThreadProps { readonly view: ReconcileView }
export function ReconcileThread(props: ReconcileThreadProps): React.ReactElement
```

Status text: started→对账开始, drift→发现差异, assigned→Agent 处理中, resolved→已恢复, failed→对账失败. Every status renders the diff table (`[data-reconcile-diff]` rows, columns 本地/交易所); an empty diff renders `无差异`. `source === 'external'` renders `外部成交`; `resolvedBy` renders `处理人 <id>` and never replaces the diff.

- [ ] **Step 1: Write the failing test**

```tsx
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ReconcileThread } from '../src/ReconcileThread.tsx'
import { reconcile } from './helpers.ts'

it('keeps the original diff after it resolves', () => {
  const html = renderToStaticMarkup(<ReconcileThread view={reconcile({ status: 'resolved', resolvedBy: 'agent', source: 'reconciled' })} />)
  expect(html).toContain('已恢复')
  expect(html).toContain('position.0700.HK')
  expect(html).toContain('本地')
  expect(html).toContain('交易所')
  expect(html).toContain('处理人 agent')
})

it('labels an external diff and never hides an unresolved one', () => {
  const drift = renderToStaticMarkup(<ReconcileThread view={reconcile()} />)
  expect(drift).toContain('发现差异')
  expect(drift).toContain('外部成交')
  expect(renderToStaticMarkup(<ReconcileThread view={reconcile({ status: 'failed', diff: [] })} />)).toContain('无差异')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/reconcile.spec.tsx`
Expected: FAIL — `ReconcileThread.tsx` does not exist.

- [ ] **Step 3: Implement the thread**

Render `<section data-reconcile-thread data-status={view.status}>`; a compact status line plus `<table data-reconcile-diff>` with `<caption>` (executor/account) and one row per diff entry (`field`, `local`, `external`). No buttons: reconcile resolution is an agent/human workflow outside this read-only package.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/reconcile.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-action-ui/src/ReconcileThread.tsx packages/client/dsh-invest-executor-action-ui/tests/reconcile.spec.tsx
git commit -m "feat(executor): render the reconcile thread"
```

---

### Task 5: Action thread, merge rule, styles, and export surface

**Files:**
- Create: `packages/client/dsh-invest-executor-action-ui/src/ActionThread.tsx`
- Create: `packages/client/dsh-invest-executor-action-ui/src/styles.ts`
- Modify: `packages/client/dsh-invest-executor-action-ui/src/index.ts`
- Test: `packages/client/dsh-invest-executor-action-ui/tests/thread.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { ApprovalView, InboxView, ReconcileView } from 'dsh-invest-executor-api'
import type { ActionCardDensity } from './ActionCard.tsx'

export type ActionThreadItem =
  | { readonly kind: 'action'; readonly action: InboxView }
  | { readonly kind: 'approval'; readonly approval: ApprovalView }
  | { readonly kind: 'reconcile'; readonly reconcile: ReconcileView }

/** 同一个 actionId 的审批只保留最后一条（结果覆盖 pending）；action/reconcile 顺序不变。 */
export function collapseThread(items: readonly ActionThreadItem[]): readonly ActionThreadItem[]
export interface ActionThreadProps {
  readonly items: readonly ActionThreadItem[]
  readonly density?: ActionCardDensity
}
export function ActionThread(props: ActionThreadProps): React.ReactElement
export const ACTION_UI_CSS: string
export function ensureActionUiStyles(doc?: Document): () => void
```

- [ ] **Step 1: Write the failing test**

```tsx
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ActionThread, collapseThread, ensureActionUiStyles, ACTION_UI_CSS } from '../src/index.ts'
import { approval, inbox, reconcile } from './helpers.ts'

const items = [
  { kind: 'action' as const, action: inbox() },
  { kind: 'approval' as const, approval: approval() },
  { kind: 'approval' as const, approval: approval({ outcome: 'approved' }) },
  { kind: 'reconcile' as const, reconcile: reconcile() },
]

it('keeps exactly one approval row per action and the last one wins', () => {
  const collapsed = collapseThread(items)
  expect(collapsed.filter((i) => i.kind === 'approval')).toHaveLength(1)
  expect(collapsed.find((i) => i.kind === 'approval')).toMatchObject({ approval: { outcome: 'approved' } })
  expect(collapsed.map((i) => i.kind)).toEqual(['action', 'approval', 'reconcile'])
})

it('renders each row once in input order', () => {
  const html = renderToStaticMarkup(<ActionThread items={items} />)
  expect((html.match(/data-action-card/g) ?? []).length).toBe(1)
  expect((html.match(/data-approval-thread/g) ?? []).length).toBe(1)
  expect((html.match(/data-reconcile-thread/g) ?? []).length).toBe(1)
  expect(html.indexOf('data-action-card')).toBeLessThan(html.indexOf('data-approval-thread'))
  expect(html.indexOf('data-approval-thread')).toBeLessThan(html.indexOf('data-reconcile-thread'))
})

it('scopes every selector and injects the stylesheet once', () => {
  for (const selector of ACTION_UI_CSS.matchAll(/(^|\})\s*([^@{}][^{}]*)\{/g)) {
    for (const part of (selector[2] ?? '').split(',')) {
      const trimmed = part.trim()
      if (trimmed === '' || trimmed.startsWith('@')) continue
      expect(trimmed.startsWith('.dsh-invest-executor-action')).toBe(true)
    }
  }
  ensureActionUiStyles(document)
  ensureActionUiStyles(document)
  expect(document.querySelectorAll('style[data-dsh-invest-executor="action-ui"]')).toHaveLength(1)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/thread.spec.tsx`
Expected: FAIL — `ActionThread.tsx`/`styles.ts` do not exist.

- [ ] **Step 3: Implement merge, thread, styles, and barrel**

`collapseThread` walks once: an `approval` item replaces the existing index for the same `actionId` **in place** (so ordering is stable) and drops later duplicates; `action`/`reconcile` items are appended as-is. `ActionThread` renders `collapseThread(items)` and passes `density` down. `ensureActionUiStyles` uses a module-level `WeakSet<Document>`. Export every public name from Tasks 1–5 via `src/index.ts`.

- [ ] **Step 4: Run the whole package and typecheck**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run && pnpm --filter dsh-invest-executor-action-ui exec tsc --noEmit -p tsconfig.json`
Expected: PASS (5 spec files), then PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-action-ui
git commit -m "feat(executor): compose action, approval, and reconcile rows"
```
