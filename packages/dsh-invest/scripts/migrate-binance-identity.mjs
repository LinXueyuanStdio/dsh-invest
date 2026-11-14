/**
 * 一次性数据迁移：把旧 Binance venue/ticker 改写成合并身份后的写法。
 *
 * 这不是运行时兼容层 —— 核心已经不再认识 `binancefutures` / `binancecoinm` / `.P`。
 * 这个脚本只改**用户工作区里已有的文件**（图库与自选），改完就结束：
 *   BINANCEFUTURES:BTCUSDT  → BINANCE:linear-usdt:BTCUSDT
 *   BINANCE:BTCUSDT.P       → BINANCE:linear-usdt:BTCUSDT
 *   BINANCECOINM:BTCUSD_PERP→ BINANCE:BTCUSD_PERP
 *
 * 用法：
 *   node packages/dsh-invest/scripts/migrate-binance-identity.mjs <workspace...> [--dry-run]
 *
 * 默认只打印将要改的文件；加 `--write` 才落盘（原子写，原文件留 `.bak-identity`）。
 */

import { access, readdir, readFile, rename, copyFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

/** 旧字符串 → 新字符串；只认完整的 instrument 片段。 */
export function migrateInstrument(value) {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  let match = /^([A-Za-z0-9_-]+):(.+)$/.exec(text);
  if (match === null) return value;
  const venue = match[1].toUpperCase();
  let rest = match[2];
  if (venue === 'BINANCEFUTURES') {
    return `BINANCE:linear-usdt:${rest.replace(/\.P$/i, '')}`;
  }
  if (venue === 'BINANCECOINM') return `BINANCE:${rest}`;
  if (venue === 'BINANCE' && /\.P$/i.test(rest)) {
    return `BINANCE:linear-usdt:${rest.slice(0, -2)}`;
  }
  return value;
}

/** 递归改写对象里所有看起来像 instrument 的字符串（只动值，不动键）。 */
export function migrateValue(value) {
  if (typeof value === 'string') return migrateInstrument(value);
  if (Array.isArray(value)) return value.map((one) => migrateValue(one));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, migrateValue(one)]));
  }
  return value;
}

/** 解析 argv：目录 + 是否落盘。 */
export function parseArgs(argv) {
  const write = argv.includes('--write');
  const dirs = argv.filter((one) => !one.startsWith('--'));
  return { write, dirs: dirs.length === 0 ? ['.'] : dirs };
}

/** 收集一个工作区里的数据文件（图库 + 自选）。 */
export async function collectFiles(root) {
  const base = resolve(root, '.dsh-invest');
  const files = [];
  const charts = join(base, 'charts');
  let entries = [];
  try { entries = await readdir(charts, { withFileTypes: true }); } catch { entries = []; }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const file = join(charts, entry.name, 'chart.json');
    try { await access(file); files.push(file); } catch { /* 没有文档 */ }
  }
  const watchlist = join(base, 'watchlist.json');
  try { await access(watchlist); files.push(watchlist); } catch { /* 没有自选 */ }
  return files;
}

/** 原子写 + 首次改写留备份。 */
async function writeAtomic(file, text) {
  const backup = `${file}.bak-identity`;
  try { await access(backup); } catch { await copyFile(file, backup); }
  const temp = `${file}.tmp-${process.pid}`;
  await writeFile(temp, text);
  await rename(temp, file);
}

/** CLI 入口。 */
async function main() {
  const { write, dirs } = parseArgs(process.argv.slice(2));
  let changed = 0;
  for (const root of dirs) {
    for (const file of await collectFiles(root)) {
      let parsed;
      try { parsed = JSON.parse(await readFile(file, 'utf8')); } catch {
        console.warn(`跳过（不是 JSON）: ${file}`);
        continue;
      }
      const next = migrateValue(parsed);
      if (JSON.stringify(next) === JSON.stringify(parsed)) continue;
      changed += 1;
      console.log(`${write ? '改写' : '将改写'}: ${file}`);
      if (write) await writeAtomic(file, `${JSON.stringify(next, null, 2)}\n`);
    }
  }
  console.log(`${write ? '已改写' : '需要改写'} ${changed} 个文件。${write ? '' : ' 加 --write 落盘。'}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
