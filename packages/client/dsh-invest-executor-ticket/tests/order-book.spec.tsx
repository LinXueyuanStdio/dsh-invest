import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { OrderBook, TICKET_CSS, ensureTicketStyles, type OrderBookLevel } from '../src/index.ts';
import { OrderFormTicket } from '../src/OrderFormTicket.tsx';
import { formTicketProps, mount } from './helpers.ts';

function tenLevels(): OrderBookLevel[] {
  const ask = Array.from({ length: 5 }, (_, i) => ({ price: `${68425 + i}.0`, qty: `${0.1 + i / 100}`, side: 'ask' as const }));
  const bid = Array.from({ length: 5 }, (_, i) => ({ price: `${68420 - i}.0`, qty: `${0.2 + i / 100}`, side: 'bid' as const }));
  return [...ask, ...bid];
}

it('caps each side at five rows and keeps asks above bids', () => {
  const html = renderToStaticMarkup(<OrderBook levels={tenLevels()} priceUnit="CNY" quantityUnit="手" />);
  expect((html.match(/data-ob-row/g) ?? []).length).toBe(10);
  expect(html.indexOf('data-ob-asks')).toBeLessThan(html.indexOf('data-ob-bids'));
  expect(html).toContain('手');
  expect(html).toContain('data-ob-foot');
  expect(html).toMatch(/买 \d+%/);
});

it('formats prices with the same digits and draws the buy/sell share bar', () => {
  const html = renderToStaticMarkup(
    <OrderBook levels={tenLevels()} priceUnit="USDT" quantityUnit="BTC" instrument="BTC/USDT" />,
  );
  expect(html).toContain('68,425.0');
  expect(html).toContain('价差 5.0');
  expect(html).toContain('BTC/USDT · USDT');
  expect(html).toContain('dsh-invest-ticket-ob-foot-bar');
  expect(html).toMatch(/width:\s*\d+%/);
});

it('stacks asks worst-to-best towards the mid and bids best-first, whatever order the source sends', () => {
  const html = renderToStaticMarkup(<OrderBook levels={tenLevels()} priceUnit="USDT" instrument="BTC/USDT" />);
  const worstAsk = html.indexOf('68,429.0');
  const bestAsk = html.indexOf('68,425.0');
  const mid = html.indexOf('68,422.5');
  const bestBid = html.indexOf('68,420.0');
  expect(worstAsk).toBeGreaterThan(-1);
  expect(worstAsk).toBeLessThan(bestAsk);
  expect(bestAsk).toBeLessThan(mid);
  expect(mid).toBeLessThan(bestBid);
  expect(html.indexOf('68,416.0')).toBeGreaterThan(bestBid);
});

it('never invents a price for an empty book', () => {
  const html = renderToStaticMarkup(<OrderBook levels={[]} priceUnit="CNY" />);
  expect(html).toContain('暂无盘口');
  expect(html).not.toMatch(/\d+\.\d{2}/);
});

it('reads as loading, not as an empty book, while the first frame is on its way', () => {
  const html = renderToStaticMarkup(<OrderBook levels={[]} priceUnit="CNY" loading />);
  expect(html).toContain('正在读取盘口');
  expect(html).not.toContain('暂无盘口');
});

it('shows the loading book while the first frame is on its way', () => {
  const view = mount(<OrderFormTicket {...formTicketProps({ market: 'stock', book: [], loadBook: () => new Promise(() => {}) })} />);
  expect(view.query('[data-ticket-book]')?.textContent).toContain('正在读取盘口');
  expect(view.query('[data-ob-empty]')).toBeNull();
  expect(view.query('[data-ticket]')?.getAttribute('data-book')).toBe('loading');
  view.unmount();
});

