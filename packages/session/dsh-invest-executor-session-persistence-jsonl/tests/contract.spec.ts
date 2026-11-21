import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeExecutorSessionPersistenceContract } from 'dsh-invest-executor-session-persistence/testing';
import { createJsonlExecutorSessionPersistence } from '../src/jsonl.ts';

describeExecutorSessionPersistenceContract({
  label: 'jsonl',
  setup: async () => {
    const root = await mkdtemp(join(tmpdir(), 'executor-contract-'));
    return {
      persistence: createJsonlExecutorSessionPersistence({ root, project: 'p' }),
      dispose: async () => {
        await rm(root, { recursive: true, force: true });
      },
    };
  },
});
