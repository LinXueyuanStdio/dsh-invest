import { defineConfig } from 'vitest/config';

/**
 * 这个包只有 node 侧:venue 是纯函数(请求 URL + 解析),注册面是装配期代码。
 * 没有浏览器半,所以不需要 jsdom。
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
       * 语句/行必须满格:漏掉的行往往正是「服务缺席」「形状不符」这类只在装配
       * 错误时才走到的分支 —— 它们坏掉时的表现是静默不注册。
       */
      thresholds: { statements: 100, lines: 100, branches: 95, functions: 95 },
    },
  },
});
