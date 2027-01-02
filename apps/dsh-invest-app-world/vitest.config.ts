import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const primitiveAlias = [{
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
        resolve: { alias: primitiveAlias },
      },
    ],
  },
});
