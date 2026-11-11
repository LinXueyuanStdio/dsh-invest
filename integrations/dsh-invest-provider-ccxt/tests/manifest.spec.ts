import { describe, expect, it } from 'vitest';
import { ccxtLongTailManifests, ccxtManifests, ccxtMarketDecl, ccxtSymbolGrammar } from '../src/shared/manifest.ts';

describe('ccxtMarketDecl', () => {
  it('spot / linear / inverse', () => {
    expect(ccxtMarketDecl('spot')).toMatchObject({ family: 'spot' });
    expect(ccxtMarketDecl('linear-usdc')).toMatchObject({
      family: 'perp', contract: { margin: 'linear', settle: 'USDC' },
    });
    expect(ccxtMarketDecl('inverse-btc')).toMatchObject({
      family: 'perp', contract: { margin: 'inverse', settle: 'BTC' },
    });
    expect(() => ccxtMarketDecl('any')).toThrow(/market/i);
  });
});

describe('ccxtManifests', () => {
  it('五条 curated：id 与市场身份', () => {
    const manifests = ccxtManifests();
    expect(manifests.map((one) => one.id)).toEqual(['coinbase', 'hyperliquid', 'okx', 'bybit', 'kraken']);
    expect(manifests[1]!.markets[0]).toMatchObject({
      family: 'perp', contract: { margin: 'linear', settle: 'USDC' },
    });
  });

  it('Coinbase 的 360（6h）进入 caps，不被静默丢掉', () => {
    const coinbase = ccxtManifests().find((one) => one.id === 'coinbase')!;
    expect(coinbase.facets.history!.caps.timeframes).toContain('6h');
    expect(coinbase.facets.history!.caps.timeframes).toEqual(['1m', '5m', '15m', '60m', '6h', '1d']);
  });

  it('只有 Hyperliquid 有 stream；connKey 按 symbol + timeframe 分开', () => {
    const manifests = ccxtManifests();
    const hyper = manifests.find((one) => one.id === 'hyperliquid')!;
    expect(hyper.facets.stream).toBeDefined();
    expect(manifests.filter((one) => one.id !== 'hyperliquid').every((one) => one.facets.stream === undefined)).toBe(true);
    const spec = (timeframe: '1m' | '1d') => ({
      key: 'x',
      series: { venue: 'hyperliquid', family: 'perp' as const, symbol: 'BTC/USDC:USDC', timeframe },
      channel: 'bars' as const,
    });
    expect(hyper.facets.stream!.caps.connKey(spec('1m'))).toBe('hyperliquid#BTC/USDC:USDC#1');
    expect(hyper.facets.stream!.caps.connKey(spec('1d'))).toBe('hyperliquid#BTC/USDC:USDC#D');
  });
});

describe('ccxtSymbolGrammar', () => {
  const matches = (market: string) => (ticker: string) => {
    const grammar = ccxtSymbolGrammar(market);
    return 'matches' in grammar ? grammar.matches(ticker) : grammar.includes(ticker);
  };
  it('spot/perp 的语法互斥', () => {
    expect(matches('spot')('BTC/USDT')).toBe(true);
    expect(matches('spot')('BTC/USDT:USDT')).toBe(false);
    expect(matches('linear-usdt')('BTC/USDT:USDT')).toBe(true);
    expect(matches('linear-usdt')('BTC/USDT')).toBe(false);
  });
});

describe('ccxtLongTailManifests', () => {
  it('全部市场可表达才迁；否则整条留在 legacy', () => {
    const okInfo = { id: 'gate', marketTypes: ['spot', 'linear-usdt'], hasFetchOHLCV: true, timeframes: ['1m', '1d'] };
    const badInfo = { id: 'weird', marketTypes: ['linear'], hasFetchOHLCV: true, timeframes: ['1m'] };
    const { manifests, legacy } = ccxtLongTailManifests([okInfo, badInfo] as never);
    expect(manifests.map((one) => one.id)).toEqual(['gate']);
    expect(manifests[0]!.markets.map((one) => one.family)).toEqual(['perp', 'spot']);
    expect(manifests[0]!.facets.lake).toBeDefined();
    expect(manifests[0]!.facets.lake!.caps).toMatchObject({ markets: ['linear-usdt', 'spot'], kinds: ['trade'] });
    expect(legacy.map((one) => one.id)).toEqual(['weird']);
  });
});
