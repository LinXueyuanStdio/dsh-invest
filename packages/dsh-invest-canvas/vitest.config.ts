import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * 两个项目:host 侧是纯 node,浏览器侧要 jsdom 与 React。
 *
 * 用例一律 import `src/**`;产物层由 `scripts/verify*.mjs` 负责。
 */
export default defineConfig({
  test: {
    reporters: ['dot'],
    projects: [
      {
        test: {
          name: 'host',
          include: ['tests/host/**/*.spec.ts', 'tests/package.spec.ts'],
          environment: 'node',
        },
      },
      {
        resolve: {
          alias: {
            'dsh-invest/client': fileURLToPath(new URL('../dsh-invest/src/client/pages/page-or-modal.tsx', import.meta.url)),
            '@deepseek-ai/dsh-client-ui-primitives': fileURLToPath(new URL('../dsh-invest/tests/client/helpers/primitives-stub.tsx', import.meta.url)),
          },
        },
        test: {
          name: 'client',
          include: ['tests/client/**/*.spec.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['tests/client/setup.ts'],
        },
      },
    ],
  },
});
