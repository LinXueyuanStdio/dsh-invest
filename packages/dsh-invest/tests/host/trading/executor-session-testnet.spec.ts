import { expect, it } from 'vitest';
import { ExecutorRegistry } from 'dsh-invest-executor';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import type { ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import type { TradingAccount } from '../../../src/shared/trading/index.ts';
import type { ExecutorFactory, TradingExecutor } from '../../../src/host/trading/executors.ts';
import { createExecutorSessionService } from '../../../src/host/trading/executor-session-service.ts';
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts';

const HEADER: ExecutorSessionHeader = {
  type: 'executor-session', version: 1, executorSessionId: 'es_testnet', createdAt: 1, origin: 'human',
  clock: { schedule: { kind: 'every', everyMs: 60_000 } },
  compose: { executors: [{
    executorId: 'testnet:test:spot', pluginId: 'test', kind: 'spot', mode: 'testnet',
    accountId: 'tn-1', venue: 'test', accountRef: 'tn-1',
  }] },
  risk: { mode: 'human-approval', limits: {} },
};

it('creates and places on a testnet JSONL session', async () => {
  const account: TradingAccount = {
    id: 'tn-1', label: 'Testnet', executorId: 'testnet:test:spot', mode: 'testnet',
    defaultRiskRuleId: 'human-approval', createdAt: 0, updatedAt: 0,
  };
  const placed: string[] = [];
  const trading: TradingExecutor = {
    id: 'testnet:test:spot', modes: ['testnet'], mode: 'testnet', venue: 'test', market: 'spot', marketType: 'spot',
    settleCurrency: 'USDT',
    async place(intent) {
      placed.push(intent.executorSessionId);
      return {
        clientOrderId: intent.clientOrderId, orderId: 'o-1', accountId: account.id,
        instrumentId: intent.instrumentId, side: intent.side, qty: intent.qty,
        price: 'limitPrice' in intent ? intent.limitPrice : intent.referencePrice,
        notional: 10, at: 1,
      };
    },
    async snapshot() { return { cash: 1000, equity: 1000, positions: [] }; },
    async cancel() { return true; },
  };
  const factory: ExecutorFactory = { id: 'testnet:test:spot', venue: 'test', mode: 'testnet', create: () => trading };
  const registry = new ExecutorRegistry();
  const host = registerExecutionFactories({ registry, factories: [factory], rules: [{ pluginId: 'test', marketType: 'spot', kind: 'spot' }] });
  const service = createExecutorSessionService({
    persistence: createMemoryExecutorSessionPersistence(),
    registry,
    bind: host.bind,
    market: { observe: async () => [] },
    openExecution: () => ({ trading, tradingAccount: account }),
    now: () => 1,
  });
  const handle = await service.create(HEADER);
  expect(handle.header.compose.executors[0]?.mode).toBe('testnet');
  const compose = service.composeOf(handle.id)!;
  const target = { kind: 'executor' as const, executorId: 'testnet:test:spot', accountId: 'tn-1' };
  await compose.executorOf(target)!.submit({
    actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step', target,
    args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1', price: '10' },
  });
  await expect(compose.executorOf(target)!.pumpOne()).resolves.toMatchObject({ status: 'filled' });
  expect(placed).toEqual(['es_testnet']);
  await service.close(handle.id);
});
