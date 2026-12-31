/**
 * 产业链应用的两半 esbuild 配置。外壳与外部模块表沿用核心唯一的那份。
 */
import { readFile } from 'node:fs/promises';
import {
  APP_CORE_TYPES_ONLY,
  CLIENT_EXTERNAL,
  CLIENT_FOOTER,
  clientBanner,
} from '../../../packages/dsh-invest/scripts/esbuild-config.mjs';

export const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

export { CLIENT_EXTERNAL, CLIENT_FOOTER };

export const CLIENT_BANNER = clientBanner(pkg.name);

export const HOST_BUILD = {
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  external: ['@deepseek-ai/*'],
  plugins: [APP_CORE_TYPES_ONLY],
  charset: 'utf8',
};

export const CLIENT_BUILD = {
  entryPoints: ['src/client/index.tsx'],
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  minify: true,
  target: ['es2022'],
  jsx: 'automatic',
  external: CLIENT_EXTERNAL,
  plugins: [APP_CORE_TYPES_ONLY],
  mainFields: ['browser', 'module', 'main'],
  charset: 'utf8',
  sourcemap: true,
  banner: { js: CLIENT_BANNER },
  footer: { js: CLIENT_FOOTER },
};
