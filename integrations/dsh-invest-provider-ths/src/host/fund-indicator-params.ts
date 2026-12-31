import { invalid, object, type Row } from './api-client.ts';

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function security(value: unknown) {
  return typeof value === 'string' && /^\d{6}\.(OF|SH|SZ|BJ)$/iu.test(value);
}

function integers(row: Row, fields: string[]) {
  return fields.every(key => !(key in row) || Number.isSafeInteger(row[key]));
}

function indexes(value: unknown, table = false) {
  return Array.isArray(value) && value.every(item => object(item) && nonempty(item.index_id)
    && (!table || integers(item, ['timestamp'])));
}

function series(value: unknown) {
  return Array.isArray(value) && value.every(group => object(group)
    && Array.isArray(group.thscodes) && group.thscodes.every(security) && indexes(group.index_info));
}

function period(value: unknown) {
  return object(value) && nonempty(value.time_type) && integers(value, ['start', 'end', 'offset'])
    && !(typeof value.start === 'number' && typeof value.end === 'number' && value.start > value.end);
}

function selectors(value: unknown) {
  if (!object(value)) return false;
  if (!('include' in value)) return true;
  return Array.isArray(value.include) && value.include.every(entry => {
    if (!object(entry) || !nonempty(entry.type)) return false;
    if (entry.type === 'stock_code' || entry.type === 'fund_code') {
      return !('values' in entry) && Array.isArray(entry.thscodes) && entry.thscodes.every(security);
    }
    return Array.isArray(entry.values) && entry.values.every(v => typeof v === 'string');
  });
}

// 上游用 JSON 字符串承载复合参数。只验证结构，保留原始字符串和指标扩展字段。
export function validateIndicatorQuery(path: string, params: Row) {
  function check(key: string, valid: (value: unknown) => boolean) {
    const raw = params[key];
    if (raw === undefined) return;
    if (typeof raw !== 'string') invalid('Expected JSON string for ' + key);
    let value: unknown;
    try { value = JSON.parse(raw); } catch { invalid('Invalid JSON for ' + key); }
    if (!valid(value)) invalid('Invalid fund indicator parameter: ' + key);
  }
  if (path.endsWith('/line')) {
    check('indexes', series);
    check('time_range', period);
    return;
  }
  check('code_selectors', selectors);
  check('indexes', value => indexes(value, true));
  check('page_info', value => object(value) && integers(value, ['page_begin', 'page_size', 'code_begin', 'code_page_size']));
  check('sort', value => Array.isArray(value) && value.every(order => object(order)
    && Number.isSafeInteger(order.idx) && nonempty(order.type)));
}
