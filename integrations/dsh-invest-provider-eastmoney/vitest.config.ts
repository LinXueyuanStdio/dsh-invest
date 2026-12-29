import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * 两个项目:host 侧是纯 node(venue / dataset 的请求与解析),浏览器侧要 jsdom
 * 与 React(七张卡与六个详情;数据中心是静态入口)。
 *
 * 用例一律 import `src/**`;产物层由 `scripts/verify.mjs` 负责。
 */
export default defineConfig({
  resolve: { alias: {
    'dsh-invest/identity': fileURLToPath(new URL('../../packages/dsh-invest/src/identity.ts', import.meta.url)),
    'dsh-invest/testing': fileURLToPath(new URL('../../packages/dsh-invest/src/testing.ts', import.meta.url)),
  } },
  test: {
    reporters: ['dot'],
    projects: [
      {
        extends: true,
        test: {
          name: 'host',
          include: ['tests/**/*.spec.ts'],
          exclude: ['tests/client/**'],
          environment: 'node',
          setupFiles: ['tests/host-setup.ts'],
        },
      },
      {
        extends: true,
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
