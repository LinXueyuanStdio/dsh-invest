import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.spec.{ts,tsx}'],
    environment: 'jsdom',
    alias: { '@deepseek-ai/dsh-client-ui-primitives': fileURLToPath(new URL('./tests/helpers/primitives.tsx', import.meta.url)) },
  },
});
