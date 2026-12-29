import type { DatabaseSync } from 'node:sqlite';
import type { ExecutorCall, ExecutorCallQuery } from 'dsh-invest-executor-session-persistence';

const BATCH = 1024;

// Repeated calls usually differ in time and duration, not searchable fields.
// Store only one literal search string per distinct pattern. The separator
// prevents matches spanning two fields, including adjacent argument keys.
function searchTerms(caller: string, call: ExecutorCall): string {
  return [caller, call.action, ...call.argKeys, call.code ?? '',
    call.operation ? JSON.stringify({ name: call.operation }) : '',
  ].join('\0').toLowerCase();
}

export function createCallSearch(db: DatabaseSync) {
  const tail = db.prepare('SELECT coalesce(max(seq),0) AS seq FROM action_call');
  const progress = db.prepare("SELECT value FROM meta WHERE key = 'action_call_search'");
  const save = db.prepare("INSERT OR REPLACE INTO meta(key,value) VALUES ('action_call_search',?)");
  const source = db.prepare('SELECT seq,kind,caller,body FROM action_call WHERE seq > ? AND seq <= ? ORDER BY seq');
  const pattern = db.prepare(`INSERT INTO action_call_pattern(kind,caller,action,outcome,terms,n)
    VALUES (?,?,?,?,?,?) ON CONFLICT DO UPDATE SET n=n+excluded.n RETURNING pattern`);
  const hits = db.prepare(`INSERT INTO action_call_hit(pattern,seq,at)
    SELECT ?, json_extract(value,'$[0]'), json_extract(value,'$[1]') FROM json_each(?)`);
  const through = () => Number(progress.get()?.['value'] ?? 0);

  // Lazily include pre-existing rows. Never change the write cost of sessions
  // with no searches, or hold a transaction open across event loop turns.
  function advance(target: number): boolean {
    if (through() >= target) return true;
    db.exec('BEGIN IMMEDIATE');
    try {
      const start = through();
      const end = Math.min(start + BATCH, target);
      if (end > start) {
        const groups = new Map<string, {
          fields: [number, string, string, string, string];
          hits: [number, number][];
        }>();
        for (const row of source.iterate(start, end)) {
          const caller = String(row['caller']);
          const call = JSON.parse(String(row['body'])) as ExecutorCall;
          const fields: [number, string, string, string, string] = [
            Number(row['kind']), caller, call.action, call.outcome, searchTerms(caller, call),
          ];
          const key = JSON.stringify(fields);
          let group = groups.get(key);
          if (!group) {
            group = { fields, hits: [] };
            groups.set(key, group);
          }
          group.hits.push([Number(row['seq']), call.at]);
        }
        for (const group of groups.values()) {
          const key = pattern.get(...group.fields, group.hits.length)!;
          hits.run(Number(key['pattern']), JSON.stringify(group.hits));
        }
        save.run(String(end));
      }
      db.exec('COMMIT');
      return end >= target;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function read(query: ExecutorCallQuery, cursor: number, limit: number, target = Number(tail.get()?.['seq'])) {
    if (!advance(target)) return target;
    const conditions: string[] = [];
    const args: (string | number)[] = [];
    if (query.participant) {
      conditions.push('kind = ? AND caller = ?');
      args.push(query.participant.kind === 'agent' ? 0 : 1, query.participant.caller);
    }
    if (query.action) {
      conditions.push('action = ?');
      args.push(query.action);
    }
    if (query.search?.trim()) {
      conditions.push('instr(terms, ?) > 0');
      args.push(query.search.trim().toLowerCase());
    }
    const matches = conditions.length ? conditions.join(' AND ') : '1';
    const time = query.since === undefined ? [] : [query.since, query.until ?? Number.MAX_SAFE_INTEGER];
    const count = time.length
      ? '(SELECT count(*) FROM action_call_hit h WHERE h.pattern=p.pattern AND h.at BETWEEN ? AND ?)'
      : 'p.n';
    const counts = { total: 0, ok: 0, rejected: 0, failed: 0 };
    const totals = db.prepare(`SELECT outcome,sum(${count}) AS n FROM action_call_pattern p WHERE ${matches} GROUP BY outcome`);
    for (const row of totals.iterate(...time, ...args)) {
      counts[row['outcome'] as ExecutorCall['outcome']] = Number(row['n']);
      counts.total += Number(row['n']);
    }

    if (!counts[query.outcome ?? 'total']) return { counts, rows: [] };
    const ascending = query.afterSeq !== undefined;
    const order = ascending ? 'ASC' : 'DESC';
    // The time index serves the counts above. Unary + keeps SQLite on the
    // (pattern, seq) primary key here, allowing the ordered LIMIT to stop early
    // instead of sorting every hit in a busy window.
    const result = db.prepare(`SELECT c.seq,c.kind,c.caller,c.body FROM (
      SELECT seq FROM action_call_hit WHERE pattern IN (
        SELECT pattern FROM action_call_pattern WHERE ${matches}${query.outcome ? ' AND outcome = ?' : ''}
      ) ${time.length ? 'AND +at BETWEEN ? AND ?' : ''}
      AND seq ${ascending ? '>' : '<'} ? ORDER BY seq ${order} LIMIT ?
    ) page JOIN action_call c ON c.seq = page.seq ORDER BY page.seq ${order}`);
    const rows = result.all(...args, ...(query.outcome ? [query.outcome] : []), ...time, cursor, limit + 1);
    return { rows, counts };
  }
  return read;
}
