/**
 * 用户自建 CSV 的解析器(C 类数据源的第一种载体)。
 *
 * ## 列契约
 *
 * ```csv
 * eventTime,open,high,low,close,volume
 * 2020-01-02,100.1,101,99.5,100.8,123456
 * 2020-01-03,100.8,102,100.2,101.5,110000
 * ```
 *
 * - 表头**必须**含 `eventTime` 与 `open` / `high` / `low` / `close`(Bar 的必填列);
 * - 其余可用列是 `volume` / `amount` / `openInterest`;
 * - **未知列报错,不忽略**。忽略的后果是"我明明写了 amount 这一列,界面却一直是空的",
 *   而那个错误在排查时会被归咎于界面 —— 一次静默丢弃的成本远高于一次立刻报错。
 *
 * ## 刻意不支持的东西
 *
 * - **引号转义**:不支持。数字与时间戳里不会出现逗号,而支持**半套** CSV 转义
 *   (引号、字段内换行、双写引号)比不支持更糟:它会让人以为这是一个通用 CSV 读器。
 *   真需要时把文件预处理成这个形状,或者写一个新的 provider。
 * - **本地时间**:`eventTime` 只接受 epoch 毫秒,或 `YYYY-MM-DD` / 带 `Z` 的 ISO-8601。
 *   接受本地时间会让同一份文件在不同机器上解析出不同的历史。
 *
 * @module dsh-invest/host/providers/csv
 */

import type { Bar } from '../../shared/market/series.ts';
import type { DataField } from '../../shared/market/coverage.ts';
import { epochMs, type EpochMs } from '../../shared/market/time.ts';

/** `Bar` 的必填列 —— 表头少了任何一列都不构成一份可用的序列。 */
const REQUIRED_COLUMNS = ['eventTime', 'open', 'high', 'low', 'close'] as const;

/** 可用列(对应 `Bar` 上的可选字段)。 */
const OPTIONAL_COLUMNS = ['volume', 'amount', 'openInterest'] as const;

/** 可用列的完整集合,用于错误消息。 */
const KNOWN_COLUMNS: readonly string[] = [...REQUIRED_COLUMNS, ...OPTIONAL_COLUMNS];

/** 只接受 `YYYY-MM-DD`,或带 `Z` 的 ISO-8601。 */
const DATE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z)?$/;

/** 抛一条带行号的解析失败。 */
function fail(line: number, detail: string): never {
  throw new TypeError(`第 ${line} 行:${detail}`);
}

/**
 * 把 `eventTime` 单元格解析成时间戳。
 *
 * `2020-13-01` 与 `2020-02-31` 这类"格式对、日期不存在"的输入由 `Date.parse`
 * 返回 `NaN` 拦下 —— 而库里对不存在的日期做**归一化**(2 月 31 日变成 3 月 2 日)
 * 是更糟的失败形态:它会静默改掉用户的历史。
 * @param raw - 单元格内容。
 * @param line - 行号(只用于消息)。
 * @returns 时间戳。
 */
function parseEventTime(raw: string, line: number): EpochMs {
  if (/^\d+$/.test(raw)) return epochMs(Number(raw));
  if (!DATE_RE.test(raw)) {
    fail(line, `eventTime ${JSON.stringify(raw)} 既不是 epoch 毫秒,也不是 YYYY-MM-DD 或带 Z 的 ISO-8601`);
  }
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) fail(line, `eventTime ${JSON.stringify(raw)} 不是一个真实存在的时刻`);
  return epochMs(parsed);
}

/** 按逗号切一行并剪掉两端空白。 */
function splitRow(line: string): readonly string[] {
  return line.split(',').map((cell) => cell.trim());
}

/**
 * 解析一份 bar CSV。
 *
 * 行序无关:结果**按 `eventTime` 升序** —— `SeriesResult` 就是这么承诺的,
 * 而让每个消费方各排一次序迟早会有人忘。
 * @param text - 文件内容。
 * @param expected - 这次读取需要哪些字段。文件缺了其中任何一个都要报错:
 *   否则那几列会静默为 `undefined`,而"这一列是空的"与"这个源不提供这一列"是两件事。
 * @returns K 线数组,按时间升序。
 */
export function parseBarCsv(text: string, expected: readonly DataField[]): readonly Bar[] {
  const lines = text.split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.trim() !== '');
  if (lines.length === 0) fail(1, '文件是空的(至少要有表头)');

  const header = splitRow(lines[0] as string);
  for (const column of REQUIRED_COLUMNS) {
    if (!header.includes(column)) fail(1, `表头缺少必需的列 ${column}`);
  }
  for (const column of header) {
    if (!KNOWN_COLUMNS.includes(column)) {
      fail(1, `表头有未知的列 ${JSON.stringify(column)}(可用:${KNOWN_COLUMNS.join(',')})`);
    }
  }
  for (const field of expected) {
    if (!header.includes(field)) fail(1, `这次读取需要 ${field} 这一列,但表头里没有`);
  }

  const columnOf = (column: string): number => header.indexOf(column);
  const bars: Bar[] = [];
  const seen = new Set<number>();
  for (let offset = 1; offset < lines.length; offset += 1) {
    const line = offset + 1;
    const cells = splitRow(lines[offset] as string);
    if (cells.length !== header.length) {
      fail(line, `有 ${cells.length} 个单元格,但表头有 ${header.length} 列`);
    }
    const eventTime = parseEventTime(cells[columnOf('eventTime')] as string, line);
    if (seen.has(eventTime)) fail(line, `eventTime ${eventTime} 出现了两次`);
    seen.add(eventTime);
    const number = (column: string): number => {
      const raw = cells[columnOf(column)] as string;
      if (raw === '') fail(line, `${column} 是空的`);
      const value = Number(raw);
      if (!Number.isFinite(value)) fail(line, `${column} ${JSON.stringify(raw)} 不是有限数`);
      return value;
    };
    const optional = (column: string): number | undefined => (columnOf(column) < 0
      ? undefined
      : number(column));
    const volume = optional('volume');
    const amount = optional('amount');
    const openInterest = optional('openInterest');
    bars.push({
      eventTime,
      open: number('open'),
      high: number('high'),
      low: number('low'),
      close: number('close'),
      ...(volume === undefined ? {} : { volume }),
      ...(amount === undefined ? {} : { amount }),
      ...(openInterest === undefined ? {} : { openInterest }),
    });
  }
  bars.sort((left, right) => left.eventTime - right.eventTime);
  return bars;
}
