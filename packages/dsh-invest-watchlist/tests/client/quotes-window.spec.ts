import { describe, expect, it, vi } from 'vitest';
import type { WatchlistColumnContribution, WatchlistItem } from 'dsh-invest/client/service';
import { quotesFieldsOf, quotesRowsOf, quotesStreamOf, quotesWindowOf } from '../../src/client/quotes-window.ts';
import type { ResolvedColumn } from '../../src/client/columns.ts';

function item(id: string, market?: string): WatchlistItem {
  return {
    id: `m-${id}`,
    instrumentId: id,
    ...(market === undefined ? {} : { market }),
    groupId: 'g',
    order: 0,
    addedAt: 1,
  } as WatchlistItem;
}

function column(id: string, data?: readonly string[]): ResolvedColumn {
  return {
    contribution: {
      id,
      title: id,
      width: 80,
      ...(data === undefined ? {} : { data }),
      cell: () => null,
    } as WatchlistColumnContribution,
    width: 80,
    visible: true,
    order: 0,
  };
}

describe('可见窗口', () => {
  it('可见列字段并集 + 行的 market 提示', () => {
    const columns = [
      column('dsh-invest-watchlist:price', ['price']),
      column('tencent:open', ['open']),
      column('dsh-invest-watchlist:name'),
    ];
    expect(quotesWindowOf([item('a', 'stock'), item('b')], ['a', 'b'], columns)).toEqual({
      rows: [{ id: 'a', market: 'stock' }, { id: 'b' }],
      fields: ['open', 'price'],
    });
  });

  it('quotesFieldsOf 只并可见列声明的字段', () => {
    const columns = [
      column('dsh-invest-watchlist:price', ['price']),
      column('tencent:open', ['open']),
      column('dsh-invest-watchlist:name'),
      column('x:price', ['price']),
    ];
    expect(quotesFieldsOf(columns)).toEqual(['open', 'price']);
  });

  it('quotesRowsOf 只映射报来的 id，重复保序', () => {
    const marketById = new Map([['a', 'stock'], ['b', 'etf']]);
    expect(quotesRowsOf(['a', 'a', 'b', 'c'], marketById)).toEqual([
      { id: 'a', market: 'stock' },
      { id: 'b', market: 'etf' },
      { id: 'c' },
    ]);
  });

  it('显式场所随行进请求，不要求 id 里带', () => {
    const venueById = new Map([['BTC/USDT', 'binance']]);
    expect(quotesRowsOf(['BTC/USDT'], new Map(), undefined, venueById)).toEqual([
      { id: 'BTC/USDT', venue: 'binance' },
    ]);
    expect(quotesWindowOf(
      [{ id: 'm-1', instrumentId: 'BTC/USDT', provider: 'binance', groupId: 'g', order: 0, addedAt: 1 } as never],
      ['BTC/USDT'],
      [],
    ).rows[0]).toMatchObject({ venue: 'binance' });
  });

  it('持仓行的 quoteId 带场所:可见窗口按它取键', () => {
    const position = {
      id: 'm-1',
      instrumentId: 'ANT/USDT:USDT',
      quoteId: 'binance:ANT/USDT:USDT',
      provider: 'binance',
      ticker: 'ANT/USDT:USDT',
      market: 'linear-usdt',
      groupId: 'g',
      order: 0,
      addedAt: 1,
    } as WatchlistItem;
    expect(quotesWindowOf([position], ['binance:ANT/USDT:USDT'], []).rows).toEqual([{
      id: 'binance:ANT/USDT:USDT',
      venue: 'binance',
      ticker: 'ANT/USDT:USDT',
      market: 'linear-usdt',
    }]);
  });

  it('features 没有 quoteFields 时不走新面', () => {
    const subscribe = vi.fn(() => () => undefined);
    const subscribeRows = vi.fn(() => () => undefined);
    const stream = quotesStreamOf({ subscribe, subscribeRows } as never, ['watchlist']);
    stream?.subscribe({ rows: [{ id: 'a' }], fields: ['pe'], refreshSec: 5 }, () => {});
    expect(subscribe).toHaveBeenCalled();
    expect(subscribeRows).not.toHaveBeenCalled();
  });

  it('旧面没有 subscribeRows 时退回 ids', () => {
    const old = { subscribe: vi.fn(() => () => undefined) };
    const stream = quotesStreamOf(old as never);
    stream?.subscribe({ rows: [{ id: 'a' }], fields: ['pe'], refreshSec: 5 }, () => {});
    expect(old.subscribe).toHaveBeenCalledWith(['a'], { refreshSec: 5 }, expect.any(Function), undefined, undefined);
  });

  it('新面 subscribeRows 原样收窗口', () => {
    const subscribeRows = vi.fn(() => () => undefined);
    const stream = quotesStreamOf({ subscribe: vi.fn(), subscribeRows } as never);
    const window = { rows: [{ id: 'a' }], fields: ['pe'], refreshSec: 5 };
    stream?.subscribe(window, () => {});
    expect(subscribeRows).toHaveBeenCalledWith(window, expect.any(Object));
  });
});
