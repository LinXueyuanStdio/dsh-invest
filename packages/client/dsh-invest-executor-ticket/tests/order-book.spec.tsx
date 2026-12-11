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
  /*
   * 档位按最优在前传进来（十个 tenLevels 是 ask 68425→68429、bid 68420→68416）：
   * 卖一就是 68,425.0，价差 5.0、中间价 68,422.5。曾经把第五档当卖一，价差成了 9.0。
   */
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

it('does not paint the empty book before the loader answers, even when the caller passes []', () => {
  const model = createTicketModel(actionView({ kind: 'perp', capabilities: { instruments: [{ symbol: 'WAITUSDT' }] } }));
  const draft = createTicketDraft(model);
  const view = mount(<Ticket model={model} draft={draft} market="linear-usdt" book={[]} loadBook={() => new Promise(() => {})} onChange={() => {}} onSubmit={() => {}} />);
  expect(view.query('[data-ticket-book]')?.textContent).toContain('正在读取盘口');
  expect(view.query('[data-ob-empty]')).toBeNull();
  expect(view.query('[data-ticket]')?.getAttribute('data-book')).toBe('loading');
  view.unmount();
});

it('keeps the last book across remounts so it never flashes empty during the refetch', async () => {
  const model = createTicketModel(actionView({ kind: 'perp', capabilities: { instruments: [{ symbol: 'CACHEUSDT' }] } }));
  const draft = createTicketDraft(model);
  const loadBook = vi.fn(async () => tenLevels());
  const first = mount(<Ticket model={model} draft={draft} market="linear-usdt" loadBook={loadBook} onChange={() => {}} onSubmit={() => {}} />);
  await act(async () => { await Promise.resolve(); });
  expect(first.query('[data-ticket-book]')).not.toBeNull();
  expect(loadBook).toHaveBeenCalledTimes(1);
  first.unmount();

  // 重挂时 loader 还没有结果;缓存里的盘口应立即渲染,而不是先空白再出现。
  const second = mount(<Ticket model={model} draft={draft} market="linear-usdt" loadBook={() => new Promise(() => {})} onChange={() => {}} onSubmit={() => {}} />);
  expect(second.query('[data-ticket-book]')).not.toBeNull();
  second.unmount();
});

it('keeps the panel mounted before an instrument is chosen and shows the no-data state', () => {
  // 换一个 plugin：上一次缓存的占位只服务同一执行器，这里要看到实际的无数据态。
  const model = createTicketModel(actionView({ pluginId: 'okx', capabilities: { instruments: [] } }), undefined, { allowEmptyInstruments: true });
  const view = mount(<Ticket model={model} draft={createTicketDraft(model)} market="linear-usdt" book={[]} onChange={() => {}} onSubmit={() => {}} />);
  expect(view.query('[data-ticket-book]')).not.toBeNull();
  expect(view.query('[data-ticket-book]')?.textContent).toContain('暂无盘口');
  expect(view.query('[data-ticket]')?.getAttribute('data-book')).toBe('empty');
  view.unmount();
});

it('paints the previous cached book instead of no-data until an instrument is chosen', async () => {
  const seeded = createTicketModel(actionView({ kind: 'perp', capabilities: { instruments: [{ symbol: 'LASTUSDT' }] } }));
  const first = mount(<Ticket model={seeded} draft={createTicketDraft(seeded)} market="linear-usdt" loadBook={async () => tenLevels()} onChange={() => {}} onSubmit={() => {}} />);
  await act(async () => { await Promise.resolve(); });
  first.unmount();

  const empty = createTicketModel(actionView({ capabilities: { instruments: [] } }), undefined, { allowEmptyInstruments: true });
  const second = mount(<Ticket model={empty} draft={createTicketDraft(empty)} market="linear-usdt" loadBook={() => new Promise(() => {})} onChange={() => {}} onSubmit={() => {}} />);
  const book = second.query('[data-ticket-book]');
  expect(book?.textContent).toContain('68,425.0');
  expect(book?.textContent).toContain('LASTUSDT');
  expect(book?.textContent).not.toContain('暂无盘口');
  expect(second.query('[data-ticket]')?.getAttribute('data-book')).toBe('ready');
  second.unmount();
});

it('does not render a book panel when the caller offers no book seam at all', () => {
  const model = createTicketModel(actionView({ kind: 'perp' }));
  const html = renderToStaticMarkup(<Ticket model={model} draft={createTicketDraft(model)} onChange={() => {}} onSubmit={() => {}} />);
  expect(html).not.toContain('data-ticket-book');
});

