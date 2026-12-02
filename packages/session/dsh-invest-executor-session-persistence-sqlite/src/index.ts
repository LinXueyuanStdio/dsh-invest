/**
 * executor session 的 SQLite 后端。
 *
 * 一个事件一行，`(session_id, seq)` 是主键；header、生命周期状态与 last_seq 在
 * `session` 表，投影检查点在 `checkpoint` 表。列表与打开会话都只读标量，不重放日志。
 *
 * 单写者沿用 JSONL 后端的同一把目录锁（`<root>/<encoded id>/session.lock`）：
 * 两种后端指向同一批会话目录，锁文件必须同名，迁移期间才不会出现两个写者。
 *
 * @module dsh-invest-executor-session-persistence-sqlite
 */

import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import {
  executorSessionStateOf,
  parseExecutorEvent,
  parseExecutorSessionHeader,
  type ExecutorEvent,
  type ExecutorSessionHeader,
  type ExecutorSessionState,
} from 'dsh-invest-executor-session-format';
import {
  PersistenceError,
  type ExecutorSessionCheckpoint,
  type ExecutorSessionPersistence,
  type ExecutorSessionReadOptions,
  type ExecutorSessionStat,
  type ExecutorSessionSummary,
  type ExecutorSessionWriter,
} from 'dsh-invest-executor-session-persistence';
import {
  acquireSessionLock,
  sessionDirectory,
  sessionFile,
  type SessionLock,
} from 'dsh-invest-executor-session-persistence-jsonl';

/** 表结构版本；比本代码新时拒绝打开。 */
export const EXECUTOR_SESSION_SCHEMA_VERSION = 2;

export interface SqliteExecutorSessionPersistenceOptions {
  /** 会话根目录（与 JSONL 后端同一个根）。 */
  readonly root: string;
  /** 库文件；缺省 `<root>/sessions.sqlite`。 */
  readonly file?: string;
  /** 诊断出口；导入坏文件时用它，不阻断其余会话。 */
  readonly onWarning?: (message: string) => void;
  /** 第一次打开时把同目录的 JSONL 会话导入；缺省 true。 */
  readonly importJsonl?: boolean;
}

interface SessionRow {
  readonly session_id: string;
  readonly header: string;
  readonly purpose: string | null;
  readonly strategy_id: string | null;
  readonly created_at: number;
  readonly last_seq: number;
  readonly state: string;
  readonly title: string | null;
  readonly agents: string;
  readonly updated_at: number | null;
}

interface Statements {
  readonly insertSession: StatementSync;
  readonly selectSession: StatementSync;
  readonly updateSession: StatementSync;
  readonly insertEvent: StatementSync;
  readonly selectRange: StatementSync;
  readonly selectSummaries: StatementSync;
  readonly upsertCheckpoint: StatementSync;
  readonly selectCheckpoint: StatementSync;
  readonly selectCheckpointAt: StatementSync;
  readonly pruneAnchors: StatementSync;
  readonly meta: StatementSync;
  readonly setMeta: StatementSync;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS session(
  session_id TEXT PRIMARY KEY,
  header TEXT NOT NULL,
  purpose TEXT,
  strategy_id TEXT,
  created_at INTEGER NOT NULL,
  last_seq INTEGER NOT NULL,
  state TEXT NOT NULL,
  title TEXT,
  agents TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER
);
CREATE TABLE IF NOT EXISTS event(
  session_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  at INTEGER NOT NULL,
  type TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY(session_id, seq)
);
CREATE INDEX IF NOT EXISTS event_type ON event(session_id, type, seq);
CREATE TABLE IF NOT EXISTS checkpoint(
  session_id TEXT NOT NULL,
  as_of_seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  state_version INTEGER NOT NULL,
  header_digest TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  chat_baseline TEXT,
  PRIMARY KEY(session_id, as_of_seq)
);
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

function io(detail: string, cause?: unknown): PersistenceError {
  return new PersistenceError('io', detail, cause === undefined ? undefined : { cause });
}

function asPersistence(error: unknown): PersistenceError {
  if (error instanceof PersistenceError) return error;
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('UNIQUE constraint failed')) return new PersistenceError('duplicate', message);
  return io(message, error);
}

