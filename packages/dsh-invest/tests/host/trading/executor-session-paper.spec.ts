import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { ExecutorRegistry } from 'dsh-invest-executor';
import { createJsonlExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence-jsonl';
import type { ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import type { TradingAccount } from '../../../src/shared/trading/index.ts';
import type { ExecutorFactory, TradingExecutor } from '../../../src/host/trading/executors.ts';
import { createExecutorSessionService } from '../../../src/host/trading/executor-session-service.ts';
import { registerExecutionFactories } from '../../../src/host/trading/executor-host.ts';
import { fakeTimers, flush } from './helpers/executor-session.ts';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const HEADER: ExecutorSessionHeader = {
  type: 'executor-session', version: 1, executorSessionId: 'es_paper', createdAt: 1, origin: 'human',
  clock: { schedule: { kind: 'every', everyMs: 60_000 } },
  compose: { executors: [{
    executorId: 'paper:test:spot', pluginId: 'test', kind: 'spot', mode: 'paper',
    accountId: 'paper:es_paper:spot', venue: 'test', accountRef: 'paper:es_paper:spot', initialCash: 500,
  }] },
  risk: { mode: 'full-access', limits: {} },
};

interface Book { cash: number; positions: Record<string, { qty: number; avgPrice: number }> }

function paperExecutor(options: { books: Map<string, Book>; restored: Array<[string, unknown]> }) {
  const account: TradingAccount = {
    id: 'paper:es_paper:spot', label: 'paper', executorId: 'paper:test:spot', mode: 'paper',
    defaultRiskRuleId: 'full-access', createdAt: 0, updatedAt: 0, balance: 500,
  };
  const latest = (): Book => options.books.get('es_paper') ?? { cash: 500, positions: {} };
  const trading: TradingExecutor = {
    id: 'paper:test:spot', modes: ['paper'], mode: 'paper', venue: 'test', market: 'spot', marketType: 'spot',
    settleCurrency: 'USDT',
    async place(intent) {
      const book = options.books.get(intent.executorSessionId) ?? { cash: account.balance ?? 500, positions: {} };
      const price = 'limitPrice' in intent ? intent.limitPrice : intent.referencePrice;
      book.cash -= intent.qty * price;
      book.positions[intent.instrumentId] = { qty: intent.qty, avgPrice: price };
      options.books.set(intent.executorSessionId, book);
      return {
        clientOrderId: intent.clientOrderId, orderId: 'o-1', accountId: account.id,
        instrumentId: intent.instrumentId, side: intent.side, qty: intent.qty, price,
        notional: intent.qty * price, at: 1,
      };
    },
    async snapshot() { const book = latest(); return { cash: book.cash, equity: book.cash, positions: [] }; },
    async snapshotExecutorSession() { const book = latest(); return { cash: book.cash, equity: book.cash, positions: [] }; },
    readState(executorSessionId) { return options.books.get(executorSessionId); },
    restoreState(executorSessionId, state) {
      options.restored.push([executorSessionId, state]);
      if (state !== null && typeof state === 'object') options.books.set(executorSessionId, state as Book);
    },
    async cancel() { return true; },
  };
  const factory: ExecutorFactory = { id: 'paper:test:spot', venue: 'test', mode: 'paper', create: () => trading };
  return { trading, factory, account };
}

it('creates and restores a paper session without a legacy ExecutorSession', async () => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-executor-paper-'));
  roots.push(root);
  const books = new Map<string, Book>();
  const first = paperExecutor({ books, restored: [] });
  const openFirst = (_entry: never) => ({ trading: first.trading, tradingAccount: first.account });
  const firstRegistry = new ExecutorRegistry();
  const firstHost = registerExecutionFactories({
    registry: firstRegistry, factories: [first.factory],
    rules: [{ pluginId: 'test', marketType: 'spot', kind: 'spot' }],
  });
  const service = createExecutorSessionService({
    persistence: createJsonlExecutorSessionPersistence({ root, project: null }),
    registry: firstRegistry,
    bind: firstHost.bind,
    market: { observe: async () => [] },
    openExecution: openFirst as never,
    now: () => 1,
  });

  const handle = await service.create(HEADER);
  const compose = service.composeOf(handle.id)!;
  const target = { kind: 'executor' as const, executorId: 'paper:test:spot', accountId: 'paper:es_paper:spot' };
  const executor = compose.executorOf(target)!;
  await executor.submit({
    actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step', target,
    args: { instrument: 'BTCUSDT', side: 'buy', type: 'limit', qty: '1', price: '10' },
  });
  await expect(executor.pumpOne(() => ({ outcome: 'allow' }))).resolves.toMatchObject({ status: 'filled' });
  await service.close(handle.id);

  const directory = join(root, '_no-cwd', encodeURIComponent('es_paper'));
  const files = (await readdir(directory)).sort();
  expect(files).toEqual(['session.v1.jsonl']);

  // 新进程：执行器内存清空，只能靠日志里的 plugin:executor-state 恢复。
  const restored: Array<[string, unknown]> = [];
  const second = paperExecutor({ books: new Map(), restored });
  const secondRegistry = new ExecutorRegistry();
  const secondHost = registerExecutionFactories({
    registry: secondRegistry, factories: [second.factory],
    rules: [{ pluginId: 'test', marketType: 'spot', kind: 'spot' }],
  });
  const service2 = createExecutorSessionService({
    persistence: createJsonlExecutorSessionPersistence({ root, project: null }),
    registry: secondRegistry,
    bind: secondHost.bind,
    market: { observe: async () => [] },
    openExecution: (() => ({ trading: second.trading, tradingAccount: second.account })) as never,
    now: () => 1,
  });
  const reopened = await service2.open('es_paper');
  await flush();
  expect(reopened?.id).toBe('es_paper');
  expect(restored.map(([id]) => id)).toEqual(['es_paper']);
  expect((restored[0]?.[1] as Book | undefined)?.cash).toBe(490);
  await service2.close('es_paper');
});
