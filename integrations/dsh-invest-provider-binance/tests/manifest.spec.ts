import { describe, expect, it } from 'vitest';
import type { StreamSpec } from 'dsh-invest';
import { binanceManifests, binanceVelaOf } from '../src/shared/manifest.ts';

const spec = (venue: string, symbol = 'BTCUSDT'): StreamSpec => ({
  key: 't1',
  series: { venue, family: 'spot', symbol, timeframe: '1m' },
  channel: 'bars',
});

describe('binanceManifests', () => {
  it('三条源各一份 manifest，都带 catalog/history/stream', () => {
    const manifests = binanceManifests();
    expect(manifests.map((one) => one.id)).toEqual(['binance', 'binancefutures', 'binance-testnet']);
    for (const manifest of manifests) {
      expect(manifest.facets.catalog).toBeDefined();
      expect(manifest.facets.history).toBeDefined();
      expect(manifest.facets.stream).toBeDefined();
      expect(manifest.markets).toHaveLength(1);
    }
  });

  it('周期表含 4h；永续市场是 linear-usdt', () => {
    const [spot, futures] = binanceManifests();
    expect(spot!.facets.history!.caps.timeframes).toContain('4h');
    expect(spot!.facets.history!.caps.timeframes).toContain('1m');
    expect(spot!.facets.history!.caps.adjust).toEqual(['none']);
    expect(futures!.markets[0]!.family).toBe('perp');
    expect(futures!.markets[0]!.contract).toEqual({ margin: 'linear', settle: 'USDT' });
    expect(binanceVelaOf('4h')).toBe('240');
  });

  it('stream 的 connKey 是 venue 级 public，同一连接装多条频道', () => {
    for (const manifest of binanceManifests()) {
      expect(manifest.facets.stream!.caps.connKey(spec(manifest.id))).toBe(`${manifest.id}#public`);
      expect(manifest.facets.stream!.caps.channels).toEqual(['bars']);
    }
  });
});
