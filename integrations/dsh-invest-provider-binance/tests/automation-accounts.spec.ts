import { describe, expect, it } from 'vitest';
import type { ExecutorScope, OrderIntent, TradingAccount } from 'dsh-invest';
import { createBinanceExecutor } from '../src/host/binance-spot.ts';
import { createBinanceSpotPaperExecutor } from '../src/host/binance-spot-paper.ts';
import { createBinanceFuturesExecutor } from '../src/host/binance-futures.ts';
import { createBinanceUsdmPaperExecutor } from '../src/host/binance-usdm-paper.ts';
import { createBinanceCoinmExecutor } from '../src/host/binance-coinm.ts';
import { createBinanceCoinmPaperExecutor } from '../src/host/binance-coinm-paper.ts';

const offline = async (): Promise<never> => { throw new Error('unexpected network or credentials'); };
const scope: ExecutorScope = {
  root: '/tmp/binance-offline', now: () => 1_700_000_000_000,
  egress: offline, credentialStore: () => { throw new Error('unexpected credentials'); },
  paper: {
    instrument: async ({ marketType }) => marketType === 'inverse-btc' ? { contractSize: 100 } : undefined,
    bar: async () => ({ at: 1_700_000_000_000, open: 50_000, high: 50_000, low: 50_000, close: 50_000 }),
    funding: async () => [],
  },
};

function fixture(market: string) {
  const id = 'paper:binance:' + market;
  const options = { id, venue: 'binance', scope, now: scope.now };
  const account: TradingAccount = {
    id: 'a1', label: 'paper', mode: 'paper', executorId: id, leverage: 5,
    balance: market === 'inverse-btc' ? 1 : 10_000, defaultRiskRuleId: 'full-access', createdAt: 1, updatedAt: 1,
  };
  const intent = (ticker: string, clientOrderId: string, side: 'buy' | 'sell', qty: number,
    limitPrice: number, reduceOnly = false): OrderIntent => ({
    instrument: { venue: 'binance', ticker, market }, clientOrderId, accountId: 'a1', executorSessionId: 'r1',
    type: 'limit', side, qty, limitPrice, basis: 'test', reduceOnly,
  });
  return { options, account, intent };
}

describe('Binance 自动交易的标的与可用资金', () => {
  it('现货原生代码与标准代码一致，挂单按未成交方向锁资产或现金', async () => {
    const { options, account, intent } = fixture('spot');
    const ex = createBinanceSpotPaperExecutor(options);
    const venue = createBinanceExecutor({ env: {}, fetch: offline });
    expect(venue.canonicalTicker!('btcusdt')).toBe('BTC/USDT');
    expect(ex.canonicalTicker!('BTC/USDT')).toBe('BTC/USDT');
    await ex.place(intent('BTCUSDT', 'open', 'buy', 0.1, 50_000), account);
    await ex.place(intent('BTC/USDT', 'sell', 'sell', 0.04, 51_000), account);
    await ex.place(intent('BTCUSDT', 'buy', 'buy', 0.01, 49_000), account);
    const frozen = await ex.snapshotExecutorSession(account, 'r1');
    expect(frozen.positions[0]).toMatchObject({ qty: 0.1, frozenQty: 0.04, sellableQty: expect.closeTo(0.06, 10) });
    expect(frozen.frozenCash).toBe(490);
    expect(frozen.availableCash).toBe(frozen.cash - 490);
    await ex.cancel(account, 'sell');
    expect((await ex.snapshot(account)).positions[0]?.sellableQty).toBe(0.1);
  });

  it.each(['linear-usdt', 'inverse-btc'])('%s 原生与持仓代码同一标的，仓位与开仓挂单分别计保证金', async (market) => {
    const inverse = market === 'inverse-btc';
    const raw = inverse ? 'BTCUSD_PERP' : 'BTCUSDT';
    const canonical = inverse ? 'BTC/USD:BTC' : 'BTC/USDT:USDT';
    const qty = inverse ? 2 : 0.01;
    const { options, account, intent } = fixture(market);
    const ex = inverse ? createBinanceCoinmPaperExecutor(options) : createBinanceUsdmPaperExecutor(options);
    const venue = (inverse ? createBinanceCoinmExecutor : createBinanceFuturesExecutor)({ env: {}, fetch: offline });
    for (const provider of [ex, venue]) {
      expect(provider.canonicalTicker!(raw)).toBe(canonical);
      expect(provider.canonicalTicker!(canonical.toLowerCase())).toBe(canonical);
      if (inverse) expect(provider.canonicalTicker!('BTCUSD_271231')).toBe('BTC/USD:BTC-271231');
    }
    expect((await ex.snapshot(account)).availableCash).toBe(account.balance);
    await ex.place(intent(raw, 'long', 'buy', qty, 50_000), account);
    await ex.place({ ...intent(raw, 'add', 'buy', qty, 40_000), leverage: 2 }, account);
    await ex.place(intent(canonical, 'close', 'sell', qty, 51_000, true), account);
    const snapshot = await ex.snapshotExecutorSession(account, 'r1');
    const margin = inverse ? 200 / 50_000 / 5 : 500 / 5;
    const frozen = inverse ? 200 / 40_000 / 2 : 400 / 2;
    expect(snapshot.positions[0]?.instrument.ticker).toBe(canonical);
    expect(snapshot.margin).toBeCloseTo(margin, 12);
    expect(snapshot.frozenCash).toBeCloseTo(frozen, 12);
    expect(snapshot.availableCash).toBeCloseTo(snapshot.equity - margin - frozen, 12);
    await ex.cancel(account, 'add');
    expect((await ex.snapshot(account)).availableCash).toBeCloseTo(snapshot.equity - margin, 12);
  });
});
