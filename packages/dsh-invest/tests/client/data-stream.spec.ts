/**
 * 页面唯一 WS（行情 series + dataset）的单测。
 *
 * 替身 WebSocket，所以能逐条钉住：**一条 socket 同时承载两种订阅**、**重连按订阅集
 * 重放两种订阅**、**refresh 只对 dataset 有语义**、**stale 不许说成新**、
 * **error 帧折成 DataError**、以及**销毁之后既不再连也不再投递**。
 * @module tests/client/data-stream
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createDataStream,
  hubStreamUrl,
  resetSharedDataStream,
  sharedDataStream,
  type DataSocketLike,
} from '../../src/client/data-stream.ts';
import {
  resetSharedMarketStream,
  sharedMarketStream,
} from '../../src/client/chart/market-stream.ts';
import { setSessionId } from '../../src/client/session.ts';
import type { DataError } from '../../src/shared/market/result.ts';

type EventName = 'open' | 'message' | 'close' | 'error';
type Listener = (event: any) => void;

/** 一条替身 socket；`sent` 是已经解析过的帧，断言不用再 JSON.parse。 */
class FakeSocket implements DataSocketLike {
  readonly sent: Array<Record<string, unknown>> = [];
  closed = false;
  private readonly handlers: Record<EventName, Listener[]> = {
    open: [],
    message: [],
    close: [],
    error: [],
  };

  constructor(readonly url: string) {}

  addEventListener(type: EventName, listener: Listener): void {
    this.handlers[type].push(listener);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.closed = true;
    this.emit('close');
  }

  /** 手动触发一个事件（替身专用）。 */
  emit(type: EventName, event: unknown = {}): void {
    for (const listener of [...this.handlers[type]]) listener(event);
  }

  open(): void {
    this.emit('open');
  }

  /** 收一帧宿主发来的数据。 */
  receive(frame: unknown): void {
    this.emit('message', { data: JSON.stringify(frame) });
  }

  /** 已发出的某类帧。 */
  framesOf(op: string): Array<Record<string, unknown>> {
    return this.sent.filter((one) => one['op'] === op);
  }
}

/**
 * 把 socket 工厂绑到一个数组上，用例才能看见「页面一共建了几条」。
 * @param created - 每建一条就 push 进来。
 * @returns 可注入的构造器。
 */
function fakeSocketFactory(created: FakeSocket[]): new (url: string) => FakeSocket {
  return class extends FakeSocket {
    constructor(url: string) {
      super(url);
      created.push(this);
    }
  };
}

/** 当前 socket（每条用例都只有一个页面连接）。 */
function only(created: FakeSocket[]): FakeSocket {
  expect(created).toHaveLength(1);
  return created[0]!;
}

beforeEach(() => {
  // hello 帧要会话 id；没有它，announce 会重试 8 次才放行。
  setSessionId('session-data');
});

afterEach(() => {
  vi.useRealTimers();
  // 单例归位：先摘 market 门面，再收页面连接。
  resetSharedMarketStream();
  resetSharedDataStream();
});

