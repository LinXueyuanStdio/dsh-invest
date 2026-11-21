import { expect, it } from 'vitest';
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
