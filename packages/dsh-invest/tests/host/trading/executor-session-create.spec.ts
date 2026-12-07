import { describe, expect, it } from 'vitest';
import { strategySessionDefaults } from '../../../src/host/trading/executor-session-create.ts';
import { DEFAULT_RISK_LIMITS } from '../../../src/shared/trading/index.ts';

const LIMITS = { ...DEFAULT_RISK_LIMITS, symbolAllowlist: [{ venue: 'binance', ticker: 'BTC/USDT' }] };
const STRATEGY = {
  riskRuleId: 'human-approval',
  riskRuleConfig: { limits: LIMITS },
} as const;

describe('strategySessionDefaults', () => {
  it('derives instruments and risk policy from the strategy', () => {
    expect(strategySessionDefaults({
      strategy: STRATEGY,
      accountInstruments: undefined,
      riskMode: undefined,
      providedPolicies: undefined,
    })).toEqual({
      instruments: [{ venue: 'binance', ticker: 'BTC/USDT' }],
      risk: {
        version: 1,
        value: { mode: 'human-approval', limits: LIMITS },
      },
    });
  });

  it('lets explicit account instruments, riskMode and provided policy win over the strategy', () => {
    expect(strategySessionDefaults({
      strategy: STRATEGY,
      accountInstruments: [{ venue: 'binance', ticker: 'SOL/USDT' }],
      riskMode: 'full-access',
      providedPolicies: {
        risk: { version: 2, value: { limits: { symbolAllowlist: [{ venue: 'binance', ticker: 'ETH/USDT' }] } } },
      },
    })).toEqual({
      instruments: [{ venue: 'binance', ticker: 'SOL/USDT' }],
      risk: {
        version: 2,
        value: { mode: 'full-access', limits: { symbolAllowlist: [{ venue: 'binance', ticker: 'ETH/USDT' }] } },
      },
    });
  });

  it('derives instruments only from allowlist entries of the account venue', () => {
    expect(strategySessionDefaults({
      strategy: {
        riskRuleId: 'full-access',
        riskRuleConfig: {
          limits: {
            ...DEFAULT_RISK_LIMITS,
            symbolAllowlist: [
              { venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT' },
              { venue: 'coinbase', ticker: 'BTC-USD' },
            ],
          },
        },
      },
      accountVenue: 'binance',
      accountInstruments: undefined,
      riskMode: undefined,
      providedPolicies: undefined,
    }).instruments).toEqual([{ venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT' }]);
  });

  it('falls back to full-access and no limits when no strategy is given', () => {
    expect(strategySessionDefaults({
      strategy: undefined,
      accountInstruments: undefined,
      riskMode: undefined,
      providedPolicies: undefined,
    })).toEqual({
      instruments: [],
      risk: { version: 1, value: { mode: 'full-access' } },
    });
  });

  it('keeps an empty strategy allowlist as an empty (unrestricted) instrument list', () => {
    expect(strategySessionDefaults({
      strategy: { riskRuleId: 'full-access', riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: [] } } },
      accountInstruments: undefined,
      riskMode: undefined,
      providedPolicies: undefined,
    }).instruments).toEqual([]);
  });
});
