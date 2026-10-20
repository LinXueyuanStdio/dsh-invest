import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFileStore } from '../../../src/host/trading/file-store.ts';
import { createRunJournal, type RunJournal } from '../../../src/host/trading/journal.ts';
import { createOrderGate } from '../../../src/host/trading/order-gate.ts';
import { createPaperExecutor } from '../../../src/host/trading/paper.ts';
import { createCoreLimitsPolicy, type RiskPolicy } from '../../../src/host/trading/risk.ts';
import {
  DEFAULT_RISK_LIMITS,
  parseAccount,
  parseRun,
  type OrderIntent,
  type TradingAccount,
  type TradingRun,
} from '../../../src/shared/trading/index.ts';

let root = '';
let journal: RunJournal;
let gate: ReturnType<typeof createOrderGate>;

function account(): TradingAccount {
  const parsed = parseAccount({
    id: 'a1', label: 'paper', executorId: 'paper', mode: 'paper', balance: 1000,
    limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

function run(status: TradingRun['status'] = 'running', riskMode: TradingRun['riskMode'] = 'autonomous'): TradingRun {
  const parsed = parseRun({
    id: 'r1', slug: 'btc-breakout', name: 'BTC 突破', strategyId: 'pf1',
    execution: { kind: 'paper', accountId: 'a1' }, status, riskMode,
  });
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

function intent(overrides: Partial<Extract<OrderIntent, { type: 'limit' }>> = {}): OrderIntent {
  return {
    clientOrderId: 'c1', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
    side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: 'sig',
    ...overrides,
  };
}

const ask: RiskPolicy = { id: 'test:ask', evaluate: () => ({ decision: 'ask', code: 'need-human', detail: 'ask' }) };

function makeGate(policies: RiskPolicy[] = [createCoreLimitsPolicy()]) {
  return createOrderGate({
    policies,
    executor: createPaperExecutor({ now: () => 1000 }),
    journal,
    now: () => 1000,
  });
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-gate-'));
  journal = createRunJournal({ store: createFileStore({ root }), runId: 'r1', now: () => 1000 });
  gate = makeGate();
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('order gate', () => {
  it('fills and journals intent + fill', async () => {
    const result = await gate.place({ account: account(), run: run(), intent: intent(), approval: 'allowed-once' });
    expect(result).toMatchObject({ ok: true });
    const journalRead = await journal.read('transactions');
    expect(journalRead.records.map((record) => record.type)).toEqual(['intent', 'fill']);
  });

  it('rejects an intent from another run/account', async () => {
    const result = await gate.place({ account: account(), run: run(), intent: intent({ accountId: 'other' }), approval: 'allowed-once' });
    expect(result).toMatchObject({ ok: false, code: 'bad-args' });
  });

  it('rejects a paused run before writing', async () => {
    const result = await gate.place({ account: account(), run: run('paused'), intent: intent(), approval: 'allowed-once' });
    expect(result).toMatchObject({ ok: false, code: 'run-not-running' });
    await expect(journal.read('transactions')).resolves.toMatchObject({ records: [] });
  });

  it('turns ask into deny under autonomous and writes audit', async () => {
    const result = await makeGate([ask]).place({ account: account(), run: run(), intent: intent(), approval: 'allowed-once' });
    expect(result).toMatchObject({ ok: false, code: 'risk-requires-approval' });
    const audit = await journal.read('audit');
    expect(audit.records[0]).toMatchObject({ type: 'risk_rejected' });
  });

  it('fails closed when human approval is unavailable or rejected', async () => {
    const human = run('running', 'human-approval');
    await expect(gate.place({ account: account(), run: human, intent: intent(), approval: 'unavailable' }))
      .resolves.toMatchObject({ ok: false, code: 'approval-unavailable' });
    await expect(gate.place({ account: account(), run: human, intent: intent(), approval: 'rejected' }))
      .resolves.toMatchObject({ ok: false, code: 'approval-rejected' });
  });

  it('returns the existing fill for a duplicate clientOrderId', async () => {
    const first = await gate.place({ account: account(), run: run(), intent: intent(), approval: 'allowed-once' });
    const second = await gate.place({ account: account(), run: run(), intent: intent(), approval: 'allowed-once' });
    expect(first).toMatchObject({ ok: true, duplicate: false });
    expect(second).toMatchObject({ ok: true, duplicate: true });
    expect((await journal.read('transactions')).records).toHaveLength(2);
  });

  it('passes a full exposure/day/market snapshot into risk', async () => {
    const result = await gate.place({
      account: account(), run: run(), intent: intent(), approval: 'allowed-once',
      exposure: { positions: [], drawdownPct: 1, consecutiveLosses: 1 },
      day: { filledNotional: 1, acceptedOrders: 1, pnl: 1 },
      market: { sourceState: 'ready', slippageBps: 1 },
    });
    expect(result).toMatchObject({ ok: true });
  });

  it('denies everything while the kill switch is latched', async () => {
    const result = await gate.place({ account: account(), run: run(), intent: intent(), approval: 'allowed-once', killSwitch: true });
    expect(result).toMatchObject({ ok: false, code: 'kill-switch' });
    await expect(journal.read('transactions')).resolves.toMatchObject({ records: [] });
  });

  it('passes a configured risk timeout through', async () => {
    const timed = createOrderGate({
      policies: [createCoreLimitsPolicy()],
      executor: createPaperExecutor({ now: () => 1000 }),
      journal,
      now: () => 1000,
      timeoutMs: 1000,
    });
    await expect(timed.place({ account: account(), run: run(), intent: intent(), approval: 'allowed-once' })).resolves.toMatchObject({ ok: true });
  });

  it('evaluates risk against the supplied run limits, not only the account limits', async () => {
    // 账户允许 100000,但这一单的 Run 上限是 100 → 拒绝。
    const capped = { ...account().limits, maxOrderNotional: 100 };
    await expect(gate.place({ account: account(), run: run(), limits: capped, intent: intent(), approval: 'allowed-once' }))
      .resolves.toMatchObject({ ok: false, code: 'max-order-notional' });
    // 同一笔、不带 limits 时能过:拒绝来自 limits,不是账户。
    await expect(gate.place({ account: account(), run: run(), intent: intent({ clientOrderId: 'c2' }), approval: 'allowed-once' }))
      .resolves.toMatchObject({ ok: true });
  });

  it('dry run does not write or place', async () => {
    const result = await gate.place({ account: account(), run: run(), intent: intent(), approval: 'allowed-once', dryRun: true });
    expect(result).toMatchObject({ ok: true, dryRun: true });
    await expect(journal.read('transactions')).resolves.toMatchObject({ records: [] });
  });

  it('marks a network failure as unknown and never retries it automatically', async () => {
    const flaky = createOrderGate({
      policies: [createCoreLimitsPolicy()],
      executor: { async place() { throw new Error('fetch failed'); } },
      journal,
      now: () => 1000,
    });
    const first = await flaky.place({ account: account(), run: run(), intent: intent(), approval: 'allowed-once' });
    expect(first).toMatchObject({ ok: false, code: 'order-unknown' });
    const transactions = await journal.read('transactions');
    expect(transactions.records.some((record) => record.type === 'order-unknown')).toBe(true);
    expect((await journal.read('audit')).records.some((record) => record.type === 'order_unknown')).toBe(true);
    await expect(flaky.place({ account: account(), run: run(), intent: intent(), approval: 'allowed-once' })).resolves.toMatchObject({ ok: false, code: 'order-unknown' });
    expect((await journal.read('transactions')).records.filter((record) => record.type === 'order-unknown')).toHaveLength(1);

    const restored = createOrderGate({ policies: [createCoreLimitsPolicy()], executor: { async place() { throw new Error('must not run'); } }, journal, now: () => 1000, unknowns: ['c1'] });
    await expect(restored.place({ account: account(), run: run(), intent: intent(), approval: 'allowed-once' })).resolves.toMatchObject({ ok: false, code: 'order-unknown' });
  });

  it('folds a non-Error executor throw into execution-failed', async () => {
    const gate = createOrderGate({
      policies: [createCoreLimitsPolicy()],
      executor: { async place() { throw 'boom'; } },
      journal,
      now: () => 1000,
    });
    await expect(gate.place({ account: account(), run: run(), intent: intent(), approval: 'allowed-once' })).resolves.toMatchObject({ ok: false, code: 'execution-failed' });
  });

  it('maps executor rejection to a failure and audits it', async () => {
    const oversized = intent({ qty: 1 });
    const result = await gate.place({ account: account(), run: run(), intent: oversized, approval: 'allowed-once' });
    expect(result).toMatchObject({ ok: false, code: 'insufficient-funds' });
    const audit = await journal.read('audit');
    expect(audit.records.some((record) => record.type === 'order_rejected')).toBe(true);
  });
  function gateWith(executor: { place: () => Promise<unknown>; orderTypes?: readonly ('limit' | 'market')[] }): ReturnType<typeof createOrderGate> {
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
    const liveRun: TradingRun = { ...run(), execution: { kind: 'live', accountId: 'a1' } };
    const result = await gateWith({ orderTypes: ['limit', 'market'], place: async () => ({}) }).place({
      account: account(), run: liveRun, intent: marketIntent(), approval: 'allowed-once',
    });
    expect(result).toMatchObject({ ok: false, code: 'market-not-allowed-live' });
  });

  it('rejects market when the account is live even if the run is not', async () => {
    const liveAccount: TradingAccount = { ...account(), executorId: 'binance', mode: 'live' };
    const result = await gateWith({ orderTypes: ['limit', 'market'], place: async () => ({}) }).place({
      account: liveAccount, run: run(), intent: marketIntent(), approval: 'allowed-once',
    });
    expect(result).toMatchObject({ ok: false, code: 'market-not-allowed-live' });
  });

  it('rejects market when the executor advertises only limit', async () => {
    const result = await gateWith({ orderTypes: ['limit'], place: async () => ({}) }).place({
      account: account(), run: run(), intent: marketIntent(), approval: 'allowed-once',
    });
    expect(result).toMatchObject({ ok: false, code: 'market-not-supported' });
  });

});
