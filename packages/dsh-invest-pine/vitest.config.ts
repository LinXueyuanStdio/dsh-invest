import { defineConfig } from 'vitest/config';

/**
 * 这个包只有 node 侧:evaluator 是纯计算(主机批处理),浏览器侧唯一的宿主差异
 * 是 Vela 的 Worker,而它被注入的工厂挡在用例之外(见 tests/engine.spec.ts)。
 *
 * 用例一律 import `src/**`,不 import `lib/**`:测试不需要先构建,覆盖率反映的
 * 是将要发布的源码。产物层由 `scripts/build.mjs` 的自检负责。
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.spec.ts'],
    reporters: ['dot'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text'],
      skipFull: true,
      reportsDirectory: './coverage',
      /*
       * 语句/行必须满格:这个包很小,而漏掉的行往往正是「服务缺席」「形状不符」
       * 这种只在装配错误时才走到的分支 —— 它们坏掉时的表现是静默不注册。
       * 分支/函数留 5 个点,给 `?.` 与防御性短路。
       */
      thresholds: { statements: 100, lines: 100, branches: 95, functions: 95 },
    },
  },
});
