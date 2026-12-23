import { expect, it } from 'vitest';
import { resolveExecutorUi } from 'dsh-invest-executor-ui';
import { registerPolymarketExecutorUi } from '../src/client/executor-ui.tsx';

it('registerPolymarketExecutorUi 注册 Ticket / PositionCard / OrderCard', () => {
  let dispose: (() => void) | undefined;
  registerPolymarketExecutorUi({ effect: (fn) => { dispose = fn(); } });
  try {
    for (const pluginId of ['polymarket']) {
      const ui = resolveExecutorUi(pluginId, 'stock');
      expect(ui.Ticket, pluginId).toBeTypeOf('function');
      expect(ui.PositionCard, pluginId).toBeTypeOf('function');
      expect(ui.OrderCard, pluginId).toBeTypeOf('function');
      expect(ui.symbolIdentity, pluginId).toBeTypeOf('function');
    }
    expect(resolveExecutorUi('polymarket', 'prediction').symbolIdentity!({
      ticker: 'token-12', name: 'Will it rain today? · Yes',
    })).toEqual({ name: 'Will it rain today?', code: 'Yes', title: 'Will it rain today? · Yes' });
  } finally {
    dispose?.();
  }
  for (const pluginId of ['polymarket']) {
    expect(resolveExecutorUi(pluginId, 'stock').Ticket, pluginId).toBeUndefined();
    expect(resolveExecutorUi(pluginId, 'stock').symbolIdentity, pluginId).toBeUndefined();
  }
});
