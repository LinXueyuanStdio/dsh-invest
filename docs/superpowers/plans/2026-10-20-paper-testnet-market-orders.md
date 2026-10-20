# Paper/Testnet Market Orders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make market orders a real order type for paper and Binance testnet accounts, expose executor order-type capabilities to the client, and let the Vela order panel enable market only when the selected account/executor supports it; live accounts stay limit-only per D-25.

**Architecture:** `OrderIntent` becomes a discriminated union (`limit` with `limitPrice`, `market` with `referencePrice`). Executors advertise `orderTypes`, the host gate rejects live market orders and unsupported executors, and the panel reads `/trading/executors` instead of hardcoding disabled tabs. This plan is one slice: market orders for paper/testnet. Stop/take-profit orders and perp/leverage are deliberately out of scope and need separate plans.

**Tech Stack:** TypeScript ES2022, Cordis host plugin, Vitest + jsdom, Playwright, existing Vela side panel and scoped CSS. No new dependencies.

**Spec:** `docs/mvp2/index.html` D-25 (live is limit-only; market is paper/testnet) and its executor/market architecture; `docs/trading/place-order-panel.png` and `docs/trading/place-order-panel2.png` for the panel surface. There is no separate prose spec for this slice; the design decisions below are the spec.

## Global Constraints

- **Live remains limit-only.** A market order for `run.executionMode === 'live'` must fail with `market-not-allowed-live` at the order gate, even if it bypasses the panel via HTTP or `invest_action`.
- **Paper/testnet only.** Market orders are enabled for account modes `paper` and `testnet`; no leverage, margin, funding, or perp fields are introduced.
- **Capabilities, not hardcoded UI.** The panel enables `市价` only when the selected executor advertises `market` and the account is not live. Missing capability data fails closed to limit.
- **Backward compatibility.** Requests without `type` stay limit orders; persisted approval entries without `type` stay limit orders; executors without `orderTypes` expose `['limit']`; existing `limitPrice` callers keep compiling.
- **One price helper.** Reads of the execution/risk price go through `orderPrice(intent)`; do not add a second `limitPrice ?? referencePrice` expression.
- **Client-supplied market reference is paper/testnet only.** The panel sends its last chart price as `referencePrice`; live market is rejected, so this value never reaches a live exchange. Do not describe it as a trusted mark.
- **No new npm dependency and no `@deepseek-ai/*` peer dependency.**
- **All UI copy is Chinese + English**; use the panel's local `text(zh, en)` helper, not the global i18n dictionaries, because this panel already carries its own bilingual strings.
- **CSS discipline:** every top-level selector starts with `.dsh-invest-*`; reuse the existing Vela `--vela-*` theme variables; no viewport media queries.
- **Coverage ratchet:** 100% statements/lines and branches ≥95% under `pnpm --filter dsh-invest run check:all`.
- **Do not revert unrelated working-tree changes** from other agents (watchlist docs, `scripts/e2e.mjs`, workspace-template, strategy/trading-workspace files).
- **Host changes require restarting `dsh`; client changes require a page refresh.** The e2e runner starts its own host.

## Review Focus

These are the input classes the slice implies beyond the happy path. Each one gets a test in the task that owns the code.

- A market request with missing or zero `referencePrice`: parser must reject it; the HTTP route and action must return a 400/`ok:false`, never fill at 0.
- A live market request sent directly over HTTP or through `invest_action` (not through the panel): gate must return `market-not-allowed-live`; the panel's disabled tab is not the enforcement.
- An executor that advertises only `limit` (custom plugin or old host): gate returns `market-not-supported`; panel disables `市价` and falls back to limit.
- A market notional just over `maxOrderNotional` / `maxPositionNotional`: risk and Binance min-notional checks use `referencePrice`, not a missing `limitPrice`.
- A Binance market response that is not `FILLED` or only partially filled: the executor must not leave a resting order behind and must report the filled quantity/price it actually received.

---

### Task 1: Model Limit and Market Intents

**Files:**
- Modify: `packages/dsh-invest/src/shared/trading/types.ts`
- Modify: `packages/dsh-invest/src/shared/trading/schema.ts`
- Modify: `packages/dsh-invest/src/host/trading/risk.ts`
- Modify: `packages/dsh-invest/src/host/trading/paper.ts`
- Modify: `packages/dsh-invest/src/host/trading/binance.ts` (temporary market rejection; Task 3 replaces it)
- Modify: `packages/dsh-invest/src/host/trading/routes.ts` (price reads only; the market route lands in Task 4)
- Test: `packages/dsh-invest/tests/shared/trading.spec.ts`
- Test: `packages/dsh-invest/tests/host/trading/paper.spec.ts`
- Test: `packages/dsh-invest/tests/host/trading/risk.spec.ts`
- Test: `packages/dsh-invest/tests/host/trading/binance.spec.ts`

