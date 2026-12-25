import { expect, it } from 'vitest';
import { predictions } from '../src/host/predictions.ts';
import { BTC_MARKET, fakePort } from './helpers.ts';

it('只列活跃、非组合、有报价的 YES 合约，保留行权价与张数', async () => {
  const port = fakePort(() => ({ status: 200, body: { markets: [
    BTC_MARKET, { ...BTC_MARKET, ticker: 'KXMVE-1' },
    { ...BTC_MARKET, ticker: 'KX-2', status: 'closed' },
    { ticker: 'KX-3', title: 'No quote' },
  ] } }));
  const data = await predictions.read({ port, signal: new AbortController().signal, params: {} });
  expect(data).toEqual({ rows: [{
    id: BTC_MARKET.ticker, question: BTC_MARKET.title, volume: 60453.5,
    endsAt: Date.parse(BTC_MARKET.close_time),
    outcomes: [{ ticker: BTC_MARKET.ticker, label: BTC_MARKET.yes_sub_title, price: 0.905 }],
  }] });
});
