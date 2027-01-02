/**
 * 双入口构建与产物自检。
 *
 * @module dsh-invest-indicator/scripts/build
 */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm } from 'node:fs/promises';
import {
  CLIENT_BANNER,
  CLIENT_BUILD,
  CLIENT_FOOTER,
  HOST_BUILD,
  pkg,
} from './build-config.mjs';

await rm('lib', { recursive: true, force: true });
await mkdir('lib', { recursive: true });
const assets = new URL('../lib/indicators/', import.meta.url);
await cp(new URL('../../../assets/indicators/', import.meta.url), assets, { recursive: true });
const index = JSON.parse(await readFile(new URL('index.json', assets), 'utf8'));
for (const { source } of index.indicators) {
  if (source.type === 'inline') continue;
  const file = new URL(source.url, assets);
  if (!file.href.startsWith(assets.href)) throw new Error(`官方指标须随包提供: ${source.url}`);
  const hash = createHash('sha256').update(await readFile(file)).digest('hex');
  if (hash !== source.sha256) throw new Error(`官方指标 sha256 不匹配: ${source.url}`);
}
await build(HOST_BUILD);
await build(CLIENT_BUILD);

const problems = [];
const indexJs = await readFile('lib/index.js', 'utf8');
const clientJs = await readFile('lib/client.js', 'utf8');
if (indexJs.trim() === '') problems.push('lib/index.js 为空');
if (clientJs.trim() === '') problems.push('lib/client.js 为空');
if (!clientJs.startsWith(CLIENT_BANNER)) problems.push(`lib/client.js 的 banner id 与包名(${pkg.name})不一致`);
if (!clientJs.includes(CLIENT_FOOTER.trim())) problems.push('lib/client.js 缺少 factory footer');
if ((pkg.files ?? []).some((one) => one.endsWith('.map'))) problems.push('package.json 的 files 里出现了 *.map');
if (/dsh-invest-root|dsh-invest\.windows|chart\.status\.loading/.test(clientJs)) {
  problems.push('客户端产物里出现了核心浏览器半标记');
}
if (problems.length > 0) {
  console.error(`${pkg.name}: 产物自检失败:`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exitCode = 1;
} else {
  console.log(`${pkg.name}: lib/index.js + lib/client.js 构建完成;client build id = ${pkg.name}`);
}