**Interfaces:**
- Consumes: existing `Parsed<T>`, `parseOrderIntent`, `RiskInput`, `PaperExecutor`, `TradingExecutor`.
- Produces:
  ```ts
  export type OrderType = 'limit' | 'market';

  export interface OrderIntentBase {
    readonly clientOrderId: string;
    readonly runId: string;
    readonly accountId: string;
    readonly instrumentId: string;
    readonly side: 'buy' | 'sell';
    readonly qty: number;
    readonly basis: string;
    readonly reduceOnly?: boolean;
  }

  export type OrderIntent = OrderIntentBase & (
    | { readonly type: 'limit'; readonly limitPrice: number }
    | { readonly type: 'market'; readonly referencePrice: number }
  );

  export function orderPrice(intent: OrderIntent): number;
  ```
  `orderPrice` returns `limitPrice` for limit and `referencePrice` for market.
  `parseOrderIntent` accepts `type: 'market'` with a positive `referencePrice`, accepts omitted `type` as `'limit'`, and keeps all existing limit validation.

- [ ] **Step 1: Write the failing parser and helper tests**

Add to `tests/shared/trading.spec.ts` (and replace the existing assertion that `type: 'market'` is invalid):

```ts
const base = {
  clientOrderId: 'c1', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
  side: 'buy' as const, qty: 0.01, basis: 'sig',
};

it('parses a market intent with a reference price', () => {
  const parsed = parseOrderIntent({ ...base, type: 'market', referencePrice: 60000 });
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) return;
  expect(parsed.value).toMatchObject({ type: 'market', referencePrice: 60000 });
  expect(orderPrice(parsed.value)).toBe(60000);
});

it('rejects a market intent without a positive reference price', () => {
  for (const referencePrice of [undefined, 0, -1]) {
    const parsed = parseOrderIntent({ ...base, type: 'market', referencePrice });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.message).toContain('referencePrice');
  }
});

it('treats an omitted type as a limit order', () => {
  const parsed = parseOrderIntent({ ...base, limitPrice: 60000 });
  expect(parsed.ok).toBe(true);
  if (parsed.ok) expect(orderPrice(parsed.value)).toBe(60000);
});
```

- [ ] **Step 2: Run the parser tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/trading.spec.ts`
Expected: FAIL — `orderPrice` is not exported and `type: 'market'` is rejected.

- [ ] **Step 3: Implement the union, parser, and price migration**

In `shared/trading/types.ts`, replace the `OrderType`/`OrderIntent` declarations with the union above and add:

```ts
export function orderPrice(intent: OrderIntent): number {
  return intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
}
```

In `shared/trading/schema.ts`, parse `type` as `undefined -> 'limit'`, `'limit' -> 'limit'`, `'market' -> 'market'`, anything else invalid. For market require `referencePrice` to be a positive finite number; for limit require `limitPrice` as today. Return the corresponding union member.

Replace every source read of `intent.limitPrice` used as the execution/risk price with `orderPrice(intent)`:

- `host/trading/risk.ts`: `const notional = intent.qty * orderPrice(intent);`
- `host/trading/paper.ts`: use `const price = orderPrice(intent);` for notional, fill price, average price, and cash movement.
- `host/trading/binance.ts`: keep the limit path using `orderPrice(intent)` for both the request price and the quote fallback; before formatting, add `if (intent.type === 'market') throw new Error('binance-market-not-implemented');` so Task 1 cannot accidentally send a market order as LIMIT. Task 3 replaces this guard with the real branch.
- `host/trading/routes.ts`: use `orderPrice(parsed.value)` in the approval summary **and** in the approval order's `limitPrice` field (the route still constructs `type: 'limit'` in this task, so this is the limit price). Task 4 splits the approval shape.

Do not change `ApprovalOrder` yet; market orders are not accepted by the HTTP route in this task.

- [ ] **Step 4: Add paper and risk market tests**

Add to `tests/host/trading/paper.spec.ts`:

```ts
it('fills a market order at the reference price', async () => {
  const paper = createPaperExecutor({ now: () => 1000 });
  const market: OrderIntent = {
    clientOrderId: 'c-market', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
    side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000, basis: 'sig',
  };
  const fill = await paper.place(market, account());
  expect(fill).toMatchObject({ qty: 0.01, price: 60000, notional: 600 });
});
```

Add to `tests/host/trading/risk.spec.ts`:

```ts
it('uses referencePrice for a market notional', async () => {
  const base = input({ limits: { maxOrderNotional: 100 } });
  const market: RiskInput = {
    ...base,
    intent: {
      clientOrderId: 'c-market', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
      side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000, basis: 'sig',
    },
  };
  const verdict = await evaluateRisk({ policies: [createCoreLimitsPolicy()], input: market });
  expect(verdict).toMatchObject({ decision: 'deny', code: 'max-order-notional' });
});
```

Add to `tests/host/trading/binance.spec.ts`:

```ts
it('rejects market until the executor branch lands', async () => {
  const executor = createBinanceExecutor({
    env: { BINANCE_TESTNET_API_KEY: 'key', BINANCE_TESTNET_API_SECRET: 'secret' },
    fetch: async () => reply({}),
  });
  await expect(executor.place({
    clientOrderId: 'c-market', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
    side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000, basis: 'sig',
  }, account('testnet'))).rejects.toThrow('binance-market-not-implemented');
});
```

- [ ] **Step 5: Run all Task 1 tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/trading.spec.ts tests/host/trading/paper.spec.ts tests/host/trading/risk.spec.ts tests/host/trading/binance.spec.ts`
Expected: PASS.

