import { expect, it } from 'vitest';
import { createTicketModel } from '../src/model.ts';
import { validateTicket } from '../src/validate.ts';
import { actionView } from './helpers.ts';

const ashare = createTicketModel(actionView({
  kind: 'ashare',
  capabilities: { instruments: [{ symbol: '600519.SH' }], priceLimit: { up: '1867.80', down: '1528.20' } },
}));
const perp = createTicketModel(actionView({ kind: 'perp' }));

it('rejects fractional A-share lots instead of rounding', () => {
  expect(validateTicket(ashare, { instrument: '600519.SH', side: 'buy', type: 'limit', qty: '150', price: '1698' }))
    .toEqual({ ok: false, code: 'lot-size' });
  expect(validateTicket(ashare, { instrument: '600519.SH', side: 'buy', type: 'limit', qty: '2', price: '1698' }))
    .toEqual({ ok: true });
});

it('ignores a stale market price but requires a positive limit price', () => {
  expect(validateTicket(perp, { instrument: 'BTCUSDT', side: 'buy', type: 'market', qty: '0.05', price: 'not-a-price' }))
    .toEqual({ ok: true });
  expect(validateTicket(perp, { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05' }))
    .toEqual({ ok: false, code: 'missing-price' });
  expect(validateTicket(perp, { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '0' }))
    .toEqual({ ok: false, code: 'bad-price' });
});

it('enforces the A-share price band only when the capability provides one', () => {
  expect(validateTicket(ashare, { instrument: '600519.SH', side: 'buy', type: 'limit', qty: '1', price: '2000' }))
    .toEqual({ ok: false, code: 'price-limit' });
  expect(validateTicket(ashare, { instrument: '600519.SH', side: 'buy', type: 'limit', qty: '1', price: '1698' }))
    .toEqual({ ok: true });
});

it('validates TP/SL only when enabled and never accepts a non-positive trigger', () => {
  expect(validateTicket(perp, { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', takeProfit: '-1' }))
    .toEqual({ ok: false, code: 'bad-tp-sl' });
  expect(validateTicket(perp, { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', takeProfit: '68900', stopLoss: '67800' }))
    .toEqual({ ok: true });
  const noTpSl = createTicketModel(actionView({ kind: 'spot', capabilities: { instruments: [{ symbol: 'BTCUSDT' }], supportsTpSl: false } }));
  expect(validateTicket(noTpSl, { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420', takeProfit: '68900' }))
    .toEqual({ ok: false, code: 'tp-sl-not-supported' });
});

it('reports a missing instrument and an unsupported order type', () => {
  expect(validateTicket(perp, { instrument: '', side: 'buy', type: 'limit', qty: '1', price: '1' }))
    .toEqual({ ok: false, code: 'missing-instrument' });
  const noMarket = createTicketModel(actionView({ kind: 'perp', capabilities: { instruments: [{ symbol: 'BTCUSDT' }], orderTypes: ['limit'] } }));
  expect(validateTicket(noMarket, { instrument: 'BTCUSDT', side: 'buy', type: 'market', qty: '1' }))
    .toEqual({ ok: false, code: 'unsupported-type' });
});

it('科创板按 200 股起、1 股递增校验，主板仍是 100 股整手', () => {
  const star = createTicketModel(actionView({
    kind: 'stock', pluginId: 'tencent',
    capabilities: { instruments: [{ symbol: '688001' }], priceUnit: 'CNY', quantityUnit: 'share', lotSize: 100 },
  }));
  expect(validateTicket(star, { instrument: '688001', side: 'buy', type: 'limit', qty: '250', price: '10' }))
    .toEqual({ ok: true });
  expect(validateTicket(star, { instrument: '688001', side: 'buy', type: 'limit', qty: '100', price: '10' }))
    .toEqual({ ok: false, code: 'lot-size' });
  const main = createTicketModel(actionView({
    kind: 'stock', pluginId: 'tencent',
    capabilities: { instruments: [{ symbol: '600519' }], priceUnit: 'CNY', quantityUnit: 'share', lotSize: 100 },
  }));
  expect(validateTicket(main, { instrument: '600519', side: 'buy', type: 'limit', qty: '150', price: '10' }))
    .toEqual({ ok: false, code: 'lot-size' });
  expect(validateTicket(main, { instrument: '600519', side: 'buy', type: 'limit', qty: '200', price: '10' }))
    .toEqual({ ok: true });
});
