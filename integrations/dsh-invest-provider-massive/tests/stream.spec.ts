import { describe, expect, it } from 'vitest';
import type { ConnectionInit, ConnectionSocket, StreamChannel, StreamSpec } from 'dsh-invest';
import { readFeed } from '../src/config.ts';
import { massiveStreamFacet } from '../src/host/stream.ts';
import type { MassiveInstrumentKind } from '../src/host/symbols.ts';
import { envAuth, portOf } from './helpers.ts';

function spec(key: string, channel: StreamChannel, symbol = 'AAPL'): StreamSpec {
  return { key, channel, workspace: '/one', series: { venue: 'massive', family: 'stock', timeframe: '1m', symbol } };
}

function connection(...specs: StreamSpec[]) {
  const sent: unknown[] = [];
  const urls: string[] = [];
  const controller = new AbortController();
  let closes = 0;
  let open!: () => void;
  let receive!: (value: string) => void;
  let disconnect!: () => void;
  const socket: ConnectionSocket = {
    onOpen(fn) { open = fn; },
    onMessage(fn) { receive = fn; },
    onError() {},
    onClose(fn) { disconnect = fn; },
    send(data) { sent.push(JSON.parse(data)); },
    close() { closes++; },
  };
  const init: ConnectionInit = {
    specs, signal: controller.signal, connKey: 'test',
    port: portOf(() => { throw new Error('unexpected HTTP'); }).port,
    openSocket(url) { urls.push(url); return socket; },
  };
  return {
    init, sent, urls, controller, closes: () => closes, open: () => open(), disconnect: () => disconnect(),
    receive: (...rows: unknown[]) => receive(JSON.stringify(rows)),
    status: (status: string) => receive(JSON.stringify([{ ev: 'status', status }])),
  };
}

const auth = envAuth('test-secret');
const ticker = spec('p', 'ticker');
const trade = spec('t', 'trades');

