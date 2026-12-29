import { defineConfig } from 'vitest/config';

// 仅需要挂载票据的测试通过 @vitest-environment 切到 jsdom。
export default defineConfig({
  resolve: { alias: { 'dsh-invest/testing': new URL('../../packages/dsh-invest/src/testing.ts', import.meta.url).pathname } },
  test: {
    environment: 'node',
    include: ['tests/**/*.spec.ts', 'tests/**/*.spec.tsx'],
    reporters: ['dot'],
  },
});
