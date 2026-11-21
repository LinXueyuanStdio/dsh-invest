import { expect, it, vi } from 'vitest';
import { ExecutorRegistry } from 'dsh-invest-executor';
import type { PendingExecutorEvent } from 'dsh-invest-executor';
import { kindOfExecution, legacyFactoryOf, registerExecutionFactories } from '../../../src/host/trading/executor-host.ts';
import type { TradingAccount } from '../../../src/shared/trading/index.ts';
import type { ExecutorFactory, TradingExecutor } from '../../../src/host/trading/executors.ts';

const account: TradingAccount = {
  id: 'acc-1', label: 'Paper', executorId: 'paper:binance:usdm', mode: 'paper',
  defaultRiskRuleId: 'full-access', createdAt: 0, updatedAt: 0,
};
const rules = [
  { pluginId: 'binance', marketType: 'usdm', kind: 'perp' },
  { pluginId: 'binance', marketType: 'spot', kind: 'spot' },
  { pluginId: 'longbridge', marketType: 'stock', kind: 'hk' },
];

function legacyFactory(id: string): ExecutorFactory {
  const trading = { id, modes: [id.split(':')[0] as 'paper'], place: async () => ({ orderId: 'o-1' }) } as TradingExecutor;
  return { id, venue: id.split(':')[1], mode: id.split(':')[0] as 'paper', create: () => trading };
}

it('falls back to the id-derived kind for providers without an explicit rule', () => {
  expect(kindOfExecution(legacyFactory('paper:tencent:stock:1d'), rules)).toBe('stock');
  expect(kindOfExecution(legacyFactory('paper:ccxt.hyperliquid:linear-usdc'), rules)).toBe('perp');
});

it('matches kinds by plugin and market segment only', () => {
  expect(kindOfExecution(legacyFactory('paper:binance:usdm'), rules)).toBe('perp');
  expect(kindOfExecution(legacyFactory('live:binance:spot'), rules)).toBe('spot');
  expect(kindOfExecution(legacyFactory('paper:mystery:thing'), rules)).toBe('thing');
  expect(() => registerExecutionFactories({
    registry: new ExecutorRegistry(), factories: [], rules: [...rules, { pluginId: 'binance', marketType: 'usdm', kind: 'spot' }],
  })).toThrow('duplicate-kind-rule');
});

it('registers one kind per plugin/kind and keeps testnet factories addressable', () => {
  const registry = new ExecutorRegistry();
  const unsupported: string[] = [];
  const host = registerExecutionFactories({
    registry,
    factories: [
      legacyFactory('paper:binance:usdm'),
      legacyFactory('live:binance:usdm'),
      legacyFactory('paper:binance:spot'),
      legacyFactory('testnet:binance:usdm'),
      legacyFactory('paper:mystery:thing'),
    ],
    rules,
    onUnsupported: (id, reason) => unsupported.push(`${id}:${reason}`),
  });
  expect([...registry.list()].sort()).toEqual(['binance/perp', 'binance/spot', 'mystery/thing']);
  expect(unsupported).toEqual([]);
  expect(legacyFactoryOf([legacyFactory('paper:binance:usdm'), legacyFactory('live:binance:usdm'), legacyFactory('testnet:binance:usdm')], rules, { pluginId: 'binance', kind: 'perp', mode: 'live' })?.id)
    .toBe('live:binance:usdm');
  expect(legacyFactoryOf([legacyFactory('paper:binance:usdm'), legacyFactory('testnet:binance:usdm')], rules, { pluginId: 'binance', kind: 'perp', mode: 'testnet' })?.id)
    .toBe('testnet:binance:usdm');
  host.dispose();
  expect(registry.list()).toEqual([]);
});

it('creates a worker-backed executor only after the session writer is bound', async () => {
  const registry = new ExecutorRegistry();
  const place = vi.fn(async () => ({ orderId: 'o-9' }));
  const written: PendingExecutorEvent[] = [];
  const host = registerExecutionFactories({ registry, factories: [legacyFactory('paper:binance:usdm')], rules });
  host.bind('paper:binance:usdm', {
    append: async (event) => { written.push(event); },
    executorSessionId: 'es_1',
    opened: { trading: { id: 'paper:binance:usdm', modes: ['paper'], place } as unknown as TradingExecutor, tradingAccount: account },
  });
  const executor = registry.create('paper:binance:usdm', 'binance', 'perp', 'paper', {
    accountId: 'acc-1', mode: 'paper', venue: 'binance', accountRef: 'vault:binance-paper',
  });
  await executor.submit({
    actionId: 'act-1', name: 'order.place', actor: 'human', admission: 'next-step',
    target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'acc-1' },
    args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '0.05', price: '68420' },
  });
  expect(place).not.toHaveBeenCalled();
  await expect(executor.pumpOne()).resolves.toMatchObject({ status: 'filled' });
  expect(place).toHaveBeenCalledOnce();
  expect(written.map((event) => event.type)).toEqual([
    'venue/call', 'order/intent', 'order/submitted', 'order/filled', 'fill/fill', 'venue/result',
  ]);

  expect(() => registry.create('e2', 'binance', 'perp', 'paper', { accountId: 'acc-2', mode: 'paper', venue: 'binance', accountRef: 'vault:acc-2' }))
    .toThrow('unbound-executor');
  host.dispose();
});

it('unbinds idempotently and refuses a duplicate binding', () => {
  const host = registerExecutionFactories({ registry: new ExecutorRegistry(), factories: [], rules });
  const binding = { append: async () => {}, executorSessionId: 'es_1', opened: { trading: legacyFactory('paper:binance:usdm').create({} as never), tradingAccount: account } };
  const unbind = host.bind('e1', binding);
  expect(() => host.bind('e1', binding)).toThrow('duplicate-binding');
  unbind(); unbind();
  expect(() => host.bind('e1', binding)).not.toThrow();
  host.dispose();
});
