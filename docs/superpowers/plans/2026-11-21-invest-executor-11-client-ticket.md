# Executor Ticket UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the product-aware ticket model and order-book renderer for perp, spot, HK, and A-share.

**Architecture:** `dsh-invest-executor-ticket` is a pure model + React presentation package. `createTicketModel(actionView)` selects the variant from the aggregated `ActionListing`; all units, lot/tick, TP/SL, and order-book rendering derive from that variant. It never chooses an executor and never submits directly.

**Tech Stack:** TypeScript 7, React 18, Vitest 3 + jsdom, `react-dom/server` for structural tests.

**Spec:** `docs/invest/index.html` §05.5/§11/§13.5.

## Global Constraints

- Four variants: U 本位永续、现货、港股、A 股; no generic flattened ticket.
- `mode` (paper/live) and executor/account remain visible; ticket is for one executor at a time.
- Quantity/price units are variant-specific; no silent conversion.
- Ticket submits an `ActionCall` with owner/target already chosen; it never picks a target.
- No order book depth beyond five levels in the ticket; no invented prices.
- Multi-executor selection shows a prompt, not a merged order form.

## Review Focus

- A perp ticket must not accept a stock lot unit, and vice versa.
- A limit order without a positive price must fail before submit.
- A market order must ignore a price input rather than submit a stale one.
- Switching executor/kind must reset quantity/price defaults; stale units must not survive.
- A-level 100-share lot and HK board-lot rounding must be explicit, not silently rounded.

---

### Task 1: Ticket model and validation

**Files:**
- Create: `packages/client/dsh-invest-executor-ticket/src/model.ts`
- Create: `packages/client/dsh-invest-executor-ticket/src/index.ts`
- Test: `packages/client/dsh-invest-executor-ticket/tests/model.spec.ts`

**Interfaces:**
- Consumes: `ActionView` and `ActionCall` (type re-export) from `dsh-invest-executor-api`; no core import.
- Produces:
  - `type TicketKind = 'perp'|'spot'|'hk'|'ashare'`
  - `interface TicketModel { kind: TicketKind; executorId: string; accountId: string; mode: 'paper'|'live'; quantityUnit: 'coin'|'share'|'lot'; priceUnit: 'USDT'|'HKD'|'CNY'; lotSize: number; supportsTpSl: boolean; fields: readonly string[] }`
  - `createTicketModel(action: ActionView): TicketModel`
  - `validateTicket(model: TicketModel, input: { side; type; qty; price?; tpsl? }): { ok: true } | { ok: false; code: string }`

- [ ] **Step 1: Write the failing test**

```ts
it('uses 100-share lots for A 股 and rejects fractional lots', () => {
  const model = createTicketModel(ashareAction());
  expect(model.quantityUnit).toBe('lot');
  expect(model.lotSize).toBe(100);
  expect(validateTicket(model, { side: 'buy', type: 'limit', qty: 150, price: 10 })).toMatchObject({ ok: false, code: 'lot-size' });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/model.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement model/validation**

Derive kind from `action.kind`/`action.target`; perp: coin/USDT; spot: coin/USDT; HK: share or board lot/HKD; A-share: lot/CNY. Reject non-positive qty/price, missing limit price, fractional A-share lots; market orders ignore price. TP/SL only for perp/HK where supported.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/model.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-ticket
git commit -m "feat(executor): add product ticket model"
```

---

### Task 2: Ticket and order-book render

**Files:**
- Create: `packages/client/dsh-invest-executor-ticket/src/Ticket.tsx`
- Create: `packages/client/dsh-invest-executor-ticket/src/OrderBook.tsx`
- Test: `packages/client/dsh-invest-executor-ticket/tests/render.spec.tsx`

**Interfaces:**
- Produces:
  - `TicketProps { model: TicketModel; onSubmit(call: ActionCall): void; disabled?: boolean }`
  - `OrderBookProps { levels: readonly { price: string; qty: string; side: 'bid'|'ask' }[]; priceUnit: string }`
  - `Ticket` renders the model's fields and calls `onSubmit` with a targted action; `OrderBook` renders at most 5 rows per side.

- [ ] **Step 1: Write the failing test**

```tsx
import { renderToStaticMarkup } from 'react-dom/server';
it('renders the A-share lot unit and five order-book levels', () => {
  const html = renderToStaticMarkup(<Ticket model={ashareModel()} onSubmit={() => {}} />);
  expect(html).toContain('手');
  expect(renderToStaticMarkup(<OrderBook levels={tenLevels()} priceUnit="CNY" />)).toContain('CNY');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/render.spec.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement the components**

Use semantic inputs with 16px font size; submit disabled when `validateTicket` fails or external `disabled`; place order-book right on wide screens and below submit on narrow screens (container query or existing class convention). Do not add form state at module scope.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/render.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-ticket/src/Ticket.tsx packages/client/dsh-invest-executor-ticket/src/OrderBook.tsx packages/client/dsh-invest-executor-ticket/tests/render.spec.tsx
git commit -m "feat(executor): render product ticket and order book"
```
