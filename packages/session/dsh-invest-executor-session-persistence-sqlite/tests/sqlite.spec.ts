import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { sampleHeader, describeExecutorSessionPersistenceContract } from 'dsh-invest-executor-session-persistence/testing';
import { createSqliteExecutorSessionPersistence } from '../src/index.ts';

const roots: string[] = [];

async function root(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'dsh-executor-sqlite-'));
  roots.push(directory);
  return directory;
}

afterEach(async () => {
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
