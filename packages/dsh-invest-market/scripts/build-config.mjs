/**
 * dsh-invest-market 的两份 esbuild 配置(与执行分离,测试可读)。
 *
 * externals 与 factory 外壳来自核心构建配置,不复制:宿主平台的种子模块表只有一份。
 * 本包**不** value-import 核心(`dsh-invest` 仍标 external 只是保险)。
 *
 * @module dsh-invest-market/scripts/build-config
 */
import { readFile } from 'node:fs/promises';
import {
  CLIENT_EXTERNAL,
  CLIENT_FOOTER,
  clientBanner,
} from '../../dsh-invest/scripts/esbuild-config.mjs';

/** 本包清单(banner id 与 files 自检都要用)。 */
export const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

export { CLIENT_EXTERNAL, CLIENT_FOOTER };

/** 浏览器半的 banner:包名必须是本包,否则 Desktop 拒绝加载。 */
export const CLIENT_BANNER = clientBanner(pkg.name);

/** host 半:node 20 ESM。 */
export const HOST_BUILD = {
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  external: ['dsh-invest', '@deepseek-ai/*'],
  charset: 'utf8',
};

/** 场景契约面：只有常量、id 与校验函数，没有 React/宿主依赖。 */
export const SCENES_BUILD = {
  entryPoints: ['src/shared/scenes.ts'],
  outfile: 'lib/shared/scenes.js',
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  sourcemap: false,
  external: ['dsh-invest', '@deepseek-ai/*'],
  charset: 'utf8',
};

/** 浏览器半:CJS factory。 */
export const CLIENT_BUILD = {
  entryPoints: ['src/client/index.tsx'],
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2022'],
  jsx: 'automatic',
  external: [...CLIENT_EXTERNAL, 'dsh-invest'],
  mainFields: ['browser', 'module', 'main'],
  charset: 'utf8',
  sourcemap: true,
  banner: { js: CLIENT_BANNER },
  footer: { js: CLIENT_FOOTER },
};
