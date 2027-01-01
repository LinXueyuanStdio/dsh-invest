import { act, useState } from 'react';
import { expect, it, vi } from 'vitest';
import { OrderFormTicket, type OrderFormTicketProps } from '../src/OrderFormTicket.tsx';
import { actionView, formTicketProps, mount, TEST_FORM } from './helpers.ts';

function Controlled(props: OrderFormTicketProps) {
  const [draft, setDraft] = useState(props.draft);
  return <OrderFormTicket {...props} draft={draft} onChange={setDraft} />;
}

function render(options: Parameters<typeof formTicketProps>[0]) {
  const submit = vi.fn();
  const view = mount(<Controlled {...formTicketProps({ ...options, submit })} />);
  function click(selector: string) {
    act(() => { (view.query(selector) as HTMLButtonElement).click(); });
  }
  function edit(selector: string, value: string) {
    act(() => {
      const control = view.query(selector) as HTMLSelectElement | HTMLInputElement;
      const isInput = control instanceof HTMLInputElement;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), 'value')!.set!.call(control, value);
      control.dispatchEvent(new Event(isInput ? 'input' : 'change', { bubbles: true }));
    });
  }
  return { ...view, submit, click, edit };
}

it('keeps quote-only and empty markets full width, then restores live depth without losing edits', () => {
  const loadBook = vi.fn(async () => []);
  const quote = render({
    form: { ...TEST_FORM, feeds: ['ticker'] }, book: [], loadBook,
    subscribeTicker: (_v: string, _i: string, _m: string, push: (tick: { last: number }) => void) => {
      push({ last: 10.5 });
      return () => {};
    },
  });
  expect(quote.query('[data-ticket-market-rail]')).toBeNull();
  expect(quote.query('[data-ticket-ticker-last]')?.textContent).toBe('10.5');
  expect(loadBook).not.toHaveBeenCalled();
  quote.unmount();
  let publish!: Parameters<NonNullable<OrderFormTicketProps['subscribeBook']>>[3];
  const view = render({
    draft: { instrument: 'no-depth' }, book: [],
    subscribeBook: (...args: Parameters<NonNullable<OrderFormTicketProps['subscribeBook']>>) => {
      publish = args[3];
      return () => {};
    },
  });
  expect(view.query('[data-ticket-market-rail]')).toBeNull();
  view.edit('[data-ticket-price]', '10.01');
  act(() => publish([{ side: 'ask', price: '10.50', qty: '100' }]));
  expect(view.query('[data-ticket-market-rail]')).not.toBeNull();
  act(() => publish([]));
  expect(view.query('[data-ticket-market-rail]')).toBeNull();
  expect((view.query('[data-ticket-price]') as HTMLInputElement).value).toBe('10.01');
  view.unmount();
});

it('respects contract range and passes only the chosen leverage and available options', () => {
  const off = vi.fn();
  const view = render({
    action: actionView({ kind: 'perp' }),
    form: {
      ...TEST_FORM, leverage: { min: 1, max: 6, step: 2 }, feeds: ['markPrice', 'fundingRate'],
      entries: [{ type: 'limit', fields: ['leverage', 'price', 'reduceOnly'] }],
    },
    draft: { price: '10', qty: '200' },
    subscribeMarkPrice: (_v: string, _i: string, _m: string, push: (p: { markPrice: number }) => void) => {
      push({ markPrice: 10.12 });
      return off;
    },
    subscribeFundingRate: (_v: string, _i: string, _m: string, push: (p: { fundingRate: number }) => void) => {
      push({ fundingRate: -0.0001 });
      return off;
    },
  });
  expect(view.query('[data-ticket-mark]')?.textContent).toBe('10.12');
  view.click('[data-ticket-mark]');
  expect((view.query('[data-ticket-price]') as HTMLInputElement).value).toBe('10.12');
  expect(view.query('[data-ticket-funding]')?.textContent).toBe('-0.0100%');
  expect(view.query('[data-ticket-multiple="2"]')).toBeNull();
  expect(view.query('[data-ticket-multiple="10"]')).toBeNull();
  expect(view.query('[data-ticket-post-only]')).toBeNull();
  view.click('[data-ticket-multiple="5"]');
  view.click('[data-ticket-reduce-only]');
  expect(view.query('[data-ticket-submit]')?.textContent).toBe('买入平空');
  expect(view.submit).not.toHaveBeenCalled();
  view.click('[data-ticket-submit]');
  expect(view.submit.mock.calls[0]?.[0].args).toMatchObject({ side: 'buy', leverage: 5, reduceOnly: true });
  view.unmount();
  expect(off).toHaveBeenCalledTimes(2);
});

