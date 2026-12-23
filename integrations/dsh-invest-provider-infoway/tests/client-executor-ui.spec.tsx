import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { resolveExecutorUi, type TicketUiProps } from 'dsh-invest-executor-ui';
import { registerInfowayExecutorUI } from '../src/client/executor-ui.tsx';

import type { ExecutorScope, TradingAccount } from 'dsh-invest';
import { infowayManifests } from '../src/shared/manifest.ts';
import { keyOptions, quietClient } from './helpers.ts';

const scope: ExecutorScope = {
  root: '/tmp/infoway-form',
  now: () => 1_800_000_000_000,
  credentialStore: () => { throw new Error('unexpected credentials'); },
  egress: async () => { throw new Error('unexpected network'); },
  paper: {
    bar: async () => undefined,
    orderFlow: async () => null,
    instrument: async () => undefined,
    funding: async () => [],
  },
};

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

it.each(infowayManifests({ client: quietClient(), ...keyOptions() }))('renders the $id paper factory form', async manifest => {
  let cleanup: (() => void) | undefined;
  registerInfowayExecutorUI({ effect: (fn) => { cleanup = fn(); } });
  try {
    const pluginId = manifest.id;
    const facet = manifest.facets.execution!;
    const kind = facet.caps.markets[0]!;
    const executor = facet.createIn!('paper', kind, scope);
    const executorId = executor.id;
    const ticker = manifest.defaultInstrument!.ticker;
    const account: TradingAccount = {
      id: 'a1', label: 'paper', executorId, mode: 'paper', defaultRiskRuleId: 'default', createdAt: 0, updatedAt: 0,
    };
    const form = await executor.orderForm!({ account, ticker });
    expect(form?.currency).toBe(executor.settleCurrency);
    expect(form?.quantity).toMatchObject({
      unit: kind === 'stock' ? 'share' : 'coin',
      step: pluginId === 'infoway.cn' ? 100 : kind === 'spot' ? 0.000001 : 1,
    });
    expect(form?.feeds).toEqual(['book']);
    const Ticket = resolveExecutorUi(pluginId, kind).Ticket!;
    const props: TicketUiProps = {
      executor: { executorId, pluginId, kind, mode: 'paper', accountId: 'a1', venue: pluginId, health: 'ok' },
      account: { accountId: 'a1', executorId, label: 'paper', mode: 'paper', venue: pluginId, equity: '10000', currency: form!.currency },
      action: {
        actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step',
        target: { kind: 'executor', executorId, accountId: 'a1' }, args: {},
        capabilities: { instruments: [{ symbol: ticker }] }, available: true,
        kind, pluginId, mode: 'paper',
      } as TicketUiProps['action'],
      instruments: [{ symbol: ticker }],
      book: [{ price: '189.40', qty: '120', side: 'bid' }, { price: '189.50', qty: '90', side: 'ask' }],
      form: form!,
      submit: () => {},
    };
    const html = renderToStaticMarkup(<Ticket {...props} />);
    expect(html).toContain('data-executor-ui="infoway"');
    expect(html).toContain(ticker);
    expect(html).toContain('data-ticket-book');
    expect(html).toContain('data-ticket-market-rail');
    expect(html).toContain('data-executor-ui-header');
    expect(html).toContain('data-ticket-ticker');
    expect(html).toContain('189.4');
  } finally {
    cleanup?.();
  }
});
