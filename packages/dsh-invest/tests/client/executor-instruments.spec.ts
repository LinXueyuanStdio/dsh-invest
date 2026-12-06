import { expect, it } from 'vitest';
import { ticketInstrumentsOf } from '../../src/client/executor-instruments.ts';

const ROWS = [
  { ticker: '0G/BNB', market: 'spot', quote: 'BNB', status: 'halted' },
  { ticker: '0G/TRY', market: 'spot', quote: 'TRY', status: 'trading' },
  { ticker: '0G/USDT', market: 'spot', quote: 'USDT', status: 'trading' },
  { ticker: '0G/USDT:USDT', market: 'linear-usdt', quote: 'USDT', status: 'trading' },
  { ticker: 'BTC/USDT:USDT', market: 'linear-usdt', quote: 'USDT', status: 'trading' },
];

it('只保留执行器本市场的标的', () => {
  const list = ticketInstrumentsOf({ rows: ROWS, marketType: 'linear-usdt' });
  expect(list.map((entry) => entry.symbol)).toEqual(['0G/USDT:USDT', 'BTC/USDT:USDT']);
});

it('停牌对不进清单：默认标的不该是等不到盘口的那一只', () => {
  const list = ticketInstrumentsOf({ rows: ROWS, marketType: 'spot', settleCurrency: 'BNB' });
  expect(list.map((entry) => entry.symbol)).not.toContain('0G/BNB');
});

it('记账币相同的交易对排在前面', () => {
  const list = ticketInstrumentsOf({ rows: ROWS, marketType: 'spot', settleCurrency: 'USDT' });
  expect(list[0]?.symbol).toBe('0G/USDT');
  expect(list.map((entry) => entry.symbol)).toEqual(['0G/USDT', '0G/TRY']);
});

it('记账币未知时按目录里最常见的计价币兜底', () => {
  const list = ticketInstrumentsOf({
    rows: [
      { ticker: 'A/TRY', market: 'spot', quote: 'TRY', status: 'trading' },
      { ticker: 'B/USDT', market: 'spot', quote: 'USDT', status: 'trading' },
      { ticker: 'C/USDT', market: 'spot', quote: 'USDT', status: 'trading' },
    ],
    marketType: 'spot',
  });
  expect(list.map((entry) => entry.symbol)).toEqual(['B/USDT', 'C/USDT', 'A/TRY']);
});

it('市场过滤后一条不剩时退回未收窄的目录', () => {
  const legacy = [{ ticker: 'BTC/USDT' }, { ticker: 'ETH/USDT' }];
  const list = ticketInstrumentsOf({ rows: legacy, marketType: 'linear-usdt' });
  expect(list.map((entry) => entry.symbol)).toEqual(['BTC/USDT', 'ETH/USDT']);
});

it('去重并保留目录给的展示名', () => {
  const list = ticketInstrumentsOf({
    rows: [
      { ticker: 'BTC/USDT', market: 'spot', description: 'BTC / USDT', status: 'trading' },
      { ticker: 'spot:BTC/USDT', market: 'spot', name: 'BTC / USDT' },
    ],
    marketType: 'spot',
  });
  expect(list).toEqual([{ symbol: 'BTC/USDT', label: 'BTC / USDT' }]);
});
