import { describe, expect, it } from 'vitest';
import type { ConnectionInit, StreamSpec } from 'dsh-invest';
import { binanceStreams } from '../src/host/stream.ts';
import { binanceVelaOf } from '../src/shared/manifest.ts';
import { connectBinanceMarketStream } from '../src/host/market-stream.ts';

class FakeSocket {
  readonly sent: unknown[] = [];
  private openHandler: (() => void) | undefined;
  private messageHandler: ((data: string) => void) | undefined;
  private closeHandler: (() => void) | undefined;
  private errorHandler: ((error: unknown) => void) | undefined;

  onOpen(handler: () => void): void { this.openHandler = handler; }
  onMessage(handler: (data: string) => void): void { this.messageHandler = handler; }
  onClose(handler: () => void): void { this.closeHandler = handler; }
  onError(handler: (error: unknown) => void): void { this.errorHandler = handler; }
  send(data: string): void { this.sent.push(JSON.parse(data) as unknown); }
  close(): void { this.closeHandler?.(); }
  open(): void { this.openHandler?.(); }
  message(stream: string, data: unknown): void {
    this.messageHandler?.(JSON.stringify({ stream, data }));
  }
  error(error: unknown): void { this.errorHandler?.(error); }
}

function spec(channel: StreamSpec['channel'], symbol: string, extra: Partial<StreamSpec> = {}): StreamSpec {
  return {
    key: `${channel}:${symbol}`,
    series: { venue: 'binance', family: 'perp', contract: { margin: 'linear', settle: 'USDT' }, symbol, timeframe: '1m' },
    channel,
    ...extra,
  };
}

function init(specs: readonly StreamSpec[], socket: FakeSocket): ConnectionInit {
  return {
    connKey: 'binance:linear-usdt#public',
    venue: 'binance',
    specs,
    port: { fetchJson: async () => ({ status: 200, body: {} }) },
    signal: new AbortController().signal,
    openSocket: async () => socket,
  };
}

async function nextFrame(iterator: AsyncIterator<unknown>): Promise<unknown> {
  const result = await Promise.race([
    iterator.next(),
    new Promise<never>((_resolve, reject) => setTimeout(() => { reject(new Error('等待帧超时')); }, 200)),
  ]);
  return result.value;
}

