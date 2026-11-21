import { expect, it } from 'vitest';
import { resolveExecutorUi } from 'dsh-invest-executor-ui';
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
