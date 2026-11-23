import { describe, expect, it, vi } from 'vitest';
import { composeStreamFacets } from '../../../../src/host/invest/hub/compose.ts';
import type { StreamFacet } from '../../../../src/shared/invest/manifest.ts';
import type { StreamSpec } from '../../../../src/shared/invest/stream.ts';

const spec = (channel: StreamSpec['channel'], key: string = channel): StreamSpec => ({
  key,
  series: { venue: 'x', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m' },
  channel,
});

function facet(channels: StreamFacet['caps']['channels'], marker: string): StreamFacet {
  return {
    caps: { channels, markets: ['spot'], unwatch: true, connKey: (one) => `${marker}#${one.channel}` },
    connect: vi.fn(async () => ({
      ready: Promise.resolve(),
      subscribe: () => {},
      frames: (async function* () {})(),
      close: async () => {},
    })),
  };
}

describe('composeStreamFacets', () => {
  it('并集通道；每个通道的 connKey 落到自己的实现', () => {
    const primary = facet(['bars'], 'bars');
    const fallback = facet(['orderbook'], 'depth');
    const composed = composeStreamFacets(primary, fallback);

    expect(composed.caps.channels).toEqual(['bars', 'orderbook']);
    expect(composed.caps.connKey(spec('bars'))).toBe('bars#bars');
    expect(composed.caps.connKey(spec('orderbook'))).toBe('depth#orderbook');
  });

  it('按 spec 的通道选择 connect 实现', async () => {
    const primary = facet(['bars'], 'bars');
    const fallback = facet(['orderbook'], 'depth');
    const composed = composeStreamFacets(primary, fallback);

    await composed.connect({ connKey: 'bars#bars', venue: 'x', specs: [spec('bars')], port: {} as never, signal: new AbortController().signal });
    expect(primary.connect).toHaveBeenCalledTimes(1);
    expect(fallback.connect).not.toHaveBeenCalled();

    await composed.connect({ connKey: 'depth#orderbook', venue: 'x', specs: [spec('orderbook')], port: {} as never, signal: new AbortController().signal });
    expect(fallback.connect).toHaveBeenCalledTimes(1);
  });

  it('一条连接混用两个实现或未知通道都拒绝', async () => {
    const composed = composeStreamFacets(facet(['bars'], 'bars'), facet(['orderbook'], 'depth'));
    await expect(composed.connect({
      connKey: 'mix', venue: 'x', specs: [spec('bars'), spec('orderbook', 'ob')], port: {} as never, signal: new AbortController().signal,
    })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(composed.connect({
      connKey: 'x', venue: 'x', specs: [spec('trades')], port: {} as never, signal: new AbortController().signal,
    })).rejects.toMatchObject({ code: 'not-covered' });
  });
});
