import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RISK_LIMITS,
  orderPrice,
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
    const live = parseAccount({ id: 'acct_live', label: 'Live', executorId: 'binance', mode: 'live' });
    expect(live.ok).toBe(true);
    if (live.ok) expect(live.value.defaultRiskMode).toBe('human-approval');
    expect(parseAccount({ id: 'acct_1', label: 'x', mode: 'paper' }).ok).toBe(false);
    expect(parseAccount({ id: 'acct_1', label: 'x', executorId: 'paper', mode: 'nope' }).ok).toBe(false);
  });

  it('normalizes a portfolio slug and rejects empty', () => {
    const ok = parsePortfolio({ id: 'pf_1', name: '主组合', slug: 'main' });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.accountIds).toEqual([]);
      // 缺省就是「没写」:不把默认风控补成一份用户没填过的配置。
      expect(ok.value.riskMode).toBeUndefined();
      expect(ok.value.riskLimits).toBeUndefined();
    }
    // 策略级风控会随文件往返;非法模式当作没写。
    const risky = parsePortfolio({
      id: 'pf_2', name: 'Risky', slug: 'risky', riskMode: 'autonomous',
      riskLimits: { maxOrderNotional: 250, symbolAllowlist: ['BTC/USDT', 2] },
    });
    expect(risky.ok).toBe(true);
    if (risky.ok) {
      expect(risky.value.riskMode).toBe('autonomous');
      expect(risky.value.riskLimits).toMatchObject({ maxOrderNotional: 250, symbolAllowlist: ['BTC/USDT'] });
    }
    const invalid = parsePortfolio({ id: 'pf_3', name: 'Bad', slug: 'bad', riskMode: 'yolo' });
    expect(invalid.ok && invalid.value.riskMode).toBeUndefined();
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

  it('parses a market intent with a reference price', () => {
    const base = {
      clientOrderId: 'c1', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
      side: 'buy' as const, qty: 0.01, basis: 'sig',
    };
    const parsed = parseOrderIntent({ ...base, type: 'market', referencePrice: 60000 });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toMatchObject({ type: 'market', referencePrice: 60000 });
    expect(orderPrice(parsed.value)).toBe(60000);
  });

  it('rejects a market intent without a positive reference price', () => {
    const base = {
      clientOrderId: 'c1', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
      side: 'buy' as const, qty: 0.01, basis: 'sig',
    };
    for (const referencePrice of [undefined, 0, -1]) {
      const parsed = parseOrderIntent({ ...base, type: 'market', referencePrice });
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.message).toContain('referencePrice');
    }
  });

  it('treats an omitted type as a limit order', () => {
    const base = {
      clientOrderId: 'c1', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
      side: 'buy' as const, qty: 0.01, basis: 'sig',
    };
    const parsed = parseOrderIntent({ ...base, limitPrice: 60000 });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(orderPrice(parsed.value)).toBe(60000);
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

describe('trading schema branches', () => {
  it('normalizes all optional account fields and limits', () => {
    const parsed = parseAccount({
      id: ' a1 ', label: ' Paper ', executorId: 'paper', mode: 'paper', dataProviderId: 'x',
      credentialRef: { live: 'L' }, portfolioId: 'pf', balance: 12, state: 'degraded',
      riskPolicyIds: ['p', 3, ''], defaultRiskMode: 'human-approval',
      limits: { symbolAllowlist: ['BTC', 3], maxLeverage: 2, reduceOnlyWhenStale: false },
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.id).toBe('a1');
      expect(parsed.value.riskPolicyIds).toEqual(['p']);
      expect(parsed.value.state).toBe('degraded');
      expect(parsed.value.limits.maxLeverage).toBe(2);
      expect(parsed.value.limits.reduceOnlyWhenStale).toBe(false);
    }
    expect(parseAccount(null).ok).toBe(false);
    expect(parseAccount({ id: 'a', label: 'l', executorId: 'e', mode: 'paper', limits: 'x' }).ok).toBe(true);
  });

  it('normalizes optional portfolio fields', () => {
    const parsed = parsePortfolio({
      id: 'pf', name: 'P', slug: 'main', accountIds: ['a1', 2], activeAccountId: 'a1',
      activeRunId: 'r1', attachedSessionId: 's1',
      description: ' Trade breakouts ', tags: ['4h', 7, ' breakout '], sourceIds: ['binance', ''],
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.accountIds).toEqual(['a1']);
      expect(parsed.value.activeAccountId).toBe('a1');
      expect(parsed.value.activeRunId).toBe('r1');
      expect(parsed.value.attachedSessionId).toBe('s1');
      expect(parsed.value.description).toBe('Trade breakouts');
      expect(parsed.value.tags).toEqual(['4h', 'breakout']);
      expect(parsed.value.sourceIds).toEqual(['binance']);
    }
    expect(parsePortfolio(null).ok).toBe(false);
    expect(parsePortfolio({ id: 'pf', name: 'P' }).ok).toBe(false);
    // 空说明/空标签是「没写」,不是「写了空字符串」——详情页据此不画空块。
    const bare = parsePortfolio({ id: 'pf', name: 'P', slug: 'main', description: '  ', tags: [], sourceIds: [] });
    expect(bare.ok).toBe(true);
    if (bare.ok) {
      expect(bare.value.description).toBeUndefined();
      expect(bare.value.tags).toBeUndefined();
      expect(bare.value.sourceIds).toBeUndefined();
    }
  });

  it('normalizes optional run fields and policies', () => {
    const parsed = parseRun({
      id: 'r', slug: 'main', name: 'R', portfolioId: 'p', accountId: 'a', executionMode: 'live',
      sessionId: 's', status: 'paused', riskMode: 'autonomous', dataProviderId: 'x',
      startedAt: 1, stoppedAt: 2,
      riskPolicies: [{ id: 'p', version: '1', configHash: 'h' }, { id: '' }, 3],
      riskLimitsSnapshot: { maxOrderNotional: 1 },
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.status).toBe('paused');
      expect(parsed.value.riskPolicies).toEqual([{ id: 'p', version: '1', configHash: 'h' }]);
    }
    expect(parseRun(null).ok).toBe(false);
    expect(parseRun({ id: 'r', slug: 'main', name: 'R', portfolioId: 'p', accountId: 'a', executionMode: 'paper', riskMode: 'autonomous', status: 'nope' }).ok).toBe(true);
  });

  it('parses reduceOnly and rejects invalid intents', () => {
    const parsed = parseOrderIntent({
      clientOrderId: 'c', runId: 'r', accountId: 'a', instrumentId: 'BTC', side: 'sell',
      type: 'limit', qty: 1, limitPrice: 2, reduceOnly: true,
    });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.reduceOnly).toBe(true);
      expect(parsed.value.basis).toBe('');
    }
    expect(parseOrderIntent(null).ok).toBe(false);
    expect(parseOrderIntent({}).ok).toBe(false);
    expect(parseOrderIntent({ clientOrderId: 'c', runId: 'r', accountId: 'a', instrumentId: 'i', side: 'x', type: 'limit', qty: 1, limitPrice: 1 }).ok).toBe(false);
    expect(parseOrderIntent({ clientOrderId: 'c', runId: 'r', accountId: 'a', instrumentId: 'i', side: 'buy', type: 'limit', qty: 1, limitPrice: 1 }).ok).toBe(true);
  });
});

