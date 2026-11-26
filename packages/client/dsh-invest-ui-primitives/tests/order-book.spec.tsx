import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { OrderBook, type OrderBookFormat } from '../src/order-book.tsx';
import { flush, mount } from './helpers/render.tsx';

const format: OrderBookFormat = {
  price: (value) => value.toFixed(2),
  size: (value) => String(value),
  total: (value) => String(value),
};

const COLUMNS = { price: 'Price', size: 'Size', total: 'Total' };
const MID = { bid: 'Bid 9.99', ask: 'Ask 10.01', spread: 'Spread 0.02' };
const TEST_IDS = {
  row: (side: 'ask' | 'bid', level: number) => `${side}-${level}`,
  head: 'head',
  mid: 'mid',
  bestBid: 'best-bid',
  bestAsk: 'best-ask',
  spread: 'spread',
};

const ASKS = [{ price: 10.01, size: 300 }, { price: 10.02, size: 200 }];
const BIDS = [{ price: 9.99, size: 800 }, { price: 9.98, size: 200 }];

afterEach(() => { vi.useRealTimers(); });

describe('OrderBook', () => {
  it('draws header, asks far-to-best, bids best-to-far and cumulative totals', async () => {
    const view = mount(
      <OrderBook
        asks={ASKS}
        bids={BIDS}
        rows={3}
        columns={COLUMNS}
        format={format}
        levelLabel={(side, level) => `${side === 'ask' ? '卖' : '买'}${level}`}
        mid={MID}
        testIds={TEST_IDS}
      />,
    );
    await flush(() => {});
    expect(view.query('[data-testid="head"]')?.textContent).toBe('PriceSizeTotal');
    expect(view.query('[data-testid="mid"]')?.textContent).toBe('Bid 9.99Ask 10.01Spread 0.02');
    expect(view.query('[data-testid="best-bid"]')?.textContent).toBe('Bid 9.99');
    expect(view.query('[data-testid="spread"]')?.textContent).toBe('Spread 0.02');

    // 空档在最外侧（卖3），卖2/卖1 依次靠近中间。
    expect(view.query('[data-testid="ask-3"]')?.textContent).toContain('卖3');
    expect(view.query('[data-testid="ask-3"]')?.textContent).toContain('—');
    expect(view.query('[data-testid="ask-2"]')?.textContent).toContain('10.02');
    expect(view.query('[data-testid="ask-2"]')?.textContent).toContain('500');
    expect(view.query('[data-testid="ask-1"]')?.textContent).toContain('300');

    expect(view.query('[data-testid="bid-1"]')?.textContent).toContain('9.99');
    expect(view.query('[data-testid="bid-1"]')?.textContent).toContain('800');
    expect(view.query('[data-testid="bid-2"]')?.textContent).toContain('1000');
    expect(view.query('[data-testid="bid-3"]')?.textContent).toContain('—');
    view.unmount();
  });

  it('can drop the level column and use quote-value totals', async () => {
    const view = mount(
      <OrderBook
        asks={[{ price: 10, size: 2 }]}
        bids={[{ price: 9, size: 3 }]}
        rows={1}
        columns={COLUMNS}
        format={format}
        totalBasis="quote"
        testIds={TEST_IDS}
      />,
    );
    await flush(() => {});
    const book = view.query('.dsh-invest-ui-book');
    expect(book?.classList.contains('is-leveled')).toBe(false);
    expect(view.query('[data-testid="ask-1"]')?.textContent).not.toContain('卖1');
    expect(view.query('[data-testid="ask-1"]')?.textContent).toContain('20');
    expect(view.query('[data-testid="bid-1"]')?.textContent).toContain('27');
    view.unmount();
  });

  it('flashes only the changed row and reuses the others', async () => {
    vi.useFakeTimers();
    const price = vi.fn(format.price);
    const ordered: OrderBookFormat = { ...format, price };
    const view = mount(
      <OrderBook
        asks={ASKS}
        bids={BIDS}
        rows={3}
        columns={COLUMNS}
        format={ordered}
        levelLabel={(side, level) => `${side === 'ask' ? '卖' : '买'}${level}`}
        mid={MID}
        testIds={TEST_IDS}
      />,
    );
    await flush(() => {});
    const unchanged = view.query('[data-testid="bid-2"]');
    price.mockClear();

    view.rerender(
      <OrderBook
        asks={ASKS}
        bids={[{ price: 9.99, size: 900 }, BIDS[1]!]}
        rows={3}
        columns={COLUMNS}
        format={ordered}
        levelLabel={(side, level) => `${side === 'ask' ? '卖' : '买'}${level}`}
        mid={MID}
        testIds={TEST_IDS}
      />,
    );
    await flush(() => {});
    // 只有变了的 bid-1 重渲染：它的三列各调一次格式化。
    expect(price.mock.calls.length).toBeLessThan(6);
    expect(view.query('[data-testid="bid-2"]')).toBe(unchanged);
    expect(view.query('[data-testid="bid-1"]')?.getAttribute('data-flash')).toBe('1');

    act(() => { vi.advanceTimersByTime(400); });
    expect(view.query('[data-testid="bid-1"]')?.getAttribute('data-flash')).toBeNull();
    view.unmount();
  });
});
