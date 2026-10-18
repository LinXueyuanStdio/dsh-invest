import { describe, expect, it } from 'vitest';
import { createPaperExecutor } from '../../../src/host/trading/paper.ts';
import { DEFAULT_RISK_LIMITS, parseAccount, type OrderIntent, type TradingAccount } from '../../../src/shared/trading/index.ts';

function account(id = 'a1', balance = 1000): TradingAccount {
  const parsed = parseAccount({
    id, label: id, executorId: 'paper', mode: 'paper', balance,
    limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'] },
  });
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
}

function intent(overrides: Partial<OrderIntent> = {}): OrderIntent {
  return {
    clientOrderId: 'c1', runId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT',
    side: 'buy', type: 'limit', qty: 0.01, limitPrice: 60000, basis: 'sig',
    ...overrides,
  };
}

describe('paper executor', () => {
  it('fills a buy deterministically and updates cash/position', async () => {
    const paper = createPaperExecutor({ now: () => 1000 });
    const fill = await paper.place(intent(), account());
    expect(fill).toMatchObject({ clientOrderId: 'c1', qty: 0.01, price: 60000, notional: 600 });
    expect(paper.cash('a1')).toBe(400);
    expect(paper.positions('a1')).toEqual([{ instrumentId: 'BTC/USDT', qty: 0.01, avgPrice: 60000 }]);
  });

  it('averages a second buy and handles unknown cash', async () => {
    const paper = createPaperExecutor();
    await paper.place(intent(), account());
    await paper.place(intent({ clientOrderId: 'c2', qty: 0.01, limitPrice: 30000 }), account());
    expect(paper.positions('a1')).toEqual([{ instrumentId: 'BTC/USDT', qty: 0.02, avgPrice: 45000 }]);
    expect(paper.cash('missing')).toBe(10000);
  });

  it('sells the whole position and removes it', async () => {
    const paper = createPaperExecutor();
    await paper.place(intent(), account());
    await paper.place(intent({ clientOrderId: 'c2', side: 'sell', qty: 0.01 }), account());
    expect(paper.positions('a1')).toEqual([]);
  });

  it('returns the first fill for a duplicate clientOrderId', async () => {
    const paper = createPaperExecutor();
    const first = await paper.place(intent(), account());
    const second = await paper.place(intent(), account());
    expect(second).toEqual(first);
    expect(paper.cash('a1')).toBe(400);
    expect(paper.positions('a1')).toHaveLength(1);
  });

  it('rejects insufficient funds and disallowed symbols', async () => {
    const paper = createPaperExecutor();
    await expect(paper.place(intent({ qty: 1 }), account('a1', 1000))).rejects.toThrow('insufficient-funds');
    await expect(paper.place(intent({ instrumentId: 'ETH/USDT' }), account())).rejects.toThrow('instrument-not-tradable');
  });

  it('sells down a position and rejects overselling', async () => {
    const paper = createPaperExecutor();
    await paper.place(intent(), account());
    const sell = await paper.place(intent({ clientOrderId: 'c2', side: 'sell', qty: 0.004 }), account());
    expect(sell.notional).toBe(240);
    expect(paper.positions('a1')).toEqual([{ instrumentId: 'BTC/USDT', qty: 0.006, avgPrice: 60000 }]);
    await expect(paper.place(intent({ clientOrderId: 'c3', side: 'sell', qty: 1 }), account())).rejects.toThrow('insufficient-position');
  });

  it('cancel is false for immediately filled paper orders; reset clears state', async () => {
    const paper = createPaperExecutor();
    await paper.place(intent(), account());
    await expect(paper.cancel('c1')).resolves.toBe(false);
    await expect(paper.cancel('missing')).resolves.toBe(false);
    paper.reset('a1', 2000);
    expect(paper.cash('a1')).toBe(2000);
    expect(paper.positions('a1')).toEqual([]);
  });
});
