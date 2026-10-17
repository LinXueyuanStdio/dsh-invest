/**
 * dsh-invest-pine 双入口构建。
 *
 *   1) lib/index.js  —— host 半,ESM,node20;`pinets` 与核心都标 external
 *      (`pinets` 是 peer dependency,由 profile 解析;核心只有类型 import,产物里
 *      根本不该出现它)。
 *   2) lib/client.js —— 浏览器半,CJS,包在 `window.__ModuleLoader__.load` 工厂里。
 *      `pinets` / `@luxalgo/vela-pinets` / `@luxalgo/vela/plugin` **必须打进来**:
 *      宿主浏览器模块表只解析 react 与 @deepseek-ai/*,解析不到它们。
 *
 * 构建后跑自检 —— 它们拦的都是「esbuild 会通过、装进宿主才炸/静默失效」的错误。
 */
import {
  CLIENT_EXTERNAL,
  CLIENT_FOOTER,
  clientBanner,
} from '../../dsh-invest/scripts/esbuild-config.mjs';
import { build } from 'esbuild';
import { mkdir, readFile, rm } from 'node:fs/promises';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

/*
 * externals 与 factory 外壳来自**核心的构建配置**,不在这里复制一份:
 * 宿主平台的种子模块表只有一份,复制出来的列表迟早会与核心漂移,而漂移的表现是
 * 「核心的图表能加载、pine 的注册半却少 require 一个模块」。
 * banner 的包名仍是**本包**的 —— Desktop 校验 loader id 与各自包名一致。
 */
const BANNER = clientBanner(pkg.name);
const FOOTER = CLIENT_FOOTER;

/** host 半:node 20 ESM;pinets 由 peer 提供,核心不 import。 */
const HOST_BUILD = {
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  external: ['dsh-invest', 'pinets'],
  charset: 'utf8',
};

/*
 * 浏览器半:CJS factory。
 *
 * `@deepseek-ai/*` 与 react 是宿主种子模块(列表从核心配置来);`dsh-invest` 是
 * 本包的 peer,浏览器端由宿主 loader 从 profile 解析。其余三个 Vela/pinets 包
 * 刻意**不** external —— 不打包就等于装上了跑不起来。
 */
const CLIENT_BUILD = {
  entryPoints: ['src/client/index.ts'],
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2022'],
  external: [...CLIENT_EXTERNAL, 'dsh-invest'],
  mainFields: ['browser', 'module', 'main'],
  charset: 'utf8',
  sourcemap: true,
  banner: { js: BANNER },
  footer: { js: FOOTER },
};

await rm('lib', { recursive: true, force: true });
await mkdir('lib', { recursive: true });

await build(HOST_BUILD);
await build(CLIENT_BUILD);

// ---------- 产物自检 ----------

const problems = [];
const indexJs = await readFile('lib/index.js', 'utf8');
const clientJs = await readFile('lib/client.js', 'utf8');

if (indexJs.trim() === '') problems.push('lib/index.js 为空');
if (clientJs.trim() === '') problems.push('lib/client.js 为空');

// Desktop 校验 ModuleLoader id === package.json name;写错等于插件永远不注册。
if (!clientJs.startsWith(BANNER)) {
  problems.push(`lib/client.js 的 banner id 与包名(${pkg.name})不一致 —— Desktop 会拒绝加载。`);
}
if (!clientJs.includes(FOOTER.trim())) {
  problems.push('lib/client.js 缺少收尾的 factory footer。');
}
// `lib/` 会产出 .map(浏览器 devtools 用),但 `files` 是显式清单:map 内嵌全部源码,
// 发出去等于把源码又发了一份,而体积也翻倍。
if ((pkg.files ?? []).some((one) => one.endsWith('.map'))) {
  problems.push('package.json 的 files 里出现了 *.map —— sourcemap 不该进 npm 包。');
}

// 核心只能是类型依赖:两个产物里都不该出现运行期的 dsh-invest(含副作用 import)。
const CORE_IMPORT = /(?:from\s+|require\(\s*|import\s+)["']dsh-invest["']/;
if (CORE_IMPORT.test(indexJs)) {
  problems.push('lib/index.js 运行期 import 了核心 —— 只允许 `import type`。');
}
if (CORE_IMPORT.test(clientJs)) {
  problems.push('lib/client.js 运行期 import 了核心 —— 只允许 `import type`。');
}
// 真实导出说明符是 `dsh-invest/client`(不是内部路径 `dsh-invest/lib/client`)。
if (clientJs.includes('dsh-invest/client')) {
  problems.push('lib/client.js 里出现了 `dsh-invest/client` —— 核心的浏览器半被打进来了。');
}
// 「核心源码没进 host 产物」的判据:核心自己的路由前缀与处理器标识都不该出现。
for (const marker of ['/dsh-invest/health', 'createInvestHandler', 'LIFECYCLE_STAGES']) {
  if (indexJs.includes(marker)) problems.push(`lib/index.js 里出现了核心源码标记「${marker}」`);
}

/*
 * 浏览器半必须**打包** pinets 与 Vela:宿主模块表解析不到它们。
 * 判据是「没有 require("pinets")」+「确实带上了引擎实现」。
 */
if (/require\(["']pinets["']\)/.test(clientJs)) {
  problems.push('lib/client.js 里 require("pinets") —— pinets 没有被 bundle,装进浏览器会解析失败。');
}
for (const marker of ['PineWorkerEngine', 'PineEngine']) {
  if (!clientJs.includes(marker)) problems.push(`lib/client.js 里没有 ${marker} —— Vela 引擎没被打包。`);
}
// 两个打包证据,各自指向一个包:
// · `PineTS`/`@version=` 来自 pinets(动态 import 必须被 esbuild 收进 bundle);
// · `stableSeriesId` 来自 @luxalgo/vela/plugin 的导出 —— 不是 pinets 的转译器痕迹。
for (const marker of ['PineTS', '@version=', 'stableSeriesId']) {
  if (!clientJs.includes(marker)) {
    problems.push(`lib/client.js 里没有「${marker}」—— pinets 或 @luxalgo/vela/plugin 没被打包。`);
  }
}

if (problems.length > 0) {
  console.warn(`${pkg.name}: 产物自检失败:`);
  for (const problem of problems) console.warn(`  ${problem}`);
  process.exitCode = 1;
} else {
  const size = (text) => `${Math.round(Buffer.byteLength(text) / 1024)}KB`;
  console.log(
    `${pkg.name}: lib/index.js (${size(indexJs)}) + lib/client.js (${size(clientJs)}) 构建完成;`
    + ' client build id = ' + pkg.name + ';bundle 内含 pinets / @luxalgo/vela-pinets / @luxalgo/vela/plugin',
  );
}
