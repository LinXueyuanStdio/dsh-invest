import { describe, expect, it } from 'vitest';
import { approvalMatches } from '../../../src/host/trading/routes.ts';
import type { OrderIntent } from '../../../src/shared/trading/index.ts';

const base = { executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy' as const, qty: 1 };

describe('approvalMatches', () => {
  it('matches a market approval only against the same market reference', () => {
    const approved = { ...base, type: 'market' as const, referencePrice: 60000 };
    const market: OrderIntent = { clientOrderId: 'c1', executorSessionId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 1, referencePrice: 60000, basis: 'sig' };
    expect(approvalMatches(approved, market, 'r1')).toBe(true);
    expect(approvalMatches(approved, { ...market, referencePrice: 61000 }, 'r1')).toBe(false);
  });

  it('matches an old limit approval without a type and rejects a type swap', () => {
    const approved = { ...base, limitPrice: 100 };
    const limit: OrderIntent = { clientOrderId: 'c1', executorSessionId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT', side: 'buy', type: 'limit', qty: 1, limitPrice: 100, basis: 'sig' };
    expect(approvalMatches(approved, limit, 'r1')).toBe(true);
    expect(approvalMatches(approved, { ...limit, type: 'market', referencePrice: 100 }, 'r1')).toBe(false);
    expect(approvalMatches(approved, { ...limit, qty: 2 }, 'r1')).toBe(false);
    expect(approvalMatches(approved, limit, 'r2')).toBe(false);
  });
});
