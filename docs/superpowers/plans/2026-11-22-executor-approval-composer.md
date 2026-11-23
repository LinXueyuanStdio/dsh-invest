# Executor Approval Composer Takeover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move executor approvals out of the `order` dock tab into a composer-level takeover that mirrors DSH's `conversation.composer` approval overlay, and enlarge the three dock chips.

**Architecture:** `SessionShell` keeps the normal `ComposerDock` mounted but hidden whenever `pendingApprovalOf(view, ui)` is non-empty, and renders a new `SessionApprovalComposer` in the composer seat. The composer picks one approval at a time (most urgent first, current card stable), and renders the existing action-ui `ApprovalRequest` card in a new `composer` variant: composer-sized surface, warning strip with queue position, settings disclosure, inline error, autofocus, local Enter/Esc. The page keeps approval decision errors in a separate `approvalError` state so failures never replace the session page. The three dock chips become 32px/13px/14px/9px in the existing scoped stylesheet.

**Tech Stack:** React 18 + TypeScript, Vitest + jsdom, pnpm workspace, CSS container queries, existing `@deepseek-ai/dsh-client-ui-primitives` icons, existing action-ui card.

**Spec:** `docs/superpowers/specs/2026-11-22-executor-approval-composer-design.md`

## Global Constraints

- No new npm dependencies; reuse `dsh-invest-executor-action-ui` and `@deepseek-ai/dsh-client-ui-primitives`.
- No host-global default shortcuts. Enter/Esc are handled only inside the focused approval card.
- The normal dock must stay mounted during the takeover and be hidden with the `hidden` attribute; never unmount it for an approval.
- Exact UI values: approval card composer surface radius `12px`, padding `12px 14px`, side margins `12px`, warning strip, queue position `index / total`; chip height `32px`, font `13px`, horizontal padding `14px`, radius `9px`; dock bar minimum height `42px`.
- User-facing copy lives in the action-ui / session-ui `i18nZh.ts` + `i18nEn.ts` pairs, never as Chinese literals in TSX. Both languages change together.
- New selectors start with `.dsh-invest-executor-`; responsive rules use `@container`, never viewport media queries (except reduced motion).
- Verify only the affected package tests, the affected typechecks, and the core build. Do not run the full repository test suite.
- Commit only the files of your task, by path. Concurrent agents' work remains in the tree untouched.
- A failed approval decision must not set the page-level `error` (which renders the read-failure page); it shows inline on the same card and leaves the card enabled for retry.

## Review Focus

1. **Queue edge cases:** equal or zero `remainingMs`, the active approval disappearing because another window decided it or it timed out, and a newer more urgent approval arriving while a card is open. Expected: one card, most urgent at selection time, no mid-read replacement, next card after the active disappears.
2. **Decision failure and repeated submit:** approval endpoint fails or the user presses Enter twice. Expected: inline error on the same card for the matching `actionId`, card stays open, actions re-enable when `busy` clears, page remains the session page.
3. **Hidden dock state:** ticket draft, order-book state, selected dock tab and collapsed flag survive an approval takeover; switching top tabs while pending keeps the approval visible; after the last decision the dock returns in its prior state.
4. **Keyboard/focus:** the card is focused with `preventScroll`; Enter on the settings `<summary>`, on policy buttons, in inputs, during IME composition or on key repeat must not decide; Esc on the card rejects.
5. **Narrow/long content:** at 390px the approval strip/actions/320px-wide card and the 32px chips with the executor picker still fit or scroll without clipping; long reason, error text, and notional wrap inside the card.


## Decision log (grilling Q&A, verbatim)

The original request that started the grilling:

> 1. 下单、持仓、挂单 这 3 个 chip 可以大一点，字也大一点
> 2. 参考下 references/deepseek-harness 的 ui-conversation 及其 下面 composer 面板的approvel 相关实现，我们的 approval 也应该类似，而不是嵌入为一个组件。

The questions, every option offered, and the answer selected are recorded verbatim below. The spec condenses the outcome; this log keeps the trade-offs that led to it.

### Q1 — Approval takeover scope

**Question (verbatim):** 参考 DSH：审批是往 `conversation.composer` 这条 chain 里注册一个选择器，有待审批时整个 composer 输入区被 ApprovalPanel 接管（默认的 InputBar 不再渲染）。我们的「composer」是底部 dock（含折叠、下单/持仓/挂单 chips、账户行、执行器 picker 和正文）。你希望审批接管到哪一层？

**Options (verbatim):**
- **接管整个 dock（推荐）** — 有待审批时隐藏 dock 的 bar + 正文（折叠按钮、三个 chip、账户行、执行器 picker 一起消失），整块换成审批面板；底部那行统计保留。决定后恢复进入审批前的折叠/内部 tab 状态。这最接近 DSH 的 composer chain 接管，也避免审批还开着时继续下单。
- **只接管 dock 正文** — 保留 dock 的 bar（折叠、三个 chip、账户行、执行器 picker），只把正文换成审批。chips 仍可切换，但切到哪个 tab 看到的都是审批。
- **审批卡片放在 composer 上方** — composer 原样保留，审批作为 dock 上方的一条独立卡片/横幅出现；不阻断下单。

**Answer (verbatim):** 接管整个 dock（推荐）

**Trade-off accepted:** 审批期间失去 dock 的折叠、chips、账户行和执行器 picker 的可用性，换取 composer 级阻断、不会被其他 dock tab 藏起来，也不能一边审批一边下单；底部统计保留。

### Q2 — Multiple pending approvals

**Question (verbatim):** 我们的 `view.approvals` 可以同时有多个 pending。完整接管后，多个待审批在审批面板里怎么呈现？

**Options (verbatim):**
- **一次一张，依次处理（推荐）** — 一次只显示一张审批卡；标题显示「待审批 · 1 / 3」，决定后自动切到下一张，最后一张决定完恢复正常 composer。和 DSH 一次一个 pending interaction 的模型一致，卡片不会被堆得很长。
- **全部堆叠展示** — 接管面板里把当前所有待审批卡片纵向堆叠、可滚动，用户自己挑顺序；全部决定完才恢复 composer。
- **一次一张 + 可切换** — 一次显示一张，但顶部给 1/3、上一个/下一个切换，允许用户先处理后面的审批。

**Answer (verbatim):** 一次一张，依次处理（推荐）

**Trade-off accepted:** 放弃一次看到全部待审批的全局视野，换取卡片高度可控、与 DSH 一次一个 pending interaction 的节奏一致。

### Q3 — Queue order

**Question (verbatim):** 一次一张时，先显示哪一张？

**Options (verbatim):**
- **最紧急的先（推荐）** — 按 `remainingMs` 从小到大，最快超时的先出现；每次决定后重新排序。避免排在后面的审批悄悄超时。
- **先到先处理** — 按 view.approvals 里的到达顺序，最早的先处理；更符合 FIFO，但可能先看到剩余时间更长的。

**Answer (verbatim):** 最紧急的先（推荐）

**Trade-off accepted:** 放弃严格 FIFO，换取最快超时的审批先被处理，降低排在后面的审批悄悄超时的风险。

### Q4 — Controls kept on the card

**Question (verbatim):** 完整接管后，审批卡上保留哪些现有控件？（现在是：目标/订单/金额、reason、超时倒计时、超时后策略三选、模拟超时、拒绝/批准一次）

**Options (verbatim):**
- **设置收进展开区（推荐）** — 主区域只留：标题/倒计时、执行器 + 订单 + 名义金额、reason、拒绝 / 批准一次；现有的「超时后策略」三选和「模拟超时」收进一个「审批设置」展开区，需要时再打开。最接近 DSH ApprovalCard 的密度，也不丢现有能力。
- **保留完整现有卡片** — 整张现有 ApprovalRequest 原样搬进接管面板（含超时策略三选、模拟超时按钮）；控件最全，但主卡片会比 DSH 那套重很多。
- **极简，只留批准/拒绝** — 参考 DSH 只留拒绝/批准一次和简短 reason；超时策略与模拟超时完全从这张卡移除。

**Answer (verbatim):** 设置收进展开区（推荐）

