import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { resolveExecutorUi, type TicketUiProps } from 'dsh-invest-executor-ui';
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

it('renders the Eastmoney A-share form', () => {
  let cleanup: (() => void) | undefined;
  registerEastmoneyExecutorUi({ effect: (fn) => { cleanup = fn(); } });
  try {
    const Ticket = resolveExecutorUi('eastmoney.sh.etf', 'etf').Ticket!;
    const executorId = 'paper:eastmoney.sh.etf:etf';
    const props: TicketUiProps = {
      executor: { executorId, pluginId: 'eastmoney.sh.etf', kind: 'etf', mode: 'paper', accountId: 'a1', venue: 'eastmoney.sh.etf', health: 'ok' },
      account: { accountId: 'a1', executorId, label: 'paper', mode: 'paper', venue: 'eastmoney.sh.etf', equity: '10000', currency: 'CNY' },
      action: {
        actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step',
        target: { kind: 'executor', executorId, accountId: 'a1' }, args: {},
        capabilities: { instruments: [{ symbol: '510300.SH' }] }, available: true,
        kind: 'etf', pluginId: 'eastmoney.sh.etf', mode: 'paper',
      } as TicketUiProps['action'],
      instruments: [{ symbol: '510300.SH' }],
      submit: () => {},
    };
    const html = renderToStaticMarkup(<Ticket {...props} />);
    expect(html).toContain('data-executor-ui="eastmoney"');
    expect(html).toContain('510300.SH');
  } finally {
    cleanup?.();
  }
});
