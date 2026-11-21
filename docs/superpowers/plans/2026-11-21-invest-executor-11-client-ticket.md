# Executor Ticket UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the product-aware ticket model, validation, action-call builder, ticket renderer, and five-level order book for U 本位永续 / 现货 / 港股 / A 股.

**Architecture:** `model.ts` derives one `TicketModel` from an aggregated `ActionView` plus its `capabilities`; `validate.ts` is the only place a draft becomes legal; `call.ts` turns a valid draft into one executor-targeted `ActionCall` (never chooses an executor); `Ticket.tsx`/`OrderBook.tsx` render the model and submit through the callback. `styles.ts` owns the scoped CSS string injected once by the host.

**Tech Stack:** TypeScript 7, React 18, Vitest 3 + jsdom, `react-dom/server` for structure and `react-dom/client` + `act` for interaction.

**Spec:** `docs/invest/index.html` §05.5 (ticket matrix), §11.2 I7/I10, `docs/invest/ui.html` (four `data-order-form` blocks, `data-ticket-*` equivalents).

## Global Constraints

- Exactly four variants: `perp` (U 本位永续), `spot` (现货), `hk` (港股), `ashare` (A 股). No generic flattened ticket; an unknown `kind` fails with `unsupported-kind` instead of guessing.
- `mode` (paper/live), `executorId`, `accountId` stay visible on the model and in every submitted call; the ticket is for one executor at a time.
- Units are variant-specific and never silently converted:
  - perp: coin or USDT-quoted quantity, USDT price, leverage/reduceOnly/liquidation are capability fields.
  - spot: coin quantity, USDT price, available/frozen.
  - hk: share or board lot, HKD price, board lot default 100, stamp duty.
  - ashare: **lot = 100 shares**, CNY price, T+1, ±10% band when provided.
- A fractional A-share lot or a partial HK board lot is rejected (`lot-size`), never rounded.
- A limit order without a positive price fails before submit; a market order ignores the price input entirely (never submits a stale one).
- TP/SL is rendered for every variant (the mock shows all four), but validation rejects it when the capability says `supportsTpSl: false`.
- The ticket never picks a target, never calls the API, never reads the session log, and never invents an instrument or a price. With no `capabilities.instruments` it throws `missing-instruments` at model creation.
- All class names start with `dsh-invest-ticket`; responsive placement is a container query, not a viewport media query.

## Review Focus

- A perp ticket must not accept a stock lot unit, and an A-share ticket must not accept a coin quantity.
- `qty: '150'` on A 股 must fail with `lot-size`; `qty: '1'` is one lot (100 shares) and the submitted args carry the lot semantics.
- A market order with a garbage price must validate and must not put `price` in `args`.
- Switching executor or kind must produce a new model/draft; a stale price/unit must not survive (`createTicketDraft` is the only draft factory).
- The order book must show at most five rows per side and must render an empty state rather than fabricated prices.
- Submitting twice from one render must be prevented by `busy`/`disabled`; the component never dedupes by mutating module state.

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `packages/client/dsh-invest-executor-ticket/package.json` | plan 00 skeleton + `dependencies: { "dsh-invest-executor-api": "workspace:*" }`, React peers/devDeps | — | — |
| `.../tsconfig.json` | `jsx: react-jsx`, DOM libs, `allowImportingTsExtensions`, includes `src/**` + `tests/**` | — | — |
| `.../vitest.config.ts` | plan 00's jsdom project; this plan adds `setupFiles: ['tests/setup.ts']` | — | — |
| `src/model.ts` | `TicketKind`, `TicketCapability`, `TICKET_VARIANTS`, `createTicketModel`, `ExecutorTicketError` | `dsh-invest-executor-api` (types) | `TicketKind`, `QuantityUnit`, `TicketCapability`, `TicketModel`, `TICKET_VARIANTS`, `createTicketModel`, `ExecutorTicketError` |
| `src/validate.ts` | `TicketInput`, `TicketErrorCode`, `validateTicket`, `orderValueOf` | `src/model.ts` | `TicketInput`, `TicketErrorCode`, `validateTicket`, `orderValueOf` |
| `src/call.ts` | `createTicketDraft`, `ticketActionCall` | `src/model.ts`, `src/validate.ts`, `dsh-invest-executor-api` (`ActionCall`) | `TicketDraft`, `createTicketDraft`, `ticketActionCall` |
| `src/OrderBook.tsx` | five-level book; empty state; row cap | React | `OrderBookLevel`, `OrderBookProps`, `OrderBook` |
| `src/Ticket.tsx` | form + summary + submit; book placed after submit in DOM | React, `src/model.ts`, `src/validate.ts`, `src/call.ts`, `src/OrderBook.tsx` | `TicketProps`, `Ticket` |
| `src/styles.ts` | `TICKET_CSS` + `ensureTicketStyles()` (idempotent, `<style data-dsh-invest-executor="ticket">`) | DOM only (called from the browser half) | `TICKET_CSS`, `ensureTicketStyles` |
| `src/index.ts` | barrel | all | all of the above |
| `tests/helpers.ts` | `actionView()`, `mount`, `flush`, `tenLevels()` | React DOM | helpers |
| `tests/model.spec.ts` | Task 1 | | |
| `tests/validate.spec.ts` | Task 2 | | |
| `tests/ticket.spec.tsx` | Task 3 | | |
| `tests/order-book.spec.tsx` | Task 4 | | |

