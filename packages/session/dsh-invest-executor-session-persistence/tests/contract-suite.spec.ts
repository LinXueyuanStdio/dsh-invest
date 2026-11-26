import { createMemoryExecutorSessionPersistence } from '../src/memory.ts';
import { describeExecutorSessionPersistenceContract } from '../src/testing.ts';

describeExecutorSessionPersistenceContract({
  label: 'memory',
  async setup() {
    return {
      persistence: createMemoryExecutorSessionPersistence(),
      dispose: async () => {},
    };
  },
});