describe('createDataStream：一条 socket 两种订阅', () => {
  it('series 与 dataset 共用一条 socket；断线重连后两种订阅都重放', () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({
      url: () => 'ws://x/dsh-invest/stream',
      WebSocketImpl: fakeSocketFactory(sockets),
      reconnect: { baseMs: 10, maxMs: 10, jitter: 0 },
    });
    const bars: unknown[] = [];
    const events: unknown[] = [];
    stream.subscribeSeries({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1m' }, (bar) => bars.push(bar));
    stream.subscribeDataset('eastmoney:hot-stocks', { limit: 2 }, (event) => events.push(event));
    expect(sockets).toHaveLength(1);

    const first = only(sockets);
    expect(first.framesOf('subscribe')).toHaveLength(0);
    first.open();
    const firstSubs = first.framesOf('subscribe');
    expect(firstSubs).toHaveLength(2);
    expect(firstSubs.some((one) => one['kind'] === 'dataset' && one['dataset'] === 'eastmoney:hot-stocks')).toBe(true);
    expect(firstSubs.some((one) => one['venue'] === 'binance' && one['symbol'] === 'BTCUSDT')).toBe(true);
    // 两种 id 前缀不同：同一条 socket 上 series / dataset 的订阅账不会互相覆盖。
    expect(new Set(firstSubs.map((one) => one['id'])).size).toBe(2);
    const seriesId = firstSubs.find((one) => one['venue'] === 'binance')!['id'];
    const datasetId = firstSubs.find((one) => one['kind'] === 'dataset')!['id'];
    expect(String(seriesId)).toMatch(/^m/);
    expect(String(datasetId)).toMatch(/^d/);

    first.emit('close');
    expect(stream.connected).toBe(false);
    vi.advanceTimersByTime(20);
    expect(sockets).toHaveLength(2);

    const second = sockets[1]!;
    second.open();
    const replay = second.framesOf('subscribe');
    expect(replay).toHaveLength(2);
    expect(replay.some((one) => one['id'] === seriesId && one['symbol'] === 'BTCUSDT')).toBe(true);
    expect(replay.some((one) => one['id'] === datasetId && one['kind'] === 'dataset')).toBe(true);

    // 重放之后路由仍然按 id 分开。
    second.receive({ op: 'frame', id: seriesId, payload: { time: 5, open: 1, high: 2, low: 0.5, close: 1.5 } });
    second.receive({ op: 'frame', id: datasetId, payload: { rows: [] }, asOf: 99 });
    expect(bars).toEqual([{ time: 5, open: 1, high: 2, low: 0.5, close: 1.5 }]);
    expect(events).toEqual([{ data: { rows: [] }, asOf: 99 }]);
    stream.dispose();
  });

  it('subscribeBook 发 orderbook 通道；快照只走 onBook，盘口状态不改页面 connected', () => {
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({ url: () => 'ws://x/stream', WebSocketImpl: fakeSocketFactory(sockets) });
    const books: unknown[] = [];
    stream.subscribeBook({ venue: 'binance', ticker: 'BTCUSDT', depth: 5 }, (book) => books.push(book));
    const socket = only(sockets);
    socket.open();
    expect(stream.connected).toBe(true);

    const frame = socket.framesOf('subscribe')[0]!;
    expect(frame).toMatchObject({
      op: 'subscribe',
      venue: 'binance',
      symbol: 'BTCUSDT',
      timeframe: '1m',
      channel: 'orderbook',
      depth: 5,
    });
    const id = frame['id'] as string;
    socket.receive({ op: 'frame', id, payload: { bids: [{ price: 1, volume: 2 }], asks: [{ price: 3, volume: 4 }] } });
    expect(books).toEqual([{ bids: [{ price: 1, volume: 2 }], asks: [{ price: 3, volume: 4 }] }]);

    // 盘口的 retrying 只属于它自己的 slot；页面级 connected 不能被它拉下来。
    socket.receive({ op: 'status', id, state: 'retrying' });
    expect(stream.connected).toBe(true);
    stream.dispose();
  });

  it('subscribeTicker / subscribeTrades 发对应通道，帧按类型分流', () => {
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({ url: () => 'ws://x/stream', WebSocketImpl: fakeSocketFactory(sockets) });
    const tickers: unknown[] = [];
    const trades: unknown[] = [];
    stream.subscribeTicker({ venue: 'binance', ticker: 'BTCUSDT' }, (ticker) => tickers.push(ticker));
    stream.subscribeTrades({ venue: 'binance', ticker: 'BTCUSDT' }, (trade) => trades.push(trade));
    const socket = only(sockets);
    socket.open();

    const frames = socket.framesOf('subscribe');
    const tickerFrame = frames.find((one) => one['channel'] === 'ticker')!;
    const tradeFrame = frames.find((one) => one['channel'] === 'trades')!;
    expect(tickerFrame).toMatchObject({ symbol: 'BTCUSDT', timeframe: '1m' });
    expect(tradeFrame).toMatchObject({ symbol: 'BTCUSDT', timeframe: '1m' });

    socket.receive({ op: 'frame', id: tickerFrame['id'], payload: { last: 100, bid: 99, ask: 101, timestamp: 1 } });
    socket.receive({ op: 'frame', id: tradeFrame['id'], payload: { id: 't1', price: 100, amount: 2, side: 'buy', timestamp: 1 } });
    expect(tickers).toEqual([{ last: 100, bid: 99, ask: 101, timestamp: 1 }]);
    expect(trades).toEqual([{ id: 't1', price: 100, amount: 2, side: 'buy', timestamp: 1 }]);

    // 非 bars 订阅的状态不能把页面 connected 拉下来。
    socket.receive({ op: 'status', id: tickerFrame['id'], state: 'retrying' });
    expect(stream.connected).toBe(true);
    stream.dispose();
  });

  it('markPrice / fundingRate / liquidations / bidsAsks 走各自通道', () => {
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({ url: () => 'ws://x/stream', WebSocketImpl: fakeSocketFactory(sockets) });
    const seen: Record<string, unknown[]> = { markPrice: [], fundingRate: [], liquidations: [], bidsAsks: [] };
    stream.subscribeMarkPrice({ venue: 'binance', ticker: 'BTCUSDT' }, (payload) => seen.markPrice!.push(payload));
    stream.subscribeFundingRate({ venue: 'binance', ticker: 'BTCUSDT' }, (payload) => seen.fundingRate!.push(payload));
    stream.subscribeLiquidations({ venue: 'binance' }, (payload) => seen.liquidations!.push(payload));
    stream.subscribeBidsAsks({ venue: 'binance', ticker: 'BTCUSDT' }, (payload) => seen.bidsAsks!.push(payload));
    const socket = only(sockets);
    socket.open();

    const frames = socket.framesOf('subscribe');
    const frameOf = (channel: string): Record<string, unknown> => frames.find((one) => one['channel'] === channel)!;
    expect(frameOf('markPrice')).toMatchObject({ symbol: 'BTCUSDT', timeframe: '1m' });
    expect(frameOf('fundingRate')).toMatchObject({ symbol: 'BTCUSDT', timeframe: '1m' });
    expect(frameOf('liquidations')).toMatchObject({ symbol: '*', timeframe: '1m' });
    expect(frameOf('bidsAsks')).toMatchObject({ symbol: 'BTCUSDT', timeframe: '1m' });

    socket.receive({ op: 'frame', id: frameOf('markPrice')['id'], payload: { markPrice: 100, timestamp: 1 } });
    socket.receive({ op: 'frame', id: frameOf('fundingRate')['id'], payload: { fundingRate: 0.0001, timestamp: 1 } });
    socket.receive({ op: 'frame', id: frameOf('liquidations')['id'], payload: { side: 'sell', price: 50, amount: 2, timestamp: 1 } });
    socket.receive({ op: 'frame', id: frameOf('bidsAsks')['id'], payload: { bid: 99, ask: 101, timestamp: 1 } });
    expect(seen).toEqual({
      markPrice: [{ markPrice: 100, timestamp: 1 }],
      fundingRate: [{ fundingRate: 0.0001, timestamp: 1 }],
      liquidations: [{ side: 'sell', price: 50, amount: 2, timestamp: 1 }],
      bidsAsks: [{ bid: 99, ask: 101, timestamp: 1 }],
    });
    stream.dispose();
  });

  it('私有流帧带 credential，余额/订单/持仓/成交按类型分流', () => {
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({ url: () => 'ws://x/stream', WebSocketImpl: fakeSocketFactory(sockets) });
    const seen: Record<string, unknown[]> = { balance: [], orders: [], positions: [], myTrades: [] };
    stream.subscribeBalance({ venue: 'ccxt.okx', credentialRef: 'conn-1' }, (payload) => seen.balance!.push(payload));
    stream.subscribeOrders({ venue: 'ccxt.okx', credentialRef: 'conn-1', ticker: 'BTC/USDT' }, (payload) => seen.orders!.push(payload));
    stream.subscribePositions({ venue: 'ccxt.okx', credentialRef: 'conn-1' }, (payload) => seen.positions!.push(payload));
    stream.subscribeMyTrades({ venue: 'ccxt.okx', credentialRef: 'conn-1' }, (payload) => seen.myTrades!.push(payload));
    const socket = only(sockets);
    socket.open();

    const frames = socket.framesOf('subscribe');
    const frameOf = (channel: string): Record<string, unknown> => frames.find((one) => one['channel'] === channel)!;
    expect(frameOf('balance')).toMatchObject({ credential: 'conn-1', symbol: '*', timeframe: '1m' });
    expect(frameOf('orders')).toMatchObject({ credential: 'conn-1', symbol: 'BTC/USDT' });
    expect(frameOf('positions')).toMatchObject({ credential: 'conn-1', symbol: '*' });
    expect(frameOf('myTrades')).toMatchObject({ credential: 'conn-1', symbol: '*' });

    socket.receive({ op: 'frame', id: frameOf('balance')['id'], payload: { total: { USDT: 10 }, timestamp: 1 } });
    socket.receive({ op: 'frame', id: frameOf('orders')['id'], payload: { symbol: 'BTC/USDT', side: 'buy', status: 'open' } });
    socket.receive({ op: 'frame', id: frameOf('positions')['id'], payload: { symbol: 'BTC/USDT', side: 'long' } });
    socket.receive({ op: 'frame', id: frameOf('myTrades')['id'], payload: { symbol: 'BTC/USDT', price: 1, amount: 2 } });
    expect(seen).toEqual({
      balance: [{ total: { USDT: 10 }, timestamp: 1 }],
      orders: [{ symbol: 'BTC/USDT', side: 'buy', status: 'open' }],
      positions: [{ symbol: 'BTC/USDT', side: 'long' }],
      myTrades: [{ symbol: 'BTC/USDT', price: 1, amount: 2 }],
    });
    stream.dispose();
  });

  it('dataset 订阅帧带 kind/dataset/params；series 帧保持 Hub 的旧形状（不带 kind）', () => {
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({ url: () => 'ws://x/stream', WebSocketImpl: fakeSocketFactory(sockets) });
    stream.subscribeSeries({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, () => {});
    stream.subscribeDataset('eastmoney:hot-stocks', { limit: 2 }, () => {});
    const socket = only(sockets);
    socket.open();
    const frames = socket.framesOf('subscribe');
    expect(frames).toHaveLength(2);
    expect(frames[0]).toMatchObject({
      op: 'subscribe',
      venue: 'binance',
      family: 'spot',
      symbol: 'BTCUSDT',
      timeframe: '1m',
      channel: 'bars',
    });
    // 旧客户端不发 kind，宿主按 market 处理；行情帧必须继续保持这个形状。
    expect(frames[0]).not.toHaveProperty('kind');
    expect(frames[1]).toEqual({
      op: 'subscribe',
      id: expect.any(String),
      kind: 'dataset',
      dataset: 'eastmoney:hot-stocks',
      params: { limit: 2 },
    });
    stream.dispose();
  });

  it('dataset 帧折成 {data, asOf, stale?}；只有 stale === true 才标旧', () => {
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({ url: () => 'ws://x/stream', WebSocketImpl: fakeSocketFactory(sockets) });
    const seen: unknown[] = [];
    stream.subscribeDataset('x:y', {}, (event) => seen.push(event));
    const socket = only(sockets);
    socket.open();
    const id = socket.framesOf('subscribe')[0]!['id'] as string;

    socket.receive({ op: 'frame', id, payload: { rows: [1] }, asOf: 111 });
    socket.receive({ op: 'frame', id, payload: { rows: [2] }, asOf: 222, stale: true });
    socket.receive({ op: 'frame', id, payload: { rows: [3] }, asOf: 333, stale: false });
    // 场景选择层会带 source / degraded；旧帧没有这两个字段时保持原形状。
    socket.receive({ op: 'frame', id, payload: { rows: [4] }, asOf: 444, source: 'sina:global' });
    socket.receive({ op: 'frame', id, payload: { rows: [5] }, asOf: 555, source: 'tencent:global', degraded: true });
    expect(seen).toEqual([
      { data: { rows: [1] }, asOf: 111 },
      { data: { rows: [2] }, asOf: 222, stale: true },
      { data: { rows: [3] }, asOf: 333 },
      { data: { rows: [4] }, asOf: 444, source: 'sina:global' },
      { data: { rows: [5] }, asOf: 555, source: 'tencent:global', degraded: true },
    ]);
    stream.dispose();
  });

  it('dataset 的 error 帧折成 DataError（未知码按 upstream-error，retryable 由码推导）', () => {
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({ url: () => 'ws://x/stream', WebSocketImpl: fakeSocketFactory(sockets) });
    const errors: DataError[] = [];
    stream.subscribeDataset('x:y', {}, () => {}, (error) => errors.push(error));
    const socket = only(sockets);
    socket.open();
    const id = socket.framesOf('subscribe')[0]!['id'] as string;

    socket.receive({ op: 'error', id, code: 'not-covered', message: '没有目录' });
    socket.receive({ op: 'error', id, code: 'upstream-error', message: '上游 502' });
    socket.receive({ op: 'error', id, code: 'weird-code', message: '???', providerId: 'ignored' });
    expect(errors.map((one) => [one.code, one.message, one.retryable])).toEqual([
      ['not-covered', '没有目录', false],
      ['upstream-error', '上游 502', true],
      ['upstream-error', '???', true],
    ]);
    stream.dispose();
  });

  it('market 的 status 帧驱动页面状态（retrying/down 让 connected 变 false，live 恢复）', () => {
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({ url: () => 'ws://x/stream', WebSocketImpl: fakeSocketFactory(sockets) });
    const seen: boolean[] = [];
    stream.onStatus((connected) => seen.push(connected));
    stream.subscribeSeries({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, () => {});
    const socket = only(sockets);
    const states: string[] = [stream.status];
    socket.open();
    states.push(stream.status);
    const id = socket.framesOf('subscribe')[0]!['id'] as string;

    socket.receive({ op: 'status', id, state: 'retrying' });
    states.push(stream.status);
    socket.receive({ op: 'status', id, state: 'down' });
    states.push(stream.status);
    socket.receive({ op: 'status', id, state: 'live' });
    states.push(stream.status);

    expect(states).toEqual(['retrying', 'live', 'retrying', 'down', 'live']);
    expect(seen).toEqual([false, true, false, true]);
    stream.dispose();
  });

  it('dataset 的 status 帧只改自己的句柄，不翻页面 connected/status', () => {
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({ url: () => 'ws://x/stream', WebSocketImpl: fakeSocketFactory(sockets) });
    stream.subscribeSeries({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' }, () => {});
    const handle = stream.subscribeDataset('x:y', {}, () => {});
    const socket = only(sockets);
    socket.open();
    const marketId = socket.framesOf('subscribe').find((one) => one['venue'] === 'binance')!['id'] as string;
    const datasetId = socket.framesOf('subscribe').find((one) => one['kind'] === 'dataset')!['id'] as string;
    socket.receive({ op: 'subscribed', id: datasetId });

    const states: string[] = [];
    handle.onStatus((status) => states.push(status));
    socket.receive({ op: 'status', id: datasetId, state: 'down' });
    expect(handle.status).toBe('down');
    expect(stream.status).toBe('live');
    expect(stream.connected).toBe(true);

    socket.receive({ op: 'status', id: datasetId, state: 'retrying' });
    expect(handle.status).toBe('retrying');
    expect(stream.status).toBe('live');
    expect(stream.connected).toBe(true);

    // 反向：行情的 status 只动页面，不改 dataset 句柄。
    socket.receive({ op: 'status', id: marketId, state: 'down' });
    expect(stream.status).toBe('down');
    expect(stream.connected).toBe(false);
    expect(handle.status).toBe('retrying');
    socket.receive({ op: 'status', id: marketId, state: 'live' });

    expect(states).toEqual(['live', 'down', 'retrying']);
    stream.dispose();
  });

  it('handle.refresh() 发 {op:"refresh", id}', () => {
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({ url: () => 'ws://x/stream', WebSocketImpl: fakeSocketFactory(sockets) });
    const handle = stream.subscribeDataset('x:y', {}, () => {});
    const socket = only(sockets);
    socket.open();
    const id = socket.framesOf('subscribe')[0]!['id'] as string;

    handle.refresh();
    expect(socket.sent).toContainEqual({ op: 'refresh', id });
    stream.dispose();
  });

  it('handle.stop() 发 unsubscribe、不再投递，refresh 也不再发帧', () => {
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({ url: () => 'ws://x/stream', WebSocketImpl: fakeSocketFactory(sockets) });
    const seen: unknown[] = [];
    const handle = stream.subscribeDataset('x:y', {}, (event) => seen.push(event));
    const socket = only(sockets);
    socket.open();
    const id = socket.framesOf('subscribe')[0]!['id'] as string;

    handle.stop();
    expect(socket.sent.at(-1)).toEqual({ op: 'unsubscribe', id });
    socket.receive({ op: 'frame', id, payload: { rows: [] }, asOf: 1 });
    expect(seen).toEqual([]);
    const before = socket.sent.length;
    handle.refresh();
    expect(socket.sent).toHaveLength(before);
    stream.dispose();
  });

  it('dataset 的 error 帧不重订（订阅级拒绝，重发同一个 id 不会变好）', () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({
      url: () => 'ws://x/stream',
      WebSocketImpl: fakeSocketFactory(sockets),
      reconnect: { baseMs: 10, maxMs: 10, jitter: 0 },
    });
    const errors: DataError[] = [];
    stream.subscribeDataset('x:y', {}, () => {}, (error) => errors.push(error));
    const socket = only(sockets);
    socket.open();
    const id = socket.framesOf('subscribe')[0]!['id'] as string;

    socket.receive({ op: 'error', id, code: 'upstream-error', message: '上游 502' });
    expect(errors).toHaveLength(1);
    vi.advanceTimersByTime(1_000);
    expect(socket.framesOf('subscribe')).toHaveLength(1);
    stream.dispose();
  });

  it('断线期间的 refresh 不发帧；重连只重放订阅，不重放 refresh', () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({
      url: () => 'ws://x/stream',
      WebSocketImpl: fakeSocketFactory(sockets),
      reconnect: { baseMs: 10, maxMs: 10, jitter: 0 },
    });
    const handle = stream.subscribeDataset('x:y', {}, () => {});
    const socket = only(sockets);
    socket.open();
    socket.emit('close');

    const before = socket.sent.length;
    handle.refresh();
    expect(socket.sent).toHaveLength(before);

    vi.advanceTimersByTime(20);
    const next = sockets[1]!;
    next.open();
    expect(next.framesOf('refresh')).toHaveLength(0);
    expect(next.framesOf('subscribe')).toHaveLength(1);
    handle.stop();
    stream.dispose();
  });

  it('stop 之后的 dataset 订阅不会被重连重放', () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({
      url: () => 'ws://x/stream',
      WebSocketImpl: fakeSocketFactory(sockets),
      reconnect: { baseMs: 10, maxMs: 10, jitter: 0 },
    });
    const stopped = stream.subscribeDataset('x:y', {}, () => {});
    const alive = stream.subscribeDataset('x:z', {}, () => {});
    const socket = only(sockets);
    socket.open();
    stopped.stop();

    socket.emit('close');
    vi.advanceTimersByTime(20);
    const next = sockets[1]!;
    next.open();
    const replayed = next.framesOf('subscribe');
    expect(replayed).toHaveLength(1);
    expect(replayed[0]!['dataset']).toBe('x:z');
    alive.stop();
    stream.dispose();
  });

  it('dispose 关连接、不再重连、不再投递，状态落到 down', () => {
    vi.useFakeTimers();
    const sockets: FakeSocket[] = [];
    const stream = createDataStream({
      url: () => 'ws://x/stream',
      WebSocketImpl: fakeSocketFactory(sockets),
      reconnect: { baseMs: 10, maxMs: 10, jitter: 0 },
    });
    const seen: unknown[] = [];
    stream.subscribeDataset('x:y', {}, (event) => seen.push(event));
    const socket = only(sockets);
    socket.open();
    const id = socket.framesOf('subscribe')[0]!['id'] as string;

    stream.dispose();
    expect(socket.closed).toBe(true);
    expect(stream.status).toBe('down');
    expect(stream.connected).toBe(false);
    socket.receive({ op: 'frame', id, payload: { rows: [] }, asOf: 1 });
    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(1);
    expect(seen).toEqual([]);
  });
});

describe('页面级单例', () => {
  it('sharedDataStream 只建一次；reset 之后是新的', () => {
    const first = sharedDataStream();
    expect(sharedDataStream()).toBe(first);
    resetSharedDataStream();
    expect(sharedDataStream()).not.toBe(first);
  });

  it('sharedMarketStream 与 sharedDataStream 共用同一条 socket（不另开第二条）', () => {
    const globalWithWs = globalThis as { WebSocket?: unknown };
    const original = globalWithWs.WebSocket;
    const sockets: FakeSocket[] = [];
    globalWithWs.WebSocket = fakeSocketFactory(sockets);
    try {
      const data = sharedDataStream();
      const market = sharedMarketStream();
      market.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' }, () => {});
      data.subscribeDataset('x:y', {}, () => {});
      expect(sockets).toHaveLength(1);
      expect(sockets[0]!.url).toBe(hubStreamUrl());
      sockets[0]!.open();
      expect(sockets[0]!.framesOf('subscribe')).toHaveLength(2);
      market.dispose();
    } finally {
      if (original === undefined) delete globalWithWs.WebSocket;
      else globalWithWs.WebSocket = original;
    }
  });

  it('market.dispose() 只释放自己的 series；页面连接与 dataset 订阅都活着（#8）', () => {
    const globalWithWs = globalThis as { WebSocket?: unknown };
    const original = globalWithWs.WebSocket;
    const sockets: FakeSocket[] = [];
    globalWithWs.WebSocket = fakeSocketFactory(sockets);
    try {
      const data = sharedDataStream();
      const market = sharedMarketStream();
      const bars: unknown[] = [];
      const events: unknown[] = [];
      market.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' }, (bar) => bars.push(bar));
      const handle = data.subscribeDataset('x:y', {}, (event) => events.push(event));
      const socket = only(sockets);
      socket.open();
      const marketId = socket.framesOf('subscribe').find((one) => one['venue'] === 'binance')!['id'] as string;
      const datasetId = socket.framesOf('subscribe').find((one) => one['kind'] === 'dataset')!['id'] as string;
      socket.receive({ op: 'subscribed', id: datasetId });

      market.dispose();
      // 门面只退掉自己的那条：连接还开着，dataset 的数据照常投递。
      expect(socket.sent).toContainEqual({ op: 'unsubscribe', id: marketId });
      expect(socket.closed).toBe(false);
      expect(data.connected).toBe(true);
      expect(data.status).toBe('live');
      expect(handle.status).toBe('live');
      socket.receive({ op: 'frame', id: datasetId, payload: { rows: [1] }, asOf: 7 });
      expect(events).toEqual([{ data: { rows: [1] }, asOf: 7 }]);
      expect(bars).toEqual([]);

      // 再取门面是新对象，但仍是同一条页面连接。
      const again = sharedMarketStream();
      expect(again).not.toBe(market);
      again.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' }, (bar) => bars.push(bar));
      expect(sockets).toHaveLength(1);
      expect(again.connected).toBe(true);
      socket.receive({ op: 'frame', id: socket.framesOf('subscribe').at(-1)!['id'] as string, payload: { time: 1, open: 1, high: 1, low: 1, close: 1 } });
      expect(bars).toHaveLength(1);

      handle.stop();
      expect(handle.status).toBe('down');
      data.dispose();
    } finally {
      if (original === undefined) delete globalWithWs.WebSocket;
      else globalWithWs.WebSocket = original;
    }
  });

  it('页面连接被 reset 之后，已缓存的行情门面解析到新连接（不会静默 no-op，R20）', () => {
    const globalWithWs = globalThis as { WebSocket?: unknown };
    const original = globalWithWs.WebSocket;
    const sockets: FakeSocket[] = [];
    globalWithWs.WebSocket = fakeSocketFactory(sockets);
    try {
      const market = sharedMarketStream();
      market.subscribe({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '60' }, () => {});
      expect(sockets).toHaveLength(1);
      sockets[0]!.open();

      // 页面装配方收口连接（Task 8 的 ctx.effect）；门面这时还缓存着。
      resetSharedDataStream();
      expect(sharedMarketStream()).toBe(market);
      market.subscribe({ venue: 'binance', ticker: 'ETHUSDT', timeframe: '60' }, () => {});
      expect(sockets).toHaveLength(2);
      sockets[1]!.open();
      expect(sockets[1]!.framesOf('subscribe')).toHaveLength(1);
      market.dispose();
    } finally {
      if (original === undefined) delete globalWithWs.WebSocket;
      else globalWithWs.WebSocket = original;
    }
  });
});
