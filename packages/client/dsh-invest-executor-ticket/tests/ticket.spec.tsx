import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';
import { createTicketModel } from '../src/model.ts';
import { createTicketDraft, ticketActionCall } from '../src/call.ts';
import { Ticket } from '../src/Ticket.tsx';
import { TICKET_CSS } from '../src/styles.ts';
import { actionView, mount } from './helpers.ts';

const HM = 'paper:binance:linear-usdt';
const perp = createTicketModel(actionView({ kind: 'perp' }));
const ashare = createTicketModel(actionView({ kind: 'ashare', capabilities: { instruments: [{ symbol: '600519.SH' }] } }));

it('builds a new draft only from the model', () => {
  expect(createTicketDraft(perp)).toEqual({
    instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '', price: '', triggerPrice: '', trailingPercent: '', timeInForce: 'GTC', postOnly: false, takeProfit: '', stopLoss: '', tpSlOpen: false, reduceOnly: false,
  });
  const market = { ...createTicketDraft(perp), type: 'market' as const, price: '68420' };
  expect(createTicketDraft({ ...perp, instruments: [{ symbol: 'ETHUSDT' }] }).instrument).toBe('ETHUSDT');
  expect(market.instrument).toBe('BTCUSDT');
});

it('submits one executor-targeted call; market orders carry only the reference price', () => {
  const limit = ticketActionCall(perp, {
    instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', takeProfit: '68900',
  }, 'act-1');
  expect(limit).toMatchObject({
    ok: true,
    call: {
      actionId: 'act-1', name: 'order.place', actor: 'human', admission: 'next-step',
      target: { kind: 'executor', executorId: HM, accountId: 'a-perp' },
      args: {
        instrument: { venue: 'binance', ticker: 'BTCUSDT' },
        side: 'buy', type: 'limit', qty: '0.05', price: '68420', takeProfit: '68900',
      },
    },
  });
  expect(limit.ok).toBe(true);

  const market = ticketActionCall(perp, {
    instrument: 'BTCUSDT', side: 'sell', type: 'market', qty: '0.05', referencePrice: '68420',
  }, 'act-2');
  expect(market.ok).toBe(true);
  if (!market.ok) throw new Error('market call expected');
  const args = market.call.args as Record<string, unknown>;
  expect('price' in args).toBe(false);
  expect(args['referencePrice']).toBe('68420');
  expect(Object.keys(args).sort()).toEqual(['instrument', 'qty', 'referencePrice', 'side', 'type']);
});

it('passes reduceOnly only when the option is on', () => {
  const plain = ticketActionCall(perp, {
    instrument: 'BTCUSDT', side: 'sell', type: 'market', qty: '0.05', reduceOnly: false,
  }, 'act-r0');
  expect(plain.ok).toBe(true);
  if (!plain.ok) throw new Error('plain call expected');
  expect('reduceOnly' in (plain.call.args as Record<string, unknown>)).toBe(false);

  const reduced = ticketActionCall(perp, {
    instrument: 'BTCUSDT', side: 'sell', type: 'market', qty: '0.05', reduceOnly: true,
  }, 'act-r1');
  expect(reduced.ok).toBe(true);
  if (!reduced.ok) throw new Error('reduce call expected');
  expect((reduced.call.args as Record<string, unknown>)['reduceOnly']).toBe(true);

  const leveraged = ticketActionCall(perp, {
    instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', leverage: 20,
  }, 'act-lev');
  expect(leveraged.ok).toBe(true);
  if (leveraged.ok) expect((leveraged.call.args as Record<string, unknown>)['leverage']).toBe(20);
});

