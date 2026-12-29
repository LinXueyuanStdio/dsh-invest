import type { DatabaseSync } from 'node:sqlite';

export interface SessionKeyRecord {
  keyId: string;
  name: string;
  suffix: string;
  createdAt: number;
  digest: string;
}

export const KEY_SCHEMA = `CREATE TABLE IF NOT EXISTS executor_api_keys (
  keyId TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE,
  workspace TEXT NOT NULL, executorSessionId TEXT NOT NULL REFERENCES session(session_id),
  name TEXT NOT NULL, suffix TEXT NOT NULL, createdAt INTEGER NOT NULL
);`;

/** Resolve the connection on each operation. The persistence LRU may close idle sessions. */
export function sessionKeys(database: (executorSessionId: string) => DatabaseSync | undefined) {
  return {
    insert(workspace: string, executorSessionId: string, key: SessionKeyRecord) {
      const db = database(executorSessionId);
      if (!db) throw new Error('unknown executor session');
      db.prepare(`INSERT INTO executor_api_keys
        (keyId, digest, workspace, executorSessionId, name, suffix, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(key.keyId, key.digest, workspace, executorSessionId, key.name, key.suffix, key.createdAt);
    },
    list(workspace: string, executorSessionId: string) {
      return (database(executorSessionId)?.prepare(`SELECT keyId, name, suffix, createdAt FROM executor_api_keys
        WHERE workspace = ? AND executorSessionId = ? ORDER BY createdAt DESC, rowid DESC`)
        .all(workspace, executorSessionId) ?? []) as unknown as Omit<SessionKeyRecord, 'digest'>[];
    },
    digests(workspace: string, executorSessionId: string) {
      return database(executorSessionId)?.prepare(`SELECT digest FROM executor_api_keys
        WHERE workspace = ? AND executorSessionId = ?`).all(workspace, executorSessionId)
        .map(row => String(row['digest'])) ?? [];
    },
    has(workspace: string, executorSessionId: string, digest: string) {
      return !!database(executorSessionId)?.prepare(`SELECT 1 FROM executor_api_keys
        WHERE workspace = ? AND executorSessionId = ? AND digest = ?`).get(workspace, executorSessionId, digest);
    },
    delete(workspace: string, executorSessionId: string, keyId: string) {
      const row = database(executorSessionId)?.prepare(`DELETE FROM executor_api_keys
        WHERE workspace = ? AND executorSessionId = ? AND keyId = ? RETURNING digest`).get(workspace, executorSessionId, keyId);
      return typeof row?.['digest'] === 'string' ? row['digest'] : undefined;
    },
  };
}