Imports from the API package use the package name (`import type { ActionView } from 'dsh-invest-executor-api'`), never a relative path into another package.

---

### Task 1: Package manifest and product model

**Files:**
- Modify: `packages/client/dsh-invest-executor-ticket/package.json` (workspace dependencies + React peers/devDeps; schema from plan 00)
- Modify: `packages/client/dsh-invest-executor-ticket/vitest.config.ts` (add `setupFiles: ['tests/setup.ts']`; plan 00 already set the jsdom project and `tests/**/*.spec.{ts,tsx}`)
- Create: `packages/client/dsh-invest-executor-ticket/tests/setup.ts`
- Create: `packages/client/dsh-invest-executor-ticket/tests/helpers.ts`
- Create: `packages/client/dsh-invest-executor-ticket/src/model.ts`
- Create: `packages/client/dsh-invest-executor-ticket/src/index.ts`
- Test: `packages/client/dsh-invest-executor-ticket/tests/model.spec.ts`

**Interfaces:**
- Produces:

```ts
import type { ActionCapabilities, ActionView } from 'dsh-invest-executor-api'

export type TicketKind = 'perp' | 'spot' | 'hk' | 'ashare'
export type QuantityUnit = 'coin' | 'quote' | 'share' | 'lot'
export type OrderSide = 'buy' | 'sell'
export type OrderType = 'limit' | 'market'

/** 与 API 的 `ActionCapabilities` 是同一个类型：能力只有一个定义，ticket 不复制字段。 */
export type TicketCapability = ActionCapabilities

export interface TicketModel {
  readonly kind: TicketKind
  readonly executorId: string
  readonly accountId: string
  readonly mode: 'paper' | 'live'
  readonly pluginId: string
  readonly instruments: readonly { readonly symbol: string; readonly label?: string }[]
  readonly quantityUnit: QuantityUnit
  readonly priceUnit: string
  readonly lotSize: number
  readonly tickSize: number
  readonly supportsTpSl: boolean
  readonly orderTypes: readonly OrderType[]
  readonly priceLimit?: { readonly up: string; readonly down: string }
}

export class ExecutorTicketError extends Error {
  constructor(readonly code: 'unsupported-kind' | 'missing-target' | 'missing-instruments' | 'mode-mismatch', message: string)
}

export const TICKET_VARIANTS: Readonly<Record<TicketKind, Omit<TicketModel, 'executorId' | 'accountId' | 'mode' | 'pluginId' | 'instruments' | 'priceLimit'>>>
export function createTicketModel(action: ActionView, capability?: TicketCapability): TicketModel
```

`TICKET_VARIANTS` is exactly:

