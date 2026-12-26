import { localBroker } from 'dsh-invest-broker/cn';
import type { BrokerDriver } from 'dsh-invest-broker';

export const driver: BrokerDriver = localBroker({
  supportsOpenOrders: true,
  supportsModifyPrice: true,
  id: 'shioaji',
  label: '永豐金證券 Shioaji',
  currency: 'TWD',
  modes: ['live'],
  lotSize: 1000,
  priceStep: 0.01,
  ticker(code) {
    if (!/^[1-9]\d{3}$/.test(code)) throw new Error('Only four-digit Taiwan stock codes are supported');
    return code;
  },
});
