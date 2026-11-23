import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { resolveExecutorUi, type TicketUiProps } from 'dsh-invest-executor-ui';
import { registerCcxtExecutorUi } from '../src/client/executor-ui.tsx';

it('registers one prefix contribution for every ccxt venue', () => {
  let cleanup: (() => void) | undefined;
  registerCcxtExecutorUi({ effect: (fn) => { cleanup = fn(); } });
  try {
    for (const pluginId of ['ccxt.binance', 'ccxt.coinbase', 'ccxt.some-long-tail']) {
      expect(resolveExecutorUi(pluginId, 'spot').Ticket).toBeTypeOf('function');
      expect(resolveExecutorUi(pluginId, 'perp').PositionCard).toBeTypeOf('function');
    }
    expect(resolveExecutorUi('binance', 'spot').Ticket).toBeUndefined();
  } finally {
    cleanup?.();
  }
  expect(resolveExecutorUi('ccxt.binance', 'spot').Ticket).toBeUndefined();
});

function ticketProps(kind: string, pluginId = 'ccxt.binance'): TicketUiProps {
  const executorId = `paper:${pluginId}:${kind}`;
  return {
    executor: { executorId, pluginId, kind, mode: 'paper', accountId: 'a1', venue: pluginId, health: 'ok' },
    account: { accountId: 'a1', executorId, label: 'paper', mode: 'paper', venue: pluginId, equity: '10000', currency: 'USDT' },
    action: {
      actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step',
      target: { kind: 'executor', executorId, accountId: 'a1' }, args: {},
      capabilities: { instruments: [{ symbol: 'BTC/USDT' }] }, available: true,
      kind, pluginId, mode: 'paper',
    } as unknown as TicketUiProps['action'],
    instruments: [{ symbol: 'BTC/USDT' }],
    submit: () => {},
  };
}

it('renders the model ticket for spot and the loose form for prediction', () => {
  let cleanup: (() => void) | undefined;
  registerCcxtExecutorUi({ effect: (fn) => { cleanup = fn(); } });
  try {
    const Spot = resolveExecutorUi('ccxt.binance', 'spot').Ticket!;
    expect(renderToStaticMarkup(<Spot {...ticketProps('spot')} />)).toContain('data-executor-ui="ccxt"');
    const Prediction = resolveExecutorUi('ccxt.polymarket', 'prediction').Ticket!;
    expect(renderToStaticMarkup(<Prediction {...ticketProps('prediction', 'ccxt.polymarket')} />)).toContain('data-executor-ui="ccxt"');
  } finally {
    cleanup?.();
  }
});
