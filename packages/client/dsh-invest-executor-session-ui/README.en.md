# dsh-invest-executor-session-ui

[中文](README.md) | English

The right-side workbench for an executor session: five tabs (chat / trajectory / trade details / order history / fill history), an account multi-select next to the title, three chat modes, and a collapsible bottom dock holding order / positions / orders plus the executor multi-select. It mounts the per-product ticket from [`dsh-invest-executor-ticket`](../dsh-invest-executor-ticket/) and the approval card from [`dsh-invest-executor-action-ui`](../dsh-invest-executor-action-ui/) inside one shell.

## Responsibility

It owns three things: **UI state** (`src/state.ts`, a pure reducer plus selectors, together with menu-open flags, the chat page size and dock filter drafts that stay local to components), the **four-part skeleton** (title row / tablist / body / composer dock in `src/SessionShell.tsx`), and **projection** (turning `ExecutorSessionView` into chat rows, trajectory rows, four KPIs, and flat order and fill rows). It also decides which dock pane to show — approval, ticket or a prompt — in `buildDockViews` (`src/views.tsx`).

It does not call the API (HTTP and SSE live in the core client half), does not read `session.v1.jsonl`, does not draw the ticket or the approval card internals (those are components from the two packages above; this package only picks which one to mount and when), does not judge risk or permissions, and does not persist preferences — `SessionUiState` is in-memory and rebuilt on reload. All UI copy is hard-coded Chinese with no dictionary.

## Place in the dependency graph

| Direction | Package | Notes |
|---|---|---|
| Upstream | [`dsh-invest-executor-api`](../../api/dsh-invest-executor-api/) | `import type` only: `ExecutorSessionView`, `OrderView`, `FillView`, `ApprovalView`, `ActionCall` and friends |
| Upstream | [`dsh-invest-executor-ticket`](../dsh-invest-executor-ticket/) | `Ticket`, `createTicketModel`, `createTicketDraft`, `resolveTicketVariant`, `OrderBookLevel` — this package supplies capabilities and the book loader |
| Upstream | [`dsh-invest-executor-action-ui`](../dsh-invest-executor-action-ui/) | `ApprovalRequest` (dock card), `ApprovalThread` (chat thread), `ACTION_LABELS` |
| Upstream | `@deepseek-ai/dsh-client-ui-primitives` | Only `Menu` — the account filter, executor picker, chat mode menu and record filters |
| Downstream | [`dsh-invest`](../../dsh-invest/) (core client half) | `src/client/executor-session.tsx` injects the styles and renders `SessionShell`; `src/client/executor-session-page.tsx` polls the view, holds `SessionUiState` and forwards actions |

Every reference to `dsh-invest-executor-api` in `src/` is a type import. This package never imports the core package (the core already depends on it, so that would be a cycle) and never imports a provider.

## Public surface

`src/index.ts` is a barrel of 13 `export *` lines. By purpose:

- **State machine**: `ChatMode`, `SessionView`, `DockTab`, `SessionUiState`, `SessionUiAction`, `CreateSessionUiStateOptions`, `ExecutorPickerState`; functions `createSessionUiState`, `reduceSessionUi`, `executorPickerState`, `visibleAccountIds`.
- **Label formatting**: `kindLabel`, `executorName`, `executorLabel`, `modeLabel`, `orderStatusLabel`, `fillSourceLabel`, `clockSummary`, plus the `SESSION_STATUS_LABEL`, `MODE_LABEL`, `ORDER_STATUS_LABEL`, `FILL_SOURCE_LABEL` and `CLOCK_STATUS_LABEL` tables. The function-shaped formatters always fall back on unknown values (for example `orderStatusLabel` returns `'状态更新'` and `fillSourceLabel` returns `'来源未知'`) and never throw; the tables are plain key lookups.
- **Skeleton and controls**: `SessionShell`, `SessionHeader`, `AccountFilter`, `ViewTabs`, `ExecutorPicker`, `ComposerDock`, each with its `*Props`.
- **Views**: `ChatView`, `TrajectoryView`, `TradeView`, `RecordsView` and their props, plus the pure helpers `buildChatRows`, `filterOrders`, `filterFills` and the types `ChatRow`, `RecordKind`, `RecordFilters`.
- **Dock composition**: `buildDockViews`, `pendingApprovalOf`, `DockViews`, `DockOrderKind`, `DockPromptReason`.
- **Styles**: `SESSION_UI_CSS` and `ensureSessionUiStyles`.

```ts
export function createSessionUiState(options: CreateSessionUiStateOptions): SessionUiState;
export function reduceSessionUi(state: SessionUiState, action: SessionUiAction): SessionUiState;
export function pendingApprovalOf(view: ExecutorSessionView, ui: SessionUiState): readonly ApprovalView[];
export function ensureSessionUiStyles(doc: Document = document): () => void;
```

## Usage

The minimal form is what the core package does: the caller owns `SessionUiState` and every interaction dispatches exactly one action.

