/**
 * 重复代码门禁：jscpd 的**重复行总数**与 `scripts/duplication-baseline.json` 对齐。
 *
 * 为什么用绝对值而不是百分比：删掉一段不重复的代码会让百分比上升，但那不是新增
 * 重复；重复行总数只随"真的复制了代码"变化。阈值固定为参照项目同款
 * （60 tokens / 6 行），否则清单会随参数漂移。
 *
 * 为什么涨了和降了都失败：只拦"涨"会让基线永远停在历史最高点，别人把重复修掉
 * 之后又抄回来也发现不了。降了就跑一次 `--update` 收紧，跟 lint baseline 同一个
 * 纪律：清单只减不增。
 *
 * 用法：
 *   pnpm run duplication
 *   pnpm run duplication:update-baseline
 *
 * @module scripts/duplication
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = join(ROOT, 'scripts/duplication-baseline.json');
const JSCPD = join(ROOT, 'node_modules/jscpd/run-jscpd.js');
const SCOPE = ['packages', 'integrations', 'apps'];
const MIN_TOKENS = 60;
const MIN_LINES = 6;
const IGNORE = [
  '**/tests/**',
  '**/node_modules/**',
  '**/*.generated.ts',
  '**/lib/**',
  '**/dist/**',
].join(',');

const update = process.argv.includes('--update');

const output = mkdtempSync(join(tmpdir(), 'dsh-jscpd-'));
let report;
try {
  const result = spawnSync(process.execPath, [
    JSCPD,
    '--min-tokens', String(MIN_TOKENS),
    '--min-lines', String(MIN_LINES),
    '--format', 'typescript,tsx',
    '--mode', 'mild',
    '--reporters', 'json',
    '--output', output,
    '--absolute',
    '--no-colors',
    '--no-tips',
    '--ignore', IGNORE,
    ...SCOPE,
  ], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error !== undefined) throw result.error;
  const file = join(output, 'jscpd-report.json');
  if (!existsSync(file)) {
    process.stderr.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
    process.stderr.write(`duplication: jscpd 没有产出报告（退出码 ${result.status}）。\n`);
    process.exit(2);
  }
  report = JSON.parse(readFileSync(file, 'utf8'));
} finally {
  rmSync(output, { recursive: true, force: true });
}

const total = report.statistics.total;
const duplicatedLines = total.duplicatedLines;
const percentage = ((duplicatedLines / Math.max(1, total.lines)) * 100).toFixed(2);

/** 报告里的绝对路径 → 仓库相对路径。 */
function shortPath(absolute) {
  const rel = relative(ROOT, absolute);
  return rel.startsWith('..') ? absolute : rel;
}

/** 按行数从大到小列出重复块，用于失败时指路。 */
function topClones(limit = 10) {
  return [...report.duplicates]
    .sort((a, b) => b.lines - a.lines)
    .slice(0, limit)
    .map((clone) =>
      `  ${shortPath(clone.firstFile.name)}:${clone.firstFile.startLoc.line}`
      + ` ↔ ${shortPath(clone.secondFile.name)}:${clone.secondFile.startLoc.line}`
      + ` (${clone.lines} 行)`);
}

if (update) {
  writeFileSync(BASELINE, `${JSON.stringify({
    note: '重复行基线；只减不增。收紧或上调都用 pnpm run duplication:update-baseline，并在提交信息里说明原因。',
    minTokens: MIN_TOKENS,
    minLines: MIN_LINES,
    scope: SCOPE,
    duplicatedLines,
    clones: total.clones,
    lines: total.lines,
    recordedAt: new Date().toISOString().slice(0, 10),
  }, null, 2)}\n`);
  process.stdout.write(`duplication: baseline 已更新为 ${duplicatedLines} 行（${total.clones} 处克隆，占 ${percentage}%）。\n`);
  process.exit(0);
}

const baseline = existsSync(BASELINE)
  ? JSON.parse(readFileSync(BASELINE, 'utf8'))
  : undefined;
if (baseline === undefined) {
  process.stdout.write('duplication: 没有 baseline。确认当前数字后跑 `pnpm run duplication:update-baseline`。\n');
  process.stdout.write(`duplication: 当前 ${duplicatedLines} 行重复（${total.clones} 处，占 ${percentage}%）。\n`);
  process.exit(1);
}

const delta = duplicatedLines - baseline.duplicatedLines;
process.stdout.write(
  `duplication: ${duplicatedLines} 行重复（${total.clones} 处，占 ${percentage}%），`
  + `baseline ${baseline.duplicatedLines} 行。\n`,
);

if (delta > 0) {
  process.stdout.write(`duplication: 新增 ${delta} 行重复。最大的几处：\n`);
  for (const line of topClones()) process.stdout.write(`${line}\n`);
  process.stdout.write('duplication: 抽公共实现，或者说明为什么这份重复是必须的（协议文本/数据表）。\n');
  process.exit(1);
}
if (delta < 0) {
  process.stdout.write(
    `duplication: 比 baseline 少了 ${-delta} 行。跑 \`pnpm run duplication:update-baseline\` 收紧清单，`
    + '否则下次抄回来不会失败。\n',
  );
  process.exit(1);
}
process.exit(0);
