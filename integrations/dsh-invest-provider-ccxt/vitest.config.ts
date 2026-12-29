import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * 这个包只有 node 侧:venue 是纯函数(请求 URL + 解析),注册面是装配期代码。
 * 没有浏览器半,所以不需要 jsdom。
 */
export default defineConfig({
  resolve: { alias: {
    'dsh-invest/identity': fileURLToPath(new URL('../../packages/dsh-invest/src/identity.ts', import.meta.url)),
    'dsh-invest/testing': fileURLToPath(new URL('../../packages/dsh-invest/src/testing.ts', import.meta.url)),
  } },
  test: {
    environment: 'node',
    include: ['tests/**/*.spec.ts', 'tests/**/*.spec.tsx'],
    reporters: ['dot'],
  },
});
