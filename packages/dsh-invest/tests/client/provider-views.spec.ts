import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { createExecutorSessionView } from 'dsh-invest-executor-api';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';
import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { buildDockViews, createSessionUiState, RecordsView, TradeView, TrajectoryView } from 'dsh-invest-executor-session-ui';
import { createTicketModel, ticketActionCall } from 'dsh-invest-executor-ticket';
import { cases, setup } from '../../../core/dsh-invest-executor-paper/tests/provider-fixtures.ts';
import { adaptTradingExecutor } from '../../src/host/trading/executor-adapter.ts';
import { kindOfExecutor } from '../../src/host/trading/execution-kind.ts';

it.each(cases)('%s / %s 从执行器和事件生成余额、持仓、成交与可操作挂单', async (venue, market, currency, ticker) => {
  const price = market === 'prediction' ? 0.5 : 10;
  const { id, executor, account } = setup(venue, market, ticker, price);
  const entry = {
    executorId: id, pluginId: venue, kind: kindOfExecutor(executor), venue, mode: 'paper' as const,
    accountId: account.id, accountRef: account.id, instruments: [{ venue, market, ticker }],
  };
  const header: ExecutorSessionHeader = {
    v: 4, kind: 'header', sessionId: 's', seq: 0, createdAt: 1, by: 'human', timezone: 'UTC',
    restore: 'auto', agents: [], accounts: [entry], policies: {}, generation: 1,
  };
  const events: ExecutorEvent[] = [];
  const worker = adaptTradingExecutor({
    ...entry, executorSessionId: 's', marketType: market, tradingAccount: account, trading: executor, account: entry,
    now: () => 100,
    async append(event) { events.push({ ...event, seq: events.length + 1, at: 100 }); },
  });
  const target = { kind: 'executor' as const, executorId: id, accountId: account.id };
  const viewOf = () => createExecutorSessionView({
    executorSessionId: 's', header, events, now: 101,
    executorMarketTypeOf: () => executor.marketType, executorSettleCurrencyOf: () => executor.settleCurrency,
    snapshot: projectExecutorSession(events, { agents: [] }),
    actions: worker.actions().map((action) => ({ ...action, target, actionId: action.name,
      capabilities: { ...action.capabilities, instruments: [{ symbol: ticker }] } })),
  });
  const model = createTicketModel(viewOf().actions.find((a) => a.name === 'order.place')!);
  expect(model).toMatchObject({ priceUnit: currency, kind: market, supportsTpSl: false });
  if (market === 'stock' || market === 'etf') expect(model.quantityUnit).toBe('share');
  for (const [actionId, limit] of [['buy', price], ['rest', price * 0.99]] as const) {
    const result = ticketActionCall(model, { instrument: ticker, side: 'buy', type: 'limit', qty: '1000', price: String(limit) }, actionId);
    if (!result.ok) throw new Error(result.code);
    await worker.submit(result.call);
    expect(await worker.pumpOne()).toMatchObject({ status: actionId === 'buy' ? 'filled' : 'accepted' });
  }
  const view = viewOf();
  expect(view.accounts[0]).toMatchObject({ mode: 'paper', currency });
  expect(Number(view.accounts[0]!.availableCash)).toBeLessThan(Number(view.accounts[0]!.cash));
  expect(view.positions).toMatchObject([{ executorId: id, qty: '1000', avg: String(price) }]);
  expect(view.fills).toMatchObject([{ executorId: id, qty: '1000', price: String(price), side: 'buy' }]);
  expect(view.orders.map((order) => order.status).sort()).toEqual(['ack', 'filled']);
  const ui = { ...createSessionUiState({ executorIds: [id], accountIds: [account.id] }), collapsed: false };
  const dock = buildDockViews({ view, ui, onSubmitTicket() {} });
  expect(dock.orderKind).toBe('ticket');
  const ticket = renderToStaticMarkup(dock.order);
  expect(ticket).toContain('data-ticket');
  if (market === 'fx') expect(ticket).toMatch(/data-ticket-unit[^>]*>EUR</);
  expect(renderToStaticMarkup(dock.positions)).toContain('data-pos-group');
  expect(renderToStaticMarkup(createElement(TradeView, { view }))).toContain('data-account-slice');
  expect(renderToStaticMarkup(createElement(TrajectoryView, { view }))).toContain('data-trajectory-seq');
  for (const kind of ['orders', 'fills'] as const) {
    const history = renderToStaticMarkup(createElement(RecordsView, { view, kind, filters: {}, onFilters() {} }));
    expect(history).toContain(kind === 'orders' ? 'data-executor-ui-slot="order"' : 'data-executor-ui-slot="fill"');
    expect(history).not.toContain('data-order-action');
  }
  const orders = renderToStaticMarkup(dock.orders);
  expect(orders).toContain('data-order-action="cancel"');
  expect(orders).toContain('data-order-action="sync"');
  expect(orders).not.toContain('data-order-action="amend"');
});
