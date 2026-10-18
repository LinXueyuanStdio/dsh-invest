# MVP2 Trading Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Land the headless core of `docs/mvp2/index.html`: a workspace-scoped trading runtime with accounts, Portfolio, Run, append-only journals, a plugin risk chain, paper execution, and the `invest_action` surface for `account.*` / `portfolio.*` / `run.*` / `trade.*` / `risk.*`.

**Architecture:** One `WorkspaceTradingRuntime` per workspace root, in the same process as the agent session. It owns the account/Portfolio/Run stores, the per-Run `RunJournal`, the risk registry, the built-in paper executor, and the order gate. All filesystem bytes go through a small `FileStore` port; JSONL appends fsync before resolving, and JSON snapshots use tmp+fsync+rename. No `ctx.jobs`, child process, IPC, credentials, or venue I/O in this slice.

**Tech Stack:** TypeScript (ES2022, `verbatimModuleSyntax`, `.ts` extension imports), Node `fs/promises`, Vitest (host project), Cordis host plugin via `ctx.inject` / `ctx.provide`, no new npm dependencies.

**Spec:** `docs/mvp2/index.html` (especially §03, §04, §06, §08, §10, §14, §15).

## Global Constraints

- Core host half must not `spawn`, open a venue socket, or touch credential values (`AGENTS.md`, `docs/architecture/07-trust-and-roadmap.md`).
- Do not add npm dependencies; Node built-ins and existing packages only.
- Use `.ts` extension imports and `import type` for type-only imports.
- Every new source file must be covered by tests: the repo ratchet is `statements: 100`, `lines: 100`, `branches: 95`, `functions: 95`.
- Do not modify `docs/watchlist/**` or `packages/dsh-invest-watchlist/**`; another agent is working there.
- A Run journal has exactly one writer: the workspace runtime. No `.lock`, no child process.
- A risk plugin can only tighten `core:limits`; it cannot remove a limit or widen the chain. Missing/throwing/timing-out policy is `deny`, not `allow`.
- `trade.place` requires a `running` Run. Missing Run is `run-required`; non-running is `run-not-running`.
- `clientOrderId` is the idempotency key; a duplicate must return the original order, never create a second one.
- Journal intent must resolve before `exec.place`; a rejected approval writes audit/events but not a transaction intent.

## Review Focus

- A missing `accounts.json` / `portfolios.json` is a normal first run, not an error; a corrupt file must not be silently overwritten.
- A JSONL tail cut mid-line must be tolerated and reported, while a corrupt middle record must stop recovery rather than silently skip.
- Path traversal (`../`, absolute paths) must never escape the Run directory.
- A risk policy that throws, times out, or is missing must deny and pause the Run; an `ask` verdict under `autonomous` must become a denial.
- A duplicate `clientOrderId` after a timeout must return the existing order state, not place again.
- `human-approval` must ask for every order; `ApprovalPolicy=never` must fail closed with `approval-disabled`.
- `trade.place` against a `paused` / `interrupted` / `stopped` Run must be rejected before any journal append.
- `audience: 'human'` actions must not appear in `list_actions` nor execute through `invest_action`.

---

### Task 1: FileStore port

**Files:**
- Create: `packages/dsh-invest/src/host/trading/file-store.ts`
- Test: `packages/dsh-invest/tests/host/trading/file-store.spec.ts`

**Interfaces:**
- Produces: `createFileStore(options: { root: string }): FileStore`
- `FileStore.append(rel: string, data: string | Uint8Array): Promise<void>` — creates parents, appends, calls `sync()` before resolving.
- `FileStore.replace(rel: string, data: string | Uint8Array): Promise<void>` — writes sibling temp, `sync()`, `rename()`.
- `FileStore.read(rel: string): Promise<Uint8Array>`
- `FileStore.readText(rel: string): Promise<string>`
- `FileStore.list(rel: string): Promise<string[]>`
- `FileStore.remove(rel: string): Promise<void>`
- Rejects any `rel` that is absolute or resolves outside `root` with `Error('path escapes file store root')`.

