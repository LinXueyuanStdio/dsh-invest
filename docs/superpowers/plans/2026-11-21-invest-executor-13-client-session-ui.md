# Executor Session UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (` - [ ]`) syntax for tracking.

**Goal:** Build the five-tab executor-session shell and the collapsible action dock, with the correct geometry, tab behavior, and at-least-one executor selection.

**Architecture:** Pure UI state lives in `state.ts` (tabs, collapse, selected executor ids, approval pending). `SessionShell` renders the header/tabs/views; `ComposerDock` renders the body above the bottom header; `ExecutorPicker` renders the multiselect. Data comes only from `ExecutorSessionView`/`ExecutorSessionApi`; no direct core import.

**Tech Stack:** TypeScript 7, React 18, Vitest 3 + jsdom, `react-dom/server`, existing client primitives peers.

**Spec:** `docs/invest/index.html` §05.

## Global Constraints

- Five view tabs: 对话/轨迹/交易详情/订单历史/成交历史; no counts.
- Composer body above, bottom header below; collapsed body height 0; 240ms transition.
- Clicking the fold button, or the header blank area, toggles; ticket/body click does not collapse.
- Clicking a bottom tab while collapsed auto-expands then switches.
- Executor picker has at least one selection; the last item cannot be unchecked; all/partial/indeterminate with count.
- Approval pending lives in 下单 tab; after decision composer collapses; no flash/reflow.
- No screenshots in this package; 1440/1024/390 no horizontal overflow.

## Review Focus

- Removing the last selected executor must be impossible; all-off keeps one.
- Collapsed tab click must expand once and switch exactly once.
- Clicking the ticket body must not toggle the composer.
- Approval decision must not render a second order form or reset chat scroll.
- The header must remain one 42px row at 390; no horizontal page scroll.

---

### Task 1: Pure UI state reducer

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/state.ts`
- Create: `packages/client/dsh-invest-executor-session-ui/src/index.ts`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/state.spec.ts`

**Interfaces:**
- Produces:
  - `type DockTab = 'order'|'positions'|'orders'`
  - `type ChatMode = 'balanced'|'price'|'logic'`
  - `type SessionView = 'chat'|'trajectory'|'trade'|'history'|'fills'`
  - `interface SessionUiState { collapsed: boolean; dockTab: DockTab; activeView: SessionView; selectedAccountIds: readonly string[]; selectedExecutorIds: readonly string[]; chatMode: ChatMode; pendingApproval: boolean }`
  - `type SessionUiAction = { type:'toggle-collapse' } | { type:'open' } | { type:'select-tab'; tab:DockTab } | { type:'select-view'; view:SessionView } | { type:'toggle-account'; id:string } | { type:'toggle-executor'; id:string } | { type:'select-all-executors' } | { type:'clear-all-executors' } | { type:'approval-decided' } | { type:'set-chat-mode'; mode:ChatMode }`
  - `createSessionUiState(executorIds: readonly string[], accountIds?: readonly string[]): SessionUiState` — starts with one executor, all provided accounts, expanded, order tab, chat view, balanced.
  - `reduceSessionUi(state: SessionUiState, action: SessionUiAction): SessionUiState`.

- [ ] **Step 1: Write the failing test**

```ts
it('keeps at least one executor and auto-expands on tab click', () => {
  let s = createSessionUiState(['e1', 'e2']);
  s = reduceSessionUi(s, { type: 'clear-all-executors' });
  expect(s.selectedExecutorIds).toEqual(['e1']);
  s = reduceSessionUi({ ...s, collapsed: true }, { type: 'select-tab', tab: 'positions' });
  expect(s.collapsed).toBe(false);
  expect(s.dockTab).toBe('positions');
  s = reduceSessionUi({ ...s, pendingApproval: true }, { type: 'approval-decided' });
  expect(s.collapsed).toBe(true);
  expect(s.pendingApproval).toBe(false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/state.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the reducer**

Keep selected ids in input order; `toggle-executor` removing the last is a no-op; `clear-all` keeps the first; `select-all` restores all; `select-tab` sets `dockTab` and expands; `select-view` sets `activeView` without touching the dock; `toggle-account` filters conversations/KPI/history/fills but not the executor set; `approval-decided` sets `collapsed: true`, `pendingApproval: false`. Reducer is pure and not mutated.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/state.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui
git commit -m "feat(executor): add session UI state reducer"
```

---

### Task 2: Shell header, tabs, and views

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/SessionShell.tsx`
- Create: `packages/client/dsh-invest-executor-session-ui/src/ViewTabs.tsx`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/shell.spec.tsx`

**Interfaces:**
- Produces: `SessionShellProps { view: ExecutorSessionView; ui: SessionUiState; onUi(action: SessionUiAction): void }`
- Renders one `<h1>` title, account filter (`selectedAccountIds`), status badge, five tabs, pause/stop; body switches via `dockTab` only for the dock; view tabs use a separate `activeView`.
- Tabs must not render numeric counts; active underline 2px.

- [ ] **Step 1: Write the failing test**

```tsx
it('renders five tabs without counts and a bottom composer header', () => {
  const html = renderToStaticMarkup(<SessionShell {...props} />);
  expect(html).toContain('对话'); expect(html).toContain('轨迹'); expect(html).toContain('交易详情'); expect(html).toContain('订单历史'); expect(html).toContain('成交历史');
  expect(html).not.toMatch(/对话\s*·\s*\d/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/shell.spec.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement the shell**

Use semantic `<header>`/`nav role="tablist"`/`main`; apply the 76px header skeleton at desktop and wrap at ≤560. Do not copy DSH Lexical composer. The `ViewTabs` counts are deliberately absent.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/shell.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/SessionShell.tsx packages/client/dsh-invest-executor-session-ui/src/ViewTabs.tsx packages/client/dsh-invest-executor-session-ui/tests/shell.spec.tsx
git commit -m "feat(executor): render five-tab session shell"
```

