import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { buildDockViews, pendingApprovalOf } from '../src/views.tsx';
import { createSessionUiState, reduceSessionUi } from '../src/state.ts';
import { SPOT, sessionView, withPendingApproval } from './helpers.ts';

function render(views: ReturnType<typeof buildDockViews>) {
  return renderToStaticMarkup(<>{views.order}</>);
}

it('does not put approvals in the order dock', () => {
  const view = withPendingApproval(sessionView());
  const ui = { ...createSessionUiState({ executorIds: view.executors.map((entry) => entry.executorId) }), collapsed: false };
  const views = buildDockViews({ view, ui, onSubmitTicket: () => {} });
  expect(views.orderKind).toBe('ticket');
  expect(render(views)).toContain('data-ticket');
});

it('mounts one ticket only for a single selected executor with an available action', () => {
  const view = { ...sessionView(), approvals: [] };
  const base = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId) });
  const ui = reduceSessionUi(base, { type: 'open' });
  expect(buildDockViews({ view, ui, onSubmitTicket: () => {} }).orderKind).toBe('ticket');
  const multi = reduceSessionUi(ui, { type: 'select-all-executors' });
  expect(buildDockViews({ view, ui: multi, onSubmitTicket: () => {} }))
    .toMatchObject({ orderKind: 'prompt', orderPrompt: 'multi-executor' });
});

it('still exposes live approvals to the composer seat', () => {
  const view = withPendingApproval(sessionView());
  const ui = { ...createSessionUiState({ executorIds: view.executors.map((e) => e.executorId) }), selectedAccountIds: [] as string[] };
  expect(pendingApprovalOf(view, ui)).toHaveLength(1);
});

it('groups positions by executor and keeps orders flat', () => {
  const view = sessionView();
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId) });
  const views = buildDockViews({ view, ui, onSubmitTicket: () => {} });
  expect(renderToStaticMarkup(<>{views.positions}</>)).toContain('data-pos-group');
  expect(renderToStaticMarkup(<>{views.orders}</>)).toContain('data-dock-order-row');
  expect(renderToStaticMarkup(<>{views.orders}</>)).not.toContain('data-card');
});

it('filters positions and open orders by the dock account strips', () => {
  const view = sessionView();
  const base = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), accountIds: view.accounts.map((a) => a.accountId) });

  const onlyA3 = reduceSessionUi(base, { type: 'set-position-accounts', ids: ['a3'] });
  const positions = renderToStaticMarkup(<>{buildDockViews({ view, ui: onlyA3, onSubmitTicket: () => {} }).positions}</>);
  expect(positions).toContain('0700.HK');
  const noPositions = renderToStaticMarkup(<>{buildDockViews({ view, ui: reduceSessionUi(base, { type: 'set-position-accounts', ids: ['a1'] }), onSubmitTicket: () => {} }).positions}</>);
  expect(noPositions).not.toContain('0700.HK');

  const ordersA2 = renderToStaticMarkup(<>{buildDockViews({ view, ui: reduceSessionUi(base, { type: 'set-order-accounts', ids: ['a2'] }), onSubmitTicket: () => {} }).orders}</>);
  expect(ordersA2).toContain('c2');
  expect(ordersA2).not.toContain('c1');
  const none = renderToStaticMarkup(<>{buildDockViews({ view, ui: reduceSessionUi(base, { type: 'set-order-accounts', ids: [] }), onSubmitTicket: () => {} }).orders}</>);
  expect(none).toContain('data-orders-empty');
});

it('keeps terminal orders out of the open-orders list', () => {
  const view = {
    ...sessionView(),
    orders: [
      { clientOrderId: 'open-1', executorId: 'paper:binance:linear-usdt', accountId: 'a1', mode: 'paper' as const, status: 'partial', qty: '0.05', price: '68420', instrument: { venue: 'binance', ticker: 'BTCUSDT' }, side: 'buy' as const, time: 1 },
      { clientOrderId: 'filled-1', executorId: 'paper:binance:linear-usdt', accountId: 'a1', mode: 'paper' as const, status: 'filled', qty: '0.05', price: '68420', instrument: { venue: 'binance', ticker: 'BTCUSDT' }, side: 'buy' as const, time: 2 },
      { clientOrderId: 'canceled-1', executorId: 'paper:binance:linear-usdt', accountId: 'a1', mode: 'paper' as const, status: 'canceled', qty: '0.05', price: '68420', instrument: { venue: 'binance', ticker: 'BTCUSDT' }, side: 'buy' as const, time: 3 },
    ],
  };
  const ui = createSessionUiState({ executorIds: ['paper:binance:linear-usdt'] });
  const html = renderToStaticMarkup(<>{buildDockViews({ view, ui, onSubmitTicket: () => {} }).orders}</>);
  expect(html).toContain('open-1');
  expect(html).not.toContain('filled-1');
  expect(html).not.toContain('canceled-1');
});

it('shows the open-orders empty state when only filled orders remain', () => {
  const view = {
    ...sessionView(),
    orders: [
      { clientOrderId: 'filled-1', executorId: 'paper:binance:linear-usdt', accountId: 'a1', mode: 'paper' as const, status: 'filled', qty: '0.05', price: '68420', instrument: { venue: 'binance', ticker: 'BTCUSDT' }, side: 'buy' as const, time: 1 },
    ],
  };
  const ui = createSessionUiState({ executorIds: ['paper:binance:linear-usdt'] });
  const html = renderToStaticMarkup(<>{buildDockViews({ view, ui, onSubmitTicket: () => {} }).orders}</>);
  expect(html).toContain('data-orders-empty');
  expect(html).not.toContain('filled-1');
});

it('resolves a chart ticker against the executor declared instruments', () => {
  const view = sessionView();
  const base = { ...createSessionUiState({ executorIds: [SPOT], accountIds: ['a2'] }), collapsed: false };
  const seed = { executorId: SPOT, instrument: 'BTC/USDT', side: 'buy' as const, type: 'limit' as const, qty: '', nonce: 1 };
  const seeded = renderToStaticMarkup(<>{buildDockViews({ view, ui: base, ticketSeed: seed, onSubmitTicket: () => {} }).order}</>);
  // 清单里写的是 `BTCUSDT`；图表给的 `BTC/USDT` 归一后命中，票据必须用清单的写法。
  expect(seeded).toContain('BTCUSDT');
  expect(seeded).not.toContain('BTC/USDT');

  // 清单非空但匹配不到时不塞一条编出来的标的（否则票据会默认选一只执行器不认识的票）。
  const unknown = renderToStaticMarkup(<>{buildDockViews({
    view,
    ui: base,
    ticketSeed: { ...seed, instrument: 'ETH/USDT' },
    onSubmitTicket: () => {},
  }).order}</>);
  expect(unknown).not.toContain('ETH/USDT');
});
