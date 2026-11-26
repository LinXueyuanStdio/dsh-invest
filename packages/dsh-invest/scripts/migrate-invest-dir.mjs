/**
 * 一次性目录迁移：`.dsh-invest/` → `.dsh/invest/`。
 *
 * 这不是运行时兼容层 —— 核心已经只认 `.dsh/invest/`。这个脚本只搬**盘上已有的
 * 旧目录**，搬完就结束：
 *   <workspace>/.dsh-invest        → <workspace>/.dsh/invest
 *   ~/.dsh-invest                  → $DSH_HOME/invest（默认 ~/.dsh/invest）
 *
 * 用法：
 *   node packages/dsh-invest/scripts/migrate-invest-dir.mjs <workspace...> [--home] [--write]
 *
 * 默认只打印计划；加 `--write` 才落盘。目标目录已存在时按条目合并：同名文件不覆盖，
 * 两边都留着并在报告里列为冲突；搬空的旧目录会被删掉。
 */

import { cp, mkdir, readdir, rename, rm, rmdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

/** 旧的数据根名（相对工作区）。 */
export const LEGACY_DIR = '.dsh-invest';

/** 新的数据根（相对工作区）。 */
export const INVEST_SEGMENTS = ['.dsh', 'invest'];

/**
 * 全局投资 home：与 lake / logs / hosts 同一个 `$DSH_HOME`。
 * @param env - 读 `DSH_HOME` 的环境；缺省是进程环境。
 * @returns 绝对路径。
 */
export function globalInvestDir(env = process.env) {
  return join(env.DSH_HOME ?? join(homedir(), '.dsh'), 'invest');
}

async function exists(path) {
  try { await stat(path); return true; } catch { return false; }
}

async function isDirectory(path) {
  try { return (await stat(path)).isDirectory(); } catch { return false; }
}

/**
 * 列出把 source 合进 target 需要搬的条目。
 *
 * 目录对目录要往下走（目标里可能已经有同名的 `lake/` 或 `charts/`）；其余同名一律
 * 算冲突 —— 覆盖任何一边都等于替用户做删除决定。
 * @param source - 旧目录。
 * @param target - 新目录。
 * @returns `{ moves, conflicts }`；`moves` 按父先子后排列。
 */
export async function planMerge(source, target) {
  const moves = [];
  const conflicts = [];
  let entries;
  try { entries = await readdir(source, { withFileTypes: true }); } catch { return { moves, conflicts }; }
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const from = join(source, entry.name);
    const to = join(target, entry.name);
    if (!(await exists(to))) {
      moves.push({ from, to, directory: entry.isDirectory() });
      continue;
    }
    if (entry.isDirectory() && await isDirectory(to)) {
      const nested = await planMerge(from, to);
      moves.push(...nested.moves);
      conflicts.push(...nested.conflicts);
      continue;
    }
    conflicts.push({ from, to });
  }
  return { moves, conflicts };
}

/** 跨设备的回退：先整份复制，成功后才删源。 */
async function movePath(from, to) {
  await mkdir(dirname(to), { recursive: true });
  try {
    await rename(from, to);
  } catch (error) {
    if (error?.code !== 'EXDEV') throw error;
    await cp(from, to, { recursive: true, errorOnExist: true, force: false });
    await rm(from, { recursive: true, force: true });
  }
}

/** 搬完把空的旧目录收掉；还有冲突留下的条目就原地不动。 */
async function pruneEmpty(directory) {
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (entry.isDirectory()) await pruneEmpty(join(directory, entry.name));
  }
  const left = await readdir(directory).catch(() => []);
  if (left.length === 0) await rmdir(directory).catch(() => undefined);
}

/**
 * 迁移一个旧根。
 * @param source - 旧目录。
 * @param target - 新目录。
 * @param write - false 只出计划。
 * @returns 该根的迁移报告。
 */
export async function migrateOne(source, target, write) {
  const present = await exists(source);
  const { moves, conflicts } = present
    ? await planMerge(source, target)
    : { moves: [], conflicts: [] };
  if (write && present) {
    for (const move of moves) await movePath(move.from, move.to);
    await pruneEmpty(source);
  }
  return { source, target, present, moves, conflicts };
}

/**
 * 迁移工作区与（可选）全局 home。
 * @param options - 工作区根、是否搬 home、是否落盘。
 * @returns 每个根的迁移报告。
 */
export async function migrateInvestDir({ roots = ['.'], home = false, write = false, env = process.env } = {}) {
  const reports = [];
  for (const root of roots) {
    const base = resolve(root);
    reports.push(await migrateOne(join(base, LEGACY_DIR), join(base, ...INVEST_SEGMENTS), write));
  }
  if (home) {
    reports.push(await migrateOne(join(homedir(), LEGACY_DIR), globalInvestDir(env), write));
  }
  return reports;
}

/** 解析 argv：工作区目录 + 两个开关。 */
export function parseArgs(argv) {
  return {
    write: argv.includes('--write'),
    home: argv.includes('--home'),
    roots: argv.filter((one) => !one.startsWith('--')),
  };
}

function printReport(report, write) {
  const verb = write ? '已搬' : '将搬';
  if (!report.present) {
    console.log(`${report.source} 不存在，跳过。`);
    return;
  }
  for (const move of report.moves) console.log(`${verb}: ${move.from} → ${move.to}`);
  for (const conflict of report.conflicts) {
    console.log(`冲突（两边都保留）: ${conflict.from} 与 ${conflict.to}`);
  }
  console.log(`${verb} ${report.moves.length} 项 → ${report.target}；冲突 ${report.conflicts.length} 项。`);
}

/** CLI 入口。 */
async function main() {
  const options = parseArgs(process.argv.slice(2));
  const roots = options.roots.length === 0 ? ['.'] : options.roots;
  const reports = await migrateInvestDir({ roots, home: options.home, write: options.write });
  for (const report of reports) printReport(report, options.write);
  if (!options.write) console.log('加 --write 落盘。');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