**Trade-off accepted:** 主卡片上不能一眼看到/切换超时策略，换取接近 DSH ApprovalCard 的决策密度；高级控件仍在一个展开区内可达。

### Q5 — Transition after a decision

**Question (verbatim):** 一张审批决定之后，接管面板怎么过渡？

**Options (verbatim):**
- **立即切走/恢复（推荐）** — 批准/拒绝后卡片立即解除（决定已进 chat/trajectory 和订单状态）；还有待审批就切到下一张，最后一张决定完直接恢复原 composer。和 DSH 的 pending interaction 解除后 InputBar 立刻回来一致。
- **短暂停留显示结果** — 卡片先显示约 700ms 的「已批准 / 已拒绝」再切走；反馈更明确，但会拖慢下一张审批和恢复 composer。
- **立即恢复 + 底部提示** — 卡片立即切走，但底部统计行短暂出现一条「已批准」提示；恢复最快，结果靠提示补一眼。

**Answer (verbatim):** 立即切走/恢复（推荐）

**Trade-off accepted:** 决定后没有停留的「已批准/已拒绝」回执，换取下一张审批或恢复 composer 的最短延迟；结果由 chat/轨迹/订单状态承载。

### Q6 — Focus and keyboard

**Question (verbatim):** 审批接管出现时，键盘焦点和 Enter/Esc 怎么处理？参考实现的卡片本身也需要焦点在卡内才响应 Enter/Esc。

**Options (verbatim):**
- **自动聚焦卡片 + 局部 Enter/Esc（推荐）** — 接管出现时把焦点放到审批卡容器（每切到下一张也重新聚焦）；卡片内 Enter=批准、Esc=拒绝，组合键/输入框内不触发。只做局部键盘，不向宿主注册全局 Enter/Esc（遵守本仓库不给插件设默认键位的约定）。
- **不自动聚焦** — 不主动抢焦点；用户点一下卡片或 Tab 进去后 Enter/Esc 才生效。更安静，但接管后键盘默认用不了。
- **聚焦批准按钮** — 自动聚焦「批准一次」按钮；Enter 走按钮、Esc 仍由卡片处理。更容易误按批准。

**Answer (verbatim):** 自动聚焦卡片 + 局部 Enter/Esc（推荐）

**Trade-off accepted:** 放弃全局 Enter/Esc 的便利，换取不向宿主注册默认键位、不误触；键盘只在卡片持有焦点时生效。

### Q7 — Outer container

**Question (verbatim):** 完整接管后，审批卡的外层容器怎么处理？现在的 ApprovalRequest 自带 9px 圆角、amber 描边和面板底色。

**Options (verbatim):**
- **审批卡就是 composer 表面（推荐）** — 接管时不再渲染 dock 的圆角外壳，审批卡自己就是 composer 表面（保留同样的左右 12px 边距和底部统计行）。和 DSH 的 ApprovalPanel 作为 composer entry 一致，不会出现「卡套卡」的双边框。
- **保留 dock 外壳 + 卡片嵌入** — 保留 dock 的 14px 圆角外壳，审批卡（自带 amber 描边/背景）嵌在外壳里；视觉更连续，但会有双层卡面。
- **保留 dock 外壳 + 去卡片底色** — 保留 dock 外壳；给审批卡加一个 composer 变体，去掉它自己的背景/描边，只留内容。

**Answer (verbatim):** 审批卡就是 composer 表面（推荐）

**Trade-off accepted:** 放弃 dock 外壳的视觉连续性，换取审批卡作为 composer 表面的完整尺度，并避免「卡套卡」的双层边框。

### Q8 — Top tabs (first asking)

**Question (verbatim):** 审批接管 composer 时，顶部那排页签（对话/轨迹/交易详情/订单历史/成交历史）怎么处理？

**Options (verbatim):**
- **顶部页签保持可用（推荐）** — 审批只占 composer；对话/轨迹/交易详情/订单历史/成交历史仍可切换，方便在批准前核对持仓和订单。审批卡在哪个顶部页签下都可见。
- **冻结顶部页签** — 审批期间冻结顶部页签，只留审批卡；上下文最聚焦，但批准前没法核对其他页面。
- **部分锁定** — 只允许看对话/轨迹，交易详情和订单历史暂时锁住，避免审批期间误操作。

**Answer (verbatim):** 调研 deepseek-harness 的实现后再问我

**Trade-off deferred:** 先不选；按 Q11 的调研结果再定。

### Q9 — Decision failure

**Question (verbatim):** 审批请求失败时（比如批准接口 500），接管面板怎么反馈？现在页面会把这类错误设置成整页 error，直接切到错误页。

**Options (verbatim):**
- **卡片内联错误，留在当前卡片（推荐）** — 卡片内、操作按钮上方显示错误（如「批准失败：…」），卡片保持打开、按钮重新可用；不把页面级 error 状态打满导致整页变成「加载失败」。超时策略更新失败也走同一处。
- **页面级错误页** — 沿用现在的页面级 error：把整页替换成错误页 + 重试。简单，但会丢掉当前会话界面和审批上下文。
- **Toast 提示** — 卡片保持打开，错误用宿主 Toast/底部提示显示，卡片内不显示文字。

**Answer (verbatim):** 卡片内联错误，留在当前卡片（推荐）

**Trade-off accepted:** 放弃整页错误页的简单实现，换取保留会话上下文、当前审批卡和就地重试。

### Q10 — Card scale

**Question (verbatim):** 审批卡成为 composer 表面后，视觉尺度按哪种做？

**Options (verbatim):**
- **放大成 composer 尺寸的卡（推荐）** — 保留审批的 amber 提醒色和描边，但按 composer 表面放大：左右同 dock 的 12px 边距、圆角 12（现 9）、内边距 12–14（现 9/10），顶部一条 warning 色 strip「待审批 · 1 / 3」，正文放执行器/订单/金额/reason，底部右侧拒绝/批准，策略设置收在展开区。接近 DSH ApprovalCard 的 strip/body/action row 结构。
- **保持现有紧凑卡样式** — 只把现有 9px 圆角、9/10 内边距的卡片横向铺满，不改尺度；改动最小，但看起来仍像嵌进去的小卡片。
- **回到 dock 外壳尺度** — 套回 dock 的 14px 外壳，卡片内容去底色；之前已否掉卡套卡，但这是第三种视觉取向。

**Answer (verbatim):** 放大成 composer 尺寸的卡（推荐）

**Trade-off accepted:** 放弃最小改动的紧凑卡，换取 composer 尺度的可读性，并与 DSH 的 strip/body/action row 结构对齐。

### Q11 — Top tabs after researching DSH

**Question (verbatim):** 查过 DSH：审批是 `conversation.composer` chain 的 overlay，默认 composer 被隐藏（`overlay:true` 且保持挂载），对话正文与 header/视图不受影响。据此，我们的顶部页签在审批接管期间应该怎么处理？

**Options (verbatim):**
- **保持可用 + 正常 dock 隐藏不卸载（推荐）** — DSH 的 `ConversationContent` 用 `renderSlotChain('conversation.composer', ..., { fallback: composerBar, overlay: true })`：审批只接管 composer 这一个座位，fallback 保持挂载但隐藏（草稿/DOM 状态不丢），对话正文、header、视图切换都不受影响。我们也保留顶部页签可用，审批卡在任意顶部页签下都可见；同时把正常 dock 隐藏而不是卸载，保留票据草稿/盘口/内部 tab。
- **冻结顶部页签** — 审批期间冻结顶部页签，只留审批卡，上下文最聚焦，但和 DSH 的行为不一致。
- **部分锁定** — 只允许对话/轨迹，交易详情和订单历史锁住，避免审批期间误操作。

**Answer (verbatim):** 保持可用 + 正常 dock 隐藏不卸载（推荐）

**Trade-off accepted:** 放弃冻结页签的强聚焦，换取审批期间仍能核对上下文；同时放弃卸载 dock 的简单性，换取草稿/盘口/内部 tab 状态不丢。

### Q12 — Queue stability

**Question (verbatim):** 一次一张且按最紧急排序时，如果用户正在看 A，新来了更紧急的 B，要不要把 A 换掉？

