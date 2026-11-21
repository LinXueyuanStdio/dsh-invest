# Executor Action UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the read-only action timeline, merged approval thread, and reconcile thread used in the 对话 tab.

**Architecture:** Components receive `ActionView`, `ApprovalView`, and `ReconcileView` from the API package and call callbacks. They never read the session log, never submit directly, and never duplicate the ticket. Approval UI is one thread that renders pending + result; it is not a placeholder inserted into the message list.

**Tech Stack:** TypeScript 7, React 18, Vitest 3 + jsdom, `react-dom/server`.

**Spec:** `docs/invest/index.html` §05.3/§05.7/§11.2 I5.

## Global Constraints

- Action card shows actor/target/owner and a compact result; no raw event JSON.
- Approval decision surface lives in 下单 tab; 对话 shows one merged thread, not a second form.
- Pending approval is `pendingInteraction`; result is `action/result.approval`.
- Reconcile shows started/drift/assigned/resolved/failed, with external source and severity.
- Approve/reject callbacks must be disabled after a decision; no double submit.
- No screenshot or hidden production data in this package.

## Review Focus

- A pending approval without a result must render as pending; a result must replace, not append a duplicate card.
- A rejected action must remain visible with its reason.
- An external fill must show `source: external` and not masquerade as a local fill.
- A resolved reconcile must not hide the original diff.
- Buttons must be disabled while a decision is in flight.

---

### Task 1: Action card and approval thread

**Files:**
- Create: `packages/client/dsh-invest-executor-action-ui/src/ActionCard.tsx`
- Create: `packages/client/dsh-invest-executor-action-ui/src/ApprovalThread.tsx`
- Create: `packages/client/dsh-invest-executor-action-ui/src/index.ts`
- Test: `packages/client/dsh-invest-executor-action-ui/tests/action-approval.spec.tsx`

**Interfaces:**
- Consumes: `ActionView`, `ApprovalView`, `ReconcileView` from `dsh-invest-executor-api`; no core import.
- Produces:
  - `ActionCardProps { action: ActionView; onOpenTarget?(): void }`
  - `ApprovalThreadProps { view: ApprovalView; onDecide(outcome: 'approved'|'rejected'): void; busy?: boolean }`
  - `ApprovalView { actionId; target; order; notional; reason; remainingMs; policy; outcome?: 'approved'|'rejected'|'timeout' }`

- [ ] **Step 1: Write the failing test**

```tsx
it('renders one approval thread with pending and decided states', () => {
  const pending = renderToStaticMarkup(<ApprovalThread view={pendingView} onDecide={() => {}} />);
  expect(pending).toContain('待审批');
  const decided = renderToStaticMarkup(<ApprovalThread view={{ ...pendingView, outcome: 'approved' }} onDecide={() => {}} />);
  expect(decided).toContain('已批准');
  expect(decided).not.toContain('待审批');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/action-approval.spec.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement the components**

Action card uses a semantic article with owner/target chips; approval thread renders a single section and disables buttons when `busy` or `outcome` exists. Do not render an order form.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/action-approval.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-action-ui
git commit -m "feat(executor): add action card and approval thread"
```

---

### Task 2: Reconcile thread

**Files:**
- Create: `packages/client/dsh-invest-executor-action-ui/src/ReconcileThread.tsx`
- Test: `packages/client/dsh-invest-executor-action-ui/tests/reconcile.spec.tsx`

**Interfaces:**
- Produces: `ReconcileThreadProps { view: ReconcileView }`
- `ReconcileView { status: 'started'|'drift'|'assigned'|'resolved'|'failed'; executorId; accountId; diff: readonly { field: string; local: string; external: string }[]; source?: 'session'|'external'|'reconciled'; resolvedBy?: string }`

- [ ] **Step 1: Write the failing test**

```tsx
it('keeps the original diff when resolved', () => {
  const html = renderToStaticMarkup(<ReconcileThread view={{ ...drift, status: 'resolved', resolvedBy: 'agent' }} />);
  expect(html).toContain('resolved');
  expect(html).toContain('local');
  expect(html).toContain('external');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/reconcile.spec.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement the thread**

Render a compact status line plus a diff table; resolved/failed keeps the diff; use `source` to label external. No buttons that mutate in this read-only package.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/reconcile.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-action-ui/src/ReconcileThread.tsx packages/client/dsh-invest-executor-action-ui/tests/reconcile.spec.tsx
git commit -m "feat(executor): render reconcile thread"
```
