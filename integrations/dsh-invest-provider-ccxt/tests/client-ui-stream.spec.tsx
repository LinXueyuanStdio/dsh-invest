import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { resolveExecutorUi, type TicketUiProps } from 'dsh-invest-executor-ui';
import { registerCcxtExecutorUi } from '../src/client/executor-ui.tsx';

vi.mock('dsh-invest-executor-ticket', async (importOriginal) => {
  const actual = await importOriginal<typeof import('dsh-invest-executor-ticket')>();
  return {
    ...actual,
    Ticket: (props: { readonly subscribeBook?: unknown }) => <div data-testid="ticket" data-subscribe={props.subscribeBook === undefined ? 'no' : 'yes'} />,
  };
});

function ticketProps(): TicketUiProps {
  const executorId = 'paper:ccxt.binance:spot';
  return {
    executor: { executorId, pluginId: 'ccxt.binance', kind: 'spot', mode: 'paper', accountId: 'a1', venue: 'ccxt.binance', health: 'ok' },
    account: { accountId: 'a1', executorId, label: 'paper', mode: 'paper', venue: 'ccxt.binance', equity: '10000', currency: 'USDT' },
    action: {
      actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step',
      target: { kind: 'executor', executorId, accountId: 'a1' }, args: {},
      capabilities: { instruments: [{ symbol: 'BTC/USDT' }] }, available: true,
      kind: 'spot', pluginId: 'ccxt.binance', mode: 'paper',
    } as unknown as TicketUiProps['action'],
    instruments: [{ symbol: 'BTC/USDT' }],
    submit: () => {},
  };
}

it('forwards the live order-book subscription into the ccxt model ticket', () => {
  let cleanup: (() => void) | undefined;
  registerCcxtExecutorUi({ effect: (fn) => { cleanup = fn(); } });
  try {
    const TicketComponent = resolveExecutorUi('ccxt.binance', 'spot').Ticket!;
    const html = renderToStaticMarkup(<TicketComponent {...ticketProps()} subscribeBook={() => () => {}} />);
    expect(html).toContain('data-subscribe="yes"');
  } finally {
    cleanup?.();
  }
});
