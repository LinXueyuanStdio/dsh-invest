import { describe, expect, it } from 'vitest';
import { ccxtManifests, ccxtMarketDecl } from '../src/shared/manifest.ts';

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
});
