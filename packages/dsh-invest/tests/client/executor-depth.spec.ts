import { expect, it, vi } from 'vitest';
import { bookQueryOf, createBookFeed, depthLevelsOf } from '../../src/client/executor-depth.ts';

it('keeps the instrument as the market ticker and maps asks/bids', () => {
  /*
   * 回归：曾经在这里按「交易所写法」去掉斜杠，把 `ANT/USDT:USDT` 变成
   * `ANTUSDT:USDT`。provider 会把后者读成「venue=ANTUSDT、symbol=USDT」，
   * 首帧永远等不到，票据于是显示「暂无盘口」而同一标的的 K 线是通的。
   */
  expect(bookQueryOf('binance', 'ANT/USDT:USDT')).toEqual({ venue: 'binance', ticker: 'ANT/USDT:USDT' });
  expect(bookQueryOf('tencent', '600519')).toEqual({ venue: 'tencent', ticker: '600519' });
  expect(depthLevelsOf({ asks: [{ price: 2, volume: 3 }], bids: [{ price: 1, volume: 4 }] })).toEqual([
    { price: '2', qty: '3', side: 'ask' },
    { price: '1', qty: '4', side: 'bid' },
  ]);
});

it('folds a one-sided book instead of throwing inside the frame callback', () => {
  expect(depthLevelsOf({ asks: [], bids: [{ price: 1, volume: 4 }] } as never)).toEqual([{ price: '1', qty: '4', side: 'bid' }]);
  expect(depthLevelsOf({ asks: [{ price: 2, volume: 3 }] } as never)).toEqual([{ price: '2', qty: '3', side: 'ask' }]);
});

it('carries the market key prefix as family/contract', () => {
  expect(bookQueryOf('binance', 'linear-usdt:BTC/USDT:USDT')).toMatchObject({
    ticker: 'linear-usdt:BTC/USDT:USDT',
    family: 'perp',
    contract: { margin: 'linear', settle: 'USDT' },
  });
  expect(bookQueryOf('longbridge', 'stock:700.HK')).toMatchObject({ family: 'stock' });
});

it('takes the market identity from the executor when the ticker has no market key', () => {
  /*
   * 长桥的 stream 只声明 stock、Polymarket 只声明 prediction；客户端缺省 spot 会在
   * 宿主能力检查那一行被判 not-covered。ticker（`700.HK`）本身看不出市场，只能靠执行器
   * 自带的 `marketType`；老会话没有它时退回票据的品种（hk/ashare → stock）。
   */
  expect(bookQueryOf('longbridge', '700.HK', 'hk')).toMatchObject({ ticker: '700.HK', family: 'stock' });
  expect(bookQueryOf('longbridge', '700.HK', 'ashare')).toMatchObject({ family: 'stock' });
  expect(bookQueryOf('polymarket', '559652', 'prediction')).toMatchObject({ family: 'prediction' });
  // ccxt 的 kind 就是市场键：它带着合约条款，不用 provider 再猜。
  expect(bookQueryOf('ccxt.binanceusdm', 'BTC/USDT:USDT', 'linear-usdt')).toMatchObject({
    family: 'perp',
    contract: { margin: 'linear', settle: 'USDT' },
  });
  // 合约家族只说了一半（`perp` 没有条款）时不猜合约，留给 provider 从 ticker 推导。
  expect(bookQueryOf('binance', 'ANT/USDT:USDT', 'perp')).toEqual({ venue: 'binance', ticker: 'ANT/USDT:USDT' });
  // binance 的 marketType 是 usdm/coinm（不是规范市场键）：同样不猜，provider 从 ticker 推导。
  expect(bookQueryOf('binance', 'ANT/USDT:USDT', 'usdm')).toEqual({ venue: 'binance', ticker: 'ANT/USDT:USDT' });
  // ticker 自带的市场键优先于 kind。
  expect(bookQueryOf('binance', 'spot:BTC/USDT', 'perp')).toMatchObject({ family: 'spot' });
});

it('feeds the first frame through one query and releases the snapshot subscription', async () => {
  const off = vi.fn();
  let push: ((book: { asks: readonly { price: number; volume: number }[]; bids: readonly { price: number; volume: number }[] }) => void) | undefined;
  const subscribeBook = vi.fn((_query: unknown, onBook: typeof push) => { push = onBook; return off; });
  const feed = createBookFeed({ subscribeBook } as never);
  const pending = feed.loadBook('binance', 'ANT/USDT:USDT', 'perp');
  expect(subscribeBook).toHaveBeenCalledWith({ venue: 'binance', ticker: 'ANT/USDT:USDT' }, expect.any(Function), expect.any(Function));
  push!({ asks: [{ price: 2, volume: 3 }], bids: [{ price: 1, volume: 4 }] });
  await expect(pending).resolves.toEqual([
    { price: '2', qty: '3', side: 'ask' },
    { price: '1', qty: '4', side: 'bid' },
  ]);
  expect(off).toHaveBeenCalledTimes(1);
});

it('resolves an empty book when the source rejects, and keeps the live subscription mapped', async () => {
  const off = vi.fn();
  let push: ((book: { asks: readonly { price: number; volume: number }[]; bids: readonly { price: number; volume: number }[] }) => void) | undefined;
  let fail: ((code: string, message: string) => void) | undefined;
  const subscribeBook = vi.fn((_query: unknown, onBook: typeof push, onError: typeof fail) => {
    push = onBook;
    fail = onError;
    return off;
  });
  const feed = createBookFeed({ subscribeBook } as never);

  const pending = feed.loadBook('longbridge', '700.HK', 'hk');
  fail!('not-covered', 'longbridge 的 stream 不覆盖市场 spot');
  await expect(pending).resolves.toEqual([]);

  const levels = vi.fn();
  feed.subscribeBook('longbridge', '700.HK', 'hk', levels);
  push!({ asks: [{ price: 2, volume: 3 }], bids: [] });
  expect(levels).toHaveBeenCalledWith([{ price: '2', qty: '3', side: 'ask' }]);
});

it('gives up on the first frame after the timeout instead of hanging the ticket', async () => {
  vi.useFakeTimers();
  try {
    const subscribeBook = vi.fn(() => () => {});
    const feed = createBookFeed({ subscribeBook } as never, 1_000);
    const pending = feed.loadBook('tencent', '600519', 'stock');
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(pending).resolves.toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