- [ ] **Step 6: Run the source typecheck**

Run: `pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json`
Expected: exit 0. If another file still reads `intent.limitPrice`, change that read to `orderPrice(intent)` or narrow with `intent.type === 'limit'`.

- [ ] **Step 7: Commit**

```bash
git add packages/dsh-invest/src/shared/trading/types.ts packages/dsh-invest/src/shared/trading/schema.ts \
  packages/dsh-invest/src/host/trading/risk.ts packages/dsh-invest/src/host/trading/paper.ts \
  packages/dsh-invest/src/host/trading/binance.ts packages/dsh-invest/src/host/trading/routes.ts \
  packages/dsh-invest/tests/shared/trading.spec.ts packages/dsh-invest/tests/host/trading/paper.spec.ts \
  packages/dsh-invest/tests/host/trading/risk.spec.ts packages/dsh-invest/tests/host/trading/binance.spec.ts
git commit -m "feat(trading): model limit and market intents"
```

---

### Task 2: Advertise Executor Order Types

**Files:**
- Modify: `packages/dsh-invest/src/host/trading/executors.ts`
- Modify: `packages/dsh-invest/src/host/trading/runtime.ts`
- Modify: `packages/dsh-invest/src/host/trading/routes.ts`
- Modify: `packages/dsh-invest/src/client/trading-api.ts`
- Test: `packages/dsh-invest/tests/host/trading/routes.spec.ts`
- Test: `packages/dsh-invest/tests/client/trading-api.spec.ts`

**Interfaces:**
- Consumes: `OrderType` from Task 1.
- Produces:
  ```ts
  export interface TradingExecutor {
    readonly id: string;
    readonly modes: readonly ExecutionMode[];
    readonly orderTypes?: readonly OrderType[];
    // existing methods unchanged
  }

  export interface ExecutorInfo {
    readonly id: string;
    readonly modes: readonly ExecutionMode[];
    readonly orderTypes?: readonly OrderType[];
    readonly credentialFields?: readonly CredentialField[];
  }
  ```
  `GET /trading/executors` returns `{ executors: [{ id, modes, orderTypes, ... }] }`, defaulting `orderTypes` to `['limit']`. `TradingApi.listExecutors()` continues to return the same array, now with `orderTypes` when present.

- [ ] **Step 1: Write the failing capability tests**

Update the existing route expectation in `tests/host/trading/routes.spec.ts`:

```ts
await expect(call('/trading/executors')).resolves.toMatchObject({
  status: 200,
  body: { executors: [{ id: 'paper', modes: ['paper'], orderTypes: ['limit', 'market'] }] },
});
```

Update `tests/client/trading-api.spec.ts`:

```ts
const executors = apiWith({ executors: [
  { id: 'paper', modes: ['paper'], orderTypes: ['limit', 'market'] },
  { id: 'sim', modes: ['testnet', 'live'], orderTypes: ['limit'] },
] });
await expect(executors.api.listExecutors()).resolves.toEqual([
  { id: 'paper', modes: ['paper'], orderTypes: ['limit', 'market'] },
  { id: 'sim', modes: ['testnet', 'live'], orderTypes: ['limit'] },
]);
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/routes.spec.ts tests/client/trading-api.spec.ts`
Expected: FAIL — the route response has no `orderTypes`.

- [ ] **Step 3: Implement the capability field**

- Add `orderTypes?: readonly OrderType[]` to `TradingExecutor` in `host/trading/executors.ts`.
- In `runtime.ts`, the built-in paper registration adds `orderTypes: ['limit', 'market']`; do not add market to the Binance registration yet (Task 3).
- In `routes.ts` `/executors`, include `orderTypes: executor.orderTypes ?? ['limit']`.
- In `client/trading-api.ts`, add `orderTypes?: readonly OrderType[]` to `ExecutorInfo`; import `OrderType` from the shared trading barrel. The existing `listExecutors` shape filter can stay; it already passes through unknown fields.
- Do not change the panel yet.

