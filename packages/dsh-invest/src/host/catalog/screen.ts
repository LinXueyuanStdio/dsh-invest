/**
 * 动态分组/自选的 text2sql 面：校验与执行都只允许读 `screen_instrument`。
 *
 * 这一层不解析业务身份，只做 SQL 白名单与行映射；`venue`/`ticker` 是结果里
 * 必须出现的两列。
 *
 * @module dsh-invest/host/catalog/screen
 */

import { ASSET_CLASSES, type AssetClass } from '../../shared/market/ids.ts';
import {
  CATALOG_STATUSES,
  type CatalogInstrumentStatus,
  type CatalogScreenRow,
} from '../../shared/invest/catalog.ts';

/** text2sql 的一个可读失败；调用方可以把 message 交回模型重试。 */
export class CatalogScreenError extends Error {
  constructor(readonly code: 'invalid-sql', message: string) {
    super(message);
    this.name = 'CatalogScreenError';
  }
}

const FORBIDDEN = /\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|reindex|analyze|begin|commit|rollback|savepoint|release|trigger|function|virtual|json_each|json_tree)\b/i;
const INTERNAL = /\b(active_instrument|previous_instrument|staging_instrument|instrument_cold|generation|source_state|source_sample|slot|lease|meta|override|instrument_fts|sqlite_[a-z_]+)\b/i;
const TABLE_REF = /\b(?:from|join)\s+("?[a-zA-Z_][\w]*"?)/gi;
const CTE_NAME = /\b(?:with|,)\s*([a-zA-Z_][\w]*)\s+as\s*\(/gi;

/**
 * 校验并归一一条只读筛选 SQL。
 *
 * 只允许单条 SELECT/WITH，只引用 `screen_instrument`（或它自己的 CTE）。拒绝对
 * 内部表、pragma、写操作与注释的访问；宿主只把用户能筛的列投影成这个视图。
 * @param raw - 模型/调用方给出的 SQL。
 * @returns 去掉围栏与末尾分号后的 SQL。
 */
export function validateScreenSql(raw: string): string {
  let sql = raw.trim();
  // 模型常把 SQL 包进 ```sql 围栏。
  sql = sql.replace(/^```(?:sql)?\s*/i, '').replace(/\s*```$/, '').trim();
  if (sql === '') throw new CatalogScreenError('invalid-sql', 'SQL 不能为空');
  if (sql.length > 4_000) throw new CatalogScreenError('invalid-sql', 'SQL 过长');
  if (sql.includes('?')) {
    throw new CatalogScreenError('invalid-sql', 'SQL 不能带参数占位符');
  }
  if (sql.endsWith(';')) sql = sql.slice(0, -1).trim();
  if (sql.includes(';')) throw new CatalogScreenError('invalid-sql', '只接受单条 SQL');
  if (sql.includes('--') || sql.includes('/*')) {
    throw new CatalogScreenError('invalid-sql', 'SQL 不能带注释');
  }
  if (/\bwith\s+recursive\b/i.test(sql) || /\bcross\s+join\b/i.test(sql)
    || /\bfrom\s+[a-zA-Z_][\w."]*\s*,/i.test(sql)) {
    throw new CatalogScreenError('invalid-sql', '不允许递归或笛卡尔积');
  }
  const forbidden = FORBIDDEN.exec(sql);
  if (forbidden !== null) {
    throw new CatalogScreenError('invalid-sql', `不允许的操作：${forbidden[1]}`);
  }
  if (!/^(select|with)\b/i.test(sql)) {
    throw new CatalogScreenError('invalid-sql', '只接受 SELECT 查询');
  }
  const internal = INTERNAL.exec(sql);
  if (internal !== null) {
    throw new CatalogScreenError('invalid-sql', `只能查询 screen_instrument：${internal[1]}`);
  }
  const ctes = new Set<string>();
  for (const match of sql.matchAll(CTE_NAME)) {
    const name = match[1];
    if (name !== undefined) ctes.add(name.toLowerCase());
  }
  let referenced = 0;
  for (const match of sql.matchAll(TABLE_REF)) {
    const name = (match[1] ?? '').replaceAll('"', '').toLowerCase();
    if (name === 'screen_instrument' || ctes.has(name)) {
      referenced += 1;
      continue;
    }
    throw new CatalogScreenError('invalid-sql', `不能查询表：${name}`);
  }
  if (referenced === 0) {
    throw new CatalogScreenError('invalid-sql', '查询必须引用 screen_instrument');
  }
  return sql;
}

function numeric(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function assetClassOf(value: unknown): AssetClass {
  const text = typeof value === 'string' ? value : '';
  return (ASSET_CLASSES as readonly string[]).includes(text) ? text as AssetClass : 'equity';
}

function statusOf(value: unknown): CatalogInstrumentStatus {
  const text = typeof value === 'string' ? value : '';
  return (CATALOG_STATUSES as readonly string[]).includes(text)
    ? text as CatalogInstrumentStatus
    : 'unknown';
}

/**
 * 一条 SQL 结果行 → {@link CatalogScreenRow}。
 *
 * `venue`/`ticker` 缺失说明模型没有按 `SELECT *` 取列，直接给可读错误让它重写。
 * @param raw - SQLite 返回的原始行。
 * @returns 结构化行。
 */
export function screenRowOf(raw: Record<string, unknown>): CatalogScreenRow {
  const venue = textOf(raw['venue']);
  const ticker = textOf(raw['ticker']);
  if (venue === undefined || ticker === undefined) {
    throw new CatalogScreenError('invalid-sql', 'SQL 结果必须包含 venue 与 ticker 列');
  }
  const name = textOf(raw['name']) ?? textOf(raw['description']);
  const description = textOf(raw['description']);
  const base = textOf(raw['base']);
  const quote = textOf(raw['quote']);
  const type = textOf(raw['type']);
  const status = textOf(raw['status']);
  return {
    venue,
    ticker,
    market: textOf(raw['market']) ?? '',
    ...(name === undefined ? {} : { name }),
    ...(description === undefined ? {} : { description }),
    ...(base === undefined ? {} : { base }),
    ...(quote === undefined ? {} : { quote }),
    assetClass: assetClassOf(raw['asset_class']),
    ...(type === undefined ? {} : { type }),
    ...(status === undefined ? {} : { status: statusOf(status) }),
    ...(numeric(raw['price']) === undefined ? {} : { price: numeric(raw['price'])! }),
    ...(numeric(raw['market_cap']) === undefined ? {} : { marketCap: numeric(raw['market_cap'])! }),
    ...(numeric(raw['float_market_cap']) === undefined ? {} : { floatMarketCap: numeric(raw['float_market_cap'])! }),
    ...(numeric(raw['turnover']) === undefined ? {} : { turnover: numeric(raw['turnover'])! }),
    ...(numeric(raw['volume']) === undefined ? {} : { volume: numeric(raw['volume'])! }),
    ...(numeric(raw['change_pct']) === undefined ? {} : { changePct: numeric(raw['change_pct'])! }),
  };
}
