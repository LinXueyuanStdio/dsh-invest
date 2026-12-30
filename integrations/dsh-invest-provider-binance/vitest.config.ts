import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// 仅需要挂载票据的测试通过 @vitest-environment 切到 jsdom。
export default defineConfig({
  resolve: {
    alias: {
      '@deepseek-ai/dsh-client-ui-primitives': fileURLToPath(new URL('../../packages/dsh-invest/tests/client/helpers/primitives-stub.tsx', import.meta.url)),
      'dsh-invest/testing': new URL('../../packages/dsh-invest/src/testing.ts', import.meta.url).pathname,
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.spec.ts', 'tests/**/*.spec.tsx'],
    reporters: ['dot'],
  },
});