describe('trading schema required-field branches', () => {
  it('rejects each missing account/portfolio/run/intent field', () => {
    const baseAccount = { id: 'a', label: 'l', executorId: 'e', mode: 'paper' };
    expect(parseAccount({ ...baseAccount, id: '' }).ok).toBe(false);
    expect(parseAccount({ ...baseAccount, label: '' }).ok).toBe(false);
    expect(parseAccount({ ...baseAccount, executorId: '' }).ok).toBe(false);
    expect(parseAccount({ ...baseAccount, mode: 'nope' }).ok).toBe(false);
    const basePortfolio = { id: 'p', name: 'P', slug: 'main' };
    expect(parsePortfolio({ ...basePortfolio, id: '' }).ok).toBe(false);
    expect(parsePortfolio({ ...basePortfolio, name: '' }).ok).toBe(false);
    expect(parsePortfolio({ ...basePortfolio, slug: 'x' }).ok).toBe(false);
    const baseRun = { id: 'r', slug: 'main', name: 'R', portfolioId: 'p', accountId: 'a', executionMode: 'paper', riskMode: 'autonomous' };
    expect(parseRun({ ...baseRun, killSwitch: true }).ok && (parseRun({ ...baseRun, killSwitch: true }) as { value: { killSwitch?: boolean } }).value.killSwitch).toBe(true);
    expect(parseRun({ ...baseRun, id: '' }).ok).toBe(false);
    expect(parseRun({ ...baseRun, slug: 'x' }).ok).toBe(false);
    expect(parseRun({ ...baseRun, name: '' }).ok).toBe(false);
    expect(parseRun({ ...baseRun, portfolioId: '' }).ok).toBe(false);
    expect(parseRun({ ...baseRun, accountId: '' }).ok).toBe(false);
    expect(parseRun({ ...baseRun, executionMode: 'x' }).ok).toBe(false);
    expect(parseRun({ ...baseRun, riskMode: 'x' }).ok).toBe(false);
    const baseIntent = { clientOrderId: 'c', runId: 'r', accountId: 'a', instrumentId: 'i', side: 'buy', type: 'limit', qty: 1, limitPrice: 1 };
    expect(parseOrderIntent({ ...baseIntent, clientOrderId: '' }).ok).toBe(false);
    expect(parseOrderIntent({ ...baseIntent, runId: '' }).ok).toBe(false);
    expect(parseOrderIntent({ ...baseIntent, accountId: '' }).ok).toBe(false);
    expect(parseOrderIntent({ ...baseIntent, instrumentId: '' }).ok).toBe(false);
    expect(parseOrderIntent({ ...baseIntent, side: 'x' }).ok).toBe(false);
    expect(parseOrderIntent({ ...baseIntent, type: 'x' }).ok).toBe(false);
    expect(parseOrderIntent({ ...baseIntent, qty: 0 }).ok).toBe(false);
    expect(parseOrderIntent({ ...baseIntent, limitPrice: 0 }).ok).toBe(false);
  });
});