**Options (verbatim):**
- **当前卡稳定，不被抢占（推荐）** — 已经显示的那张保持到用户决定（或它超时消失）为止；只有决定完/消失后才按 remainingMs 重排选下一张。头部仍显示总数和队列，新来的更紧急审批不会把用户正在读的卡换掉。
- **始终按最紧急实时抢占** — 每次渲染都按 remainingMs 重排；新来的更紧急审批会立刻顶掉当前卡，可能把用户正在点的按钮换走。
- **保留 + 提示可切换** — 当前卡保留，但如果来了更紧急的，在卡片上方出一条「有更紧急的审批」可点击切换的提示。

**Answer (verbatim):** 当前卡稳定，不被抢占（推荐）

**Trade-off accepted:** 新来的更紧急审批不会立刻顶掉当前卡，可能多等一会儿（但仍计入队列）；换取用户正在读/点的卡不被换走。

### Q13 — Dock chip size

**Question (verbatim):** 下单 / 持仓 / 挂单三个 chip 放大到什么档位？（现在 27px 高、11.5px 字号、左右 10px、圆角 8）

**Options (verbatim):**
- **32px / 13px（推荐）** — 高度 32（现 27）、字号 13（现 11.5）、左右 padding 14（现 10）、圆角 9；dock bar 最小高度 42 不变。390px 下「折叠 + 三个 chip + 执行器 picker」仍能排下。
- **30px / 12.5px** — 高度 30、字号 12.5、左右 padding 12、圆角 8；变化更克制，dock bar 高度完全不变。
- **36px / 14px** — 高度 36、字号 14、左右 padding 16、圆角 10；存在感最强，但窄屏下 dock bar 会更挤，可能要先隐藏 picker 的一部分。

**Answer (verbatim):** 32px / 13px（推荐）

**Trade-off accepted:** 放弃更保守的 30/12.5 和更夸张的 36/14；换取明显更大但仍能在 390px 下与折叠按钮、执行器 picker 同排。

## Reference research (deepseek-harness, 0.2.2-rc.3)

These are the files that define the behaviour the plan copies. The implications below are already folded into the tasks.

- `references/deepseek-harness/packages/client/ui-approval/src/client/index.ts` registers the approval as a **composer chain entry** at `conversation.composer` (`priority: 1`) whose `select` returns the pending `PendingApproval`; the shared card is a factory slot `conversation.approval.card`. It also registers fixed Enter/Esc shortcut references `approval.allow` / `approval.reject`; this repository forbids plugin default shortcuts, so Task 2 keeps the same keys **local to the focused card**.
- `references/deepseek-harness/packages/client/ui-approval/src/client/ApprovalPanel.tsx` is the composer adapter: it renders the shared factory card with `requestKey`, title/reason, `canAnswer`, `onAllow` (`allowed-once`) and `onReject` (`rejected`). Our `SessionApprovalComposer` is the equivalent adapter; `ApprovalRequest` is the shared card.
- `references/deepseek-harness/packages/client/ui-conversation/src/client/skeleton/ConversationContent.tsx:174` calls `renderSlotChain('conversation.composer', { sessionId, session, pendingInteraction }, { fallback: composerBar, overlay: true })`. The approval only owns the composer seat; the conversation body/header are untouched.
- `references/deepseek-harness/packages/client/ui-slots/src/index.ts:279-286` documents `overlay: true`: the fallback stays **permanently mounted**, an election **hides** it (wrapped, `display:none`) instead of unmounting it, so drafts and DOM state survive. Task 4 uses a wrapper with `hidden` for the same reason; Task 5 proves the ticket input survives.
- `references/deepseek-harness/packages/client/ui-approval/src/client/ApprovalCard.tsx` is the structural model: a **strip** (`StateDot` + waiting label), a scrollable **body** (headline, description, optional correlated detail), and a right-aligned **action row** (reject / allow once / optional allow always). It is keyed by `requestKey`, sets `answered` while the decision is in flight, disables the buttons, and handles Enter/Esc/composition locally. Task 2 mirrors strip → body → action row, the per-request `key`, the busy state, and the local keys.
- `references/deepseek-harness/packages/client/ui-approval/src/client/ApprovalPanel.module.css` sizes the card: strip `10px 16px`, body `12px 16px 0` with `max-height: var(--dsh-composer-text-max-height)`, action row `14px 16px`, card border warning, radius xl. Task 2 adopts the same proportions (scaled to our 12px side margins), the body max-height/scroll and the right-aligned action row; the composer variant cannot let a long reason push the actions off-screen.
- `references/deepseek-harness/packages/client/ui-chat/src/client/chat/ApprovalCommand.tsx` is only the **correlated detail** renderer (`conversation.approval.detail`) for a tool call; it is not the approval surface. Our equivalent detail is the order/notional/reason grid inside the card; Task 2 keeps it in the body.
- The reference host serialises pending interactions through its session pending-interaction registry (one `PendingApproval` at a time). Our `view.approvals` can contain several; the **queue** in Task 3 is a domain extension. It keeps the reference's one-card-at-a-time shape while adding Q2/Q3/Q12's rules.
- The reference's approval composer replaces the whole composer fallback, which also hides the composer dock statistics (they live inside `InputBar`). We deliberately **keep** the footer statistics row (`SessionStatusLine`) below the approval card, per Q1/Q7; this is an intentional difference.

---

## File Structure

- `packages/client/dsh-invest-executor-action-ui/src/ApprovalRequest.tsx` — shared approval card; gains `variant`, `queue`, `error`, `autoFocus`.
- `packages/client/dsh-invest-executor-action-ui/src/styles.ts` — composer variant surface, strip, settings, error, queue styles.
- `packages/client/dsh-invest-executor-action-ui/src/i18nZh.ts` / `i18nEn.ts` — queue, settings, error keys.
- `packages/client/dsh-invest-executor-action-ui/tests/approval-request.spec.tsx` — composer and inline card tests.
- `packages/client/dsh-invest-executor-session-ui/src/SessionApprovalComposer.tsx` — **new** queue/focus/error adapter.
- `packages/client/dsh-invest-executor-session-ui/src/SessionShell.tsx` — composer seat, hidden dock, approval adapter wiring, no auto-collapse effect.
- `packages/client/dsh-invest-executor-session-ui/src/state.ts` — approval actions stop changing `collapsed`.
- `packages/client/dsh-invest-executor-session-ui/src/views.tsx` — remove the embedded approval branch from the order pane.
- `packages/client/dsh-invest-executor-session-ui/src/styles.ts` — composer seat/approval wrapper styles and chip sizing.
- `packages/client/dsh-invest-executor-session-ui/src/index.ts` — export the new composer/types.
- `packages/client/dsh-invest-executor-session-ui/tests/approval-composer.spec.tsx` — **new** queue/focus/error tests.
- `packages/client/dsh-invest-executor-session-ui/tests/approval-flow.spec.tsx`, `responsive.spec.tsx`, `state.spec.ts`, `views.spec.tsx`, `dock-chips.spec.tsx` (new) — takeover, dock-state, reducer and chip tests.
- `packages/dsh-invest/src/client/executor-session.tsx` — surface carries `approvalError`.
- `packages/dsh-invest/src/client/executor-session-page.tsx` — `approvalError` state for approve/reject and policy failures.
- `packages/dsh-invest/tests/client/executor-session-page.spec.tsx` — failed decision keeps the page and shows inline error.

---

### Task 1: Enlarge the three dock chips

**Files:**
- Modify: `packages/client/dsh-invest-executor-session-ui/src/styles.ts` (`.dsh-invest-executor-session-dock-tabs button` and its `@container (max-width: 560px)` font override)
- Test: `packages/client/dsh-invest-executor-session-ui/tests/dock-chips.spec.tsx` (new)

**Interfaces:**
- Consumes: existing `SessionShell`, `sessionView()`, `createSessionUiState()`.
- Produces: no API change; computed chip metrics that Task 4's visual check and final verification rely on.

- [ ] **Step 1: Write the failing test**

