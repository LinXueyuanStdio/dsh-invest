import { expect, it } from 'vitest';
import { resolveExecutorUi } from 'dsh-invest-executor-ui';
import { apply } from '../src/client/index.ts';

it('沪深两市均注册下单、持仓和挂单组件，卸载后一起移除', () => {
  let dispose: (() => void) | undefined;
  const venues = ['baostock.sh.stock', 'baostock.sz.stock'];
  apply({ effect: fn => { dispose = fn(); } });
  try {
    for (const venue of venues) {
      const ui = resolveExecutorUi(venue, 'stock');
      expect(ui.Ticket).toBeTypeOf('function');
      expect(ui.PositionCard).toBeTypeOf('function');
      expect(ui.OrderCard).toBeTypeOf('function');
    }
  } finally {
    dispose?.();
  }
  for (const venue of venues) expect(resolveExecutorUi(venue, 'stock').Ticket).toBeUndefined();
});
