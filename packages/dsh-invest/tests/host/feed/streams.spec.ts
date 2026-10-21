import { describe, expect, it } from 'vitest';
import {
  VENUE_STREAMS,
  decodeFrame,
  parseBinanceFrame,
  parseHyperliquidFrame,
  streamOf,
  tickerOf,
} from '../../../src/host/feed/streams.ts';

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

describe('tickerOf', () => {
  it('把交易标的还原成交易所 ticker', () => {
    expect(tickerOf('BTC/USDT')).toBe('BTCUSDT');
    expect(tickerOf('eth-btc')).toBe('ETHBTC');
    expect(tickerOf('600519')).toBe('600519');
  });
});

describe('Binance 推送', () => {
  it('现货/测试网/永续各拼各的频道 URL', () => {
    expect(streamOf('binance')?.url({ ticker: 'BTC/USDT', timeframe: '1' }))
      .toBe('wss://data-stream.binance.vision/ws/btcusdt@kline_1m');
    expect(streamOf('binance-testnet')?.url({ ticker: 'BTCUSDT', timeframe: '60' }))
      .toBe('wss://stream.testnet.binance.vision/ws/btcusdt@kline_1h');
    expect(streamOf('binancefutures')?.url({ ticker: 'ETHUSDT', timeframe: 'D' }))
      .toBe('wss://fstream.binance.com/ws/ethusdt@kline_1d');
  });

  it('不支持的周期拼不出 URL（调用方回退轮询）', () => {
    expect(streamOf('binance')?.url({ ticker: 'BTCUSDT', timeframe: '2' })).toBeUndefined();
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
});

describe('Hyperliquid 推送', () => {
  it('URL 固定，订阅帧带 coin 与 interval', () => {
    const stream = streamOf('hyperliquid');
    expect(stream?.url({ ticker: 'BTC', timeframe: '5' })).toBe('wss://api.hyperliquid.xyz/ws');
    expect(stream?.subscribe?.({ ticker: 'BTC/USDC', timeframe: '5' })).toEqual({
      method: 'subscribe',
      subscription: { type: 'candle', coin: 'BTCUSDC', interval: '5m' },
    });
    expect(stream?.subscribe?.({ ticker: 'BTC', timeframe: '2' })).toBeUndefined();
  });

  it('读 candle 帧；没有收盘标志', () => {
    const [event] = parseHyperliquidFrame({
      channel: 'candle',
      data: { t: 1000, o: '1', h: '2', l: '0.5', c: '1.5', v: '10' },
    });
    expect(event).toEqual({
      bar: { time: 1000, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
    });
    expect(event?.closed).toBeUndefined();
  });
});

describe('decodeFrame', () => {
  it('接受 JSON 字符串与字节，坏 JSON 返回空数组', () => {
    const stream = streamOf('binance');
    if (stream === undefined) throw new Error('missing stream');
    expect(decodeFrame(stream, JSON.stringify(binanceFrame()))).toHaveLength(1);
    expect(decodeFrame(stream, new TextEncoder().encode(JSON.stringify(binanceFrame())))).toHaveLength(1);
    expect(decodeFrame(stream, '{not json')).toEqual([]);
    expect(decodeFrame(stream, undefined)).toEqual([]);
  });
});

describe('VENUE_STREAMS', () => {
  it('只描述真的支持推送的 venue（Coinbase/插件源走轮询）', () => {
    expect(VENUE_STREAMS.map((stream) => stream.id).sort()).toEqual([
      'binance',
      'binance-testnet',
      'binancefutures',
      'hyperliquid',
    ]);
    expect(streamOf('coinbase')).toBeUndefined();
  });
});
