import { expect, it } from 'vitest';
import { predictions } from '../src/host/predictions.ts';
import { ADDRESS, MARKET, TICKER, fakePort } from './helpers.ts';

it('结果按代币 id 跳转，保留原始 USDT 价格并跳过缺价的结果', async () => {
  const port = fakePort(() => ({ status: 200, body: { data: [
    { ...MARKET, categories: ['Crypto', 'TGE', null, ''], outcomes: [
      { ...MARKET.outcomes[0], price: undefined },
      { ...MARKET.outcomes[1], price: 1.25 },
      { ...MARKET.outcomes[2], price: 0 },
    ] },
  ] } }));
  const data = await predictions.read({ port, signal: new AbortController().signal, params: {} });
  expect(data).toEqual({ rows: [expect.objectContaining({
    topics: ['Crypto', 'TGE'],
    volume: MARKET.volume,
    outcomes: [
      { ticker: TICKER, label: 'Argentina', price: 1.25 },
      { ticker: `${ADDRESS}.4`, label: 'Australia', price: 0 },
    ],
  })] });
});