```tsx
import { expect, it } from 'vitest';
import { ensureSessionUiStyles } from '../src/index.ts';
import { SessionShell } from '../src/SessionShell.tsx';
import { createSessionUiState } from '../src/state.ts';
import { mount, sessionView } from './helpers.ts';

it('makes the three dock chips 32px tall with 13px centered labels', () => {
  ensureSessionUiStyles(document);
  const view = sessionView();
  const ui = createSessionUiState({ executorIds: view.executors.map((entry) => entry.executorId), accountIds: view.accounts.map((entry) => entry.accountId) });
  const shell = mount(<SessionShell view={view} ui={ui} onUi={() => {}} />);
  for (const tab of ['order', 'positions', 'orders']) {
    const chip = shell.query(`[data-dock-tab="${tab}"]`) as HTMLButtonElement;
    const style = getComputedStyle(chip);
    expect(style.height).toBe('32px');
    expect(style.fontSize).toBe('13px');
    expect(style.paddingLeft).toBe('14px');
    expect(style.paddingRight).toBe('14px');
    expect(style.borderRadius).toBe('9px');
    expect(style.display).toBe('inline-flex');
    expect(style.alignItems).toBe('center');
    expect(style.lineHeight).toBe('1');
  }
  shell.unmount();
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/dock-chips.spec.tsx`
Expected: FAIL because the working tree this plan was written on had `27px` tall, `11.5px` font, `10px` padding, `8px` radius. Base note: the committed base `c9e2fa22` already has `height: 32px`, `font-size: 12px`, `padding: 0 1px` and an underline; the visible change on the committed base is padding/font/radius/selected fill, while the 32px target is already at the base. The RED was observed against the 27px worktree rule.

- [ ] **Step 3: Update the chip rule**

In the `.dsh-invest-executor-session-dock-tabs button` rule set `height: 32px`, `padding: 0 14px`, `border-radius: 9px`, `font-size: 13px`. Keep `display: inline-flex`, `align-items: center`, `line-height: 1`. In the `@container (max-width: 560px)` block change the existing `font-size: 11.5px` override to `font-size: 13px` (or remove it). Do not change the bar's `min-height: 42px` or the tab gap.

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/dock-chips.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/styles.ts packages/client/dsh-invest-executor-session-ui/tests/dock-chips.spec.tsx
git commit -m "feat(executor): enlarge the composer dock chips"
```

---

### Task 2: Add the composer variant to the approval card

**Files:**
- Modify: `packages/client/dsh-invest-executor-action-ui/src/ApprovalRequest.tsx`
- Modify: `packages/client/dsh-invest-executor-action-ui/src/styles.ts`
- Modify: `packages/client/dsh-invest-executor-action-ui/src/i18nZh.ts`, `i18nEn.ts`
- Test: `packages/client/dsh-invest-executor-action-ui/tests/approval-request.spec.tsx`

**Interfaces:**
- Consumes: existing `ApprovalView`, `ApprovalPolicy`, `Translate`, `formatRemainingMs`.
- Produces:
  ```ts
  export interface ApprovalQueuePosition {
    readonly index: number; // 1-based
    readonly total: number;
  }
  export interface ApprovalRequestProps {
    // …existing props unchanged…
    readonly variant?: 'inline' | 'composer';
    readonly queue?: ApprovalQueuePosition;
    readonly error?: string;
    readonly autoFocus?: boolean;
  }
  ```
  New DOM hooks: `data-approval-variant`, `data-approval-queue`, `data-approval-settings`, `data-approval-error`.
  New i18n keys: `executor.approval.queue`, `executor.approval.settings`, `executor.approval.error`.

- [ ] **Step 1: Write the failing composer tests**

Add to `approval-request.spec.tsx`:

```tsx
it('renders the composer strip, queue position and settings disclosure', () => {
  const onPolicyChange = vi.fn();
  const onSimulateTimeout = vi.fn();
  const view = mount(
    <ApprovalRequest
      variant="composer"
      queue={{ index: 1, total: 3 }}
      view={approval()}
      onDecide={() => {}}
      onPolicyChange={onPolicyChange}
      onSimulateTimeout={onSimulateTimeout}
    />,
  );
  expect(view.query('[data-approval-variant="composer"]')).not.toBeNull();
  expect(view.query('[data-approval-queue]')?.textContent).toContain('1 / 3');
  const settings = view.query('[data-approval-settings]') as HTMLDetailsElement;
  expect(settings).not.toBeNull();
  expect(settings.open).toBe(false);
  expect(settings.querySelector('[data-approval-policy="accept"]')).not.toBeNull();
  expect(settings.querySelector('[data-approval-timeout-now]')).not.toBeNull();
  expect(view.text()).toContain('剩余 05:00');
});

it('shows the inline decision error and keeps both actions enabled', () => {
  const view = mount(<ApprovalRequest variant="composer" view={approval()} error="server down" onDecide={() => {}} />);
  expect(view.query('[data-approval-error]')?.textContent).toContain('server down');
  expect((view.query('[data-approval-action="allow"]') as HTMLButtonElement).disabled).toBe(false);
  expect((view.query('[data-approval-action="reject"]') as HTMLButtonElement).disabled).toBe(false);
});

it('autofocuses the composer card and ignores Enter on the settings summary', () => {
  const onDecide = vi.fn();
  const view = mount(<ApprovalRequest variant="composer" autoFocus view={approval()} onDecide={onDecide} />);
  const panel = view.query('[data-approval-panel]') as HTMLElement;
  expect(document.activeElement).toBe(panel);
  const summary = view.query('[data-approval-settings] summary') as HTMLElement;
  summary.focus();
  summary.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(onDecide).not.toHaveBeenCalled();
  panel.focus();
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }));
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
  expect(onDecide).not.toHaveBeenCalled();
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(onDecide).toHaveBeenCalledTimes(1);
  expect(onDecide).toHaveBeenLastCalledWith('approved');
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/approval-request.spec.tsx`
Expected: FAIL — unknown props / missing `data-approval-variant`, `data-approval-queue`, `data-approval-settings`, `data-approval-error`.

- [ ] **Step 3: Implement the props and markup**

In `ApprovalRequest.tsx`:

- Add the `variant` (default `'inline'`), `queue`, `error`, `autoFocus` props.
- Add a `useRef<HTMLElement | null>` for the section; when `autoFocus` is true call `panelRef.current?.focus({ preventScroll: true })` in an effect; attach the ref to the section.
- Render `data-approval-variant={variant}` on the section.
- In the head, after the status pill, render `queue !== undefined && queue.total > 1` as `<span data-approval-queue>{t('executor.approval.queue', { index: queue.index, total: queue.total })}</span>`.
- Split the decision content into the reference's strip → body → action row:
  - Keep the head (warning dot, title, status, queue) outside the body and style it as the strip in composer mode.
  - Wrap the grid, reason, timeout, policy/settings, decided result and inline error in
    `<div className="dsh-invest-executor-action-approval-body" data-approval-body>`; the body is `display:grid; gap:7px` so the inline card looks unchanged, and in composer mode it scrolls.
  - Composer, pending, not decided: keep the timeout row (countdown + “on timeout” reading) visible; render the policy three-way row and the simulate-timeout button inside
    `<details className="dsh-invest-executor-action-approval-settings" data-approval-settings><summary>{t('executor.approval.settings')}</summary>…</details>`.
  - Inline keeps the current layout (policy row visible; simulate-timeout button in the timeout row).
  - Keep the action row outside the body so long content never pushes the reject/approve buttons out of view.
- Render `error !== undefined` as `<p className="dsh-invest-executor-action-approval-error" data-approval-error role="alert">{t('executor.approval.error', { message: error })}</p>` immediately above the action row when not decided.
- In the keydown handler, add `summary` to the selector that suppresses Enter (`element.closest('button, a[href], [role="button"], summary')`). Keep Escape behavior.
- Add to both dictionaries:
  - `executor.approval.queue`: `'{index} / {total}'` (en: `'{index} / {total}'`)
  - `executor.approval.settings`: `审批设置` / `Approval settings`
  - `executor.approval.error`: `操作失败：{message}` / `Action failed: {message}`

- [ ] **Step 4: Add the composer surface CSS**

In the action-ui `styles.ts` add, under the existing approval panel rules:

```css
.dsh-invest-executor-action-approval-body { display: grid; gap: 7px; min-width: 0; }
.dsh-invest-executor-action-approval-panel[data-approval-variant="composer"] {
  padding: 12px 14px;
  border-radius: 12px;
}
.dsh-invest-executor-action-approval-panel[data-approval-variant="composer"] .dsh-invest-executor-action-approval-head {
  margin: -12px -14px 0;
  padding: 10px 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--act-amber) 22%, var(--act-line));
  border-radius: 12px 12px 0 0;
  background: color-mix(in srgb, var(--act-amber) 10%, var(--act-panel));
}
.dsh-invest-executor-action-approval-panel[data-approval-variant="composer"] .dsh-invest-executor-action-approval-body {
  max-height: min(42vh, 360px);
  overflow-y: auto;
  padding-right: 2px;
}
.dsh-invest-executor-action-approval-panel[data-approval-variant="composer"] .dsh-invest-executor-action-approval-title { font-size: 13px; }
.dsh-invest-executor-action-approval-panel[data-approval-variant="composer"] .dsh-invest-executor-action-approval-grid { font-size: 11px; gap: 4px 14px; }
.dsh-invest-executor-action-approval-panel[data-approval-variant="composer"] .dsh-invest-executor-action-approval-grid > span { font-size: 10px; }
.dsh-invest-executor-action-approval-panel[data-approval-variant="composer"] .dsh-invest-executor-action-approval-grid > b { font-size: 11.5px; }
.dsh-invest-executor-action-approval-panel[data-approval-variant="composer"] .dsh-invest-executor-action-approval-reason { font-size: 12px; }
.dsh-invest-executor-action-approval-panel[data-approval-variant="composer"] .dsh-invest-executor-action-approval-timeout { font-size: 10px; }
.dsh-invest-executor-action-approval-panel[data-approval-variant="composer"] .dsh-invest-executor-action-approval-actions { padding-top: 4px; }
.dsh-invest-executor-action-approval-panel[data-approval-variant="composer"] .dsh-invest-executor-action-approval-actions .dsh-invest-executor-action-button {
  height: 28px;
  padding: 0 12px;
  font-size: 11.5px;
}
.dsh-invest-executor-action-approval-queue { margin-left: auto; color: var(--act-dim); font-variant-numeric: tabular-nums; }
.dsh-invest-executor-action-approval-settings { border-top: 1px solid var(--act-line); padding-top: 7px; }
.dsh-invest-executor-action-approval-settings > summary { color: var(--act-dim); cursor: pointer; font-size: 10px; }
.dsh-invest-executor-action-approval-error { margin: 0; color: var(--act-red); font-size: 10.5px; line-height: 1.5; }
```

Keep the existing inline rules untouched.

- [ ] **Step 5: Run the card tests to verify they pass**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/approval-request.spec.tsx tests/i18n.spec.tsx`
Expected: PASS, including the existing inline behavior tests.

