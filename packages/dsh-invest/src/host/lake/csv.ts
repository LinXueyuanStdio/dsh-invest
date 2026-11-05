/**
 * 湖里两份**人工可编辑** CSV 的最小读写。
 *
 * 只按**单行**解析：缺口台账与交易日历都是一行一记录，支持跨行引号字段的代价是
 * 「无法解析的行」不能再原样保留 —— 而原样保留正是用户手改这两份文件的前提。
 * 于是引号不闭合、引号出现在字段中间、列数不对，统统算「无法解析」，由调用方原样写回。
 *
 * @module dsh-invest/host/lake/csv
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** 把一个 CSV 行拆成字段；无法解析返回 `undefined`（调用方原样保留该行）。 */
export function splitCsvLine(line: string): string[] | undefined {
  const fields: string[] = [];
  let current = '';
  let quoted = false;
  let sawQuote = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"') {
      // 引号只能开在字段开头；`a"b"` 这种手写残行不猜它想表达什么。
      if (sawQuote || current.trim() !== '') return undefined;
      sawQuote = true;
      quoted = true;
      current = '';
      continue;
    }
    if (char === ',') {
      fields.push(current.trim());
      current = '';
      sawQuote = false;
      continue;
    }
    current += char;
  }
  if (quoted) return undefined;
  fields.push(current.trim());
  return fields;
}

/** 一个字段的 CSV 形式：含逗号/引号/换行或首尾空白时加引号。 */
export function csvField(value: string): string {
  if (value === '') return '';
  if (/[",\r\n]/.test(value) || value !== value.trim()) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** 把若干字段拼成一行。 */
export function csvOf(fields: readonly string[]): string {
  return fields.map(csvField).join(',');
}

/** 这一行是不是表头（逐字段比较，大小写不敏感）。 */
export function isCsvHeader(line: string, columns: readonly string[]): boolean {
  const fields = splitCsvLine(line);
  if (fields === undefined || fields.length !== columns.length) return false;
  return fields.every((field, index) => field.toLowerCase() === columns[index]!.toLowerCase());
}

/** 读一个文本文件的非空行；文件不存在返回 `undefined`（不是错误）。 */
export async function readCsvLines(path: string): Promise<string[] | undefined> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw error;
  }
  return text.split(/\r?\n/).filter((line) => line.trim() !== '');
}

/** 原子写（同目录临时文件 + rename）；父目录不存在时先建。 */
export async function writeCsvLines(path: string, lines: readonly string[]): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmp, `${lines.join('\n')}\n`, 'utf8');
  await rename(tmp, path);
}

/** `YYYY-MM-DD` 是否是一个真实存在的日期。 */
export function isDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'ENOENT';
}
