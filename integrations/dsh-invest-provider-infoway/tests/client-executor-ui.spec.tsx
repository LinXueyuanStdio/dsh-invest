import { expect, it } from 'vitest';
import { resolveExecutorUi } from 'dsh-invest-executor-ui';
import { registerInfowayExecutorUI } from '../src/client/executor-ui.tsx';

it('registers every infoway venue through the prefix', () => {
  let cleanup: (() => void) | undefined;
  registerInfowayExecutorUI({ effect: (fn) => { cleanup = fn(); } });
  try {
    for (const pluginId of ['infoway.us', 'infoway.hk', 'infoway.fx']) {
      expect(resolveExecutorUi(pluginId, 'fx').Ticket).toBeTypeOf('function');
      expect(resolveExecutorUi(pluginId, 'stock').OrderCard).toBeTypeOf('function');
    }
    expect(resolveExecutorUi('eastmoney.sh.etf', 'etf').Ticket).toBeUndefined();
  } finally {
    cleanup?.();
  }
  expect(resolveExecutorUi('infoway.us', 'stock').Ticket).toBeUndefined();
});
