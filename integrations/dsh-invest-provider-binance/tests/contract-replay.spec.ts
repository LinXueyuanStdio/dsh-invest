import { describe, expect, it, vi } from 'vitest';
import { binanceContractReplay } from '../src/host/contract-market.ts';
import { contractReplay, marginConfig, type MarkMinute } from '../src/host/contract-replay.ts';

const start = Date.UTC(2025, 0, 15);
const minute = 60000;
const config = {
  leverage: 5, makerBps: 2, takerBps: 5,
  tiers: [{ cap: 100, maintenanceBps: 50, maxLeverage: 50 },
    { cap: 1000000, maintenanceBps: 100, maxLeverage: 20 }],
};
const rules = { inverse: true, face: 10, tick: 0.01, symbol: 'TEST', currency: 'TEST',
  lot: 1, minQty: 1, maxQty: 10000, minNotional: 5 };
function marks(...prices: number[]): MarkMinute[] {
  return prices.map((open, i) => ({ time: start + i * minute, open, high: open, low: open, close: open }));
}
const order = (quantity: number, price: number) => ({ quantity, price });

describe('单标的单向全仓', () => {
  it('挂单按主动方向和价格优先分配一次，同价不成交，币本位按原始张数', () => {
    const { match } = contractReplay(rules, config, marks(40), minute);
    const low = { side: 'buy' as const, limit: 39, qty: 4, priority: 1 };
    const high = { ...low, limit: 40, priority: 2 };
    const tick = { timestamp: start, amount: 1.25, contracts: 5, side: 'sell' as const, price: 38 };
    expect(match([low, high], { ...tick, price: 40 }).size).toBe(0);
    const take = { ...high, aggressive: true };
    expect(match([take], tick).get(take)).toEqual({ price: 38, qty: 4, maker: false });
    expect(match([low, high], { ...tick, side: 'buy' }).size).toBe(0);
    expect([...match([low, high], tick)]).toEqual([
      [high, { maker: true, qty: 4, price: 40 }],
      [low, { maker: true, qty: 1, price: 39 }],
    ]);
  });

  it('止损限价跳过限价后挂起，回穿按 maker 成交，止损市价按跳空后的价格成交', () => {
    const { match } = contractReplay(rules, config, marks(40), minute);
    const stop = { side: 'sell' as const, stop: 40, qty: 1, priority: 1 };
    const conditional = { ...stop, limit: 39 };
    const tick = { timestamp: start, amount: 1, contracts: 2, side: 'buy' as const, price: 38 };
    expect(match([conditional], tick).size).toBe(0);
    expect(match([conditional], { ...tick, price: 39 }).size).toBe(0);
    expect(match([conditional], { ...tick, price: 41 }).get(conditional)).toEqual({ price: 39, qty: 1, maker: true });
    expect(match([stop], tick).get(stop)).toEqual({ price: 38, qty: 1, maker: false });
  });

  it('反向加仓用调和平均成本，部分减仓按比例分摊费用，反手后空头收资金费', () => {
    const data = marks(40, 50, 48, 45, 42, 41);
    data[4]!.funding = { time: start + 4 * minute, rate: 0.001, mark: 42 };
    const account = contractReplay(rules, marginConfig(config), data, minute).start(100);
    account.advance(start, [order(20, 40)]);
    const added = account.advance(start + minute, [order(20, 50)]);
    expect(added.entry).toBeCloseTo(400 / 9, 10);
    expect(added.initial).toBeCloseTo(1.6, 10);
    expect(added.unrealized).toBeCloseTo(1, 10);
    const partial = account.advance(start + 2 * minute, [order(-10, 48)]);
    expect(partial.entry).toBe(added.entry);
    expect(account.result.trades[0]!.profit).toBeCloseTo(2.25 - 100 / 48 - (2.25 + 100 / 48) * 0.0005, 10);
    const reversed = account.advance(start + 3 * minute, [order(-30, 45), order(-100, 45)]);
    expect(reversed.quantity).toBe(-100);
    expect(reversed.entry).toBe(45);
    const funding = account.advance(start + 4 * minute, []);
    expect(funding.wallet - reversed.wallet).toBeCloseTo(1 / 42, 10);
    const flat = account.advance(start + 5 * minute, [order(100, 41)]);
    expect(flat.initial).toBe(0);
    expect(flat.maintenance).toBe(0);
    expect(flat.equity).toBeCloseTo(100 + account.result.trades.reduce((n, t) => n + t.profit, 0), 10);
  });

  it('反手与结算同毫秒向旧仓收费，结算晚于成交则向新仓收费', () => {
    for (const offset of [0, 1]) {
      const data = marks(40, 40);
      const time = start + minute + offset;
      data[1]!.funding = { time, rate: 0.001, mark: 40 };
      const book = contractReplay(rules, config, data, minute).start(100);
      book.advance(start, [order(20, 40)]);
      book.advance(start + minute, [order(-20, 40), order(-40, 40)]);
      expect(book.result.contract.funding).toBeCloseTo(offset ? 0.01 : -0.005, 10);
      expect(book.result.contract.events.find(e => e.kind === 'funding')?.time).toBe(time);
    }
  });

  it('线性空头强平价跨档，按标记价极值停止，不执行后续成交', () => {
    const data = marks(90, 100, 150);
    data[1]!.high = 140;
    const account = contractReplay({ ...rules, inverse: false, face: 1 }, config, data, minute).start(40);
    const entry = account.advance(start, [order(-1, 90)]);
    expect(entry.liquidationPrice).toBeCloseTo((40 - 0.045 + 90 + 0.5) / 1.01, 9);
    const risk = account.advance(start + minute, []);
    expect(risk.maintenance).toBeCloseTo(0.9);
    expect(account.result.contract.risk).toMatchObject({ phase: 'extreme', minute: start + minute });
    expect(account.result.trades).toEqual([]);
    expect(() => account.advance(start + 2 * minute, [order(1, 150)])).toThrow();
  });

  it('同一分钟减仓不能掩盖标记价格触发的全仓风险', () => {
    const data = marks(40, 40);
    data[1]!.low = 30;
    const book = contractReplay(rules, config, data, minute).start(6);
    book.advance(start, [order(100, 40)]);
    book.advance(start + minute, [{ ...order(-100, 41), time: start + minute + 2000 }]);
    expect(book.result.contract.risk?.minute).toBe(start + minute);
    expect(book.result.trades).toEqual([]);
  });

  it('分钟内触发，不能用大周期最后的收盘价掩盖', () => {
    const data = marks(40, 40, 41);
    data[1]!.low = 30;
    const account = contractReplay(rules, config, data, 3 * minute).start(6);
    const result = account.advance(start, [order(100, 40)]);
    expect(result.mark).toBe(30);
    expect(account.result.contract.risk?.minute).toBe(start + minute);
  });

  it('拒绝非整张、保证金不足、超档与越级杠杆', () => {
    const replay = contractReplay(rules, config, marks(40), minute);
    expect(() => replay.start(1).advance(start, [order(1.5, 40)])).toThrow('步长');
    expect(() => replay.start(5).advance(start, [order(100, 40)])).toThrow('保证金不足');
    expect(() => marginConfig(undefined)).toThrow('明确指定');
    expect(() => marginConfig({ ...config, tiers: config.tiers.slice().reverse() })).toThrow('档位');
    const high = contractReplay(rules, { ...config, leverage: 30 }, marks(40), minute);
    expect(() => high.start(1000).advance(start, [order(500, 40)])).toThrow('杠杆');
    const limited = contractReplay(rules, { ...config, tiers: config.tiers.slice(0, 1) }, marks(40), minute);
    expect(() => limited.start(1000).advance(start, [order(500, 40)])).toThrow('超出');
  });

  it('缺分钟标记价、缺整期资金费时阻断，现货不访问合约行情', async () => {
    const query = { market: 'inverse-btc', ticker: 'AVAX/USD:AVAX', from: start,
      to: start + 540 * minute, step: minute, margin: config };
    const fetchJson = vi.fn(async (url: string) => ({
      status: 200, body: url.includes('exchangeInfo') ? { symbols: [{
        symbol: 'AVAXUSD_PERP', contractType: 'PERPETUAL', contractSize: 10, marginAsset: 'AVAX',
        filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01' }, { filterType: 'LOT_SIZE', stepSize: 1, minQty: 1, maxQty: 1000 }],
      }] } : [],
    }));
    const port = { fetchJson };
    expect(await binanceContractReplay({ ...query, market: 'spot' }, port)).toBeUndefined();
    expect(fetchJson).not.toHaveBeenCalled();
    await expect(binanceContractReplay(query, port)).rejects.toThrow('标记价格');
    const full = async (url: string) => url.includes('markPriceKlines')
      ? { status: 200, body: Array.from({ length: 540 }, (_, i) => [start + i * minute, 40, 40, 40, 40]) }
      : fetchJson(url);
    await expect(binanceContractReplay(query, { fetchJson: full })).rejects.toThrow('资金费');
  });
});
