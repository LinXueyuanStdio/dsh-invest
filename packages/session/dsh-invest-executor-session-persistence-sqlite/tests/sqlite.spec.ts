import { access, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, test } from 'vitest';
import { sampleHeader, describeExecutorSessionPersistenceContract } from 'dsh-invest-executor-session-persistence/testing';
import { createSqliteExecutorSessionPersistence as openPersistence } from '../src/index.ts';

const stores: ReturnType<typeof openPersistence>[] = [];
function createSqliteExecutorSessionPersistence(options: Parameters<typeof openPersistence>[0]) {
  const store = openPersistence(options);
  stores.push(store);
  return store;
}

const roots: string[] = [];

async function root(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-executor-sqlite-'));
  roots.push(directory);
  return directory;
}

async function sessionDatabase(directory: string, sessionId: string): Promise<string> {
  const file = join(directory, sessionId, 'session.sqlite');
  expect((await stat(file)).isFile()).toBe(true);
  return file;
}

function inspect(file: string, work: (database: DatabaseSync) => void): void {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    work(database);
  } finally {
    database.close();
  }
}

afterEach(async () => {
  for (const store of stores.splice(0)) store.closeIdle();
  await Promise.all(roots.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describeExecutorSessionPersistenceContract({
  label: 'sqlite',
  async setup() {
    const directory = await root();
    return {
      persistence: createSqliteExecutorSessionPersistence({ root: directory }),
      dispose: async () => undefined,
    };
  },
});

describe('sqlite executor session storage', () => {
  test('writes one database inside each session directory', async () => {
    const directory = await root();
    const persistence = createSqliteExecutorSessionPersistence({ root: directory });
    const writer = await persistence.create(sampleHeader('exs_one'));
    await writer.append([
      { v: 2, seq: 1, at: 10, type: 'session/created', data: { by: 'human' } },
      { v: 2, seq: 2, at: 11, type: 'session/started', data: { by: 'human' } },
    ]);
    const file = await sessionDatabase(directory, 'exs_one');
    await expect(access(join(directory, 'sessions.sqlite'))).rejects.toThrow();
    await writer.close();

    // 重复检测在拿锁之后；失败必须把锁还回去，下一次 open 才走得通。
    await expect(persistence.create(sampleHeader('exs_one'))).rejects.toMatchObject({ code: 'duplicate' });
    const reopened = await persistence.open('exs_one');
    await reopened.append([{ v: 2, seq: 3, at: 12, type: 'session/started', data: { by: 'human' } }]);
    await reopened.close();

    inspect(file, (database) => {
      expect(database.prepare('SELECT session_id, last_seq, state FROM session').all()).toEqual([
        { session_id: 'exs_one', last_seq: 3, state: 'running' },
      ]);
      expect(database.prepare('SELECT COUNT(*) AS events FROM event').get()).toEqual({ events: 3 });
    });
    expect((await persistence.read('exs_one')).map((event) => event.seq)).toEqual([1, 2, 3]);
    expect(await persistence.stat('exs_one')).toMatchObject({ lastSeq: 3, state: 'running' });
  });

  test('keeps two sessions in physically separate databases and lists both', async () => {
    const directory = await root();
    const persistence = createSqliteExecutorSessionPersistence({ root: directory });
    const first = await persistence.create(sampleHeader('exs_a', 1_000));
    await first.append([{ v: 2, seq: 1, at: 1_001, type: 'session/started', data: {} }]);
    await first.close();
    const second = await persistence.create(sampleHeader('exs_b', 2_000));
    await second.append([{ v: 2, seq: 1, at: 2_001, type: 'session/started', data: {} }]);
    await second.close();

    const firstFile = await sessionDatabase(directory, 'exs_a');
    const secondFile = await sessionDatabase(directory, 'exs_b');
    expect(firstFile).not.toBe(secondFile);
    inspect(firstFile, (database) => {
      expect(database.prepare('SELECT session_id FROM session').all()).toEqual([{ session_id: 'exs_a' }]);
    });
    inspect(secondFile, (database) => {
      expect(database.prepare('SELECT session_id FROM session').all()).toEqual([{ session_id: 'exs_b' }]);
    });

    const summaries = await persistence.list();
    expect(summaries.map((summary) => summary.sessionId)).toEqual(['exs_a', 'exs_b']);
    expect(summaries.map((summary) => summary.lastSeq)).toEqual([1, 1]);
  });

  test('treats the root itself as the session directory when its name is the id', async () => {
    const directory = await root();
    const liveRoot = join(directory, 'live');
    await mkdir(liveRoot, { recursive: true });
    const persistence = createSqliteExecutorSessionPersistence({ root: liveRoot });
    const writer = await persistence.create(sampleHeader('live'));
    await writer.append([{ v: 2, seq: 1, at: 1, type: 'session/started', data: {} }]);
    await writer.close();

    await expect(access(join(liveRoot, 'session.sqlite'))).resolves.toBeUndefined();
    const summaries = await persistence.list();
    expect(summaries.map((summary) => summary.sessionId)).toEqual(['live']);
    expect((await persistence.read('live')).map((event) => event.seq)).toEqual([1]);
  });

  test('imports an existing JSONL session once', async () => {
    const directory = await root();
    const header = sampleHeader('exs_legacy');
    await mkdir(join(directory, 'exs_legacy'), { recursive: true });
    const events = [
      { v: 2, seq: 1, at: 10, type: 'session/created', data: { by: 'human' } },
      { v: 2, seq: 2, at: 11, type: 'session/started', data: { by: 'human' } },
    ];
    await writeFile(
      join(directory, 'exs_legacy', 'session.jsonl'),
      `${JSON.stringify(header)}\n${events.map((event) => JSON.stringify(event)).join('\n')}\n`,
      'utf8',
    );
    const persistence = createSqliteExecutorSessionPersistence({ root: directory });
    const summaries = await persistence.list();
    expect(summaries.map((summary) => summary.sessionId)).toEqual(['exs_legacy']);
    expect(summaries[0]?.state).toBe('running');
    expect((await persistence.read('exs_legacy')).map((event) => event.seq)).toEqual([1, 2]);
    await sessionDatabase(directory, 'exs_legacy');
    await expect(access(join(directory, 'exs_legacy', 'session.jsonl'))).resolves.toBeUndefined();

    const second = createSqliteExecutorSessionPersistence({ root: directory });
    expect((await second.list()).map((summary) => summary.sessionId)).toEqual(['exs_legacy']);
  });

  test('migrates a legacy shared sessions.sqlite exactly once and leaves it in place', async () => {
    const directory = await root();
    const legacyFile = join(directory, 'sessions.sqlite');
    const legacy = new DatabaseSync(legacyFile);
    legacy.exec(`
      CREATE TABLE session(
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
      CREATE TABLE event(
        session_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        at INTEGER NOT NULL,
        type TEXT NOT NULL,
        body TEXT NOT NULL,
        PRIMARY KEY(session_id, seq)
      );
      CREATE TABLE checkpoint(
        session_id TEXT NOT NULL,
        as_of_seq INTEGER NOT NULL,
        kind TEXT NOT NULL,
        state_version INTEGER NOT NULL,
        header_digest TEXT NOT NULL,
        snapshot TEXT NOT NULL,
        chat_baseline TEXT,
        PRIMARY KEY(session_id, as_of_seq)
      );
      CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
      PRAGMA user_version = 2;
    `);
    const headerA = sampleHeader('exs_old_a', 100);
    const headerB = sampleHeader('exs_old_b', 200);
    const eventsA = [
      { v: 2, seq: 1, at: 110, type: 'session/created', data: { by: 'human' } },
      { v: 2, seq: 2, at: 120, type: 'session/started', data: { by: 'human' } },
      { v: 2, seq: 3, at: 130, type: 'title/title', data: { title: 'Alpha' } },
    ];
    const eventsB = [
      { v: 2, seq: 1, at: 210, type: 'session/created', data: { by: 'human' } },
    ];
    const insert = legacy.prepare(
      'INSERT INTO session(session_id, header, purpose, strategy_id, created_at, last_seq, state, title, agents, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    insert.run('exs_old_a', JSON.stringify(headerA), null, null, 100, 3, 'running', 'Alpha', '[]', 130);
    insert.run('exs_old_b', JSON.stringify(headerB), null, null, 200, 1, 'created', null, '[]', null);
    const insertEvent = legacy.prepare('INSERT INTO event(session_id, seq, at, type, body) VALUES (?, ?, ?, ?, ?)');
    for (const event of eventsA) insertEvent.run('exs_old_a', event.seq, event.at, event.type, JSON.stringify(event));
    for (const event of eventsB) insertEvent.run('exs_old_b', event.seq, event.at, event.type, JSON.stringify(event));
    legacy
      .prepare('INSERT INTO checkpoint(session_id, as_of_seq, kind, state_version, header_digest, snapshot, chat_baseline) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('exs_old_a', 3, 'full', 1, 'sha256:x', JSON.stringify({ asOfSeq: 3 }), null);
    legacy.close();
    const legacyBytes = await readFile(legacyFile);

    const persistence = createSqliteExecutorSessionPersistence({ root: directory });
    const summaries = await persistence.list();
    expect(summaries.map((summary) => summary.sessionId)).toEqual(['exs_old_a', 'exs_old_b']);
    expect(summaries[0]).toMatchObject({ lastSeq: 3, state: 'running', title: 'Alpha', updatedAt: 130 });
    expect((await persistence.read('exs_old_a')).map((event) => event.seq)).toEqual([1, 2, 3]);
    expect((await persistence.readCheckpoint('exs_old_a'))?.snapshot).toEqual({ asOfSeq: 3 });

    await sessionDatabase(directory, 'exs_old_a');
    await sessionDatabase(directory, 'exs_old_b');
    await expect(access(legacyFile)).resolves.toBeUndefined();
    await expect(access(join(directory, 'sessions.sqlite.migrated'))).resolves.toBeUndefined();
    expect((await readFile(legacyFile)).equals(legacyBytes)).toBe(true);

    // 迁移只做一次：迁移后追加的事件不会被旧库重新盖掉。
    const writer = await persistence.open('exs_old_a');
    await writer.append([{ v: 2, seq: 4, at: 140, type: 'session/started', data: { by: 'human' } }]);
    await writer.close();
    const second = createSqliteExecutorSessionPersistence({ root: directory });
    const after = await second.list();
    expect(after.map((summary) => [summary.sessionId, summary.lastSeq])).toEqual([
      ['exs_old_a', 4],
      ['exs_old_b', 1],
    ]);
    expect((await second.read('exs_old_a')).map((event) => event.seq)).toEqual([1, 2, 3, 4]);
  });

  test('reads a bounded window without loading the whole log', async () => {
    const directory = await root();
    const persistence = createSqliteExecutorSessionPersistence({ root: directory });
    const writer = await persistence.create(sampleHeader('exs_window'));
    for (let seq = 1; seq <= 10; seq += 1) {
      await writer.append([{
        v: 2, seq, at: seq, type: 'session/started', data: { by: 'human' },
      }]);
    }
    expect((await persistence.read('exs_window', { fromSeq: 4, toSeq: 6 })).map((event) => event.seq)).toEqual([4, 5, 6]);
    expect((await persistence.read('exs_window', { limit: 3 })).map((event) => event.seq)).toEqual([1, 2, 3]);
    expect(await persistence.stat('exs_window')).toMatchObject({ lastSeq: 10, state: 'running' });
    await writer.close();
  });
});

describe('session call history', () => {
  const sample = {
    kind: 'strategy', caller: 'same', at: 123, action: 'executor.read_market', meta: false,
    outcome: 'ok', ms: 1, argKeys: ['instrument'],
  } as const;

  test('isolates a busy strategy, persists on close and pages both ways across concurrent inserts', async () => {
    const directory = await root();
    const store = createSqliteExecutorSessionPersistence({ root: directory });
    const quiet = await store.create(sampleHeader('quiet'));
    const busy = await store.create(sampleHeader('busy'));
    await store.appendCall('quiet', sample);
    for (let seq = 1; seq <= 1001; seq++) {
      await store.appendCall('busy', { ...sample, kind: seq % 10 ? 'strategy' : 'agent' });
    }
    const first = await store.readCalls('busy', { limit: 3 });
    expect(first.calls.map(row => row.seq)).toEqual([1001, 1000, 999]);
    expect(first.nextBeforeSeq).toBe(999);
    await store.appendCall('busy', sample);
    const second = await store.readCalls('busy', { limit: 3, beforeSeq: first.nextBeforeSeq });
    expect(second.calls.map(row => row.seq)).toEqual([998, 997, 996]);
    const newer = await store.readCalls('busy', { limit: 3, afterSeq: second.nextAfterSeq });
    expect(newer.calls).toEqual(first.calls);
    expect(newer.nextAfterSeq).toBe(1001);
    const participant = { kind: 'agent', caller: 'same' } as const;
    const agents = await store.readCalls('busy', { participant, limit: 2 });
    expect(agents.calls.map(row => row.seq)).toEqual([1000, 990]);
    expect((await store.readCalls('busy', { participant, beforeSeq: 30, limit: 2 })).nextBeforeSeq).toBeUndefined();
    expect((await store.stat('busy')).lastSeq).toBe(0);
    expect(await store.read('busy')).toEqual([]);
    await store.appendCall('busy', sample);
    await busy.close();
    await quiet.close();
    store.closeIdle();
    const fresh = createSqliteExecutorSessionPersistence({ root: directory });
    expect((await fresh.readCalls('quiet', {})).calls).toEqual([{ ...sample, seq: 1 }]);
    expect((await fresh.readCalls('busy', { limit: 1 })).calls[0]?.seq).toBe(1003);
    await expect(fresh.readCalls('missing', {})).rejects.toMatchObject({ code: 'not-found' });
    await expect(access(join(directory, 'missing'))).rejects.toThrow();
    inspect(await sessionDatabase(directory, 'busy'), database => {
      const plan = database.prepare(
        'EXPLAIN QUERY PLAN SELECT seq, body FROM action_call WHERE kind = ? AND caller = ? AND seq < ? ORDER BY seq DESC LIMIT ?',
      ).all(0, 'same', 990, 3);
      expect(plan.some(row => String(row['detail']).includes('action_call_caller'))).toBe(true);
      expect(plan.some(row => String(row['detail']).includes('TEMP B-TREE'))).toBe(false);
    });
  });

  test('computes exact whole-scope statistics across batches, pages, restarts and late completions', async () => {
    const directory = await root();
    const store = createSqliteExecutorSessionPersistence({ root: directory });
    const writer = await store.create(sampleHeader('stats'));
    const participant = { kind: 'agent', caller: 'same' } as const;
    for (let i = 0; i < 4000; i++) {
      await store.appendCall('stats', {
        ...sample, at: 10_000_000 + i * 100, ms: i % 100,
        ...(i % 2 ? { ...participant, action: 'inspect', outcome: 'rejected' as const } : {}),
      });
    }
    const narrow = await store.callStatistics('stats', { since: 10_100_000, until: 10_110_000, participant });
    expect(narrow.current).toMatchObject({ total: 50, rejected: 50, averageMs: 50, p95Ms: 95 });
    expect(narrow.previous).toEqual(narrow.current);
    expect(narrow.buckets.reduce((sum, b) => sum + b.calls, 0)).toBe(50);
    const [all, agents] = await Promise.all([
      store.callStatistics('stats', {}), store.callStatistics('stats', { participant }),
    ]);
    expect(all.current).toEqual({ total: 4000, ok: 2000, failed: 0, rejected: 2000, averageMs: 50, p95Ms: 95 });
    expect(agents.current).toMatchObject({ total: 2000, ok: 0, rejected: 2000, p95Ms: 95 });
    expect(agents.actions).toEqual([{ action: 'inspect', calls: 2000, totalMs: 100000, maxMs: 99 }]);
    expect(all.buckets).toHaveLength(48);
    expect(all.buckets.reduce((sum, b) => sum + b.calls, 0)).toBe(4000);
    expect(all.buckets.reduce((sum, b) => sum + b.issues, 0)).toBe(2000);
    expect(all.buckets.reduce((sum, b) => sum + b.totalMs, 0)).toBe(198000);
    expect(await store.callStatistics('stats', {})).toEqual(all);
    await writer.close();
    store.closeIdle();
    const fresh = createSqliteExecutorSessionPersistence({ root: directory });
    expect(await fresh.callStatistics('stats', {})).toEqual(all);
    await fresh.appendCall('stats', { ...sample, at: 10_000_009, outcome: 'failed' });
    const updated = await fresh.callStatistics('stats', {});
    expect(updated.current).toMatchObject({ total: 4001, failed: 1 });
    expect(updated.buckets[0]!.calls).toBe(all.buckets[0]!.calls + 1);
    expect(await fresh.callStatistics('stats', { participant })).toEqual(agents);
  });

  test('handles exact rolling window boundaries, previous P95 and range pagination before limiting', async () => {
    const directory = await root();
    const store = createSqliteExecutorSessionPersistence({ root: directory });
    const writer = await store.create(sampleHeader('window'));
    const since = 5_000_123;
    const until = since + 300_000;
    const window = { since, until };
    for (const offset of [-300001, -300000, -1, 0, 5000, 299999, 300000, 300001]) {
      await store.appendCall('window', { ...sample, at: since + offset, ms: Math.abs(offset) });
    }
    const overall = await store.callStatistics('window', window);
    expect(overall.current).toMatchObject({ total: 4, averageMs: 151250, p95Ms: 300000 });
    expect(overall.previous).toMatchObject({ total: 2, averageMs: 150001, p95Ms: 300000 });
    expect(overall.buckets[0]).toMatchObject({ start: since, calls: 2 });
    expect(overall.buckets.at(-1)).toMatchObject({ end: until, calls: 2 });
    expect((await store.readCalls('window', { ...window, limit: 2 })).calls.map(call => call.seq)).toEqual([7, 6]);
    expect((await store.readCalls('window', { ...window, limit: 2, beforeSeq: 6 })).calls.map(call => call.seq)).toEqual([5, 4]);
    const later = await store.callStatistics('window', { since: until + 300001, until: until + 600001 });
    expect(later).toMatchObject({ current: { total: 0 }, previous: { total: 1 }, buckets: [], actions: [] });
    await writer.close();
  });

  test('matches the entire session before bidirectional paging and counts outcomes independently of the cursor', async () => {
    const directory = await root();
    const store = createSqliteExecutorSessionPersistence({ root: directory });
    const writer = await store.create(sampleHeader('search'));
    const participant = { kind: 'strategy', caller: 'Älpha同名' } as const;
    const match = { ...sample, ...participant, action: 'executor.submit', operation: 'Order.Cancel',
      argKeys: ['orderId', 'qty'], outcome: 'failed' as const, code: 'E_%err' };
    for (let seq = 1; seq <= 3200; seq++) {
      if (seq % 500 === 0) await store.appendCall('search', { ...match, at: seq });
      else await store.appendCall('search', { ...sample, at: seq });
    }
    await store.appendCall('search', { ...match, kind: 'agent', at: 1050 });
    await store.appendCall('search', { ...match, at: 1250, outcome: 'ok' });
    await store.appendCall('search', { ...match, at: 1500, action: 'executor.submit_batch' });
    await store.appendCall('search', { ...match, at: 1600, outcome: 'rejected' });
    const query = { participant, since: 1000, until: 2500, action: match.action,
      search: '  oRDER.CaN  ', outcome: 'failed' as const, limit: 2 };
    const [first, other] = await Promise.all([
      store.readCalls('search', query), store.readCalls('search', { search: 'E_%' }),
    ]);
    expect(other.counts).toEqual({ total: 10, ok: 1, rejected: 1, failed: 8 });
    expect(first.counts).toEqual({ total: 6, ok: 1, rejected: 1, failed: 4 });
    expect(first.calls.map(row => row.seq)).toEqual([2500, 2000]);
    expect(first.nextBeforeSeq).toBe(2000);
    await store.appendCall('search', { ...match, at: 1234 });
    const older = await store.readCalls('search', { ...query, beforeSeq: first.nextBeforeSeq });
    expect(older.calls.map(row => row.seq)).toEqual([1500, 1000]);
    expect(older.counts).toMatchObject({ total: 7, failed: 5 });
    expect(older.nextBeforeSeq).toBeUndefined();
    const newer = await store.readCalls('search', { ...query, afterSeq: older.nextAfterSeq });
    expect(newer.calls).toEqual(first.calls);
    expect(newer.nextAfterSeq).toBe(2500);
    await writer.close();
    store.closeIdle();
    const fresh = createSqliteExecutorSessionPersistence({ root: directory });
    for (const search of ['äLPHA', '同', 'ID', 'submit', '_%', '"name":', 'err']) {
      const page = await fresh.readCalls('search', { ...query, search });
      expect(page.calls.map(row => row.seq)).toEqual([3205, 2500]);
      expect(page.counts).toEqual(newer.counts);
    }
    for (const search of ['idqty', '*', '_X', 'private', 'failed']) {
      expect((await fresh.readCalls('search', { search })).calls).toEqual([]);
    }
    expect((await fresh.readCalls('search', { action: 'executor.submit' })).counts?.total).toBe(10);
    expect((await fresh.readCalls('search', { outcome: 'ok', search: 'qty' })).calls.map(c => c.seq)).toEqual([3202]);
    expect((await fresh.callStatistics('search', {})).current.total).toBe(3205);
  });

  test('drains short batches without a reader and upgrades databases without altering event history', async () => {
    const directory = await root();
    const store = createSqliteExecutorSessionPersistence({ root: directory });
    const writer = await store.create(sampleHeader('existing'));
    await writer.append([{ v: 2, seq: 1, at: 12, type: 'session/created', data: { by: 'human' } }]);
    await writer.close();
    store.closeIdle();
    const path = await sessionDatabase(directory, 'existing');
    const legacy = new DatabaseSync(path);
    try { legacy.exec('DROP TABLE action_call'); } finally { legacy.close(); }
    const reopened = createSqliteExecutorSessionPersistence({ root: directory });
    await reopened.appendCall('existing', sample);
    await new Promise(resolve => setTimeout(resolve, 60));
    inspect(path, database => {
      expect(database.prepare('SELECT seq FROM action_call').get()).toMatchObject({ seq: 1 });
    });
    expect((await reopened.read('existing')).map(event => event.seq)).toEqual([1]);
    expect((await reopened.stat('existing')).updatedAt).toBe(12);
  });

  test('uses persisted membership for reads after restart and follows committed link changes', async () => {
    const directory = await root();
    const store = createSqliteExecutorSessionPersistence({ root: directory });
    const writer = await store.create({ ...sampleHeader('one'), agents: ['a'] });
    expect(await store.executorForAgent('a')).toBe('one');
    await writer.append([{ v: 2, seq: 1, at: 1, type: 'link/agent-closed', data: { agentSessionId: 'a', reason: 'user' } }]);
    expect(await store.executorForAgent('a')).toBeUndefined();
    await writer.append([{ v: 2, seq: 2, at: 2, type: 'link/agent-opened', data: { agentSessionId: 'b', by: 'host' } }]);
    expect(await store.executorForAgent('b')).toBe('one');
    await writer.close();
    store.closeIdle();
    const fresh = createSqliteExecutorSessionPersistence({ root: directory });
    expect(await fresh.executorForAgent('a')).toBeUndefined();
    expect(await fresh.executorForAgent('b')).toBe('one');
    const other = await fresh.create({ ...sampleHeader('two'), agents: ['a'] });
    expect(await fresh.executorForAgent('a')).toBe('two');
    await other.close();
  });
});
