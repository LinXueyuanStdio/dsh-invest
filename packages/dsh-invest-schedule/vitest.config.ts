import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * 页头复用核心导出的 `PageHeader`;测试里只把这一条指到核心源码,
 * 避免加载核心的浏览器产物(那是给宿主 `__ModuleLoader__` 用的 CJS factory)。
 */
const corePageHeaderAlias = [{
  find: /^dsh-invest\/client$/,
  replacement: fileURLToPath(new URL('../dsh-invest/src/client/pages/page-header.tsx', import.meta.url)),
}];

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
        test: {
          name: 'client',
          include: ['tests/client/**/*.spec.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['tests/client/setup.ts'],
        },
        resolve: { alias: corePageHeaderAlias },
      },
    ],
  },
});
