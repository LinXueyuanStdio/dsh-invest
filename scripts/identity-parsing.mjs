/**
 * 标的身份解析门禁：只拦**新增**的「把标的串拆回字段」。
 *
 * 判据来自 2026-12-05 的身份串审计：`VENUE[:MARKET]:TICKER` 的语法只在
 * `packages/dsh-invest/src/shared/invest/identity.ts` 里读一次。存量里的重复解析
 * 按「文件 + 行文本」记进 baseline，只减不增；每删掉一处就重写 baseline。
 *
 * 为什么按行文本而不是行号：行号会随文件增删漂移，行文本变了才说明这条违规
 * 真的变了。和 `scripts/lint.mjs` 同一套思路。
 *
 * 判据分两档，避免把 provider 的上游符号语法（ccxt `BTC/USDT:USDT`、腾讯
 * `sh600519`）算进来：
 *  · `integrations/**` 只认 `instrumentId|instrument`，即本仓库自己的身份串；
 *  · 其它目录认 `instrumentId|instrument|symbol|ticker|code|raw|text`，覆盖
 *    Vela 串、旧文档与客户端投影。
 *
 * 用法：
 *   node scripts/identity-parsing.mjs            # 新增违规 → 退出码 1
 *   node scripts/identity-parsing.mjs --json     # 机器可读，给 tests/build 用
 *   node scripts/identity-parsing.mjs --write    # 重写 baseline（修复/删除后）
 *
 * @module scripts/identity-parsing
 */

import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 仓库根：本文件在 `scripts/`。 */
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BASELINE = join(ROOT, 'scripts/identity-parsing-baseline.json');

/** 跳过的构建产物与测试夹具。 */
const SKIP = new Set(['lib', 'dist', 'node_modules', 'tests', '.vite', 'bin']);

/** 本仓库自己的身份串：integration 只认这两个变量名。 */
const INTEGRATION_OP = /\b(?:instrumentId|instrument)\s*\.\s*(?:indexOf|lastIndexOf|split)\(\s*['"]:[^'"]*['"]\s*\)/;

/** 核心/子插件/Vela 边界：再加上常见串变量名。 */
const CORE_OP = /\b(?:instrumentId|instrument|symbol|ticker|code|raw|text)\s*\.\s*(?:indexOf|lastIndexOf|split)\(\s*['"]:[^'"]*['"]\s*\)/;

/**
 * 收集一个目录下的源码。
 * @param {string} directory - 绝对目录。
 * @returns {Promise<string[]>} 绝对文件路径。
 */
async function sourcesOf(directory) {
  const files = [];
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) files.push(...await sourcesOf(path));
      continue;
    }
    if (!entry.isFile() || !/\.(ts|tsx)$/.test(entry.name) || /\.d\.ts$/.test(entry.name)) continue;
    files.push(path);
  }
  return files;
}

/**
 * 一行是不是重复解析。
 * @param {string} relativePath - 相对仓库根、`/` 分隔。
 * @param {string} line - 源码行。
 * @returns {boolean} 命中时为 true。
 */
function isOffender(relativePath, line) {
  return (relativePath.startsWith('integrations/') ? INTEGRATION_OP : CORE_OP).test(line);
}

/**
 * 扫描全仓。
 * @returns {Promise<Array<{ file: string, line: number, text: string, reason: string }>>}
 */
export async function scan() {
  const files = [];
  for (const root of ['packages', 'integrations', 'apps']) {
    files.push(...await sourcesOf(join(ROOT, root)));
  }
  const offenders = [];
  for (const file of files.sort()) {
    const relativePath = relative(ROOT, file).split('\\').join('/');
    const source = await readFile(file, 'utf8');
    for (const [index, line] of source.split('\n').entries()) {
      if (!isOffender(relativePath, line)) continue;
      offenders.push({ file: relativePath, line: index + 1, text: line.trim(), reason: '' });
    }
  }
  return offenders;
}

/**
 * 读 baseline；不存在时空表。
 * @returns {Promise<Array<{ file: string, line: number, text: string, reason: string }>>}
 */
export async function baselineOf() {
  try {
    return JSON.parse(await readFile(BASELINE, 'utf8'));
  } catch {
    return [];
  }
}

/**
 * 新增的违规：baseline 里没有同文件同文本的条目。
 * @param {Awaited<ReturnType<typeof scan>>} offenders - 当前扫描。
 * @param {Awaited<ReturnType<typeof baselineOf>>} baseline - 基线。
 * @returns {Awaited<ReturnType<typeof scan>>} 新增项。
 */
export function addedOffenders(offenders, baseline) {
  const known = new Set(baseline.map((entry) => `${entry.file}\u0000${entry.text}`));
  return offenders.filter((entry) => !known.has(`${entry.file}\u0000${entry.text}`));
}

/**
 * 已失效的基线：文件里已经找不到同文本的行。
 * @param {Awaited<ReturnType<typeof scan>>} offenders - 当前扫描。
 * @param {Awaited<ReturnType<typeof baselineOf>>} baseline - 基线。
 * @returns {Awaited<ReturnType<typeof baselineOf>>} 失效项。
 */
export function staleBaseline(offenders, baseline) {
  const current = new Set(offenders.map((entry) => `${entry.file}\u0000${entry.text}`));
  return baseline.filter((entry) => !current.has(`${entry.file}\u0000${entry.text}`));
}

/** 命令行入口。 */
async function main() {
  const args = new Set(process.argv.slice(2));
  const offenders = await scan();
  if (args.has('--write')) {
    const previous = await baselineOf();
    const reasons = new Map(previous.map((entry) => [`${entry.file}\u0000${entry.text}`, entry.reason ?? '']));
    const next = offenders.map((entry) => ({ ...entry, reason: reasons.get(`${entry.file}\u0000${entry.text}`) ?? '' }));
    await writeFile(BASELINE, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    process.stdout.write(`identity-parsing: 写入 ${next.length} 条基线\n`);
    return;
  }
  if (args.has('--json')) {
    process.stdout.write(`${JSON.stringify(offenders)}\n`);
    return;
  }
  const baseline = await baselineOf();
  const added = addedOffenders(offenders, baseline);
  const stale = staleBaseline(offenders, baseline);
  if (stale.length > 0) {
    process.stderr.write(`identity-parsing: ${stale.length} 条基线已失效，修复后请重写 baseline\n`);
  }
  if (added.length > 0) {
    process.stderr.write(`identity-parsing: ${added.length} 条新增解析\n`);
    for (const entry of added) process.stderr.write(`  ${entry.file}:${entry.line}: ${entry.text}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
