import { expect, it } from 'vitest';
import { resolveExecutorUi } from 'dsh-invest-executor-ui';
import { registerLongbridgeExecutorUi } from '../src/client/executor-ui.tsx';

it('registers Longbridge stock UI and disposes it', () => {
  let cleanup: (() => void) | undefined;
  registerLongbridgeExecutorUi({ effect: (fn) => { cleanup = fn(); } });
  try {
    for (const kind of ['stock', 'hk']) {
      const ui = resolveExecutorUi('longbridge', kind);
      expect(ui.Ticket).toBeTypeOf('function');
      expect(ui.PositionCard).toBeTypeOf('function');
      expect(ui.OrderCard).toBeTypeOf('function');
    }
    expect(resolveExecutorUi('longbridge', 'perp').Ticket).toBeUndefined();
  } finally {
    cleanup?.();
  }
  expect(resolveExecutorUi('longbridge', 'stock').Ticket).toBeUndefined();
});
