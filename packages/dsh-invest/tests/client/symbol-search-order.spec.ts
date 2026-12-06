import { expect, it } from 'vitest';
import {
  compareSymbolSearchRows,
  foldSearchText,
  matchTierOf,
  quoteRankOf,
  type SymbolOrderEntry,
  type SymbolOrderRow,
} from '../../src/client/symbol-search-order.ts';

function entry(patch: Partial<SymbolOrderEntry> & Pick<SymbolOrderEntry, 'ticker' | 'base'>): SymbolOrderEntry {
  return {
    venueLabel: 'Binance',
    quote: 'USDT',
    region: 'crypto',
    type: 'crypto',
    sourceAssetClass: 'crypto',
    sourceOrder: 0,
    ...patch,
  };
}

function row(base: string, entries: readonly SymbolOrderEntry[], name?: string): SymbolOrderRow {
  return { base, ...(name === undefined ? {} : { name }), entries };
}

const BTC = row('BTC', [entry({ ticker: 'BTC/USDT', base: 'BTC' })], 'Bitcoin');
const ETH = row('ETH', [entry({ ticker: 'ETH/USDT', base: 'ETH' })], 'Ethereum');
const ETHFI = row('ETHFI', [entry({ ticker: 'ETHFI/USDT', base: 'ETHFI' })], 'Ether.fi');
const ADA = row('ADA', [entry({ ticker: 'ADA/USDT', base: 'ADA' })], 'Cardano');
const A_SHARE = row('600519', [entry({ ticker: '600519', base: '600519', venueLabel: '腾讯行情', quote: 'CNY', region: 'cn', type: 'stock', sourceAssetClass: 'equity' })], '贵州茅台');
const US_STOCK = row('AAPL', [entry({ ticker: 'AAPL', base: 'AAPL', venueLabel: 'Alpaca', quote: 'USD', region: 'us', type: 'stock', sourceAssetClass: 'equity' })], 'Apple');

function order(query: string, rows: readonly SymbolOrderRow[]): readonly string[] {
  return [...rows].sort((left, right) => compareSymbolSearchRows(query, left, right)).map((one) => one.base);
}

it('查询相关度：exact 在 prefix 前，prefix 在包含前', () => {
  expect(matchTierOf('ETH', ETH)).toBe(0);
  expect(matchTierOf('ETH', ETHFI)).toBe(1);
  expect(matchTierOf('ETH', BTC)).toBe(5);
  expect(order('ETH', [ETHFI, ETH, BTC])).toEqual(['ETH', 'ETHFI', 'BTC']);
});

it('归一后 exact：BTCUSDT 命中 BTC/USDT', () => {
  expect(foldSearchText('BTC/USDT')).toBe('BTCUSDT');
  expect(matchTierOf('BTCUSDT', BTC)).toBe(0);
  expect(order('BTCUSDT', [ADA, BTC, ETH])).toEqual(['BTC', 'ETH', 'ADA']);
});

it('同档先按市场顺序：A 股在美股前，股票在加密前', () => {
  expect(order('', [BTC, US_STOCK, A_SHARE])).toEqual(['600519', 'AAPL', 'BTC']);
});

it('加密里主流币优先：BTC 在 ADA 前，ADA 仍在其它币前', () => {
  expect(order('', [ADA, BTC, ETH])).toEqual(['BTC', 'ETH', 'ADA']);
});

it('同名的不同源按源声明顺序', () => {
  const later = row('ABC', [entry({ ticker: 'ABC/USDT', base: 'ABC', venueLabel: 'Coinbase', sourceOrder: 5 })], 'Alpha');
  const earlier = row('ABD', [entry({ ticker: 'ABD/USDT', base: 'ABD', venueLabel: 'Binance', sourceOrder: 0 })], 'Alpha');
  expect(order('', [later, earlier])).toEqual(['ABD', 'ABC']);
});

it('计价币优先级：USDT 在 USDC 前，未知币垫底', () => {
  expect(quoteRankOf('USDT')).toBeLessThan(quoteRankOf('USDC'));
  expect(quoteRankOf('USDC')).toBeLessThan(quoteRankOf('TRY'));
  expect(quoteRankOf(undefined)).toBe(quoteRankOf('TRY'));
});