describe('Binance 公开行情通道', () => {
  it('一条合并流按 channel 拼 URL，并把 markPrice/fundingRate 收在同一条上游频道', async () => {
    const socket = new FakeSocket();
    const seen: string[] = [];
    await connectBinanceMarketStream(binanceStreams().futures, (tf: string) => binanceVelaOf(tf as Parameters<typeof binanceVelaOf>[0]))({
      ...init([
        spec('bars', 'BTCUSDT'),
        spec('ticker', 'BTCUSDT'),
        spec('trades', 'BTCUSDT'),
        spec('orderbook', 'BTCUSDT', { depth: 10 }),
        spec('markPrice', 'BTCUSDT'),
        spec('fundingRate', 'BTCUSDT'),
        spec('bidsAsks', 'BTCUSDT'),
      ], socket),
      openSocket: async (next) => { seen.push(next); return socket; },
    });
    expect(seen[0]).toBe('wss://fstream.binance.com/stream?streams=btcusdt@kline_1m/btcusdt@ticker/btcusdt@aggTrade/btcusdt@depth10@1000ms/btcusdt@markPrice@1s/btcusdt@bookTicker');
  });

  it('ticker/trades/orderbook/bidsAsks 的帧映射', async () => {
    const socket = new FakeSocket();
    const specs = [
      spec('ticker', 'BTCUSDT'),
      spec('trades', 'BTCUSDT'),
      spec('orderbook', 'BTCUSDT', { depth: 2 }),
      spec('bidsAsks', 'BTCUSDT'),
    ];
    const driver = await connectBinanceMarketStream(binanceStreams().futures, (tf: string) => binanceVelaOf(tf as Parameters<typeof binanceVelaOf>[0]))(init(specs, socket));
    socket.open();
    await driver.ready;
    const iterator = driver.frames[Symbol.asyncIterator]();

    socket.message('btcusdt@ticker', {
      e: '24hrTicker', c: '100', b: '99', a: '101', o: '95', h: '102', l: '94',
      P: '2.5', v: '10', q: '1000', E: 1,
    });
    expect(await nextFrame(iterator)).toMatchObject({
      key: 'ticker:BTCUSDT',
      payload: {
        last: 100, bid: 99, ask: 101, open: 95, high: 102, low: 94,
        changePct: 2.5, baseVolume: 10, quoteVolume: 1000, timestamp: 1,
      },
    });

    socket.message('btcusdt@aggTrade', { a: 7, p: '100', q: '2', T: 2, m: true });
    expect(await nextFrame(iterator)).toMatchObject({
      key: 'trades:BTCUSDT',
      payload: { id: '7', price: 100, amount: 2, side: 'sell', timestamp: 2 },
    });

    socket.message('btcusdt@depth5@1000ms', {
      lastUpdateId: 1, bids: [['100', '1'], ['99', '2']], asks: [['101', '1']], E: 3,
    });
    expect(await nextFrame(iterator)).toMatchObject({
      key: 'orderbook:BTCUSDT',
      payload: { bids: [{ price: 100, volume: 1 }, { price: 99, volume: 2 }], asks: [{ price: 101, volume: 1 }], asOf: 3 },
    });

    socket.message('btcusdt@bookTicker', { u: 1, s: 'BTCUSDT', b: '99', B: '3', a: '101', A: '4' });
    expect(await nextFrame(iterator)).toMatchObject({
      key: 'bidsAsks:BTCUSDT',
      payload: { bid: 99, bidVolume: 3, ask: 101, askVolume: 4 },
    });
    await driver.close();
  });

  it('markPrice 与 fundingRate 从同一条 markPrice 帧各取一份', async () => {
    const socket = new FakeSocket();
    const driver = await connectBinanceMarketStream(binanceStreams().futures, (tf: string) => binanceVelaOf(tf as Parameters<typeof binanceVelaOf>[0]))(init([
      spec('markPrice', 'BTCUSDT'),
      spec('fundingRate', 'BTCUSDT'),
    ], socket));
    socket.open();
    await driver.ready;
    const iterator = driver.frames[Symbol.asyncIterator]();
    socket.message('btcusdt@markPrice@1s', { e: 'markPriceUpdate', p: '100', i: '99', r: '0.0001', T: 9, E: 4 });
    const first = await nextFrame(iterator) as { key: string; payload: unknown };
    const second = await nextFrame(iterator) as { key: string; payload: unknown };
    expect([first, second]).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'markPrice:BTCUSDT', payload: { markPrice: 100, indexPrice: 99, timestamp: 4 } }),
      expect.objectContaining({ key: 'fundingRate:BTCUSDT', payload: { fundingRate: 0.0001, nextFundingTime: 9, timestamp: 4 } }),
    ]));
    await driver.close();
  });

  it('liquidation 与 spot 不支持的能力显式拒绝', async () => {
    const socket = new FakeSocket();
    const driver = await connectBinanceMarketStream(binanceStreams().futures, (tf: string) => binanceVelaOf(tf as Parameters<typeof binanceVelaOf>[0]))(init([
      spec('liquidations', '*'),
    ], socket));
    socket.open();
    await driver.ready;
    const iterator = driver.frames[Symbol.asyncIterator]();
    socket.message('!forceOrder@arr', { e: 'forceOrder', o: { s: 'BTCUSDT', S: 'SELL', p: '100', q: '2', T: 5 } });
    expect(await nextFrame(iterator)).toMatchObject({
      key: 'liquidations:*',
      payload: { symbol: 'BTCUSDT', side: 'sell', price: 100, amount: 2, timestamp: 5 },
    });
    await driver.close();

    const spot = binanceStreams().spot;
    await expect(connectBinanceMarketStream(spot, (tf: string) => binanceVelaOf(tf as Parameters<typeof binanceVelaOf>[0]))(init([spec('markPrice', 'BTCUSDT')], new FakeSocket())))
      .rejects.toMatchObject({ code: 'not-covered' });
  });
});