function stateOf(events: readonly ExecutorEvent[], initial: ExecutorSessionState = 'created'): ExecutorSessionState {
  let state = initial;
  for (const event of events) state = executorSessionStateOf(event.type) ?? state;
  return state;
}

interface Meta {
  state: ExecutorSessionState;
  title?: string;
  agents: string[];
  updatedAt?: number;
}

function metaOf(events: readonly ExecutorEvent[], initial: ExecutorSessionState, initialAgents: readonly string[]): Meta {
  let state = initial;
  let title: string | undefined;
  let updatedAt: number | undefined;
  const agents = [...initialAgents];
  for (const event of events) {
    state = executorSessionStateOf(event.type) ?? state;
    updatedAt = event.at;
    const data = event.data;
    if (event.type === 'title/title' && data !== null && typeof data === 'object' && !Array.isArray(data)) {
      const value = (data as Record<string, unknown>)['title'];
      if (typeof value === 'string' && value !== '') title = value;
      continue;
    }
    if (event.type !== 'link/agent-opened' && event.type !== 'link/agent-closed') continue;
    if (data === null || typeof data !== 'object' || Array.isArray(data)) continue;
    const agent = (data as Record<string, unknown>)['agentSessionId'];
    if (typeof agent !== 'string' || agent === '') continue;
    const index = agents.indexOf(agent);
    if (event.type === 'link/agent-opened') {
      if (index < 0) agents.push(agent);
    } else if (index >= 0) {
      agents.splice(index, 1);
    }
  }
  return {
    state,
    agents,
    ...(updatedAt === undefined ? {} : { updatedAt }),
    ...(title === undefined ? {} : { title }),
  };
}

function rangeOptions(options: ExecutorSessionReadOptions): { from: number; to: number; limit: number } {
  return {
    from: options.fromSeq ?? 1,
    to: options.toSeq ?? Number.MAX_SAFE_INTEGER,
    limit: options.limit === undefined ? -1 : Math.max(0, options.limit),
  };
}