- [ ] **Step 6: Commit**

```bash
git add packages/client/dsh-invest-executor-action-ui/src/ApprovalRequest.tsx packages/client/dsh-invest-executor-action-ui/src/styles.ts packages/client/dsh-invest-executor-action-ui/src/i18nZh.ts packages/client/dsh-invest-executor-action-ui/src/i18nEn.ts packages/client/dsh-invest-executor-action-ui/tests/approval-request.spec.tsx
git commit -m "feat(executor): add a composer variant to the approval card"
```

---

### Task 3: Build the composer approval adapter

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/SessionApprovalComposer.tsx`
- Modify: `packages/client/dsh-invest-executor-session-ui/src/index.ts`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/approval-composer.spec.tsx` (new)

**Interfaces:**
- Consumes: `ApprovalRequest` and `ApprovalPolicy` from `dsh-invest-executor-action-ui` with Task 2's `variant/queue/error/autoFocus` props.
- Produces:
  ```ts
  export interface ApprovalDecisionError {
    readonly actionId: string;
    readonly message: string;
  }
  export interface SessionApprovalComposerProps {
    readonly t?: Translate;
    readonly approvals: readonly ApprovalView[];
    readonly busy?: boolean;
    readonly error?: ApprovalDecisionError;
    readonly policy?: ApprovalPolicy;
    onDecide(actionId: string, outcome: 'approved' | 'rejected'): void;
    onPolicyChange?(actionId: string, policy: ApprovalPolicy): void;
    onSimulateTimeout?(actionId: string): void;
  }
  export function mostUrgentApproval(approvals: readonly ApprovalView[]): ApprovalView | undefined;
  ```
  Root DOM hook: `data-approval-composer`.

- [ ] **Step 1: Write the failing queue tests**

Create `tests/approval-composer.spec.tsx` using `sessionView()` and its `approvals[0]` fixture:

```tsx
import { expect, it, vi } from 'vitest';
import { SessionApprovalComposer, mostUrgentApproval } from '../src/SessionApprovalComposer.tsx';
import { flush, mount, sessionView } from './helpers.ts';

function approval(id: string, remainingMs: number) {
  const base = sessionView().approvals[0]!;
  return { ...base, actionId: id, remainingMs };
}

it('keeps the first of equal urgency and selects a zero-remaining approval', () => {
  expect(mostUrgentApproval([approval('a', 5_000), approval('b', 5_000)])?.actionId).toBe('a');
  expect(mostUrgentApproval([approval('a', 0), approval('b', 5_000)])?.actionId).toBe('a');
});

it('starts with the most urgent approval and does not preempt it', async () => {
  const onDecide = vi.fn();
  const a = approval('a', 60_000);
  const b = approval('b', 5_000);
  const view = mount(<SessionApprovalComposer approvals={[a]} onDecide={onDecide} />);
  await flush(() => {});
  view.rerender(<SessionApprovalComposer approvals={[a, b]} onDecide={onDecide} />);
  await flush(() => {});
  expect(view.text()).toContain('2 / 2');
  await flush(() => { (view.query('[data-approval-action="allow"]') as HTMLButtonElement).click(); });
  expect(onDecide).toHaveBeenLastCalledWith('a', 'approved');
  view.unmount();
});

it('advances to the next most urgent after the active disappears', async () => {
  const onDecide = vi.fn();
  const a = approval('a', 60_000);
  const b = approval('b', 5_000);
  const view = mount(<SessionApprovalComposer approvals={[a, b]} onDecide={onDecide} />);
  await flush(() => {});
  await flush(() => { (view.query('[data-approval-action="allow"]') as HTMLButtonElement).click(); });
  expect(onDecide).toHaveBeenLastCalledWith('b', 'approved');
  view.rerender(<SessionApprovalComposer approvals={[a]} onDecide={onDecide} />);
  await flush(() => {});
  await flush(() => { (view.query('[data-approval-action="allow"]') as HTMLButtonElement).click(); });
  expect(onDecide).toHaveBeenLastCalledWith('a', 'approved');
  view.unmount();
});

it('shows the error only on the matching active approval and focuses the card', async () => {
  const a = approval('a', 60_000);
  const b = approval('b', 5_000);
  const view = mount(
    <SessionApprovalComposer approvals={[a, b]} error={{ actionId: 'a', message: 'server down' }} onDecide={() => {}} />,
  );
  await flush(() => {});
  expect(view.query('[data-approval-error]')).toBeNull();
  expect(document.activeElement).toBe(view.query('[data-approval-panel]'));
  view.rerender(<SessionApprovalComposer approvals={[a, b]} error={{ actionId: 'b', message: 'server down' }} onDecide={() => {}} />);
  await flush(() => {});
  expect(view.query('[data-approval-error]')?.textContent).toContain('server down');
  view.unmount();
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/approval-composer.spec.tsx`
Expected: FAIL — module `SessionApprovalComposer.tsx` does not exist.

- [ ] **Step 3: Implement the adapter**

`SessionApprovalComposer` keeps `activeId` state: initialize to `mostUrgentApproval(approvals)?.actionId`. On every render resolve
`const active = approvals.find(entry => entry.actionId === activeId) ?? mostUrgentApproval(approvals)`, and in an effect write the resolved id back to state when it differs. Render `null` when no active approval.

Sorted queue for the position: copy `approvals`, sort by `remainingMs` ascending, find the active index (`+1`). Render:

