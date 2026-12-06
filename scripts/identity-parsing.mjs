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
import { join, relative, resolve } from 'node:path';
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

/** 规范解析器的调用；只有白名单里的**具体行**允许（同一文件的新调用也会失败）。 */
const PARSER_CALL = /\b(?:parseInstrumentRef|parseInstrument)\s*\(/;

/** 允许的规范解析器调用：file + 归一化后的行文本 + 理由。每次新增都必须写理由。 */
export const PARSER_ALLOW = [
  { file: 'packages/dsh-invest/src/client/chart/vela-symbol.ts', text: 'const parts = parseInstrumentRef(symbol);', reason: 'Vela 只回传字符串' },
  { file: 'packages/dsh-invest/src/client/chart/vela-symbol.ts', text: 'return (parseInstrumentRef(symbol, declared)?.ticker ?? symbol).trim();', reason: 'Vela 只回传字符串' },
  { file: 'packages/dsh-invest/src/client/chart/vela-symbol.ts', text: 'const parts = parseInstrumentRef(text);', reason: 'Vela 只回传字符串' },
  { file: 'packages/dsh-invest/src/host/invest/http-input.ts', text: 'const parsed = parseInstrumentRef((params.get(\'instrument\') ?? \'\').trim());', reason: 'HTTP 查询参数' },
  { file: 'packages/dsh-invest/src/host/charts/actions.ts', text: 'const parts = parseInstrumentRef(symbol);', reason: 'agent 动作入参' },
  { file: 'packages/dsh-invest/src/host/trading/routes.ts', text: ': parseInstrument(raw);', reason: 'HTTP /instrument' },
  { file: 'packages/dsh-invest/src/host/trading/executor-adapter.ts', text: 'const parsed = parseInstrumentRef(text);', reason: '下单意图归一' },
  { file: 'packages/dsh-invest/src/host/watchlist/shape.ts', text: 'const parts = parseInstrumentRef(instrumentId);', reason: '旧自选文档读时迁移' },
  { file: 'packages/dsh-invest/src/host/trading/session-instrument.ts', text: 'const parsed = parseInstrumentRef(text);', reason: '会话 header 是持久化输入' },
  { file: 'packages/dsh-invest/src/host/invest/directory.ts', text: 'const parsed = parseInstrument(instrument);', reason: '旧串入口（结构化重载已存在）' },
  { file: 'packages/dsh-invest/src/host/invest/directory.ts', text: 'const parsed = parseInstrument(instrument);', reason: '旧串入口（结构化重载已存在）' },
  { file: 'packages/dsh-invest/src/host/invest/directory.ts', text: 'const parsed = parseInstrument(instrument);', reason: '旧串入口（结构化重载已存在）' },
  { file: 'packages/dsh-invest/src/host/invest/directory.ts', text: 'const parsed = parseInstrument(instrument);', reason: '旧串入口（结构化重载已存在）' },
  { file: 'packages/dsh-invest/src/host/invest/router.ts', text: 'const ticker = identity?.ticker ?? parseInstrument(instrument)?.symbol ?? instrument.trim();', reason: '旧串入口（quote/coverage 已有结构分支）' },
  { file: 'packages/dsh-invest/src/host/invest/router.ts', text: 'const ticker = ref?.ticker ?? identity?.ticker ?? parseInstrument(instrument)?.symbol ?? instrument.trim();', reason: '旧串入口（quote/coverage 已有结构分支）' },
  { file: 'packages/dsh-invest/src/host/invest/router.ts', text: 'const wantedVenue = ref?.venue ?? parseInstrument(instrument)?.venue;', reason: '旧串入口（quote/coverage 已有结构分支）' },
  { file: 'packages/dsh-invest/src/host/invest/router.ts', text: 'ref?.ticker ?? parseInstrument(instrument)?.symbol ?? instrument.trim(),', reason: '旧串入口（quote/coverage 已有结构分支）' },
  { file: 'packages/dsh-invest/src/shared/trading/portfolio.ts', text: 'const parts = parseInstrumentRef(instrumentId);', reason: '旧账本键' },
  { file: 'packages/dsh-invest/src/shared/trading/types.ts', text: 'const ticker = parseInstrumentRef(instrumentId)?.ticker ?? instrumentId;', reason: '旧帧的标的比较键' },
  { file: 'packages/dsh-invest/src/shared/invest/identity.ts', text: 'const parsed = parseInstrument(text);', reason: '唯一语法实现' },
  { file: 'packages/dsh-invest/src/shared/invest/quote.ts', text: 'const parts = parseInstrumentRef(id);', reason: '报价 wire 行归一化' },
  { file: 'packages/dsh-invest/src/client/detail-model.ts', text: 'const parts = parseInstrumentRef(text);', reason: 'Vela 只回传字符串（详情图/图表入口）' },
  { file: 'packages/dsh-invest/src/client/chart/stock-detail-panel.ts', text: 'const ref = parseInstrumentRef(text);', reason: 'Vela 只回传字符串（dock 详情入口）' },
  { file: 'packages/dsh-invest-canvas/src/client/cards/builtin.tsx', text: 'const ref = parseInstrumentRef(text);', reason: '画布卡片的用户手输配置边界' },
  { file: 'packages/dsh-invest-canvas/src/client/cards/target.ts', text: 'const ref = parseInstrumentRef(text);', reason: '画布卡片的用户手输配置边界' },
  { file: 'packages/dsh-invest/src/client/instrument/book-body.tsx', text: 'const raw = parseInstrumentRef(ticker)?.ticker ?? ticker;', reason: 'base/quote 契约缺口（调研 §D4）' },
  { file: 'packages/dsh-invest/src/client/instrument/builtin/chart.tsx', text: 'const ref = parseInstrumentRef(symbol);', reason: '详情图换标的入口（Vela）' },
  { file: 'packages/dsh-invest/src/client/instrument/builtin/chart.tsx', text: 'const venue = target.venue ?? parseInstrumentRef(target.instrumentId)?.venue ?? \'\';', reason: '详情图换标的入口（Vela）' },
  { file: 'packages/dsh-invest/src/client/chart/extensions.ts', text: 'const parts = given.venue !== \'\' && given.ticker !== \'\' ? undefined : parseInstrumentRef(raw);', reason: '自选读时迁移 + Vela 回调' },
  { file: 'packages/dsh-invest/src/client/chart/extensions.ts', text: 'const parts = parseInstrumentRef(instrumentId);', reason: '自选读时迁移 + Vela 回调' },
  { file: 'packages/dsh-invest/src/client/chart/prediction.ts', text: 'return parseInstrument(symbol)?.venue ?? \'\';', reason: 'Vela 预测面板' },
  { file: 'packages/dsh-invest/src/client/chart/prediction-view.ts', text: 'const parts = parseInstrumentRef(symbol, declared);', reason: 'Vela 预测面板' },
  { file: 'packages/dsh-invest/src/client/chart/candle-overlay.ts', text: 'const parts = parseInstrumentRef(raw);', reason: 'Vela 叠加' },
  { file: 'packages/dsh-invest/src/client/chart/candle-overlay.ts', text: 'const venueOf = (symbol: string): string => parseInstrument(symbol)?.venue ?? \'\';', reason: 'Vela 叠加' },
  { file: 'packages/dsh-invest/src/client/chart/candle-overlay.ts', text: 'const venue = element(\'span\', \'dsh-invest-ext-caption\', parseInstrument(row.symbol)?.venue ?? \'\');', reason: 'Vela 叠加' },
  { file: 'packages/dsh-invest/src/client/chart/prediction-panel.ts', text: 'const parts = parseInstrumentRef(api.symbol);', reason: 'Vela 预测面板' },
  { file: 'packages/dsh-invest/src/client/chart/order-chart-model.ts', text: 'const parsed = parseInstrumentRef(instrument);', reason: 'Vela 交易图' },
  { file: 'packages/dsh-invest/src/client/components/chart-page.tsx', text: 'const parts = parseInstrumentRef(symbol);', reason: '图表文档里的派生串' },
  { file: 'packages/dsh-invest/src/client/invest/service.ts', text: 'const needsResolve = input.venue === undefined && parseInstrument(input.instrumentId) === undefined;', reason: 'openInstrument 的外部入参' },
  { file: 'integrations/dsh-invest-provider-szse/src/host/szse-paper.ts', text: 'const parts = parseInstrumentRef(instrumentId);', reason: '旧 OrderIntent 事件' },
  { file: 'integrations/dsh-invest-provider-fmp/src/host/fmp-paper.ts', text: 'const bare = parseInstrumentRef(text)?.ticker ?? text;', reason: '旧 OrderIntent 事件' },
  { file: 'integrations/dsh-invest-provider-polymarket/src/host/paper.ts', text: 'const parsed = parseInstrument(text);', reason: '旧 OrderIntent 事件' },
  { file: 'integrations/dsh-invest-provider-tencent-finance/src/host/tencent-paper.ts', text: 'return parseInstrumentRef(text)?.ticker ?? text;', reason: '旧 OrderIntent 事件' },
  { file: 'integrations/dsh-invest-provider-sse/src/host/sse-paper.ts', text: 'const parts = parseInstrumentRef(instrumentId);', reason: '旧 OrderIntent 事件' },
  { file: 'integrations/dsh-invest-provider-eastmoney/src/host/eastmoney-paper.ts', text: 'const code = parseInstrumentRef(text)?.ticker ?? text;', reason: '旧 OrderIntent 事件' },
  { file: 'integrations/dsh-invest-provider-eastmoney/src/host/eastmoney-paper.ts', text: 'const declaredVenue = parseInstrumentRef(instrumentId.trim())?.venue;', reason: '旧 OrderIntent 事件' },
  { file: 'integrations/dsh-invest-provider-binance/src/host/intent-instrument.ts', text: 'const parsed = parseInstrument(instrumentId);', reason: '旧 OrderIntent 事件' },
  { file: 'integrations/dsh-invest-provider-infoway/src/host/paper.ts', text: 'const parts = parseInstrument(text);', reason: '旧 OrderIntent 事件' },
];

/** 行文本归一化：重排空白/缩进不算新增调用。 */
function parserKey(file, text) {
  return `${file}\u0000${text.replace(/\s+/g, ' ').trim()}`;
}

const PARSER_KEYS = new Set(PARSER_ALLOW.map((entry) => parserKey(entry.file, entry.text)));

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
/** 不论切分参数是什么，身份串上的切分都算（恢复窄门禁删掉的那类判据）。 */
const INSTRUMENT_SPLIT = /\b(?:instrumentId|instrument)\s*\.\s*(?:indexOf|lastIndexOf|split)\s*\(/;

function isOffender(relativePath, line) {
  if (INSTRUMENT_SPLIT.test(line)) return true;
  return (relativePath.startsWith('integrations/') ? INTEGRATION_OP : CORE_OP).test(line);
}

/**
 * 规范解析器在**白名单之外的调用**。
 * @param {string} [root] - 扫描根（默认仓库根；测试用临时目录）。
 * @returns {Promise<Array<{ file: string, line: number, text: string }>>} 违规项。
 */
export async function scanParsers(root = ROOT) {
  const offenders = [];
  for (const area of ['packages', 'integrations', 'apps']) {
    for (const file of await sourcesOf(join(root, area))) {
      const relativePath = relative(root, file).split('\\').join('/');
      const source = await readFile(file, 'utf8');
      for (const [index, line] of source.split('\n').entries()) {
        if (!PARSER_CALL.test(line)) continue;
        if (/^\s*(?:export\s+)?function\s+parseInstrument(?:Ref)?\b/.test(line)) continue;
        const text = line.trim();
        if (PARSER_KEYS.has(parserKey(relativePath, text))) continue;
        offenders.push({ file: relativePath, line: index + 1, text });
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

/* ── 第二类判据：按字符形状猜身份 ────────────────────────────────────
 *
 * 冒号判据只看「把串拆开」；同一个坏味道还有另一副面孔：不拆串，而是看字符
 * 形状（`5` 开头就是沪市、`sh` 前缀就是上交所、`USDT` 后缀就是计价币）。这类
 * 解析在生产方**有结构字段**时同样不应该存在。
 *
 * 为什么只扫 packages 与 apps 的全部源码，再加 integration 的 src/client：
 * provider 的 host 侧读的是**上游符号语法**（新浪 `sh600519`、东财 `1.600519`、
 * 富途 `700.HK`），按 AGENTS.md 的微内核判据必须留在包内，不算本仓库的身份
 * 解析。integration 的 client 侧是应用层代码，照同一条规则判。
 */

/** 形状推断的基线：与冒号基线分开，因为两类的消解节奏不同。 */
const SHAPE_BASELINE = join(ROOT, 'scripts/identity-shape-baseline.json');

/** 身份变量名；只在这些名字上判形状，避免误伤版本号、颜色这类字符串。 */
const SHAPE_ID = String.raw`(?:instrumentId|instrument|symbol|ticker|code|raw|text|bare|id)`;

/** 形状判据。每条都对应一种「用字符形状代替结构字段」的写法。 */
export const SHAPE_RULES = [
  {
    name: 'venue-prefix-strip',
    pattern: new RegExp(String.raw`${SHAPE_ID}\s*\.\s*replace\(\s*/\\^\(\?:[^)]*(?:sh|sz|bj|hk|us)[^)]*\)`, 'i'),
  },
  {
    name: 'venue-prefix-test',
    pattern: new RegExp(String.raw`${SHAPE_ID}\s*\.\s*startsWith\(\s*['"](?:sh|sz|bj|hk|us)[^'"]*['"]\s*\)`, 'i'),
  },
  {
    name: 'code-segment',
    pattern: new RegExp(String.raw`${SHAPE_ID}\s*\.\s*startsWith\(\s*['"]\d{1,3}['"]\s*\)`),
  },
  {
    name: 'segment-regex',
    pattern: /\/\^\(\?:(?:sh|sz|bj)/i,
  },
];

/**
 * 一条路径要不要按形状判据扫。
 * @param {string} relativePath - 相对仓库根、`/` 分隔。
 * @returns {boolean} 属于判据范围时为 true。
 */
function shapeAppliesTo(relativePath) {
  if (relativePath.startsWith('packages/') || relativePath.startsWith('apps/')) return true;
  if (!relativePath.startsWith('integrations/')) return false;
  return relativePath.includes('/src/client/');
}

/**
 * 扫一遍形状推断。
 * @param {string} [root] - 扫描根（默认仓库根；测试用临时目录）。
 * @returns {Promise<Array<{ file: string, line: number, text: string, rule: string }>>} 违规项。
 */
export async function scanShapes(root = ROOT) {
  const offenders = [];
  for (const area of ['packages', 'integrations', 'apps']) {
    for (const file of await sourcesOf(join(root, area))) {
      const relativePath = relative(root, file).split('\\').join('/');
      if (!shapeAppliesTo(relativePath)) continue;
      const source = await readFile(file, 'utf8');
      for (const [index, line] of source.split('\n').entries()) {
        const rule = SHAPE_RULES.find((one) => one.pattern.test(line));
        if (rule === undefined) continue;
        offenders.push({ file: relativePath, line: index + 1, text: line.trim(), rule: rule.name });
      }
    }
  }
  return offenders;
}

/**
 * 读形状基线；不存在时空表。
 * @returns {Promise<Awaited<ReturnType<typeof scanShapes>>>} 基线。
 */
export async function shapeBaselineOf() {
  try {
    return JSON.parse(await readFile(SHAPE_BASELINE, 'utf8'));
  } catch {
    return [];
  }
}

/** 命令行入口。 */
async function main() {
  const argv = process.argv.slice(2);
  const args = new Set(argv);
  const rootAt = argv.indexOf('--root');
  const root = rootAt >= 0 && argv[rootAt + 1] !== undefined ? resolve(argv[rootAt + 1]) : ROOT;
  if (args.has('--parsers')) {
    process.stdout.write(`${JSON.stringify(await scanParsers(root))}\n`);
    return;
  }
  if (args.has('--shapes')) {
    process.stdout.write(`${JSON.stringify(await scanShapes(root))}\n`);
    return;
  }
  if (args.has('--write-shapes')) {
    const previous = await shapeBaselineOf();
    const reasons = new Map(previous.map((entry) => [`${entry.file}\u0000${entry.text}`, entry.reason ?? '']));
    const shapes = await scanShapes(root);
    const next = shapes.map((entry) => ({
      ...entry,
      reason: reasons.get(`${entry.file}\u0000${entry.text}`) ?? '',
    }));
    await writeFile(SHAPE_BASELINE, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    process.stdout.write(`identity-parsing: 写入 ${next.length} 条形状基线\n`);
    return;
  }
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

  const parsers = await scanParsers();
  if (parsers.length > 0) {
    process.stderr.write(`identity-parsing: ${parsers.length} 条规范解析器调用不在边界白名单\n`);
    for (const entry of parsers) process.stderr.write(`  ${entry.file}:${entry.line}: ${entry.text}\n`);
    process.exitCode = 1;
  }

  const shapes = await scanShapes();
  const shapeBaseline = await shapeBaselineOf();
  const addedShapes = addedOffenders(shapes, shapeBaseline);
  const staleShapes = staleBaseline(shapes, shapeBaseline);
  if (staleShapes.length > 0) {
    process.stderr.write(`identity-parsing: ${staleShapes.length} 条形状基线已失效，修复后请重写 baseline\n`);
  }
  if (addedShapes.length > 0) {
    process.stderr.write(`identity-parsing: ${addedShapes.length} 条新增形状推断\n`);
    for (const entry of addedShapes) {
      process.stderr.write(`  ${entry.file}:${entry.line}: [${entry.rule}] ${entry.text}\n`);
    }
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