```tsx
import { useEffect, useState } from 'react';
import { SessionShell, createSessionUiState, ensureSessionUiStyles, reduceSessionUi } from 'dsh-invest-executor-session-ui';

const [ui, setUi] = useState(() => createSessionUiState({
  executorIds: view.executors.map((entry) => entry.executorId),
  accountIds: view.accounts.map((entry) => entry.accountId),
  pendingApprovalIds: view.approvals.filter((entry) => entry.outcome === undefined).map((entry) => entry.actionId),
}));
useEffect(() => ensureSessionUiStyles(), []);

return (
  <SessionShell
    view={view}
    ui={ui}
    onUi={(action) => setUi((current) => reduceSessionUi(current, action))}
    onDecideApproval={(actionId, outcome) => decide(actionId, outcome)}
    onSubmitTicket={(call) => submit(call)}
  />
);
```

`createSessionUiState` requires at least one executor (an empty array throws), so build the state after the view arrives. The reducer is usable on its own without rendering:

```ts
let s = createSessionUiState({ executorIds: ['paper:binance:usdm', 'live:binance:spot'] });
s = reduceSessionUi(s, { type: 'toggle-executor', id: 'paper:binance:usdm' });
s.selectedExecutorIds; // ['paper:binance:usdm'] — the last one cannot be unchecked
s = reduceSessionUi(s, { type: 'clear-all-executors' });
s.selectedExecutorIds; // ['paper:binance:usdm'] — back to the declared first, never empty
```

## Invariants

- `createSessionUiState({ executorIds: [] })` throws `executorIds must not be empty`. Do not render the shell before the executor list exists.
- The executor selection always keeps at least one entry: `toggle-executor` is a no-op when it would remove the last one, and `clear-all-executors` keeps the first declared executor. `selectionCleared` only switches off the indeterminate visual; it never changes the selection set.
- The account filter only affects chat, trade-detail KPIs, order history, fill history and the dock's orders list. It never reads or writes `selectedExecutorIds`, and it does not filter the positions ledger (which follows the executor selection only). Conversely, **approvals are never filtered by account or executor** — `pendingApprovalOf` looks only at `outcome === undefined` and `decidedApprovalIds`, so a live approval on a filtered-out account still shows.
- Dock branch precedence is fixed: approval → collapsed (hidden) → no executor → multiple executors → ticket → no available order action. Approval wins over collapse, so a pending approval is still shown while the dock is collapsed.
- A ticket mounts only when exactly one executor is selected and that executor has an `available` `order.place` action. If `createTicketModel` throws, the dock degrades to a prompt; the error never escapes to the caller.
- Both `approval-decided` and `order-submitted` collapse the dock, and a decided approval cannot be re-opened by `approval-pending`. After a decision the ticket stays unmounted until the user expands the dock.
- The state layer (reducer and selectors) is pure and `SessionUiState` is read-only. The package's only side effect lives in `styles.ts`: `ensureSessionUiStyles` injects one `<style data-dsh-invest-executor="session-ui">` plus a second motion `<style>` per `Document`, and the returned disposer removes both and clears the injected marker so a later mount can inject again.
- Every top-level selector starts with `.dsh-invest-executor-session*`. `.dsh-invest-executor-session` is the `container-type: inline-size` container, so responsiveness uses `@container` only; `@media` appears solely for `prefers-reduced-motion`.
- Component `useState` holds visual state only (menu open flags, `ChatView`'s `visibleCount`, the order/fill filter drafts in `SessionShell`). Any UI state that crosses components or must survive a replay belongs in the reducer.

## Known limitations and deferred work

- `SessionShellProps.now` and `ViewTabsProps.onPause` / `onStop` are declared but read by nothing. The pause and stop buttons are rendered by `SessionShell` itself through `SessionShellProps.onPause` / `onStop`; passing the callbacks to `ViewTabs` does nothing.
- `RecordFilters.side` is declared but no filter function reads it, and neither `OrderView` nor `FillView` carries a direction field. The real filter keys are `status` for orders, `liquidity` for fills, and `symbol`, `executor`, `date` for both.
- The equity curve in trade details is a placeholder block (`data-equity-placeholder`); no line is drawn.
- Whenever `selectedAccountIds` is non-empty — the default is all accounts — the trade-detail KPIs add the per-account `equity` / `unrealizedPnl` strings as plain numbers with no FX conversion, so HKD and USDT are summed together; only an empty list falls back to the aggregated `portfolio` from the view.
- `package.json` declares `clsx`, but `src/` never imports it.
- All UI copy (labels, prompts, status words) is hard-coded Chinese spread across `labels.ts` and the views; adding a language requires a dictionary first.

## Development

```bash
pnpm --filter dsh-invest-executor-session-ui exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-session-ui exec tsc --noEmit -p tsconfig.tests.json
pnpm --filter dsh-invest-executor-session-ui exec vitest run
```

- Contract source: `docs/invest/index.html` §05 (05.0–05.7); the visual mock is `docs/invest/ui.html`.
- Implementation plan: [2026-11-21-invest-executor-13-client-session-ui.md](../../../docs/superpowers/plans/2026-11-21-invest-executor-13-client-session-ui.md).
- Neighbours: [executor-ticket](../dsh-invest-executor-ticket/), [executor-action-ui](../dsh-invest-executor-action-ui/), [executor-api](../../api/dsh-invest-executor-api/), and the core consumer [dsh-invest](../../dsh-invest/).
