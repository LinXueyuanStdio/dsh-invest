import { describe, expect, it } from 'vitest';
import {
  createCoreLimitsPolicy,
  createRiskRegistry,
  evaluateRisk,
  type RiskInput,
  type RiskPolicy,
} from '../../../src/host/trading/risk.ts';
import { DEFAULT_RISK_LIMITS, type RiskLimits, type RiskPolicyRef } from '../../../src/shared/trading/index.ts';

function input(overrides: {
  limits?: Partial<RiskLimits>;
  killSwitch?: boolean;
  status?: RiskInput['run']['status'];
  state?: RiskInput['account']['state'];
  notional?: number;
  filled?: number;
  accepted?: number;
  position?: number;
  pnl?: number;
  drawdown?: number;
  losses?: number;
  slippage?: number;
  source?: RiskInput['market']['sourceState'];
  reduceOnly?: boolean;
} = {}): RiskInput {
  const limits: RiskLimits = {
    ...DEFAULT_RISK_LIMITS,
    symbolAllowlist: ['BTC/USDT'],
    ...overrides.limits,
  };
  const qty = (overrides.notional ?? 60) / 60000;
  return {
    at: 1000,
    account: { id: 'a1', state: overrides.state ?? 'connected', limits },
    run: { id: 'r1', status: overrides.status ?? 'running' },
    intent: {
      clientOrderId: 'c1', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy',
      type: 'limit', qty, limitPrice: 60000, basis: 'sig',
      ...(overrides.reduceOnly === true ? { reduceOnly: true } : {}),
    },
    exposure: {
      positions: [{ instrumentId: 'BTC/USDT', notional: overrides.position ?? 0 }],
      drawdownPct: overrides.drawdown ?? 0,
      consecutiveLosses: overrides.losses ?? 0,
    },
    day: {
      filledNotional: overrides.filled ?? 0,
      acceptedOrders: overrides.accepted ?? 0,
      pnl: overrides.pnl ?? 0,
    },
    market: {
      sourceState: overrides.source ?? 'ready',
      slippageBps: overrides.slippage ?? 0,
    },
    killSwitch: overrides.killSwitch ?? false,
  };
}

const allow: RiskPolicy = {
  id: 'test:allow',
  evaluate: () => ({ decision: 'allow', code: 'ok', detail: 'ok' }),
};

const ask: RiskPolicy = {
  id: 'test:ask',
  evaluate: () => ({ decision: 'ask', code: 'need-human', detail: 'ask' }),
};

const deny: RiskPolicy = {
  id: 'test:deny',
  evaluate: () => ({ decision: 'deny', code: 'nope', detail: 'deny' }),
};

async function run(policies: RiskPolicy[], value: RiskInput, mode: 'autonomous' | 'human-approval' = 'autonomous') {
  return evaluateRisk({ policies, input: value, mode, timeoutMs: 20 });
}

describe('risk chain', () => {
  it('allows an order inside core:limits', async () => {
    const verdict = await run([createCoreLimitsPolicy(), allow], input());
    expect(verdict.decision).toBe('allow');
  });

  it('denies order notional and daily caps', async () => {
    await expect(run([createCoreLimitsPolicy()], input({ notional: 101 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-order-notional' });
    await expect(run([createCoreLimitsPolicy()], input({ filled: 950 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-daily-notional' });
    await expect(run([createCoreLimitsPolicy()], input({ accepted: 20 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-daily-orders' });
  });

  it('denies symbol, position, loss, drawdown, consecutive loss and slippage', async () => {
    await expect(run([createCoreLimitsPolicy()], input({ limits: { symbolAllowlist: ['ETH/USDT'] } }))).resolves.toMatchObject({ decision: 'deny', code: 'symbol-not-allowed' });
    await expect(run([createCoreLimitsPolicy()], input({ position: 290 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-position-notional' });
    await expect(run([createCoreLimitsPolicy()], input({ pnl: -100 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-daily-loss' });
    await expect(run([createCoreLimitsPolicy()], input({ drawdown: 10 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-drawdown' });
    await expect(run([createCoreLimitsPolicy()], input({ losses: 3 }))).resolves.toMatchObject({ decision: 'deny', code: 'consecutive-losses' });
    await expect(run([createCoreLimitsPolicy()], input({ slippage: 51 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-slippage' });
  });

  it('allows reduce-only when the source is stale, denies new exposure', async () => {
    await expect(run([createCoreLimitsPolicy()], input({ source: 'degraded' }))).resolves.toMatchObject({ decision: 'deny', code: 'stale-market-data' });
    await expect(run([createCoreLimitsPolicy()], input({ source: 'degraded', reduceOnly: true, position: 600 }))).resolves.toMatchObject({ decision: 'allow' });
    await expect(run([createCoreLimitsPolicy()], input({ reduceOnly: true }))).resolves.toMatchObject({ decision: 'deny', code: 'reduce-only-no-position' });
  });

  it('hard preconditions deny before any policy', async () => {
    await expect(run([allow], input({ status: 'paused' }))).resolves.toMatchObject({ decision: 'deny', code: 'run-not-running' });
    await expect(run([allow], input({ killSwitch: true }))).resolves.toMatchObject({ decision: 'deny', code: 'kill-switch' });
    await expect(run([allow], input({ state: 'degraded' }))).resolves.toMatchObject({ decision: 'deny', code: 'account-unavailable' });
  });

  it('turns ask into deny in autonomous mode and keeps it in human-approval', async () => {
    await expect(run([ask], input(), 'autonomous')).resolves.toMatchObject({ decision: 'deny', code: 'risk-requires-approval' });
    await expect(run([ask], input(), 'human-approval')).resolves.toMatchObject({ decision: 'ask' });
  });

  it('deny wins over ask and allow', async () => {
    await expect(run([allow, ask, deny], input())).resolves.toMatchObject({ decision: 'deny', code: 'nope' });
  });

  it('fails closed on throw and timeout', async () => {
    const throwing: RiskPolicy = { id: 'test:throw', evaluate: () => { throw new Error('boom'); } };
    await expect(run([throwing], input())).resolves.toMatchObject({ decision: 'deny', code: 'risk-policy-error' });
    const hanging: RiskPolicy = { id: 'test:hang', evaluate: () => new Promise(() => {}) };
    await expect(run([hanging], input())).resolves.toMatchObject({ decision: 'deny', code: 'risk-policy-error' });
  });

  it('registry rejects duplicate ids and disposes idempotently', () => {
    const registry = createRiskRegistry();
    const dispose = registry.register(allow);
    expect(() => registry.register(allow)).toThrow('already registered');
    expect(registry.list()).toHaveLength(1);
    dispose();
    dispose();
    expect(registry.list()).toHaveLength(0);
  });

  it('exposes core limits as a frozen policy ref', () => {
    const policy = createCoreLimitsPolicy();
    expect(policy.id).toBe('core:limits');
    expect(policy.version).toBe('1');
    const ref: RiskPolicyRef = { id: policy.id, version: policy.version };
    expect(ref).toEqual({ id: 'core:limits', version: '1' });
  });
  it('uses referencePrice for a market notional', async () => {
    const base = input({ limits: { maxOrderNotional: 100 } });
    const market: RiskInput = {
      ...base,
      intent: {
        clientOrderId: 'c-market', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
        side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000, basis: 'sig',
      },
    };
    const verdict = await evaluateRisk({ policies: [createCoreLimitsPolicy()], input: market, mode: 'autonomous' });
    expect(verdict).toMatchObject({ decision: 'deny', code: 'max-order-notional' });
  });

});
