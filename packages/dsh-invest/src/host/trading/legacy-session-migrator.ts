import { createExecutorSession } from 'dsh-invest-executor-session';
import type { ExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import type { ExecutorSession } from '../../shared/trading/index.ts';
import type { TradingRuntime } from './runtime.ts';
import { migrateLegacySession } from './legacy-session-migration.ts';

export interface LegacyMigrationResult {
  readonly migrated: readonly string[];
  readonly skipped: readonly string[];
  readonly failed: readonly { readonly id: string; readonly message: string }[];
}

export async function readLegacyFacts(
  runtime: TradingRuntime,
  session: ExecutorSession,
): Promise<{ transactions: readonly Record<string, unknown>[]; positions: Awaited<ReturnType<TradingRuntime['readPositionSnapshots']>>; tradingAccounts: readonly import('../../shared/trading/index.ts').TradingAccount[] }> {
  const transactions = (await runtime.readJournal(session.id, 'transactions')).records;
  const positions = await runtime.readPositionSnapshots(session.id).catch(() => []);
  const tradingAccounts = (await runtime.accounts.read()).items;
  return { transactions, positions, tradingAccounts };
}

export async function migrateLegacySessions(options: {
  readonly runtime: TradingRuntime;
  readonly persistence: ExecutorSessionPersistence;
  readonly now?: () => number;
}): Promise<LegacyMigrationResult> {
  const now = options.now ?? (() => Date.now());
  const existing = new Set((await options.persistence.list()).map((summary) => summary.executorSessionId));
  const tradingAccounts = (await options.runtime.accounts.read()).items;
  const migrated: string[] = [];
  const skipped: string[] = [];
  const failed: { id: string; message: string }[] = [];
  for (const session of options.runtime.listExecutorSessions()) {
    if (existing.has(session.id)) { skipped.push(session.id); continue; }
    try {
      const transactions = (await options.runtime.readJournal(session.id, 'transactions')).records;
      const positions = await options.runtime.readPositionSnapshots(session.id).catch(() => []);
      const migratedSession = migrateLegacySession({ session, transactions, positions, tradingAccounts });
      if (migratedSession === undefined) { skipped.push(session.id); continue; }
      const handle = await createExecutorSession({ header: migratedSession.header, persistence: options.persistence });
      await handle.append(migratedSession.events.map((event, index) => ({
        ...event, seq: index + 1, time: now(),
      })) as never);
      await handle.close();
      migrated.push(session.id);
    } catch (error) {
      failed.push({ id: session.id, message: error instanceof Error ? error.message : String(error) });
    }
  }
  return { migrated, skipped, failed };
}