- [ ] **Step 4: Run the capability tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/routes.spec.ts tests/client/trading-api.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/executors.ts packages/dsh-invest/src/host/trading/runtime.ts \
  packages/dsh-invest/src/host/trading/routes.ts packages/dsh-invest/src/client/trading-api.ts \
  packages/dsh-invest/tests/host/trading/routes.spec.ts packages/dsh-invest/tests/client/trading-api.spec.ts
git commit -m "feat(trading): advertise executor order types"
```

---

### Task 3: Submit Binance Testnet Market Orders

**Files:**
- Modify: `packages/dsh-invest/src/host/trading/binance.ts`
- Test: `packages/dsh-invest/tests/host/trading/binance.spec.ts`

**Interfaces:**
- Consumes: `OrderIntent` market union and `orderPrice`; existing `createBinanceExecutor`, request mock, `account(mode)`.
- Produces: `createBinanceExecutor()` advertises `orderTypes: ['limit', 'market']`; `place` sends `type: 'MARKET'`, `quantity`, no `price`/`timeInForce`, and uses `referencePrice` for min-notional checks and the quote fallback.

- [ ] **Step 1: Write the failing Binance market test**

```ts
it('sends a MARKET order and reads the exchange fill', async () => {
  const calls: Array<{ url: string; init?: { method?: string } }> = [];
  const executor = createBinanceExecutor({
    env: { BINANCE_TESTNET_API_KEY: 'key', BINANCE_TESTNET_API_SECRET: 'secret' },
    fetch: async (url, init) => {
      calls.push({ url, init });
      return reply({
        orderId: 9, status: 'FILLED', executedQty: '0.01', cummulativeQuoteQty: '600.5',
        fills: [{ price: '60050', qty: '0.01', commission: '0.06', commissionAsset: 'USDT' }],
      });
    },
    now: () => 1000,
  });
  const fill = await executor.place({
    clientOrderId: 'c-market', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
    side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000, basis: 'sig',
  }, account('testnet'));
  const post = calls.find((entry) => entry.init?.method === 'POST')!;
  const query = new URL(post.url).searchParams;
  expect(query.get('type')).toBe('MARKET');
  expect(query.get('quantity')).toBe('0.01');
  expect(query.has('price')).toBe(false);
  expect(query.has('timeInForce')).toBe(false);
  expect(fill).toMatchObject({ qty: 0.01, price: 60050, notional: 600.5 });
});
```

Add the Review Focus case:

```ts
it('does not leave a resting order when a market response is not FILLED', async () => {
  const calls: Array<{ url: string; init?: { method?: string } }> = [];
  const executor = createBinanceExecutor({
    env: { BINANCE_TESTNET_API_KEY: 'key', BINANCE_TESTNET_API_SECRET: 'secret' },
    fetch: async (url, init) => {
      calls.push({ url, init });
      return reply({ status: 'PARTIALLY_FILLED', executedQty: '0', cummulativeQuoteQty: '0' });
    },
    now: () => 1000,
  });
  await expect(executor.place({
    clientOrderId: 'c-market', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
    side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000, basis: 'sig',
  }, account('testnet'))).rejects.toThrow('binance-order-not-filled');
  expect(calls.some((entry) => entry.init?.method === 'DELETE')).toBe(true);
});
```

- [ ] **Step 2: Run the Binance tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/binance.spec.ts`
Expected: FAIL — the market request is still rejected by the temporary guard.

- [ ] **Step 3: Implement the market branch**

In `binance.ts`:
- Remove the temporary `binance-market-not-implemented` guard.
- Use `const referencePrice = orderPrice(intent);` for min-notional and quote fallback.
- Build the order body conditionally:
  - limit: `{ symbol, side, type: 'LIMIT', timeInForce: 'GTC', quantity, price: formatStep(intent.limitPrice, tickSize), newClientOrderId, newOrderRespType: 'FULL' }`
  - market: `{ symbol, side, type: 'MARKET', quantity, newClientOrderId, newOrderRespType: 'FULL' }`
- Keep the existing “not FILLED -> cancel remaining -> reject if qty <= 0” path for both; market executions normally return `FILLED`.
- Add `orderTypes: ['limit', 'market']` to the executor object.

- [ ] **Step 4: Run the Binance tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/binance.spec.ts`
Expected: PASS, including the limit tests unchanged.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/binance.ts packages/dsh-invest/tests/host/trading/binance.spec.ts
git commit -m "feat(trading): submit Binance testnet market orders"
```

---

### Task 4: Admit Market Orders in the Gate, Routes, Actions, and Approvals

