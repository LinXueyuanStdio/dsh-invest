# Executor Wiring and Existing Provider Integration Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire the new executor packages into the existing `packages/dsh-invest` plugin and the existing Binance/Longbridge provider execution facets, without a second provider protocol, without moving `packages/dsh-invest`, and without an executor-only integration package.

**Architecture:** Existing providers keep `ctx.invest.provideVenues(manifest)` and the `execution` facet. A host-side adapter maps `ExecutionFacet.create()/createIn()` → legacy `TradingExecutor` → the new `Executor` contract; the core plugin registers those adapters into `ExecutorRegistry` and adapts `ExecutorSessionHandle` → `ExecutorSessionSource` → the API routes. The workbench stays runtime-free: the new packages are libraries bundled into `dsh-invest`, not bundle rows.

**Tech Stack:** TypeScript 7, Cordis host plugin, existing `TradingExecutor`/`ExecutionFacet`, Vitest (host project) + one jsdom test for the surface.

**Spec:** `docs/invest/index.html` §13.0/§13.2/§13.3/§13.4, §07.4 (registries), §08.4 (own JSONL, not the agent format).

## Global Constraints

- `packages/dsh-invest` stays at `packages/dsh-invest`; no move, no rename, npm name `dsh-invest` unchanged.
- `ExecutionFacet` remains the **only** provider seam. `ctx.executorPlugins` is host-internal; providers never call it, never register a second action protocol.
- Providers may import `dsh-invest` exported contract types and `ctx.invest`; they may import `dsh-invest-executor/contract` only. They must not import the executor runtime/loop/session/projection/api/client packages.
- No `integrations/dsh-invest-executor-*` package. Binance Perp/Spot and Longbridge HK stay inside their existing provider packages; `provider-huatai` remains conditional and out of scope.
- `TradingExecutor` receives a `TradingAccount` and a legacy `OrderIntent`; the adapter is the only place those meet the new `ActionCall`. Never leak credentials into a receipt or an event.
- `testnet` is rejected until explicitly supported; an unknown market/kind never produces a ghost executor.
- The workbench has no runtime code and gains no executor rows; its patch ↔ dependencies bijection stays intact.
- New workspace packages are `devDependencies` of `dsh-invest` (esbuild bundles them into `lib/`), so the published manifest gains no external runtime dependency and `files` stays unchanged.
- Do not commit; run only your own tests (`pnpm --filter dsh-invest exec vitest run <path>`), never the full suite.

## Review Focus

- A provider that only implements `ExecutionFacet.create()` still produces a working executor through the adapter.
- A provider that returns no factory for a market must not produce a ghost executor; an unknown `marketType`/`kind` is skipped with a reason, not guessed.
- `TradingExecutor.place` throwing becomes an `unknown` receipt with a redacted message, never a host crash and never a leaked credential.
- `dsh-invest` must not import a provider package; registration remains service-based (`ctx.invest` / `executorSink`).
- `submit` still goes Compose → inbox → loop; the adapter never bypasses the inbox.
- The workbench must not add a second copy of `dsh-invest` or an executor row.

## File Structure

| File | Responsibility | Depends on | Public exports |
|---|---|---|---|
| `packages/dsh-invest/package.json` | add workspace `devDependencies` for the new packages (build-time only; esbuild inlines them) | — | — |
| `packages/dsh-invest/src/host/trading/executor-adapter.ts` | `TradingExecutor` → `Executor` contract: actions, args→`OrderIntent`, receipt mapping, redaction, close | `dsh-invest-executor` (types + `Executor` contract), `./executors.ts`, `../../shared/trading/index.ts` | `AdaptTradingExecutorInput`, `adaptTradingExecutor`, `redactMessage` |
| `packages/dsh-invest/src/host/trading/executor-host.ts` | legacy `ExecutorFactory[]` → new `ExecutorRegistry` with explicit kind rules; skip testnet/unknown | `dsh-invest-executor` (`ExecutorRegistry`), `./executor-adapter.ts`, `./executors.ts` | `ExecutionKindRule`, `ExecutorHostOptions`, `kindOfExecution`, `registerExecutionFactories` |
| `packages/dsh-invest/src/host/trading/executor-api-host.ts` | `ExecutorSessionHandle` → `ExecutorSessionSource`; route dispatch over the existing prefix handler | `dsh-invest-executor-session`, `dsh-invest-executor-api` | `executorSessionRecordOf`, `createExecutorSessionSource`, `ExecutorApiHostOptions`, `createExecutorRouteHandler` |
| `packages/dsh-invest/src/client/executor-session.tsx` | browser seam: inject the three stylesheets once, render `SessionShell` from props | `dsh-invest-executor-session-ui`, `-ticket`, `-action-ui` | `ExecutorSessionSurfaceProps`, `ExecutorSessionSurface` |
| `packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts` | Task 1 | | |
| `packages/dsh-invest/tests/host/trading/executor-host.spec.ts` | Task 2 | | |
| `packages/dsh-invest/tests/host/trading/executor-api-host.spec.ts` | Task 3 | | |
| `packages/dsh-invest/tests/client/executor-session-surface.spec.tsx` | Task 4 | | |
| `packages/dsh-invest/tests/build/executor-wiring.spec.ts` | Task 5 | | |

