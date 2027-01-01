/**
 * dsh-invest-market 的两份 esbuild 配置(与执行分离,测试可读)。
 *
 * externals 与 factory 外壳来自核心构建配置,不复制:宿主平台的种子模块表只有一份。
 * 身份解析纯函数在构建时打包，只有浏览器半的 `dsh-invest/client` 由宿主模块表提供。
 *
 * @module dsh-invest-market/scripts/build-config
 */
import { readFile } from 'node:fs/promises';
import {
  CLIENT_EXTERNAL,
  CLIENT_FOOTER,
  clientBanner,
  clientChunkBanner,
} from '../../dsh-invest/scripts/esbuild-config.mjs';

/** 本包清单(banner id 与 files 自检都要用)。 */
export const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

export { CLIENT_EXTERNAL, CLIENT_FOOTER };

/** 行情页正文的按需 chunk 文件名;`client.` 前缀与宿主的路由规则绑定。 */
export const CLIENT_CHUNK_FILE = 'client.market.js';

/** 浏览器半的 banner:包名必须是本包,否则 Desktop 拒绝加载。 */
export const CLIENT_BANNER = clientBanner(pkg.name);

/** 按需 chunk 的 banner:同一个包名,多一个 `chunk` 字段。 */
export const CLIENT_CHUNK_BANNER = clientChunkBanner(pkg.name, CLIENT_CHUNK_FILE);

// esbuild 的 external 包名也会匹配子路径。仅允许身份纯函数随场景打包。
const identityOnly = {
  name: 'market-identity-only',
  setup(build) {
    build.onResolve({ filter: /^dsh-invest(?:\/|$)/ }, ({ path }) => {
      if (path !== 'dsh-invest/identity') throw new Error(`行情场景不可导入 ${path} 的运行时代码`);
    });
  },
};

/** host 半:node 20 ESM。 */
export const HOST_BUILD = {
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  plugins: [identityOnly],
  external: ['@deepseek-ai/*'],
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
  plugins: [identityOnly],
  external: ['@deepseek-ai/*'],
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
  external: [...CLIENT_EXTERNAL, 'dsh-invest/client'],
  mainFields: ['browser', 'module', 'main'],
  charset: 'utf8',
  sourcemap: true,
  minifyWhitespace: true,
  banner: { js: CLIENT_BANNER },
  footer: { js: CLIENT_FOOTER },
};

/** 行情页正文:与父 bundle 同一套 externals,构建后由 `require.async` 取回。 */
export const CLIENT_CHUNK_BUILD = {
  entryPoints: ['src/client/chunks/market-surface.ts'],
  outfile: `lib/${CLIENT_CHUNK_FILE}`,
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2022'],
  jsx: 'automatic',
  external: [...CLIENT_EXTERNAL, 'dsh-invest/client'],
  mainFields: ['browser', 'module', 'main'],
  charset: 'utf8',
  sourcemap: true,
  minifyWhitespace: true,
  banner: { js: CLIENT_CHUNK_BANNER },
  footer: { js: CLIENT_FOOTER },
};
