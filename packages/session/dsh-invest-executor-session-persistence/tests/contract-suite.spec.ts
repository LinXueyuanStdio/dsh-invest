import { describeExecutorSessionPersistenceContract } from '../src/testing.ts';
import { createMemoryExecutorSessionPersistence } from '../src/memory.ts';

describeExecutorSessionPersistenceContract({
  label: 'memory',
  setup: async () => ({
    persistence: createMemoryExecutorSessionPersistence(),
    dispose: async () => {},
  }),
});
