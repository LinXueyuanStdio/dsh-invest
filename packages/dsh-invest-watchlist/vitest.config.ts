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
        test: {
          name: 'client',
          include: ['tests/client/**/*.spec.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['tests/client/setup.ts'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        // 纯类型/环境声明:没有可插桩的运行时面。
        'src/client/types.ts',
        'src/client/vendor.d.ts',
      ],
      reporter: ['text'],
      skipFull: true,
      reportsDirectory: './coverage',
      /*
       * 组合层(surface/index)有大量「服务缺席 / 分支降级」路径,其中一部分只有在
       * 真实宿主里才会走到(文件选择器、浏览器下载、Grid 的滚动回调)。所以这里
       * 不照抄核心的 100%:语句/行 90、分支 85、函数 80 —— 仍然足以拦住「新代码
       * 完全没测」,而不会为了凑数字去写只断言 mock 的用例。
       */
      thresholds: { statements: 90, lines: 90, branches: 85, functions: 80 },
    },
  },
});
