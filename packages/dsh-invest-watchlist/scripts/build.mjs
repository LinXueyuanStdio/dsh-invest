/**
 * 双入口构建 + 产物自检。
 *
 * 自检拦的都是「esbuild 会通过、装进宿主才炸/静默失效」的错误:loader id 与包名
 * 不一致、核心被打进来、Grid Lite / 它的 CSS 没打包、sourcemap 混进 npm 包。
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
  problems.push(`lib/client.js 的 banner id 与包名(${pkg.name})不一致 —— Desktop 会拒绝加载。`);
}
if (!clientJs.includes(CLIENT_FOOTER.trim())) {
  problems.push('lib/client.js 缺少收尾的 factory footer。');
}
if ((pkg.files ?? []).some((one) => one.endsWith('.map'))) {
  problems.push('package.json 的 files 里出现了 *.map —— sourcemap 不该进 npm 包。');
}

// 核心的浏览器半只 value-import 一个共享面板(dsh-invest/client);其它入口都不该出现。
const CORE_IMPORT = /(?:from\s+|require\(\s*|import\s+)["']dsh-invest(?:\/(?!client["'])[^"']*)?["']/;
for (const [file, text] of [['lib/index.js', indexJs], ['lib/client.js', clientJs]]) {
  if (CORE_IMPORT.test(text)) problems.push(`${file} 运行期 import 了核心 —— 只允许共享面板 \`dsh-invest/client\`。`);
}

// 核心浏览器半被打进来的证据(说明符会随 bundle 消失,所以查运行期字符串)。
for (const marker of ['dsh-invest.windows', 'dsh-invest-root', 'chart.status.loading']) {
  if (clientJs.includes(marker)) {
    problems.push(`lib/client.js 里出现了核心浏览器半标记「${marker}」—— 核心被打进来了。`);
  }
}

// Grid Lite 与它的 CSS 必须真的在产物里(否则运行时不是白屏就是无样式表)。
for (const marker of ['Grid Lite', 'hcg-container', 'grid-lite']) {
  if (!clientJs.includes(marker)) problems.push(`lib/client.js 里没有「${marker}」—— Grid Lite 或它的 CSS 没打包。`);
}
// 运行时零 CDN:不引用外部脚本/样式 URL。
if (/https?:\/\/[^"'\s]+\.(?:js|css)/.test(clientJs) && !clientJs.includes('www.highcharts.com')) {
  problems.push('lib/client.js 里出现了外部脚本/样式 URL(运行时零 CDN)。');
}

if (problems.length > 0) {
  console.warn(`${pkg.name}: 产物自检失败:`);
  for (const problem of problems) console.warn(`  ${problem}`);
  process.exitCode = 1;
} else {
  const size = (text) => `${Math.round(Buffer.byteLength(text) / 1024)}KB`;
  console.log(
    `${pkg.name}: lib/index.js (${size(indexJs)}) + lib/client.js (${size(clientJs)}) 构建完成;`
    + ` client build id = ${pkg.name};bundle 含 Grid Lite + 样式表`,
  );
}
