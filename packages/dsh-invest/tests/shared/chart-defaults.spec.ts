import { describe, expect, it } from 'vitest';
import { preferredDefaultInstrument } from '../../src/shared/chart-defaults.ts';
import { sourceInfoOf } from '../../src/host/sources/project.ts';
import { projectVenue } from '../../src/host/invest/project.ts';
import { sampleManifest } from './invest/helpers.ts';
import type { PluginSourceInfo } from '../../src/shared/sources.ts';

function sourceOf(over: Parameters<typeof sampleManifest>[0]): PluginSourceInfo {
  const manifest = sampleManifest(over);
  return sourceInfoOf(manifest, projectVenue(manifest), false);
}

const cn = sourceOf({
  id: 'tencent',
  assetClass: 'equity',
  defaultInstrument: { ticker: '600519', market: 'stock', region: 'cn' },
});

const crypto = sourceOf({
  id: 'binance',
  assetClass: 'crypto',
  defaultInstrument: { ticker: 'BTC/USDT', market: 'spot' },
});

describe('preferredDefaultInstrument', () => {
  it('按引导里的市场偏好选源声明的默认标的', () => {
    expect(preferredDefaultInstrument([crypto, cn], ['cn'])).toEqual({
      venue: 'tencent',
      ticker: '600519',
      market: 'stock',
      region: 'cn',
      assetClass: 'equity',
    });
    expect(preferredDefaultInstrument([cn, crypto], ['crypto'])).toEqual({
      venue: 'binance',
      ticker: 'BTC/USDT',
      market: 'spot',
      assetClass: 'crypto',
    });
  });

  it('多个偏好按顺序选第一个有默认标的的市场', () => {
    expect(preferredDefaultInstrument([crypto, cn], ['crypto', 'cn'])?.ticker).toBe('BTC/USDT');
    expect(preferredDefaultInstrument([crypto, cn], ['cn', 'crypto'])?.ticker).toBe('600519');
  });

  it('A 股优先股票源，指数和场内基金不抢默认；没有股票源时退到场内基金', () => {
    const index = sourceOf({
      id: 'cboe',
      assetClass: 'index',
      defaultInstrument: { ticker: 'VIX', region: 'us' },
    });
    const etf = sourceOf({
      id: 'sse',
      assetClass: 'etf',
      defaultInstrument: { ticker: '510050', market: 'etf', region: 'cn' },
    });
    expect(preferredDefaultInstrument([index, etf, cn], ['cn'])?.venue).toBe('tencent');
    expect(preferredDefaultInstrument([index, etf], ['cn'])).toMatchObject({ venue: 'sse', ticker: '510050' });
    expect(preferredDefaultInstrument([index, cn], ['us'])).toBeUndefined();
  });

  it('只认源声明的默认标的，不从 venue id 或 stock 类别猜 A 股默认', () => {
    const withoutRegion = sourceOf({
      id: 'tencent',
      assetClass: 'equity',
      defaultInstrument: { ticker: '600519', market: 'stock' },
    });
    expect(preferredDefaultInstrument([withoutRegion], ['cn'])).toBeUndefined();
  });

  it('按源声明的 order 选默认，注册顺序不改变优先级', () => {
    const tushare = sourceOf({
      id: 'tushare.sh.stock',
      assetClass: 'equity',
      order: 41,
      requiresApiKey: true,
      defaultInstrument: { ticker: '600519', market: 'stock', region: 'cn' },
    });
    const tencent = sourceOf({
      id: 'tencent',
      assetClass: 'equity',
      order: 10,
      defaultInstrument: { ticker: '600519', market: 'stock', region: 'cn' },
    });
    expect(preferredDefaultInstrument([tushare, tencent], ['cn'])?.venue).toBe('tencent');
  });

  it('调用方标为不可用的源不能成为默认标的', () => {
    const tushare = sourceOf({
      id: 'tushare.sh.stock',
      assetClass: 'equity',
      order: 41,
      requiresApiKey: true,
      defaultInstrument: { ticker: '600519', market: 'stock', region: 'cn' },
    });
    const tencent = sourceOf({
      id: 'tencent',
      assetClass: 'equity',
      order: 10,
      defaultInstrument: { ticker: '600519', market: 'stock', region: 'cn' },
    });
    expect(preferredDefaultInstrument([tushare, tencent], ['cn'], {
      available: (source) => source.id === 'tencent',
    })?.venue).toBe('tencent');
    expect(preferredDefaultInstrument([tushare], ['cn'])).toBeUndefined();
    expect(preferredDefaultInstrument([tushare], ['cn'], { available: () => false })).toBeUndefined();
  });

  it('跳过没有历史行情的源', () => {
    const catalogOnly = sourceOf({
      id: 'catalog-only',
      assetClass: 'crypto',
      defaultInstrument: { ticker: 'BTC/USDT', market: 'spot' },
      facets: { catalog: { caps: {}, list: async () => [] } },
    });
    expect(preferredDefaultInstrument([catalogOnly, crypto], ['crypto'])?.venue).toBe('binance');
  });

  it('没有匹配的默认标的时返回 undefined', () => {
    expect(preferredDefaultInstrument([crypto, cn], ['us'])).toBeUndefined();
    expect(preferredDefaultInstrument([crypto, cn], [])).toBeUndefined();
  });
});
