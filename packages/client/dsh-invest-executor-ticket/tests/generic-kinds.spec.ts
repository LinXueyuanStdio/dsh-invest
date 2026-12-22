import { expect, it } from 'vitest';
import { createTicketModel } from '../src/model.ts';
import { actionView } from './helpers.ts';

it('falls back for providers without a bespoke ticket', () => {
  expect(createTicketModel(actionView({ kind: 'stock', capabilities: { instruments: [{ symbol: 'AAPL' }], priceUnit: 'USD' } })))
    .toMatchObject({ quantityUnit: 'share', priceUnit: 'USD', lotSize: 1 });
  expect(createTicketModel(actionView({ kind: 'etf', capabilities: { instruments: [{ symbol: '510300.SH' }], priceUnit: 'CNY' } })))
    .toMatchObject({ quantityUnit: 'lot', priceUnit: 'CNY', lotSize: 100 });
  expect(createTicketModel(actionView({ kind: 'prediction', capabilities: { instruments: [{ symbol: 'yes' }], priceUnit: 'USDC' } })))
    .toMatchObject({ quantityUnit: 'share', priceUnit: 'USDC' });
});

it('uses base currency for a cash FX ticket and preserves quote precision', () => {
  const model = createTicketModel(actionView({ kind: 'fx', capabilities: {
    instruments: [{ symbol: 'OANDA:EUR_USD' }], quantityUnit: 'share', priceUnit: 'USD',
  } }));
  expect(model).toMatchObject({ quantityUnit: 'base', tickSize: 0.00001, supportsTpSl: false, priceUnit: 'USD' });
});
