import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ExecutorApiError, type ExecutorApiKey, type IssuedExecutorApiKey } from 'dsh-invest-executor-api';

function digest(apiKey: string) {
  return createHash('sha256').update(apiKey).digest('hex');
}

// Authentication precedes workspace selection, including on a WebSocket upgrade.
export function createExecutorKeyStore(file: string) {
  const deliveries = new Map<string, () => void>();
  let database: DatabaseSync | undefined;
  function open() {
    if (database) return database;
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    try {
      db.exec(`PRAGMA busy_timeout = 3000;
        CREATE TABLE IF NOT EXISTS executor_api_keys (
          keyId TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE,
          workspace TEXT NOT NULL, executorSessionId TEXT NOT NULL,
          name TEXT NOT NULL, suffix TEXT NOT NULL, createdAt INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS session_keys
          ON executor_api_keys(workspace, executorSessionId, createdAt);`);
      database = db;
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  return {
    create(workspace: string, executorSessionId: string, name: string): IssuedExecutorApiKey {
      if (!/^[a-zA-Z0-9_-]{1,160}$/.test(executorSessionId) || typeof name !== 'string'
        || !name.trim() || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) {
        throw new ExecutorApiError('bad-body', 'invalid session or API key name');
      }
      const apiKey = 'dsh_es_' + randomBytes(32).toString('base64url');
      const key = { keyId: randomUUID(), name: name.trim(), suffix: apiKey.slice(-4), createdAt: Date.now() };
      open().prepare(`INSERT INTO executor_api_keys
        (keyId, digest, workspace, executorSessionId, name, suffix, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(key.keyId, digest(apiKey), workspace, executorSessionId, key.name, key.suffix, key.createdAt);
      return { ...key, apiKey };
    },
    list(workspace: string, executorSessionId: string): ExecutorApiKey[] {
      return open().prepare(`SELECT keyId, name, suffix, createdAt FROM executor_api_keys
        WHERE workspace = ? AND executorSessionId = ? ORDER BY createdAt DESC, rowid DESC`)
        .all(workspace, executorSessionId) as unknown as ExecutorApiKey[];
    },
    delete(workspace: string, executorSessionId: string, keyId: string) {
      const deleted = open().prepare('DELETE FROM executor_api_keys WHERE workspace = ? AND executorSessionId = ? AND keyId = ?')
        .run(workspace, executorSessionId, keyId).changes === 1;
      if (deleted) deliveries.get(keyId)?.();
      return deleted;
    },
    resolve(apiKey: string) {
      if (!/^dsh_es_[A-Za-z0-9_-]{43}$/.test(apiKey)) return;
      const row = open().prepare('SELECT workspace, executorSessionId FROM executor_api_keys WHERE digest = ?')
        .get(digest(apiKey));
      if (row && typeof row.workspace === 'string' && typeof row.executorSessionId === 'string') {
        return { workspace: row.workspace, executorSessionId: row.executorSessionId };
      }
    },
    // Avoid putting a bearer credential into persistent Agent conversations.
    deliver({ apiKey, ...metadata }: IssuedExecutorApiKey) {
      const directory = mkdtempSync(join(tmpdir(), 'dsh-key-'));
      const deliveryPath = join(directory, 'secret');
      const lifetime = 300_000;
      const cleanup = () => {
        clearTimeout(timer);
        deliveries.delete(metadata.keyId);
        try { unlinkSync(deliveryPath); } catch { /* already consumed */ }
        try { rmdirSync(directory); } catch { /* never delete other files */ }
      };
      const timer = setTimeout(cleanup, lifetime);
      timer.unref();
      try {
        writeFileSync(deliveryPath, apiKey, { mode: 0o600, flag: 'wx' });
        deliveries.set(metadata.keyId, cleanup);
        return { ...metadata, deliveryPath, deliveryExpiresAt: Date.now() + lifetime };
      } catch (error) {
        cleanup();
        throw error;
      }
    },
    close() {
      for (const cleanup of deliveries.values()) cleanup();
      database?.close();
      database = undefined;
    },
  };
}

export type ExecutorKeyStore = ReturnType<typeof createExecutorKeyStore>;