```ts
{
  perp:   { kind: 'perp',   quantityUnit: 'coin',  priceUnit: 'USDT', lotSize: 1,   tickSize: 0.1,  supportsTpSl: true, orderTypes: ['market', 'limit'] },
  spot:   { kind: 'spot',   quantityUnit: 'coin',  priceUnit: 'USDT', lotSize: 1,   tickSize: 0.01, supportsTpSl: true, orderTypes: ['market', 'limit'] },
  hk:     { kind: 'hk',     quantityUnit: 'share', priceUnit: 'HKD',  lotSize: 100, tickSize: 0.01, supportsTpSl: true, orderTypes: ['market', 'limit'] },
  ashare: { kind: 'ashare', quantityUnit: 'lot',   priceUnit: 'CNY',  lotSize: 100, tickSize: 0.01, supportsTpSl: true, orderTypes: ['market', 'limit'] },
}
```

- [ ] **Step 1: Write the failing test**

`tests/helpers.ts` provides the API fixture and the mount kit:

```ts
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { ActionView } from 'dsh-invest-executor-api'

export function actionView(overrides: Partial<ActionView> = {}): ActionView {
  return {
    actionId: 'act-1', name: 'order.place', owner: 'executor', inputSchema: { type: 'object' }, riskClass: 'write',
    target: { kind: 'executor', executorId: 'e-perp', accountId: 'a-perp' },
    executorId: 'e-perp', accountId: 'a-perp',
    available: true, kind: 'perp', pluginId: 'binance', mode: 'paper',
    capabilities: { instruments: [{ symbol: 'BTCUSDT', label: 'BTC 永续' }] },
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
    rerender(next: ReactElement) { act(() => root?.render(next)) },
    unmount() { act(() => root?.unmount()); container.remove() },
  }
}
```

`tests/setup.ts`:

```ts
import { afterEach } from 'vitest'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
afterEach(() => { document.body.replaceChildren() })
```

The cleanup matters for any menu that portals to `body`; without it a leaked menu from one test is found by the next. This plan's ticket never portals, but the setup is shared by the whole package.

```ts
import { expect, it } from 'vitest'
import { ExecutorTicketError, createTicketModel } from '../src/model.ts'
import { actionView } from './helpers.ts'

it('derives one variant per kind and keeps the chosen executor/mode', () => {
  expect(createTicketModel(actionView({ kind: 'perp' }))).toMatchObject({
    kind: 'perp', quantityUnit: 'coin', priceUnit: 'USDT', lotSize: 1, mode: 'paper', executorId: 'e-perp', accountId: 'a-perp',
  })
  expect(createTicketModel(actionView({ kind: 'spot' }))).toMatchObject({ quantityUnit: 'coin', priceUnit: 'USDT' })
  expect(createTicketModel(actionView({
    kind: 'hk',
    target: { kind: 'executor', executorId: 'e-hk', accountId: 'a-hk' },
    executorId: 'e-hk', accountId: 'a-hk', pluginId: 'longbridge', mode: 'live',
    capabilities: { instruments: [{ symbol: '0700.HK', label: '腾讯控股' }] },
  }))).toMatchObject({ kind: 'hk', quantityUnit: 'share', priceUnit: 'HKD', mode: 'live', executorId: 'e-hk' })
})

it('uses 100-share board lots for A 股 and 港股 and lets a capability override them', () => {
  expect(createTicketModel(actionView({ kind: 'ashare', capabilities: { instruments: [{ symbol: '600519.SH' }] } })))
    .toMatchObject({ quantityUnit: 'lot', priceUnit: 'CNY', lotSize: 100 })
  expect(createTicketModel(actionView({ kind: 'hk', capabilities: { instruments: [{ symbol: '0700.HK' }], lotSize: 500 } })))
    .toMatchObject({ quantityUnit: 'share', priceUnit: 'HKD', lotSize: 500 })
})

it('fails closed for an unknown kind, a compose target, or no instruments', () => {
  expect(() => createTicketModel(actionView({ kind: 'bond' }))).toThrow(ExecutorTicketError)
  expect(() => createTicketModel(actionView({ kind: 'bond' }))).toThrow('unsupported-kind')
  expect(() => createTicketModel(actionView({ target: { kind: 'compose' } }))).toThrow('missing-target')
  expect(() => createTicketModel(actionView({ capabilities: { instruments: [] } }))).toThrow('missing-instruments')
  expect(() => createTicketModel(actionView({ kind: 'hk', mode: 'live' }), { instruments: [{ symbol: '0700.HK' }] }))
    .not.toThrow()
})
```