No file under `integrations/**` is modified by this plan. That is the point: the adapter is host-side.

---

### Task 1: Legacy `TradingExecutor` → `Executor` adapter

**Files:**
- Create: `packages/dsh-invest/src/host/trading/executor-adapter.ts`
- Modify: `packages/dsh-invest/package.json` (`devDependencies` += `dsh-invest-executor: workspace:*`, `dsh-invest-executor-api: workspace:*`, `dsh-invest-executor-session: workspace:*`, `dsh-invest-executor-session-format: workspace:*`, `dsh-invest-executor-session-persistence: workspace:*`, `dsh-invest-executor-session-projection: workspace:*`, `dsh-invest-executor-session-title: workspace:*`, `dsh-invest-executor-bridge: workspace:*`, `dsh-invest-executor-ticket: workspace:*`, `dsh-invest-executor-action-ui: workspace:*`, `dsh-invest-executor-session-ui: workspace:*`)
- Test: `packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts`

**Interfaces:**
- Consumes (types only): `Executor`, `ExecutorAccount`, `ExecutorReceipt`, `ActionCall`, `ActionDescriptor` from `dsh-invest-executor`; `TradingExecutor`, `TradingAccount`, `OrderIntent` from the local core.
- Produces:

```ts
import type { ActionCall, ActionDescriptor, Executor, ExecutorAccount, ExecutorReceipt } from 'dsh-invest-executor'
import type { OrderIntent, TradingAccount } from '../../shared/trading/index.ts'
import type { TradingExecutor } from './executors.ts'

export interface AdaptTradingExecutorInput {
  readonly executorId: string
  readonly executorSessionId: string
  readonly pluginId: string
  readonly kind: string
  readonly mode: 'paper' | 'live'
  readonly account: ExecutorAccount
  readonly tradingAccount: TradingAccount
  readonly trading: TradingExecutor
  /** 行情面 symbol → 交易面 instrumentId；缺省用 symbol 原样（provider 的映射由 host 注入）。 */
  readonly instrumentIdOf?: (symbol: string) => string
  readonly now?: () => number
  readonly onClose?: () => void
}
export function adaptTradingExecutor(input: AdaptTradingExecutorInput): Executor
export function redactMessage(message: string): string
```

Adapter contract:
- `actions()` is computed once and returns the same array every call. `order.place` always; `order.cancel` **only** when `typeof input.trading.cancel === 'function'` (`owner: 'executor'`, `riskClass: 'write'`). No `order.*` action is invented for a capability the executor lacks.
- `submit(call)` validates the target first: `call.target.kind === 'executor'`, `target.executorId === executorId`, `target.accountId === account.accountId`; otherwise `{ requestId: call.actionId, status: 'rejected', data: { code: 'foreign-target', message } }` — never a throw.
- `order.place` maps args → `OrderIntent`:
  - `instrument` (string, required) → `instrumentId` via `instrumentIdOf` (default identity);
  - `side` (`buy|sell`), `type` (`market|limit`), `qty` (positive decimal string), `price` (required and positive for limit), optional `stopPrice`, `reduceOnly`, `leverage`, `basis`, `clientOrderId`;
  - `clientOrderId` default `${executorSessionId}-${call.actionId}`; `executorSessionId` = the constructor value; `accountId` = `tradingAccount.id`; `basis` = `args.basis ?? call.rationale ?? 'executor session action'`;
  - market orders use `referencePrice: Number(args.referencePrice ?? args.price ?? 0)` and must not carry `limitPrice`;
  - an invalid arg shape returns `{ status: 'rejected', data: { code: 'bad-args', message } }` without calling `trading.place`.
- Receipt mapping: `RestingOrder` (`resting === true`) → `accepted`; any other non-null return → `filled`; `null`/`undefined` → `unknown`; a thrown error → `unknown` with `data: { code: 'venue-error', message: redactMessage(...) }`.
- `order.cancel` maps `{ clientOrderId }` → `trading.cancel(tradingAccount, clientOrderId)`; `true` → `accepted` + `data: { cancelled: true }`, `false` → `rejected`.
- `close()` is idempotent and calls `onClose` at most once.
- `mode` is `paper|live`; a `testnet` value (possible from an old factory) throws `unsupported-mode` at construction.

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it, vi } from 'vitest'
import { adaptTradingExecutor, redactMessage } from '../../../src/host/trading/executor-adapter.ts'
import type { ActionCall } from 'dsh-invest-executor'
import type { TradingAccount } from '../../../src/shared/trading/index.ts'
import type { TradingExecutor } from '../../../src/host/trading/executors.ts'

