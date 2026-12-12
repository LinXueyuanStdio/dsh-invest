import { act, useState } from 'react';
import { expect, it } from 'vitest';
import { createTicketModel } from '../src/model.ts';
import { createTicketDraft } from '../src/call.ts';
import { Ticket } from '../src/Ticket.tsx';
import type { TicketTicker } from '../src/MarketRail.tsx';
import { actionView, mount } from './helpers.ts';

/** 行情推送的入口：测试在挂载后往这里推一帧。 */
let pushTick: ((tick: TicketTicker) => void) | undefined;

function subscribeTicker(_venue: string, _instrument: string, _market: string, onTick: (tick: TicketTicker) => void): () => void {
  pushTick = onTick;
  onTick({ last: 1698.456 });
  return () => { pushTick = undefined; };
}

function Harness({ model }: { readonly model: ReturnType<typeof createTicketModel> }) {
  const [draft, setDraft] = useState(createTicketDraft(model));
  return (
    <Ticket
      model={model}
      draft={draft}
      market="stock"
      subscribeTicker={subscribeTicker}
      onChange={setDraft}
      onSubmit={() => {}}
    />
  );
}

const ashare = createTicketModel(actionView({ kind: 'ashare', capabilities: { instruments: [{ symbol: '600519.SH' }] } }));
const star = createTicketModel(actionView({
  kind: 'stock',
  capabilities: {
    instruments: [{ symbol: '688981.SH' }],
    priceUnit: 'CNY',
    quantityUnit: 'share',
    lotSize: 100,
    tickSize: 0.01,
  },
}));
const perp = createTicketModel(actionView({ kind: 'perp' }));

it('fills the last price (snapped to the tick) and the minimum lot', () => {
  const view = mount(<Harness model={ashare} />);
  expect((view.query('[data-ticket-price]') as HTMLInputElement).value).toBe('1698.46');
  expect((view.query('[data-ticket-qty]') as HTMLInputElement).value).toBe('100');
  view.unmount();
});

it('stops following the market once the price is typed', () => {
  const view = mount(<Harness model={ashare} />);
  const price = view.query('[data-ticket-price]') as HTMLInputElement;
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(price, '1700');
    price.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect((view.query('[data-ticket-price]') as HTMLInputElement).value).toBe('1700');
  act(() => { pushTick?.({ last: 1800 }); });
  expect((view.query('[data-ticket-price]') as HTMLInputElement).value).toBe('1700');
  view.unmount();
});

it('steps the quantity by the lot rule and disables the lower bound', () => {
  const view = mount(<Harness model={ashare} />);
  const qty = () => (view.query('[data-ticket-qty]') as HTMLInputElement).value;
  expect(qty()).toBe('100');
  expect((view.query('[data-ticket-qty-dec]') as HTMLButtonElement).disabled).toBe(true);
  act(() => { (view.query('[data-ticket-qty-inc]') as HTMLButtonElement).click(); });
  expect(qty()).toBe('200');
  act(() => { (view.query('[data-ticket-qty-dec]') as HTMLButtonElement).click(); });
  expect(qty()).toBe('100');
  view.unmount();
});

it('uses the STAR-market rule: 200 shares minimum, 1-share steps', () => {
  const view = mount(<Harness model={star} />);
  const qty = () => (view.query('[data-ticket-qty]') as HTMLInputElement).value;
  expect(qty()).toBe('200');
  act(() => { (view.query('[data-ticket-qty-inc]') as HTMLButtonElement).click(); });
  expect(qty()).toBe('201');
  view.unmount();
});

it('leaves coin quantity alone: no minimum lot and no steppers', () => {
  const view = mount(<Harness model={perp} />);
  expect((view.query('[data-ticket-qty]') as HTMLInputElement).value).toBe('');
  expect(view.query('[data-ticket-qty-inc]')).toBeNull();
  view.unmount();
});
