import type { BrokerDriver } from 'dsh-invest-broker';
import { localBroker } from 'dsh-invest-broker/cn';

export const driver: BrokerDriver = localBroker({
  supportsOpenOrders: true,
  supportsModifyPrice: true,
  id: 'fubon',
  label: '富邦證券 Fubon Neo',
  currency: 'TWD',
  modes: ['testnet', 'live'],
  lotSize: 1000,
  priceStep: 0.01,
  ticker(raw) {
    if (!/^[1-9]\d{3}$/.test(raw)) throw new Error('Expected a four-digit Taiwan stock code');
    return raw;
  },
});
