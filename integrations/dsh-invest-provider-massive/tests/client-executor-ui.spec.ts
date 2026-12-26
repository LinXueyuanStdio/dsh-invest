import { expect, it } from 'vitest';
import { resolveExecutorUi } from 'dsh-invest-executor-ui';
import { registerMassiveExecutorUi } from '../src/client/executor-ui.tsx';

it('registerMassiveExecutorUi 注册 Ticket / PositionCard / OrderCard', () => {
  let dispose: (() => void) | undefined;
  registerMassiveExecutorUi({ effect: (fn) => { dispose = fn(); } });
  try {
    const ui = resolveExecutorUi('massive', 'stock');
    expect(ui.Ticket).toBeTypeOf('function');
    expect(ui.PositionCard).toBeTypeOf('function');
    expect(ui.OrderCard).toBeTypeOf('function');
  } finally {
    dispose?.();
  }
  expect(resolveExecutorUi('massive', 'stock').Ticket).toBeUndefined();
});
