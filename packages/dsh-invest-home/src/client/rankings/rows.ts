/**
 * 把 dataset 载荷折成 `RankingRow`：点路径取值、normalize、排序、行 key。
 *
 * @module dsh-invest-home/client/rankings/rows
 */

import { rankingSeedOf, validRankingId } from '../../shared/rankings.ts';
import { asRecord } from '../services.ts';
import type { RankingEntry, RankingInstrument, RankingRow } from './types.ts';

/** 点路径取值；任一段不是对象就返回 undefined。 */
function readPath(value: unknown, path: string): unknown {
  let current = value;
  for (const part of path.split('.')) {
    const record = asRecord(current);
    if (record === null) return undefined;
    current = record[part];
  }
  return current;
}

function textOf(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

function valueOf(value: unknown): string | number | null {
  if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) return value;
  return null;
}

function instrumentOf(
  row: Readonly<Record<string, unknown>>,
  entry: RankingEntry,
): RankingInstrument | undefined {
  if (entry.instrumentOf === undefined) return undefined;
  try {
    const result = entry.instrumentOf(row);
    return result !== undefined && typeof result.id === 'string' && result.id !== ''
      ? result
      : undefined;
  } catch {
    return undefined;
  }
}

function compare(left: unknown, right: unknown): number {
  const leftNumber = typeof left === 'number' ? left : typeof left === 'string' ? Number(left) : Number.NaN;
  const rightNumber = typeof right === 'number' ? right : typeof right === 'string' ? Number(right) : Number.NaN;
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return leftNumber - rightNumber;
  if (left === undefined || left === null) return right === undefined || right === null ? 0 : 1;
  if (right === undefined || right === null) return -1;
  return String(left).localeCompare(String(right));
}

/**
 * 折行。
 * @param value - dataset 载荷。
 * @param entry - 榜单描述符。
 * @returns 已排序、带 key 的行。缺数组或整批解析失败返回 undefined，主动过滤仍可得到空榜。
 */
export function rowsOf(value: unknown, entry: RankingEntry): readonly RankingRow[] | undefined {
  const items = readPath(value, entry.itemsPath ?? 'items');
  if (!Array.isArray(items)) return undefined;
  const builtin = rankingSeedOf(entry.id);
  const records: Array<{ readonly row: Readonly<Record<string, unknown>>; readonly id: string }> = [];
  let filtered = 0;
  items.forEach((item) => {
    const raw = asRecord(item);
    if (raw === null) return;
    let row: Readonly<Record<string, unknown>> = raw;
    if (entry.normalize !== undefined) {
      try {
        const next = entry.normalize(raw);
        if (next === undefined) {
          filtered++;
          return;
        }
        row = next;
      } catch {
        return;
      }
    }
    const value = readPath(row, entry.row.idPath);
    if (builtin && !validRankingId(value, builtin)) return;
    const id = textOf(value);
    if (id !== undefined) records.push({ row, id });
  });
  if (!records.length && filtered < items.length) return undefined;
  if (entry.sort !== undefined) {
    const { by, dir } = entry.sort;
    records.sort((left, right) => {
      const order = compare(readPath(left.row, by), readPath(right.row, by));
      return dir === 'desc' ? -order : order;
    });
  }
  return records.map(({ row, id }, index) => {
    const values: Record<string, string | number | null> = {};
    for (const column of entry.columns) values[column.key] = valueOf(readPath(row, column.path));
    const name = textOf(readPath(row, entry.row.namePath)) ?? id;
    const code = entry.row.codePath === undefined ? undefined : textOf(readPath(row, entry.row.codePath));
    const subtitle = entry.row.subtitlePath === undefined
      ? undefined
      : textOf(readPath(row, entry.row.subtitlePath));
    const instrument = instrumentOf(row, entry);
    return {
      key: `${id}#${index}`,
      name,
      ...(code === undefined ? {} : { code }),
      ...(subtitle === undefined ? {} : { subtitle }),
      values,
      ...(instrument === undefined ? {} : { instrument }),
    };
  });
}
