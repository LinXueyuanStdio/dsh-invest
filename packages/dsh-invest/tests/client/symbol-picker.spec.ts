import { describe, expect, it } from 'vitest';
import { pickerRowsOf } from '../../src/client/symbol-picker.ts';

describe('标的搜索弹窗行', () => {
  it('目录行的 market / assetClass 原样带进弹窗行', () => {
    const rows = pickerRowsOf([
      { ticker: 'BTC/USDT:USDT', market: 'linear-usdt', assetClass: 'crypto', description: 'BTC perp' },
      { ticker: '', market: 'spot' },
      { ticker: '600519', market: 'stock' },
    ], 'binance');
    expect(rows).toEqual([
      {
        venue: 'binance',
        ticker: 'BTC/USDT:USDT',
        name: 'BTC perp',
        assetClass: 'crypto',
        market: 'linear-usdt',
      },
      { venue: 'binance', ticker: '600519', market: 'stock' },
    ]);
  });
});