The three `it` blocks are the whole model contract: variant defaults, capability overrides, and the three fail-closed paths.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/model.spec.ts`
Expected: FAIL — the package and `src/model.ts` do not exist.

- [ ] **Step 3: Implement the manifest, config, and model**

Plan 00 already created the manifest, both tsconfigs, and the jsdom Vitest project. Add the `dependencies`/peers/devDeps listed in File Structure, add `setupFiles: ['tests/setup.ts']` to `vitest.config.ts`, and run `pnpm install` from the repo root. `createTicketModel` rules:
1. `action.kind` must be one of the four; otherwise `unsupported-kind`.
2. `action.target.kind` must be `'executor'`; `executorId`/`accountId` come from the target (not from the optional top-level fields), and `action.mode` must be `'paper' | 'live'` else `mode-mismatch`.
3. `capability` defaults to `action.capabilities`; each defined field overrides the variant default. `quantityUnit` is coerced into the variant's legal set: perp/spot `coin|quote`, hk `share|lot`, ashare `lot` only; an illegal capability value is ignored (variant default wins) so a bad provider cannot make an A-share ticket quote in coins.
4. `instruments` = capability list; empty/missing → `missing-instruments` (never invent a symbol).
5. `priceLimit` is copied only for `ashare` (or when the capability provides it) and both bounds must be positive decimal strings.
6. The returned object is frozen (`Object.freeze`) because the UI keeps it across renders and must not mutate units in place.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/model.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-ticket
git commit -m "feat(executor): add product ticket model"
```

---

### Task 2: Draft validation

**Files:**
- Create: `packages/client/dsh-invest-executor-ticket/src/validate.ts`
- Test: `packages/client/dsh-invest-executor-ticket/tests/validate.spec.ts`

**Interfaces:**
- Produces:

```ts
import type { OrderSide, OrderType, TicketModel } from './model.ts'

export interface TicketInput {
  readonly instrument: string
  readonly side: OrderSide
  readonly type: OrderType
  readonly qty: string
  readonly price?: string
  readonly takeProfit?: string
  readonly stopLoss?: string
}
export type TicketErrorCode =
  | 'missing-instrument' | 'unsupported-type' | 'bad-qty' | 'lot-size'
  | 'missing-price' | 'bad-price' | 'price-limit' | 'bad-tp-sl' | 'tp-sl-not-supported'
export type TicketValidation = { readonly ok: true } | { readonly ok: false; readonly code: TicketErrorCode }
export function validateTicket(model: TicketModel, input: TicketInput): TicketValidation
export function orderValueOf(input: TicketInput): string | null
```

Validation order (deterministic, first failure wins): instrument → type → qty → price → TP/SL.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest'
import { createTicketModel } from '../src/model.ts'
import { validateTicket } from '../src/validate.ts'
import { actionView } from './helpers.ts'

const ashare = createTicketModel(actionView({
  kind: 'ashare',
  capabilities: { instruments: [{ symbol: '600519.SH' }], priceLimit: { up: '1867.80', down: '1528.20' } },
}))
const perp = createTicketModel(actionView({ kind: 'perp' }))

it('rejects fractional A-share lots instead of rounding', () => {
  expect(validateTicket(ashare, { instrument: '600519.SH', side: 'buy', type: 'limit', qty: '150', price: '1698' }))
    .toEqual({ ok: false, code: 'lot-size' })
  expect(validateTicket(ashare, { instrument: '600519.SH', side: 'buy', type: 'limit', qty: '2', price: '1698' }))
    .toEqual({ ok: true })
})