it('does not refetch when only the loader identity changes', async () => {
  const model = createTicketModel(actionView({ kind: 'perp', capabilities: { instruments: [{ symbol: 'STABLEUSDT' }] } }));
  const draft = createTicketDraft(model);
  const first = vi.fn(async () => tenLevels());
  const second = vi.fn(async () => tenLevels());
  const view = mount(<Ticket model={model} draft={draft} market="linear-usdt" loadBook={first} onChange={() => {}} onSubmit={() => {}} />);
  await act(async () => { await Promise.resolve(); });
  expect(first).toHaveBeenCalledTimes(1);
  view.rerender(<Ticket model={model} draft={draft} market="linear-usdt" loadBook={second} onChange={() => {}} onSubmit={() => {}} />);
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
  const subscribeBook = vi.fn((_venue: string, _instrument: string, _market: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => {
    push = onLevels;
    return off;
  });
  const view = mount(<Ticket model={model} draft={draft} market="linear-usdt" subscribeBook={subscribeBook} onChange={() => {}} onSubmit={() => {}} />);
  await act(async () => { await Promise.resolve(); });
  expect(subscribeBook).toHaveBeenCalledWith('binance', 'STREAMUSDT', 'linear-usdt', expect.any(Function));
  act(() => push!(tenLevels()));
  expect(view.query('[data-ticket-book]')?.textContent).toContain('68,425.0');
  view.unmount();
  expect(off).toHaveBeenCalledTimes(1);
});

it('prefers the structured market over the ticket kind when querying the book', async () => {
  const model = createTicketModel(actionView({ kind: 'perp', capabilities: { instruments: [{ symbol: 'MARKETUSDT' }] } }));
  const draft = createTicketDraft(model);
  const subscribeBook = vi.fn((_venue: string, _instrument: string, _market: string, _onLevels: (levels: readonly OrderBookLevel[]) => void) => () => {});
  const view = mount(<Ticket model={model} draft={draft} market="linear-usdt" subscribeBook={subscribeBook} onChange={() => {}} onSubmit={() => {}} />);
  await act(async () => { await Promise.resolve(); });
  expect(subscribeBook).toHaveBeenCalledWith('binance', 'MARKETUSDT', 'linear-usdt', expect.any(Function));
  view.unmount();
});

it('updates prices in place and highlights the changed cell without remounting', async () => {
  const levels = tenLevels();
  const view = mount(<OrderBook levels={levels} priceUnit="USDT" quantityUnit="BTC" instrument="BTC/USDT" />);
  const before = view.query('[data-ob-price]')!;
  // 改卖盘最差的一档：它固定在卖盘第一行，索引不变，才能断言「同一个 DOM 节点原地更新」。
  const changed = levels.map((level) => level.side === 'ask' && level.price === '68429.0' ? { ...level, price: '68430.0' } : level);
  await act(async () => { view.rerender(<OrderBook levels={changed} priceUnit="USDT" quantityUnit="BTC" instrument="BTC/USDT" />); });
  const after = view.query('[data-ob-price]')!;
  expect(after).toBe(before);
  expect(after.textContent).toContain('68,430.0');
  expect(after.hasAttribute('data-tick')).toBe(true);
  view.unmount();
});

it('uses a background pulse for the number tick, not an opacity fade', () => {
  expect(TICKET_CSS).toContain('.dsh-invest-ticket-ob-price[data-tick]');
  expect(TICKET_CSS).toContain('background-color: color-mix(in srgb, var(--tk-text) 12%, transparent)');
  expect(TICKET_CSS).not.toContain('opacity: .35');
});

it('does not let a late HTTP first paint overwrite a live snapshot', async () => {
  const model = createTicketModel(actionView({ kind: 'perp', capabilities: { instruments: [{ symbol: 'RACEUSDT' }] } }));
  const draft = createTicketDraft(model);
  let resolveLoad: ((levels: readonly OrderBookLevel[]) => void) | undefined;
  let push: ((levels: readonly OrderBookLevel[]) => void) | undefined;
  const loadBook = vi.fn(() => new Promise<readonly OrderBookLevel[]>((resolve) => { resolveLoad = resolve; }));
  const subscribeBook = vi.fn((_venue: string, _instrument: string, _market: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => {
    push = onLevels;
    return () => {};
  });
  const view = mount(<Ticket model={model} draft={draft} market="linear-usdt" loadBook={loadBook} subscribeBook={subscribeBook} onChange={() => {}} onSubmit={() => {}} />);
  await act(async () => { await Promise.resolve(); });
  act(() => push!(tenLevels()));
  await act(async () => {
    resolveLoad!([]);
    await Promise.resolve();
  });
  expect(view.query('[data-ticket-book]')?.textContent).toContain('68,425.0');
  view.unmount();
});
