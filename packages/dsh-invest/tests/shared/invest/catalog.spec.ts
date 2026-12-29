import { describe, expect, it } from 'vitest';
import {
  catalogSlotId,
  isCatalogField,
  isCatalogStatus,
  splitCatalogSymbol,
  symbolAssetsOf,
} from '../../../src/shared/invest/catalog.ts';

describe('catalog contract', () => {
  it('slot id 保留 venue 的点与 market 的连字符', () => {
    expect(catalogSlotId('ccxt.okx', 'linear-usdt')).toBe('ccxt.okx:linear-usdt');
  });

  it('字段/状态白名单', () => {
    expect(isCatalogField('status')).toBe(true);
    expect(isCatalogField('bogus')).toBe(false);
    expect(isCatalogStatus('trading')).toBe(true);
    expect(isCatalogStatus('open')).toBe(false);
  });

  it('描述里有 BASE / QUOTE 时拆开', () => {
    expect(splitCatalogSymbol('BTCUSDT', 'BTC / USDT', 'crypto'))
      .toEqual({ base: 'BTC', quote: 'USDT' });
  });

  it('只认明确的币对，结算段、简称、紧凑后缀不充当币种', () => {
    expect(symbolAssetsOf({ ticker: 'BTC/USD:BTC', type: 'crypto' })).toEqual({ base: 'BTC', quote: 'USD' });
    expect(symbolAssetsOf({ ticker: 'BTCUSD', description: 'BTC / USD Perpetual' })).toEqual({ base: 'BTC', quote: 'USD' });
    expect(symbolAssetsOf({ ticker: 'ABCUSD', type: 'crypto' })).toEqual({});
    expect(symbolAssetsOf({ ticker: 'ABC', type: 'stock', description: 'A/B' })).toEqual({});
    expect(symbolAssetsOf({ ticker: 'BTC/USD', base: 'ETH' })).toEqual({ base: 'ETH' });
  });

  it('股票/ETF 不按计价币后缀拆', () => {
    expect(splitCatalogSymbol('600519', '贵州茅台', 'stock'))
      .toEqual({ base: '600519', quote: '', name: '贵州茅台' });
  });
});