it('shows the current position in the summary and spells the perp intent on the button', () => {
  const view = mount(
    <Ticket
      model={perp}
      draft={{ ...createTicketDraft(perp), qty: '0.05', price: '68420' }}
      position={{ instrument: 'BTCUSDT', qty: '-0.05' }}
      onChange={() => {}}
      onSubmit={() => {}}
    />,
  );
  expect(view.query('[data-ticket-position]')?.textContent).toBe('0.05 · 空头');
  expect(view.query('[data-ticket-submit]')?.textContent).toBe('买入 / 做多 BTCUSDT');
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

it('only offers the reduce-only switch where the product supports it', () => {
  const perpView = mount(<Ticket model={perp} draft={createTicketDraft(perp)} onChange={() => {}} onSubmit={() => {}} />);
  expect(perpView.query('[data-ticket-reduce-only]')).not.toBeNull();
  const spot = createTicketModel(actionView({ kind: 'spot' }));
  const spotView = mount(<Ticket model={spot} draft={createTicketDraft(spot)} onChange={() => {}} onSubmit={() => {}} />);
  expect(spotView.query('[data-ticket-reduce-only]')).toBeNull();
});

it('rejects an unsupported capability order type instead of silently dropping it', () => {
  expect(() => createTicketModel(actionView({ capabilities: { orderTypes: ['market', 'advanced'], instruments: [{ symbol: 'BTCUSDT' }] } }))).toThrowError(/unsupported-order-type/);
});

it('opens the injected symbol picker instead of the native select', async () => {
  const onChange = vi.fn();
  let resolvePick: ((value: string | undefined) => void) | undefined;
  const pick = vi.fn(() => new Promise<string | undefined>((resolve) => { resolvePick = resolve; }));
  const view = mount(<Ticket model={perp} draft={createTicketDraft(perp)} onChange={onChange} onSubmit={() => {}} onPickSymbol={pick} />);
  expect(view.query('[data-ticket-instrument]')).toBeNull();
  const trigger = view.query('[data-ticket-instrument-picker]') as HTMLButtonElement;
  expect(trigger).not.toBeNull();
  await act(async () => { trigger.click(); });
  expect(pick).toHaveBeenCalledWith('BTCUSDT');
  expect(trigger.disabled).toBe(true);
  await act(async () => {
    resolvePick?.('ETHUSDT');
    await Promise.resolve();
  });
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ instrument: 'ETHUSDT' }));
  expect(trigger.disabled).toBe(false);
});

it('keeps the native select when no picker is injected', () => {
  const view = mount(<Ticket model={perp} draft={createTicketDraft(perp)} onChange={() => {}} onSubmit={() => {}} />);
  expect(view.query('[data-ticket-instrument]')).not.toBeNull();
  expect(view.query('[data-ticket-instrument-picker]')).toBeNull();
});


