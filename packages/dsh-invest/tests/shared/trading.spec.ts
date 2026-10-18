import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RISK_LIMITS,
  parseAccount,
  parseOrderIntent,
  parsePortfolio,
  parseRun,
  slugOf,
} from '../../src/shared/trading/index.ts';

describe('trading contracts', () => {
  it('normalizes an account and rejects a missing executor', () => {
    const ok = parseAccount({ id: 'acct_1', label: 'Paper', executorId: 'paper', mode: 'paper' });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.limits).toEqual(DEFAULT_RISK_LIMITS);
      expect(ok.value.defaultRiskMode).toBe('autonomous');
      expect(ok.value.riskPolicyIds).toEqual([]);
    }
    expect(parseAccount({ id: 'acct_1', label: 'x', mode: 'paper' }).ok).toBe(false);
    expect(parseAccount({ id: 'acct_1', label: 'x', executorId: 'paper', mode: 'nope' }).ok).toBe(false);
  });

  it('normalizes a portfolio slug and rejects empty', () => {
    const ok = parsePortfolio({ id: 'pf_1', name: '主组合', slug: 'main' });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.accountIds).toEqual([]);
    expect(parsePortfolio({ id: 'pf_1', name: 'x', slug: '' }).ok).toBe(false);
    expect(parsePortfolio({ id: 'pf_1', name: 'x', slug: 'A' }).ok).toBe(false);
  });

  it('slugs names deterministically', () => {
    expect(slugOf('BTC 突破 · 10月18日')).toBe('btc-10-18');
    expect(() => slugOf('  ')).toThrow();
  });

  it('parses a run and keeps risk fields frozen', () => {
    const ok = parseRun({
      id: 'run_1', slug: 'btc-breakout', name: 'BTC 突破', portfolioId: 'pf_1', accountId: 'acct_1',
      executionMode: 'paper', riskMode: 'human-approval', riskPolicies: [{ id: 'core:limits', version: '1' }],
      riskLimitsSnapshot: { maxOrderNotional: 50 },
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.status).toBe('created');
      expect(ok.value.riskMode).toBe('human-approval');
      expect(ok.value.riskPolicies).toEqual([{ id: 'core:limits', version: '1' }]);
      expect(ok.value.riskLimitsSnapshot?.maxOrderNotional).toBe(50);
    }
    expect(parseRun({ id: 'run_1', slug: 'x', name: 'n', portfolioId: 'p', accountId: 'a', executionMode: 'paper', riskMode: 'nope' }).ok).toBe(false);
  });

  it('parses a limit order intent', () => {
    const ok = parseOrderIntent({
      clientOrderId: 'c1', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
      side: 'buy', type: 'limit', qty: 0.1, limitPrice: 60000, basis: 'sig-1',
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.reduceOnly).toBeUndefined();
    expect(parseOrderIntent({ clientOrderId: 'c1', runId: 'r1', accountId: 'a1', instrumentId: 'x', side: 'buy', type: 'limit', qty: 0, limitPrice: 1 }).ok).toBe(false);
  });
});
