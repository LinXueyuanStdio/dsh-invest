import { describe, expect, it } from 'vitest';
import type { StreamSpec } from 'dsh-invest';
import { binanceManifests, binanceVelaOf } from '../src/shared/manifest.ts';

const spec = (venue: string, symbol = 'BTCUSDT'): StreamSpec => ({
  key: 't1',
  series: { venue, family: 'spot', symbol, timeframe: '1m' },
  channel: 'bars',
});

describe('binanceManifests', () => {
  it('三条行情源各一份 manifest，都带 catalog/history/stream；COIN-M 只有 lake/execution', () => {
    const manifests = binanceManifests();
    expect(manifests.map((one) => one.id)).toEqual(['binance', 'binancefutures', 'binancecoinm', 'binance-testnet']);
    const coinm = manifests.find((one) => one.id === 'binancecoinm')!;
    expect(coinm.facets.lake).toBeDefined();
    expect(coinm.facets.history).toBeUndefined();
    for (const manifest of manifests.filter((one) => one.id !== 'binancecoinm')) {
      expect(manifest.facets.catalog).toBeDefined();
      expect(manifest.facets.history).toBeDefined();
      expect(manifest.facets.stream).toBeDefined();
      expect(manifest.facets.snapshot).toBeDefined();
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
    for (const manifest of binanceManifests().filter((one) => one.id !== 'binancecoinm')) {
      expect(manifest.facets.stream!.caps.connKey(spec(manifest.id))).toBe(`${manifest.id}#public`);
      expect(manifest.facets.stream!.caps.channels).toEqual(['bars']);
    }
  });

  it('snapshot 切面读取走上游端口并解析 ticker', async () => {
    const [spot] = binanceManifests();
    const page = await spot!.facets.snapshot!.read({
      fetchJson: async () => ({
        status: 200,
        body: [{ symbol: 'BTCUSDT', lastPrice: '100', priceChangePercent: '1.5', quoteVolume: '9' }],
      }),
    });
    expect(page.tickers).toEqual([{ ticker: 'BTCUSDT', price: 100, changePct: 1.5, quoteVolume: 9 }]);
    expect(page.asOf).toBeGreaterThan(0);
  });
});
