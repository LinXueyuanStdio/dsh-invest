import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { AccountView, ExecutorView, OrderView } from 'dsh-invest-executor-api';
import { OrderCardFrame } from '../src/order-card-frame.tsx';
import type { Translate } from 'dsh-invest-executor-ticket';

const executor: ExecutorView = {
  executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper',
  accountId: 'a1', venue: 'binance', health: 'ok',
};
const account: AccountView = {
  accountId: 'a1', executorId: 'paper:binance:usdm', label: 'Binance', mode: 'paper', venue: 'binance', equity: '10000', currency: 'USDT',
};
const order: OrderView = {
  clientOrderId: 'c1', executorId: executor.executorId, accountId: account.accountId, mode: 'paper',
  status: 'partial', qty: '0.05', price: '68420', filledQty: '0.02', instrument: 'BTCUSDT', side: 'buy', orderType: 'limit', time: 1_790_000_000_000,
};
const venue = { mark: 'B', accent: '#f0b90b', name: 'Binance' };

it('renders the order slip with side rail, quote block, status and cancel', () => {
  const onAction = vi.fn();
  const html = renderToStaticMarkup(
    <OrderCardFrame t={undefined} executor={executor} account={account} order={order} venue={venue} provider="binance" onAction={onAction} />,
  );
  expect(html).toContain('data-dock-order-row');
  expect(html).toContain('data-executor-ui="binance"');
  expect(html).toContain('data-executor-ui-slot="order"');
  expect(html).toContain('data-order-side="buy"');
  expect(html).toContain('data-order-status="partial"');
  expect(html).toContain('BTCUSDT');
  expect(html).toContain('买入');
  expect(html).toContain('限价');
  expect(html).toContain('0.05');
  expect(html).toContain('@ 68420');
  expect(html).toContain('≈ 3,421 USDT');
  expect(html).toContain('部分成交');
  expect(html).toContain('0.02 / 0.05');
  expect(html).toContain('撤单');
  expect(html).toContain('dsh-invest-executor-order-rail');
});

it('renders the history variant as a compact two-line card without a cancel action', () => {
  const onAction = vi.fn();
  const html = renderToStaticMarkup(
    <OrderCardFrame t={undefined} executor={executor} account={account} order={order} venue={venue} provider="binance" variant="history" onAction={onAction} />,
  );
  expect(html).toContain('data-compact="true"');
  expect(html).toContain('data-order-status="partial"');
  expect(html).toContain('data-order-side="buy"');
  expect(html).toContain('BTCUSDT');
  expect(html).toContain('0.05 @ 68,420');
  expect(html).toContain('0.02 / 0.05');
  expect(html).toContain('Binance');
  expect(html).toContain('c1');
  expect(html).not.toContain('data-order-action="cancel"');
});

it('uses the English copy, a filled progress and no cancel without an action', () => {
  const t = Object.assign((key: string) => key, { locale: 'en' }) as Translate;
  const filled: OrderView = { ...order, status: 'filled', filledQty: '0.05', side: 'sell' };
  const html = renderToStaticMarkup(
    <OrderCardFrame t={t} executor={executor} account={account} order={filled} venue={venue} provider="binance" />,
  );
  expect(html).toContain('Sell');
  expect(html).toContain('Filled');
  expect(html).toContain('data-order-side="sell"');
  expect(html).not.toContain('data-order-action="cancel"');
  expect(html).toContain('aria-valuenow="100"');
});