it('ignores a stale market price but requires a positive limit price', () => {
  expect(validateTicket(perp, { instrument: 'BTCUSDT', side: 'buy', type: 'market', qty: '0.05', price: 'not-a-price' }))
    .toEqual({ ok: true })
  expect(validateTicket(perp, { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05' }))
    .toEqual({ ok: false, code: 'missing-price' })
  expect(validateTicket(perp, { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '0' }))
    .toEqual({ ok: false, code: 'bad-price' })
})

it('enforces the A-share price band only when the capability provides one', () => {
  expect(validateTicket(ashare, { instrument: '600519.SH', side: 'buy', type: 'limit', qty: '1', price: '2000' }))
    .toEqual({ ok: false, code: 'price-limit' })
  expect(validateTicket(ashare, { instrument: '600519.SH', side: 'buy', type: 'limit', qty: '1', price: '1698' }))
    .toEqual({ ok: true })
})

it('validates TP/SL only when enabled and never accepts a non-positive trigger', () => {
  expect(validateTicket(perp, { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', takeProfit: '-1' }))
    .toEqual({ ok: false, code: 'bad-tp-sl' })
  expect(validateTicket(perp, { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', takeProfit: '68900', stopLoss: '67800' }))
    .toEqual({ ok: true })
  const noTpSl = createTicketModel(actionView({ kind: 'spot', capabilities: { instruments: [{ symbol: 'BTCUSDT' }], supportsTpSl: false } }))
  expect(validateTicket(noTpSl, { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', takeProfit: '68900' }))
    .toEqual({ ok: false, code: 'tp-sl-not-supported' })
})

it('reports a missing instrument and an unsupported order type', () => {
  expect(validateTicket(perp, { instrument: '', side: 'buy', type: 'limit', qty: '1', price: '1' }))
    .toEqual({ ok: false, code: 'missing-instrument' })
  const noMarket = createTicketModel(actionView({ kind: 'perp', capabilities: { instruments: [{ symbol: 'BTCUSDT' }], orderTypes: ['limit'] } }))
  expect(validateTicket(noMarket, { instrument: 'BTCUSDT', side: 'buy', type: 'market', qty: '1' }))
    .toEqual({ ok: false, code: 'unsupported-type' })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/validate.spec.ts`
Expected: FAIL — `src/validate.ts` does not exist.

- [ ] **Step 3: Implement validation**

Parse decimals with `Number(...)` after a `/^\d+(\.\d+)?$/` check (`'1e3'`, `''`, and `'0x10'` must not pass). Lot check: `Math.round(value / model.lotSize) * model.lotSize` must equal `value` within `Number.EPSILON * 1e6` (A 股 `qty` is already in lots, so `qty=1` means one lot; do **not** multiply by 100 here — the unit is `lot`). HK with `quantityUnit: 'share'` uses the same modulo check against `lotSize`; HK with `quantityUnit: 'lot'` is lot-counted like A 股. `orderValueOf` returns `null` unless both qty and a usable price parse; for market it uses `price` when present else `null` (never invents a mid).

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/validate.spec.ts`
Expected: PASS.

- [ ] **Step 5: Run the model suite to prove no regression**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/model.spec.ts tests/validate.spec.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/client/dsh-invest-executor-ticket/src/validate.ts packages/client/dsh-invest-executor-ticket/tests/validate.spec.ts
git commit -m "feat(executor): validate product ticket drafts"
```

---

### Task 3: Draft factory, action-call builder, and ticket render

**Files:**
- Create: `packages/client/dsh-invest-executor-ticket/src/call.ts`
- Create: `packages/client/dsh-invest-executor-ticket/src/Ticket.tsx`
- Test: `packages/client/dsh-invest-executor-ticket/tests/ticket.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { ActionCall } from 'dsh-invest-executor-api'
import type { TicketModel } from './model.ts'

export interface TicketDraft {
  readonly instrument: string
  readonly side: 'buy' | 'sell'
  readonly type: 'limit' | 'market'
  readonly qty: string
  readonly price: string
  readonly takeProfit: string
  readonly stopLoss: string
  readonly tpSlOpen: boolean
}
export function createTicketDraft(model: TicketModel): TicketDraft
export type TicketCallResult =
  | { readonly ok: true; readonly call: ActionCall }
  | { readonly ok: false; readonly code: 'missing-action-id' | import('./validate.ts').TicketErrorCode }
export function ticketActionCall(model: TicketModel, input: TicketInput, actionId: string): TicketCallResult

export interface TicketProps {
  readonly model: TicketModel
  readonly draft: TicketDraft
  readonly book?: React.ComponentProps<typeof OrderBook>['levels']
  readonly disabled?: boolean
  readonly onChange(next: TicketDraft): void
  readonly onSubmit(call: ActionCall): void
  readonly newActionId?: () => string
}
export function Ticket(props: TicketProps): React.ReactElement
```

Submission shape (pinned): `{ name: 'order.place', actor: 'human', admission: 'next-step', target: { kind: 'executor', executorId, accountId }, args: { instrument, side, type, qty, ...(type === 'limit' ? { price } : {}), ...(takeProfit ? { takeProfit } : {}), ...(stopLoss ? { stopLoss } : {}) } }`. `args.price` is omitted (not empty-string) for market; `takeProfit`/`stopLoss` are included only when non-empty — `Ticket` passes `''` while the TP/SL toggle is closed, so the toggle never leaks an empty trigger into the wire.

- [ ] **Step 1: Write the failing test**

```tsx
import { expect, it } from 'vitest'
import { createTicketModel } from '../src/model.ts'
import { createTicketDraft, ticketActionCall } from '../src/call.ts'
import { Ticket } from '../src/Ticket.tsx'
import { actionView, mount } from './helpers.ts'

const perp = createTicketModel(actionView({ kind: 'perp' }))
const ashare = createTicketModel(actionView({ kind: 'ashare', capabilities: { instruments: [{ symbol: '600519.SH' }] } }))

it('builds a new draft only from the model', () => {
  expect(createTicketDraft(perp)).toEqual({
    instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '', price: '', takeProfit: '', stopLoss: '', tpSlOpen: false,
  })
  const market = { ...createTicketDraft(perp), type: 'market' as const, price: '68420' }
  expect(createTicketDraft({ ...perp, instruments: [{ symbol: 'ETHUSDT' }] }).instrument).toBe('ETHUSDT')
  expect(market.instrument).toBe('BTCUSDT')
})

it('submits one executor-targeted call and omits the price for a market order', () => {
  const limit = ticketActionCall(perp, {
    instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', takeProfit: '68900',
  }, 'act-1')
  expect(limit).toMatchObject({
    ok: true,
    call: {
      actionId: 'act-1', name: 'order.place', actor: 'human', admission: 'next-step',
      target: { kind: 'executor', executorId: 'e-perp', accountId: 'a-perp' },
      args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', takeProfit: '68900' },
    },
  })
  expect(limit.ok).toBe(true)

  const market = ticketActionCall(perp, {
    instrument: 'BTCUSDT', side: 'sell', type: 'market', qty: '0.05', price: 'stale',
  }, 'act-2')
  expect(market.ok).toBe(true)
  if (!market.ok) throw new Error('market call expected')
  expect('price' in market.call.args).toBe(false)
  expect(Object.keys(market.call.args).sort()).toEqual(['instrument', 'qty', 'side', 'type'])
})

it('refuses to submit an invalid draft', () => {
  expect(ticketActionCall(ashare, { instrument: '600519.SH', side: 'buy', type: 'limit', qty: '150', price: '1698' }, 'act-3'))
    .toEqual({ ok: false, code: 'lot-size' })
  expect(ticketActionCall(perp, { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1' }, 'act-4'))
    .toEqual({ ok: false, code: 'missing-price' })
})

it('renders the A-share lot unit and disables submit until the draft is valid', () => {
  const view = mount(<Ticket model={ashare} draft={createTicketDraft(ashare)} onChange={() => {}} onSubmit={() => {}} />)
  expect(view.text()).toContain('手')
  const submit = view.query('[data-ticket-submit]') as HTMLButtonElement
  expect(submit.disabled).toBe(true)
  view.rerender(<Ticket model={ashare} draft={{ ...createTicketDraft(ashare), qty: '1', price: '1698' }} onChange={() => {}} onSubmit={() => {}} />)
  expect((view.query('[data-ticket-submit]') as HTMLButtonElement).disabled).toBe(false)
})

it('hides the price field for a market order and never fires submit while busy', () => {
  const view = mount(<Ticket model={perp} draft={{ ...createTicketDraft(perp), type: 'market', qty: '0.05' }} onChange={() => {}} onSubmit={() => {}} />)
  expect(view.query('[data-ticket-price]')).toBeNull()
  const submitted: unknown[] = []
  view.rerender(<Ticket model={perp} draft={{ ...createTicketDraft(perp), qty: '0.05', price: '68420' }} disabled onChange={() => {}} onSubmit={(call) => submitted.push(call)} />)
  ;(view.query('[data-ticket-submit]') as HTMLButtonElement).click()
  expect(submitted).toHaveLength(0)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/ticket.spec.tsx`
Expected: FAIL — `src/call.ts`/`src/Ticket.tsx` do not exist.

- [ ] **Step 3: Implement `call.ts` and `Ticket.tsx`**

`ticketActionCall` calls `validateTicket` first and returns its `code` unchanged; it never mutates `input`. `Ticket` is fully controlled (no `useState` for the draft) so switching executor/kind cannot leave a stale local draft. It calls `onChange({...draft, ...})` for every field; the submit handler builds the call with `options.newActionId?.() ?? globalThis.crypto.randomUUID()` and calls `onSubmit` only when `ticketActionCall` is ok and the button is enabled. The submit button is disabled when `disabled === true`, when validation fails, or when `randomUUID` is unavailable and no `newActionId` was injected. Render `data-ticket-price` only for `type === 'limit'`; the qty unit label comes from `model.quantityUnit` (`coin`→`币`, `quote`→`USDT`, `share`→`股`, `lot`→`手`). Do not render an `order book` here — `Ticket` renders `<OrderBook data-ticket-book …>` **after** the submit block, so the DOM order is stable for the narrow layout.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/ticket.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-ticket/src/call.ts packages/client/dsh-invest-executor-ticket/src/Ticket.tsx packages/client/dsh-invest-executor-ticket/tests/ticket.spec.tsx
git commit -m "feat(executor): render the product ticket"
```

---

### Task 4: Order book, styles, and export surface

**Files:**
- Create: `packages/client/dsh-invest-executor-ticket/src/OrderBook.tsx`
- Create: `packages/client/dsh-invest-executor-ticket/src/styles.ts`
- Modify: `packages/client/dsh-invest-executor-ticket/src/index.ts`
- Test: `packages/client/dsh-invest-executor-ticket/tests/order-book.spec.tsx`

**Interfaces:**
- Produces:

```ts
export interface OrderBookLevel { readonly price: string; readonly qty: string; readonly side: 'bid' | 'ask' }
export interface OrderBookProps {
  readonly levels: readonly OrderBookLevel[]
  readonly priceUnit: string
  readonly quantityUnit?: string
  /** Defaults to 5; never more than 5 is rendered per side. */
  readonly maxLevels?: number
}
export function OrderBook(props: OrderBookProps): React.ReactElement
export const TICKET_CSS: string
export function ensureTicketStyles(doc?: Document): () => void
```

`OrderBook` DOM: `[data-ticket-book]` → `[data-ob-asks]` rows → `[data-ob-mid]` → `[data-ob-bids]` rows. Every row is `data-ob-row` with `data-side`. Empty (`levels.length === 0`) renders `<p data-ob-empty>暂无盘口</p>` and no price element at all. `TICKET_CSS` roots every rule at `.dsh-invest-ticket` (data attributes are written as `.dsh-invest-ticket [data-ticket-submit]`, never as a bare `[data-*]` selector); the wide layout is a two-column grid (submit first cell, book second) and the `@container (max-width: 420px)` rule sets one column, which puts the book below the submit block because of the DOM order pinned in Task 3.

- [ ] **Step 1: Write the failing test**

```tsx
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { OrderBook, TICKET_CSS, ensureTicketStyles, type OrderBookLevel } from '../src/index.ts'
import { Ticket } from '../src/Ticket.tsx'
import { createTicketModel } from '../src/model.ts'
import { createTicketDraft } from '../src/call.ts'
import { actionView } from './helpers.ts'

/** 五档买卖各五档；断言的是「每侧最多五档」，所以给十档。 */
function tenLevels(): OrderBookLevel[] {
  const ask = Array.from({ length: 5 }, (_, i) => ({ price: `${68425 + i}.0`, qty: `${0.1 + i / 100}`, side: 'ask' as const }))
  const bid = Array.from({ length: 5 }, (_, i) => ({ price: `${68420 - i}.0`, qty: `${0.2 + i / 100}`, side: 'bid' as const }))
  return [...ask, ...bid]
}

it('caps each side at five rows and keeps asks above bids', () => {
  const html = renderToStaticMarkup(<OrderBook levels={tenLevels()} priceUnit="CNY" quantityUnit="手" />)
  expect((html.match(/data-ob-row/g) ?? []).length).toBe(10)
  expect(html.indexOf('data-ob-asks')).toBeLessThan(html.indexOf('data-ob-bids'))
  expect(html).toContain('手')
})

it('never invents a price for an empty book', () => {
  const html = renderToStaticMarkup(<OrderBook levels={[]} priceUnit="CNY" />)
  expect(html).toContain('暂无盘口')
  expect(html).not.toMatch(/\d+\.\d{2}/)
})

it('places the book after the submit block in DOM order', () => {
  const model = createTicketModel(actionView({ kind: 'perp' }))
  const html = renderToStaticMarkup(
    <Ticket model={model} draft={{ ...createTicketDraft(model), qty: '0.05', price: '68420' }} onChange={() => {}} onSubmit={() => {}} book={tenLevels()} />,
  )
  expect(html.indexOf('data-ticket-submit')).toBeLessThan(html.indexOf('data-ticket-book'))
})

it('scopes every selector and injects the stylesheet once', () => {
  for (const selector of TICKET_CSS.matchAll(/(^|\})\s*([^@{}][^{}]*)\{/g)) {
    for (const part of (selector[2] ?? '').split(',')) {
      const trimmed = part.trim()
      if (trimmed === '' || trimmed.startsWith('@')) continue
      expect(trimmed.startsWith('.dsh-invest-ticket')).toBe(true)
    }
  }
  expect(TICKET_CSS).toContain('@container')
  expect(TICKET_CSS).not.toContain('@media (max-width')
  ensureTicketStyles(document)
  ensureTicketStyles(document)
  expect(document.querySelectorAll('style[data-dsh-invest-executor="ticket"]')).toHaveLength(1)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/order-book.spec.tsx`
Expected: FAIL — `OrderBook`/`styles.ts` do not exist.

- [ ] **Step 3: Implement the book, styles, and barrel**

`OrderBook` slices the two sides (`filter(side).slice(0, maxLevels ?? 5)`) in the order given — it never sorts, because depth order is the venue's. The depth bar width is a percentage of the max qty in the visible side (pure, no layout read); a zero/missing qty renders no bar. `ensureTicketStyles` keeps a module-level `WeakSet<Document>` so two documents each get one tag and a repeat call is a no-op. Export `OrderBookLevel`, `OrderBookProps`, `OrderBook`, `TICKET_CSS`, `ensureTicketStyles`, plus everything from Task 1–3, from `src/index.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run tests/order-book.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Run the whole package and typecheck**

Run: `pnpm --filter dsh-invest-executor-ticket exec vitest run && pnpm --filter dsh-invest-executor-ticket exec tsc --noEmit -p tsconfig.json`
Expected: PASS (4 spec files), then PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/client/dsh-invest-executor-ticket
git commit -m "feat(executor): render the five-level order book"
```