**Files:**
- Modify: `packages/dsh-invest/src/host/trading/order-gate.ts`
- Modify: `packages/dsh-invest/src/host/trading/runtime.ts`
- Modify: `packages/dsh-invest/src/host/trading/routes.ts`
- Modify: `packages/dsh-invest/src/host/trading/actions.ts`
- Modify: `packages/dsh-invest/src/host/trading/approval-queue.ts`
- Modify: `packages/dsh-invest/src/host/trading/approval.ts`
- Test: `packages/dsh-invest/tests/host/trading/order-gate.spec.ts`
- Test: `packages/dsh-invest/tests/host/trading/routes.spec.ts`
- Test: `packages/dsh-invest/tests/host/trading/actions.spec.ts`
- Test: `packages/dsh-invest/tests/host/trading/approval-queue.spec.ts` (only if the approval shape test needs the new optional fields)

**Interfaces:**
- Consumes: `OrderIntent` market union; `TradingExecutor.orderTypes`; `run.executionMode`.
- Produces:
  ```ts
  export interface OrderExecutor {
    place(intent: OrderIntent, account: TradingAccount): Promise<unknown>;
    readonly orderTypes?: readonly OrderType[];
  }

  export interface ApprovalOrderBase {
    readonly runId: string;
    readonly instrumentId: string;
    readonly side: 'buy' | 'sell';
    readonly qty: number;
    readonly clientOrderId?: string;
    readonly basis?: string;
  }

  export type ApprovalOrder = ApprovalOrderBase & (
    | { readonly type?: 'limit'; readonly limitPrice: number; readonly referencePrice?: number }
    | { readonly type: 'market'; readonly referencePrice: number; readonly limitPrice?: number }
  );
  ```
  Gate failure codes: `market-not-allowed-live`, `market-not-supported`. Both map to HTTP 400.
  `trade.place` accepts optional `type` (`limit` default), optional `limitPrice`, optional `referencePrice`; it constructs the corresponding union.

- [ ] **Step 1: Write the failing gate tests**

In `tests/host/trading/order-gate.spec.ts`, add a market-capable executor and a limit-only executor:

```ts
function gateWith(executor: { place: () => Promise<unknown>; orderTypes?: readonly string[] }): ReturnType<typeof createOrderGate> {
  return createOrderGate({
    policies: [createCoreLimitsPolicy()],
    executor: executor as never,
    journal,
    now: () => 1000,
  });
}

function marketIntent(): OrderIntent {
  return {
    clientOrderId: 'c-market', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
    side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000, basis: 'sig',
  };
}

it('rejects a live market order even when the executor supports market', async () => {
  const liveRun: TradingRun = { ...run(), executionMode: 'live' };
  const result = await gateWith({ orderTypes: ['limit', 'market'], place: async () => ({}) }).place({
    account: account(), run: liveRun, intent: marketIntent(), approval: 'allowed-once',
  });
  expect(result).toMatchObject({ ok: false, code: 'market-not-allowed-live' });
});

it('rejects market when the executor advertises only limit', async () => {
  const result = await gateWith({ orderTypes: ['limit'], place: async () => ({}) }).place({
    account: account(), run: run(), intent: marketIntent(), approval: 'allowed-once',
  });
  expect(result).toMatchObject({ ok: false, code: 'market-not-supported' });
});
```

- [ ] **Step 2: Write the failing route/action tests**

In `routes.spec.ts`:
```ts
it('accepts a market order for a paper run and rejects it for a live run', async () => {
  // Reuse the running paper `runId` fixture already created and started in this spec.
  const paper = await call('/trading/orders', {
    method: 'POST',
    body: { runId, instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000 },
    headers: { 'x-dsh-invest-session': 's1' },
  });
  expect(paper).toMatchObject({ status: 200, body: { ok: true } });

  const liveRuntime = {
    status: () => ({ id: 'r-live', accountId: 'a1', sessionId: '', riskMode: 'autonomous', executionMode: 'live' }),
    placeOrder: async () => ({ ok: false, code: 'market-not-allowed-live', message: 'live accounts only accept limit orders' }),
  } as unknown as TradingRuntime;
  const live = await call('/trading/orders', {
    method: 'POST',
    runtime: liveRuntime,
    body: { runId: 'r-live', instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000 },
  });
  expect(live).toMatchObject({ status: 400, body: { code: 'market-not-allowed-live' } });

  const missing = await call('/trading/orders', {
    method: 'POST',
    body: { runId, instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 0.01 },
    headers: { 'x-dsh-invest-session': 's1' },
  });
  expect(missing).toMatchObject({ status: 400, body: { code: 'bad-args' } });
});
```

In `actions.spec.ts`:
```ts
const market = await broker.dispatch('trade.place', {
  runId: run.id, instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000,
}, { sessionId: 's1' });
expect(market).toMatchObject({ ok: true, result: { ok: true } });
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/order-gate.spec.ts tests/host/trading/routes.spec.ts tests/host/trading/actions.spec.ts`
Expected: FAIL — market is rejected by the parser/route/gate.