```tsx
<div className="dsh-invest-executor-session-approval-composer" data-approval-composer>
  <ApprovalRequest
    key={active.actionId}
    t={t}
    view={active}
    variant="composer"
    queue={{ index, total: approvals.length }}
    autoFocus
    {...(busy === true ? { busy: true } : {})}
    {...(error !== undefined && error.actionId === active.actionId ? { error: error.message } : {})}
    {...(policy === undefined ? {} : { policy })}
    {...(onPolicyChange === undefined ? {} : { onPolicyChange: (next) => onPolicyChange(active.actionId, next) })}
    {...(onSimulateTimeout === undefined ? {} : { onSimulateTimeout: () => onSimulateTimeout(active.actionId) })}
    onDecide={(outcome) => onDecide(active.actionId, outcome)}
  />
</div>
```

`mostUrgentApproval` reduces with `entry.remainingMs < best.remainingMs`. Export the component and types from `src/index.ts`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/approval-composer.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Typecheck and commit**

Run: `pnpm --filter dsh-invest-executor-session-ui exec tsc --noEmit -p tsconfig.json`
Expected: exit 0.

```bash
git add packages/client/dsh-invest-executor-session-ui/src/SessionApprovalComposer.tsx packages/client/dsh-invest-executor-session-ui/src/index.ts packages/client/dsh-invest-executor-session-ui/tests/approval-composer.spec.tsx
git commit -m "feat(executor): queue approvals in a composer adapter"
```

---

### Task 4: Take over the composer and keep failures inline

**Files:**
- Modify: `packages/client/dsh-invest-executor-session-ui/src/SessionShell.tsx`
- Modify: `packages/client/dsh-invest-executor-session-ui/src/state.ts`
- Modify: `packages/client/dsh-invest-executor-session-ui/src/styles.ts` (composer seat / approval wrapper)
- Modify: `packages/dsh-invest/src/client/executor-session.tsx`
- Modify: `packages/dsh-invest/src/client/executor-session-page.tsx`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/approval-flow.spec.tsx`, `responsive.spec.tsx`, `state.spec.ts`, `packages/dsh-invest/tests/client/executor-session-page.spec.tsx`

**Interfaces:**
- Consumes: `SessionApprovalComposer`, `ApprovalDecisionError` from Task 3.
- Produces:
  - `SessionShellProps.approvalError?: ApprovalDecisionError`
  - `ExecutorSessionSurfaceProps.approvalError?: ApprovalDecisionError`
  - DOM hooks: `data-composer-seat`, `data-composer-dock` (with the `hidden` attribute during a takeover).
  - Reducer behavior: `approval-pending` and `approval-decided` no longer change `collapsed`.

- [ ] **Step 1: Write the failing shell/state tests**

Rewrite `approval-flow.spec.tsx` for the takeover:

```tsx
it('takes over the composer, hides the dock and keeps top tabs usable', async () => {
  const view = withPendingApproval(sessionView());
  const ui = createSessionUiState({ executorIds: view.executors.map((entry) => entry.executorId), accountIds: view.accounts.map((entry) => entry.accountId) });
  const onUi = vi.fn();
  const shell = mount(<SessionShell view={view} ui={ui} onUi={onUi} />);
  expect(shell.query('[data-approval-composer]')).not.toBeNull();
  expect(shell.query('[data-session-foot]')).not.toBeNull();
  expect(shell.query('[data-composer-dock]')?.hasAttribute('hidden')).toBe(true);
  await flush(() => { (shell.query('[data-view-tab="trade"]') as HTMLButtonElement).click(); });
  expect(onUi).toHaveBeenCalledWith({ type: 'select-view', view: 'trade' });
  expect(shell.query('[data-approval-composer]')).not.toBeNull();
  shell.unmount();
});

