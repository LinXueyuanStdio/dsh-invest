# Executor Approval Composer Takeover — Design

- Date: 2026-11-22
- Scope: executor session approval surface + composer dock chip size
- Status: agreed in `/grill-me` (2026-11-22)

## Problem

The executor approval today is rendered by `buildDockViews` as the content of the
`order` dock tab. When an approval is pending, the order form is replaced, the
approval is invisible on the other dock tabs, and the approval competes for space
with the ticket. The user wants the approval to behave like DSH's composer
approval: a composer-level takeover, not a card embedded in a tab.

## Reference evidence

- `references/deepseek-harness/packages/client/ui-approval/src/client/ApprovalPanel.tsx`
  is the composer adapter: it selects the pending approval and renders the shared
  card (`ApprovalCard.tsx`) with allow/reject actions.
- `references/deepseek-harness/packages/client/ui-conversation/src/client/skeleton/ConversationContent.tsx:174`
  renders the composer chain:
  `renderSlotChain('conversation.composer', { sessionId, session, pendingInteraction }, { fallback: composerBar, overlay: true })`.
- `references/deepseek-harness/packages/client/ui-slots/src/index.ts:279-286`
  documents `overlay: true`: the fallback stays mounted and is hidden during an
  election, so composer draft/DOM state survives the takeover.
- `references/deepseek-harness/packages/client/ui-approval/src/client/ApprovalCard.tsx`
  is a strip + body + action row card; it handles Enter/Esc locally, focuses
  nothing on its own, and shows a busy state while a decision is in flight.

The approval is therefore a composer-seat concern only: the conversation body and
header/view switching are not frozen by it.

## Decisions

1. **Take over the whole dock.** While any approval is pending, the normal
   `ComposerDock` (bar, fold, order/positions/orders chips, account strips,
   executor picker, body) is hidden. The approval card is the visible composer
   surface. The footer statistics row (`SessionStatusLine`) stays below.
2. **Hide, do not unmount, the normal dock.** The dock stays mounted inside the
   composer seat with `hidden` so the ticket draft, order-book state, dock tab,
   and collapsed state survive. After the last decision the dock is revealed in
   its previous state (`approval-pending` no longer expands it and
   `approval-decided` no longer collapses it).
3. **Queue: one card at a time.** Pending approvals are ordered by
   `remainingMs` ascending when selecting the first card and when selecting the
   next one after a decision. The currently visible card is stable: a newly
   arrived, more urgent approval does not replace it; if the active card
   disappears (decision from another window, timeout), the most urgent remaining
   card is selected. The head shows the current position / total.
4. **The approval card is the composer surface.** It keeps the amber approval
   identity, becomes composer-sized (12px radius, 12–14px padding, 12px side
   margins), and uses a warning strip with the title, status, and queue count.
   Body: executor/order/notional, reason, countdown, on-timeout reading.
   Actions: reject / approve once, right aligned.
5. **Approval settings behind a disclosure.** The timeout-policy three-way
   selector and the simulate-timeout control move into a `<details>` block
   labelled 审批设置 / Approval settings in composer mode. The countdown and the
   "on timeout …" reading remain visible in the body. Inline mode keeps the
   current layout.
6. **Transition is immediate.** After a successful decision the active card is
   removed (the next card appears, or the normal dock is revealed). No
   confirmation pause. The decision is already visible in chat/trajectory/order
   state.
7. **Autofocus + local keys.** When the takeover appears (and when the next card
   becomes active) the card is focused with `preventScroll`. Inside the card,
   Enter approves and Esc rejects; inputs, buttons, the settings summary and
   composition/held keys do not trigger a decision. No host-global default
   shortcuts are registered.
8. **Decision failures stay inline.** A failed approve/reject or policy update
   shows `操作失败：<message>` above the card actions and keeps the same card
   open and enabled for retry. It must not set the page-level `error` state
   (which replaces the whole session page with the read-failure view).
9. **Top tabs stay usable.** The approval occupies the composer seat only; the
   five top tabs (对话/轨迹/交易详情/订单历史/成交历史) remain switchable while the
   approval is pending.
10. **Dock chips grow.** 下单 / 持仓 / 挂单 chips: `32px` height, `13px` font,
    `0 14px` horizontal padding, `9px` radius. Text stays vertically centered
    (`inline-flex`, `align-items:center`, `line-height:1`). The bar minimum
    height stays `42px`.

## Non-goals

- No change to the approval decision wire format, policy values, or timeout
  semantics.
- No host-global shortcut registration (repository rule: plugins declare no
  default keys).
- No new npm dependency. The approval card remains in
  `dsh-invest-executor-action-ui`; the composer adapter lives in
  `dsh-invest-executor-session-ui`.
- No redesign of the top tabs or the footer statistics row.

## Acceptance

- With a pending approval, no dock bar/chips/picker are visible; the approval
  card occupies the composer seat on every top tab; the footer statistics row
  remains.
- The hidden dock is still in the DOM; the ticket draft and dock state survive
  and are restored when the approval clears.
- With two pending approvals, the more urgent one is shown; after deciding it,
  the other is shown. A newer, more urgent approval does not replace the active
  card.
- Enter on the focused card approves; Esc rejects; Enter on the settings summary
  toggles settings and does not decide.
- A failed decision shows the inline error, keeps the card open, and the rest of
  the page remains usable.
- The three chips measure 32px high, 13px font, 14px horizontal padding, 9px
  radius; labels are vertically centered.

## Integration note

The same takeover applies to the chart-page executor ticket (`packages/dsh-invest/src/client/chart/executor-ticket.tsx`): while an approval is pending it renders `SessionApprovalComposer` instead of the ticket, keeps the decision error/retry inside the card, and wires the timeout policy. The session shell and the chart ticket are the two composer seats.

## Footer session clock

For `every` schedules the projection advances `nextAt` to `at + everyMs` on every tick, so the footer countdown reflects the next tick rather than the initial `clock/started` time. Host-half change; restart dsh web.

## Order-card ownership

Approval order info is rendered by the executor's registered `OrderCard` via `ApprovalView.orderView` (proposed order, status `intent`); composer, chat approval thread and order history share the same resolution, with string/generic fallbacks only when no provider card exists.

## Order card visual system

All provider order cards are rendered through `OrderCardFrame` (side rail, quote block, status stamp, fill progress) in `dsh-invest-executor-ui`; see the 2026-11-23 order-card design spec.

## Footer clock and session stats

The clock display floors the final second and rolls an `every` schedule past a stale `nextAt`, so the chat tick lands at `00:00` and the countdown does not freeze. The detail popup shows the concrete schedule (interval/Cron/RRULE), next tick with remaining, last tick, cause and counters. The turns/steps popup is aggregate-only, following DSH ActivityPill: counts, completed/running turns, average steps, completed and average duration; no per-turn list.

## Composer dock spacing

Dock-to-clock and clock-to-page-bottom both use 4px (plus the stats pill's 1px padding), matching DSH's InputBar status strip; the 4px dock margin is reserved inside the composer seat so it survives the narrow footer wrapping.
