/**
 * 标的身份解析门禁：只拦**新增**的「把标的串拆回字段」。
 *
 * 判据来自 2026-12-05 的身份串审计：`VENUE[:MARKET]:TICKER` 的语法只在
 * `packages/dsh-invest/src/shared/invest/identity.ts` 里读一次。存量里的重复解析
 * 按「文件 + 行文本」记进 baseline，只减不增；每删掉一处就重写 baseline。
 *
 * 为什么按行文本而不是行号：行号会随文件增删漂移，行文本变了才说明这条违规
 * 真的变了。和 `scripts/gates/lint.mjs` 同一套思路。
 *
 * 判据分两档，避免把 provider 的上游符号语法（ccxt `BTC/USDT:USDT`、腾讯
 * `sh600519`）算进来：
 *  · `integrations/**` 只认 `instrumentId|instrument`，即本仓库自己的身份串；
 *  · 其它目录认 `instrumentId|instrument|symbol|ticker|code|raw|text`，覆盖
 *    Vela 串、旧文档与客户端投影。
 *
 * 用法：
 *   node scripts/gates/identity-parsing.mjs            # 新增违规 → 退出码 1
 *   node scripts/gates/identity-parsing.mjs --json     # 机器可读，给 tests/build 用
 *   node scripts/gates/identity-parsing.mjs --write    # 重写 baseline（修复/删除后）
 *   node scripts/gates/identity-parsing.mjs --templates        # 只看模板拼 identity
 *   node scripts/gates/identity-parsing.mjs --write-templates  # 重写模板基线
 *   node scripts/gates/identity-parsing.mjs --stale-allows     # 只查失效的解析器白名单
 *   node scripts/gates/identity-parsing.mjs --symbols          # 只看把结构拼成身份串的调用
 *   node scripts/gates/identity-parsing.mjs --stale-symbol-allows  # 只查失效的拼串白名单
 *
 * @module scripts/gates/identity-parsing
 */

import { execFileSync } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 仓库根：本文件在 `scripts/gates/`。 */
const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const BASELINE = join(ROOT, 'scripts/gates/identity-parsing-baseline.json');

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
  { file: 'packages/dsh-invest/src/host/watchlist/shape.ts', text: "const ref = parseInstrumentRef(instrumentId) ?? (typeof quoteId === 'string' ? parseInstrumentRef(quoteId) : undefined);", reason: '自选 v2 文件迁移到结构化标的' },
  { file: 'packages/dsh-invest/src/shared/invest/vela-symbol.ts', text: 'const parts = parseInstrumentRef(symbol, declared);', reason: 'Vela 只回传字符串' },
  { file: 'packages/dsh-invest/src/shared/invest/vela-symbol.ts', text: 'return (parseInstrumentRef(symbol, declared)?.ticker ?? symbol).trim();', reason: 'Vela 只回传字符串' },
  { file: 'packages/dsh-invest/src/shared/invest/vela-symbol.ts', text: 'const parts = parseInstrumentRef(text);', reason: 'Vela 只回传字符串' },
  { file: 'packages/dsh-invest/src/shared/invest/identity.ts', text: 'const parsed = parseInstrument(text);', reason: '唯一语法实现' },
  { file: 'packages/dsh-invest-canvas/src/client/cards/target.ts', text: 'const ref = parseInstrumentRef(text);', reason: '画布卡片的用户手输配置边界' },
  { file: 'packages/dsh-invest-watchlist/src/client/manual.ts', text: 'const parsed = parseInstrument(text);', reason: '自选手输边界' },
  { file: 'packages/dsh-invest/src/client/chart/prediction.ts', text: "return parseInstrument(symbol)?.venue ?? '';", reason: 'Vela 预测面板' },
];

/** 行文本归一化：重排空白/缩进不算新增调用。 */
function parserKey(file, text) {
  return `${file}\u0000${text.replace(/\s+/g, ' ').trim()}`;
}

