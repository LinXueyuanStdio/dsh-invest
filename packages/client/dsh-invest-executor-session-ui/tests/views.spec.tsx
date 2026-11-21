import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { buildDockViews, pendingApprovalOf } from '../src/views.tsx';
import { createSessionUiState, reduceSessionUi } from '../src/state.ts';
import { sessionView, withPendingApproval } from './helpers.ts';

function render(views: ReturnType<typeof buildDockViews>) {
  return renderToStaticMarkup(<>{views.order}</>);
}

it('shows the approval first and never mounts a ticket while pending', () => {
  const view = withPendingApproval(sessionView());
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId) });
  expect(pendingApprovalOf(view, ui)).toHaveLength(1);
  const views = buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} });
  expect(views.orderKind).toBe('approval');
  const html = render(views);
  expect(html).toContain('待审批');
  expect(html).not.toContain('data-ticket-submit');
});

it('mounts one ticket only for a single selected executor with an available action', () => {
  const view = { ...sessionView(), approvals: [] };
  const base = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId) });
  const ui = reduceSessionUi(base, { type: 'open' });
  expect(buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} }).orderKind).toBe('ticket');
  const multi = reduceSessionUi(ui, { type: 'select-all-executors' });
  expect(buildDockViews({ view, ui: multi, onDecide: () => {}, onSubmitTicket: () => {} }))
    .toMatchObject({ orderKind: 'prompt', orderPrompt: 'multi-executor' });
  const done = reduceSessionUi(ui, { type: 'approval-decided', actionId: 'act-2' });
  expect(buildDockViews({ view, ui: done, onDecide: () => {}, onSubmitTicket: () => {} }).orderKind).toBe('hidden');
});

it('hides the ticket after a decision and after submit until the user expands', () => {
  const view = withPendingApproval(sessionView());
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId), pendingApprovalIds: ['act-2'] });
  let views = buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} });
  expect(views.orderKind).toBe('approval');
  const decided = reduceSessionUi(ui, { type: 'approval-decided', actionId: 'act-2' });
  views = buildDockViews({ view, ui: decided, onDecide: () => {}, onSubmitTicket: () => {} });
  expect(views.orderKind).toBe('hidden');
  expect(render(views)).not.toContain('待审批');
  expect(render(views)).not.toContain('data-ticket-submit');
  expect(render(buildDockViews({ view, ui: reduceSessionUi(decided, { type: 'open' }), onDecide: () => {}, onSubmitTicket: () => {} }))).toContain('data-ticket-submit');
});

it('never hides a live approval because of the account filter', () => {
  const view = withPendingApproval(sessionView());
  const ui = { ...createSessionUiState({ executorIds: view.executors.map((e) => e.executorId) }), selectedAccountIds: [] as string[] };
  expect(pendingApprovalOf(view, ui)).toHaveLength(1);
  expect(buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} }).orderKind).toBe('approval');
});

it('groups positions by executor and keeps orders flat', () => {
  const view = sessionView();
  const ui = createSessionUiState({ executorIds: view.executors.map((e) => e.executorId) });
  const views = buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} });
  expect(renderToStaticMarkup(<>{views.positions}</>)).toContain('data-pos-group');
  expect(renderToStaticMarkup(<>{views.orders}</>)).toContain('data-dock-order-row');
  expect(renderToStaticMarkup(<>{views.orders}</>)).not.toContain('data-card');
});

it('keeps terminal orders out of the open-orders list', () => {
  const view = {
    ...sessionView(),
    orders: [
      { clientOrderId: 'open-1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', status: 'partial', qty: '0.05', price: '68420', instrument: 'BTCUSDT', side: 'buy', time: 1 },
      { clientOrderId: 'filled-1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', status: 'filled', qty: '0.05', price: '68420', instrument: 'BTCUSDT', side: 'buy', time: 2 },
      { clientOrderId: 'canceled-1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', status: 'canceled', qty: '0.05', price: '68420', instrument: 'BTCUSDT', side: 'buy', time: 3 },
    ],
  };
  const ui = createSessionUiState({ executorIds: ['paper:binance:usdm'] });
  const html = renderToStaticMarkup(<>{buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} }).orders}</>);
  expect(html).toContain('open-1');
  expect(html).not.toContain('filled-1');
  expect(html).not.toContain('canceled-1');
});

it('shows the open-orders empty state when only filled orders remain', () => {
  const view = {
    ...sessionView(),
    orders: [
      { clientOrderId: 'filled-1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', status: 'filled', qty: '0.05', price: '68420', instrument: 'BTCUSDT', side: 'buy', time: 1 },
    ],
  };
  const ui = createSessionUiState({ executorIds: ['paper:binance:usdm'] });
  const html = renderToStaticMarkup(<>{buildDockViews({ view, ui, onDecide: () => {}, onSubmitTicket: () => {} }).orders}</>);
  expect(html).toContain('data-orders-empty');
  expect(html).not.toContain('filled-1');
});
