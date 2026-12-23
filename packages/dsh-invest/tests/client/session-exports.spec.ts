import { expect, it } from 'vitest';
import { positionCsv, transactionCsv } from '../../src/client/session-exports.ts';
import type { ExecutorSessionView } from 'dsh-invest-executor-api';

const view = {
  executorSessionId: 'es_1',
  executors: [{ executorId: 'paper:binance:spot', pluginId: 'binance', kind: 'spot', venue: 'binance' }],
  portfolio: { byAccount: [{ executorId: 'paper:binance:spot', accountId: 'a1', currency: 'USDT', equity: '10000', unrealizedPnl: '12', exposure: '1000' }] },
  orders: [{ clientOrderId: 'c1', executorId: 'paper:binance:spot', accountId: 'a1', status: 'filled', qty: '2', price: '100', filledQty: '2', instrument: { venue: 'binance', ticker: 'BTC/USDT' }, side: 'buy', orderType: 'limit', time: 1_700_000_000_000 }],
  fills: [{ fillId: 'f1', orderId: 'c1', executorId: 'paper:binance:spot', accountId: 'a1', qty: '2', price: '100', fee: '0.1', instrument: { venue: 'binance', ticker: 'BTC/USDT' }, side: 'buy', source: 'session', time: 1_700_000_001_000 }],
  positions: [{ executorId: 'paper:binance:spot', accountId: 'a1', instrument: { venue: 'binance', ticker: 'BTC/USDT' }, qty: '2', avg: '100', mark: '101', unrealizedPnl: '2', notional: '202' }],
} as unknown as ExecutorSessionView;

it('writes transaction.csv from orders plus fills', () => {
  const csv = transactionCsv(view);
  expect(csv.split('\n')[0]).toContain('委托编号');
  expect(csv).toContain('BTC/USDT');
  expect(csv).toContain('c1');
  expect(csv).toContain('0.1');
});

it('writes position.csv with positions and a cash row', () => {
  const csv = positionCsv(view);
  expect(csv.split('\n')[0]).toContain('持仓均价');
  expect(csv).toContain('BTC/USDT');
  expect(csv).toContain('Cash');
  expect(csv).toContain('10000');
});

it('按账户与场内单号合并反向合约部分成交，均价、面值和现金分开导出', () => {
  const instrument = { venue: 'v', ticker: 'BTC/USD:BTC', market: 'inverse-btc' };
  const example: ExecutorSessionView = {
    ...view,
    accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', label: 'test', mode: 'paper', venue: 'v', cash: '0.125', equity: '1', currency: 'BTC' }],
    orders: [{ ...view.orders[0]!, instrument, venueOrderId: 'venue-1' }],
    fills: [
      { ...view.fills[0]!, instrument, orderId: 'venue-1', qty: '1', price: '40000', notional: '100' },
      { ...view.fills[0]!, instrument, orderId: 'venue-1', fillId: 'f2', qty: '1', price: '60000', notional: '100', fee: '0.2' },
      { ...view.fills[0]!, instrument, orderId: 'venue-1', accountId: 'a2', qty: '3', price: '60000' },
    ],
  };
  const rows = transactionCsv(example).trim().split('\n');
  expect(rows).toHaveLength(3);
  expect(rows[1]!.split(',').slice(6, 9)).toEqual(['2', '48000', '200']);
  expect(rows[1]!.split(',')[12]).toBe('0.3');
  expect(rows[2]!.split(',').slice(6, 9)).toEqual(['3', '60000', '']);
  expect(positionCsv(example).trim().split('\n').at(-1)!.split(',')[7]).toBe('0.125');
});