it('keeps the YES price and side intact while displaying the complementary probability', () => {
  const view = render({
    form: { ...TEST_FORM, currency: 'USD', price: {} }, prediction: 'yes', executor: { mode: 'testnet' },
    draft: { price: '0.62', qty: '100' },
  });
  expect(view.query('[data-ticket-outcome]')?.textContent).toContain('YES62%NO 38%');
  expect(view.query('[data-ticket-outcome]')?.textContent).toContain('38 USD');
  view.click('[data-ticket-side-sell]');
  expect(view.query('[data-ticket-outcome]')?.textContent).not.toContain('费前收益');
  view.click('[data-ticket-submit]');
  expect(view.submit.mock.calls[0]?.[0].args).toMatchObject({ side: 'sell', price: '0.62' });
  view.unmount();
  const paper = render({ prediction: 'mark', draft: { price: '0.62', qty: '100' } });
  expect(paper.query('[data-ticket-outcome]')?.textContent).toContain('不自动兑付');
  expect(paper.text()).not.toContain('费前收益');
  paper.unmount();
});

it('does not reuse shares as money when switching market units', () => {
  const view = render({
    form: { ...TEST_FORM, entries: [...TEST_FORM.entries, { type: 'notional', quantityUnit: 'quote', fields: [], reference: 'last' }] },
    book: [{ price: '10', qty: '200', side: 'bid' }], draft: { qty: '200', type: 'market' },
  });
  view.click('[data-ticket-by="amount"]');
  const qty = view.query('[data-ticket-qty]') as HTMLInputElement;
  expect(qty.value).toBe('');
  expect(view.query('[data-ticket-unit]')?.textContent).toBe('CNY');
  expect(view.query('[data-ticket-qty-inc]')).toBeNull();
  view.edit('[data-ticket-qty]', '52.30');
  view.click('[data-ticket-submit]');
  expect(view.submit.mock.calls[0]?.[0].args).toMatchObject({ type: 'notional', notional: '52.30' });
  expect(view.submit.mock.calls[0]?.[0].args).not.toHaveProperty('qty');
  view.click('[data-ticket-by="shares"]');
  expect(qty.value).toBe('');
  view.unmount();
});

it('sends one linked exit for OTO and discards the inactive leg', () => {
  const view = render({
    form: { ...TEST_FORM, entries: [{ type: 'oto', fields: ['price', 'takeProfitPrice', 'stopLossPrice', 'stopLossLimitPrice'] }] },
    draft: { price: '10', qty: '100' },
  });
  view.edit('[data-ticket-leg-price="takeProfitPrice"]', '10.80');
  view.click('[data-ticket-legs] button:last-child');
  expect(view.query('[data-ticket-leg-price="takeProfitPrice"]')).toBeNull();
  expect(view.query('[data-ticket-submit]')?.hasAttribute('disabled')).toBe(true);
  view.edit('[data-ticket-leg-price="stopLossPrice"]', '9.50');
  view.click('[data-ticket-submit]');
  const args = view.submit.mock.calls[0]?.[0].args;
  expect(args).toMatchObject({ type: 'oto', stopLossPrice: '9.50' });
  expect(args).not.toHaveProperty('takeProfitPrice');
  view.unmount();
});

it('offers only the sessions declared by the active entry', () => {
  const view = render({
    form: { ...TEST_FORM, entries: [
      { type: 'limit', fields: ['price', 'session'], sessions: [
        { value: 'regular', label: { zh: '常规时段', en: 'Regular' } },
        { value: 'extended', label: { zh: '盘前盘后', en: 'Extended' } },
      ] },
      { type: 'market', reference: 'last', fields: [] },
    ] },
    draft: { qty: '100', price: '10' },
  });
  view.click('[data-ticket-session] button[value="extended"]');
  view.click('[data-ticket-submit]');
  expect(view.submit.mock.calls[0]?.[0].args.session).toBe('extended');
  view.click('[data-ticket-type-option="market"]');
  expect(view.query('[data-ticket-session]')).toBeNull();
  view.unmount();
});

