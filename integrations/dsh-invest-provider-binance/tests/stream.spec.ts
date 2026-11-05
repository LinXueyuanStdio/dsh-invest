import { describe, expect, it } from 'vitest';
import { binanceStream, binanceStreams, parseBinanceFrame } from '../src/host/stream.ts';

/** Binance 单流 kline 帧。 */
function binanceFrame(overrides: Record<string, unknown> = {}): unknown {
  return {
    e: 'kline',
    k: {
      t: 1_700_000_000_000,
      o: '10',
      h: '12',
      l: '9',
      c: '11',
      v: '100',
      x: false,
      ...overrides,
    },
  };
}

describe('Binance 推送', () => {
  it('现货/测试网/永续各拼各的频道 URL', () => {
    const byId = new Map(binanceStreams().map((stream) => [stream.id, stream]));
    expect(byId.get('binance')?.url({ ticker: 'BTC/USDT', timeframe: '1' }))
      .toBe('wss://data-stream.binance.vision/ws/btcusdt@kline_1m');
    expect(byId.get('binance-testnet')?.url({ ticker: 'BTCUSDT', timeframe: '60' }))
      .toBe('wss://stream.testnet.binance.vision/ws/btcusdt@kline_1h');
    expect(byId.get('binancefutures')?.url({ ticker: 'ETHUSDT', timeframe: 'D' }))
      .toBe('wss://fstream.binance.com/ws/ethusdt@kline_1d');
  });

  it('不支持的周期拼不出 URL（调用方回退轮询）', () => {
    expect(binanceStream('binance', 'wss://example').url({ ticker: 'BTCUSDT', timeframe: '2' }))
      .toBeUndefined();
  });

  it('读单流帧，并保留上游的「已收盘」标志', () => {
    const [open] = parseBinanceFrame(binanceFrame());
    expect(open).toMatchObject({
      bar: { time: 1_700_000_000_000, open: 10, high: 12, low: 9, close: 11, volume: 100 },
      closed: false,
    });
    const [closed] = parseBinanceFrame(binanceFrame({ x: true }));
    expect(closed?.closed).toBe(true);
  });

  it('组合流多包一层 data 也能读', () => {
    const [bar] = parseBinanceFrame({ stream: 'btcusdt@kline_1m', data: binanceFrame() });
    expect(bar?.bar.close).toBe(11);
  });

  it('读不懂的帧返回空数组，不抛', () => {
    expect(parseBinanceFrame(null)).toEqual([]);
    expect(parseBinanceFrame({ e: 'kline' })).toEqual([]);
    expect(parseBinanceFrame({ k: { t: 1, o: 'x' } })).toEqual([]);
  });

  it('合并流:频道名、建连 URL、控制帧与帧的频道归属', () => {
    const stream = binanceStream('binance', 'wss://example');
    expect(stream.batch?.channel({ ticker: 'BTC/USDT', timeframe: '1' })).toBe('btcusdt@kline_1m');
    expect(stream.batch?.channel({ ticker: 'BTCUSDT', timeframe: '2' })).toBeUndefined();
    expect(stream.batch?.url(['btcusdt@kline_1m', 'ethusdt@kline_5m']))
      .toBe('wss://example/stream?streams=btcusdt@kline_1m/ethusdt@kline_5m');
    expect(stream.batch?.url([])).toBeUndefined();
    expect(stream.batch?.subscribe?.(['btcusdt@kline_1m']))
      .toEqual({ method: 'SUBSCRIBE', params: ['btcusdt@kline_1m'], id: expect.any(Number) });
    expect(stream.batch?.unsubscribe?.(['btcusdt@kline_1m']))
      .toEqual({ method: 'UNSUBSCRIBE', params: ['btcusdt@kline_1m'], id: expect.any(Number) });
    // 合并帧带 stream;裸帧与控制回复都不带 → undefined。
    expect(stream.batch?.channelOf({ stream: 'btcusdt@kline_1m', data: binanceFrame() }))
      .toBe('btcusdt@kline_1m');
    expect(stream.batch?.channelOf(binanceFrame())).toBeUndefined();
    expect(stream.batch?.channelOf({ result: null, id: 1 })).toBeUndefined();
  });
});
