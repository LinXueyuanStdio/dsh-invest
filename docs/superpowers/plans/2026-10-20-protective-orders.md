# Protective Stop/Take-Profit Orders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add real paper/testnet protective orders — a stop-loss and/or take-profit that watch the observed price and submit a reduce-only market order when crossed — and wire the Vela panel's disabled `止盈 / 止损` row to arm them for an existing spot position.

**Architecture:** A `ProtectiveOrder` is a conditional order stored by the trading runtime, not a `TriggerSpec` and not an `OrderIntent`. The existing `triggers.ts` is signal-only by contract; this plan adds a separate protective-order store and evaluates it inside `observePrice`. When a trigger fires, the runtime submits a normal reduce-only market order through the existing order gate, so risk, journal, audit and paper/testnet execution stay on the same path. Paper/testnet autonomous runs only; live is rejected because D-25 keeps live limit-only, and human-approval runs are rejected because a stop that waits for a human is not a stop.

**Tech Stack:** TypeScript ES2022, Cordis host plugin, Vitest + jsdom, Playwright, existing Vela side panel and scoped CSS. No new dependencies.

**Spec:** `docs/trading/place-order-panel.png` and `docs/trading/place-order-panel2.png` (TP/SL row), `docs/mvp2/index.html` D-25 (live limit-only; market is paper/testnet), and `src/shared/trading/trigger.ts`'s explicit “只发 Signal，不碰订单” boundary. The design decisions below are this slice's spec.

## Global Constraints

- **Paper/testnet only.** Arm on `account.mode` `paper` or `testnet`; reject live with `protective-live-not-supported`. Live stays limit-only per D-25.
- **Autonomous only.** Reject `run.riskMode === 'human-approval'` with `protective-requires-autonomous`; a stop-loss that needs a human click is not protective.
- **Long spot position only.** This slice arms `side: 'sell'`, `reduceOnly: true`, for an existing `BTC/USDT`-style position; qty must be positive and no greater than the position at arm time. No short, no entry bracket.
- **Market execution only.** A triggered protective order is a market reduce-only order at the observed price; stop-limit/trailing/perp are out of scope.
- **OCO pairs.** Orders in the same `ocoGroup` are one-out-cancels-other. The first trigger cancels the sibling; a failed trigger also cancels the sibling so no orphan remains.
- **No catch-up.** The first observation after arm/restart establishes the baseline and never triggers; only a subsequent crossing fires. A restart restores armed orders but not a previous price. If both legs cross in one observation (a gap), only the first armed leg fires; the sibling is then cancelled and skipped.
- **Persisted and idempotent.** Orders live in `protective-orders.json`; a triggered order is marked before the order is submitted, so a restart or repeated observation cannot submit twice. This is at-most-once: a crash between the mark and the submit leaves a `triggered` order with no fill and no automatic retry; that is deliberate fail-closed behavior.
- **No new npm dependency and no `@deepseek-ai/*` peer dependency.**
- **UI copy is Chinese + English** via the panel's local `text(zh, en)` helper.
- **CSS discipline:** every top-level selector starts with `.dsh-invest-*`; reuse existing Vela theme variables; no viewport media queries.
- **Coverage ratchet:** 100% statements/lines and branches ≥95% under `pnpm --filter dsh-invest run check:all`.
- **Do not revert unrelated working-tree changes** from other agents.
- **Host changes require restarting `dsh`; client changes require a page refresh.**

## Review Focus

Each item gets a test in the task that owns the code.

- **First observation arms, never fires.** Arming at 100 and observing 100 must leave both orders armed; a later crossing is what fires.
- **OCO exactly once.** A TP and SL in one group, a crossing that satisfies one, must submit exactly one reduce-only market order and cancel the sibling; repeated observations must not submit a second order.
- **A failed trigger does not retry and does not orphan.** If the position disappeared at trigger time, the order fails through the gate, the protective order becomes `failed`, the sibling is cancelled, and no automatic retry occurs.
- **Restart restores armed orders without replay.** A new runtime recovering `protective-orders.json` must list armed orders, must not fire on the first observation, and must fire once on the next crossing.
- **Direct API cannot bypass eligibility.** Live/human-approval/flat-position/limit-only-executor arm requests must be rejected by the runtime even if the panel is bypassed.

---

### Task 1: Protective Order Domain and Crossing Evaluator

