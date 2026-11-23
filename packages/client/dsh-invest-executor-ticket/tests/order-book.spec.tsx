import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { OrderBook, TICKET_CSS, ensureTicketStyles, type OrderBookLevel } from '../src/index.ts';
import { Ticket } from '../src/Ticket.tsx';
import { createTicketModel } from '../src/model.ts';
import { createTicketDraft } from '../src/call.ts';
import { actionView, mount } from './helpers.ts';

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
  expect(html).toContain('价差 9.0');
  expect(html).toContain('BTC/USDT · USDT');
  expect(html).toContain('dsh-invest-ticket-ob-foot-bar');
  expect(html).toMatch(/width:\s*\d+%/);
});

it('never invents a price for an empty book', () => {
  const html = renderToStaticMarkup(<OrderBook levels={[]} priceUnit="CNY" />);
  expect(html).toContain('暂无盘口');
  expect(html).not.toMatch(/\d+\.\d{2}/);
});

it('keeps the last book across remounts so it never flashes empty during the refetch', async () => {
  const model = createTicketModel(actionView({ kind: 'perp', capabilities: { instruments: [{ symbol: 'CACHEUSDT' }] } }));
  const draft = createTicketDraft(model);
  const loadBook = vi.fn(async () => tenLevels());
  const first = mount(<Ticket model={model} draft={draft} loadBook={loadBook} onChange={() => {}} onSubmit={() => {}} />);
  await act(async () => { await Promise.resolve(); });
  expect(first.query('[data-ticket-book]')).not.toBeNull();
  expect(loadBook).toHaveBeenCalledTimes(1);
  first.unmount();

  // 重挂时 loader 还没有结果;缓存里的盘口应立即渲染,而不是先空白再出现。
  const second = mount(<Ticket model={model} draft={draft} loadBook={() => new Promise(() => {})} onChange={() => {}} onSubmit={() => {}} />);
  expect(second.query('[data-ticket-book]')).not.toBeNull();
  second.unmount();
});

it('does not refetch when only the loader identity changes', async () => {
  const model = createTicketModel(actionView({ kind: 'perp', capabilities: { instruments: [{ symbol: 'STABLEUSDT' }] } }));
  const draft = createTicketDraft(model);
  const first = vi.fn(async () => tenLevels());
  const second = vi.fn(async () => tenLevels());
  const view = mount(<Ticket model={model} draft={draft} loadBook={first} onChange={() => {}} onSubmit={() => {}} />);
  await act(async () => { await Promise.resolve(); });
  expect(first).toHaveBeenCalledTimes(1);
  view.rerender(<Ticket model={model} draft={draft} loadBook={second} onChange={() => {}} onSubmit={() => {}} />);
  await act(async () => { await Promise.resolve(); });
  expect(second).not.toHaveBeenCalled();
  expect(view.query('[data-ticket-book]')).not.toBeNull();
  view.unmount();
});

it('places the book after the submit block in DOM order', () => {
  const model = createTicketModel(actionView({ kind: 'perp' }));
  const html = renderToStaticMarkup(
    <Ticket model={model} draft={{ ...createTicketDraft(model), qty: '0.05', price: '68420' }} onChange={() => {}} onSubmit={() => {}} book={tenLevels()} />,
  );
  expect(html.indexOf('data-ticket-submit')).toBeLessThan(html.indexOf('data-ticket-book'));
});

it('scopes every selector and injects the stylesheet once', () => {
  // @keyframes 里的 from/to 是动画步骤，不是需要命名空间的选择器；先整段剔掉再扫。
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

it('applies streamed depth updates without a reload and unsubscribes', async () => {
  const model = createTicketModel(actionView({ kind: 'perp', capabilities: { instruments: [{ symbol: 'STREAMUSDT' }] } }));
  const draft = createTicketDraft(model);
  let push: ((levels: readonly OrderBookLevel[]) => void) | undefined;
  const off = vi.fn();
  const subscribeBook = vi.fn((_venue: string, _instrument: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => {
    push = onLevels;
    return off;
  });
  const view = mount(<Ticket model={model} draft={draft} subscribeBook={subscribeBook} onChange={() => {}} onSubmit={() => {}} />);
  await act(async () => { await Promise.resolve(); });
  expect(subscribeBook).toHaveBeenCalledWith('binance', 'STREAMUSDT', expect.any(Function));
  act(() => push!(tenLevels()));
  expect(view.query('[data-ticket-book]')?.textContent).toContain('68,425.0');
  view.unmount();
  expect(off).toHaveBeenCalledTimes(1);
});
