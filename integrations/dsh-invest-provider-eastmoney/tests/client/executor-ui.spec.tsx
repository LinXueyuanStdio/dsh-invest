import { expect, it } from 'vitest';
import { resolveExecutorUi } from 'dsh-invest-executor-ui';
import { registerEastmoneyExecutorUi } from '../../src/client/executor-ui.tsx';

it('registers Eastmoney ETF/stock UI through the venue prefix', () => {
  let cleanup: (() => void) | undefined;
  registerEastmoneyExecutorUi({ effect: (fn) => { cleanup = fn(); } });
  try {
    for (const pluginId of ['eastmoney.sh.etf', 'eastmoney.sz.stock']) {
      expect(resolveExecutorUi(pluginId, 'etf').Ticket).toBeTypeOf('function');
      expect(resolveExecutorUi(pluginId, 'stock').PositionCard).toBeTypeOf('function');
    }
    expect(resolveExecutorUi('longbridge', 'hk').Ticket).toBeUndefined();
  } finally {
    cleanup?.();
  }
  expect(resolveExecutorUi('eastmoney.sh.etf', 'etf').Ticket).toBeUndefined();
});
