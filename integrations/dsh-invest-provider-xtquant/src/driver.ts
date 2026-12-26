import type { BrokerDriver } from 'dsh-invest-broker';
import { localBroker, mainlandTicker } from 'dsh-invest-broker/cn';

export const driver: BrokerDriver = localBroker({
  supportsOpenOrders: true,
  id: 'xtquant', label: 'MiniQMT / XtQuant', modes: ['live'], currency: 'CNY',
  ticker: mainlandTicker, lotSize: 100, priceStep: 0.01,
});
