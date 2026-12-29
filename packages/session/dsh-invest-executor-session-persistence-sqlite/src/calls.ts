import type { DatabaseSync } from 'node:sqlite';
import type { ExecutorCall, ExecutorCallPage, ExecutorCallQuery } from 'dsh-invest-executor-session-persistence';

// Each session already has its own database. Keep the hot diagnostic path out of
// event.seq, projections, checkpoints and the session's updated_at.
export function createCallJournal(database: DatabaseSync, warn: (message: string) => void) {
  const insert = database.prepare('INSERT INTO action_call(kind, caller, body) VALUES (?, ?, ?)');
  function preparePage(direction: 'older' | 'newer') {
    const where = direction === 'older' ? 'seq < ? ORDER BY seq DESC' : 'seq > ? ORDER BY seq ASC';
    const select = 'SELECT seq, kind, caller, body FROM action_call WHERE ';
    return {
      history: database.prepare(select + where + ' LIMIT ?'),
      byCaller: database.prepare(select + 'kind = ? AND caller = ? AND ' + where + ' LIMIT ?'),
    };
  }
  const older = preparePage('older');
  const newer = preparePage('newer');
  const pending: ExecutorCall[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  // Bound both the buffered rows and the time to commit. Never weaken the WAL
  // synchronous setting used by orders and fills on this connection.
  function flush(): void {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (!pending.length) return;
    let started = false;
    try {
      database.exec('BEGIN IMMEDIATE');
      started = true;
      for (const entry of pending) {
        const { kind, caller, ...body } = entry;
        insert.run(kind === 'agent' ? 0 : 1, caller, JSON.stringify(body));
      }
      database.exec('COMMIT');
    } catch (error) {
      if (started) database.exec('ROLLBACK');
      throw error;
    } finally {
      pending.length = 0;
    }
  }

  function append(entry: ExecutorCall): void {
    pending.push(entry);
    if (pending.length >= 64) flush();
    else timer ??= setTimeout(() => {
      try { flush(); } catch { warn('SQLite executor call batch write failed'); }
    }, 25);
  }

  function page(query: ExecutorCallQuery): ExecutorCallPage {
    flush();
    const ascending = query.afterSeq !== undefined;
    const cursor = query.afterSeq ?? query.beforeSeq ?? Number.MAX_SAFE_INTEGER;
    const limit = Math.min(200, Math.max(1, Math.trunc(query.limit ?? 100)));
    if (!Number.isSafeInteger(cursor) || cursor < 1 || !Number.isSafeInteger(limit)
      || (ascending && query.beforeSeq !== undefined)) throw new RangeError('invalid call page');
    const statements = ascending ? newer : older;
    const rows = query.participant
      ? statements.byCaller.all(query.participant.kind === 'agent' ? 0 : 1, query.participant.caller, cursor, limit + 1)
      : statements.history.all(cursor, limit + 1);
    const more = rows.length > limit;
    if (more) rows.pop();
    if (ascending) rows.reverse();
    const calls = rows.map(row => ({
      ...JSON.parse(String(row['body'])) as ExecutorCall,
      seq: Number(row['seq']), kind: row['kind'] === 0 ? 'agent' as const : 'strategy' as const,
      caller: String(row['caller']),
    }));
    return {
      calls,
      ...(calls.length && (ascending || more) ? { nextBeforeSeq: calls.at(-1)!.seq } : {}),
      ...(calls.length && (ascending ? more : query.beforeSeq !== undefined) ? { nextAfterSeq: calls[0]!.seq } : {}),
    };
  }

  return { append, page, flush };
}
