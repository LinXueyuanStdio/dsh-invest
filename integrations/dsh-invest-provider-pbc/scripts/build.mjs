/**
 * dsh-invest-provider-pbc 的 host 单入口构建。
 *
 * 本包没有浏览器半：产物只有 `lib/index.js`，由宿主进程加载。
 * `xlsx` 只在 devDependencies 里，构建时打进产物 —— 它用 URL 发布(SheetJS CDN)，
 * pnpm 11 会拒绝 registry 包里的 URL 子依赖，所以运行期清单里不能有它。
 * 自检拦的都是「esbuild 会通过、装进宿主才炸/静默失效」的错误。
 */
import { build } from 'esbuild';
import { mkdir, readFile, rm } from 'node:fs/promises';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

/*
 * 上游标记：三级跳的每一级与最终附件各至少一个。
 * 少一级时构建会成功、装上会静默少数据 —— 这是唯一能发现它的闸。
 */
const MARKERS = [
  'www.pbc.gov.cn',
  '/diaochatongjisi/116219/116319/',
  '社会融资规模增量统计表',
  'pbc:social-financing',
  'xlsx',
];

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
if (pkg.name !== 'dsh-invest-provider-pbc') {
  problems.push(`包名是 ${pkg.name},不是 dsh-invest-provider-pbc`);
}
if ((pkg.files ?? []).some((one) => one.endsWith('.map'))) {
  problems.push('package.json 的 files 里出现了 *.map —— sourcemap 不该进 npm 包');
}

// 核心只能是类型依赖:产物里不该出现运行期的 dsh-invest(含副作用 import)。
const CORE_IMPORT = /(?:from\s+|require\(\s*|import\s+)["']dsh-invest(?:\/[^"']*)?["']/;
if (CORE_IMPORT.test(indexJs)) {
  problems.push('lib/index.js 运行期 import 了核心 —— 只允许 `import type`。');
}

// 核心被打进来的证据(说明符会随 bundle 消失,所以查运行期字符串)。
for (const marker of ['ROUTE_PREFIX', 'createInvestHandler', 'LIFECYCLE_STAGES', 'dsh-invest-root']) {
  if (indexJs.includes(marker)) problems.push(`lib/index.js 里出现了核心源码标记「${marker}」`);
}

for (const marker of MARKERS) {
  if (!indexJs.includes(marker)) problems.push(`lib/index.js 里没有「${marker}」—— 某个面没被打包。`);
}

if (problems.length > 0) {
  console.warn(`${pkg.name}: 产物自检失败:`);
  for (const problem of problems) console.warn(`  ${problem}`);
  process.exitCode = 1;
} else {
  const size = `${Math.round(Buffer.byteLength(indexJs) / 1024)}KB`;
  console.log(`${pkg.name}: lib/index.js (${size}) 构建完成;xlsx 已打进产物,运行期只依赖宿主的注册面。`);
}
