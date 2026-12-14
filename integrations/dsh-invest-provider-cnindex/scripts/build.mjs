/**
 * dsh-invest-provider-cnindex 的 host 单入口构建。
 *
 * 本包没有浏览器半；产物只有 `lib/index.js`。`xlsx` 只在 devDependencies 里,
 * 构建时打进产物 —— 它用 URL 发布(SheetJS CDN),pnpm 11 会拒绝 registry 包
 * 里的 URL 子依赖,所以运行期清单里不能有它。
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
if (pkg.name !== 'dsh-invest-provider-cnindex') problems.push(`包名是 ${pkg.name}`);
if ((pkg.files ?? []).some((one) => one.endsWith('.map'))) {
  problems.push('package.json 的 files 里出现了 *.map');
}
const CORE_IMPORT = /(?:from\s+|require\(\s*|import\s+)["']dsh-invest(?:\/[^"']*)?["']/;
if (CORE_IMPORT.test(indexJs)) problems.push('lib/index.js 运行期 import 了核心');
for (const marker of [
  'https://oss-ch.csindex.com.cn',
  'https://www.cnindex.com.cn/sample-detail/download-history',
  'cnindex:csi-constituents',
  'cnindex:index-valuation',
  'not-covered',
]) {
  if (!indexJs.includes(marker)) problems.push(`lib/index.js 里没有「${marker}」`);
}
if (!indexJs.includes('xlsx')) problems.push('lib/index.js 里没有 xlsx 标记（解析器没打进产物）');

if (problems.length > 0) {
  console.warn(`${pkg.name}: 产物自检失败:`);
  for (const problem of problems) console.warn(`  ${problem}`);
  process.exitCode = 1;
} else {
  const size = `${Math.round(Buffer.byteLength(indexJs) / 1024)}KB`;
  console.log(`${pkg.name}: lib/index.js (${size}) 构建完成;xlsx 已打进产物,运行期只依赖宿主的注册面。`);
}