it('reports instrument changes so the dock chart can follow', async () => {
  const model = createTicketModel(actionView({
    kind: 'perp',
    capabilities: { instruments: [{ symbol: 'BTCUSDT' }, { symbol: 'ETHUSDT' }] },
  }));
  const seen = vi.fn();
  function Host() {
    const [draft, setDraft] = useState(createTicketDraft(model));
    return <Ticket model={model} draft={draft} onChange={setDraft} onSubmit={() => {}} onInstrumentChange={seen} />;
  }
  const view = mount(<Host />);
  await act(async () => {});
  expect(seen).toHaveBeenLastCalledWith('BTCUSDT');
  const select = view.query('[data-ticket-instrument]') as HTMLSelectElement;
  await act(async () => {
    select.value = 'ETHUSDT';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(seen).toHaveBeenLastCalledWith('ETHUSDT');
  view.unmount();
});


it('opens the current instrument detail from the button beside the symbol', async () => {
  const onOpenInstrument = vi.fn();
  const view = mount(
    <Ticket
      model={perp}
      draft={createTicketDraft(perp)}
      onChange={() => {}}
      onSubmit={() => {}}
      onOpenInstrument={onOpenInstrument}
    />,
  );
  const button = view.query('[data-ticket-open-instrument]') as HTMLButtonElement;
  expect(button).not.toBeNull();
  await act(async () => { button.click(); });
  expect(onOpenInstrument).toHaveBeenCalledWith('BTCUSDT');
  view.unmount();
});


it('offers conditional types and submits trigger', async () => {
  const onSubmit = vi.fn();
  const model = createTicketModel(actionView({
    kind: 'perp',
    capabilities: {
      instruments: [{ symbol: 'BTCUSDT' }],
      orderTypes: ['limit', 'market', 'stop-limit'],
      timeInForces: ['GTC', 'IOC'],
      postOnly: true,
    },
  }));
  const view = mount(
    <Ticket
      model={model}
      draft={{ ...createTicketDraft(model), type: 'stop-limit', qty: '0.1', price: '62000', triggerPrice: '62500', timeInForce: 'IOC' }}
      onChange={() => {}}
      onSubmit={onSubmit}
    />,
  );
  expect(view.query('[data-ticket-type-option="stop-limit"]')).not.toBeNull();
  await act(async () => { (view.query('[data-ticket-submit]') as HTMLButtonElement).click(); });
  const call = onSubmit.mock.calls.at(-1)?.[0] as { args: Record<string, unknown> };
  expect(call.args).toMatchObject({ type: 'stop-limit', price: '62000', stopPrice: '62500', timeInForce: 'IOC' });
  view.unmount();
});

it('submits post-only on a plain limit', async () => {
  const onSubmit = vi.fn();
  const model = createTicketModel(actionView({
    kind: 'perp',
    capabilities: { instruments: [{ symbol: 'BTCUSDT' }], orderTypes: ['limit'], postOnly: true },
  }));
  const view = mount(
    <Ticket
      model={model}
      draft={{ ...createTicketDraft(model), qty: '0.1', price: '62000', postOnly: true }}
      onChange={() => {}}
      onSubmit={onSubmit}
    />,
  );
  await act(async () => { (view.query('[data-ticket-submit]') as HTMLButtonElement).click(); });
  const call = onSubmit.mock.calls.at(-1)?.[0] as { args: Record<string, unknown> };
  expect(call.args).toMatchObject({ type: 'limit', price: '62000', postOnly: true });
  view.unmount();
});

it('A 股票据展示委托金额、佣金、可用、可卖与 T+1/涨跌停', () => {
  const model = createTicketModel(actionView({
    kind: 'ashare',
    capabilities: {
      instruments: [{ symbol: '600519.SH' }],
      lotSize: 100,
      priceUnit: 'CNY',
      settlementDays: 1,
      priceLimitPct: { up: 10, down: 10 },
      feeSchedule: { commissionBps: 3, commissionMin: 5, transferBps: 0.1, stampDutyBps: 5, stampDutyOnSellOnly: true },
    },
  }));
  const view = mount(
    <Ticket
      model={model}
      draft={{ ...createTicketDraft(model), instrument: '600519.SH', qty: '100', price: '10' }}
      position={{ instrument: '600519.SH', qty: '100', sellable: '0' }}
      availableCash="34800"
      onChange={() => {}}
      onSubmit={() => {}}
    />,
  );
  expect(view.text()).toContain('涨跌停 ±10%');
  expect(view.text()).toContain('T+1');
  expect(view.query('[data-ticket-available]')?.textContent).toContain('34,800');
  expect(view.query('[data-ticket-sellable]')?.textContent).toContain('0');
  expect(view.query('[data-ticket-fee]')?.textContent).toContain('5.01');
});

it('买卖按钮与提交色跟随宿主红涨绿跌/绿涨红跌', () => {
  expect(TICKET_CSS).toContain('--tk-up: var(--dsh-invest-up');
  expect(TICKET_CSS).toContain('--tk-down: var(--dsh-invest-down');
  expect(TICKET_CSS).toContain('.dsh-invest-ticket-side-buy[aria-pressed="true"] { background: color-mix(in srgb, var(--tk-up)');
  expect(TICKET_CSS).toContain('.dsh-invest-ticket-side-sell[aria-pressed="true"] { background: color-mix(in srgb, var(--tk-down)');
  expect(TICKET_CSS).toContain('.dsh-invest-ticket[data-side="sell"] .dsh-invest-ticket-submit { background: var(--tk-down)');
});

it('renders the market rail and follows the ticker subscription', () => {
  let emit: ((tick: { last?: number; bid?: number; ask?: number; changePct?: number }) => void) | undefined;
  let off = false;
  const view = mount(
    <Ticket
      model={ashare}
      draft={createTicketDraft(ashare)}
      market="stock"
      book={[]}
      subscribeTicker={(_venue, _instrument, _market, onTick) => {
        emit = onTick;
        return () => { off = true; };
      }}
      onChange={() => {}}
      onSubmit={() => {}}
    />,
  );
  act(() => { emit?.({ last: 12.3, bid: 12.29, ask: 12.31, changePct: 1.2 }); });
  expect(view.query('[data-ticket-ticker-last]')?.textContent).toBe('12.3');
  expect(view.query('[data-ticket-ticker-bid]')?.textContent).toBe('12.29');
  expect(view.query('[data-ticket-ticker-ask]')?.textContent).toBe('12.31');
  expect(view.query('[data-ticket-ticker-change]')?.textContent).toBe('+1.20%');
  expect(view.query('[data-ticket-market-rail]')).not.toBeNull();
  view.unmount();
  expect(off).toBe(true);
});
