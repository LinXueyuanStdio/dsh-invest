import { describe, expect, it } from 'vitest';
import { longbridgeManifests } from '../src/shared/manifest.ts';

describe('longbridgeManifests', () => {
  it('单市场 stock + history；没有 catalog/stream', () => {
    const [manifest] = longbridgeManifests();
    expect(manifest!.id).toBe('longbridge');
    expect(manifest!.assetClass).toBe('equity');
    expect(manifest!.marketType).toBe('stock');
    expect(manifest!.markets).toHaveLength(1);
    expect(manifest!.markets[0]!.family).toBe('stock');
    expect(manifest!.facets.history).toBeDefined();
    expect(manifest!.facets.catalog).toBeUndefined();
    expect(manifest!.facets.stream).toBeUndefined();
    expect(manifest!.defaultInstrument).toBe('LONGBRIDGE.HOST:700.HK');
  });

  it('周期表映射为契约写法，页面 1000，adjust 只有 none', () => {
    const caps = longbridgeManifests()[0]!.facets.history!.caps;
    expect(caps.timeframes).toEqual(['1m', '5m', '15m', '30m', '60m', '4h', '1d', '1w', '1M']);
    expect(caps.pageSize).toBe(1000);
    expect(caps.adjust).toEqual(['none']);
  });
});
