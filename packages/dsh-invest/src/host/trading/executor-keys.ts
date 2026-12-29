import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { ExecutorApiError, type ExecutorApiKey, type IssuedExecutorApiKey } from 'dsh-invest-executor-api';
import type { createSqliteExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence-sqlite';

type Persistence = ReturnType<typeof createSqliteExecutorSessionPersistence>;
interface Scope { workspace: string; executorSessionId: string }
interface KeyOptions {
  persistenceFor(workspace: string, executorSessionId: string): Promise<Persistence>;
  discover(): AsyncIterable<Scope & { persistence: Persistence }>;
  legacyFile?: string;
  origin?(): string | undefined;
}

function digest(apiKey: string) {
  return createHash('sha256').update(apiKey).digest('hex');
}

// Only open an existing legacy file. Remove each row after its session has committed it.
// A crash between commits is safe: a repeated migration recognizes the same digest.
function migrate(file: string, keys: Persistence['keys'], workspace: string, executorSessionId: string) {
  const legacy = new DatabaseSync(file);
  try {
    legacy.exec('BEGIN IMMEDIATE');
    const rows = legacy.prepare(`SELECT keyId, name, suffix, createdAt, digest FROM executor_api_keys
      WHERE workspace = ? AND executorSessionId = ?`).all(workspace, executorSessionId);
    for (const row of rows) {
      const keyDigest = String(row['digest']);
      if (!keys.has(workspace, executorSessionId, keyDigest)) {
        keys.insert(workspace, executorSessionId, {
          keyId: String(row['keyId']), name: String(row['name']), suffix: String(row['suffix']),
          createdAt: Number(row['createdAt']), digest: keyDigest,
        });
      }
      legacy.prepare('DELETE FROM executor_api_keys WHERE digest = ?').run(keyDigest);
    }
    legacy.exec('COMMIT');
  } finally {
    legacy.close();
  }
}

export function createExecutorKeyStore(options: KeyOptions) {
  // WS authentication precedes workspace selection. Keep only routing hints in memory.
  // A successful lookup must still pass the owning session's SQLite check on every call.
  const routes = new Map<string, Scope>();
  const migrated = new Set<string>();
  let discovery: Promise<void> | undefined;
  function prepare(persistence: Persistence, workspace: string, executorSessionId: string) {
    const scope = JSON.stringify([workspace, executorSessionId]);
    if (options.legacyFile && !migrated.has(scope)) {
      if (existsSync(options.legacyFile)) migrate(options.legacyFile, persistence.keys, workspace, executorSessionId);
      migrated.add(scope);
    }
    return persistence.keys;
  }
  async function discover() {
    for await (const { workspace, executorSessionId, persistence } of options.discover()) {
      const keys = prepare(persistence, workspace, executorSessionId);
      for (const keyDigest of keys.digests(workspace, executorSessionId)) {
        routes.set(keyDigest, { workspace, executorSessionId });
      }
    }
  }
  async function keysFor(workspace: string, executorSessionId: string) {
    return prepare(await options.persistenceFor(workspace, executorSessionId), workspace, executorSessionId);
  }

  return {
    async create(workspace: string, executorSessionId: string, name: string): Promise<IssuedExecutorApiKey> {
      if (!/^[a-zA-Z0-9_-]{1,160}$/.test(executorSessionId) || typeof name !== 'string'
        || !name.trim() || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) {
        throw new ExecutorApiError('bad-body', 'invalid session or API key name');
      }
      // The client can locate the session without a second configuration file.
      // Authenticate the entire token by digest. Never trust a caller-supplied route for authorization.
      const origin = options.origin?.();
      const route = origin ? Buffer.from(JSON.stringify([new URL(origin).origin, executorSessionId])).toString('base64url') + '.' : '';
      if (route.length > 462) throw new ExecutorApiError('bad-body', 'executor endpoint too long');
      const apiKey = 'dsh_es_' + route + randomBytes(32).toString('base64url');
      const key = { keyId: randomUUID(), name: name.trim(), suffix: apiKey.slice(-4), createdAt: Date.now() };
      const keyDigest = digest(apiKey);
      (await keysFor(workspace, executorSessionId)).insert(workspace, executorSessionId, { ...key, digest: keyDigest });
      routes.set(keyDigest, { workspace, executorSessionId });
      return { ...key, apiKey };
    },
    async list(workspace: string, executorSessionId: string): Promise<ExecutorApiKey[]> {
      return (await keysFor(workspace, executorSessionId)).list(workspace, executorSessionId);
    },
    async delete(workspace: string, executorSessionId: string, keyId: string) {
      const removed = (await keysFor(workspace, executorSessionId)).delete(workspace, executorSessionId, keyId);
      if (removed === undefined) return false;
      routes.delete(removed);
      return true;
    },
    async resolve(apiKey: string) {
      if (!/^dsh_es_(?:[A-Za-z0-9_-]{1,461}\.)?[A-Za-z0-9_-]{43}$/.test(apiKey)) return;
      const keyDigest = digest(apiKey);
      if (!routes.has(keyDigest)) {
        discovery ??= discover().catch(error => { discovery = undefined; throw error; });
        await discovery;
      }
      const match = routes.get(keyDigest);
      if (!match) return;
      const { workspace, executorSessionId } = match;
      const persistence = await options.persistenceFor(workspace, executorSessionId);
      if (persistence.keys.has(workspace, executorSessionId, keyDigest)) return match;
      routes.delete(keyDigest);
    },
  };
}

export type ExecutorKeyStore = ReturnType<typeof createExecutorKeyStore>;