---

### Task 3: Composer dock and executor picker

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/ComposerDock.tsx`
- Create: `packages/client/dsh-invest-executor-session-ui/src/ExecutorPicker.tsx`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/composer.spec.tsx`

**Interfaces:**
- Produces:
  - `ComposerDockProps { view; ui; onUi; onDecideApproval?; children }`
  - `ExecutorPickerProps { executors: readonly ExecutorView[]; selected: readonly string[]; onToggle(id): void; onAll(): void; onClear(): void }`
- Body is above the bar; bar contains fold, tabs, picker. Fold click and bar blank click call `toggle-collapse`; the body has no click handler. Picker shows `selected.length + '/' + executors.length`.

- [ ] **Step 1: Write the failing test**

```tsx
it('puts the bar after the body and never lets the body collapse', () => {
  const html = renderToStaticMarkup(<ComposerDock {...props}><div>ticket</div></ComposerDock>);
  expect(html.indexOf('ticket')).toBeLessThan(html.indexOf('下单'));
  expect(html).not.toContain('onClick');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/composer.spec.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement the dock**

Use CSS classes for `.body`/`.bar`, `max-height` transition 240ms, collapsed body height 0. The bar's click handler ignores `button` and the executor picker. Picker menu uses checkboxes and disables unchecking the last selected item; the all option is checked/indeterminate from count.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/composer.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/ComposerDock.tsx packages/client/dsh-invest-executor-session-ui/src/ExecutorPicker.tsx packages/client/dsh-invest-executor-session-ui/tests/composer.spec.tsx
git commit -m "feat(executor): add collapsible composer dock"
```

---

### Task 4: Compose action/ticket views into the dock

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/views.tsx`
- Modify: `packages/client/dsh-invest-executor-session-ui/package.json` (workspace deps: action-ui, ticket, api)
- Test: `packages/client/dsh-invest-executor-session-ui/tests/views.spec.tsx`

**Interfaces:**
- Produces: `buildSessionViews(input: { view: ExecutorSessionView; onDecide(outcome): void; onTicketSubmit(call: ActionCall): void }): { order: ReactNode; positions: ReactNode; orders: ReactNode }`
- `order` renders the pending `ApprovalThread` when `view.approvals` has an unresolved item; otherwise renders one `Ticket` for the single selected executor; multiple selected shows the prompt.
- `positions`/`orders` render the API projections grouped by executor; no second action form.

- [ ] **Step 1: Write the failing test**

```tsx
it('puts approval in order and never renders a ticket while pending', () => {
  const views = buildSessionViews({ view: viewWithPendingApproval(), onDecide: () => {}, onTicketSubmit: () => {} });
  const html = renderToStaticMarkup(<>{views.order}</>);
  expect(html).toContain('待审批');
  expect(html).not.toContain('提交');
  const ready = buildSessionViews({ view: viewWithoutApproval(), onDecide: () => {}, onTicketSubmit: () => {} });
  expect(renderToStaticMarkup(<>{ready.order}</>)).toContain('手');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/views.spec.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `buildSessionViews`**

Use `ApprovalThread`/`ActionCard` from `dsh-invest-executor-action-ui` and `Ticket` from `dsh-invest-executor-ticket`; pass the selected executor's `ActionView`; when selection length is 0 (should be impossible) or >1, render a prompt instead of a ticket. Do not call the API directly.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/views.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/views.tsx packages/client/dsh-invest-executor-session-ui/tests/views.spec.tsx
git commit -m "feat(executor): compose approval and ticket views"
```

---

### Task 5: Chat, trade, and records views

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx`
- Create: `packages/client/dsh-invest-executor-session-ui/src/TradeView.tsx`
- Create: `packages/client/dsh-invest-executor-session-ui/src/RecordsView.tsx`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/views-content.spec.tsx`

**Interfaces:**
- Produces:
  - `ChatViewProps { view: ExecutorSessionView; mode: ChatMode; onMode(mode: ChatMode): void }` — text-first bubbles; mode menu; no counts; default `balanced`.
  - `TradeViewProps { view: ExecutorSessionView }` — exactly four KPIs (组合权益/未实现盈亏/敞口/挂单·审批) + equity chart placeholder; no positions/orders.
  - `RecordsViewProps { view: ExecutorSessionView; kind: 'orders'|'fills' }` — flat rows + filters; no nested cards.
- `ChatView` does not render a Lexical/textarea composer; `TradeView` does not duplicate the dock; `RecordsView` does not show action cards.

- [ ] **Step 1: Write the failing test**

```tsx
it('renders balanced chat by default and four KPIs only', () => {
  expect(renderToStaticMarkup(<ChatView view={view} mode="balanced" onMode={() => {}} />)).toContain('平衡');
  const html = renderToStaticMarkup(<TradeView view={view} />);
  expect((html.match(/KPI/g) ?? []).length).toBe(4);
  expect(html).not.toContain('持仓账本');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/views-content.spec.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement the three views**

`ChatView`: text + mode menu (`平衡/价格/逻辑`), action cards via action-ui; no textarea. `TradeView`: four KPI cards + an empty equity placeholder; no positions/orders. `RecordsView`: `orders`/`fills` tabs or filter chips, flat rows, account filter display. All read-only.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/views-content.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx packages/client/dsh-invest-executor-session-ui/src/TradeView.tsx packages/client/dsh-invest-executor-session-ui/src/RecordsView.tsx packages/client/dsh-invest-executor-session-ui/tests/views-content.spec.tsx
git commit -m "feat(executor): add chat, trade, and records views"
```
