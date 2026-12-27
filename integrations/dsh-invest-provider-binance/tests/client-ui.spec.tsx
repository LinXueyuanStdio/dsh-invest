import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type { OrderForm } from 'dsh-invest';

import { createOrderFormDraft, orderFormCall, orderFormPreviewRequest } from 'dsh-invest-executor-ticket';
import { protectedDraft, EMPTY_PROTECTION } from '../src/client/perp-protection.tsx';
import { resolveExecutorUi } from 'dsh-invest-executor-ui';
import { apply } from '../src/client/index.tsx';

const PERP_FORM: OrderForm = {
  currency: 'USDT',
  entries: [
    { type: 'limit', fields: ['price', 'timeInForce', 'postOnly', 'reduceOnly', 'leverage'], timeInForces: ['GTC', 'IOC', 'FOK'] },
    { type: 'market', reference: 'last', fields: ['reduceOnly', 'leverage'] },
  ],
  quantity: { unit: 'coin', minQty: 0.001, step: 0.001, minNotional: 5 },
  price: { tick: 0.1 },
  leverage: { min: 1, max: 125, step: 1 },
  feeds: ['book', 'ticker', 'markPrice', 'fundingRate'],
};

const SPOT_FORM: OrderForm = {
  currency: 'USDT',
  entries: [
    { type: 'limit', fields: ['price'] },
    { type: 'market', reference: 'last', fields: [] },
  ],
  quantity: { unit: 'coin', minQty: 0, step: 0 },
  price: { tick: 0.1 },
  feeds: ['book', 'ticker'],
};

it('registers Binance executor UI for perp and spot, and disposes it', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    for (const kind of ['perp', 'spot']) {
      const ui = resolveExecutorUi('binance', kind);
      expect(ui.Ticket).toBeTypeOf('function');
      expect(ui.PositionCard).toBeTypeOf('function');
      expect(ui.OrderCard).toBeTypeOf('function');
      expect(ui.symbolIdentity).toBeTypeOf('function');
    }
    expect(resolveExecutorUi('binance', 'perp').symbolIdentity!({ ticker: 'BTC/USDT:USDT', name: 'BTC/USDT Perpetual' })).toEqual({
      name: 'BTC/USDT Perpetual', code: 'BTC/USDT:USDT', title: 'BTC/USDT Perpetual (BTC/USDT:USDT)',
    });
    expect(resolveExecutorUi('binance', 'hk').Ticket).toBeUndefined();
  } finally {
    cleanup?.();
  }
  expect(resolveExecutorUi('binance', 'perp').Ticket).toBeUndefined();
  expect(resolveExecutorUi('binance', 'perp').symbolIdentity).toBeUndefined();
});


