/**
 * 交易对归一化、别名匹配与 venue 判定。
 *
 * @module tests/symbol
 */

import { describe, expect, test } from 'vitest';
import {
  cryptoPairOf,
  isCryptoVenue,
  matchesHeadline,
  PATTERN_CACHE_LIMIT,
  patternCacheSize,
  termsFor,
} from '../src/host/symbol.ts';

describe('cryptoPairOf', () => {
  test('裸写法 / 斜杠写法 / 带 venue 的写法都归一到同一对', () => {
    expect(cryptoPairOf('BTCUSDT')).toEqual({ symbol: 'BTCUSDT', base: 'BTC', quote: 'USDT' });
    expect(cryptoPairOf('BTC/USDT')).toEqual({ symbol: 'BTCUSDT', base: 'BTC', quote: 'USDT' });
    expect(cryptoPairOf('BTC/USDT:USDT')).toEqual({ symbol: 'BTCUSDT', base: 'BTC', quote: 'USDT' });
    expect(cryptoPairOf('BINANCE:BTCUSDT')).toEqual({ symbol: 'BTCUSDT', base: 'BTC', quote: 'USDT' });
    expect(cryptoPairOf('BINANCE.HOST:BTCUSDT')).toEqual({ symbol: 'BTCUSDT', base: 'BTC', quote: 'USDT' });
  });

  test('大小写不敏感,长报价后缀优先', () => {
    expect(cryptoPairOf('btc/usdt')).toEqual({ symbol: 'BTCUSDT', base: 'BTC', quote: 'USDT' });
    expect(cryptoPairOf('BTCFDUSD')).toEqual({ symbol: 'BTCFDUSD', base: 'BTC', quote: 'FDUSD' });
    expect(cryptoPairOf('ETHBTC')).toEqual({ symbol: 'ETHBTC', base: 'ETH', quote: 'BTC' });
  });

  test('合约乘数前缀保留在 base 里(别名匹配时再剥)', () => {
    expect(cryptoPairOf('1000SHIBUSDT')?.base).toBe('1000SHIB');
  });

  test('拒绝 A 股、美股、港股与不成对的代码', () => {
    for (const ticker of [
      '600519', '000001', '000001.SZ', 'AAPL', '700.HK', 'BRK.B',
      '', '   ', 'BTC', 'BTC USDT', 'BTC-USD', 'BTC/USDT/USDC',
    ]) {
      expect(cryptoPairOf(ticker), ticker).toBeUndefined();
    }
  });
});

describe('matchesHeadline', () => {
  test('代码与别名都不区分大小写', () => {
    expect(matchesHeadline('Bitcoin Tops $80K', 'BTC')).toBe(true);
    expect(matchesHeadline('BTC tops $80K', 'BTC')).toBe(true);
    expect(matchesHeadline('bitcoin tops $80K', 'BTC')).toBe(true);
    expect(matchesHeadline('Ethereum Upgrade', 'ETH')).toBe(true);
    expect(matchesHeadline('Ether rallies', 'ETH')).toBe(true);
    expect(matchesHeadline('Solana high', 'SOL')).toBe(true);
    expect(matchesHeadline('Ripple wins', 'XRP')).toBe(true);
  });

  test('按词边界,不把常见词误当成代码', () => {
    expect(matchesHeadline('Solution architecture for banks', 'SOL')).toBe(false);
    expect(matchesHeadline('The Fed holds rates', 'BTC')).toBe(false);
    expect(matchesHeadline('BTCUSDT pair listed', 'BTC')).toBe(false);
  });

  test('多词别名与合约乘数前缀', () => {
    expect(matchesHeadline('Bitcoin Cash rallies', 'BCH')).toBe(true);
    expect(matchesHeadline('Shiba Inu burns tokens', '1000SHIB')).toBe(true);
    expect(termsFor('1000SHIB')).toContain('SHIB');
    expect(termsFor('XBT')).toContain('Bitcoin');
  });
});

describe('isCryptoVenue', () => {
  test('已知加密交易所与 ccxt 长尾', () => {
    for (const venue of ['binance', 'binance', 'binance-testnet', 'coinbase', 'gate', 'kucoin', 'some-new-exchange']) {
      expect(isCryptoVenue(venue), venue).toBe(true);
    }
  });

  test('已知传统市场一律排除', () => {
    for (const venue of ['tencent', 'eastmoney', 'sse', 'szse', 'fmp', 'longbridge', 'nasdaq', '']) {
      expect(isCryptoVenue(venue), venue).toBe(false);
    }
  });
});

describe('正则缓存有界', () => {
  test('看过超过上限的标的后，缓存条目不超过上限', () => {
    for (let index = 0; index < PATTERN_CACHE_LIMIT + 50; index += 1) {
      matchesHeadline(`Asset ${index}`, `TESTASSET${index}`);
    }
    expect(patternCacheSize()).toBeLessThanOrEqual(PATTERN_CACHE_LIMIT);
  });

  test('淘汰后重新匹配仍然正确（缓存不是正确性来源）', () => {
    // 上面已经把这个 term 挤出缓存；再匹配必须重新建 pattern 并给出正确结果。
    expect(matchesHeadline('TESTASSET0 is up', 'TESTASSET0')).toBe(true);
    expect(matchesHeadline('TESTASSET1 is up', 'TESTASSET0')).toBe(false);
  });
});
