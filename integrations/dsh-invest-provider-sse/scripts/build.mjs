/**
 * dsh-invest-provider-sse 的 host 单入口构建。
 *
 * 本包没有浏览器半:产物只有 `lib/index.js`,由宿主进程加载。
 * 自检拦的都是「esbuild 会通过、装进宿主才炸/静默失效」的错误:
 * 运行期 import 核心、核心被打进来、包名/清单漂移、sourcemap 混进 npm 包,
 * 以及「两个面(目录 / K 线)有一个没被打包」。
 */
import { build } from 'esbuild';
import { mkdir, readFile, rm } from 'node:fs/promises';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

await rm(new URL('../lib', import.meta.url), { recursive: true, force: true });
await mkdir(new URL('../lib', import.meta.url), { recursive: true });

await build({
  absWorkingDir: new URL('..', import.meta.url).pathname,
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  external: ['dsh-invest'],
  charset: 'utf8',
});

const indexJs = await readFile(new URL('../lib/index.js', import.meta.url), 'utf8');
const problems = [];

if (indexJs.trim() === '') problems.push('lib/index.js 为空');
if (pkg.name !== 'dsh-invest-provider-sse') {
  problems.push(`包名是 ${pkg.name},不是 dsh-invest-provider-sse`);
}
if ((pkg.files ?? []).some((one) => one.endsWith('.map'))) {
  problems.push('package.json 的 files 里出现了 *.map —— sourcemap 不该进 npm 包');
}

// 核心只能是类型依赖:产物里不该出现运行期的 dsh-invest(含副作用 import)。
const CORE_IMPORT = /(?:from\s+|require\(\s*|import\s+)["']dsh-invest(?!\/identity["'])(?:\/[^"']*)?["']/;
if (CORE_IMPORT.test(indexJs)) {
  problems.push('lib/index.js 运行期 import 了核心 —— 只允许 `import type` 与 `dsh-invest/identity`。');
}

// 核心被打进来的证据(说明符会随 bundle 消失,所以查运行期字符串)。
for (const marker of ['ROUTE_PREFIX', 'createInvestHandler', 'LIFECYCLE_STAGES', 'dsh-invest-root']) {
  if (indexJs.includes(marker)) problems.push(`lib/index.js 里出现了核心源码标记「${marker}」`);
}

// 入口必须真的带上了两个面;否则构建成功、装上没数据/搜不到。
for (const marker of [
  'yunhq.sse.com.cn:32041',
  '/v1/sh1/dayk/',
  'date,open,high,low,close,volume',
  'query.sse.com.cn',
  'COMMON_SSE_ZQPZ_ETFZL_XXPL_ETFGM_SEARCH_L',
  'http://www.sse.com.cn/',
]) {
  if (!indexJs.includes(marker)) problems.push(`lib/index.js 里没有「${marker}」—— 某个面没被打包。`);
}

if (problems.length > 0) {
  console.warn(`${pkg.name}: 产物自检失败:`);
  for (const problem of problems) console.warn(`  ${problem}`);
  process.exitCode = 1;
} else {
  const size = `${Math.round(Buffer.byteLength(indexJs) / 1024)}KB`;
  console.log(`${pkg.name}: lib/index.js (${size}) 构建完成;零运行期依赖。`);
}
