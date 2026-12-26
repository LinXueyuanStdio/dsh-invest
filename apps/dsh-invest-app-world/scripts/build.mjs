/**
 * 双入口构建 + 产物自检。
 */
import { build } from 'esbuild';
import { mkdir, readFile, rm } from 'node:fs/promises';
import {
  CLIENT_BANNER,
  CLIENT_BUILD,
  CLIENT_FOOTER,
  HOST_BUILD,
  pkg,
} from './build-config.mjs';

await rm('lib', { recursive: true, force: true });
await mkdir('lib', { recursive: true });
await build(HOST_BUILD);
await build(CLIENT_BUILD);

const problems = [];
const indexJs = await readFile('lib/index.js', 'utf8');
const clientJs = await readFile('lib/client.js', 'utf8');

if (indexJs.trim() === '') problems.push('lib/index.js 为空');
if (clientJs.trim() === '') problems.push('lib/client.js 为空');
if (!clientJs.startsWith(CLIENT_BANNER)) {
  problems.push(`lib/client.js 的 banner id 与包名（${pkg.name}）不一致 —— Desktop 会拒绝加载。`);
}
if (!clientJs.includes(CLIENT_FOOTER.trim())) problems.push('lib/client.js 缺少收尾的 factory footer。');
if ((pkg.files ?? []).some((one) => one.endsWith('.map'))) {
  problems.push('package.json 的 files 里出现了 *.map —— sourcemap 不该进 npm 包。');
}
const CORE_IMPORT = /(?:from\s+|require\(\s*|import\s+)["']dsh-invest(?:\/(?!client["'])[^"']*)?["']/;
if (CORE_IMPORT.test(indexJs)) problems.push('lib/index.js 运行期 import 了核心 —— 只允许 import type。');
if (CORE_IMPORT.test(clientJs)) {
  problems.push('lib/client.js 运行期 import 了核心 —— 只允许 import type 与 dsh-invest/client。');
}
for (const marker of ['dsh-invest.windows', 'dsh-invest-root', 'chart.status.loading']) {
  if (clientJs.includes(marker)) problems.push(`lib/client.js 里出现了核心浏览器半标记「${marker}」—— 核心被打进来了。`);
}
const scenes = ['world:countries', 'world:boundaries', 'world:sources', 'world:indicator', 'world:indicators', 'world:snapshot', 'world:fx'];
const sources = ['worldbank:countries', 'natural-earth:countries', 'worldbank:sources', 'worldbank:indicator', 'worldbank:indicators', 'worldbank:snapshot', 'chinamoney:ccpr'];
for (const marker of ['dsh-invest-app-world', 'world:focus', ...scenes]) {
  if (!clientJs.includes(JSON.stringify(marker))) problems.push(`lib/client.js 里没有「${marker}」`);
}
for (const marker of ['world.focus', 'world.compare', 'world:focus', ...scenes, ...sources]) {
  if (!indexJs.includes(JSON.stringify(marker))) problems.push(`lib/index.js 里没有「${marker}」`);
}
if (/https?:\/\/[^"'\s]+\.(?:js|css)/.test(clientJs)) {
  problems.push('lib/client.js 里出现了外部脚本 / 样式 URL（运行时零 CDN）。');
}

if (problems.length > 0) {
  console.warn(`${pkg.name}: 产物自检失败:`);
  for (const problem of problems) console.warn(`  ${problem}`);
  process.exitCode = 1;
} else {
  const size = (text) => `${Math.round(Buffer.byteLength(text) / 1024)}KB`;
  console.log(`${pkg.name}: lib/index.js (${size(indexJs)}) + lib/client.js (${size(clientJs)}) 构建完成; client build id = ${pkg.name}`);
}
