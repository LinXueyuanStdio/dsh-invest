/**
 * 旧 `.dsh-invest/chart.json` → `.dsh-invest/charts/{slug}/chart.json` 的一次性迁移。
 *
 * 三条决定，每条都对应一条真实的数据丢失路径：
 *
 * 1. **判据是「旧文件在 + 目标缺」**，不是「`charts/` 存在」。崩在 `mkdir` 之后、
 *    复制之前，或者用户先手建了一个空 `charts/`，这条判据都能在下次自愈；反过来
 *    判 `charts/` 会让旧图永远躺在原地、界面上却一张都看不见。
 * 2. **先复制、后归档**。移动是单点失败；复制成功之后再动原件，任何一步崩掉都只是
 *    留下一个多余文件，而不是少一份数据。
 * 3. **旧文件归档到 `legacy/`，不原地留着**。原地留着的话，旧版本插件会继续往
 *    `chart.json` 写，同一份数据有了两个「活的」副本；用户降级回来会看到一张过时
 *    的图并以为它是当前。归档之后降级的表现是「回到默认图」，至少不会骗人。
 *
 * @module dsh-invest/host/charts/migrate
 */

import { access, copyFile, mkdir, readdir, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { parseDocument } from '../document/shape.ts';
import type { ChartDocument } from '../../shared/document.ts';
import { slugify, uniqueSlug } from './slug.ts';
import type { Migration } from '../../shared/charts.ts';

export type { Migration } from '../../shared/charts.ts';

/** 图的存放目录。 */
export function chartsRoot(root: string): string {
  return join(root, '.dsh-invest', 'charts');
}

/** 归档目录（旧单图文件搬到这里，只读化石）。 */
export function legacyDir(root: string): string {
  return join(root, '.dsh-invest', 'legacy');
}

/** 旧的单图文件路径。 */
export function legacyFile(root: string): string {
  return join(root, '.dsh-invest', 'chart.json');
}

/** 文件是否存在（不区分权限错误：调用方只在「有没有」这个粒度上做决定）。 */
async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/** 目录下已有的子目录名（点开头的是回收站等内部目录，不参与重名判断）。 */
async function subdirs(path: string): Promise<string[]> {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map((entry) => entry.name);
  } catch {
    return [];
  }
}

/** 宽松解析失败时拿来兜底的空文档字段。 */
type LooseDoc = Pick<ChartDocument, 'symbol' | 'timeframe'> & { name?: string };

/** 尽力从旧文件里读出名字/标的；读不出来也要迁（内容原样搬走）。 */
function bestEffort(text: string): LooseDoc {
  try {
    const parsed = parseDocument(JSON.parse(text) as unknown);
    if (parsed.ok) {
      return {
        symbol: parsed.doc.symbol,
        timeframe: parsed.doc.timeframe,
        ...(parsed.doc.name === undefined ? {} : { name: parsed.doc.name }),
      };
    }
  } catch {
    /* 坏 JSON 也要迁：内容原样复制，slug 落到 chart */
  }
  return { symbol: '', timeframe: '' };
}

/**
 * 迁移旧单图文件（幂等）。
 * @param options - 工作区根与可选告警出口。
 * @returns 本次迁移的 slug 与来源；没有旧文件时 undefined。
 */
export async function migrateLegacy(options: {
  root: string;
  warn?: (message: string) => void;
}): Promise<Migration | undefined> {
  const from = legacyFile(options.root);
  if (!(await exists(from))) return undefined;
  // 读不出来（权限/磁盘）要响亮地失败：静默返回 undefined 会让界面以为「没有旧图」。
  const text = await readFile(from, 'utf8');
  const loose = bestEffort(text);
  if (loose.symbol === '') {
    options.warn?.(`旧 chart.json 解析不出 symbol，迁移后的 slug 用 name 或 chart：${from}`);
  }

  const root = chartsRoot(options.root);
  const base = slugify(loose.name ?? '') || slugify(`${loose.symbol} ${loose.timeframe}`);
  const seed = base === '' ? 'chart' : base;
  const taken = await subdirs(root);
  /*
   * 「目标目录在、但里面没有 chart.json」= 上一次崩在复制之前。这时必须**复用**那个
   * 目录，不能当成重名去挑 `-2`：否则每崩一次就多一张空图，而迁移永远补不上原来的。
   */
  const reusable = taken.includes(seed) && !(await exists(join(root, seed, 'chart.json')));
  const slug = reusable ? seed : uniqueSlug(base, taken);
  const target = join(root, slug);
  await mkdir(target, { recursive: true });

  const targetFile = join(target, 'chart.json');
  if (!(await exists(targetFile))) await copyFile(from, targetFile);
  const legacyBackup = `${from}.bak`;
  const targetBackup = `${targetFile}.bak`;
  if ((await exists(legacyBackup)) && !(await exists(targetBackup))) {
    await copyFile(legacyBackup, targetBackup);
  }

  const archive = legacyDir(options.root);
  await mkdir(archive, { recursive: true });
  await rename(from, join(archive, 'chart.json'));
  if (await exists(legacyBackup)) await rename(legacyBackup, join(archive, 'chart.json.bak'));

  return { slug, from };
}
