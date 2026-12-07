import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

vi.mock('dsh-invest-executor-ticket', async (importOriginal) => {
  const actual = await importOriginal<typeof import('dsh-invest-executor-ticket')>();
  return {
    ...actual,
    Ticket: (props: { readonly subscribeBook?: unknown }) => <div data-testid="ticket" data-subscribe={props.subscribeBook === undefined ? 'no' : 'yes'} />,
  };
});
import { resolveExecutorUi } from 'dsh-invest-executor-ui';
import { apply } from '../src/client/index.tsx';

it('registers Binance executor UI for perp and spot, and disposes it', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    for (const kind of ['perp', 'spot']) {
      const ui = resolveExecutorUi('binance', kind);
      expect(ui.Ticket).toBeTypeOf('function');
      expect(ui.PositionCard).toBeTypeOf('function');
      expect(ui.OrderCard).toBeTypeOf('function');
    }
    expect(resolveExecutorUi('binance', 'hk').Ticket).toBeUndefined();
  } finally {
    cleanup?.();
  }
  expect(resolveExecutorUi('binance', 'perp').Ticket).toBeUndefined();
});


it('forwards the live order-book subscription into the generic (spot) inner ticket', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    const TicketComponent = resolveExecutorUi('binance', 'spot').Ticket!;
    const action = {
      actionId: 'a1', name: 'order.place', kind: 'spot', pluginId: 'binance', mode: 'paper',
      target: { kind: 'executor' as const, executorId: 'e1', accountId: 'a1' },
      available: true, capabilities: { instruments: [{ symbol: 'BTCUSDT' }] },
    };
    const html = renderToStaticMarkup(
      <TicketComponent
        executor={{ executorId: 'e1', pluginId: 'binance', kind: 'spot', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok' }}
        account={{ accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper', venue: 'binance', equity: '1000', currency: 'USDT' }}
        action={action as never}
        instruments={[{ symbol: 'BTCUSDT' }]}
        submit={() => {}}
        subscribeBook={() => () => {}}
      />,
    );
    expect(html).toContain('data-subscribe="yes"');
  } finally {
    cleanup?.();
  }
});

it('renders the Binance perp ticket with open/close, leverage, price/qty and two submit sides', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    const TicketComponent = resolveExecutorUi('binance', 'perp').Ticket!;
    const action = {
      actionId: 'a1', name: 'order.place', kind: 'perp', pluginId: 'binance', mode: 'paper',
      target: { kind: 'executor' as const, executorId: 'e1', accountId: 'a1' },
      available: true, capabilities: { instruments: [{ symbol: 'BTCUSDT' }] },
    };
    const html = renderToStaticMarkup(
      <TicketComponent
        executor={{ executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok', marketType: 'linear-usdt' }}
        account={{ accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper', venue: 'binance', equity: '1000', currency: 'USDT', leverage: 20 }}
        action={action as never}
        instruments={[{ symbol: 'BTCUSDT' }]}
        submit={() => {}}
        book={[]}
      />,
    );
    for (const marker of ['data-binance-perp-ticket', 'data-ticket-mode="open"', 'data-ticket-mode="close"', 'data-ticket-type-select', 'data-ticket-price', 'data-ticket-qty', 'data-ticket-side-buy', 'data-ticket-side-sell', 'data-ticket-submit']) {
      expect(html).toContain(marker);
    }
    expect(html).toContain('开多');
    expect(html).toContain('开空');
    expect(html).toContain('20x');
    expect(html).toContain('可用');
  } finally {
    cleanup?.();
  }
});

it('持仓卡的盈亏色读宿主的涨跌配色', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    const PositionCard = resolveExecutorUi('binance', 'perp').PositionCard!;
    const props = {
      executor: { executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper' as const, accountId: 'a1', venue: 'binance', health: 'ok' as const },
      account: { accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper' as const, venue: 'binance', equity: '1000', currency: 'USDT' },
      position: { executorId: 'e1', accountId: 'a1', instrument: { venue: 'binance', ticker: 'BTCUSDT' }, mode: 'paper' as const, qty: '1', avg: '100', mark: '110', unrealizedPnl: '10', notional: '110' },
    };
    expect(renderToStaticMarkup(<PositionCard {...props} />)).toContain('var(--dsh-invest-up');
    const losing = { ...props, position: { ...props.position, unrealizedPnl: '-10' } };
    expect(renderToStaticMarkup(<PositionCard {...losing} />)).toContain('var(--dsh-invest-down');
  } finally {
    cleanup?.();
  }
});

it('read-only position cards omit the close/protect actions', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    const PositionCard = resolveExecutorUi('binance', 'perp').PositionCard!;
    const props = {
      executor: { executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper' as const, accountId: 'a1', venue: 'binance', health: 'ok' as const },
      account: { accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper' as const, venue: 'binance', equity: '1000', currency: 'USDT' },
      position: { executorId: 'e1', accountId: 'a1', instrument: { venue: 'binance', ticker: 'BTCUSDT' }, mode: 'paper' as const, qty: '1', avg: '100', mark: '110', unrealizedPnl: '10', notional: '110' },
    };
    const readOnlyHtml = renderToStaticMarkup(<PositionCard {...props} readOnly />);
    expect(readOnlyHtml).not.toContain('data-pos-action');
    const actionHtml = renderToStaticMarkup(<PositionCard {...props} onAction={() => {}} />);
    expect(actionHtml).toContain('data-pos-action="close"');
    expect(actionHtml).toContain('data-pos-action="protect"');
  } finally {
    cleanup?.();
  }
});

it('订单 kind=liquidation 时画强平徽标', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    const OrderCard = resolveExecutorUi('binance', 'perp').OrderCard!;
    const html = renderToStaticMarkup(
      <OrderCard
        executor={{ executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok', marketType: 'linear-usdt' }}
        account={{ accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper', venue: 'binance', equity: '0', currency: 'USDT' }}
        order={{
          clientOrderId: 'liq-1', executorId: 'e1', accountId: 'a1', mode: 'paper',
          status: 'filled', qty: '1', price: '50000', kind: 'liquidation',
          instrument: { venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT:USDT' }, side: 'sell', source: 'external',
        }}
      />,
    );
    expect(html).toContain('data-order-liquidation');
    expect(html).toContain('强平');
  } finally {
    cleanup?.();
  }
});