it('subscribes with the executor market and unsubscribes on unmount', async () => {
  let push: ((levels: readonly OrderBookLevel[]) => void) | undefined;
  const off = vi.fn();
  const subscribeBook = vi.fn((_venue: string, _instrument: string, _market: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => {
    push = onLevels;
    return off;
  });
  const view = mount(<OrderFormTicket {...formTicketProps({ market: 'stock', subscribeBook })} />);
  await act(async () => { await Promise.resolve(); });
  expect(subscribeBook).toHaveBeenCalledWith('test', '600519', 'stock', expect.any(Function));
  act(() => push!(tenLevels()));
  expect(view.query('[data-ticket-book]')?.textContent).toContain('68,425.0');
  view.unmount();
  expect(off).toHaveBeenCalledTimes(1);
});

it('does not render a book panel when the caller offers no book seam at all', () => {
  const html = renderToStaticMarkup(<OrderFormTicket {...formTicketProps()} />);
  expect(html).not.toContain('data-ticket-book');
});

it('does not refetch when only the loader identity changes', async () => {
  const first = vi.fn(async () => tenLevels());
  const second = vi.fn(async () => tenLevels());
  const view = mount(<OrderFormTicket {...formTicketProps({ market: 'stock', loadBook: first })} />);
  await act(async () => { await Promise.resolve(); });
  expect(first).toHaveBeenCalledTimes(1);
  const draft = view.query('[data-ticket-qty]');
  view.rerender(<OrderFormTicket {...formTicketProps({ market: 'stock', loadBook: second })} />);
  await act(async () => { await Promise.resolve(); });
  expect(second).not.toHaveBeenCalled();
  expect(view.query('[data-ticket-book]')).not.toBeNull();
  expect(draft).not.toBeNull();
  view.unmount();
});

it('keeps the last book across remounts so it never flashes empty during the refetch', async () => {
  const loadBook = vi.fn(async () => tenLevels());
  const first = mount(<OrderFormTicket {...formTicketProps({ market: 'stock', loadBook })} />);
  await act(async () => { await Promise.resolve(); });
  expect(first.query('[data-ticket-book]')).not.toBeNull();
  first.unmount();
  const second = mount(<OrderFormTicket {...formTicketProps({ market: 'stock', loadBook: () => new Promise(() => {}) })} />);
  expect(second.query('[data-ticket-book]')).not.toBeNull();
  second.unmount();
});

it('places the book after the submit block in DOM order', () => {
  const html = renderToStaticMarkup(
    <OrderFormTicket {...formTicketProps({ draft: { qty: '100', price: '10' }, book: tenLevels(), market: 'stock' })} />,
  );
  expect(html.indexOf('data-ticket-submit')).toBeLessThan(html.indexOf('data-ticket-book'));
});

it('scopes every selector and injects the stylesheet once', () => {
  const scopedCss = TICKET_CSS.replace(/@keyframes[^{]*\{[\s\S]*?\n\}/g, '');
  for (const selector of scopedCss.matchAll(/(^|\})\s*([^@{}][^{}]*)\{/g)) {
    for (const part of (selector[2] ?? '').split(',')) {
      const trimmed = part.trim();
      if (trimmed === '' || trimmed.startsWith('@')) continue;
      expect(trimmed.startsWith('.dsh-invest-ticket')).toBe(true);
    }
  }
  expect(TICKET_CSS).toContain('@container');
  expect(TICKET_CSS).not.toContain('@media (max-width');
  ensureTicketStyles(document);
  ensureTicketStyles(document);
  expect(document.querySelectorAll('style[data-dsh-invest-executor="ticket"]')).toHaveLength(1);
});

it('updates prices in place and highlights the changed cell without remounting', async () => {
  const levels = tenLevels();
  const view = mount(<OrderBook levels={levels} priceUnit="USDT" quantityUnit="BTC" instrument="BTC/USDT" />);
  const before = view.query('[data-ob-price]')!;
  const changed = levels.map((level) => level.side === 'ask' && level.price === '68429.0' ? { ...level, price: '68430.0' } : level);
  await act(async () => { view.rerender(<OrderBook levels={changed} priceUnit="USDT" quantityUnit="BTC" instrument="BTC/USDT" />); });
  const after = view.query('[data-ob-price]')!;
  expect(after).toBe(before);
  expect(after.textContent).toContain('68,430.0');
  expect(after.hasAttribute('data-tick')).toBe(true);
  view.unmount();
});

it('does not let a late HTTP first paint overwrite a live snapshot', async () => {
  let resolveLoad: ((levels: readonly OrderBookLevel[]) => void) | undefined;
  let push: ((levels: readonly OrderBookLevel[]) => void) | undefined;
  const loadBook = vi.fn(() => new Promise<readonly OrderBookLevel[]>((resolve) => { resolveLoad = resolve; }));
  const subscribeBook = vi.fn((_venue: string, _instrument: string, _market: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => {
    push = onLevels;
    return () => {};
  });
  const view = mount(<OrderFormTicket {...formTicketProps({ market: 'stock', loadBook, subscribeBook })} />);
  await act(async () => { await Promise.resolve(); });
  act(() => push!(tenLevels()));
  await act(async () => {
    resolveLoad!([]);
    await Promise.resolve();
  });
  expect(view.query('[data-ticket-book]')?.textContent).toContain('68,425.0');
  view.unmount();
});

it('fills only the limit price from either side and keeps grouped digits out of the draft', () => {
  const onChange = vi.fn();
  const submit = vi.fn();
  const props = formTicketProps({
    draft: { instrument: 'pick-test', qty: '200', price: '10', side: 'sell' },
    book: [
      { price: '1,250.30', qty: '80', side: 'ask' },
      { price: '1249.98', qty: '20', side: 'bid' },
      { price: '0', qty: '0', side: 'bid' },
    ],
    onChange, submit,
  });
  const view = mount(<OrderFormTicket {...props} />);
  expect(view.container.querySelectorAll('[data-ob-pick]')).toHaveLength(2);
  for (const [side, price] of [['asks', '1250.30'], ['bids', '1249.98']]) {
    const button = view.query(`[data-ob-${side}] button`) as HTMLButtonElement;
    expect(button.type).toBe('button');
    act(() => button.click());
    expect(onChange).toHaveBeenLastCalledWith({ ...props.draft, price });
  }
  expect(submit).not.toHaveBeenCalled();
  view.rerender(<OrderFormTicket {...props} draft={{ ...props.draft, type: 'market' }} />);
  expect(view.query('[data-ob-pick]')).toBeNull();
  expect(view.query('[data-ob-price]')).not.toBeNull();
  view.rerender(<OrderFormTicket {...props} draft={{ ...props.draft, instrument: '' }} />);
  expect(view.query('[data-ob-pick]')).toBeNull();
  view.unmount();
});

it('groups the symbol and quote above the order form and book', () => {
  const view = mount(<OrderFormTicket {...formTicketProps({
    draft: { instrument: 'quote-test', qty: '100', price: '10' },
    book: [{ price: '10.12', qty: '100', side: 'bid' }, { price: '10.14', qty: '200', side: 'ask' }],
  })} />);
  expect(view.query('[data-ticket-header] .dsh-invest-ticket-symbol')).not.toBeNull();
  expect(view.query('[data-ticket-header] [data-ticket-ticker]')).not.toBeNull();
  expect(view.query('[data-ticket-header] + .dsh-invest-ticket-layout [data-ticket-type]:first-child')).not.toBeNull();
  expect(view.query('[data-ticket-market-rail] [data-ticket-book]')).not.toBeNull();
  expect(view.container.querySelectorAll('[data-ticket-ticker]')).toHaveLength(1);
  const quote = view.query('[data-ticket-ticker]')!.textContent!;
  for (const text of ['参考价', '10.13', '股票', '模拟', 'CNY', 'T+1']) expect(quote).toContain(text);
  expect(quote).not.toMatch(/买一|卖一|涨停|跌停|quote-test/);
  expect(view.query('[data-limit-field] [data-ticket-limit="up"]')?.textContent).toBe('涨停 11.00');
  expect(view.query('[data-limit-field] [data-ticket-limit="down"]')?.textContent).toBe('跌停 9.00');
  expect(view.query('[data-ob-mid]')?.textContent).toContain('参考价10.13');
  view.unmount();
});

it('shows the form name on a cold catalog and the latest trade above a one-sided spread', () => {
  const onChange = vi.fn();
  const props = formTicketProps({
    onChange,
    draft: { instrument: '600022', qty: '100', price: '10' },
    book: [{ price: '10.12', qty: '100', side: 'bid' }],
    subscribeTicker: (_venue: string, _symbol: string, _market: string, push: (tick: { last: number; changePct: number }) => void) => {
      push({ last: 10.23, changePct: 2.3 });
      return () => {};
    },
  });
  const view = mount(<OrderFormTicket {...props} form={{ ...props.form, instrumentName: '山东钢铁' }} />);
  expect(view.query('.dsh-invest-ticket-symbol-name')?.textContent).toBe('山东钢铁');
  expect(view.query('.dsh-invest-ticket-symbol-code')?.textContent).toBe('600022');
  expect(view.query('[data-ob-mid]')?.textContent).toContain('最新10.23价差 —');
  act(() => (view.query('[data-ob-mid] button') as HTMLButtonElement).click());
  expect(onChange).toHaveBeenLastCalledWith({ ...props.draft, price: '10.23' });
  view.unmount();
});

it('clears the latest trade when switching symbols before the next feed responds', () => {
  const props = formTicketProps({
    draft: { instrument: 'first-symbol' },
    book: [{ price: '11.00', qty: '50', side: 'bid' }, { price: '11.02', qty: '100', side: 'ask' }],
    subscribeTicker: (_venue: string, symbol: string, _market: string, push: (tick: { last: number }) => void) => {
      if (symbol === 'first-symbol') push({ last: 10.23 });
      return () => {};
    },
  });
  const view = mount(<OrderFormTicket {...props} />);
  expect(view.query('[data-ob-mid]')?.textContent).toContain('最新10.23');
  view.rerender(<OrderFormTicket {...props} draft={{ ...props.draft, instrument: 'second-symbol' }} />);
  expect(view.query('[data-ob-mid]')?.textContent).toContain('参考价11.01');
  expect(view.query('[data-ticket-ticker-last]')?.textContent).toBe('11.01');
  view.unmount();
});

it('keeps the quote in the header with a ticker feed alone', () => {
  const view = mount(<OrderFormTicket {...formTicketProps({
    draft: { instrument: 'ticker-only', qty: '100', price: '10' },
    subscribeTicker: (_venue: string, _symbol: string, _market: string, push: (tick: { last: number; changePct: number }) => void) => {
      push({ last: 10.23, changePct: 2.3 });
      return () => {};
    },
  })} />);
  expect(view.query('[data-ticket]')?.getAttribute('data-book')).toBe('empty');
  expect(view.query('[data-ticket-ticker-last]')?.textContent).toBe('10.23');
  expect(view.query('[data-ticket-ticker-change]')?.textContent).toBe('+2.30%');
  expect(view.query('[data-ticket-ticker] [data-ticket-product]')).not.toBeNull();
  view.unmount();
});
