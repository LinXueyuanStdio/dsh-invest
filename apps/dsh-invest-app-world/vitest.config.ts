import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** 测试里的 `dsh-invest/client` 只取涨跌色面；不把整条核心客户端 barrel 拉进 jsdom。 */
const coreClientAlias = [{
  find: /^dsh-invest\/client$/,
  replacement: fileURLToPath(new URL('./tests/client/helpers/core-client.ts', import.meta.url)),
}, {
  find: /^@deepseek-ai\/dsh-client-ui-primitives$/,
  replacement: fileURLToPath(new URL('../../packages/dsh-invest/tests/client/helpers/primitives-stub.tsx', import.meta.url)),
}];

export default defineConfig({
  test: {
    reporters: ['dot'],
    projects: [
      {
        test: {
          name: 'host',
          include: ['tests/host/**/*.spec.ts'],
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
        resolve: { alias: coreClientAlias },
      },
    ],
  },
});
