import { afterEach, expect, it, vi } from 'vitest';
import type { ConnectionSocket, StreamSpec } from 'dsh-invest';
import { yahooManifests } from '../src/shared/manifest.ts';
import { pricingOf } from '../src/host/pricing.ts';

afterEach(() => { vi.useRealTimers(); });

const timestamp = 1798308425109;
function varint(value: number) {
  const bytes = [];
  while (value >= 128) {
    bytes.push((value % 128) + 128);
    value = Math.floor(value / 128);
  }
  return [...bytes, value];
}

function price(symbol: string, last = 110, hours = 1, tail: number[] = []) {
  const float = Buffer.alloc(4);
  float.writeFloatLE(last);
  const bytes = Buffer.from([
    10, symbol.length, ...Buffer.from(symbol), 21, ...float, 24, ...varint(timestamp * 2),
    56, hours, 72, ...varint(1234 * 2), 65, ...Buffer.alloc(8), ...tail,
  ]);
  return JSON.stringify({ type: 'pricing', message: bytes.toString('base64') });
}

const venues = yahooManifests();
const spec = (key: string, symbol: string, venue = 'yahoo.us'): StreamSpec => ({
  key, channel: 'ticker', workspace: '/workspace',
  series: { venue, family: venue === 'yahoo.fx' ? 'fx' : 'stock', symbol, timeframe: '1m' },
});

function setup(...specs: StreamSpec[]) {
  const signal = new AbortController();
  const events = {
    open: (): void => {}, message: (_data: string): void => {}, error: (_cause: unknown): void => {}, close: (): void => {},
  };
  const socket: ConnectionSocket = {
    onOpen(h) { events.open = h; }, onMessage(h) { events.message = h; },
    onClose(h) { events.close = h; }, onError(h) { events.error = h; },
    send: vi.fn(), close: vi.fn(),
  };
  const venue = specs[0]!.series.venue;
  const facet = venues.find((m) => m.id === venue)!.facets.stream!;
  const openSocket = vi.fn(() => socket);
  const connect = () => facet.connect({
    venue, specs, connKey: facet.caps.connKey(specs[0]!), signal: signal.signal, port: { fetchJson: vi.fn() }, openSocket,
  });
  return { events, socket, connect, signal, openSocket, facet };
}

it('解码毫秒时间和 ZigZag 成交量，跳过未知字段，拒绝截断、非报价及无效价格', () => {
  expect(pricingOf(price('BTC-USD', 103.5, 1, [162, 1, 2, 4, 0]))).toMatchObject({
    symbol: 'BTC-USD', ticker: { last: 103.5, timestamp, baseVolume: 1234 },
  });
  for (const data of ['{}', '{', price('AAPL', NaN), price('AAPL', 10, 1, [8, 128]),
    price('AAPL', 10, 1, [10, 120]), price('AAPL', 10, 1, [8, ...Array(11).fill(255)])]) {
    expect(pricingOf(data)).toBeUndefined();
  }
});

it('同一标的多 topic 只订一次，按时段投递，续订只带活跃代码，最后一次退订才发给上游', async () => {
  vi.useFakeTimers();
  const regular = spec('regular', 'AAPL');
  const extended = { ...spec('extended', 'aapl.us'), session: 'extended' as const };
  const c = setup(regular, extended);
  const driver = await c.connect();
  const frames = driver.frames[Symbol.asyncIterator]();
  c.events.open();
  await driver.ready;
  expect(c.openSocket).toHaveBeenCalledWith('wss://streamer.finance.yahoo.com/?version=2', { workspace: '/workspace' });
  driver.subscribe(regular);
  expect(c.socket.send).toHaveBeenCalledExactlyOnceWith('{"subscribe":["AAPL"]}');
  c.events.message(price('MSFT'));
  c.events.message(price('AAPL', 100, 2));
  expect((await frames.next()).value).toMatchObject({ key: 'extended', payload: { last: 100 } });
  c.events.message(price('AAPL', 101));
  c.events.message(price('AAPL', 102));
  expect((await frames.next()).value).toMatchObject({ key: 'regular', payload: { last: 102 } });
  driver.unsubscribe!(extended);
  expect(c.socket.send).toHaveBeenCalledTimes(1);
  driver.subscribe(spec('second', 'MSFT'));
  expect(c.socket.send).toHaveBeenLastCalledWith('{"subscribe":["MSFT"]}');
  driver.unsubscribe!(regular);
  expect(c.socket.send).toHaveBeenLastCalledWith('{"unsubscribe":["AAPL"]}');
  vi.advanceTimersByTime(15_000);
  expect(c.socket.send).toHaveBeenLastCalledWith('{"subscribe":["MSFT"]}');
  const waiting = frames.next();
  c.signal.abort();
  expect((await waiting).done).toBe(true);
  await driver.close();
  expect(c.socket.close).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it.each([
  ['yahoo.index.world', 'HSCEI.HK', '^HSCE'], ['yahoo.fx', 'EURUSD=X', 'EURUSD=X'], ['yahoo.hk', 'hk00700', '0700.HK'],
])('%s 复用市场代码映射，回包带原始 topic', async (venue, ticker, symbol) => {
  const c = setup(spec('topic', ticker, venue));
  const driver = await c.connect();
  c.events.open();
  await driver.ready;
  try {
    expect(c.socket.send).toHaveBeenCalledWith(JSON.stringify({ subscribe: [symbol] }));
    c.events.message(price(symbol));
    expect((await driver.frames[Symbol.asyncIterator]().next()).value).toMatchObject({ key: 'topic', payload: { timestamp } });
  } finally { await driver.close(); }
});

it('拒绝跨工作区与错误频道，握手前断线拒绝 ready，连接错误唤醒消费者', async () => {
  const first = spec('a', 'AAPL');
  const invalid = setup(first, { ...first, workspace: '/other' });
  await expect(invalid.connect()).rejects.toMatchObject({ kind: 'not-covered' });
  expect(invalid.openSocket).not.toHaveBeenCalled();
  await expect(setup({ ...first, channel: 'bars' }).connect()).rejects.toThrow();
  const early = setup(first);
  const failed = await early.connect();
  early.events.close();
  await expect(failed.ready).rejects.toThrow();
  const c = setup(first);
  const driver = await c.connect();
  c.events.open();
  await driver.ready;
  const waiting = driver.frames[Symbol.asyncIterator]().next();
  c.events.error(new Error('offline'));
  await expect(waiting).rejects.toThrow();
  expect(c.socket.close).toHaveBeenCalledOnce();
});
