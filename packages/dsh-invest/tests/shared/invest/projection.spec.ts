import { describe, expect, it } from 'vitest';
import { projectVenueInfo, supports } from '../../../src/shared/invest/projection.ts';
import { sampleManifest } from './helpers.ts';

describe('projectVenueInfo', () => {
  it('把 markets 折成规范市场键，并把省略的 caps.markets 补成全部市场', () => {
    const info = projectVenueInfo(sampleManifest());
    expect(info.id).toBe('sse');
    expect(info.markets).toEqual([{
      market: 'etf',
      family: 'etf',
      display: { zh: '沪市 ETF', en: 'SSE ETF' },
      clock: { timezone: 'Asia/Shanghai', sessions: [{ open: '09:30', close: '15:00' }] },
    }]);
    expect(info.caps.catalog).toEqual({ markets: ['etf'] });
    expect(info.caps.history?.markets).toEqual(['etf']);
    expect(info.caps.history?.timeframes).toEqual(['1d', '1w', '1M']);
  });
});

describe('supports', () => {
  const caps = projectVenueInfo(sampleManifest()).caps;
  it('history 按市场 + 周期判断', () => {
    expect(supports(caps, { kind: 'history', market: 'etf', timeframe: '1d' })).toBe(true);
    expect(supports(caps, { kind: 'history', market: 'etf', timeframe: '60m' })).toBe(false);
    expect(supports(caps, { kind: 'history', market: 'spot', timeframe: '1d' })).toBe(false);
  });
  it('catalog 按市场判断，缺 caps 即不支持', () => {
    expect(supports(caps, { kind: 'catalog', market: 'etf' })).toBe(true);
    expect(supports({}, { kind: 'catalog' })).toBe(false);
  });
});
