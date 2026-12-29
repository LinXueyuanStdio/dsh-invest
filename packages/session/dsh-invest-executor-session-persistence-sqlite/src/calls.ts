import { createCallStatistics } from './call-statistics.ts';
import type { DatabaseSync } from 'node:sqlite';
import type { ExecutorCall, ExecutorCallPage, ExecutorCallQuery } from 'dsh-invest-executor-session-persistence';

// Each session already has its own database. Keep the hot diagnostic path out of
// event.seq, projections, checkpoints and the session's updated_at.
export function createCallJournal(database: DatabaseSync, warn: (message: string) => void) {
  const insert = database.prepare('INSERT INTO action_call(kind, caller, body) VALUES (?, ?, ?)');
  function preparePage(direction: 'older' | 'newer', ranged = false) {
    const where = direction === 'older' ? 'seq < ? ORDER BY seq DESC' : 'seq > ? ORDER BY seq ASC';
    function prepare(byCaller: boolean) {
      const index = byCaller ? 'action_call_caller_time' : 'action_call_time';
      const source = ranged ? "INDEXED BY " + index + " WHERE json_extract(body,'$.at') BETWEEN ? AND ? AND " : 'WHERE ';
      const filter = byCaller ? 'kind = ? AND caller = ? AND ' : '';
      return database.prepare('SELECT seq, kind, caller, body FROM action_call '
        + source + filter + where + ' LIMIT ?');
    }
    return { history: prepare(false), byCaller: prepare(true) };
  }
  const older = preparePage('older');
  const newer = preparePage('newer');
  const olderInRange = preparePage('older', true);
  const newerInRange = preparePage('newer', true);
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
    function fetchPage(statements: typeof older, ...time: number[]) {
      const rows = query.participant
        ? statements.byCaller.all(...time, query.participant.kind === 'agent' ? 0 : 1, query.participant.caller, cursor, limit + 1)
        : statements.history.all(...time, cursor, limit + 1);
      return rows.map(row => ({
        ...JSON.parse(String(row['body'])) as ExecutorCall,
        seq: Number(row['seq']), kind: row['kind'] === 0 ? 'agent' as const : 'strategy' as const,
        caller: String(row['caller']),
      }));
    }
    // Usually the entire adjacent page is inside the window. Seek by sequence
    // first to avoid sorting an entire busy window on every page turn.
    let calls = fetchPage(ascending ? newer : older);
    if (query.since !== undefined) {
      const since = query.since, until = query.until ?? Number.MAX_SAFE_INTEGER;
      if (calls.some(call => call.at < since || call.at > until)) {
        // Calls complete out of order, so crossing a boundary cannot stop the search.
        calls = fetchPage(ascending ? newerInRange : olderInRange, since, until);
      }
    }
    const more = calls.length > limit;
    if (more) calls.pop();
    if (ascending) calls.reverse();
    return {
      calls,
      ...(calls.length && (ascending || more) ? { nextBeforeSeq: calls.at(-1)!.seq } : {}),
      ...(calls.length && (ascending ? more : query.beforeSeq !== undefined) ? { nextAfterSeq: calls[0]!.seq } : {}),
    };
  }

  const statistics = createCallStatistics(database, flush);
  return { append, page, flush, statistics };
}