describe('Massive 推送', () => {
  it('配额和推送可独立配置，工作区分开建连和取 Key', async () => {
    expect(readFeed()).toBe('off');
    expect(readFeed({ plan: 'paid' })).toBe('realtime');
    expect(readFeed({ plan: 'paid', stream: 'off' })).toBe('off');
    expect(readFeed({ stream: 'delayed' })).toBe('delayed');
    const facet = massiveStreamFacet({
      credentials: () => ({ resolve: async (_, root) => ({ value: root === '/one' ? 'test-secret' : undefined }) }),
    }, 'stock', 'delayed');
    expect(facet.caps.connKey(ticker)).not.toEqual(facet.caps.connKey({ ...trade, workspace: '/two' }));
    const c = connection(ticker, trade);
    const driver = await facet.connect(c.init);
    c.open();
    expect(c.urls).toEqual(['wss://delayed.massive.com/stocks']);
    expect(c.sent).toEqual([{ action: 'auth', params: 'test-secret' }]);
    c.status('auth_success');
    c.status('success');
    await driver.ready;
    driver.subscribe(ticker);
    expect(c.sent.slice(1)).toEqual([{ action: 'subscribe', params: 'T.AAPL' }]);
    c.receive(null, { ev: 'T', sym: 'AAPL' }, { ev: 'T', sym: 'TSLA', p: 1, s: 2, t: 3 },
      { ev: 'T', sym: 'AAPL', p: 22, s: 1, ds: '1.125', t: 123, i: 'xx' });
    const frames = driver.frames[Symbol.asyncIterator]();
    expect((await frames.next()).value).toMatchObject({ key: 'p', payload: { last: 22, timestamp: 123 } });
    expect((await frames.next()).value).toMatchObject({ key: 't', payload: { price: 22, amount: 1.125, id: 'xx' } });
    driver.unsubscribe!(ticker);
    expect(c.sent).toHaveLength(2);
    driver.unsubscribe!(trade);
    driver.unsubscribe!(trade);
    expect(c.sent.at(-1)).toEqual({ action: 'unsubscribe', params: 'T.AAPL' });
    driver.subscribe(spec('quote', 'bidsAsks', 'BRK.B'));
    expect(c.sent.at(-1)).toEqual({ action: 'subscribe', params: 'Q.BRK.B' });
    const pending = frames.next();
    c.controller.abort();
    await driver.close();
    expect((await pending).done).toBe(true);
    expect(c.closes()).toBe(1);
  });

  const cases: [MassiveInstrumentKind, StreamChannel, string, string, string, object, object][] = [
    ['stock', 'bars', 'AAPL', 'stocks', 'AM.AAPL',
      { ev: 'AM', sym: 'AAPL', s: 60_000, o: 1, h: 3, l: 1, c: 2, v: 8 }, { time: 60_000, close: 2, volume: 8 }],
    ['option', 'trades', 'O:SPY280121C00750000', 'options', 'T.O:SPY280121C00750000',
      { ev: 'T', sym: 'O:SPY280121C00750000', p: 3, s: 2, t: 111, q: 22 }, { price: 3, amount: 2, id: '22' }],
    ['index', 'ticker', 'I:NDX', 'indices', 'V.I:NDX', { ev: 'V', T: 'I:NDX', val: 12, t: 11 }, { last: 12 }],
    ['fx', 'ticker', 'C:EURUSD', 'forex', 'C.EUR-USD', { ev: 'C', p: 'EUR/USD', b: 1, a: 2, t: 14 }, { bid: 1, ask: 2, last: 1.5 }],
    ['crypto', 'trades', 'X:BTCUSDT', 'crypto', 'XT.BTC-USDT',
      { ev: 'XT', pair: 'BTC-USDT', s: 0.02, p: 95, t: 123, i: 9 }, { price: 95, amount: 0.02, id: '9' }],
    ['futures', 'bidsAsks', 'ESZ6', 'futures', 'Q.ESZ6',
      { ev: 'Q', sym: 'ESZ6', bp: 42, bs: 10, ap: 43, as: 5, t: 123 }, { bid: 42, ask: 43, bidVolume: 10, askVolume: 5 }],
  ];
  it.each(cases)('%s %s 按源侧代码分发', async (kind, channel, symbol, path, name, row, payload) => {
    const c = connection(spec('test', channel, symbol));
    const facet = massiveStreamFacet(auth, kind, 'delayed');
    const driver = await facet.connect(c.init);
    const host = kind === 'crypto' || kind === 'fx' ? 'socket' : 'delayed';
    expect(c.urls).toEqual([`wss://${host}.massive.com/${path}`]);
    c.open();
    c.status('auth_success');
    expect(c.sent[1]).toEqual({ action: 'subscribe', params: name });
    c.receive(row);
    await driver.ready;
    c.disconnect();
    const frames = [];
    for await (const frame of driver.frames) frames.push(frame);
    expect(frames).toMatchObject([{ kind: 'frame', key: 'test', payload }]);
  });

  it('认证失败和断线拒绝 ready，缺 Key 或不支持的频道不建连', async () => {
    const facet = massiveStreamFacet(auth, 'stock', 'realtime');
    const c = connection(ticker);
    const driver = await facet.connect(c.init);
    c.open();
    c.receive({ ev: 'status', status: 'auth_failed', message: 'test-secret' });
    await expect(driver.ready).rejects.toMatchObject({ code: 'unauthorized', message: expect.not.stringContaining('test-secret') });
    expect(c.closes()).toBe(1);
    const early = connection(ticker);
    const other = await facet.connect(early.init);
    early.disconnect();
    await expect(other.ready).rejects.toThrow();
    const bad = connection(trade);
    await expect(massiveStreamFacet(envAuth(undefined), 'stock', 'realtime').connect(bad.init))
      .rejects.toMatchObject({ code: 'missing-key' });
    await expect(massiveStreamFacet(auth, 'fx', 'realtime').connect(bad.init)).rejects.toThrow();
    expect(bad.urls).toEqual([]);
  });
});

it.each([
  ['auth_failed', 'Your plan does not include WebSocket access. Please upgrade.', 'forbidden'],
  ['auth_failed', 'Invalid api key', 'unauthorized'],
  ['auth_failed', 'Maximum concurrent connections reached', 'rate-limited'],
  ['max_connections', '', 'rate-limited'],
  ['not_authorized', '', 'forbidden'],
  ['error', 'invalid ticker', 'upstream'],
])('%s %s 在握手阶段明确失败且不回显上游信息', async (status, hint, code) => {
  const c = connection(ticker);
  const driver = await massiveStreamFacet(auth, 'stock', 'realtime').connect(c.init);
  c.open();
  c.status('connected');
  c.receive({ ev: 'status', status, message: hint + ' test-secret' });
  c.status('auth_success');
  await expect(driver.ready).rejects.toMatchObject({ code, message: expect.not.stringContaining('test-secret') });
  expect(c.sent).toHaveLength(1);
  expect(c.closes()).toBe(1);
});
