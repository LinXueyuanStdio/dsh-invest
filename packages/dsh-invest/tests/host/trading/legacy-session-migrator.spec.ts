import { expect, it } from 'vitest';
import { createMemoryExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import { openExecutorSession } from 'dsh-invest-executor-session';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';
import { migrateLegacySessions } from '../../../src/host/trading/legacy-session-migrator.ts';
import type { ExecutorSession } from '../../../src/shared/trading/index.ts';

const session: ExecutorSession = {
  id: 'es_old', slug: 'old', name: '旧会话', strategyId: 's1',
  execution: { kind: 'paper', accounts: [{ accountId: 'paper:es_old', executorId: 'paper:binance:usdm', initialCash: 10_000 }] },
  sessionId: 'sess', status: 'stopped', riskRuleId: 'full-access', createdAt: 1, startedAt: 2, stoppedAt: 3,
};

it('writes each legacy session once and makes it readable by the new projection', async () => {
  const persistence = createMemoryExecutorSessionPersistence();
  const runtime = {
    accounts: { read: async () => ({ items: [] }) },
    listExecutorSessions: () => [session],
    readJournal: async () => ({ records: [
      { type: 'intent', intent: { clientOrderId: 'c1', accountId: 'paper:es_old', qty: 0.05, limitPrice: 68_420, status: 'filled' } },
      { type: 'fill', fill: { clientOrderId: 'c1', accountId: 'paper:es_old', qty: 0.05, price: 68_420, feeNotional: 1.7 } },
    ], lastSeq: 2, badTail: false }),
    readPositionSnapshots: async () => [{ at: 10, cash: 1, positions: [{ instrumentId: 'BTCUSDT', qty: 0.05, avgPrice: 68_420 }] }],
  } as never;
  const first = await migrateLegacySessions({ runtime, persistence, now: () => 10 });
  expect(first.migrated).toEqual(['es_old']);
  const second = await migrateLegacySessions({ runtime, persistence, now: () => 10 });
  expect(second.migrated).toEqual([]);
  expect(second.skipped).toEqual(['es_old']);

  const handle = await openExecutorSession({ executorSessionId: 'es_old', persistence });
  const events = [];
  for await (const event of handle.events()) events.push(event);
  const snapshot = projectExecutorSession(events);
  expect(snapshot.orders['c1']).toMatchObject({ clientOrderId: 'c1', status: 'filled', qty: 0.05 });
  expect(Object.values(snapshot.fills)[0]).toMatchObject({ clientOrderId: 'c1', qty: 0.05, price: 68_420 });
  expect(Object.values(snapshot.positions)[0]).toMatchObject({ instrument: 'BTCUSDT', qty: 0.05, avg: 68_420 });
  await handle.close();
});