**Files:**
- Create: `packages/dsh-invest/src/shared/trading/protective.ts`
- Modify: `packages/dsh-invest/src/shared/trading/index.ts`
- Test: `packages/dsh-invest/tests/shared/protective.spec.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces:
  ```ts
  export type ProtectiveDirection = 'above' | 'below';
  export type ProtectiveStatus = 'armed' | 'triggered' | 'cancelled' | 'failed';

  export interface ProtectiveOrder {
    readonly id: string;
    readonly runId: string;
    readonly accountId: string;
    readonly instrumentId: string;
    readonly side: 'sell';
    readonly qty: number;
    readonly triggerPrice: number;
    readonly direction: ProtectiveDirection;
    readonly ocoGroup?: string;
    readonly clientOrderId: string;
    readonly createdAt: number;
    readonly status: ProtectiveStatus;
    readonly triggeredAt?: number;
    readonly failureCode?: string;
  }

  export interface ProtectiveOrderInput {
    readonly runId: string;
    readonly instrumentId: string;
    readonly side: 'sell';
    readonly qty: number;
    readonly triggerPrice: number;
    readonly direction: ProtectiveDirection;
    readonly ocoGroup?: string;
    readonly clientOrderId?: string;
  }

  export function protectiveCrossed(
    order: Pick<ProtectiveOrder, 'triggerPrice' | 'direction'>,
    previous: number | undefined,
    price: number,
  ): boolean;
  ```
  `protectiveCrossed` returns false when `previous` is undefined (first observation) or either price is invalid; for `above` it is `previous < triggerPrice && price >= triggerPrice`, for `below` `previous > triggerPrice && price <= triggerPrice`.

- [ ] **Step 1: Write the failing evaluator tests**

```ts
import { describe, expect, it } from 'vitest';
import { protectiveCrossed } from '../../src/shared/trading/index.ts';

