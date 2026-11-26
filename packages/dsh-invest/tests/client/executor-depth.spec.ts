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

it('feeds the first frame through one query and releases the snapshot subscription', async () => {
  const off = vi.fn();
  let push: ((book: { asks: readonly { price: number; volume: number }[]; bids: readonly { price: number; volume: number }[] }) => void) | undefined;
  const subscribeBook = vi.fn((_query: unknown, onBook: typeof push) => { push = onBook; return off; });
  const feed = createBookFeed({ subscribeBook } as never);
  const pending = feed.loadBook('binance', 'ANT/USDT:USDT');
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

  const pending = feed.loadBook('longbridge', '700.HK');
  fail!('not-covered', 'longbridge 的 stream 不覆盖市场 spot');
  await expect(pending).resolves.toEqual([]);

  const levels = vi.fn();
  feed.subscribeBook('longbridge', '700.HK', levels);
  push!({ asks: [{ price: 2, volume: 3 }], bids: [] });
  expect(levels).toHaveBeenCalledWith([{ price: '2', qty: '3', side: 'ask' }]);
});

it('gives up on the first frame after the timeout instead of hanging the ticket', async () => {
  vi.useFakeTimers();
  try {
    const subscribeBook = vi.fn(() => () => {});
    const feed = createBookFeed({ subscribeBook } as never, 1_000);
    const pending = feed.loadBook('tencent', '600519');
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(pending).resolves.toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
