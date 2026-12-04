/**
 * 人民银行社会融资规模增量表（Excel）的纯解析。
 *
 * 上游是 `.xls`（BIFF8，2021 年）或 `.xlsx`（OOXML，2022 年起）；两种都交给 SheetJS。
 * 这里不碰网络：字节 → 行对象，`datasets.ts` 负责三级跳取数与错误分类。
 *
 * @module dsh-invest-provider-pbc/host/parse
 */

import * as XLSX from 'xlsx';
import type { SocialFinancingRow } from '../shared/datasets.ts';

/** 数据面错误码（核心按 `code` 折成客户端错误码）。 */
export class PbcError extends Error {
  readonly code: 'bad-args' | 'not-covered' | 'rate-limited' | 'upstream-error';

  constructor(code: 'bad-args' | 'not-covered' | 'rate-limited' | 'upstream-error', message: string) {
    super(message);
    this.name = 'PbcError';
    this.code = code;
  }
}

/** 现行版式的 12 列表头。换了一列就整表不可信 —— 宁可报错，不要错列。 */
export const HEADER = [
  '月份', '社会融资规模增量', '人民币贷款', '外币贷款（折合人民币）', '委托贷款', '信托贷款',
  '未贴现银行承兑汇票', '企业债券', '政府债券', '非金融企业境内股票融资',
  '存款类金融机构资产支持证券', '贷款核销',
] as const;

/** 表头那一行往下 3 行才是第一行数据（第 2 行英文表头、第 3 行单位说明）。 */
const DATA_OFFSET = 3;

/** 单元格文本：去掉所有空白（含 NBSP）；空单元格是空串。 */
function textOf(cell: unknown): string {
  if (cell === undefined || cell === null) return '';
  return String(cell).replace(/\s+/g, '');
}

/** 数值单元格：空 / 非有限数都是缺失，不是 0。 */
export function numberOf(cell: unknown): number | undefined {
  if (typeof cell === 'number') return Number.isFinite(cell) ? cell : undefined;
  if (typeof cell !== 'string') return undefined;
  const text = cell.trim();
  if (text === '' || text === '-') return undefined;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * 月份单元格 → 年与月。
 *
 * Excel 会把 `2026.10` 存成浮点 `2026.1`（尾零被吃掉），与「1 月」写成 `2026.01`
 * 的数字形态只差一个字符。判据是小数位的位数：**单个小数位必然是被吃掉尾零的
 * x0 月**（`.1` → 10），两位小数按原值（`.01` → 1）。上游不会把 1 月写成 `2026.1`。
 * @param cell - 月份单元格。
 * @returns 解析出的年月；不是月份单元格时 undefined。
 */
export function monthOf(cell: unknown): { year: number; month: number } | undefined {
  const text = cell === undefined || cell === null ? '' : String(cell).trim();
  const match = /^(\d{4})\.(\d{1,2})$/.exec(text);
  if (match === null) return undefined;
  const digits = match[2] ?? '';
  const month = digits.length === 1 ? Number(digits) * 10 : Number(digits);
  if (month < 1 || month > 12) return undefined;
  return { year: Number(match[1]), month };
}

/** 一行是否就是「月份」表头行。 */
function isHeaderRow(row: readonly unknown[]): boolean {
  return textOf(row[0]) === HEADER[0];
}

/** 表头行的 12 个单元格必须与 {@link HEADER} 逐列一致。 */
function checkHeader(row: readonly unknown[]): void {
  const actual = HEADER.map((_, at) => textOf(row[at]));
  if (actual.some((cell, at) => cell !== HEADER[at])) {
    throw new PbcError('upstream-error', '人民银行社会融资规模增量表的表头变了，不能按原列序解析。');
  }
}

/** 一行里某个分项；缺失就是表结构变了。 */
function valueOf(row: readonly unknown[], at: number, month: string): number {
  const parsed = numberOf(row[at]);
  if (parsed === undefined) {
    throw new PbcError('upstream-error', `人民银行 ${month} 那一行缺第 ${at + 1} 列，表结构可能变了。`);
  }
  return parsed;
}

/**
 * 解析一份社会融资规模增量表，只保留目标年份。
 *
 * 工作簿底部可能附「表1：2017 年以来各月…」历史区；历史区里的年份不等于目标年份，
 * 按年份过滤即可丢掉。未发布月份只有「月份」有值、其余整行空，必须丢掉 ——
 * 否则调用方会把 12 行当成 12 个月的真数据。
 *
 * @param bytes - xls / xlsx 原始字节。
 * @param year - 目标年份（解析前已校验 ≥ {@link FIRST_SUPPORTED_YEAR}）。
 * @returns 按月份升序的行；没有已发布月份时是空数组。
 * @throws PbcError `upstream-error` 当文件不可解析或表结构变了。
 */
export function parseSocialFinancing(bytes: Uint8Array, year: number): SocialFinancingRow[] {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, { type: 'array' });
  } catch (error) {
    throw new PbcError('upstream-error', `人民银行社会融资规模增量表不是可解析的 Excel：${String(error)}`);
  }
  const name = workbook.SheetNames[0];
  const sheet = name === undefined ? undefined : workbook.Sheets[name];
  if (sheet === undefined) throw new PbcError('upstream-error', '人民银行社会融资规模增量表没有工作表。');

  let rows: unknown[][];
  try {
    rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: null, raw: true });
  } catch (error) {
    throw new PbcError('upstream-error', `人民银行社会融资规模增量表读取失败：${String(error)}`);
  }

  const headerAt = rows.findIndex((row) => Array.isArray(row) && isHeaderRow(row));
  if (headerAt < 0) {
    throw new PbcError('upstream-error', '人民银行社会融资规模增量表里没有「月份」表头行（2021 年起的现行版式）。');
  }
  checkHeader(rows[headerAt] ?? []);

  const out: SocialFinancingRow[] = [];
  for (const row of rows.slice(headerAt + DATA_OFFSET)) {
    if (!Array.isArray(row)) continue;
    const month = monthOf(row[0]);
    if (month === undefined) continue;
    // 底部历史区（表1：2017 年以来各月…）属于别的年份，只保留目标年份。
    if (month.year !== year) continue;
    const total = numberOf(row[1]);
    // 未发布月份：月份在，整行为空；不是 0。
    if (total === undefined) continue;
    const label = `${year}-${String(month.month).padStart(2, '0')}`;
    out.push({
      month: label,
      total,
      rmbLoans: valueOf(row, 2, label),
      fxLoans: valueOf(row, 3, label),
      entrustedLoans: valueOf(row, 4, label),
      trustLoans: valueOf(row, 5, label),
      undiscountedAcceptance: valueOf(row, 6, label),
      corporateBonds: valueOf(row, 7, label),
      governmentBonds: valueOf(row, 8, label),
      equityFinancing: valueOf(row, 9, label),
      absByDepository: valueOf(row, 10, label),
      loansWrittenOff: valueOf(row, 11, label),
    });
  }
  out.sort((left, right) => left.month.localeCompare(right.month));
  return out;
}
