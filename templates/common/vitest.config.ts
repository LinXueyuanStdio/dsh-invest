import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const core = new URL('../../packages/dsh-invest/src/', import.meta.url);
export default defineConfig({
  resolve: {
    alias: {
      'dsh-invest/testing': fileURLToPath(new URL('testing.ts', core)),
      'dsh-invest/identity': fileURLToPath(new URL('identity.ts', core)),
    },
  },
  test: { environment: 'node', include: ['tests/**/*.spec.{ts,tsx}'] },
});
