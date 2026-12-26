import type { BrokerDriver } from 'dsh-invest-broker';
import { localBroker, mainlandTicker } from 'dsh-invest-broker/cn';

export const driver: BrokerDriver = localBroker({
  supportsOpenOrders: true,
  id: 'emt', label: '东方财富 EMT', modes: ['testnet', 'live'], currency: 'CNY',
  ticker: mainlandTicker, lotSize: 100, priceStep: 0.01,
});
