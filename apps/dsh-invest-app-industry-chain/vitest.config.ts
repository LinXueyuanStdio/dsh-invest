import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
const core = (path: string) => fileURLToPath(new URL('../../packages/dsh-invest/' + path, import.meta.url));
export default defineConfig({
  resolve: {
    alias: {
      'dsh-invest/client': core('src/client/color-scheme.ts'),
      '@deepseek-ai/dsh-client-ui-primitives': core('tests/client/helpers/primitives-stub.tsx'),
    },
  },
  test: { include: ['tests/**/*.spec.{ts,tsx}'], environment: 'node' },
});
