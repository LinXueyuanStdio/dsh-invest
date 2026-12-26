import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      'dsh-invest/identity': new URL('../../packages/dsh-invest/src/identity.ts', import.meta.url).pathname,
      'dsh-invest/testing': new URL('../../packages/dsh-invest/src/testing.ts', import.meta.url).pathname,
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.spec.ts'],
    reporters: ['dot'],
  },
});