describe('protectiveCrossed', () => {
  it('does not fire on the first observation', () => {
    expect(protectiveCrossed({ triggerPrice: 120, direction: 'above' }, undefined, 121)).toBe(false);
  });

  it('fires only on a crossing, including the exact trigger', () => {
    expect(protectiveCrossed({ triggerPrice: 120, direction: 'above' }, 119, 120)).toBe(true);
    expect(protectiveCrossed({ triggerPrice: 120, direction: 'above' }, 120, 121)).toBe(false);
    expect(protectiveCrossed({ triggerPrice: 80, direction: 'below' }, 81, 80)).toBe(true);
    expect(protectiveCrossed({ triggerPrice: 80, direction: 'below' }, 80, 79)).toBe(false);
  });

  it('rejects non-finite prices', () => {
    expect(protectiveCrossed({ triggerPrice: 120, direction: 'above' }, 119, Number.NaN)).toBe(false);
    expect(protectiveCrossed({ triggerPrice: 120, direction: 'above' }, Number.NaN, 120)).toBe(false);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/protective.spec.ts`
Expected: FAIL — module/function not found.

- [ ] **Step 3: Implement the types and crossing helper**

Create `shared/trading/protective.ts` with the interfaces above and the helper. Export it from `shared/trading/index.ts` with `export * from './protective.ts';`.

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/protective.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/trading/protective.ts packages/dsh-invest/src/shared/trading/index.ts packages/dsh-invest/tests/shared/protective.spec.ts
git commit -m "feat(trading): model protective orders and crossings"
```

---

### Task 2: Protective Order Store and Runtime Arm/List/Cancel

**Files:**
- Create: `packages/dsh-invest/src/host/trading/protective.ts`
- Modify: `packages/dsh-invest/src/host/trading/runtime.ts`
- Test: `packages/dsh-invest/tests/host/trading/protective.spec.ts`

**Interfaces:**
- Consumes: `ProtectiveOrder`, `ProtectiveOrderInput`, `ProtectiveStatus`, `protectiveCrossed`; `TradingRuntime` account/run/position/executor facts.
- Produces:
  ```ts
  export interface ProtectiveOrderStore {
    add(order: ProtectiveOrder): ProtectiveOrder;
    list(runId?: string): readonly ProtectiveOrder[];
    get(id: string): ProtectiveOrder | undefined;
    cancel(id: string): boolean;
    mark(id: string, status: ProtectiveStatus, patch?: { triggeredAt?: number; failureCode?: string }): ProtectiveOrder | undefined;
    cancelGroup(group: string, exceptId: string): number;
    restore(orders: readonly ProtectiveOrder[]): void;
    snapshot(): readonly ProtectiveOrder[];
  }

  export function createProtectiveOrderStore(): ProtectiveOrderStore;
  ```
  `TradingRuntime` gains:
  ```ts
  addProtectiveOrder(input: ProtectiveOrderInput): Promise<ProtectiveOrder>;
  listProtectiveOrders(runId?: string): readonly ProtectiveOrder[];
  cancelProtectiveOrder(id: string): Promise<boolean>;
  ```
  Arm validation codes: `protective-run-not-running`, `protective-live-not-supported`, `protective-requires-autonomous`, `protective-market-unsupported`, `protective-position-required`, `protective-qty-exceeds-position`, `protective-duplicate`.

- [ ] **Step 1: Write the failing store tests**

```ts
import { describe, expect, it } from 'vitest';
import { createProtectiveOrderStore } from '../../../src/host/trading/protective.ts';

const order = {
  id: 'p1', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT', side: 'sell' as const,
  qty: 1, triggerPrice: 120, direction: 'above' as const, ocoGroup: 'g1',
  clientOrderId: 'c1', createdAt: 1, status: 'armed' as const,
};

describe('protective order store', () => {
  it('adds, lists, cancels and snapshots', () => {
    const store = createProtectiveOrderStore();
    store.add(order);
    expect(store.list('r1')).toEqual([order]);
    expect(store.cancel('p1')).toBe(true);
    expect(store.snapshot()).toEqual([{ ...order, status: 'cancelled' }]);
  });

  it('cancels the OCO sibling but not the trigger', () => {
    const store = createProtectiveOrderStore();
    store.add(order);
    store.add({ ...order, id: 'p2', triggerPrice: 80, direction: 'below', clientOrderId: 'c2' });
    expect(store.cancelGroup('g1', 'p1')).toBe(1);
    expect(store.get('p1')?.status).toBe('armed');
    expect(store.get('p2')?.status).toBe('cancelled');
  });
});
```

- [ ] **Step 2: Write the failing runtime arm tests**

Use the existing runtime test setup to create a paper account, portfolio, running run, and a 0.5 BTC position (a limit buy through `runtime.placeOrder`). Add:

```ts
it('arms a protective order for a paper position and rejects live/human/flat cases', async () => {
  const armed = await runtime.addProtectiveOrder({
    runId: run.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
    triggerPrice: 120, direction: 'above', ocoGroup: 'g1',
  });
  expect(armed).toMatchObject({ runId: run.id, status: 'armed', qty: 0.5 });
  await expect(runtime.addProtectiveOrder({
    runId: run.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
    triggerPrice: 121, direction: 'above', ocoGroup: 'g1',
  })).resolves.toMatchObject({ status: 'armed' });
  await expect(runtime.addProtectiveOrder({
    runId: run.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.6,
    triggerPrice: 130, direction: 'above',
  })).rejects.toThrow('protective-qty-exceeds-position');
});
```

Add separate tests for:
- live account (`mode: 'live'`) → `protective-live-not-supported`
- `riskMode: 'human-approval'` → `protective-requires-autonomous`
- no position → `protective-position-required`
- executor with `orderTypes: ['limit']` → `protective-market-unsupported`
- stopped run → `protective-run-not-running`

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/protective.spec.ts`
Expected: FAIL — store/runtime methods do not exist.

- [ ] **Step 4: Implement the store and runtime methods**

- Store: map keyed by id; `add` rejects duplicate id/clientOrderId; `cancel` sets `cancelled`; `mark` updates status; `cancelGroup` cancels armed orders in a non-empty group except the id (`''`/undefined group is a no-op); `restore` validates each order (positive qty/trigger, known status, strings) and throws `protective snapshot corrupt`; `snapshot` returns arrays.
- Runtime:
  - Lazily create the store; load `protective-orders.json` in `recover` after accounts/portfolios/runs.
  - `persistProtective()` uses `store.replace('protective-orders.json', JSON.stringify({ schemaVersion: 1, orders: store.snapshot() }, null, 2) + '\n')`.
  - `addProtectiveOrder` validates:
    - run exists and `status === 'running'`;
    - account mode not `live`;
    - run riskMode `autonomous`;
    - executor orderTypes includes `market`;
    - position qty for instrument >= input.qty and >0;
    - positive qty/trigger; generated id `prot_...`, clientOrderId `prot_...`.
  - Append an audit record `{ type: 'protective.armed', id, runId, at }` to `audit.jsonl`; save.
  - `cancelProtectiveOrder` sets cancelled and persists; returns false if not found.
- Do not evaluate triggers yet.

- [ ] **Step 5: Run the tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/protective.spec.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/src/host/trading/protective.ts packages/dsh-invest/src/host/trading/runtime.ts packages/dsh-invest/tests/host/trading/protective.spec.ts
git commit -m "feat(trading): arm protective orders for paper positions"
```

---

### Task 3: Trigger, OCO, Failure, and Restart

**Files:**
- Modify: `packages/dsh-invest/src/host/trading/runtime.ts`
- Test: `packages/dsh-invest/tests/host/trading/protective.spec.ts`

**Interfaces:**
- Consumes: store + runtime methods from Task 2; `observePrice`; `placeOrder`.
- Produces: `observePrice` evaluates armed protective orders after `marks.set` and before/after trigger signals; a trigger marks `triggered`, cancels the OCO sibling, and calls `placeOrder` with:
  ```ts
  {
    runId: order.runId,
    intent: {
      clientOrderId: order.clientOrderId, runId: order.runId, accountId: order.accountId,
      instrumentId: order.instrumentId, side: 'sell', type: 'market',
      qty: order.qty, referencePrice: input.price, basis: 'protective', reduceOnly: true,
    },
    approval: 'unavailable',
  }
  ```
  On success the order remains `triggered`; on failure it becomes `failed` with `failureCode` and the sibling is cancelled. No retry.

- [ ] **Step 1: Write the failing runtime trigger tests**

```ts
it('fires exactly one OCO leg on a crossing and cancels the sibling', async () => {
  const tp = await runtime.addProtectiveOrder({
    runId: run.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
    triggerPrice: 120, direction: 'above', ocoGroup: 'g1',
  });
  const sl = await runtime.addProtectiveOrder({
    runId: run.id, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5,
    triggerPrice: 80, direction: 'below', ocoGroup: 'g1',
  });
  await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 100, at: 1 });
  await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 121, at: 2 });
  expect(runtime.listProtectiveOrders(run.id).find((o) => o.id === tp.id)?.status).toBe('triggered');
  expect(runtime.listProtectiveOrders(run.id).find((o) => o.id === sl.id)?.status).toBe('cancelled');
  expect((await runtime.accountPositions(accountId)).find((p) => p.instrumentId === 'BTC/USDT')?.qty).toBe(0);
  await runtime.observePrice({ instrumentId: 'BTC/USDT', price: 122, at: 3 });
  expect(runtime.listProtectiveOrders(run.id).filter((o) => o.status === 'triggered')).toHaveLength(1);
});
```

Add:
- **first observation**: arm at trigger 120, observe 100 once (baseline), then observe 120 (crossing) and assert it fires; a separate first-observation-at-120 test must remain armed because there was no previous price.
- **failure**: arm, then sell the position manually, observe crossing; assert status `failed`, sibling `cancelled`, no retry on another observation.
- **restart**: arm, create a second runtime over the same root, `recover()`, assert armed remains; first observation no fire; next crossing fires once.
- **repeat**: two observations at the same crossed price produce one fill.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/protective.spec.ts`
Expected: FAIL — `observePrice` does not evaluate protective orders.

- [ ] **Step 3: Implement evaluation in `observePrice`**

- Keep a `protectivePrevious = new Map<string, number>()` in the runtime closure, not persisted.
- In `observePrice`, after `marks.set`, iterate `protective.list()` armed orders whose `instrumentKey` matches (reuse/duplicate the trigger engine's normalization if not exported; export a small `sameInstrument` helper if needed).
- For each order:
  - `previous = protectivePrevious.get(instrumentId)`; set it to `input.price` after evaluating all orders.
  - If `protectiveCrossed(order, previous, input.price)`:
    - Mark `triggered` and persist **before** placing; `cancelGroup(order.ocoGroup ?? '', order.id)`.
    - Build the market reduce-only intent above and call `this.placeOrder`.
    - On `ok:false`, mark `failed` with `failureCode` (the result code), persist, append audit `protective.failed`; do not retry.
    - On success, append audit `protective.triggered`; persist.
- Keep trigger signals behavior unchanged.
- If `placeOrder` throws, treat as failed with `error.message`.
- Do not let a protective failure break `observePrice`; catch and continue other orders.

- [ ] **Step 4: Run the tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/protective.spec.ts`
Expected: PASS.

- [ ] **Step 5: Run the trading runtime suite**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/runtime.spec.ts tests/host/trading/triggers.spec.ts`
Expected: PASS; the existing trigger signal path is unchanged.

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/src/host/trading/runtime.ts packages/dsh-invest/tests/host/trading/protective.spec.ts
git commit -m "feat(trading): trigger OCO protective orders on price crossings"
```

---

### Task 4: HTTP Routes and Client API

**Files:**
- Modify: `packages/dsh-invest/src/host/trading/routes.ts`
- Modify: `packages/dsh-invest/src/client/trading-api.ts`
- Test: `packages/dsh-invest/tests/host/trading/routes.spec.ts`
- Test: `packages/dsh-invest/tests/client/trading-api.spec.ts`

**Interfaces:**
- Consumes: runtime `addProtectiveOrder/listProtectiveOrders/cancelProtectiveOrder`.
- Produces:
  ```ts
  // client types
  export interface ProtectiveOrderInput {
    readonly runId: string;
    readonly instrumentId: string;
    readonly side: 'sell';
    readonly qty: number;
    readonly triggerPrice: number;
    readonly direction: 'above' | 'below';
    readonly ocoGroup?: string;
    readonly clientOrderId?: string;
  }

  export interface ProtectiveOrderView {
    readonly id: string;
    readonly runId: string;
    readonly accountId: string;
    readonly instrumentId: string;
    readonly side: 'sell';
    readonly qty: number;
    readonly triggerPrice: number;
    readonly direction: 'above' | 'below';
    readonly ocoGroup?: string;
    readonly clientOrderId: string;
    readonly createdAt: number;
    readonly status: 'armed' | 'triggered' | 'cancelled' | 'failed';
    readonly triggeredAt?: number;
    readonly failureCode?: string;
  }

  addProtectiveOrder(input: ProtectiveOrderInput): Promise<ProtectiveOrderView>;
  listProtectiveOrders(runId?: string): Promise<readonly ProtectiveOrderView[]>;
  cancelProtectiveOrder(id: string): Promise<boolean>;
  ```
  Routes:
  - `POST /trading/protective-orders`: operator session check when `run.sessionId !== ''`; returns `{ order }`.
  - `GET /trading/protective-orders?runId=...`: returns `{ orders }`.
  - `DELETE /trading/protective-orders/:id`: resolves the order's run for the operator check; returns `{ cancelled: boolean }`.
  - Validation/domain errors map to 400 (`protective-*` codes); missing id to 404.

- [ ] **Step 1: Write the failing route/client tests**

Route:
```ts
it('arms, lists and cancels a protective order', async () => {
  // create paper account/portfolio/running run + 0.5 BTC position as in runtime tests
  const armed = await call('/trading/protective-orders', {
    method: 'POST',
    body: { runId, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5, triggerPrice: 120, direction: 'above', ocoGroup: 'g1' },
    headers: { 'x-dsh-invest-session': 's1' },
  });
  expect(armed).toMatchObject({ status: 200, body: { order: { status: 'armed' } } });
  await expect(call(`/trading/protective-orders?runId=${runId}`)).resolves.toMatchObject({ status: 200, body: { orders: [{ id: armed.body.order.id }] } });
  await expect(call(`/trading/protective-orders/${armed.body.order.id}`, { method: 'DELETE' })).resolves.toMatchObject({ status: 403 });
  await expect(call(`/trading/protective-orders/${armed.body.order.id}`, { method: 'DELETE', headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200, body: { cancelled: true } });
});
```

Client:
```ts
it('posts and lists protective orders', async () => {
  const { api, calls } = apiWith({ order: { id: 'p1' }, orders: [{ id: 'p1' }] });
  await expect(api.addProtectiveOrder({ runId: 'r1', instrumentId: 'BTC/USDT', side: 'sell', qty: 1, triggerPrice: 120, direction: 'above' })).resolves.toMatchObject({ id: 'p1' });
  expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({ side: 'sell', direction: 'above' });
  await expect(api.listProtectiveOrders('r1')).resolves.toHaveLength(1);
});
```

Add the rejection cases (live/human/flat/limit-only) at route level; the runtime tests own the detailed codes.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/routes.spec.ts tests/client/trading-api.spec.ts`
Expected: FAIL — endpoints/methods missing.

- [ ] **Step 3: Implement routes and client methods**

- Add route handlers near the order routes; parse body shape exactly, use `runtime.status(runId)` for operator, call runtime.
- Add `statusOf` 400 for `protective-*` validation codes; 404 `protective-not-found`.
- Add client types and methods:
  - `POST /protective-orders`, `GET /protective-orders?runId=...`, `DELETE /protective-orders/:id`.
  - Shape validation: id/runId/status/direction/qty/triggerPrice; throw `保护单响应形状不符。` on bad shape.
- Handlers must not accept a `direction` other than above/below or `side` other than sell.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/routes.spec.ts tests/client/trading-api.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/routes.ts packages/dsh-invest/src/client/trading-api.ts \
  packages/dsh-invest/tests/host/trading/routes.spec.ts packages/dsh-invest/tests/client/trading-api.spec.ts
git commit -m "feat(trading): expose protective orders over the trading API"
```

---

### Task 5: Arm TP/SL from the Vela Panel

**Files:**
- Modify: `packages/dsh-invest/src/client/chart/order-panel.ts`
- Modify: `packages/dsh-invest/src/client/styles.ts`
- Test: `packages/dsh-invest/tests/client/chart/order-panel.spec.ts`

**Interfaces:**
- Consumes: `TradingApi.addProtectiveOrder/listProtectiveOrders/cancelProtectiveOrder`; `positions`; `accountOf`; `ensureRun`; `lastPrice`.
- Produces panel test ids:
  - `order-panel-tpsl` (the row button)
  - `order-panel-tpsl-panel`
  - `order-panel-take-profit`
  - `order-panel-stop-loss`
  - `order-panel-arm-protection`
  Row behavior:
  - Enabled only when the current instrument has `qty > 0`, the account is non-live, the executor advertises `market`, and `lastPrice` is finite positive. Otherwise show a title explaining the reason.
  - Expanding shows two inputs; at least one is required. Take profit must be `> lastPrice`; stop loss must be `< lastPrice`.
  - Arm uses the full position qty for each entered leg; both legs share `ocoGroup = 'oco_<run.id>_<timestamp>'`.
  - Call `ensureRun()`; if the resolved run is live or `human-approval`, show the host's reason instead of arming.
  - If the second leg fails, cancel the first leg before surfacing the error.
  - On success show `保护单已挂。` / `Protection armed.` and close the panel.

- [ ] **Step 1: Write the failing panel tests**

Extend `fakeApi` with:
```ts
async addProtectiveOrder(input) { calls.push(`protective:${input.direction}:${input.qty}`); return { id: `p${calls.length}`, ...input, status: 'armed' }; }
async listProtectiveOrders() { return []; }
async cancelProtectiveOrder() { return true; }
```

Tests:
```ts
it('arms TP and SL for a paper position', async () => {
  // account paper, position qty 0.5, chart bar 100
  // open tpsl panel, fill 120/80, click arm
  // expect two captured inputs with ocoGroup equal, directions above/below, qty 0.5
  expect(body.textContent).toContain('保护单已挂');
});

it('disables TP/SL without a position and for live/limit-only accounts', async () => {
  // three mounts: no positions; live account; executor orderTypes ['limit']
  // expect order-panel-tpsl disabled and title mentions the reason
});

it('rejects TP below last and SL above last', async () => {
  // fill 90/110 against last 100, click arm; expect error text, no API call
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/order-panel.spec.ts`
Expected: FAIL — the TP/SL row is still a disabled div.

- [ ] **Step 3: Implement the panel and styles**

- Replace `tpSlRow`'s `div` with a `button`; keep `data-testid="order-panel-tpsl"`; set `aria-expanded`.
- Add `tpSlPanel` with two labeled inputs and an arm button; append after `tpSlRow` in the scroll.
- Add state: `tpSlOpen`, `tpSlBusy`, `takeProfit`, `stopLoss`.
- `positionOfInstrument()` helper; use it for enablement and qty.
- `armProtection()`:
  - Validate at least one price and last price; validate above/below.
  - `const run = await ensureRun();`
  - `if (run.executionMode === 'live' || run.riskMode === 'human-approval')` show error; return.
  - `const group = 'oco_' + run.id + '_' + Date.now().toString(36)`.
  - Add take-profit (if present) then stop-loss; on second failure cancel the first if created.
  - Set notice; reset busy; paint.
- Add CSS classes for the panel/inputs/action; reuse the existing option row/pill styles.
- The row title should say:
  - no position: `先有持仓才能挂保护单。` / `Open a position first.`
  - live: `实盘暂不支持保护单。` / `Live accounts do not support protection yet.`
  - limit-only executor: `当前执行器不支持市价保护单。`
  - no last price: `等待最新价后可用。`
- Keep the existing `订单选项` row unchanged.

- [ ] **Step 4: Run the panel tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/order-panel.spec.ts`
Expected: PASS.

- [ ] **Step 5: Build**

Run: `pnpm --filter dsh-invest run build`
Expected: exit 0 (class coverage/theme tokens).

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/src/client/chart/order-panel.ts packages/dsh-invest/src/client/styles.ts packages/dsh-invest/tests/client/chart/order-panel.spec.ts
git commit -m "feat(trading): arm protective orders from the Vela panel"
```

---

### Task 6: End-to-End and Full Verification

**Files:**
- Create: `e2e/trading/08-protective-orders.spec.ts`
- Test: the new story, plus the existing 05/07 stories.

**Interfaces:**
- Consumes: panel test ids from Task 5; existing paper account/position helpers (`createPaperAccount`, `placePaperOrder` or the panel's limit flow).
- Produces: one browser story proving the TP/SL row arms two OCO orders against a real paper position.

- [ ] **Step 1: Write the e2e story**

```ts
test('paper 持仓可以从 Vela 面板挂止盈止损', async ({ page }, testInfo) => {
  await openChart(page);
  // open Vela order panel, create paper account, buy 0.001 BTC at a known limit (use the panel or placePaperOrder helper)
  // refresh panel, confirm the summary position is 0.001
  const tpsl = panel.getByTestId('order-panel-tpsl');
  await expect(tpsl).toBeEnabled({ timeout: 20_000 });
  await tpsl.click();
  await panel.getByTestId('order-panel-take-profit').fill('120');
  await panel.getByTestId('order-panel-stop-loss').fill('80');
  await panel.getByTestId('order-panel-arm-protection').click();
  await expect(panel.getByTestId('order-panel-status')).toContainText(/保护单已挂|Protection armed/, { timeout: 20_000 });
  await page.screenshot({ path: testInfo.outputPath('order-panel-protection.png'), fullPage: true });
});
```

Use the actual known last price from the chart; if the chart is around 80k, use TP/SL relative to it (e.g. last + 5% / last - 5%) rather than hard-coded 120/80. Do not fabricate a last price in the test.

- [ ] **Step 2: Run the story**

Run: `DSH_E2E_PATH=e2e/trading/08-protective-orders.spec.ts node scripts/e2e.mjs`
Expected: PASS and write `order-panel-protection.png`.

- [ ] **Step 3: Inspect the screenshot**

Confirm the TP/SL row is enabled, the panel shows both prices, and the status says armed. If the row is disabled, inspect the eligibility reason rather than weakening the assertion.

- [ ] **Step 4: Run the full gate**

Run: `pnpm --filter dsh-invest run check:all`
Expected: exit 0 (build, typecheck, all tests, verify, verify:plugin, coverage).

- [ ] **Step 5: Run the existing trading stories**

Run: `DSH_E2E_PATH=e2e/trading/05-vela-order-panel.spec.ts,e2e/trading/07-paper-market-order.spec.ts,e2e/trading/08-protective-orders.spec.ts node scripts/e2e.mjs`
Expected: all pass. If the shared suite flakes at startup, rerun each story alone and record which one flaked; do not change product behavior to mask it.

- [ ] **Step 6: Commit**

```bash
git add e2e/trading/08-protective-orders.spec.ts
git commit -m "test(trading): cover arming protective orders end to end"
```

---

## Follow-up Plans (not this plan)

- **Bracket entry orders:** TP/SL attached to a new entry atomically, with cancel-on-reject and fill reconciliation. This slice protects an existing position instead.
- **Stop-limit / trailing:** more trigger and execution types; not needed for the first protective slice.
- **Live protection:** D-25 keeps live limit-only; if that changes, the protective market order needs a trusted mark/slippage model and a pre-approved execution path.
- **Perp/leverage/funding/liquidation:** separate executor and risk model.
