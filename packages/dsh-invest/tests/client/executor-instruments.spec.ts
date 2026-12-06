import { expect, it } from 'vitest';
import { ticketInstrumentsOf } from '../../src/client/executor-instruments.ts';

/** 只看交给票据的 symbol；结构化字段另有断言。 */
function symbolsOf(rows: Parameters<typeof ticketInstrumentsOf>[0]): readonly string[] {
  return ticketInstrumentsOf(rows).map((entry) => entry.symbol);
}

const ROWS = [
  { ticker: '0G/BNB', market: 'spot', quote: 'BNB', status: 'halted' },
  { ticker: '0G/TRY', market: 'spot', quote: 'TRY', status: 'trading' },
  { ticker: '0G/USDT', market: 'spot', quote: 'USDT', status: 'trading' },
  { ticker: '0G/USDT:USDT', market: 'linear-usdt', quote: 'USDT', status: 'trading' },
  { ticker: 'BTC/USDT:USDT', market: 'linear-usdt', quote: 'USDT', status: 'trading' },
];

it('只保留执行器本市场的标的，主流币排在字母序前面', () => {
  expect(symbolsOf({ venue: 'binance', rows: ROWS, marketType: 'linear-usdt' })).toEqual(['BTC/USDT:USDT', '0G/USDT:USDT']);
});

it('停牌对不进清单：默认标的不该是等不到盘口的那一只', () => {
  expect(symbolsOf({ venue: 'binance', rows: ROWS, marketType: 'spot', settleCurrency: 'BNB' })).not.toContain('0G/BNB');
});

it('记账币相同的交易对排在前面', () => {
  expect(symbolsOf({ venue: 'binance', rows: ROWS, marketType: 'spot', settleCurrency: 'USDT' })).toEqual(['0G/USDT', '0G/TRY']);
});

it('记账币未知时按目录里最常见的计价币兜底', () => {
  const list = ticketInstrumentsOf({
    venue: 'binance',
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
  expect(symbolsOf({ venue: 'binance', rows: [{ ticker: 'BTC/USDT' }, { ticker: 'ETH/USDT' }], marketType: 'linear-usdt' }))
    .toEqual(['BTC/USDT', 'ETH/USDT']);
});

it('清单带结构化身份，不做字符串反解', () => {
  const list = ticketInstrumentsOf({ venue: 'binance', rows: ROWS, marketType: 'linear-usdt' });
  expect(list[1]).toEqual({
    symbol: '0G/USDT:USDT',
    venue: 'binance',
    market: 'linear-usdt',
    ticker: '0G/USDT:USDT',
  });
});

it('主流标的按金融语义排序：BTC、ETH 在自造币前面', () => {
  const list = ticketInstrumentsOf({
    venue: 'binance',
    marketType: 'spot',
    settleCurrency: 'USDT',
    rows: [
      { ticker: '0G/USDT', market: 'spot', quote: 'USDT', status: 'trading' },
      { ticker: 'SOL/USDT', market: 'spot', quote: 'USDT', status: 'trading' },
      { ticker: 'ETH/USDT', market: 'spot', quote: 'USDT', status: 'trading' },
      { ticker: 'BTC/USDT', market: 'spot', quote: 'USDT', status: 'trading' },
    ],
  });
  expect(list.map((entry) => entry.symbol)).toEqual(['BTC/USDT', 'ETH/USDT', 'SOL/USDT', '0G/USDT']);
});

it('上次选中的标的排到第一，默认就选它', () => {
  const list = ticketInstrumentsOf({
    venue: 'binance',
    rows: ROWS,
    marketType: 'spot',
    restore: { venue: 'binance', market: 'spot', ticker: '0G/TRY' },
  });
  expect(list[0]?.symbol).toBe('0G/TRY');
});

it('恢复的标的不在这一页目录里时仍然放回第一', () => {
  const list = ticketInstrumentsOf({
    venue: 'binance',
    rows: ROWS,
    marketType: 'linear-usdt',
    restore: { venue: 'binance', market: 'linear-usdt', ticker: 'NVDA/USDT:USDT' },
  });
  expect(list[0]).toEqual({ symbol: 'NVDA/USDT:USDT', venue: 'binance', market: 'linear-usdt', ticker: 'NVDA/USDT:USDT' });
});

it('去重并保留目录给的展示名', () => {
  const list = ticketInstrumentsOf({
    venue: 'binance',
    rows: [
      { ticker: 'BTC/USDT', market: 'spot', description: 'BTC / USDT', status: 'trading' },
      { ticker: 'spot:BTC/USDT', market: 'spot', name: 'BTC / USDT' },
    ],
    marketType: 'spot',
  });
  expect(list).toEqual([{
    symbol: 'BTC/USDT',
    label: 'BTC / USDT',
    venue: 'binance',
    market: 'spot',
    ticker: 'BTC/USDT',
  }]);
});
