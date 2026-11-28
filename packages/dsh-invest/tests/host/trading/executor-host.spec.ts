import { expect, it } from 'vitest';
import { executorIdentityOf, kindOfExecution, legacyFactoryOf } from '../../../src/host/trading/executor-host.ts';
import { kindOfExecutor } from '../../../src/host/trading/execution-kind.ts';
import type { ExecutorFactory, TradingExecutor } from '../../../src/host/trading/executors.ts';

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
});

it('picks the factory by explicit id first, then by plugin/kind/mode', () => {
  const paper = legacyFactory('paper:binance:usdm');
  const live = legacyFactory('live:binance:usdm');
  const testnet = legacyFactory('testnet:binance:usdm');
  expect(legacyFactoryOf([paper, live, testnet], rules, { pluginId: 'binance', kind: 'perp', mode: 'live' })?.id)
    .toBe('live:binance:usdm');
  expect(legacyFactoryOf([paper, testnet], rules, { pluginId: 'binance', kind: 'perp', mode: 'testnet' })?.id)
    .toBe('testnet:binance:usdm');
  expect(legacyFactoryOf([paper, testnet], rules, { pluginId: 'binance', kind: 'perp', mode: 'live' })).toBeUndefined();
});

it('工厂自带 marketType 时不再从 id 拆市场', () => {
  const factory: ExecutorFactory = {
    id: 'paper:binance:custom-shape',
    venue: 'binance',
    mode: 'paper',
    marketType: 'linear-usdt',
    create: () => ({ id: 'paper:binance:custom-shape' } as TradingExecutor),
  };
  expect(kindOfExecution(factory, rules)).toBe('perp');
});

it('kindOfExecutor 只看显式字段，市场段里的周期被忽略', () => {
  expect(kindOfExecutor({ marketType: 'inverse-btc', venue: 'binance' })).toBe('perp');
  expect(kindOfExecutor({ marketType: 'stock:1d', venue: 'tencent' })).toBe('stock');
  expect(kindOfExecutor({ marketType: 'stock', venue: 'longbridge' })).toBe('hk');
});

it('executorIdentityOf 用注册表字段，注册不上的裸 id 返回 undefined', () => {
  const registry = { get: (id: string) => (id === 'paper:binance:spot'
    ? { id, venue: 'binance', marketType: 'spot' } as TradingExecutor
    : undefined) };
  expect(executorIdentityOf(registry, 'paper:binance:spot')).toEqual({ venue: 'binance', kind: 'spot' });
  expect(executorIdentityOf(registry, 'live:mystery:thing')).toEqual({ venue: 'mystery', kind: 'thing' });
  expect(executorIdentityOf(registry, 'binance')).toBeUndefined();
});
