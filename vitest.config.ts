import { defineConfig } from 'vitest/config';

/*
 * 两个项目而不是一个:host 侧是纯 node,浏览器侧要 jsdom 与 React 的 act 环境。
 * 用 `projects` 而不是按文件加 `@vitest-environment` 文档块,是为了让「哪一侧的
 * 代码坏了」在报告里一眼可辨。
 *
 * 用例一律 import `src/**`,不 import `lib/**`:这样测试不需要先构建,而且覆盖率
 * 反映的是将要发布的源码。**产物**层的验证由 `scripts/verify.mjs`(替身宿主)与
 * `scripts/verify-plugin.mjs`(打包内容)负责 —— 三者分工见 AGENTS.md。
 */
export default defineConfig({
  test: {
    reporters: ['dot'],
    projects: [
      {
        test: {
          name: 'host',
          include: ['tests/host/**/*.spec.ts', 'tests/shared/**/*.spec.ts'],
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
        // 纯类型声明:没有可插桩的运行时面。
        'src/client/types.ts',
      ],
      reporter: ['text'],
      // 报告的表格只列未达标的文件(全绿时是一张空表)。
      skipFull: true,
      reportsDirectory: './coverage',
      /*
       * 覆盖率是**棘轮**:只许往上调,不许往下调。语句/行要求满格,是因为这套代码
       * 规模还小、而且剩下的每一行都是真会被走到的分支;分支与函数留一点余量给
       * 两处**测不到**的防御性分支(产物里的构建时间戳 `typeof __BUILD_STAMP__`,
       * 只有 esbuild 注入 define 时才为真 —— 见 COMPATIBILITY.md 的「已接受的覆盖
       * 缺口」一节)。
       */
      thresholds: { statements: 100, lines: 100, branches: 95, functions: 95 },
    },
  },
});
