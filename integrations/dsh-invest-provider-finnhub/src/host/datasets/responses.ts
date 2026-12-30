/** Finnhub 公开 OpenAPI 的响应容器和行标识。允许扩展字段，拒绝把坏响应当成空表。 */
import { numberOf, recordOf, textOf } from '../parse.ts';

export type Check = (value: unknown) => boolean;

export const object: Check = value => recordOf(value) !== undefined;
export const nonempty: Check = value => Object.keys(recordOf(value) ?? {}).length > 0;
export const text: Check = value => textOf(value) !== undefined;
export const numeric: Check = value => numberOf(value) !== undefined;
export const flag: Check = value => typeof value === 'boolean';

export function any(...checks: Check[]): Check {
  return value => checks.some(check => check(value));
}

export function field(key: string, check: Check): Check {
  return value => check(recordOf(value)?.[key]);
}

/** 上游各档给出的列可能不同，行里至少要能识别一个非空业务字段。 */
export function fields(...keys: string[]): Check {
  return value => {
    const row = recordOf(value);
    return !!row && !row.error && keys.some(key => {
      const cell = row[key];
      return text(cell) || Number.isFinite(cell);
    });
  };
}

export function list(check: Check): Check {
  return value => Array.isArray(value) && value.every(check);
}

export function rows(key: string, ...keys: string[]): Check {
  return field(key, list(fields(...keys)));
}

export function data(...keys: string[]): Check {
  return rows('data', ...keys);
}

/** 行情时间与价格列必须等长。no_data 是上游显式空值。 */
export const series: Check = value => {
  const row = recordOf(value);
  if (!row) return false;
  const { s, c, t } = row;
  if (s === 'no_data') return [c, t].every(column => column === undefined || (Array.isArray(column) && !column.length));
  return (s === undefined || s === 'ok') && Array.isArray(c) && Array.isArray(t)
    && c.length === t.length && c.every(numeric) && t.every(numeric);
};

/** 官方逐笔接口按列返回，也支持按行封装的 data。 */
export function trades(value: unknown, quote: boolean): readonly unknown[] {
  const record = recordOf(value);
  const prices = quote ? ['a', 'b'] : ['p'];
  // 逐笔里的 s 是标的代码。缺少各列时只接受明确的零条计数。
  if (record?.count === 0 && [record.data, record.t, ...prices.map(key => record[key])]
    .every(column => column === undefined || (Array.isArray(column) && !column.length))) return [];
  if (Array.isArray(record?.data)) {
    if (!record.data.every(fields('time', 't', 'price', 'ask', 'bid', ...prices))) {
      throw new Error('Finnhub 逐笔记录缺少时间或报价。');
    }
    return record.data;
  }
  const times = record?.t;
  if (!record || !Array.isArray(times) || !times.every(numeric)
    || !prices.every(key => Array.isArray(record[key]) && record[key].every(numeric))) {
    throw new Error('Finnhub 逐笔响应缺少时间或报价列。');
  }
  const columns = Object.entries(record).filter((pair): pair is [string, unknown[]] => Array.isArray(pair[1]));
  if ((record.count !== undefined && record.count !== times.length) || columns.some(([, column]) => column.length !== times.length)) {
    throw new Error('Finnhub 逐笔响应列长度不一致。');
  }
  return times.map((_, i) => Object.fromEntries(columns.map(([key, column]) => [key, column[i]])));
}