it('fills decimal steps and tiny book prices without exponent syntax or rounding to zero', () => {
  const view = render({
    form: { ...TEST_FORM, price: { tick: 1e-8 }, quantity: { unit: 'coin', minQty: 1e-9, step: 1e-9 } },
    book: [{ side: 'ask', price: '3e-8', qty: '10' }, { side: 'bid', price: '1e-8', qty: '20' }],
  });
  expect((view.query('[data-ticket-price]') as HTMLInputElement).value).toBe('0.00000002');
  expect((view.query('[data-ticket-qty]') as HTMLInputElement).value).toBe('0.000000001');
  expect(view.query('[data-ob-pick="3e-8"]')?.textContent).toBe('0.00000003');
  expect(view.query('[data-ticket-value]')?.textContent).toContain('0.00000000000000002');
  view.click('[data-ob-pick="3e-8"]');
  view.click('[data-ticket-qty-inc]');
  view.click('[data-ticket-submit]');
  expect(view.submit.mock.calls[0]?.[0].args).toMatchObject({ price: '0.00000003', qty: '0.000000002' });
  view.unmount();
});

it('omits negative sellable quantities and hypothetical new profits when covering YES shorts', () => {
  const view = render({
    prediction: 'yes', executor: { mode: 'testnet' },
    draft: { price: '0.62', qty: '100' }, position: { instrument: '600519', qty: '-100' },
  });
  expect(view.query('[data-ticket-sellable]')).toBeNull();
  expect(view.query('[data-ticket-position]')?.textContent).toBe('100 · 空头');
  expect(view.query('[data-ticket-outcome]')?.textContent).not.toContain('费前收益');
  view.unmount();
});

it('previews market orders when the first quote arrives without restarting on every tick', async () => {
  vi.useFakeTimers();
  let publish!: (value: { last: number }) => void;
  const load = vi.fn(async () => ({ ok: true, fee: 3 }));
  const view = render({
    draft: { type: 'market', qty: '100' }, loadOrderPreview: load,
    subscribeTicker: (_venue: string, _ticker: string, _market: string, push: typeof publish) => {
      publish = push;
      return () => {};
    },
  });
  try {
    act(() => publish({ last: 10 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    act(() => publish({ last: 11 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(110); });
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(expect.objectContaining({ referencePrice: '11' }));
    expect(view.query('[data-ticket-fee]')?.textContent).toContain('3 CNY');
  } finally {
    view.unmount();
    vi.useRealTimers();
  }
});

it('shows required time in force and never silently removes reduce-only on a conflict', () => {
  const view = render({
    form: { ...TEST_FORM, entries: [{
      type: 'limit', fields: ['price', 'timeInForce', 'postOnly', 'reduceOnly'],
      timeInForces: ['GTC', 'IOC', 'FOK'], requiredTimeInForce: { postOnly: 'GTC', reduceOnly: 'IOC' },
    }] },
    draft: { price: '10', qty: '100' },
  });
  const reduce = view.query('[data-ticket-reduce-only]') as HTMLButtonElement;
  expect(reduce.disabled).toBe(true);
  expect(reduce.textContent).toContain('IOC');
  view.edit('[data-ticket-tif]', 'IOC');
  view.click('[data-ticket-reduce-only]');
  view.edit('[data-ticket-tif]', 'FOK');
  expect(reduce.getAttribute('aria-checked')).toBe('true');
  expect(reduce.getAttribute('aria-invalid')).toBe('true');
  expect((view.query('[data-ticket-submit]') as HTMLButtonElement).disabled).toBe(true);
  view.edit('[data-ticket-tif]', 'IOC');
  view.click('[data-ticket-submit]');
  expect(view.submit.mock.calls[0]?.[0].args).toMatchObject({ reduceOnly: true, timeInForce: 'IOC' });
  view.unmount();
});

it('does not fill a fresh ticket with a previous subscription’s price', () => {
  const options = {
    draft: { instrument: 'reopen' },
    subscribeBook: (...args: Parameters<NonNullable<OrderFormTicketProps['subscribeBook']>>) => {
      args[3]([{ side: 'bid', price: '10.50', qty: '100' }]);
      return () => {};
    },
  };
  const first = render(options);
  expect((first.query('[data-ticket-price]') as HTMLInputElement).value).toBe('10.50');
  first.unmount();
  const next = render({ ...options, subscribeBook: () => () => {} });
  expect((next.query('[data-ticket-price]') as HTMLInputElement).value).toBe('');
  expect(next.query('[data-ob-pick]')).toBeNull();
  next.unmount();
});
