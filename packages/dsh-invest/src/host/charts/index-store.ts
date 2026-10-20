/**
 * `.dsh-invest/charts/index.json`：开着哪些 tab、当前是哪一个。
 *
 * 与 `chart.json` 刻意不同的三条纪律，理由是同一条：**它是可重建的投影**。
 *  · 坏了当没有（读失败/版本不认识 → undefined），而不是当损坏去抢救；
 *  · 不建 `.bak`（可重建的数据不值得两条备份纪律）；
 *  · 不设 CAS（冲突最坏是「关掉的 tab 又出现了」，不值得为此制造第二种提交失败）。
 *
 * 写入仍是「临时文件 → fsync → rename」：半份 JSON 会让下次启动读到一个假的
 * 「一张图都没开」，而修复它要用户重新点一遍。
 *
 * @module dsh-invest/host/charts/index-store
 */

import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isValidSlug } from './slug.ts';

/** 索引文档。`open` 的顺序就是标签顺序。 */
export interface ChartIndex {
  schemaVersion: 1;
  open: string[];
  active: string | null;
}

/** 空索引：一张图都没打开。 */
export const EMPTY_INDEX: ChartIndex = { schemaVersion: 1, open: [], active: null };

/** 只有普通对象才算对象。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 校验一份不可信的索引。
 * @param raw - 任何 JSON 值。
 * @returns 合法时返回归一化后的索引；不合法返回 undefined（调用方当「没有索引」）。
 */
export function parseIndex(raw: unknown): ChartIndex | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw.schemaVersion !== 1) return undefined;
  if (!Array.isArray(raw.open)) return undefined;
  const open: string[] = [];
  for (const entry of raw.open) {
    // 索引来自磁盘，可能是手改过的；非法 slug 一律丢掉，别让它进列表。
    if (typeof entry !== 'string' || !isValidSlug(entry)) continue;
    if (!open.includes(entry)) open.push(entry);
  }
  const active = typeof raw.active === 'string' && open.includes(raw.active) ? raw.active : null;
  return { schemaVersion: 1, open, active };
}

/**
 * 读索引。文件不存在/读不了/内容不认，一律 undefined。
 * @param file - `index.json` 的完整路径。
 * @returns 索引，或 undefined。
 */
export async function readIndex(file: string): Promise<ChartIndex | undefined> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch {
    return undefined;
  }
  try {
    return parseIndex(JSON.parse(text) as unknown);
  } catch {
    return undefined;
  }
}

/**
 * 原子写索引（临时文件 → fsync → rename）。
 * @param file - `index.json` 的完整路径。
 * @param index - 要写的索引。
 */
export async function writeIndex(file: string, index: ChartIndex): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${randomUUID()}`;
  const handle = await open(tmp, 'w');
  try {
    await handle.writeFile(`${JSON.stringify(index, null, 2)}\n`, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await rename(tmp, file);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}