/**
 * 白名单里已经找不到的条目。
 *
 * 白名单按「文件 + 行文本」记账，函数被删/搬走后那条就永远不会再命中；
 * 不检查的话它会一直占着位置，下一个人会以为这里还有一条合法边界。
 * @param {string} [root] - 扫描根（默认仓库根；测试用临时目录）。
 * @returns {Promise<Array<{ file: string, text: string, reason?: string }>>} 失效项。
 */
export async function staleParserAllows(root = ROOT) {
  const stale = [];
  for (const entry of PARSER_ALLOW) {
    let source;
    try {
      source = await readFile(join(root, entry.file), 'utf8');
    } catch {
      stale.push(entry);
      continue;
    }
    const wanted = parserKey(entry.file, entry.text);
    if (!source.split('\n').some((line) => parserKey(entry.file, line.trim()) === wanted)) {
      stale.push(entry);
    }
  }
  return stale;
}

const PARSER_KEYS = new Set(PARSER_ALLOW.map((entry) => parserKey(entry.file, entry.text)));

/** 把结构拼成 `VENUE[:MARKET]:TICKER` 的调用；只允许展示、诊断与输入回显。 */
const SYMBOL_CALL = /\binstrumentSymbolOf\s*\(/;

/** 允许的拼串调用：file + 归一化后的行文本 + 理由。 */
export const SYMBOL_ALLOW = [
  { file: 'packages/dsh-invest/src/host/script-market.ts', text: 'const tickerId = (ref: InstrumentParts) => instrumentSymbolOf(ref);', reason: 'Pine 主序列与跨标的 tickerid 必须保留市场轴' },
  { file: 'packages/dsh-invest-canvas/src/client/cards/target.ts', text: 'return instrumentSymbolOf({', reason: '编辑框回显' },
  { file: 'packages/dsh-invest/src/host/invest/router.ts', text: 'return instrumentSymbolOf({ ...target, venue: target.venue.trim().toLowerCase() });', reason: '诊断标签' },
  { file: 'packages/dsh-invest/src/shared/trading/types.ts', text: 'return instrumentSymbolOf({', reason: '人读标签' },
  { file: 'packages/dsh-invest-asset/src/client/format.ts', text: 'return instrumentSymbolOf({', reason: '人读标签' },
  { file: 'packages/dsh-invest/src/client/instrument/target.ts', text: 'return instrumentSymbolOf({', reason: '展示与遥测' },
  { file: 'packages/dsh-invest/src/client/chart/candle-overlay.ts', text: "line.dataset['symbol'] = instrumentSymbolOf(row);", reason: '测试钩子' },
];

const SYMBOL_KEYS = new Set(SYMBOL_ALLOW.map((entry) => parserKey(entry.file, entry.text)));

/**
 * 白名单里已经找不到的拼串调用。
 * @param {string} [root] - 扫描根（默认仓库根；测试用临时目录）。
 * @returns {Promise<Array<{ file: string, text: string, reason?: string }>>} 失效项。
 */
export async function staleSymbolAllows(root = ROOT) {
  const stale = [];
  for (const entry of SYMBOL_ALLOW) {
    let source;
    try {
      source = await readFile(join(root, entry.file), 'utf8');
    } catch {
      stale.push(entry);
      continue;
    }
    const wanted = parserKey(entry.file, entry.text);
    if (!source.split('\n').some((line) => parserKey(entry.file, line.trim()) === wanted)) {
      stale.push(entry);
    }
  }
  return stale;
}

/**
 * 白名单之外的「把结构拼成身份串」调用。
 * @param {string} [root] - 扫描根（默认仓库根；测试用临时目录）。
 * @returns {Promise<Array<{ file: string, line: number, text: string }>>} 违规项。
 */
export async function scanSymbolCalls(root = ROOT) {
  const offenders = [];
  for (const area of ['packages', 'integrations', 'apps']) {
    for (const file of await sourcesOf(join(root, area))) {
      const relativePath = relative(root, file).split('\\').join('/');
      const source = await readFile(file, 'utf8');
      const seen = new Set();
      for (const [index, line] of source.split('\n').entries()) {
        if (!SYMBOL_CALL.test(line)) continue;
        if (/^\s*(?:export\s+)?function\s+instrumentSymbolOf\b/.test(line)) continue;
        const text = line.trim();
        const key = parserKey(relativePath, text);
        /*
         * 白名单按「文件 + 行文本」记账，同文件再写一行一模一样的调用会借到同一条
         * 记录。同一文件同一文本出现第二次就算新增 —— 否则复制粘贴能绕过门禁。
         */
        if (SYMBOL_KEYS.has(key)) {
          if (seen.has(key)) {
            offenders.push({ file: relativePath, line: index + 1, text: `${text}  [重复调用]` });
            continue;
          }
          seen.add(key);
          continue;
        }
        offenders.push({ file: relativePath, line: index + 1, text });
      }
    }
  }
  return offenders;
}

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
  // market 是内部轴。CCXT 等上游 symbol 的协议语法仍在各包里读。
  if (/\b(?:marketType|marketKey|market)\s*\.\s*split\(\s*['"]-['"]/.test(line)) return true;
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
      const seen = new Set();
      for (const [index, line] of source.split('\n').entries()) {
        if (!PARSER_CALL.test(line)) continue;
        if (/^\s*(?:export\s+)?function\s+parseInstrument(?:Ref)?\b/.test(line)) continue;
        const text = line.trim();
        const key = parserKey(relativePath, text);
        if (PARSER_KEYS.has(key)) {
          if (seen.has(key)) {
            offenders.push({ file: relativePath, line: index + 1, text: `${text}  [重复调用]` });
            continue;
          }
          seen.add(key);
          continue;
        }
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
export async function scan(root = ROOT) {
  const files = [];
  for (const area of ['packages', 'integrations', 'apps']) {
    files.push(...await sourcesOf(join(root, area)));
  }
  const offenders = [];
  for (const file of files.sort()) {
    const relativePath = relative(root, file).split('\\').join('/');
    const source = await readFile(file, 'utf8');
    for (const [index, line] of source.split('\n').entries()) {
      if (!isOffender(relativePath, line)) continue;
      offenders.push({ file: relativePath, line: index + 1, text: line.trim(), reason: '' });
    }
  }
  return offenders;
}

/**
 * 读 baseline，缺失或损坏时中止。
 * @returns {Promise<Array<{ file: string, line: number, text: string, reason: string }>>}
 */
export async function baselineOf() {
  return JSON.parse(await readFile(BASELINE, 'utf8'));
}

/**
 * 新增的违规：baseline 里没有同文件同文本的条目。
 * @param {Awaited<ReturnType<typeof scan>>} offenders - 当前扫描。
 * @param {Awaited<ReturnType<typeof baselineOf>>} baseline - 基线。
 * @returns {Awaited<ReturnType<typeof scan>>} 新增项。
 */
export function addedOffenders(offenders, baseline) {
  // 每条例外只能使用一次，复制同一行也属于新增。
  const remaining = [...baseline];
  return offenders.filter(entry => {
    const index = remaining.findIndex(one => one.file === entry.file && one.text === entry.text && one.rule === entry.rule);
    if (index < 0) return true;
    remaining.splice(index, 1);
    return false;
  });
}

/**
 * 已失效的基线：文件里已经找不到同文本的行。
 * @param {Awaited<ReturnType<typeof scan>>} offenders - 当前扫描。
 * @param {Awaited<ReturnType<typeof baselineOf>>} baseline - 基线。
 * @returns {Awaited<ReturnType<typeof baselineOf>>} 失效项。
 */
export function staleBaseline(offenders, baseline) {
  return addedOffenders(baseline, offenders);
}

/* ── 第二类判据：按字符形状猜身份 ────────────────────────────────────
 *
 * 冒号判据只看「把串拆开」；同一个坏味道还有另一副面孔：直接看字符
 * 形状（`5` 开头就是沪市、`sh` 前缀就是上交所、`USDT` 后缀就是计价币）。这类
 * 解析在生产方**有结构字段**时同样不应该存在。
 *
 * 为什么只扫 packages 与 apps 的全部源码，再加 integration 的 src/client：
 * provider 的 host 侧读的是**上游符号语法**（新浪 `sh600519`、东财 `1.600519`、
 * 富途 `700.HK`），按 AGENTS.md 的微内核判据必须留在包内，不算本仓库的身份
 * 解析。integration 的 client 侧是应用层代码，照同一条规则判。
 */

/** 形状推断的基线：与冒号基线分开，因为两类的消解节奏不同。 */
const SHAPE_BASELINE = join(ROOT, 'scripts/gates/identity-shape-baseline.json');

/** 身份变量名；只在这些名字上判形状，避免误伤版本号、颜色这类字符串。 */
const SHAPE_ID = String.raw`(?:instrumentId|instrument|symbol|ticker|code|raw|text|bare|id)`;

/** 形状判据。每条都对应一种「用字符形状代替结构字段」的写法。 */
export const SHAPE_RULES = [
  {
    name: 'ashare-rule-copy',
    pattern: /\/\^(?:\(\?:)?(?:511\|513\|518|513\|511\|518|15\|16\|18|11\|12|159\\d|1[12]\\d\{4\}|5\\d\{5\})/,
  },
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
  {
    name: 'venue-prefix-slice',
    pattern: new RegExp(String.raw`(?:instrumentId|instrument|symbol|ticker)\s*\.\s*startsWith\(\s*['"][A-Za-z0-9_.-]+:`),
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
        // 只有这个纯领域模块拥有场内基金、交收和转债代码段，其他判据仍照常检查。
        if (rule.name === 'ashare-rule-copy' && relativePath === 'packages/dsh-invest/src/shared/market/ashare.ts') continue;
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
  return JSON.parse(await readFile(SHAPE_BASELINE, 'utf8'));
}

/* ── 第三类判据：用模板拼页面键 ─────────────────────────────────────
 *
 * 不透明 instrumentId 不从行情字段生成。Vela 和 Pine 的 tickerid 也只走各自出口。
 * 错误消息与展示标签不在此列。
 */

/** 模板拼身份的基线。 */
const TEMPLATE_BASELINE = join(ROOT, 'scripts/gates/identity-template-baseline.json');

// provider 可拼上游协议，但内部合约键只来自 identity。testing.ts 独立校验序列化结果。
const CONTRACT_KEY = /\breturn\s+`(?:(?:future|option)-\$\{|\$\{(?:contract\.)?margin\}-\$\{settle)/;
const TEMPLATE_ID = /\b(?:instrumentId|tickerid|symbol)\s*[:=]\s*`[^`]*\$\{[^}]*\}[^`]*:[^`]*\$\{/;

/**
 * 扫一遍模板拼页面键。
 * @param {string} [root] - 扫描根（默认仓库根；测试用临时目录）。
 * @returns {Promise<Array<{ file: string, line: number, text: string, rule: string }>>} 违规项。
 */
export async function scanTemplates(root = ROOT) {
  const offenders = [];
  for (const area of ['packages', 'integrations', 'apps']) {
    for (const file of await sourcesOf(join(root, area))) {
      const relativePath = relative(root, file).split('\\').join('/');
      const checkId = shapeAppliesTo(relativePath);
      const checkMarket = relativePath !== 'packages/dsh-invest/src/shared/invest/identity.ts'
        && relativePath !== 'packages/dsh-invest/src/testing.ts';
      const source = await readFile(file, 'utf8');
      for (const [index, line] of source.split('\n').entries()) {
        if (checkMarket && CONTRACT_KEY.test(line)) {
          offenders.push({ file: relativePath, line: index + 1, text: line.trim(), rule: 'template-market-key' });
        }
        if (!checkId || !TEMPLATE_ID.test(line)) continue;
        offenders.push({ file: relativePath, line: index + 1, text: line.trim(), rule: 'template-instrument-id' });
      }
    }
  }
  return offenders;
}

/**
 * 读模板拼串基线；不存在时空表。
 * @returns {Promise<Awaited<ReturnType<typeof scanTemplates>>>} 基线。
 */
export async function templateBaselineOf() {
  return JSON.parse(await readFile(TEMPLATE_BASELINE, 'utf8'));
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
  if (args.has('--templates')) {
    process.stdout.write(`${JSON.stringify(await scanTemplates(root))}\n`);
    return;
  }
  if (args.has('--stale-allows')) {
    process.stdout.write(`${JSON.stringify(await staleParserAllows(root))}\n`);
    return;
  }
  if (args.has('--symbols')) {
    process.stdout.write(`${JSON.stringify(await scanSymbolCalls(root))}\n`);
    return;
  }
  if (args.has('--stale-symbol-allows')) {
    process.stdout.write(`${JSON.stringify(await staleSymbolAllows(root))}\n`);
    return;
  }
  if (args.has('--json')) {
    process.stdout.write(JSON.stringify(await scan(root)) + '\n');
    return;
  }
  const checks = [
    ['--write', BASELINE, scan, baselineOf],
    ['--write-shapes', SHAPE_BASELINE, scanShapes, shapeBaselineOf],
    ['--write-templates', TEMPLATE_BASELINE, scanTemplates, templateBaselineOf],
  ];
  const writing = checks.some(([flag]) => args.has(flag));
  for (const [flag, path, inspect, read] of checks) {
    if (writing && !args.has(flag)) continue;
    const current = await inspect(root);
    const baseline = await read();
    const file = relative(ROOT, path).replaceAll('\\', '/');
    const base = process.env.IDENTITY_BASE_SHA;
    if (base) {
      if (!/^[a-f0-9]{40}$/.test(base)) throw new Error('无效的基线提交');
      const previous = JSON.parse(execFileSync('git', ['show', base + ':' + file], { cwd: ROOT, encoding: 'utf8' }));
      if (addedOffenders(baseline, previous).length) throw new Error(file + ' 只允许删除已有例外');
    }
    const added = addedOffenders(current, baseline);
    if (added.length) {
      for (const entry of added) process.stderr.write('新增身份违规 ' + entry.file + ':' + entry.line + ' ' + entry.text + '\n');
      process.exitCode = 1;
      continue;
    }
    if (writing) {
      if (root !== ROOT && root !== resolve(ROOT)) throw new Error('夹具不能写入仓库基线');
      const next = current.map(entry => ({
        ...entry, reason: baseline.find(one => one.file === entry.file && one.text === entry.text).reason,
      }));
      await writeFile(path, JSON.stringify(next, null, 2) + '\n', 'utf8');
      continue;
    }
    if (staleBaseline(current, baseline).length || baseline.some(entry => !entry.reason?.trim())) {
      process.stderr.write(file + ' 存在失效或未说明理由的条目，请核对 ' + flag + '\n');
      process.exitCode = 1;
    }
  }
  if (writing) return;

  const parsers = await scanParsers(root);
  if (parsers.length > 0) {
    process.stderr.write(`identity-parsing: ${parsers.length} 条规范解析器调用不在边界白名单\n`);
    for (const entry of parsers) process.stderr.write(`  ${entry.file}:${entry.line}: ${entry.text}\n`);
    process.exitCode = 1;
  }

  const staleAllows = await staleParserAllows(root);
  if (staleAllows.length > 0) {
    process.stderr.write(`identity-parsing: ${staleAllows.length} 条解析器白名单已失效，删掉对应条目\n`);
    for (const entry of staleAllows) process.stderr.write(`  ${entry.file}: ${entry.text}\n`);
    process.exitCode = 1;
  }

  const symbolCalls = await scanSymbolCalls(root);
  if (symbolCalls.length > 0) {
    process.stderr.write(`identity-parsing: ${symbolCalls.length} 条拼串调用不在出口白名单\n`);
    for (const entry of symbolCalls) process.stderr.write(`  ${entry.file}:${entry.line}: ${entry.text}\n`);
    process.exitCode = 1;
  }

  const staleSymbols = await staleSymbolAllows(root);
  if (staleSymbols.length > 0) {
    process.stderr.write(`identity-parsing: ${staleSymbols.length} 条拼串白名单已失效，删掉对应条目\n`);
    for (const entry of staleSymbols) process.stderr.write(`  ${entry.file}: ${entry.text}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