it('keeps the dock collapsed state when the pending approval clears', async () => {
  const view = withPendingApproval(sessionView());
  const ui = createSessionUiState({ executorIds: view.executors.map((entry) => entry.executorId), accountIds: view.accounts.map((entry) => entry.accountId) });
  const collapsed = { ...ui, collapsed: true };
  const shell = mount(<SessionShell view={view} ui={collapsed} onUi={() => {}} />);
  expect(shell.query('[data-approval-composer]')).not.toBeNull();
  shell.rerender(<SessionShell view={{ ...view, approvals: [] }} ui={collapsed} onUi={() => {}} />);
  await flush(() => {});
  expect(shell.query('[data-composer-dock]')?.hasAttribute('hidden')).toBe(false);
  expect(shell.query('[data-dock]')?.getAttribute('data-collapsed')).toBe('true');
  shell.unmount();
});
```

Update the `approval-flow.spec.tsx` import line to add `flush`, `withPendingApproval` (and keep `vi`).

In `state.spec.ts`, replace the old approval-collapse expectations with:

```ts
it('keeps the composer collapse state across approval actions', () => {
  let s = createSessionUiState({ executorIds: [HM] });
  s = reduceSessionUi(s, { type: 'close' });
  s = reduceSessionUi(s, { type: 'approval-pending', actionId: 'act-1' });
  expect(s.collapsed).toBe(true);
  s = reduceSessionUi(s, { type: 'approval-decided', actionId: 'act-1' });
  expect(s.collapsed).toBe(true);
  expect(s.pendingApproval).toBe(false);
});
```

In `executor-session-page.spec.tsx`, add a failed-decision test:

```tsx
it('keeps the session page and shows an inline error when a decision fails', async () => {
  const pendingView = { ...view, approvals: [{ actionId: 'act-2', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' }, remainingMs: 60_000, policy: 'auto-reject' }] };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('/approvals/act-2') && init?.method === 'POST') {
      return new Response(JSON.stringify({ ok: false, message: 'decide failed' }), { status: 500, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify(pendingView), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  const page = mount(<ExecutorSessionPage executorSessionId="es_1" t={translatorFor('zh')} />);
  await flush(async () => { await Promise.resolve(); });
  await flush(() => { (page.query('[data-approval-action="allow"]') as HTMLButtonElement).click(); });
  await flush(async () => { await Promise.resolve(); });
  expect(page.query('[data-session-shell]')).not.toBeNull();
  expect(page.text()).toContain('操作失败');
  expect(page.text()).not.toContain('执行会话读取失败');
  vi.unstubAllGlobals();
});
```

- [ ] **Step 2: Run them to verify they fail**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/approval-flow.spec.tsx tests/state.spec.ts`
Expected: FAIL — no `data-approval-composer`, no `data-composer-dock`, old collapsed expectations.

Run: `pnpm --filter dsh-invest exec vitest run tests/client/executor-session-page.spec.tsx`
Expected: FAIL — the failed decision replaces the page / no inline error.

- [ ] **Step 3: Implement the shell takeover**

In `SessionShell.tsx`:

- Compute `const pendingApprovals = pendingApprovalOf(view, ui);`.
- Delete the `previousPending` effect and its comment (no auto-close on pending clear).
- Keep the `buildDockViews` approval inputs until Task 5 removes the branch: pass `onDecide: decideApproval`, `approvalPolicy`, and the same `onApprovalPolicy` handler as today. The old approval pane stays hidden inside the dock for this task; Task 5 replaces it with the ticket.
- Add:
  ```tsx
  const decideApproval = (actionId: string, outcome: 'approved' | 'rejected'): void => {
    props.onDecideApproval?.(actionId, outcome);
  };
  ```
  Do not dispatch `approval-decided` here: the card stays until the view confirms, so a failure remains visible.
- Replace the direct `<ComposerDock>` with a composer seat:
  ```tsx
  <div className="dsh-invest-executor-session-composer-seat" data-composer-seat>
    {pendingApprovals.length === 0 ? null : (
      <SessionApprovalComposer
        t={t}
        approvals={pendingApprovals}
        busy={props.busy}
        {...(props.approvalError === undefined ? {} : { error: props.approvalError })}
        policy={approvalPolicy}
        onDecide={decideApproval}
        onPolicyChange={(actionId, policy) => { setApprovalPolicy(policy); props.onApprovalPolicy?.(actionId, policy); }}
        {...(props.onSimulateApprovalTimeout === undefined ? {} : { onSimulateTimeout: props.onSimulateApprovalTimeout })}
      />
    )}
    <div className="dsh-invest-executor-session-composer-dock" data-composer-dock hidden={pendingApprovals.length > 0}>
      <ComposerDock …existing props…>{dockBody}</ComposerDock>
    </div>
  </div>
  ```
  Keep `pendingApproval={pendingApprovals.length > 0}` on `ComposerDock` for compatibility; the bar is hidden during the takeover.
- Add `readonly approvalError?: ApprovalDecisionError;` to `SessionShellProps` and import the type.
- Add the styles:
  ```css
  .dsh-invest-executor-session-approval-composer { margin: 8px 12px 12px; }
  .dsh-invest-executor-session-composer-dock[hidden] { display: none; }
  ```
  The wrapper mirrors DSH's `overlay: true` fallback: it stays mounted for the whole takeover and is hidden with `hidden` (display:none), which also removes its focusable controls; no extra `inert` is needed. Add a short comment above the wrapper citing the overlay behaviour so a later refactor does not unmount it.

- [ ] **Step 4: Update the reducer**

In `state.ts`: remove `collapsed: false` from `approval-pending` and `collapsed: true` from `approval-decided`; both still update `pendingApproval`, `pendingApprovalIds`, `decidedApprovalIds`. Keep `order-submitted`'s collapse.

- [ ] **Step 5: Plumb the page error**

In `executor-session-page.tsx`:

- `const [approvalError, setApprovalError] = useState<ApprovalDecisionError | undefined>(undefined);` (import the type from `dsh-invest-executor-session-ui`).
- `onDecideApproval`: `setApprovalError(undefined)` before the call; on catch `setApprovalError({ actionId, message: reason instanceof Error ? reason.message : String(reason) })`; do **not** call `setError`.
- `onApprovalPolicy`: same error handling with the same `actionId`.
- Pass `approvalError` to `ExecutorSessionSurface`.
- In `executor-session.tsx`, add `readonly approvalError?: ApprovalDecisionError;` to `ExecutorSessionSurfaceProps`; it flows through `{...props}` to the shell.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/approval-flow.spec.tsx tests/state.spec.tsx`
Run: `pnpm --filter dsh-invest exec vitest run tests/client/executor-session-page.spec.tsx`
Expected: PASS.

- [ ] **Step 7: Typecheck the three packages**

Run: `pnpm --filter dsh-invest-executor-session-ui exec tsc --noEmit -p tsconfig.json`
Run: `pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json`
Expected: exit 0 for both.

- [ ] **Step 8: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/SessionShell.tsx packages/client/dsh-invest-executor-session-ui/src/state.ts packages/client/dsh-invest-executor-session-ui/src/styles.ts packages/client/dsh-invest-executor-session-ui/tests/approval-flow.spec.tsx packages/client/dsh-invest-executor-session-ui/tests/state.spec.ts packages/dsh-invest/src/client/executor-session.tsx packages/dsh-invest/src/client/executor-session-page.tsx packages/dsh-invest/tests/client/executor-session-page.spec.tsx
git commit -m "feat(executor): take over the composer for pending approvals"
```

---

### Task 5: Remove the embedded approval and prove the dock state survives

**Files:**
- Modify: `packages/client/dsh-invest-executor-session-ui/src/views.tsx`
- Modify: `packages/client/dsh-invest-executor-session-ui/src/SessionShell.tsx`
- Modify: `packages/dsh-invest/src/client/chart/executor-ticket.tsx` (second consumer of the removed `'approval'` kind)
- Modify: `packages/dsh-invest/tests/client/chart/executor-ticket.spec.tsx` (chart-takeover coverage)
- Modify: `packages/client/dsh-invest-executor-session-ui/tests/views.spec.tsx`
- Modify: `packages/client/dsh-invest-executor-session-ui/tests/responsive.spec.tsx`
- Modify: `packages/client/dsh-invest-executor-session-ui/tests/approval-flow.spec.tsx`

**Interfaces:**
- Consumes: Task 4's `data-composer-dock[hidden]` and `SessionApprovalComposer`.
- Produces: `DockViews.orderKind` no longer includes `'approval'`; the order pane always builds the ticket; the hidden dock contains the ticket with its draft state.

- [ ] **Step 1: Write the failing dock-state test**

Add to `approval-flow.spec.tsx`:

```tsx
it('keeps the hidden ticket mounted with its draft across the takeover', async () => {
  const view = sessionView();
  const ui = createSessionUiState({ executorIds: view.executors.map((entry) => entry.executorId), accountIds: view.accounts.map((entry) => entry.accountId) });
  const shell = mount(<SessionShell view={view} ui={ui} onUi={() => {}} />);
  const qty = shell.query('[data-ticket-qty]') as HTMLInputElement;
  qty.value = '0.42';
  qty.dispatchEvent(new Event('input', { bubbles: true }));
  await flush(() => {});
  shell.rerender(<SessionShell view={withPendingApproval(view)} ui={ui} onUi={() => {}} />);
  await flush(() => {});
  expect(shell.query('[data-composer-dock]')?.hasAttribute('hidden')).toBe(true);
  expect((shell.query('[data-ticket-qty]') as HTMLInputElement).value).toBe('0.42');
  shell.rerender(<SessionShell view={view} ui={ui} onUi={() => {}} />);
  await flush(() => {});
  expect((shell.query('[data-ticket-qty]') as HTMLInputElement).value).toBe('0.42');
  shell.unmount();
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/approval-flow.spec.tsx`
Expected: FAIL — the hidden dock currently renders the approval branch, not the ticket, so `[data-ticket-qty]` is missing while pending.

- [ ] **Step 3: Remove the approval branch**

In `views.tsx`:

- Delete the `if (pending.length > 0) { … }` branch that renders the approval head + `<ApprovalRequest>` cards, and the `ApprovalRequest` import.
- Remove `'approval'` from `DockOrderKind` and any `pending` variable that is no longer used.
- Remove the approval-only inputs from `buildDockViews`: `onDecide`, `approvalPolicy`, `onApprovalPolicy`, `onSimulateTimeout`, and their type fields. Keep `pendingApprovalOf` exported; the shell uses it.
- The `order` branch now always evaluates the ticket/prompt path when not collapsed; a pending approval no longer affects the dock.
- In `SessionShell.tsx`, remove `onDecide`, `approvalPolicy`, `onApprovalPolicy` and the simulate-timeout input from the `buildDockViews` call. The approval composer keeps its own `onDecide`/policy wiring.

Update `views.spec.tsx`: delete/rewrite the tests that expect `orderKind === 'approval'` and the "drops the ticket after a decision" expectations. Add:
```tsx
it('does not put approvals in the order dock', () => {
  const view = withPendingApproval(sessionView());
  const ui = createSessionUiState({ executorIds: view.executors.map((entry) => entry.executorId) });
  const views = buildDockViews({ view, ui, onSubmitTicket: () => {} });
  expect(views.orderKind).toBe('ticket');
  expect(render(views)).toContain('data-ticket');
});
```
(Use the existing helpers/`render` in that file.)

Update `responsive.spec.tsx`: remove the old "drops the ticket on the decision render" / "collapses when pending disappears" assertions; keep the skeleton/header tests; the takeover tests live in `approval-flow.spec.tsx`.

- [ ] **Step 4: Run the affected tests**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/views.spec.tsx tests/approval-flow.spec.tsx tests/responsive.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/views.tsx packages/client/dsh-invest-executor-session-ui/src/SessionShell.tsx packages/client/dsh-invest-executor-session-ui/tests/views.spec.tsx packages/client/dsh-invest-executor-session-ui/tests/responsive.spec.tsx packages/client/dsh-invest-executor-session-ui/tests/approval-flow.spec.tsx
git commit -m "refactor(executor): drop the embedded order-dock approval"
```

---

### Task 6: Visual verification, typecheck and build

**Files:** none committed (temporary fixture only).

- [ ] **Step 1: Build a temporary fixture and open the screenshots**

Render the real `SessionShell` with `pendingApprovalOf` non-empty at 647px and 390px, light and dark, using the existing component-fixture pattern in `.tmp/` (stub `@deepseek-ai/dsh-client-ui-primitives` only for `Menu`/icons; use the real card and styles). Also render the normal dock with the chips at 647/390. Open every screenshot and verify:

  - approval card occupies the composer seat; no dock bar/chips/picker; footer stats still present;
  - warning strip shows `待审批 · 1 / 2`, the target/order/notional/reason, countdown, settings disclosure, reject/approve actions;
  - clicking the disclosure reveals the three policy buttons + simulate timeout;
  - after focusing, Enter approves / Esc rejects; the settings summary Enter does not;
  - 390px: the card body scrolls when the reason is long; actions remain fixed at the bottom, no horizontal clipping; chips are 32px/13px and fit with the fold + picker;
  - the strip/body/action-row proportions match the reference (strip at the top, body scrollable, right-aligned actions);
  - a failed `approvalError` shows inline red text above the actions and the page remains.

  Delete the temporary fixture files after opening the screenshots.

- [ ] **Step 2: Run the affected test files together**

Run:
```bash
pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/approval-request.spec.tsx tests/i18n.spec.tsx
pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/dock-chips.spec.tsx tests/approval-composer.spec.tsx tests/approval-flow.spec.tsx tests/state.spec.ts tests/views.spec.tsx tests/responsive.spec.tsx
pnpm --filter dsh-invest exec vitest run tests/client/executor-session-page.spec.tsx
```
Expected: all pass.

- [ ] **Step 3: Typecheck and build**

Run:
```bash
pnpm --filter dsh-invest-executor-action-ui exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest-executor-session-ui exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json
pnpm --filter dsh-invest run build
```
Expected: exit 0; build reports the client bundle and class-name coverage passing.

- [ ] **Step 4: Commit the docs**

```bash
git add docs/superpowers/specs/2026-11-22-executor-approval-composer-design.md docs/superpowers/plans/2026-11-22-executor-approval-composer.md
git commit -m "docs(executor): plan the approval composer takeover"
```

---

## Self-review notes

- The verbatim grilling Q&A and the expanded reference research are in the sections above; Tasks 2–5 encode their trade-offs (strip/body/action row, hidden-not-unmounted fallback, one card at a time, stable active, local keys, inline error).
- Spec decisions 1–10 map to Tasks 4 (takeover, hidden dock, queue wiring, top tabs, failure), 2 (card surface, strip/body/actions, settings, focus, error), 3 (queue), 5 (embedded approval removal), 1 (chips).
- Review Focus tests: queue edge cases → Task 3; failure/double submit → Task 2 error test + Task 4 page test; hidden dock → Task 5; keyboard → Tasks 2/3; narrow/long content → Task 6 visual check.
- Type names are consistent: `ApprovalQueuePosition`, `ApprovalDecisionError`, `SessionApprovalComposerProps`, `approvalError`.

## Final review corrections

The fresh-context whole-branch review found one Critical and five Important issues; all were fixed in one pass (each code fix RED→GREEN, then the affected suites re-run):

- **C1 chart-page decision dead end:** `ChartExecutorTicket` was the second `buildDockViews` consumer. It now renders `SessionApprovalComposer` while pending, keeps `busy`/`approvalError` in the chart ticket, retries the same card after a failed POST, and wires the timeout-policy buttons. Test: `tests/client/chart/executor-ticket.spec.tsx` retry test.
- **I2 stale package contracts:** `session-ui` and `action-ui` README/AGENTS now describe the composer takeover, hidden-not-unmounted dock, unchanged `collapsed`, inline `approvalError`, and the `variant='composer'` card; the barrel count and public types are updated.
- **I3 one-shot guard after settle:** `ApprovalRequest` no longer re-arms when `busy` clears; only a failure (`error`) or a new `actionId` re-enables the card. Test: `approval-request.spec.tsx` one-shot-after-settle.
- **I4 focus theft:** autofocus skips when the active element is an editable field. Test: `approval-request.spec.tsx` editable-focus.
- **I5 per-approval timeout policy:** `SessionShell` stores policies by `actionId`, `SessionApprovalComposer` accepts `policies`, and the page's policy write resolves only on success (rollback on failure). Test: `approval-flow.spec.tsx` queue-policy.
- **P1 plan baseline:** the committed base already had a 32px chip height; the actual change is 13px font / 0 14px padding / 9px radius / selected fill. The Q&A above is preserved verbatim.

Deferred minors from the review (ledgered, not in the fix pass): the inline error sits at the end of the scrollable body (M6); the legacy `pendingApproval` fields and hidden dock dot are plan-directed dead paths (M7); the focus-ring removal is not scoped to the composer variant (M8); test gaps for double-click, dock tab/order-book draft, and a post-tab-switch rerender (M9). The simulate-timeout control is optional and fixture-only today (the page passes no callback and there is no host route), so production shows the three policy buttons without it (P4a).

## Post-delivery correction

The user reported that the approval card's countdown did not move. `ApprovalRequest` now ticks the remaining time locally every second between view snapshots: it anchors on the latest `view.remainingMs`, re-anchors whenever that value or the `actionId` changes, and clamps at zero. It still never triggers the timeout; the host owns that. The old README claim that the countdown was a pure snapshot is corrected. The fake-timer test is `approval-request.spec.tsx` "ticks the remaining approval time locally".

### Footer session clock (host projection)

The same paper-session check exposed the footer clock's real cause: the session projection only took `nextAt` from `clock/started`, so after the first tick the footer compared `nextAt - now` against a timestamp in the past and stayed at `00:00`. The projection now advances `nextAt` to `at + everyMs` on each `clock/tick` for an `every` schedule, matching the live clock's `nextAfter(max(at, due))`; cron/rrule still use the `clock/started` value. The footer's `useNow` already ticks, so no client change was needed. This is a host-half fix: restart dsh web to load it. Covered by `tests/clock.spec.ts` and `packages/api/dsh-invest-executor-api/tests/snapshot.spec.ts`.

### Order-card ownership (follow-up)

The approval composer used to format its own order line. It now resolves the executor's registered `OrderCard` from a new `ApprovalView.orderView` (built by the host from `action/call.args`, status `intent`) and passes it as the `orderCard` slot of `ApprovalRequest`/`ApprovalThread`; the same `executorOrderCard` helper now renders order history rows and the chat approval thread. The dock order list already used the provider card; no other order surface remains except the chat's `order/*` lifecycle event rows (event narrative, not an order card) and the chart order-entry form (not an order card), which are intentionally left as-is. The five provider cards are later unified visually by `OrderCardFrame` (side rail, quote block, status stamp, fill progress); see `docs/superpowers/specs/2026-11-23-executor-order-card-design.md`.

### Footer clock and session stats (follow-up)

The footer clock now floors the last second (so the chat tick cannot appear before `00:00`) and, for an `every` schedule, rolls past a stale `nextAt` by that interval so it no longer freezes at `00:00`; the interval comes from `clock.schedule` when the host exposes it, otherwise from `nextAt - lastTickAt` for older views. The clock detail now shows status, the concrete schedule (every interval, Cron expression + time zone, or RRULE text), next tick + remaining, last tick, cause, bars and coalesced ticks. The turn/step popup now shows aggregates only (completed/running turns, average steps per turn, completed time, average per turn) instead of listing turns, matching DSH `ActivityPill` (`references/deepseek-harness/packages/client/ui-chat/src/client/chat/StatsPills.tsx:251-291`). The API `ClockView` exposes the optional `schedule`; both `toProjectedSession` and `createExecutorSessionView` pass it through.

### Composer dock / footer spacing

Measured in DSH: the composer stack gap is `6px` (`ConversationRoot.module.css:422`), the status strip sits inside the InputBar with `padding-top: 4px` (`InputBar.module.css:39`) and a `4px` bottom padding (`InputBar.module.css:10`), and a stats pill is `padding: 1px 8px` (`StatsPills.module.css:19`). Our dock-to-clock gap was 12px and the clock-to-page-bottom gap 9px; both are now 4px (plus the 1px pill padding), with the 4px dock gap reserved inside the composer seat so a wrapping footer cannot clip it, and the narrow-width override no longer adds an 8px bottom dock margin.
