import { describe, expect, it } from 'vitest';
import { ccxtLongTailManifests, ccxtManifests, ccxtMarketDecl, ccxtSymbolGrammar } from '../src/shared/manifest.ts';

/** 长尾 manifest 的假发现结果;`has` 只声明这里测得到的那几个方法。 */
function infoOf(id: string, marketTypes: readonly string[], has: Record<string, boolean> = {}) {
  return {
    id,
    marketTypes,
    hasFetchOHLCV: true,
    timeframes: ['1m', '1d'],
    has,
  };
}

/** 一个市场声明 → 规范 marketKey(测试里只用来断言,不引生产代码)。 */
function keyOf(market: { family: string; contract?: { margin: string; settle: string } }): string {
  return market.family === 'spot' ? 'spot' : `${market.contract!.margin}-${market.contract!.settle.toLowerCase()}`;
}

describe('ccxtMarketDecl', () => {
  it('spot / 显式 settle 的永续', () => {
    expect(ccxtMarketDecl('spot')).toMatchObject({ family: 'spot' });
    expect(ccxtMarketDecl('linear-usdc')).toMatchObject({
      family: 'perp', contract: { margin: 'linear', settle: 'USDC' },
    });
    expect(ccxtMarketDecl('inverse-btc')).toMatchObject({
      family: 'perp', contract: { margin: 'inverse', settle: 'BTC' },
    });
    expect(() => ccxtMarketDecl('any')).toThrow(/market/i);
  });

  it('settle 未知时不含糊：不产出 linear-usdt / inverse-btc', () => {
    expect(() => ccxtMarketDecl('linear')).toThrow(/settle/i);
    expect(() => ccxtMarketDecl('inverse')).toThrow(/settle/i);
    // resolvedMarketTypes 已把 `-unknown` 折成族名,这里守住“折过也不再猜”。
    expect(() => ccxtMarketDecl('linear-unknown')).toThrow(/settle/i);
  });

  it('future / option 是显式能力边界：不注册', () => {
    expect(() => ccxtMarketDecl('future-usdt')).toThrow(/future/i);
    expect(() => ccxtMarketDecl('option-usdt')).toThrow(/option/i);
    expect(() => ccxtSymbolGrammar('future-usdt')).toThrow(/future/i);
    expect(() => ccxtSymbolGrammar('option-usdt')).toThrow(/option/i);
  });
});

describe('ccxtManifests', () => {
  it('五条 curated：id 与市场身份（都有显式 market，不受 settle 规则影响）', () => {
    const manifests = ccxtManifests();
    expect(manifests.map((one) => one.id)).toEqual(['coinbase', 'hyperliquid', 'okx', 'bybit', 'kraken']);
    expect(manifests.map((one) => keyOf(one.markets[0]!))).toEqual([
      'spot', 'linear-usdc', 'spot', 'spot', 'spot',
    ]);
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
  it('缺 settle 的 linear 不产出 linear-usdt；同 venue 的 spot 保留', () => {
    const manifests = ccxtLongTailManifests([infoOf('gate', ['spot', 'linear', 'inverse'])] as never);
    expect(manifests.map((one) => one.id)).toEqual(['gate']);
    expect(manifests[0]!.markets.map(keyOf)).toEqual(['spot']);
    expect(manifests[0]!.facets.lake!.caps).toMatchObject({ markets: ['spot'], kinds: ['trade'] });
  });

  it('能表达的市场逐个保留；future / option 跳过但带走同 venue 的 spot/perp', () => {
    const manifests = ccxtLongTailManifests([
      infoOf('mixed', ['spot', 'linear-usdt', 'inverse', 'future-usdt', 'option-usdt'], { createOrder: true }),
    ] as never);
    expect(manifests.map((one) => one.id)).toEqual(['mixed']);
    expect(manifests[0]!.markets.map(keyOf)).toEqual(['linear-usdt', 'spot']);
    // 湖驱动只服务已声明的市场,不再把粗 `inverse` / future / option 塞回去。
    expect(manifests[0]!.facets.lake!.caps.markets).toEqual(['linear-usdt', 'spot']);
    expect(manifests[0]!.facets.execution!.caps.markets).toEqual(['linear-usdt', 'spot']);
  });

  it('一个市场都表达不出的 venue 不注册', () => {
    const manifests = ccxtLongTailManifests([
      infoOf('weird', ['option-btc']),
      infoOf('nosettle', ['linear-unknown', 'inverse-unknown']),
      infoOf('has-spot', ['spot']),
    ] as never);
    expect(manifests.map((one) => one.id)).toEqual(['has-spot']);
  });

  it('execution methods 只声明 has 里真的有的方法', () => {
    const manifests = ccxtLongTailManifests([
      infoOf('trader', ['spot'], {
        createOrder: true,
        cancelOrder: true,
        fetchBalance: true,
        fetchPositions: false,
        fetchOrders: false,
        fetchMyTrades: false,
        setLeverage: false,
        setMarginMode: false,
      }),
    ] as never);
    expect(manifests[0]!.facets.execution!.caps.methods).toEqual(['createOrder', 'cancelOrder', 'fetchBalance']);
  });

  it('一个执行方法都没有时不注册 execution 切面（核心拒收空 methods）', () => {
    const manifests = ccxtLongTailManifests([infoOf('data-only', ['spot'])] as never);
    expect(manifests[0]!.facets.catalog).toBeDefined();
    expect(manifests[0]!.facets.execution).toBeUndefined();
  });
});