/** 造一个 SQLite 后端；库文件惰性打开。 */
export function createSqliteExecutorSessionPersistence(
  options: SqliteExecutorSessionPersistenceOptions,
): ExecutorSessionPersistence {
  const root = options.root;
  const file = options.file ?? join(root, 'sessions.sqlite');
  const warn = options.onWarning ?? ((): void => undefined);
  const importJsonl = options.importJsonl ?? true;

  let db: DatabaseSync | undefined;
  let ready: Promise<{ db: DatabaseSync; statements: Statements }> | undefined;
  let cached: { db: DatabaseSync; statements: Statements } | undefined;

  function prepare(database: DatabaseSync): Statements {
    const version = Number(
      (database.prepare('PRAGMA user_version').get() as { user_version?: unknown } | undefined)?.user_version ?? 0,
    );
    if (version > EXECUTOR_SESSION_SCHEMA_VERSION) {
      throw io(`session database schema ${String(version)} is newer than ${String(EXECUTOR_SESSION_SCHEMA_VERSION)}`);
    }
    if (version < 2) {
      // 检查点是缓存；旧表没有 (session_id, as_of_seq) 复合键，直接丢掉重建。
      database.exec('DROP TABLE IF EXISTS checkpoint');
    }
    database.exec(SCHEMA);
    database.exec(`PRAGMA user_version = ${String(EXECUTOR_SESSION_SCHEMA_VERSION)}`);
    return {
      insertSession: database.prepare(
        'INSERT INTO session(session_id, header, purpose, strategy_id, created_at, last_seq, state, title, agents, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ),
      selectSession: database.prepare('SELECT * FROM session WHERE session_id = ?'),
      updateSession: database.prepare('UPDATE session SET last_seq = ?, state = ?, title = ?, agents = ?, updated_at = ? WHERE session_id = ?'),
      insertEvent: database.prepare('INSERT INTO event(session_id, seq, at, type, body) VALUES (?, ?, ?, ?, ?)'),
      selectRange: database.prepare(
        'SELECT body FROM event WHERE session_id = ? AND seq >= ? AND seq <= ? ORDER BY seq LIMIT ?',
      ),
      selectSummaries: database.prepare(
        'SELECT session_id, created_at, last_seq, state, title, agents, updated_at FROM session ORDER BY created_at, session_id',
      ),
      upsertCheckpoint: database.prepare(
        `INSERT INTO checkpoint(session_id, as_of_seq, kind, state_version, header_digest, snapshot, chat_baseline)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id, as_of_seq) DO UPDATE SET
           kind = excluded.kind,
           state_version = excluded.state_version,
           header_digest = excluded.header_digest,
           snapshot = excluded.snapshot,
           chat_baseline = excluded.chat_baseline`,
      ),
      selectCheckpoint: database.prepare(
        'SELECT * FROM checkpoint WHERE session_id = ? ORDER BY as_of_seq DESC LIMIT 1',
      ),
      selectCheckpointAt: database.prepare(
        'SELECT * FROM checkpoint WHERE session_id = ? AND as_of_seq <= ? ORDER BY as_of_seq DESC LIMIT 1',
      ),
      pruneAnchors: database.prepare(
        `DELETE FROM checkpoint WHERE session_id = ? AND as_of_seq NOT IN
           (SELECT as_of_seq FROM checkpoint WHERE session_id = ? ORDER BY as_of_seq DESC LIMIT 32)`,
      ),
      meta: database.prepare('SELECT value FROM meta WHERE key = ?'),
      setMeta: database.prepare('INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING'),
    };
  }

  function insertLegacy(statements: Statements, database: DatabaseSync, header: ExecutorSessionHeader, events: readonly ExecutorEvent[]): void {
    const meta = metaOf(events, 'created', header.agents);
    database.exec('BEGIN IMMEDIATE');
    try {
      statements.insertSession.run(
        header.sessionId,
        JSON.stringify(header),
        header.purpose ?? null,
        header.strategy?.strategyId ?? null,
        header.createdAt,
        events.at(-1)?.seq ?? 0,
        meta.state,
        meta.title ?? null,
        JSON.stringify(meta.agents),
        meta.updatedAt ?? null,
      );
      for (const event of events) {
        statements.insertEvent.run(header.sessionId, event.seq, event.at, event.type, JSON.stringify(event));
      }
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw asPersistence(error);
    }
  }

  function importLegacy(statements: Statements, database: DatabaseSync): void {
    if (!importJsonl) return;
    if (statements.meta.get('legacy_jsonl_imported') !== undefined) return;
    let entries;
    try {
      entries = readdirSync(root, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const file = sessionFile(join(root, entry.name));
      let text: string;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        continue;
      }
      const lines = text.split('\n').filter((line) => line !== '');
      const headerLine = lines[0];
      if (headerLine === undefined) continue;
      let header: ExecutorSessionHeader;
      let events: ExecutorEvent[];
      try {
        header = parseExecutorSessionHeader(JSON.parse(headerLine) as unknown);
        events = lines.slice(1).map((line) => parseExecutorEvent(JSON.parse(line) as unknown));
      } catch (error) {
        warn(`skip unreadable JSONL session ${entry.name}: ${error instanceof Error ? error.message : String(error)}`);
        continue;
      }
      if (statements.selectSession.get(header.sessionId) !== undefined) continue;
      try {
        insertLegacy(statements, database, header, events);
      } catch (error) {
        warn(`skip conflicting JSONL session ${entry.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    statements.setMeta.run('legacy_jsonl_imported', String(Date.now()));
  }

  async function openDatabase(): Promise<{ db: DatabaseSync; statements: Statements }> {
    if (cached !== undefined) return cached;
    ready ??= (async () => {
      mkdirSync(root, { recursive: true });
      const opened = new DatabaseSync(file);
      try {
        opened.exec('PRAGMA journal_mode = WAL');
        opened.exec('PRAGMA synchronous = FULL');
        opened.exec('PRAGMA busy_timeout = 5000');
        const statements = prepare(opened);
        importLegacy(statements, opened);
        cached = { db: opened, statements };
        db = opened;
        return cached;
      } catch (error) {
        opened.close();
        throw asPersistence(error);
      }
    })();
    return ready;
  }

  function checkpointOf(value: unknown): ExecutorSessionCheckpoint | undefined {
    const row = value as
      | { session_id: string; as_of_seq: number; kind: string; state_version: number; header_digest: string; snapshot: string; chat_baseline: string | null }
      | undefined;
    if (row === undefined) return undefined;
    return {
      sessionId: row.session_id,
      asOfSeq: row.as_of_seq,
      kind: row.kind === 'anchor' ? 'anchor' : 'full',
      stateVersion: row.state_version,
      headerDigest: row.header_digest,
      snapshot: JSON.parse(row.snapshot) as unknown,
      ...(row.chat_baseline === null ? {} : { chatBaseline: JSON.parse(row.chat_baseline) as unknown }),
    } satisfies ExecutorSessionCheckpoint;
  }

  function rowOf(statements: Statements, sessionId: string): SessionRow {
    const row = statements.selectSession.get(sessionId) as SessionRow | undefined;
    if (row === undefined) throw new PersistenceError('not-found', sessionId);
    return row;
  }

  function makeWriter(
    statements: Statements,
    database: DatabaseSync,
    header: ExecutorSessionHeader,
    lock: SessionLock,
    lastSeq: number,
    state: ExecutorSessionState,
  ): ExecutorSessionWriter {
    let closed = false;
    let tail = lastSeq;
    let lifecycle = state;
    let agents = [...header.agents];
    {
      const row = statements.selectSession.get(header.sessionId) as SessionRow | undefined;
      if (row !== undefined) agents = JSON.parse(row.agents) as string[];
    }
    return {
      sessionId: header.sessionId,
      header,
      async append(events) {
        if (closed) throw new PersistenceError('closed', header.sessionId);
        if (events.length === 0) return;
        for (let index = 0; index < events.length; index += 1) {
          if (events[index]!.seq !== tail + index + 1) {
            throw new PersistenceError('duplicate', `expected seq ${String(tail + index + 1)} at index ${String(index)}`);
          }
        }
        database.exec('BEGIN IMMEDIATE');
        try {
          for (const event of events) {
            statements.insertEvent.run(header.sessionId, event.seq, event.at, event.type, JSON.stringify(event));
          }
          const meta = metaOf(events, lifecycle, agents);
          statements.updateSession.run(
            events.at(-1)!.seq,
            meta.state,
            meta.title ?? null,
            JSON.stringify(meta.agents),
            meta.updatedAt ?? null,
            header.sessionId,
          );
          database.exec('COMMIT');
          tail = events.at(-1)!.seq;
          lifecycle = meta.state;
          agents = meta.agents;
        } catch (error) {
          database.exec('ROLLBACK');
          throw asPersistence(error);
        }
      },
      async flush() {
        if (closed) throw new PersistenceError('closed', header.sessionId);
      },
      async close() {
        if (closed) return;
        closed = true;
        await lock.release().catch((error: unknown) => {
          throw io('cannot release session lock', error);
        });
      },
    };
  }

  return {
    async create(header) {
      const { db: database, statements } = await openDatabase();
      if (statements.selectSession.get(header.sessionId) !== undefined) {
        throw new PersistenceError('duplicate', header.sessionId);
      }
      const directory = sessionDirectory(root, header.sessionId);
      const lock = await acquireSessionLock(directory);
      try {
        statements.insertSession.run(
          header.sessionId,
          JSON.stringify(header),
          header.purpose ?? null,
          header.strategy?.strategyId ?? null,
          header.createdAt,
          0,
          'created',
          null,
          JSON.stringify(header.agents),
          null,
        );
      } catch (error) {
        await lock.release().catch(() => undefined);
        throw asPersistence(error);
      }
      return makeWriter(statements, database, header, lock, 0, 'created');
    },
    async open(sessionId) {
      const { db: database, statements } = await openDatabase();
      const row = rowOf(statements, sessionId);
      const header = parseExecutorSessionHeader(JSON.parse(row.header) as unknown);
      const lock = await acquireSessionLock(sessionDirectory(root, sessionId));
      return makeWriter(statements, database, header, lock, row.last_seq, row.state as ExecutorSessionState);
    },
    async list(): Promise<readonly ExecutorSessionSummary[]> {
      const { statements } = await openDatabase();
      const rows = statements.selectSummaries.all() as Array<{
        session_id: string; created_at: number; last_seq: number; state: string;
        title: string | null; agents: string; updated_at: number | null;
      }>;
      return rows.map((row) => ({
        sessionId: row.session_id,
        createdAt: row.created_at,
        lastSeq: row.last_seq,
        state: row.state as ExecutorSessionState,
        agents: JSON.parse(row.agents) as string[],
        ...(row.updated_at === null ? {} : { updatedAt: row.updated_at }),
        ...(row.title === null ? {} : { title: row.title }),
      }));
    },
    async read(sessionId, readOptions = {}) {
      const { statements } = await openDatabase();
      rowOf(statements, sessionId);
      const { from, to, limit } = rangeOptions(readOptions);
      if (limit === 0) return [];
      const rows = statements.selectRange.all(sessionId, from, to, limit) as Array<{ body: string }>;
      return rows.map((row) => structuredClone(parseExecutorEvent(JSON.parse(row.body) as unknown)));
    },
    async readHeader(sessionId) {
      const { statements } = await openDatabase();
      const row = statements.selectSession.get(sessionId) as SessionRow | undefined;
      return row === undefined ? undefined : parseExecutorSessionHeader(JSON.parse(row.header) as unknown);
    },
    async stat(sessionId): Promise<ExecutorSessionStat> {
      const { statements } = await openDatabase();
      const row = rowOf(statements, sessionId);
      return {
        lastSeq: row.last_seq,
        state: row.state as ExecutorSessionState,
        agents: JSON.parse(row.agents) as string[],
        ...(row.updated_at === null ? {} : { updatedAt: row.updated_at }),
        ...(row.title === null ? {} : { title: row.title }),
      };
    },
    async readCheckpoint(sessionId) {
      const { statements } = await openDatabase();
      return checkpointOf(statements.selectCheckpoint.get(sessionId));
    },
    async readCheckpointAt(sessionId, asOfSeq) {
      const { statements } = await openDatabase();
      return checkpointOf(statements.selectCheckpointAt.get(sessionId, asOfSeq));
    },
    async writeCheckpoint(checkpoint) {
      const { statements } = await openDatabase();
      statements.upsertCheckpoint.run(
        checkpoint.sessionId,
        checkpoint.asOfSeq,
        checkpoint.kind,
        checkpoint.stateVersion,
        checkpoint.headerDigest,
        JSON.stringify(checkpoint.snapshot),
        checkpoint.chatBaseline === undefined ? null : JSON.stringify(checkpoint.chatBaseline),
      );
      statements.pruneAnchors.run(checkpoint.sessionId, checkpoint.sessionId);
    },
  };
}