- [ ] **Step 4: Implement the gate guard**

In `order-gate.ts`:
```ts
if (input.intent.type === 'market') {
  if (input.run.executionMode === 'live') {
    return failure('market-not-allowed-live', 'live accounts only accept limit orders');
  }
  if (!(deps.executor.orderTypes ?? ['limit']).includes('market')) {
    return failure('market-not-supported', 'executor does not advertise market orders');
  }
}
```
Place it after the run-status/bad-args/unknown checks and before risk evaluation. In `runtime.ts`, include `orderTypes: executor.orderTypes ?? ['limit']` in `boundExecutor`.

- [ ] **Step 5: Implement route, action, and approval shapes**

- `routes.ts`: derive `type` from `raw.type === 'market' ? 'market' : 'limit'`; pass `referencePrice: raw.referencePrice`; approval summary uses `market ~${referencePrice}` or `@ ${limitPrice}`. For a **limit** approval order keep the existing shape (`limitPrice` only, no `type`) so old payloads/tests remain byte-compatible; for **market** include `type: 'market'` and `referencePrice`. Add `market-not-allowed-live` and `market-not-supported` to `statusOf` → 400.
- `actions.ts`: remove `limitPrice` from `required`; add `type` enum and `referencePrice`; validate `type === 'limit'` requires `limitPrice > 0`, `type === 'market'` requires `referencePrice > 0`; construct the union; change the title from “下一张限价单” to “下一张订单”; pass type/reference to the approval request.
- `approval-queue.ts`: replace `ApprovalOrder` with the union above. Keep `type` optional on the limit branch so old persisted approvals and existing tests without `type` remain valid.
- `approval.ts`: widen the request shape with `type?`, `referencePrice?`; the reason is `place ${side} ${qty} ${instrument} market` for market and `@ ${limitPrice}` for limit.

- [ ] **Step 6: Run the host tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/order-gate.spec.ts tests/host/trading/routes.spec.ts tests/host/trading/actions.spec.ts tests/host/trading/approval.spec.ts tests/host/trading/approval-queue.spec.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/dsh-invest/src/host/trading/order-gate.ts packages/dsh-invest/src/host/trading/runtime.ts \
  packages/dsh-invest/src/host/trading/routes.ts packages/dsh-invest/src/host/trading/actions.ts \
  packages/dsh-invest/src/host/trading/approval-queue.ts packages/dsh-invest/src/host/trading/approval.ts \
  packages/dsh-invest/tests/host/trading/order-gate.spec.ts packages/dsh-invest/tests/host/trading/routes.spec.ts \
  packages/dsh-invest/tests/host/trading/actions.spec.ts packages/dsh-invest/tests/host/trading/approval-queue.spec.ts
git commit -m "feat(trading): admit market orders for paper and testnet"
```

---

### Task 5: Enable Market in the Vela Order Panel

**Files:**
- Modify: `packages/dsh-invest/src/client/trading-api.ts`
- Modify: `packages/dsh-invest/src/client/chart/order-panel.ts`
- Modify: `packages/dsh-invest/src/client/styles.ts`
- Test: `packages/dsh-invest/tests/client/trading-api.spec.ts`
- Test: `packages/dsh-invest/tests/client/chart/order-panel.spec.ts`

**Interfaces:**
- Consumes: `ExecutorInfo.orderTypes`; `TradingApi.listExecutors()`; market union from Task 1.
- Produces:
  ```ts
  export interface PlaceOrderInputBase {
    readonly runId: string;
    readonly instrumentId: string;
    readonly side: 'buy' | 'sell';
    readonly qty: number;
    readonly basis?: string;
    readonly clientOrderId?: string;
    readonly approval?: 'allowed-once' | 'rejected' | 'unavailable';
    readonly approvalId?: string;
    readonly reduceOnly?: boolean;
  }

  export type PlaceOrderInput = PlaceOrderInputBase & (
    | { readonly type?: 'limit'; readonly limitPrice: number; readonly referencePrice?: number }
    | { readonly type: 'market'; readonly referencePrice: number; readonly limitPrice?: number }
  );
  ```
  Panel behavior:
  - `market` tab has `data-testid="order-panel-market"`; `limit` has `order-panel-limit`.
  - Market is enabled only when `account.mode !== 'live'`, the executor advertises `market`, and `lastPrice` is a finite positive number.
  - In market mode the price card is hidden; the effective price is `lastPrice`; submit sends `{ type: 'market', referencePrice: lastPrice }`.
  - If the selected account changes to live or the capability disappears, the panel falls back to limit.

- [ ] **Step 1: Write the failing client type/API test**

Add to `tests/client/trading-api.spec.ts`:

```ts
it('accepts a market order payload', async () => {
  const { api, calls } = apiWith({ ok: true });
  await api.placeOrder({ runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 1, referencePrice: 60000 });
  expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({ type: 'market', qty: 1, referencePrice: 60000 });
});
```

- [ ] **Step 2: Write the failing panel tests**

In `order-panel.spec.ts`, extend `fakeApi` with:
```ts
async listExecutors() {
  return [
    { id: 'paper', modes: ['paper'], orderTypes: ['limit', 'market'] },
    { id: 'binance', modes: ['testnet', 'live'], orderTypes: ['limit', 'market'] },
  ];
}
```

Add:
```ts
it('enables market for paper and submits a reference price', async () => {
  const captured: PlaceOrderInput[] = [];
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async (input) => { captured.push(input); return { ok: true }; },
  });
  const ctx = fakeContext();
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  ctx.emit('bar', { close: 60000 });
  await settle();
  const market = body.querySelector('[data-testid="order-panel-market"]') as HTMLButtonElement;
  expect(market.disabled).toBe(false);
  market.click();
  expect((body.querySelector('.dsh-invest-order-price-card') as HTMLElement).hidden).toBe(true);
  typeInto(body, 'order-panel-qty', '0.01');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(captured[0]).toMatchObject({ type: 'market', referencePrice: 60000, qty: 0.01 });
});

