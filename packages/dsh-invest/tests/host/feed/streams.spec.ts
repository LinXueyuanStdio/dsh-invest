import { describe, expect, it } from 'vitest';
import {
  VENUE_STREAMS,
  decodeFrame,
  streamOf,
  tickerOf,
  type VenueStream,
} from '../../../src/host/feed/streams.ts';

/** 一条只为测试用的推送描述。 */
function fakeStream(id: string): VenueStream {
  return {
    id,
    url: () => `wss://${id}.test/ws`,
    parse: (payload) => {
      const bar = payload as { t?: number } | null;
      return typeof bar?.t === 'number'
        ? [{ bar: { time: bar.t, open: 1, high: 2, low: 0.5, close: 1.5 } }]
        : [];
    },
  };
}

describe('tickerOf', () => {
  it('把交易标的还原成交易所 ticker', () => {
    expect(tickerOf('BTC/USDT')).toBe('BTCUSDT');
    expect(tickerOf('eth-btc')).toBe('ETHBTC');
    expect(tickerOf('600519')).toBe('600519');
  });
});

describe('decodeFrame', () => {
  it('接受 JSON 字符串与字节，坏 JSON 返回空数组', () => {
    const stream = fakeStream('x');
    expect(decodeFrame(stream, JSON.stringify({ t: 1000 }))).toHaveLength(1);
    expect(decodeFrame(stream, new TextEncoder().encode(JSON.stringify({ t: 1000 })))).toHaveLength(1);
    expect(decodeFrame(stream, '{not json')).toEqual([]);
    expect(decodeFrame(stream, undefined)).toEqual([]);
  });
});

describe('VENUE_STREAMS', () => {
  it('核心不再自带推送描述:每个交易所的频道随它的数据源插件走', () => {
    expect(VENUE_STREAMS).toEqual([]);
    expect(streamOf('coinbase')).toBeUndefined();
  });

  it('派生源按最长 id 前缀回退到 base venue', () => {
    const streams = [fakeStream('hyperliquid'), fakeStream('hyperliquid_perp')];
    expect(streamOf('hyperliquid_perp_abc', streams)?.id).toBe('hyperliquid_perp');
    expect(streamOf('hyperliquidx', streams)).toBeUndefined();
  });
});
