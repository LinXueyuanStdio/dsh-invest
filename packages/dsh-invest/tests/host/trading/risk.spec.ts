import { describe, expect, it } from 'vitest';
import {
  createCoreLimitsRule,
  createFullAccessRule,
  createHumanApprovalRule,
  createRiskRuleRegistry,
  evaluateRisk,
  type RiskInput,
  type RiskRule,
} from '../../../src/host/trading/risk.ts';
import { DEFAULT_RISK_LIMITS, type RiskLimits } from '../../../src/shared/trading/index.ts';

function input(overrides: {
  limits?: Partial<RiskLimits>;
  killSwitch?: boolean;
  status?: RiskInput['run']['status'];
  state?: RiskInput['account']['state'];
  notional?: number;
  filled?: number;
  open?: number;
  accepted?: number;
  position?: number;
  equity?: number;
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
      ...(overrides.equity === undefined ? {} : { equity: overrides.equity }),
    },
    day: {
      filledNotional: overrides.filled ?? 0,
      ...(overrides.open === undefined ? {} : { openNotional: overrides.open }),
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

const allow: RiskRule = {
  id: 'test:allow',
  evaluate: () => ({ decision: 'allow', code: 'ok', detail: 'ok' }),
};

const ask: RiskRule = {
  id: 'test:ask',
  evaluate: () => ({ decision: 'ask', code: 'need-human', detail: 'ask' }),
};

const deny: RiskRule = {
  id: 'test:deny',
  evaluate: () => ({ decision: 'deny', code: 'nope', detail: 'deny' }),
};

async function run(rules: RiskRule[], value: RiskInput) {
  return evaluateRisk({ rules, input: value, timeoutMs: 20 });
}

describe('risk chain', () => {
  it('allows an order inside core:limits', async () => {
    const verdict = await run([createCoreLimitsRule(), allow], input());
    expect(verdict.decision).toBe('allow');
  });

  it('denies order notional and daily caps', async () => {
    await expect(run([createCoreLimitsRule()], input({ notional: 101 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-order-notional' });
    await expect(run([createCoreLimitsRule()], input({ filled: 950 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-daily-notional' });
    // 杠杆：总敞口（持仓 + 在挂 + 本单）除以权益。
    await expect(run([createCoreLimitsRule()], input({ limits: { maxLeverage: 2, maxPositionNotional: 100000 }, equity: 1000, position: 2100 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-leverage' });
    await expect(run([createCoreLimitsRule()], input({ limits: { maxLeverage: 2, maxPositionNotional: 100000 }, equity: 1000, position: 100 }))).resolves.toMatchObject({ decision: 'allow' });
    // 没有权益（paper/回测）时这条不生效；否则 paper 账户会被一个假权益判死。
    await expect(run([createCoreLimitsRule()], input({ limits: { maxLeverage: 2, maxPositionNotional: 100000 } }))).resolves.toMatchObject({ decision: 'allow' });
    // 挂单占用的名义与已成交的一起算：否则拆单挂着就能绕开日上限。
    await expect(run([createCoreLimitsRule()], input({ filled: 400, open: 600 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-daily-notional' });
    await expect(run([createCoreLimitsRule()], input({ filled: 400, open: 500 }))).resolves.toMatchObject({ decision: 'allow' });
    await expect(run([createCoreLimitsRule()], input({ accepted: 20 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-daily-orders' });
  });

  it('denies symbol, position, loss, drawdown, consecutive loss and slippage', async () => {
    await expect(run([createCoreLimitsRule()], input({ limits: { symbolAllowlist: ['ETH/USDT'] } }))).resolves.toMatchObject({ decision: 'deny', code: 'symbol-not-allowed' });
    await expect(run([createCoreLimitsRule()], input({ position: 290 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-position-notional' });
    await expect(run([createCoreLimitsRule()], input({ pnl: -100 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-daily-loss' });
    await expect(run([createCoreLimitsRule()], input({ drawdown: 10 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-drawdown' });
    await expect(run([createCoreLimitsRule()], input({ losses: 3 }))).resolves.toMatchObject({ decision: 'deny', code: 'consecutive-losses' });
    await expect(run([createCoreLimitsRule()], input({ slippage: 51 }))).resolves.toMatchObject({ decision: 'deny', code: 'max-slippage' });
  });

  it('allows reduce-only when the source is stale, denies new exposure', async () => {
    await expect(run([createCoreLimitsRule()], input({ source: 'degraded' }))).resolves.toMatchObject({ decision: 'deny', code: 'stale-market-data' });
    await expect(run([createCoreLimitsRule()], input({ source: 'degraded', reduceOnly: true, position: 600 }))).resolves.toMatchObject({ decision: 'allow' });
    await expect(run([createCoreLimitsRule()], input({ reduceOnly: true }))).resolves.toMatchObject({ decision: 'deny', code: 'reduce-only-no-position' });
  });

  it('hard preconditions deny before any policy', async () => {
    await expect(run([allow], input({ status: 'paused' }))).resolves.toMatchObject({ decision: 'deny', code: 'run-not-running' });
    await expect(run([allow], input({ killSwitch: true }))).resolves.toMatchObject({ decision: 'deny', code: 'kill-switch' });
    await expect(run([allow], input({ state: 'degraded' }))).resolves.toMatchObject({ decision: 'deny', code: 'account-unavailable' });
  });

  it('passes ask through for the order gate to require human approval', async () => {
    await expect(run([ask], input())).resolves.toMatchObject({ decision: 'ask', code: 'need-human' });
    await expect(run([createHumanApprovalRule()], input())).resolves.toMatchObject({ decision: 'ask' });
    await expect(run([createFullAccessRule()], input())).resolves.toMatchObject({ decision: 'allow' });
  });

  it('deny wins over ask and allow', async () => {
    await expect(run([allow, ask, deny], input())).resolves.toMatchObject({ decision: 'deny', code: 'nope' });
  });

  it('fails closed on throw and timeout', async () => {
    const throwing: RiskRule = { id: 'test:throw', evaluate: () => { throw new Error('boom'); } };
    await expect(run([throwing], input())).resolves.toMatchObject({ decision: 'deny', code: 'risk-rule-error' });
    const hanging: RiskRule = { id: 'test:hang', evaluate: () => new Promise(() => {}) };
    await expect(run([hanging], input())).resolves.toMatchObject({ decision: 'deny', code: 'risk-rule-error' });
  });

  it('registry rejects empty and duplicate ids and disposes idempotently', () => {
    const registry = createRiskRuleRegistry();
    expect(() => registry.register({ id: ' ', evaluate: () => ({ decision: 'allow', code: 'ok', detail: '' }) })).toThrow('id is empty');
    const dispose = registry.register(allow);
    expect(() => registry.register(allow)).toThrow('already registered');
    expect(registry.list()).toHaveLength(1);
    dispose();
    dispose();
    expect(registry.list()).toHaveLength(0);
  });

  it('exposes the built-in rule ids', () => {
    expect(createCoreLimitsRule()).toMatchObject({ id: 'core:limits', version: '1' });
    expect(createFullAccessRule()).toMatchObject({ id: 'full-access', builtin: true });
    expect(createHumanApprovalRule()).toMatchObject({ id: 'human-approval', builtin: true });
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
    const verdict = await evaluateRisk({ rules: [createCoreLimitsRule()], input: market });
    expect(verdict).toMatchObject({ decision: 'deny', code: 'max-order-notional' });
  });

});
