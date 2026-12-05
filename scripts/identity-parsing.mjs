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

/** 规范解析器的调用；只有边界文件允许。 */
const PARSER_CALL = /\b(?:parseInstrumentRef|parseInstrument)\s*\(/;

/** 允许调用规范解析器的边界文件；每条都要能说出为什么。 */
export const PARSER_BOUNDARY = new Set([
  // ── 核心：HTTP / 动作 / 旧串入口（外部输入的第一道门）──
  'packages/dsh-invest/src/host/invest/routes.ts',           // HTTP 查询串入口
  'packages/dsh-invest/src/host/invest/directory.ts',        // 旧串入口（结构化重载已存在）
  'packages/dsh-invest/src/host/invest/router.ts',           // 旧串入口（quote/coverage 已有结构分支）
  'packages/dsh-invest/src/host/charts/actions.ts',          // agent 动作入参
  'packages/dsh-invest/src/host/catalog/routes.ts',          // HTTP 查询
  'packages/dsh-invest/src/host/trading/routes.ts',          // HTTP /instrument
  'packages/dsh-invest/src/host/trading/executor-adapter.ts', // 下单意图归一
  'packages/dsh-invest/src/shared/invest/quote.ts',          // 报价 wire 行归一化
  'packages/dsh-invest/src/shared/invest/identity.ts',       // 唯一语法实现
  // ── 核心：旧持久化/旧帧的读时迁移 ──
  'packages/dsh-invest/src/host/watchlist/shape.ts',         // 旧自选文档读时迁移
  'packages/dsh-invest/src/shared/trading/portfolio.ts',     // 旧账本键
  'packages/dsh-invest/src/shared/trading/types.ts',         // 旧帧的标的比较键
  // ── 客户端：Vela 只回传字符串 ──
  'packages/dsh-invest/src/client/chart/extensions.ts',      // 自选读时迁移 + Vela 回调
  'packages/dsh-invest/src/client/chart/vela-controller.ts', // Vela 缓存/换标的
  'packages/dsh-invest/src/client/chart/host-provider.ts',   // Vela 入口
  'packages/dsh-invest/src/client/chart/venue-market.ts',    // 市场前缀唯一收口
  'packages/dsh-invest/src/client/chart/prediction.ts',      // Vela 预测面板
  'packages/dsh-invest/src/client/chart/prediction-view.ts', // Vela 预测面板
  'packages/dsh-invest/src/client/chart/prediction-panel.ts', // Vela 预测面板
  'packages/dsh-invest/src/client/chart/candle-overlay.ts',  // Vela 叠加
  'packages/dsh-invest/src/client/chart/order-chart-model.ts', // Vela 交易图
  'packages/dsh-invest/src/client/components/chart-page.tsx', // 图表文档里的派生串
  'packages/dsh-invest/src/client/instrument/builtin/chart.tsx', // 详情图换标的入口
  // ── 客户端：旧 target / 外部入参的兜底 ──
  'packages/dsh-invest/src/client/invest/service.ts',        // openInstrument 的外部入参
  'packages/dsh-invest/src/client/detail-model.ts',          // 旧 detail target 兜底
  'packages/dsh-invest/src/client/instrument/book-body.tsx', // base/quote 契约缺口（调研 §D4）
  // ── provider：旧 OrderIntent 事件、详情入参的兜底 ──
  'integrations/dsh-invest-provider-binance/src/host/intent-instrument.ts', // 旧 OrderIntent 事件
  'integrations/dsh-invest-provider-eastmoney/src/host/eastmoney-paper.ts', // 旧 OrderIntent 事件
  'integrations/dsh-invest-provider-eastmoney/src/shared/trends.ts',        // 详情 target 的串兜底
  'integrations/dsh-invest-provider-fmp/src/host/fmp-paper.ts',             // 旧 OrderIntent 事件
  'integrations/dsh-invest-provider-infoway/src/host/paper.ts',             // 旧 OrderIntent 事件
  'integrations/dsh-invest-provider-polymarket/src/host/paper.ts',          // 旧 OrderIntent 事件
  'integrations/dsh-invest-provider-sse/src/host/sse-paper.ts',             // 旧 OrderIntent 事件
  'integrations/dsh-invest-provider-szse/src/host/szse-paper.ts',           // 旧 OrderIntent 事件
  'integrations/dsh-invest-provider-tencent-finance/src/host/tencent-paper.ts', // 旧 OrderIntent 事件
]);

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
 * 规范解析器在非边界文件里的调用。
 * @returns {Promise<Array<{ file: string, line: number, text: string }>>} 违规项。
 */
export async function scanParsers() {
  const offenders = [];
  for (const root of ['packages', 'integrations', 'apps']) {
    for (const file of await sourcesOf(join(ROOT, root))) {
      const relativePath = relative(ROOT, file).split('\\').join('/');
      if (PARSER_BOUNDARY.has(relativePath)) continue;
      const source = await readFile(file, 'utf8');
      for (const [index, line] of source.split('\n').entries()) {
        if (!PARSER_CALL.test(line)) continue;
        if (/^\s*(?:import|export\s+function|function)/.test(line)) continue;
        offenders.push({ file: relativePath, line: index + 1, text: line.trim() });
      }
    }
  }
  return offenders;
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
  if (args.has('--parsers')) {
    process.stdout.write(`${JSON.stringify(await scanParsers())}\n`);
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

  const parsers = await scanParsers();
  if (parsers.length > 0) {
    process.stderr.write(`identity-parsing: ${parsers.length} 条规范解析器调用不在边界白名单\n`);
    for (const entry of parsers) process.stderr.write(`  ${entry.file}:${entry.line}: ${entry.text}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
