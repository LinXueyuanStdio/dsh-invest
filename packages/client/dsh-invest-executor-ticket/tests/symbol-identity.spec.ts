import { expect, it } from 'vitest';
import { nameAndCodeIdentity, predictionIdentity, symbolIdentityOptionLabel } from '../src/symbol-identity.ts';

it('名称做名称、ticker 做代码；两者相同只显示一次', () => {
  expect(nameAndCodeIdentity({ ticker: '603667', name: '富春股份' })).toEqual({
    name: '富春股份', code: '603667', title: '富春股份 (603667)',
  });
  expect(nameAndCodeIdentity({ ticker: '603667' })).toEqual({ name: '603667', title: '603667' });
  expect(nameAndCodeIdentity({ ticker: 'BTC/USDT', name: 'BTC/USDT' })).toEqual({ name: 'BTC/USDT', title: 'BTC/USDT' });
});

it('加密永续保留交易对 Perpetual 作为名称，合约写法作为代码', () => {
  expect(nameAndCodeIdentity({ ticker: 'BTC/USDT:USDT', name: 'BTC/USDT Perpetual' })).toEqual({
    name: 'BTC/USDT Perpetual', code: 'BTC/USDT:USDT', title: 'BTC/USDT Perpetual (BTC/USDT:USDT)',
  });
});

it('预测市场：问题做主标题，outcome 做副行，不露代币代码', () => {
  expect(predictionIdentity({ ticker: 'token-123', name: 'Will Gavin Newsom win? · Yes' })).toEqual({
    name: 'Will Gavin Newsom win?', code: 'Yes', title: 'Will Gavin Newsom win? · Yes',
  });
  expect(predictionIdentity({ ticker: 'token-123', name: 'Will Gavin Newsom win?' })).toEqual({
    name: 'Will Gavin Newsom win?', title: 'Will Gavin Newsom win?',
  });
});

it('选项里的完整标识只在有副行时加括号', () => {
  expect(symbolIdentityOptionLabel({ name: 'BTC/USDT', title: 'BTC/USDT' })).toBe('BTC/USDT');
  expect(symbolIdentityOptionLabel({ name: '富春股份', code: '603667', title: '富春股份 (603667)' })).toBe('富春股份 (603667)');
});
