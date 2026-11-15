/**
 * dsh-invest-provider-binance 的 host 半构建。
 *
 * 本包只有 host 半：图表数据一律经宿主 `/data/:venue/*`，浏览器直连的
 * `BinanceProvider` 已退役（见 `cordis.patch.yml` 的说明）。所以这里只产出
 * `lib/index.js`，不再有 `lib/client.js`。
 *
 * 自检拦的都是「esbuild 会通过、装进宿主才炸/静默失效」的错误：
 * 核心被打进来、四个面没打进产物。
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
  external: ['dsh-invest', 'dsh-invest/identity'],
  charset: 'utf8',
});

const indexJs = await readFile(new URL('../lib/index.js', import.meta.url), 'utf8');
const problems = [];

if (indexJs.trim() === '') problems.push('lib/index.js 为空');
if (pkg.name !== 'dsh-invest-provider-binance') {
  problems.push(`包名是 ${pkg.name},不是 dsh-invest-provider-binance`);
}
if ((pkg.files ?? []).some((one) => one.endsWith('.map'))) {
  problems.push('package.json 的 files 里出现了 *.map —— sourcemap 不该进 npm 包');
}
if (pkg.dsh?.client !== undefined || pkg.exports?.['./client'] !== undefined) {
  problems.push('清单仍声明 client 半 —— 本包只有 host 半,浏览器直连已退役');
}

// 核心只能是类型依赖:产物里不该出现运行期的 dsh-invest。
const CORE_IMPORT = /(?:from\s+|require\(\s*|import\s+)["']dsh-invest(?:\/[^"']*)?["']/;
if (CORE_IMPORT.test(indexJs.replaceAll('dsh-invest/identity', ''))) problems.push('lib/index.js 运行期 import 了核心 —— 只允许 `import type`（身份子路径除外）。');
for (const marker of ['ROUTE_PREFIX', 'createInvestHandler', 'LIFECYCLE_STAGES', 'dsh-invest-root', 'dsh-invest.windows']) {
  if (indexJs.includes(marker)) problems.push(`lib/index.js 里出现了核心源码标记「${marker}」`);
}

// host 入口必须真的带上了四个面。
for (const marker of ['data-api.binance.vision', 'fapi/v1/klines', 'fapi/v1/exchangeInfo', 'usdm', 'kline_']) {
  if (!indexJs.includes(marker)) problems.push(`lib/index.js 里没有「${marker}」—— 某个面没被打包。`);
}

if (problems.length > 0) {
  console.warn(`${pkg.name}: 产物自检失败:`);
  for (const problem of problems) console.warn(`  ${problem}`);
  process.exitCode = 1;
} else {
  const size = `${Math.round(Buffer.byteLength(indexJs) / 1024)}KB`;
  console.log(`${pkg.name}: lib/index.js (${size}) 构建完成(host-only)`);
}