it('disables market for a live account', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'live', label: 'Live', executorId: 'binance', mode: 'live' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  const market = body.querySelector('[data-testid="order-panel-market"]') as HTMLButtonElement;
  expect(market.disabled).toBe(true);
  expect(market.title).toMatch(/实盘|live/i);
});

it('disables market when the executor advertises only limit', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    listExecutors: async () => [{ id: 'paper', modes: ['paper'], orderTypes: ['limit'] }],
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  expect((body.querySelector('[data-testid="order-panel-market"]') as HTMLButtonElement).disabled).toBe(true);
});
```

The test must emit a real bar on the chart source (use the test's `ctx.emit('bar', { close: 60000 })` or the equivalent existing helper).

- [ ] **Step 3: Run the tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/trading-api.spec.ts tests/client/chart/order-panel.spec.ts`
Expected: FAIL — `PlaceOrderInput` rejects `type: 'market'`; the market tab is disabled.

- [ ] **Step 4: Implement the client type and panel**

- `trading-api.ts`: replace `PlaceOrderInput` with the union above; add `type`/`referencePrice` to `PendingApproval.order`.
- `order-panel.ts`:
  - Add `orderType: 'limit' | 'market'` and `executors: readonly ExecutorInfo[]`.
  - In `load()`, after `readState`, call `api.listExecutors()` in a separate try/catch; on failure set `executors = []` (fail closed) but keep limit working.
  - Add `marketSupportedNow()` as above; add `effectivePrice()` returning `lastPrice` for market and `Number(price)` for limit.
  - Use `effectivePrice()` in `baseQtyOf`, `toggleAmountUnit`, `applyPercent`, `paintComputed`, and `submitOrder`.
  - Make `limitType` clickable; `marketType` clickable when supported; add test ids; set `data-active` from `orderType`; set titles for disabled reasons.
  - Hide `priceCard` in market mode; add `.dsh-invest-order-price-card[hidden] { display: none; }` to `styles.ts`.
  - Summary kind: `市价`/`Market` in market, `限价`/`Limit` in limit. Submit text: `${market ? '市价' : ''}${side} ${base}` / English equivalent.
  - Submit order union; market requires `lastPrice`, otherwise set an error and do not submit.
  - If the account changes and market is no longer supported, reset `orderType = 'limit'`.
- Keep all existing limit tests passing; add `type: 'limit'` to captured expectations if helpful, but `toMatchObject` does not require it.

- [ ] **Step 5: Run the client tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/trading-api.spec.ts tests/client/chart/order-panel.spec.ts`
Expected: PASS.

- [ ] **Step 6: Build and verify the client artifacts**

Run: `pnpm --filter dsh-invest run build`
Expected: exit 0, including the class-coverage and theme-token checks.

- [ ] **Step 7: Commit**

```bash
git add packages/dsh-invest/src/client/trading-api.ts packages/dsh-invest/src/client/chart/order-panel.ts \
  packages/dsh-invest/src/client/styles.ts packages/dsh-invest/tests/client/trading-api.spec.ts \
  packages/dsh-invest/tests/client/chart/order-panel.spec.ts