const account: TradingAccount = {
  id: 'acc-1', label: 'Paper', executorId: 'paper:binance:usdm', mode: 'paper',
  defaultRiskRuleId: 'full-access', createdAt: 0, updatedAt: 0,
}
const executorAccount = { accountId: 'acc-1', mode: 'paper' as const, venue: 'binance', accountRef: 'vault:binance-paper' }

function legacy(overrides: Partial<TradingExecutor> = {}): TradingExecutor {
  return {
    id: 'paper:binance:usdm',
    modes: ['paper'],
    place: async () => ({ orderId: 'o-1' }),
    ...overrides,
  } as TradingExecutor
}
function call(name: string, args: unknown, target = { kind: 'executor' as const, executorId: 'exec-binance-perp', accountId: 'acc-1' }): ActionCall {
  return { actionId: 'act-1', name, actor: 'human', admission: 'next-step', target, args }
}
function adapt(trading: TradingExecutor, mode: 'paper' | 'live' = 'paper') {
  return adaptTradingExecutor({
    executorId: 'exec-binance-perp', executorSessionId: 'es_1', pluginId: 'binance', kind: 'perp',
    mode, account: executorAccount, tradingAccount: account, trading, now: () => 1,
  })
}

it('synthesizes one stable catalog and only invents cancel when the executor supports it', () => {
  const bare = adapt(legacy())
  expect(bare.actions().map((a: { name: string }) => a.name)).toEqual(['order.place'])
  expect(bare.actions()).toBe(bare.actions())
  const withCancel = adapt(legacy({ cancel: async () => true }))
  expect(withCancel.actions().map((a) => a.name)).toEqual(['order.place', 'order.cancel'])
})

it('maps a limit place to OrderIntent and a resting return to accepted', async () => {
  const placed: Array<{ intent: unknown; account: unknown }> = []
  const executor = adapt(legacy({
    place: async (intent, tradingAccount) => {
      placed.push({ intent, account: tradingAccount })
      return { resting: true, clientOrderId: 'c-1' }
    },
  }))
  const receipt = await executor.submit(call('order.place', {
    instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', basis: '手动补仓',
  }))
  expect(receipt).toMatchObject({ status: 'accepted' })
  expect(placed).toHaveLength(1)
  expect(placed[0]!.intent).toMatchObject({
    clientOrderId: 'es_1-act-1', executorSessionId: 'es_1', accountId: 'acc-1', instrumentId: 'BTCUSDT',
    side: 'buy', type: 'limit', limitPrice: 68420, qty: 0.05, basis: '手动补仓',
  })
  expect(placed[0]!.account).toBe(account)
})

