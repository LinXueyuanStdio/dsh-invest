import type { BrokerDriver } from 'dsh-invest-broker';
import { localBroker, mainlandTicker } from 'dsh-invest-broker/cn';

export const driver: BrokerDriver = localBroker({
  supportsOpenOrders: true,
  id: 'xtp', label: '中泰 XTP', modes: ['testnet', 'live'], currency: 'CNY',
  ticker: mainlandTicker, lotSize: 100, priceStep: 0.01,
});
