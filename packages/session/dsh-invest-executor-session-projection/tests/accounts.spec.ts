import { expect, it } from 'vitest';
import { buildPortfolio, projectAccounts } from '../src/accounts.ts';
import { ProjectionError } from '../src/projection.ts';
import { ev } from './helpers/events.ts';

const PAPER = { executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', venue: 'binance', currency: 'USDT', equity: 1000, cash: 800, balances: { BTC: 0.1 } } as const;
const LIVE = { executorId: 'paper:binance:usdm', accountId: 'a2', mode: 'live', venue: 'binance', currency: 'USDT', equity: 500, cash: 500, balances: {} } as const;
const HK = { executorId: 'live:longbridge:stock', accountId: 'a3', mode: 'live', venue: 'longbridge', currency: 'HKD', equity: 700, cash: 700, balances: {} } as const;

it('keeps paper and live accounts separate and adds only inside one currency', () => {
  const { accounts } = projectAccounts([ev(1, 'account/snapshot', PAPER), ev(2, 'account/snapshot', LIVE), ev(3, 'account/snapshot', HK)]);
  expect(Object.keys(accounts)).toEqual([
    'paper:binance:usdm|a1|paper',
    'paper:binance:usdm|a2|live',
    'live:longbridge:stock|a3|live',
  ]);

  const portfolio = buildPortfolio({ accounts, orders: {}, approvals: [] });
  expect(portfolio.totals).toEqual({ USDT: 1500, HKD: 700 });
  expect(portfolio.equity).toBe(1500);
  expect(portfolio.currency).toBe('USDT');
  expect(portfolio.mixedCurrency).toBe(true);
  expect(portfolio.slices.find((slice) => slice.accountId === 'a3')).toMatchObject({ currency: 'HKD', equity: 700 });
});

it('counts open orders and pending approvals without merging accounts', () => {
  const { accounts } = projectAccounts([ev(1, 'account/snapshot', PAPER)]);
  const portfolio = buildPortfolio({
    accounts,
    orders: {
      c1: { clientOrderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', status: 'ack', qty: 1, price: 100, filledQty: 0, diff: [], asOfSeq: 2 },
      c2: { clientOrderId: 'c2', executorId: 'paper:binance:usdm', accountId: 'a1', mode: 'paper', status: 'filled', qty: 1, price: 100, filledQty: 1, diff: [], asOfSeq: 3 },
    },
    approvals: [{ actionId: 'a', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' }, name: 'order.place', actor: 'human', admission: 'next-step', policy: 'human-approval', deadline: 1, status: 'pending', seq: 4 }],
  });
  expect(portfolio.slices[0]).toMatchObject({ openOrders: 1, pendingApprovals: 1, equity: 1000 });
});

it('rejects an account snapshot without a mode', () => {
  expect(() => projectAccounts([ev(1, 'account/snapshot', { executorId: 'paper:binance:usdm', accountId: 'a1', venue: 'binance', currency: 'USDT', equity: 1 })])).toThrow(ProjectionError);
});
