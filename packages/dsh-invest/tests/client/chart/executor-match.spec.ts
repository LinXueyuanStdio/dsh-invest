import { describe, expect, test } from 'vitest';
import { instrumentOfSymbol, marketHintOfSymbol, matchingExecutors, venueOfSymbol } from '../../../src/client/chart/executor-match.ts';
import type { TradingAccount } from '../../../src/shared/trading/index.ts';
import type { ExecutorInfo } from '../../../src/client/trading-api.ts';

const account = (overrides: Partial<TradingAccount>): TradingAccount => ({
  id: 'a1', label: 'Binance', executorId: 'live:binance:spot', mode: 'live',
  defaultRiskRuleId: 'human-approval', createdAt: 1, updatedAt: 1, ...overrides,
} as TradingAccount);

describe('chart executor matching', () => {
  test('reads provider and instrument out of a chart ticker', () => {
    expect(venueOfSymbol('BINANCE:BTCUSDT')).toBe('binance');
    expect(instrumentOfSymbol('BINANCE:BTCUSDT')).toBe('BTC/USDT');
    expect(instrumentOfSymbol('inverse-btc:BTC/USD:BTC')).toBe('BTC/USD:BTC');
    expect(instrumentOfSymbol('BINANCE:inverse-btc:BTC/USD:BTC')).toBe('BTC/USD:BTC');
    expect(marketHintOfSymbol('inverse-btc:BTC/USD:BTC')).toBe('perp');
    expect(marketHintOfSymbol('BINANCE:inverse-btc:BTC/USD:BTC')).toBe('perp');
    expect(marketHintOfSymbol('BINANCE:BTCUSDT')).toBe('spot');
  });

  test('prefers the live spot executor for a spot ticker and attaches the matching account', () => {
    const executors: ExecutorInfo[] = [
      { id: 'paper:binance:spot', modes: ['paper'], mode: 'paper', market: 'spot', venue: 'binance', kind: 'spot' },
      { id: 'live:binance:spot', modes: ['live'], mode: 'live', market: 'spot', venue: 'binance', kind: 'spot' },
      { id: 'live:binance:usdm', modes: ['live'], mode: 'live', market: 'perp', venue: 'binance', kind: 'perp' },
    ];
    const matches = matchingExecutors(executors, [account({}), account({ id: 'a2', executorId: 'live:binance:usdm' })], 'BINANCE:BTCUSDT');
    expect(matches.map((entry) => entry.executor.id)).toEqual(['live:binance:spot', 'live:binance:usdm', 'paper:binance:spot']);
    expect(matches[0]?.account?.id).toBe('a1');
    expect(matches[1]?.account?.id).toBe('a2');
    expect(matches[2]?.account).toBeUndefined();
  });

  test('prefers perp when the ticker carries a perp market key', () => {
    const executors: ExecutorInfo[] = [
      { id: 'live:binance:spot', modes: ['live'], mode: 'live', market: 'spot', venue: 'binance', kind: 'spot' },
      { id: 'live:binance:usdm', modes: ['live'], mode: 'live', market: 'perp', venue: 'binance', kind: 'perp' },
    ];
    expect(matchingExecutors(executors, [account({ executorId: 'live:binance:spot' }), account({ id: 'a2', executorId: 'live:binance:usdm' })], 'BINANCE:inverse-btc:BTC/USD:BTC')[0]?.executor.id)
      .toBe('live:binance:usdm');
  });

  test('does not cross venues and skips live executors without an account', () => {
    const executors: ExecutorInfo[] = [
      { id: 'live:binance:spot', modes: ['live'], mode: 'live', market: 'spot', venue: 'binance', kind: 'spot' },
      { id: 'live:okx:spot', modes: ['live'], mode: 'live', market: 'spot', venue: 'okx', kind: 'spot' },
    ];
    expect(matchingExecutors(executors, [], 'BINANCE:BTCUSDT')).toEqual([]);
    expect(matchingExecutors([], [], 'BTCUSDT')).toEqual([]);
  });
});