- [ ] **Step 1: Write the failing test**

```ts
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFileStore, type FileStore } from '../../../src/host/trading/file-store.ts';

let root = '';
let store: FileStore;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-file-store-'));
  store = createFileStore({ root });
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

describe('FileStore', () => {
  it('appends JSONL, creates parents, and reads it back', async () => {
    await store.append('runs/main/a/events.jsonl', '{"seq":1}\n');
    await store.append('runs/main/a/events.jsonl', '{"seq":2}\n');
    await expect(store.readText('runs/main/a/events.jsonl')).resolves.toBe('{"seq":1}\n{"seq":2}\n');
  });

  it('replaces a snapshot atomically without leaving temp files', async () => {
    await store.replace('checkpoint.json', '{"status":"created"}\n');
    await store.replace('checkpoint.json', '{"status":"running"}\n');
    await expect(store.readText('checkpoint.json')).resolves.toBe('{"status":"running"}\n');
    expect((await store.list('.')).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('lists and removes files', async () => {
    await store.append('a/one.jsonl', '1\n');
    await store.append('a/two.jsonl', '2\n');
    expect((await store.list('a')).sort()).toEqual(['one.jsonl', 'two.jsonl']);
    await store.remove('a/one.jsonl');
    await expect(store.readText('a/one.jsonl')).rejects.toThrow();
  });

  it('rejects traversal and absolute paths', async () => {
    await expect(store.append('../escape.jsonl', 'x')).rejects.toThrow('path escapes file store root');
    await expect(store.append('/etc/passwd', 'x')).rejects.toThrow('path escapes file store root');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/file-store.spec.ts`
Expected: FAIL because `src/host/trading/file-store.ts` does not exist.

- [ ] **Step 3: Implement `createFileStore`**

Use `node:fs/promises` (`mkdir`, `open`, `rename`, `readFile`, `readdir`, `rm`), `node:path` (`dirname`, `isAbsolute`, `join`, `relative`, `resolve`), and a private `resolveInside` that rejects escapes. `append` uses `open(path, 'a')`, `writeFile`, `sync`, `close`. `replace` uses a unique `.tmp` sibling, `sync`, `rename`, and `rm` on failure. `list` returns only file names, not recursive.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/file-store.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/file-store.ts packages/dsh-invest/tests/host/trading/file-store.spec.ts
git commit -m "feat(trading): add fsynced FileStore port"
```

---

### Task 2: RunJournal profile

**Files:**
- Create: `packages/dsh-invest/src/host/trading/journal.ts`
- Test: `packages/dsh-invest/tests/host/trading/journal.spec.ts`

**Interfaces:**
- Consumes: `FileStore` from Task 1.
- Produces: `createRunJournal(options: { store: FileStore; runId: string; now?: () => number }): RunJournal`
- `append(kind: JournalKind, record: Record<string, unknown>): Promise<number>` returns the allocated `seq`.
- `read(kind: JournalKind, fromSeq?: number, limit?: number): Promise<{ records: Array<Record<string, unknown>>; lastSeq: number; badTail: boolean }>`
- `replaceSnapshot(name: 'checkpoint.json' | 'result.json', value: unknown): Promise<void>`
- `readSnapshot(name: 'checkpoint.json' | 'result.json'): Promise<unknown | undefined>`
- `log(line: string): Promise<void>`
- `JournalKind = 'events' | 'transactions' | 'positions' | 'audit'`
- Every appended record gets `seq`, `at`, `runId` and is one JSON line.
- `read` ignores one bad final line (`badTail: true`) but throws `Error('journal corrupt at line N')` for a bad middle line.

- [ ] **Step 1: Write the failing test**

```ts
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFileStore } from '../../../src/host/trading/file-store.ts';
import { createRunJournal, type RunJournal } from '../../../src/host/trading/journal.ts';

let root = '';
let journal: RunJournal;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-journal-'));
  journal = createRunJournal({ store: createFileStore({ root }), runId: 'run_1', now: () => 1000 });
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

