import './public-feed.mjs';
import sample from '../../integrations/dsh-invest-provider-binance/tests/fixtures/tsla-usdm.json' with { type: 'json' };

// Public provider replies captured separately from the agent session. No live endpoint or credentials.
const fallback = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? input.href);
  const key = url.pathname.split('/').pop();
  if (['fapi.binance.com', 'www.binance.com'].includes(url.hostname) && Object.hasOwn(sample, key)) {
    return Response.json(sample[key]);
  }
  return fallback(input, init);
};
