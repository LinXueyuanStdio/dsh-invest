import { expect, it, vi } from 'vitest';
import { useOrderBook, type OrderBookLevel } from 'dsh-invest-executor-ui';
import { flush, mount } from './helpers.ts';

function Probe({ loadBook, subscribeBook }: {
  loadBook?: (venue: string, instrument: string) => Promise<readonly OrderBookLevel[]>;
  subscribeBook?: (venue: string, instrument: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => () => void;
}) {
  const levels = useOrderBook({ venue: 'binance', instrument: 'BTCUSDT', ...(loadBook === undefined ? {} : { loadBook }), ...(subscribeBook === undefined ? {} : { subscribeBook }) });
  return <div data-probe>{levels.map((level) => level.price).join(',')}</div>;
}

it('loads the first book, applies the live subscription, and unsubscribes', async () => {
  const off = vi.fn();
  let push: ((levels: readonly OrderBookLevel[]) => void) | undefined;
  const loadBook = vi.fn(async () => [{ price: '100', qty: '1', side: 'bid' as const }]);
  const subscribeBook = vi.fn((_venue: string, _instrument: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => {
    push = onLevels;
    return off;
  });
  const view = mount(<Probe loadBook={loadBook} subscribeBook={subscribeBook} />);
  await flush(async () => { await Promise.resolve(); });
  expect(view.query('[data-probe]')?.textContent).toBe('100');
  await flush(() => push!([{ price: '101', qty: '2', side: 'bid' }]));
  expect(view.query('[data-probe]')?.textContent).toBe('101');
  view.unmount();
  expect(off).toHaveBeenCalledTimes(1);
});

it('does not let a late HTTP first paint overwrite a live snapshot', async () => {
  let resolveLoad: ((levels: readonly OrderBookLevel[]) => void) | undefined;
  let push: ((levels: readonly OrderBookLevel[]) => void) | undefined;
  const loadBook = vi.fn(() => new Promise<readonly OrderBookLevel[]>((resolve) => { resolveLoad = resolve; }));
  const subscribeBook = vi.fn((_venue: string, _instrument: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => {
    push = onLevels;
    return () => {};
  });
  const view = mount(<Probe loadBook={loadBook} subscribeBook={subscribeBook} />);
  await flush(async () => { await Promise.resolve(); });
  await flush(() => push!([{ price: '101', qty: '2', side: 'bid' }]));
  await flush(async () => {
    resolveLoad!([{ price: '99', qty: '3', side: 'bid' }]);
    await Promise.resolve();
  });
  expect(view.query('[data-probe]')?.textContent).toBe('101');
  view.unmount();
});
