import { expect, it } from 'vitest';
import { resolveExecutorUi } from 'dsh-invest-executor-ui';
import { registerTencentExecutorUi } from '../src/client/executor-ui.tsx';

it('registerTencentExecutorUi 注册 Ticket / PositionCard / OrderCard', () => {
  let dispose: (() => void) | undefined;
  registerTencentExecutorUi({ effect: (fn) => { dispose = fn(); } });
  try {
    for (const pluginId of ['tencent', 'tencent.sh', 'tencent.sz', 'tencent.bj', 'tencent.hk']) {
      const ui = resolveExecutorUi(pluginId, 'stock');
      expect(ui.Ticket, pluginId).toBeTypeOf('function');
      expect(ui.PositionCard, pluginId).toBeTypeOf('function');
      expect(ui.OrderCard, pluginId).toBeTypeOf('function');
      expect(ui.symbolIdentity, pluginId).toBeTypeOf('function');
    }
    expect(resolveExecutorUi('tencent', 'stock').symbolIdentity!({ ticker: '603667', name: '富春股份' })).toEqual({
      name: '富春股份', code: '603667', title: '富春股份 (603667)',
    });
  } finally {
    dispose?.();
  }
  for (const pluginId of ['tencent', 'tencent.sh', 'tencent.sz', 'tencent.bj', 'tencent.hk']) {
    expect(resolveExecutorUi(pluginId, 'stock').Ticket, pluginId).toBeUndefined();
    expect(resolveExecutorUi(pluginId, 'stock').symbolIdentity, pluginId).toBeUndefined();
  }
});
