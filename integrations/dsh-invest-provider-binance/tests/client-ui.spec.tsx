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


it('forwards the live order-book subscription into the inner ticket', () => {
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
        executor={{ executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok' }}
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

it('持仓卡的盈亏色读宿主的涨跌配色', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    const PositionCard = resolveExecutorUi('binance', 'perp').PositionCard!;
    const props = {
      executor: { executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper' as const, accountId: 'a1', venue: 'binance', health: 'ok' as const },
      account: { accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper' as const, venue: 'binance', equity: '1000', currency: 'USDT' },
      position: { executorId: 'e1', accountId: 'a1', instrument: 'BTCUSDT', mode: 'paper' as const, qty: '1', avg: '100', mark: '110', unrealizedPnl: '10', notional: '110' },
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
      position: { executorId: 'e1', accountId: 'a1', instrument: 'BTCUSDT', mode: 'paper' as const, qty: '1', avg: '100', mark: '110', unrealizedPnl: '10', notional: '110' },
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