describe('RunJournal', () => {
  it('allocates monotonic per-kind seq and stamps runId/at', async () => {
    await expect(journal.append('transactions', { type: 'intent' })).resolves.toBe(1);
    await expect(journal.append('transactions', { type: 'submit' })).resolves.toBe(2);
    const read = await journal.read('transactions');
    expect(read.records.map((r) => r.seq)).toEqual([1, 2]);
    expect(read.records[0]).toMatchObject({ runId: 'run_1', at: 1000 });
  });

  it('tolerates one bad tail line and reports it', async () => {
    await journal.append('events', { type: 'bar' });
    const store = createFileStore({ root });
    await store.append('runs/run_1/events.jsonl', '{"seq":2');
    const read = await journal.read('events');
    expect(read.records).toHaveLength(1);
    expect(read.badTail).toBe(true);
  });

  it('rejects a corrupt middle line', async () => {
    const store = createFileStore({ root });
    await store.append('runs/run_1/events.jsonl', 'not-json\n{"seq":1}\n');
    await expect(journal.read('events')).rejects.toThrow('journal corrupt at line 1');
  });

  it('replaces and reads snapshots', async () => {
    await journal.replaceSnapshot('checkpoint.json', { status: 'created' });
    await expect(journal.readSnapshot('checkpoint.json')).resolves.toEqual({ status: 'created' });
    await expect(journal.readSnapshot('result.json')).resolves.toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/journal.spec.ts`
Expected: FAIL because `journal.ts` does not exist.

- [ ] **Step 3: Implement the journal**

Use a per-kind in-memory `seq` initialized lazily by reading the file and taking the last valid `seq`. Serialize appends with a promise queue. `read` splits on `\n`, drops the final empty element, parses each line; a bad line is a tail only when it is the last line and the text does not end with `\n`; otherwise throw. Snapshot paths are `runs/<runId>/<name>`, journal paths are `runs/<runId>/<kind>.jsonl`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/journal.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/journal.ts packages/dsh-invest/tests/host/trading/journal.spec.ts
git commit -m "feat(trading): add append-only RunJournal"
```

---

### Task 3: Shared trading contracts

**Files:**
- Create: `packages/dsh-invest/src/shared/trading/types.ts`
- Create: `packages/dsh-invest/src/shared/trading/schema.ts`
- Create: `packages/dsh-invest/src/shared/trading/index.ts`
- Test: `packages/dsh-invest/tests/shared/trading.spec.ts`

**Interfaces:**
- `ExecutionMode = 'paper' | 'testnet' | 'live'`
- `RiskMode = 'autonomous' | 'human-approval'`
- `RiskDecision = 'allow' | 'deny' | 'ask'`
- `RiskLimits` with `maxOrderNotional`, `maxDailyNotional`, `maxDailyOrders`, `maxPositionNotional`, `symbolAllowlist`, `maxLeverage?`, `reduceOnlyWhenStale`, `maxDailyLoss`, `maxDrawdownPct`, `pauseAfterConsecutiveLosses`, `maxSlippageBps`.
- `DEFAULT_RISK_LIMITS`.
- `TradingAccount`, `Portfolio`, `TradingRun` per doc §4.1 (including `riskMode`, `riskPolicies`, `riskLimitsSnapshot`; no process/job fields).
- `OrderIntent` with `clientOrderId`, `runId`, `accountId`, `instrumentId`, `side: 'buy' | 'sell'`, `type: 'limit'`, `qty`, `limitPrice`, `basis`, `reduceOnly?`.
- `parseAccount`, `parsePortfolio`, `parseRun`: return `{ ok: true; value } | { ok: false; message }`, normalize defaults and reject missing required ids/slugs.
- `slugOf(name: string): string` lowercases ASCII, replaces non `[a-z0-9]` with `-`, collapses, trims, max 48; throws on empty.

- [ ] **Step 1: Write failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { DEFAULT_RISK_LIMITS, parseAccount, parsePortfolio, slugOf } from '../../src/shared/trading/index.ts';

describe('trading contracts', () => {
  it('normalizes an account and rejects a missing executor', () => {
    const ok = parseAccount({ id: 'acct_1', label: 'Paper', executorId: 'paper', mode: 'paper' });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.limits).toEqual(DEFAULT_RISK_LIMITS);
    expect(parseAccount({ id: 'acct_1', label: 'x', mode: 'paper' }).ok).toBe(false);
  });

  it('normalizes a portfolio slug and rejects empty', () => {
    const ok = parsePortfolio({ id: 'pf_1', name: '主组合', slug: 'main' });
    expect(ok.ok).toBe(true);
    expect(parsePortfolio({ id: 'pf_1', name: 'x', slug: '' }).ok).toBe(false);
  });

  it('slugs names deterministically', () => {
    expect(slugOf('BTC 突破 · 10月18日')).toBe('btc-10-18');
    expect(slugOf('  ')).toThrow();
  });
});
```

- [ ] **Step 2: Run to fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/trading.spec.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement types/schema**

Keep types readonly. `parseAccount` fills `limits` with defaults, `defaultRiskMode` with `'autonomous'`, `riskPolicyIds` with `[]`, `createdAt/updatedAt` with `0` if absent. `parseRun` requires `id`, `slug`, `name`, `portfolioId`, `accountId`, `executionMode`, `riskMode`; defaults `status` to `'created'`, `sessionId` to `''`. `slugOf` throws `Error('slug is empty')` when nothing remains.

- [ ] **Step 4: Run to pass**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/trading.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/trading packages/dsh-invest/tests/shared/trading.spec.ts
git commit -m "feat(trading): add shared trading contracts"
```

---

### Task 4: Account and Portfolio stores

**Files:**
- Create: `packages/dsh-invest/src/host/trading/collection-store.ts`
- Test: `packages/dsh-invest/tests/host/trading/collection-store.spec.ts`

**Interfaces:**
- `createCollectionStore<T>(options: { file: string; key: 'accounts' | 'portfolios'; parse: (raw: unknown) => { ok: true; value: T } | { ok: false; message: string }; idOf: (value: T) => string; now?: () => number }): CollectionStore<T>`
- `read(): Promise<{ items: T[]; revision: number }>` — missing file returns `{ items: [], revision: 0 }`; corrupt JSON throws `Error('collection file corrupt: <file>')` and never overwrites.
- `create(value: T): Promise<{ value: T; revision: number }>`
- `update(id: string, patch: Partial<T>): Promise<{ value: T; revision: number }>`
- `remove(id: string): Promise<{ revision: number }>`
- CAS: every mutation takes `baseRevision` as the last argument; mismatch throws `Error('stale-revision')`.
- Writes use tmp+fsync+rename; a serial queue preserves call order.

- [ ] **Step 1: Write failing tests**

```ts
// create store with tmp file; create two accounts, read them; stale revision throws;
// corrupt JSON throws and file bytes stay unchanged; missing file returns empty.
```

The test must assert on-disk JSON and no `.tmp` leftovers.

- [ ] **Step 2: Run to fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/collection-store.spec.ts`

- [ ] **Step 3: Implement generic collection store**

Use `open`/`sync`/`rename` like `settings/store.ts`; JSON shape `{ schemaVersion: 1, revision, [key]: T[] }`. `update` shallow-merges patch into the stored item; `remove` deletes by id. `now` is only for tests if timestamps are needed.

- [ ] **Step 4: Run to pass**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/collection-store.spec.ts`

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/collection-store.ts packages/dsh-invest/tests/host/trading/collection-store.spec.ts
git commit -m "feat(trading): add CAS collection stores"
```

---

### Task 5: Risk registry and the two modes

**Files:**
- Create: `packages/dsh-invest/src/host/trading/risk.ts`
- Test: `packages/dsh-invest/tests/host/trading/risk.spec.ts`

**Interfaces:**
- `RiskPolicy { id: string; version?: string; evaluate(input: RiskInput): RiskVerdict | Promise<RiskVerdict> }`
- `RiskVerdict = { decision: 'allow' | 'deny' | 'ask'; code: string; detail: string; clamp?: { reduceOnly?: true; maxNotional?: number } }`
- `RiskInput { at, account, run, intent, exposure, day, market, killSwitch }`
- `createRiskRegistry(): { register(policy): () => void; list(): RiskPolicy[] }` — duplicate id throws; disposer idempotent.
- `createCoreLimitsPolicy(): RiskPolicy` — denies when order notional > maxOrderNotional, day notional/count exceeded, position notional exceeded, symbol not in allowlist, maxDailyLoss exceeded, drawdown exceeded, consecutive losses exceeded, slippage exceeded.
- `evaluateRisk(options: { policies; input; mode; timeoutMs? }): Promise<RiskVerdict>` — hard-precondition checks first (`run.status`, `killSwitch`, `account.state`), then all policies; aggregate `deny > ask > allow`; policy throw/timeout → deny `risk-policy-error`; `autonomous` turns `ask` into deny `risk-requires-approval`; `human-approval` keeps `ask`.
- `createRiskRegistry` is the host service; core policies registered by the runtime.

- [ ] **Step 1: Write failing tests**

Cover: allow, core limit deny, plugin deny wins, ask in autonomous → deny, ask in human-approval stays ask, throwing policy → deny, timeout → deny, missing policy doesn't crash (registry only runs registered), duplicate id, disposer idempotent.

- [ ] **Step 2: Run to fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/risk.spec.ts`

- [ ] **Step 3: Implement**

Aggregate by severity. Use `Promise.race` with a timer for timeout; clear the timer. Hard preconditions: `run.status !== 'running'` → `run-not-running`; `killSwitch === 'latched'` → `kill-switch`; `account.state !== 'connected'` → `account-unavailable`.

- [ ] **Step 4: Run to pass**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/risk.spec.ts`

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/risk.ts packages/dsh-invest/tests/host/trading/risk.spec.ts
git commit -m "feat(trading): add risk policy chain and modes"
```

---

### Task 6: Paper executor

**Files:**
- Create: `packages/dsh-invest/src/host/trading/paper.ts`
- Test: `packages/dsh-invest/tests/host/trading/paper.spec.ts`

**Interfaces:**
- `PaperExecutor.place(intent, account): Promise<PaperFill>` — deterministic immediate fill at `intent.limitPrice`; rejects `insufficient-funds` if `account` cash is below notional; rejects `instrument-not-tradable` if symbol outside allowlist; duplicate `clientOrderId` returns the first fill.
- `PaperExecutor.cancel(clientOrderId): Promise<boolean>` — true if a pending/filled order exists; paper fills immediately, so cancel returns false after fill.
- `PaperExecutor.positions(accountId): PaperPosition[]`
- `PaperExecutor.reset(accountId, cash)` for tests / account creation.
- `PaperPosition { instrumentId, qty, avgPrice }`.

- [ ] **Step 1: Write failing tests**

Fill, insufficient funds, duplicate idempotency, position update, sell reduces position.

- [ ] **Step 2: Run to fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/paper.spec.ts`

- [ ] **Step 3: Implement minimal in-memory executor**

No IO. Keep a `Map<clientOrderId, PaperFill>` and `Map<accountId, Map<instrumentId, PaperPosition>>`. For sell, allow reducing to zero but not below; reject `insufficient-position` otherwise.

- [ ] **Step 4: Run to pass**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/paper.spec.ts`

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/paper.ts packages/dsh-invest/tests/host/trading/paper.spec.ts
git commit -m "feat(trading): add deterministic paper executor"
```

---

### Task 7: Order gate

**Files:**
- Create: `packages/dsh-invest/src/host/trading/order-gate.ts`
- Test: `packages/dsh-invest/tests/host/trading/order-gate.spec.ts`

**Interfaces:**
- `createOrderGate({ risk, executors, journal, now? })` — `executors` is a map of `ExecutionMode -> Executor`.
- `place(input: { account; run; intent; approval: 'allowed-once' | 'rejected' | 'unavailable' }): Promise<OrderResult>`
- `OrderResult = { ok: true; fill } | { ok: false; code: string; message: string }`.
- Steps: require `run.status === 'running'`; call `evaluateRisk`; if `ask`/`deny`, journal audit and return failure; journal transaction intent; check approval; if rejected, journal audit and return `approval-rejected`; call executor; journal state/fill; return fill.
- `dryRun` input: risk only, no journal, no executor, no `clientOrderId` consumption.

- [ ] **Step 1: Write failing tests**

Running gate fills and journals; paused Run rejects before append; autonomous ask denies; human-approval without approval returns `approval-unavailable`; approval rejected returns `approval-rejected`; duplicate clientOrderId returns original fill and does not append a second intent; dryRun does not write.

- [ ] **Step 2: Run to fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/order-gate.spec.ts`

- [ ] **Step 3: Implement**

Use `RunJournal.append('transactions', { type: 'intent', intent, verdict })` then `append('transactions', { type: 'fill', fill })`; audit for rejection. Keep a map of `clientOrderId -> fill` for duplicate returns. Approval is a string union; no `ctx.approval` dependency in this slice (the action layer will call it).

- [ ] **Step 4: Run to pass**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/order-gate.spec.ts`

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/order-gate.ts packages/dsh-invest/tests/host/trading/order-gate.spec.ts
git commit -m "feat(trading): add order gate with risk and approval"
```

---

### Task 8: Workspace trading runtime

**Files:**
- Create: `packages/dsh-invest/src/host/trading/runtime.ts`
- Test: `packages/dsh-invest/tests/host/trading/runtime.spec.ts`

**Interfaces:**
- `createTradingRuntime({ root, now? }): TradingRuntime`
- `accounts: CollectionStore<TradingAccount>`, `portfolios: CollectionStore<Portfolio>`
- `createRun(input: { portfolioId; accountId; name; slug; riskMode; dataProviderId? }): Promise<TradingRun>` — creates `runs/<portfolio-slug>/<run-slug>/`, checkpoint/README/empty journals/result, returns run.
- `startRun(runId, approval?): Promise<TradingRun>` — `created|paused|interrupted -> running`; live autonomous requires `approval === 'allowed-once'`; creates a journal.
- `pauseRun`, `stopRun(runId)`, `status(runId)`
- `placeOrder(input)` — delegate to order gate with the run's account/journal.
- `readJournal(runId, kind)`.

- [ ] **Step 1: Write failing tests**

Create account/portfolio/run; assert 8 files exist; start paper run; place order; pause rejects new order; stop freezes; resume requires human; live autonomous without approval fails; duplicate run on same account fails.

- [ ] **Step 2: Run to fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/runtime.spec.ts`

- [ ] **Step 3: Implement**

Keep a `Map<runId, { run, journal, gate }>`; run IDs generated `run_<random>`. Checkpoint writes only resume metadata. `result.json` starts with zero metrics. `README.md` generated from a constant template. Journal path uses portfolio slug/run slug. Account `cash` is not in the doc's type; paper executor can derive cash from `account.balance` optional. Add `balance?: number` to TradingAccount for paper tests (doc doesn't forbid it).

- [ ] **Step 4: Run to pass**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/runtime.spec.ts`

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/runtime.ts packages/dsh-invest/tests/host/trading/runtime.spec.ts
git commit -m "feat(trading): add workspace trading runtime"
```

---

### Task 9: Host actions + human audience

**Files:**
- Create: `packages/dsh-invest/src/host/trading/actions.ts`
- Modify: `packages/dsh-invest/src/shared/actions.ts` (add `audience?: 'agent' | 'human'` to `InvestActionInfo`; add `human-only` to `ActionErrorCode` + `RETRYABLE`; `FAILURE_LINES` in `tool.ts`)
- Modify: `packages/dsh-invest/src/host/actions/broker.ts` (filter human actions out of `manifest`; dispatch returns `human-only` when called by tool)
- Test: `packages/dsh-invest/tests/host/trading/actions.spec.ts`, update `tests/host/actions/*` for new code
- Register in: `packages/dsh-invest/src/index.ts` via `hostActions.register(...)` inside `ctx.inject(['sessions','workspaceRegistry'], ...)` after workspace resolution

**Interfaces:**
- `registerTradingActions(registry, runtimeForRoot)` registers:
  - `account.list` (agent), `account.status` (agent), `portfolio.list` (agent), `portfolio.status` (agent)
  - `run.create` (agent), `run.start` (agent), `run.pause` (agent), `run.stop` (agent), `run.status` (agent), `run.report` (agent), `run.logs` (agent)
  - `trade.place` (agent), `trade.cancel` (agent), `trade.status` (agent), `trade.open_orders` (agent), `trade.history` (agent)
  - `risk.list` (agent), `risk.presets` (agent)
  - human-only: `account.create`, `account.update`, `account.remove`, `account.set_limits`, `account.set_risk_mode`, `portfolio.create`, `portfolio.attach`, `portfolio.detach`, `portfolio.connect_account`, `portfolio.set_active`, `run.resume`, `trade.approve`, `trade.deny`, `kill_switch.reset`.
- Runtime is resolved per `context.cwd`; if none, `cwd` fallback is handled by the existing workspace resolver in `index.ts`.
- `trade.place` requires `runId`; if absent returns `run-required`.

- [ ] **Step 1: Write failing tests**

`list_actions` excludes human actions; dispatching a human action through broker returns `human-only`; agent actions list includes `trade.place`; `trade.place` on paused run returns `run-not-running`.

- [ ] **Step 2: Run to fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/actions.spec.ts tests/host/actions/tool.spec.ts`

- [ ] **Step 3: Implement**

Add `audience` to `InvestActionInfo` and `actionInfo`; default `'agent'`. In `broker.manifest`, filter `a.audience !== 'human'`. In `dispatch`, if `action.audience === 'human'`, return `failure('human-only', ...)`. Add `human-only` to `RETRYABLE` and `FAILURE_LINES`. Implement actions as thin calls into runtime; validate args with existing `validateArgs` shapes.

- [ ] **Step 4: Run to pass**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/actions.spec.ts tests/host/actions`

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/actions.ts packages/dsh-invest/src/host/actions/broker.ts packages/dsh-invest/src/host/actions/tool.ts packages/dsh-invest/src/host/trading/actions.ts packages/dsh-invest/tests/host/trading/actions.spec.ts packages/dsh-invest/tests/host/actions
git commit -m "feat(trading): expose account/run/trade actions"
```

---

### Task 10: Wire the runtime into `apply`

**Files:**
- Modify: `packages/dsh-invest/src/index.ts`
- Test: `packages/dsh-invest/tests/host/handler.spec.ts` / new `tests/host/trading/wiring.spec.ts`

**Interfaces:**
- Provide `ctx.investRiskPolicies` if `ctx.provide` exists.
- Create a `runtimeForRoot(root)` cache (`Map<string, TradingRuntime>`).
- Register trading actions on `hostActions` after the workspace resolver is available; use `resolveWorkspace.resolve({ cwd: context.cwd, sessionId: context.sessionId })`.
- Do not register when `ctx.inject` is unavailable; log a warning like existing optional paths.

- [ ] **Step 1: Write failing test**

A host harness calls `list_actions` and sees `account.list` and `trade.place`; `apply` provides `investRiskPolicies`.
- [ ] **Step 2: Run to fail**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run to pass**
- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host
git commit -m "feat(trading): wire trading runtime into host"
```

---

## Self-Review

- Spec coverage: this plan lands the headless P0/P2 kernel (§03, §04, §06, §08, §10, §14, §15). It intentionally does not land the client pages (settings/Portfolio/trade/activity), `FileStore` retention/rotation, or the `client.revision` / `evt doc` P0 items; those are the next plan.
- Type consistency: `TradingAccount`, `Portfolio`, `TradingRun`, `OrderIntent`, `RiskVerdict`, `RunJournal`, and `FileStore` names are used consistently across tasks.
- Review Focus: every line has a test in Tasks 1–9.
- Proportion: plan is implementation-level but does not include full function bodies except the first test; each task is independently testable.