it('renders the generic (spot) inner ticket from the executor form', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    const TicketComponent = resolveExecutorUi('binance', 'spot').Ticket!;
    const action = {
      actionId: 'a1', name: 'order.place', kind: 'spot', pluginId: 'binance', mode: 'paper',
      target: { kind: 'executor' as const, executorId: 'e1', accountId: 'a1' },
      available: true, capabilities: { instruments: [{ symbol: 'BTCUSDT' }] },
    };
    const html = renderToStaticMarkup(
      <TicketComponent
        executor={{ executorId: 'e1', pluginId: 'binance', kind: 'spot', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok', marketType: 'spot' }}
        account={{ accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper', venue: 'binance', equity: '1000', currency: 'USDT' }}
        action={action as never}
        form={SPOT_FORM}
        instruments={[{ symbol: 'BTCUSDT' }]}
        submit={() => {}}
        subscribeBook={() => () => {}}
      />,
    );
    expect(html).toContain('data-executor-ui="binance"');
    expect(html).toContain('data-ticket-qty');
    expect(html).toContain('BTCUSDT');
  } finally {
    cleanup?.();
  }
});

it('renders the Binance perp ticket with open/close, leverage, price/qty and two submit sides', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    const TicketComponent = resolveExecutorUi('binance', 'perp').Ticket!;
    const action = {
      actionId: 'a1', name: 'order.place', kind: 'perp', pluginId: 'binance', mode: 'paper',
      target: { kind: 'executor' as const, executorId: 'e1', accountId: 'a1' },
      available: true, capabilities: { instruments: [{ symbol: 'BTCUSDT' }] },
    };
    const html = renderToStaticMarkup(
      <TicketComponent
        executor={{ executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok', marketType: 'linear-usdt' }}
        account={{ accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper', venue: 'binance', equity: '1000', currency: 'USDT', leverage: 20 }}
        action={action as never}
        form={PERP_FORM}
        submitIssue="Unconfirmed stop loss"
        instruments={[{ symbol: 'BTCUSDT', label: 'BTCUSDT Perpetual' }]}
        symbolIdentity={resolveExecutorUi('binance', 'perp').symbolIdentity}
        submit={() => {}}
        book={[]}
      />,
    );
    for (const marker of ['data-binance-perp-ticket', 'data-ticket-mode="open"', 'data-ticket-mode="close"', 'data-ticket-type-select', 'data-ticket-price', 'data-ticket-qty', 'data-ticket-side-buy', 'data-ticket-side-sell', 'data-ticket-submit']) {
      expect(html).toContain(marker);
    }
    expect(html).toContain('Unconfirmed stop loss');
    expect(html).toContain('开多');
    expect(html).toContain('开空');
    expect(html).toContain('20x');
    expect(html).toContain('权益');
    expect(html.match(/dsh-invest-binance-perp-stats/g)).toHaveLength(1);
    expect(html).toContain('25%');
    expect(html).toContain('BTCUSDT Perpetual (BTCUSDT)');
  } finally {
    cleanup?.();
  }
});

it('持仓卡的盈亏色读宿主的涨跌配色', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    const PositionCard = resolveExecutorUi('binance', 'perp').PositionCard!;
    const props = {
      executor: { executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper' as const, accountId: 'a1', venue: 'binance', health: 'ok' as const },
      account: { accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper' as const, venue: 'binance', equity: '1000', currency: 'USDT' },
      position: { executorId: 'e1', accountId: 'a1', instrument: { venue: 'binance', ticker: 'BTCUSDT' }, mode: 'paper' as const, qty: '1', avg: '100', mark: '110', unrealizedPnl: '10', notional: '110' },
    };
    expect(renderToStaticMarkup(<PositionCard {...props} />)).toContain('var(--dsh-invest-up');
    const losing = { ...props, position: { ...props.position, unrealizedPnl: '-10' } };
    expect(renderToStaticMarkup(<PositionCard {...losing} />)).toContain('var(--dsh-invest-down');
  } finally {
    cleanup?.();
  }
});

it('read-only position cards omit the close/protect actions', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    const PositionCard = resolveExecutorUi('binance', 'perp').PositionCard!;
    const props = {
      executor: { executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper' as const, accountId: 'a1', venue: 'binance', health: 'ok' as const },
      account: { accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper' as const, venue: 'binance', equity: '1000', currency: 'USDT' },
      position: { executorId: 'e1', accountId: 'a1', instrument: { venue: 'binance', ticker: 'BTCUSDT' }, mode: 'paper' as const, qty: '1', avg: '100', mark: '110', unrealizedPnl: '10', notional: '110' },
    };
    const readOnlyHtml = renderToStaticMarkup(<PositionCard {...props} readOnly />);
    expect(readOnlyHtml).not.toContain('data-pos-action');
    const actionHtml = renderToStaticMarkup(<PositionCard {...props} onAction={() => {}} />);
    expect(actionHtml).toContain('data-pos-action="close"');
    expect(actionHtml).toContain('data-pos-action="protect"');
  } finally {
    cleanup?.();
  }
});

it('订单 kind=liquidation 时画强平徽标', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    const OrderCard = resolveExecutorUi('binance', 'perp').OrderCard!;
    const html = renderToStaticMarkup(
      <OrderCard
        executor={{ executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok', marketType: 'linear-usdt' }}
        account={{ accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper', venue: 'binance', equity: '0', currency: 'USDT' }}
        order={{
          clientOrderId: 'liq-1', executorId: 'e1', accountId: 'a1', mode: 'paper',
          status: 'filled', qty: '1', price: '50000', kind: 'liquidation',
          instrument: { venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT:USDT' }, side: 'sell', source: 'external',
        }}
      />,
    );
    expect(html).toContain('data-order-liquidation');
    expect(html).toContain('强平');
  } finally {
    cleanup?.();
  }
});

it('持仓保护单打开只减仓的止损市价单，缺触发价或不支持时不能提交', () => {
  let cleanup: (() => void) | undefined;
  apply({ effect: (fn) => { cleanup = fn(); } });
  try {
    const Ticket = resolveExecutorUi('binance', 'perp').Ticket!;
    const render = (form: OrderForm) => renderToStaticMarkup(
      <Ticket
        executor={{ executorId: 'e1', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a1', venue: 'binance', health: 'ok', marketType: 'linear-usdt' }}
        account={{ accountId: 'a1', executorId: 'e1', label: 'Binance', mode: 'paper', venue: 'binance', equity: '1000', currency: 'USDT' }}
        action={{ name: 'order.place', pluginId: 'binance', kind: 'perp' } as never}
        form={form} instruments={[{ symbol: 'BTCUSDT' }]} position={{ instrument: 'BTCUSDT', qty: '1' }}
        seed={{ instrument: 'BTCUSDT', type: 'limit', side: 'sell', qty: '1', tpSlOpen: true, nonce: 1 }}
        submit={() => {}}
      />,
    );
    const html = render({ ...PERP_FORM, entries: [...PERP_FORM.entries, { type: 'stop-market', fields: ['triggerPrice', 'reduceOnly', 'leverage'] }] });
    expect(html).toContain('data-ticket-type="stop-market"');
    expect(html).toContain('data-ticket-trigger');
    expect(html).toMatch(/data-ticket-mode="close"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-ticket-submit-short[^>]*disabled/);
    expect(render(PERP_FORM)).not.toContain('data-ticket-submit');
  } finally {
    cleanup?.();
  }
});

it('滑点市价单以对手报价锁定 IOC，预览与提交一致且不跨过用户指定界限', () => {
  const form: OrderForm = { ...PERP_FORM, entries: PERP_FORM.entries.map(entry => ({
    ...entry, fields: [...entry.fields, 'protection'],
  })) };
  const base = { ...createOrderFormDraft(form), instrument: 'BTCUSDT', type: 'market', qty: '1', leverage: '2' };
  const options = { ...EMPTY_PROTECTION, tolerance: true, value: '0.5' };
  for (const [side, quote, price] of [['buy', 101, '101.5'], ['sell', 99, '98.6']] as const) {
    const result = protectedDraft({ ...base, side }, options, 100, quote, 0.1, 0.05, true);
    expect(result.issue).toBeUndefined();
    const expected = { type: 'limit', side, price, timeInForce: 'IOC',
      protection: { slippage: { unit: 'percent', reference: quote, value: 0.5 } } };
    expect(orderFormCall(form, result.draft)).toMatchObject({ ok: true, call: { args: expected } });
    expect(orderFormPreviewRequest(form, result.draft, 'acc')).toMatchObject(expected);
    expect(orderFormCall(PERP_FORM, result.draft).ok).toBe(false);
  }
  const large = protectedDraft({ ...base, side: 'buy' }, options, 49234.2, 49234.2, 0.01, 0.05, true);
  expect(large.draft.price).toBe('49480.37');
  const amount = { ...options, unit: 'amount' as const, value: '5' };
  expect(protectedDraft(base, amount, 100, 101, 0.1, 0.05, true, 99).issue).toBe('invalid-slippage');
  expect(protectedDraft(base, amount, 100, 101, 0.1, 0.05, true, 100).issue).toBeUndefined();
  expect(protectedDraft(base, options, 100, undefined, 0.1, 0.05, true).issue).toBe('missing-book');
  expect(protectedDraft(base, EMPTY_PROTECTION, 100, 101, 0.1, 0.05, true).issue).toBe('live-market');
});