git commit -m "feat(trading): enable market orders in the Vela panel"
```

---

### Task 6: Cover a Paper Market Order End to End

**Files:**
- Create: `e2e/trading/07-paper-market-order.spec.ts`
- Reuse: `e2e/trading/helpers.ts` (`openChart`, `createPaperAccount`, `closeSettings`, `unique`)
- Test: the new spec itself; screenshots are written under the Playwright result directory.

**Interfaces:**
- Consumes: the panel test ids from Task 5 (`order-panel-market`, `order-panel-qty`, `order-panel-submit`, `order-panel-status`); the existing paper account creation flow.
- Produces: one executable user story proving a market order reaches the real paper journal, plus `order-panel-market.png`.

- [ ] **Step 1: Write the failing e2e story**

```ts
import { expect, test } from '@playwright/test';
import { closeSettings, createPaperAccount, openChart, unique } from './helpers.ts';

test('paper 账户通过 Vela 面板下市价单', async ({ page }, testInfo) => {
  await openChart(page);
  const toggle = page.locator('.vela-widget-panel-dsh-invest-orders');
  await expect(toggle).toBeVisible({ timeout: 20_000 });
  const panel = page.locator('.dsh-invest-order');
  if (!(await panel.isVisible().catch(() => false))) await toggle.click();
  await expect(panel).toBeVisible({ timeout: 20_000 });

  const accountId = await createPaperAccount(page, unique('E2E Market'));
  await closeSettings(page);
  if (!(await panel.isVisible().catch(() => false))) await toggle.click();
  await panel.getByTestId('order-panel-refresh').click();
  const accountSelect = panel.getByTestId('order-panel-account');
  if (await accountSelect.isVisible().catch(() => false)) await accountSelect.selectOption(accountId);

  const market = panel.getByTestId('order-panel-market');
  await expect(market).toBeEnabled({ timeout: 20_000 });
  await market.click();
  await expect(panel.getByTestId('order-panel-price')).toBeHidden();
  await panel.getByTestId('order-panel-qty').fill('0.01');
  await expect(panel.getByTestId('order-panel-submit')).toBeEnabled({ timeout: 15_000 });
  await panel.getByTestId('order-panel-submit').click();
  await expect(panel.getByTestId('order-panel-status')).toContainText(/订单已提交|Order submitted/, { timeout: 20_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: testInfo.outputPath('order-panel-market.png'), fullPage: true });
});
```

If the chart has not emitted a `bar` yet when the panel mounts, wait on the market tab's enabled state; do not fabricate a last price in the test.

- [ ] **Step 2: Run the story to verify it fails**

Run: `DSH_E2E_PATH=e2e/trading/07-paper-market-order.spec.ts node scripts/e2e.mjs`
Expected: FAIL — the market tab is disabled before Task 5 or the status is not `订单已提交`.

- [ ] **Step 3: Run the story after Task 5**

Run: `DSH_E2E_PATH=e2e/trading/07-paper-market-order.spec.ts node scripts/e2e.mjs`
Expected: PASS and write `order-panel-market.png`.

- [ ] **Step 4: Inspect the screenshot**

Open `order-panel-market.png` from the Playwright `results-*` directory and confirm: the `市价` tab is active, the price card is gone, the amount/qty is present, and the summary reads `市价`; if not, fix the panel rather than the assertion.

- [ ] **Step 5: Commit**

```bash
git add e2e/trading/07-paper-market-order.spec.ts
git commit -m "test(trading): cover a paper market order end to end"
```

---

### Task 7: Full Verification

**Files:** none (verification only).

- [ ] **Step 1: Run the core check**

Run: `pnpm --filter dsh-invest run check:all`
Expected: exit 0. If a different agent's in-progress test fails, record that exact file and rerun after it settles; do not edit their test.

- [ ] **Step 2: Run the market e2e story and the existing limit story**

Run: `DSH_E2E_PATH=e2e/trading/07-paper-market-order.spec.ts,e2e/trading/05-vela-order-panel.spec.ts node scripts/e2e.mjs`
Expected: both pass.

- [ ] **Step 3: Verify the hard failure paths manually**

Run the route tests with the market cases included:
`pnpm --filter dsh-invest exec vitest run tests/host/trading/routes.spec.ts tests/host/trading/order-gate.spec.ts tests/host/trading/actions.spec.ts`
Expected: PASS; confirm the captured bodies include `market-not-allowed-live` for live and `market-not-supported` for a limit-only executor.

- [ ] **Step 4: Report the evidence**

Record: the check command output, the two e2e names, the screenshot path, and the exact test count for the panel/API suites. Do not claim live market works; it is deliberately blocked.

---

## Follow-up Plans (not this plan)

- **Stop / take-profit orders:** conditional orders need trigger-price semantics, exchange order types, and approval/journal handling; do not reuse the signal-only `triggers.ts` as a stop engine.
- **Perp executor:** margin, leverage, position side, funding, liquidation, and separate `binance-perp`/Hyperliquid executors. The current `maxLeverage` field is not enough to make it real.
- **Live market:** requires a trusted mark/slippage model, a policy decision beyond D-25, and exchange-specific market-order handling; this plan keeps live limit-only.
