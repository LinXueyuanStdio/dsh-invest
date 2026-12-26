import { localBroker } from 'dsh-invest-broker/cn';

export const driver = localBroker({
  supportsOpenOrders: true,
  supportsModifyPrice: true,
  id: 'moomoo',
  label: 'moomoo US',
  currency: 'USD',
  modes: ['testnet', 'live'],
  priceStep: 0.01,
  ticker(raw) {
    if (!/^[A-Z][A-Z0-9-]{0,13}$/.test(raw)) throw new Error('Expected a US stock ticker');
    return raw;
  },
});
