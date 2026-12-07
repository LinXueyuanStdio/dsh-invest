import { expect, it } from 'vitest';
import { ExecutorTicketError, createTicketModel } from '../src/model.ts';
import { actionView } from './helpers.ts';

const HM = 'paper:binance:linear-usdt';
const HK = 'live:longbridge:stock';

it('derives one variant per kind and keeps the chosen executor/mode', () => {
  expect(createTicketModel(actionView({ kind: 'perp' }))).toMatchObject({
    kind: 'perp', quantityUnit: 'coin', priceUnit: 'USDT', lotSize: 1, mode: 'paper', executorId: HM, accountId: 'a-perp',
  });
  expect(createTicketModel(actionView({ kind: 'spot' }))).toMatchObject({ quantityUnit: 'coin', priceUnit: 'USDT' });
  expect(createTicketModel(actionView({
    kind: 'hk',
    target: { kind: 'executor', executorId: HK, accountId: 'a-hk' },
    executorId: HK, accountId: 'a-hk', pluginId: 'longbridge', mode: 'live',
    capabilities: { instruments: [{ symbol: '0700.HK', label: '腾讯控股' }] },
  }))).toMatchObject({ kind: 'hk', quantityUnit: 'share', priceUnit: 'HKD', mode: 'live', executorId: HK });
});

it('uses 100-share board lots for A 股 and 港股 and lets a capability override them', () => {
  expect(createTicketModel(actionView({ kind: 'ashare', capabilities: { instruments: [{ symbol: '600519.SH' }] } })))
    .toMatchObject({ quantityUnit: 'lot', priceUnit: 'CNY', lotSize: 100 });
  expect(createTicketModel(actionView({ kind: 'hk', capabilities: { instruments: [{ symbol: '0700.HK' }], lotSize: 500 } })))
    .toMatchObject({ quantityUnit: 'share', priceUnit: 'HKD', lotSize: 500 });
});

it('fails closed for an unknown kind, a compose target, or no instruments', () => {
  expect(() => createTicketModel(actionView({ kind: 'bond' }))).toThrow(ExecutorTicketError);
  expect(() => createTicketModel(actionView({ kind: 'bond' }))).toThrow('unsupported-kind');
  expect(() => createTicketModel(actionView({ target: { kind: 'compose' } }))).toThrow('missing-target');
  expect(() => createTicketModel(actionView({ capabilities: { instruments: [] } }))).toThrow('missing-instruments');
  expect(() => createTicketModel(actionView({ kind: 'hk', mode: 'live' }), { instruments: [{ symbol: '0700.HK' }] }))
    .not.toThrow();
});
