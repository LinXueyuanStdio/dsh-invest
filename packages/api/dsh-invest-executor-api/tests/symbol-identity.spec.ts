import { expect, it } from 'vitest';
import { symbolIdentityOf } from '../src/symbol-identity.ts';

it('股票：名称做主标题，代码保留为副行', () => {
  expect(symbolIdentityOf({
    instrument: { venue: 'tencent', market: 'stock', ticker: '603667', name: '富春股份' },
    kind: 'stock',
  })).toEqual({ name: '富春股份', code: '603667', title: '富春股份 (603667)' });
});

it('没有目录名字时只画代码，不编一个和代码一样的名字', () => {
  expect(symbolIdentityOf({
    instrument: { venue: 'tencent', market: 'stock', ticker: '603667' },
    kind: 'stock',
  })).toEqual({ name: '603667', title: '603667' });
});

it('加密现货：目录名就是交易对时只画一次', () => {
  expect(symbolIdentityOf({
    instrument: { venue: 'binance', market: 'spot', ticker: 'BTC/USDT', name: 'BTC/USDT' },
    kind: 'spot',
  })).toEqual({ name: 'BTC/USDT', title: 'BTC/USDT' });
});

it('加密永续：保留「交易对 Perpetual」，代码带上合约写法', () => {
  expect(symbolIdentityOf({
    instrument: { venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT:USDT', name: 'BTC/USDT Perpetual' },
    kind: 'perp',
  })).toEqual({
    name: 'BTC/USDT Perpetual',
    code: 'BTC/USDT:USDT',
    title: 'BTC/USDT Perpetual (BTC/USDT:USDT)',
  });
});

it('预测市场：问题做主标题，outcome 做副行，不露代币代码', () => {
  expect(symbolIdentityOf({
    instrument: { venue: 'polymarket', market: 'prediction', ticker: 'token-123', name: 'Will Gavin Newsom win? · Yes' },
    kind: 'prediction',
  })).toEqual({
    name: 'Will Gavin Newsom win?',
    code: 'Yes',
    title: 'Will Gavin Newsom win? · Yes',
  });
});

it('预测市场没有 outcome 时不拆名字', () => {
  expect(symbolIdentityOf({
    instrument: { venue: 'polymarket', market: 'prediction', ticker: 'token-123', name: 'Will Gavin Newsom win?' },
    kind: 'prediction',
  })).toEqual({ name: 'Will Gavin Newsom win?', title: 'Will Gavin Newsom win?' });
});
