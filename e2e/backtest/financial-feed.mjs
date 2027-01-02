import './public-feed.mjs';
import sample from '../../integrations/dsh-invest-provider-binance/tests/fixtures/tsla-usdm.json' with { type: 'json' };

// Public provider replies captured separately from the agent session. No live endpoint or credentials.
const fallback = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? input.href);
  if (url.hostname === 'fapi.binance.com' && url.pathname === '/fapi/v1/ticker/24hr') {
    return Response.json([{
      symbol: 'TSLAUSDT', lastPrice: '388.59', prevClosePrice: '385.21', priceChangePercent: '0.877',
      priceChange: '3.38', closeTime: Date.now(), quoteVolume: '1234567', volume: '3200',
    }]);
  }
  const key = url.pathname.split('/').pop();
  if (['fapi.binance.com', 'www.binance.com'].includes(url.hostname) && Object.hasOwn(sample, key)) {
    return Response.json(sample[key]);
  }
  return fallback(input, init);
};
