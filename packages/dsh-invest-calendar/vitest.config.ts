import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { 'dsh-invest/client': fileURLToPath(new URL('../dsh-invest/src/client/pages/page-header.tsx', import.meta.url)) } },
  test: { environment: 'jsdom' },
});
