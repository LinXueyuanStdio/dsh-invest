import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { ChatView, buildChatRows } from '../src/ChatView.tsx';
import { TradeView } from '../src/TradeView.tsx';
import { RecordsView, filterOrders } from '../src/RecordsView.tsx';
import { TrajectoryView } from '../src/TrajectoryView.tsx';
import { flush, mount, sessionView, withManyActions } from './helpers.ts';

it('puts user actions on the right, agents on the left, and never prints raw names', () => {
  const view = sessionView();
  const rows = buildChatRows(view);
  const html = renderToStaticMarkup(<ChatView view={view} mode="balanced" onMode={() => {}} />);
  expect(html).toContain('data-align="end"');
  expect(html).toContain('data-align="start"');
  expect(html).not.toContain('order.place');
  expect(html).not.toContain('stream/disconnected');
  expect(rows.filter((r) => r.kind === 'approval')).toHaveLength(1);
});

it('shows eight rows, loads earlier, and resets to the newest page on a mode change', async () => {
  const view = withManyActions(20, sessionView());
  const chat = mount(<ChatView view={view} mode="balanced" onMode={() => {}} />);
  expect(chat.queryAll('[data-chat-row]')).toHaveLength(8);
  await flush(() => { (chat.query('[data-load-earlier]') as HTMLButtonElement).click(); });
  expect(chat.queryAll('[data-chat-row]')).toHaveLength(16);
  chat.rerender(<ChatView view={view} mode="compact" onMode={() => {}} />);
  expect(chat.queryAll('[data-chat-row]')).toHaveLength(8);
});

it('renders exactly four KPIs and no positions/orders', () => {
  const html = renderToStaticMarkup(<TradeView view={sessionView()} />);
  expect(html.match(/data-kpi=/g) ?? []).toHaveLength(4);
  for (const label of ['组合权益', '未实现盈亏', '敞口', '挂单 · 审批']) expect(html).toContain(label);
  expect(html).toContain('data-equity-placeholder');
  expect(html).not.toContain('data-position-row');
  expect(html).not.toContain('data-order-row');
});

it('renders flat records with four filters and applies the account filter', () => {
  const view = sessionView();
  const html = renderToStaticMarkup(
    <RecordsView view={view} kind="orders" filters={{}} onFilters={() => {}} visibleAccountIds={[view.accounts[0]!.accountId]} />,
  );
  expect(html.match(/data-filter=/g) ?? []).toHaveLength(4);
  expect(html).toContain('data-record-row');
  expect(html).not.toContain('data-record-card');
  expect(html).not.toContain('<table');
  const filtered = filterOrders(view.orders, {}, [view.accounts[0]!.accountId]);
  expect(filtered.every((o) => o.accountId === view.accounts[0]!.accountId)).toBe(true);
});

it('renders one trajectory row per action with seq/time/status', () => {
  const html = renderToStaticMarkup(<TrajectoryView view={sessionView()} />);
  expect((html.match(/data-trajectory-row/g) ?? []).length).toBe(sessionView().inbox.length);
  expect(html).toContain('data-trajectory-seq');
  expect(html).not.toContain('data-chat-row');
});
