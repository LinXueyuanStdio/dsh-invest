import { expect, it, vi } from 'vitest';
import { createTicketModel } from '../src/model.ts';
import { createTicketDraft, ticketActionCall } from '../src/call.ts';
import { Ticket } from '../src/Ticket.tsx';
import { actionView, mount } from './helpers.ts';

const HM = 'paper:binance:usdm';
const perp = createTicketModel(actionView({ kind: 'perp' }));
const ashare = createTicketModel(actionView({ kind: 'ashare', capabilities: { instruments: [{ symbol: '600519.SH' }] } }));

it('builds a new draft only from the model', () => {
  expect(createTicketDraft(perp)).toEqual({
    instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '', price: '', takeProfit: '', stopLoss: '', tpSlOpen: false,
  });
  const market = { ...createTicketDraft(perp), type: 'market' as const, price: '68420' };
  expect(createTicketDraft({ ...perp, instruments: [{ symbol: 'ETHUSDT' }] }).instrument).toBe('ETHUSDT');
  expect(market.instrument).toBe('BTCUSDT');
});

it('submits one executor-targeted call and omits the price for a market order', () => {
  const limit = ticketActionCall(perp, {
    instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', takeProfit: '68900',
  }, 'act-1');
  expect(limit).toMatchObject({
    ok: true,
    call: {
      actionId: 'act-1', name: 'order.place', actor: 'human', admission: 'next-step',
      target: { kind: 'executor', executorId: HM, accountId: 'a-perp' },
      args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', takeProfit: '68900' },
    },
  });
  expect(limit.ok).toBe(true);

  const market = ticketActionCall(perp, {
    instrument: 'BTCUSDT', side: 'sell', type: 'market', qty: '0.05', price: 'stale',
  }, 'act-2');
  expect(market.ok).toBe(true);
  if (!market.ok) throw new Error('market call expected');
  const args = market.call.args as Record<string, unknown>;
  expect('price' in args).toBe(false);
  expect(Object.keys(args).sort()).toEqual(['instrument', 'qty', 'side', 'type']);
});

it('refuses to submit an invalid draft', () => {
  expect(ticketActionCall(ashare, { instrument: '600519.SH', side: 'buy', type: 'limit', qty: '150', price: '1698' }, 'act-3'))
    .toEqual({ ok: false, code: 'lot-size' });
  expect(ticketActionCall(perp, { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1' }, 'act-4'))
    .toEqual({ ok: false, code: 'missing-price' });
});

it('renders the A-share lot unit and disables submit until the draft is valid', () => {
  const view = mount(<Ticket model={ashare} draft={createTicketDraft(ashare)} onChange={() => {}} onSubmit={() => {}} />);
  expect(view.text()).toContain('手');
  const submit = view.query('[data-ticket-submit]') as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  view.rerender(<Ticket model={ashare} draft={{ ...createTicketDraft(ashare), qty: '1', price: '1698' }} onChange={() => {}} onSubmit={() => {}} />);
  expect((view.query('[data-ticket-submit]') as HTMLButtonElement).disabled).toBe(false);
});

it('hides the price field for a market order and never fires submit while busy', () => {
  const view = mount(<Ticket model={perp} draft={{ ...createTicketDraft(perp), type: 'market', qty: '0.05' }} onChange={() => {}} onSubmit={() => {}} />);
  expect(view.query('[data-ticket-price]')).toBeNull();
  const submitted: unknown[] = [];
  view.rerender(<Ticket model={perp} draft={{ ...createTicketDraft(perp), qty: '0.05', price: '68420' }} disabled onChange={() => {}} onSubmit={(call) => submitted.push(call)} />);
  (view.query('[data-ticket-submit]') as HTMLButtonElement).click();
  expect(submitted).toHaveLength(0);
});

it('fills the quantity from a quick amount at the limit price', () => {
  const onChange = vi.fn();
  const view = mount(<Ticket model={perp} draft={{ ...createTicketDraft(perp), price: '100' }} onChange={onChange} onSubmit={() => {}} />);
  const buttons = [...view.container.querySelectorAll('[data-ticket-quick] button')];
  expect(buttons).toHaveLength(4);
  (buttons[2] as HTMLButtonElement).click();
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ qty: '1' }));
});

it('rejects an unsupported capability order type instead of silently dropping it', () => {
  expect(() => createTicketModel(actionView({ capabilities: { orderTypes: ['market', 'advanced'], instruments: [{ symbol: 'BTCUSDT' }] } }))).toThrowError(/unsupported-order-type/);
});