it('never places a foreign target, a bad arg, or a price-less limit', async () => {
  const place = vi.fn()
  const executor = adapt(legacy({ place }))
  expect(await executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1' })))
    .toMatchObject({ status: 'rejected', data: { code: 'bad-args' } })
  expect(await executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1', price: '1' }, { kind: 'executor', executorId: 'other', accountId: 'acc-1' })))
    .toMatchObject({ status: 'rejected', data: { code: 'foreign-target' } })
  expect(place).not.toHaveBeenCalled()
})

it('maps market price to referencePrice and never leaks a credential on throw', async () => {
  let intent: Record<string, unknown> | undefined
  const executor = adapt(legacy({
    place: async (_intent) => { throw new Error('place failed apiKey=SECRET') },
  }))
  const ok = adapt(legacy({ place: async (i) => { intent = i as Record<string, unknown>; return { orderId: 'o-2' } } }))
  await expect(ok.submit(call('order.place', { instrument: 'BTCUSDT', side: 'sell', type: 'market', qty: '0.05', price: '68420' })))
    .resolves.toMatchObject({ status: 'filled' })
  expect(intent).toMatchObject({ type: 'market', referencePrice: 68420 })
  expect(intent).not.toHaveProperty('limitPrice')

  const receipt = await executor.submit(call('order.place', { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '1' }))
  expect(receipt).toMatchObject({ status: 'unknown', data: { code: 'venue-error' } })
  expect(JSON.stringify(receipt)).not.toContain('SECRET')
  expect(redactMessage('apiKey=SECRET token:abc')).not.toContain('SECRET')
})

it('rejects testnet and closes once', async () => {
  expect(() => adapt(legacy(), 'testnet' as never)).toThrow('unsupported-mode')
  const onClose = vi.fn()
  const executor = adaptTradingExecutor({
    executorId: 'exec-binance-perp', executorSessionId: 'es_1', pluginId: 'binance', kind: 'perp',
    mode: 'paper', account: executorAccount, tradingAccount: account, trading: legacy(), onClose,
  })
  await executor.close(); await executor.close()
  expect(onClose).toHaveBeenCalledOnce()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-adapter.spec.ts`
Expected: FAIL — `executor-adapter.ts` does not exist and the workspace dependency is absent.

- [ ] **Step 3: Add the build-time dependencies and implement the adapter**

`package.json`: add the eleven `workspace:*` entries under `devDependencies` with a comment in the plan (not JSON) that they are bundled by `scripts/build.mjs` (`bundle: true`, external only `@deepseek-ai/*`/`ws`), so `files`/publish output do not change. Run `pnpm install` so the isolated linker creates the symlinks; do **not** add them to `peerDependencies`.

Implement the contract exactly as listed above. Import core types with `import type` only. Do not import any `dsh-invest-executor-*` client package here.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-adapter.spec.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck the host half**

Run: `pnpm --filter dsh-invest exec tsc --noEmit -p tsconfig.json`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/src/host/trading/executor-adapter.ts packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts packages/dsh-invest/package.json pnpm-lock.yaml
git commit -m "feat(invest): adapt existing trading executors"
```

---

### Task 2: Register legacy factories into the executor registry

**Files:**
- Create: `packages/dsh-invest/src/host/trading/executor-host.ts`
- Test: `packages/dsh-invest/tests/host/trading/executor-host.spec.ts`

**Interfaces:**
- Produces:

```ts
import type { ExecutorRegistry } from 'dsh-invest-executor'
import type { ExecutorFactory as LegacyExecutorFactory, TradingAccount, TradingExecutor } from './executors.ts'

export interface ExecutionKindRule {
  readonly pluginId: string
  /** 旧 executor id 的第三段（`paper:binance:usdm` → `usdm`）；省略表示只按 pluginId 匹配。 */
  readonly marketType?: string
  readonly kind: string
}
export interface OpenedExecution {
  readonly trading: TradingExecutor
  readonly tradingAccount: TradingAccount
  readonly executorSessionId: string
}
export interface ExecutorHostOptions {
  readonly registry: ExecutorRegistry
  readonly factories: readonly LegacyExecutorFactory[]
  readonly rules: readonly ExecutionKindRule[]
  /** 打开一个已注册的旧执行器（账户/作用域已由核心解析好）。 */
  open(factory: LegacyExecutorFactory): OpenedExecution
  readonly instrumentIdOf?: (venue: string, symbol: string) => string
  readonly onUnsupported?: (factoryId: string, reason: 'unsupported-mode' | 'unknown-kind') => void
}
export function kindOfExecution(factory: LegacyExecutorFactory, rules: readonly ExecutionKindRule[]): string | undefined
export function registerExecutionFactories(options: ExecutorHostOptions): () => void
```

Rules:
- `kindOfExecution` matches `pluginId` (`factory.venue ?? factory.id.split(':')[1]`) and, when the rule has `marketType`, the third id segment. Two matching rules for the same `(pluginId, marketType)` throw `duplicate-kind-rule` at registration time.
- `registerExecutionFactories` registers one new provider registration per legacy factory: `{ pluginId, kind, factory: { kind, create: ({ executorId, mode, account }) => adaptTradingExecutor({ executorId, mode, account, ...open(legacy), ... }) } }` (plan 07's `ExecutorFactory.create` receives the `executorId` chosen by the registry).
- `factory.mode === 'testnet'` or `!factory.mode` → skipped with `onUnsupported(id, 'unsupported-mode')`; no rule → skipped with `'unknown-kind'`. No throw: a market-only or legacy package must not break the host.
- The returned disposer removes every registration it added and is idempotent; it must not remove a registration made by someone else (same guard as `ExecutorRegistry`'s own disposer).

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it, vi } from 'vitest'
import { ExecutorRegistry } from 'dsh-invest-executor'
import { kindOfExecution, registerExecutionFactories } from '../../../src/host/trading/executor-host.ts'
import type { TradingAccount } from '../../../src/shared/trading/index.ts'
import type { ExecutorFactory, TradingExecutor } from '../../../src/host/trading/executors.ts'

const account: TradingAccount = {
  id: 'acc-1', label: 'Paper', executorId: 'paper:binance:usdm', mode: 'paper',
  defaultRiskRuleId: 'full-access', createdAt: 0, updatedAt: 0,
}

function legacyFactory(id: string): ExecutorFactory {
  const trading: TradingExecutor = { id, modes: [id.split(':')[0] as 'paper'], place: async () => ({ orderId: 'o-1' }) } as TradingExecutor
  return { id, venue: id.split(':')[1], mode: id.split(':')[0] as 'paper', create: () => trading }
}

const rules = [
  { pluginId: 'binance', marketType: 'usdm', kind: 'perp' },
  { pluginId: 'binance', marketType: 'spot', kind: 'spot' },
  { pluginId: 'longbridge', marketType: 'stock', kind: 'hk' },
]

it('matches kinds by plugin and market segment only', () => {
  expect(kindOfExecution(legacyFactory('paper:binance:usdm'), rules)).toBe('perp')
  expect(kindOfExecution(legacyFactory('live:binance:spot'), rules)).toBe('spot')
  expect(kindOfExecution(legacyFactory('paper:mystery:thing'), rules)).toBeUndefined()
  expect(() => registerExecutionFactories({
    registry: new ExecutorRegistry(), factories: [],
    rules: [...rules, { pluginId: 'binance', marketType: 'usdm', kind: 'spot' }],
    open: () => ({ trading: legacyFactory('paper:binance:usdm').create({} as never), tradingAccount: account, executorSessionId: 'es_1' }),
  })).toThrow('duplicate-kind-rule')
})

it('registers only known paper/live factories and reports the rest', () => {
  const registry = new ExecutorRegistry()
  const unsupported: string[] = []
  const dispose = registerExecutionFactories({
    registry,
    factories: [
      legacyFactory('paper:binance:usdm'),
      legacyFactory('live:binance:spot'),
      legacyFactory('testnet:binance:usdm'),
      legacyFactory('paper:mystery:thing'),
    ],
    rules,
    open: (factory) => ({ trading: factory.create({} as never), tradingAccount: account, executorSessionId: 'es_1' }),
    onUnsupported: (id, reason) => unsupported.push(`${id}:${reason}`),
  })
  expect(registry.list().sort()).toEqual(['binance/perp', 'binance/spot'])
  expect(unsupported).toEqual(['testnet:binance:usdm:unsupported-mode', 'paper:mystery:thing:unknown-kind'])
  dispose()
  expect(registry.list()).toEqual([])
})

it('creates a working executor through the registry and closes it', async () => {
  const registry = new ExecutorRegistry()
  const place = vi.fn(async () => ({ orderId: 'o-9' }))
  const factory = legacyFactory('paper:binance:usdm')
  factory.create = () => ({ id: factory.id, modes: ['paper'], place } as unknown as TradingExecutor)
  const dispose = registerExecutionFactories({
    registry, factories: [factory], rules,
    open: (f) => ({ trading: f.create({} as never), tradingAccount: account, executorSessionId: 'es_1' }),
  })
  const executor = registry.create('exec-binance-perp', 'binance', 'perp', 'paper', {
    accountId: 'acc-1', mode: 'paper', venue: 'binance', accountRef: 'vault:binance-paper',
  })
  const receipt = await executor.submit({
    actionId: 'act-1', name: 'order.place', actor: 'human', admission: 'next-step',
    target: { kind: 'executor', executorId: 'exec-binance-perp', accountId: 'acc-1' },
    args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' },
  })
  expect(receipt.status).toBe('filled')
  expect(place).toHaveBeenCalledOnce()
  await registry.close()
  dispose()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-host.spec.ts`
Expected: FAIL — `executor-host.ts` does not exist.

- [ ] **Step 3: Implement the registration**

Read the existing factories from the host (the `ExecutorRegistry` already exposes `factories()`), so this module never walks manifests or imports a provider. `kindOfExecution` must not infer from `TradingExecutor.market` (HK and A-share are both `stock`); the rule table is the only source of `kind`. Validate the table once at the start of `registerExecutionFactories` and collect all registrations before applying any, so a duplicate rule never leaves half a registration.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-host.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/executor-host.ts packages/dsh-invest/tests/host/trading/executor-host.spec.ts
git commit -m "feat(invest): register executor facets"
```

---

### Task 3: Host API wiring (session handle → source → routes)

**Files:**
- Create: `packages/dsh-invest/src/host/trading/executor-api-host.ts`
- Test: `packages/dsh-invest/tests/host/trading/executor-api-host.spec.ts`

**Interfaces:**
- Produces:

```ts
import type { ExecutorSessionApi, ExecutorSessionSource, ExecutorSessionRecord } from 'dsh-invest-executor-api'
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session'

export function executorSessionRecordOf(handle: ExecutorSessionHandle): ExecutorSessionRecord
export function createExecutorSessionSource(options: {
  open(executorSessionId: string): Promise<ExecutorSessionHandle | undefined>
}): ExecutorSessionSource

export interface HostRequestLike {
  readonly method?: string
  readonly url?: string
  readonly headers?: Readonly<Record<string, string | string[] | undefined>>
  on?(event: string, listener: (...args: unknown[]) => void): unknown
  destroy?(): void
}
export interface HostResponseLike {
  statusCode: number
  setHeader(name: string, value: string): void
  end(body?: string): void
}
export interface ExecutorApiHostOptions {
  readonly api: ExecutorSessionApi
  /** Defaults to `/executor-sessions`; the caller already stripped `/dsh-invest`. */
  readonly prefix?: string
}
export function createExecutorRouteHandler(
  options: ExecutorApiHostOptions,
): (req: HostRequestLike, res: HostResponseLike, route: string) => Promise<boolean>
```

Rules:
- `executorSessionRecordOf` wraps the handle without copying the events; `events()` delegates to `handle.events(options)`. The header must be the handle's immutable header (no title/status synthesis).
- `createExecutorSessionSource.open` returning `undefined` becomes `undefined` for `ExecutorSessionSource.get` (the API turns that into `not-found`); a rejected `open` propagates.
- `createExecutorRouteHandler` receives the route **after** `/dsh-invest` was stripped (the call site is next to `handleTradingRoute`). It returns `false` without touching the API when `route` is not `${prefix}` and does not start with `${prefix}/`. Otherwise it builds an `ExecutorRouteRequest` with `path: '/dsh-invest' + route` and `body` from the request stream for POST, so the API's own route table stays the only path matcher; it then calls `api.snapshot/submit` and writes JSON. For the stream route it writes `content-type: text/event-stream`, `cache-control: no-store`, `connection: keep-alive`, then each SSE frame, then `end()`. It never reads/writes the log file and never imports a provider.
- Map `ExecutorApiError.code === 'not-found'` to 404, other API errors to 400, an unhandled throw to 500 with `{ code: 'internal' }` (log via `ctx.logger` at the call site, not here).

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest'
import { createExecutorSession } from 'dsh-invest-executor-session'
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence'
import { createExecutorSessionApi } from 'dsh-invest-executor-api'
import { createExecutorRouteHandler, createExecutorSessionSource } from '../../../src/host/trading/executor-api-host.ts'
import type { ExecutorSessionHeader } from 'dsh-invest-executor-session-format'

const header: ExecutorSessionHeader = {
  type: 'executor-session', version: 1, executorSessionId: 'es_1', createdAt: 1, origin: 'agent',
  compose: { executors: [{
    executorId: 'exec-binance-perp', pluginId: 'binance', kind: 'perp', mode: 'paper',
    accountId: 'acc-1', venue: 'binance', accountRef: 'vault:binance-paper',
  }] },
  risk: { mode: 'human-approval', limits: {} },
}

const bridge = {
  listActions: () => [],
  inbox: () => [],
  submit: async (call: { actionId: string }) => ({ ok: true as const, actionId: call.actionId, status: 'queued' as const }),
}

async function realApi() {
  const persistence = createMemoryExecutorSessionPersistence()
  const handle = await createExecutorSession({ header, persistence })
  await handle.append([
    { seq: 1, time: 1, type: 'session/created', data: { status: 'created' } },
    { seq: 2, time: 2, type: 'title/title', data: { text: '执行会话 · binance/perp · paper', source: 'auto' } },
  ])
  const source = createExecutorSessionSource({ open: async (id) => (id === 'es_1' ? handle : undefined) })
  return createExecutorSessionApi({ bridge, sessions: source, now: () => 10 })
}

function response() {
  const out = { statusCode: 0, headers: {} as Record<string, string>, body: '' }
  return {
    out,
    res: {
      get statusCode() { return out.statusCode },
      set statusCode(value: number) { out.statusCode = value },
      setHeader(name: string, value: string) { out.headers[name] = value },
      end(body?: string) { out.body = body ?? '' },
    },
  }
}

function request(method: 'GET' | 'POST' = 'GET', body?: unknown) {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  const req = {
    method,
    headers: { 'content-type': 'application/json' },
    on(event: string, listener: (...args: unknown[]) => void) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener])
      if (event === 'end') queueMicrotask(() => {
        for (const fn of listeners.get('data') ?? []) fn(new TextEncoder().encode(JSON.stringify(body ?? {})))
        for (const fn of listeners.get('end') ?? []) fn()
      })
      return req
    },
    destroy() {},
  }
  return req
}

it('adapts a real session handle so the API can fold title/status', async () => {
  const api = await realApi()
  const view = await api.snapshot('es_1')
  expect(view).toMatchObject({ executorSessionId: 'es_1', status: 'created', title: '执行会话 · binance/perp · paper', asOfSeq: 2 })
  await expect(api.snapshot('missing')).rejects.toMatchObject({ code: 'not-found' })
})

it('serves snapshot JSON and ignores routes outside the prefix', async () => {
  const api = await realApi()
  const handled = createExecutorRouteHandler({ api })
  const { out, res } = response()
  const ok = await handled(request('GET'), res, '/executor-sessions/es_1')
  expect(ok).toBe(true)
  expect(out.statusCode).toBe(200)
  expect(JSON.parse(out.body)).toMatchObject({ executorSessionId: 'es_1' })

  const untouched = { statusCode: 0, setHeader() {}, end() {} }
  expect(await handled(request('GET'), untouched, '/charts')).toBe(false)
  expect(untouched.statusCode).toBe(0)
})

it('maps not-found to 404 and streams SSE frames with ids', async () => {
  const api = await realApi()
  const handled = createExecutorRouteHandler({ api })
  const { out, res } = response()
  await handled(request('GET'), res, '/executor-sessions/missing')
  expect(out.statusCode).toBe(404)
  expect(JSON.parse(out.body)).toMatchObject({ code: 'not-found' })

  const stream = response()
  await handled(request('GET'), stream.res, '/executor-sessions/es_1/stream')
  expect(stream.out.headers['content-type']).toBe('text/event-stream')
  expect(stream.out.body).toMatch(/^id: 1\ndata: /)
  expect(stream.out.body).toContain('"type":"view/replace"')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-api-host.spec.ts`
Expected: FAIL — `executor-api-host.ts` does not exist.

- [ ] **Step 3: Implement the source and route handler**

Read the body with the same `MAX_BODY`/`destroy` pattern as `src/host/trading/routes.ts` (do not import that module's private helpers). The route handler receives the already-matched prefix, so it must not register a route itself; the caller (`createInvestHandler`) calls it before `/trading` and returns when it yields `true`. Add the call site in `src/index.ts` next to the existing `handleTradingRoute` dispatch: build the API once (`createExecutorSessionApi`) with a bridge and the source, keep it in the `webServer` injection closure, and pass it through. Do not import a provider.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-api-host.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/executor-api-host.ts packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/trading/executor-api-host.spec.ts
git commit -m "feat(invest): serve executor session views over the host route"
```

---

### Task 4: Browser seam for the client packages

**Files:**
- Create: `packages/dsh-invest/src/client/executor-session.tsx`
- Test: `packages/dsh-invest/tests/client/executor-session-surface.spec.tsx`

**Interfaces:**
- Produces:

```ts
import type { ActionCall, ExecutorSessionView } from 'dsh-invest-executor-api'
import type { SessionUiAction, SessionUiState } from 'dsh-invest-executor-session-ui'

export interface ExecutorSessionSurfaceProps {
  readonly view: ExecutorSessionView
  readonly ui: SessionUiState
  readonly onUi(action: SessionUiAction): void
  readonly onDecideApproval?(actionId: string, outcome: 'approved' | 'rejected'): void
  readonly onSubmitTicket?(call: ActionCall): void
}
export function ExecutorSessionSurface(props: ExecutorSessionSurfaceProps): React.ReactElement
```

`ExecutorSessionSurface` calls `ensureSessionUiStyles()`, `ensureTicketStyles()`, and `ensureActionUiStyles()` once per document (module-level flag) and returns `<SessionShell {...props} />`. It owns no state and does no fetch; the future client surface passes the view/state from the API.

- [ ] **Step 1: Write the failing test**

```tsx
import { expect, it } from 'vitest'
import { ExecutorSessionSurface } from '../../src/client/executor-session.tsx'
import { createSessionUiState } from 'dsh-invest-executor-session-ui'
import { mount } from './helpers/kit.ts'

const view = {
  executorSessionId: 'es_1', asOfSeq: 2, status: 'running', title: '多市场组合',
  executors: [{ executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok' }],
  accounts: [{ accountId: 'a1', executorId: 'e1', label: 'Binance Perp', mode: 'paper', venue: 'binance', equity: '1000', currency: 'USDT' }],
  actions: [], inbox: [], orders: [], fills: [], positions: [],
  portfolio: { asOfSeq: 2, currency: 'USDT', equity: '1000', unrealizedPnl: '0', exposure: '0', openOrders: 0, pendingApprovals: 0, byAccount: [] },
  approvals: [], reconcile: [],
} as never

it('renders the five-tab shell and injects the three stylesheets once', () => {
  const ui = createSessionUiState({ executorIds: ['e1'], accountIds: ['a1'] })
  const surface = mount(<ExecutorSessionSurface view={view} ui={ui} onUi={() => {}} />)
  for (const label of ['对话', '轨迹', '交易详情', '订单历史', '成交历史']) expect(surface.text()).toContain(label)
  expect(surface.query('[data-session-header]')).not.toBeNull()
  expect(document.querySelectorAll('style[data-dsh-invest-executor="ticket"]')).toHaveLength(1)
  expect(document.querySelectorAll('style[data-dsh-invest-executor="action-ui"]')).toHaveLength(1)
  expect(document.querySelectorAll('style[data-dsh-invest-executor="session-ui"]')).toHaveLength(1)
  surface.rerender(<ExecutorSessionSurface view={view} ui={ui} onUi={() => {}} />)
  expect(document.querySelectorAll('style[data-dsh-invest-executor="session-ui"]')).toHaveLength(1)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/executor-session-surface.spec.tsx`
Expected: FAIL — `executor-session.tsx` does not exist.

- [ ] **Step 3: Implement the surface**

Import only the three client packages (by package name) plus React. The style injection guard is a module-level boolean; the three `ensure*` functions are already idempotent per document, so the boolean only avoids repeat calls, it does not replace them. Do not import `dsh-invest-executor-api` at runtime (types only) in the browser half.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/executor-session-surface.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/executor-session.tsx packages/dsh-invest/tests/client/executor-session-surface.spec.tsx
git commit -m "feat(invest): expose the executor session browser surface"
```

---

### Task 5: Workbench, provider direction, and no executor-only package

**Files:**
- Create: `packages/dsh-invest/tests/build/executor-wiring.spec.ts`
- Test: `packages/dsh-invest/tests/build/executor-wiring.spec.ts`

**Interfaces:**
- Produces: no runtime code; static guardrails only.

- [ ] **Step 1: Write the failing test**

```ts
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '../../../..')

async function filesUnder(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await filesUnder(path))
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(path)
  }
  return out
}

describe('executor wiring guardrails', () => {
  it('keeps the executor packages out of the workbench bundle rows', async () => {
    const pkg = JSON.parse(await readFile(join(root, 'apps/dsh-invest-workbench/package.json'), 'utf8')) as {
      dependencies: Record<string, string>
    }
    const patch = await readFile(join(root, 'apps/dsh-invest-workbench/cordis.patch.yml'), 'utf8')
    for (const name of Object.keys(pkg.dependencies)) expect(name.startsWith('dsh-invest-executor')).toBe(false)
    expect(patch).not.toContain('dsh-invest-executor')
    expect(pkg.dependencies['dsh-invest']).toBe('workspace:^')
    expect(patch).toContain('name: dsh-invest')
  })

  it('does not create an executor-only integration package', async () => {
    const entries = await readdir(join(root, 'integrations'), { withFileTypes: true })
    expect(entries.filter((e) => e.isDirectory() && e.name.startsWith('dsh-invest-executor'))).toEqual([])
  })

  it('lets providers import only the contract entrypoint of the new packages', async () => {
    const integrations = join(root, 'integrations')
    for (const dir of await readdir(integrations, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue
      for (const file of await filesUnder(join(integrations, dir.name, 'src'))) {
        const text = await readFile(file, 'utf8')
        for (const match of text.matchAll(/from ['"](dsh-invest-executor[^'"]*)['"]/g)) {
          expect(match[1], file).toBe('dsh-invest-executor/contract')
        }
        expect(text, file).not.toMatch(/from ['"]dsh-invest\/src\//)
      }
    }
  })

  it('keeps packages/dsh-invest at its flat path', async () => {
    const pkg = JSON.parse(await readFile(join(root, 'packages/dsh-invest/package.json'), 'utf8')) as { name: string }
    expect(pkg.name).toBe('dsh-invest')
    await expect(readFile(join(root, 'packages/core/dsh-invest/package.json'), 'utf8')).rejects.toThrow()
  })

  it('keeps the new packages out of the published external surface', async () => {
    const pkg = JSON.parse(await readFile(join(root, 'packages/dsh-invest/package.json'), 'utf8')) as {
      devDependencies: Record<string, string>
      dependencies: Record<string, string>
      files: string[]
    }
    const names = ['dsh-invest-executor', 'dsh-invest-executor-api', 'dsh-invest-executor-session-ui', 'dsh-invest-executor-ticket', 'dsh-invest-executor-action-ui']
    for (const name of names) {
      expect(pkg.devDependencies[name]).toBe('workspace:*')
      expect(pkg.dependencies[name]).toBeUndefined()
    }
    expect(pkg.files).not.toContain('node_modules')
    const esbuild = await readFile(join(root, 'packages/dsh-invest/scripts/esbuild-config.mjs'), 'utf8')
    expect(esbuild).not.toContain('dsh-invest-executor')
  })
})
```

- [ ] **Step 2: Run the guardrails**

Run: `pnpm --filter dsh-invest exec vitest run tests/build/executor-wiring.spec.ts`
Expected: PASS when Tasks 1–4 were done in order. This is a guardrail task, not a TDD red: any FAIL here means drift, and Step 3 names the three drifts it can only be. Run it once **before** Task 1 on a fresh branch to see the intended red (`devDependencies` absent).

- [ ] **Step 3: Fix any drift the test finds**

If the workbench patch or dependencies gained an executor row, remove it: these are libraries, not bundles. If a provider imports a runtime package, move that import into the host adapter (Task 1) or change it to `dsh-invest-executor/contract`. If `packages/core/dsh-invest` exists, that is a move — revert it; the plan keeps the flat path.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/build/executor-wiring.spec.ts`
Expected: PASS.

- [ ] **Step 5: Run the affected suites only**

Run:
```bash
pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-adapter.spec.ts tests/host/trading/executor-host.spec.ts tests/host/trading/executor-api-host.spec.ts tests/client/executor-session-surface.spec.tsx tests/build/executor-wiring.spec.ts
```
Expected: PASS (5 files). Do **not** run `pnpm run check:all` for this plan; the repo rule is to run only your own tests.

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/tests/build/executor-wiring.spec.ts
git commit -m "test(invest): guard executor wiring boundaries"
```
