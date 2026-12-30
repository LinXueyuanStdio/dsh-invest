/**
 * 首页「涨停」榜的载荷映射：同花顺给 `items` 与文字连板，首页要 `rows` 与数字连板。
 *
 * @module dsh-invest-provider-ths/host/rankings
 */

import { limitUpItems, type LimitUpItem } from './scene-adapt.ts';

/** 首页涨停榜的一行。 */
export interface LimitUpRankRow {
  readonly ticker: string;
  readonly name: string;
  readonly changePct?: number;
  /** 连板数；上游只给文字（`首板` / `3天2板`）时解析不出就不留。 */
  readonly streak?: number;
  /** 首次封板时刻 `HH:MM:SS`。 */
  readonly time?: string;
  readonly reason?: string;
}

/**
 * 文字连板 → 数字：`首板` 是 1，`3天2板` 取最后那个数字。
 * @param text - 上游的 `streak` 原文。
 * @returns 连板数；格式不认识时 undefined。
 */
function streakOf(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  if (text.includes('首板')) return 1;
  const span = /(\d+)天(\d+)板/u.exec(text);
  if (span !== null) return Number(span[2]);
  const plain = /(\d+)板/u.exec(text);
  return plain === null ? undefined : Number(plain[1]);
}

/** 一行解析结果；榜单不要价格，卡片要。 */
interface LimitUpItemRow {
  readonly ticker: string;
  readonly name: string;
  readonly price?: number;
  readonly changePct?: number;
  readonly streak?: number;
  readonly time?: string;
  readonly reason?: string;
}

function limitUpItemOf(row: LimitUpItem): LimitUpItemRow {
  const { ticker, name } = row;
  const price = typeof row['price'] === 'number' && Number.isFinite(row['price']) ? row['price'] : undefined;
  const changePct = typeof row['changePct'] === 'number' && Number.isFinite(row['changePct'])
    ? row['changePct']
    : undefined;
  const streak = streakOf(typeof row['streak'] === 'string' ? row['streak'] : undefined);
  const time = typeof row['firstSealAt'] === 'string' && row['firstSealAt'] !== '' ? row['firstSealAt'] : undefined;
  const reason = typeof row['reason'] === 'string' && row['reason'] !== '' ? row['reason'] : undefined;
  return {
    ticker,
    name,
    ...(price === undefined ? {} : { price }),
    ...(changePct === undefined ? {} : { changePct }),
    ...(streak === undefined ? {} : { streak }),
    ...(time === undefined ? {} : { time }),
    ...(reason === undefined ? {} : { reason }),
  };
}

/**
 * `ths:limit-up` → 首页涨停榜的 `rows`。
 * @param data - dataset 载荷。
 * @returns 缺代码或名称的行已丢弃。
 */
export function limitUpRowsOf(data: unknown): { rows: readonly LimitUpRankRow[] } {
  const items = limitUpItems(data);
  const rows: LimitUpRankRow[] = [];
  for (const item of items) {
    const row = limitUpItemOf(item);
    rows.push({
      ticker: row.ticker,
      name: row.name,
      ...(row.changePct === undefined ? {} : { changePct: row.changePct }),
      ...(row.streak === undefined ? {} : { streak: row.streak }),
      ...(row.time === undefined ? {} : { time: row.time }),
      ...(row.reason === undefined ? {} : { reason: row.reason }),
    });
  }
  return { rows };
}

/**
 * `ths:limit-up` → 首页「涨停聚焦」卡的 `{count, rows}`。
 *
 * 卡片比榜单多要价；连板是文字，能解析成数字就转，解析不出就不留。
 * @param data - dataset 载荷。
 * @returns 卡片载荷；`count` 优先取涨停池统计，缺了退回本次行数。
 */
export function limitUpCardOf(data: unknown): { count: number; rows: readonly Record<string, unknown>[] } {
  const payload = (data ?? {}) as {
    readonly stats?: { readonly limitUp?: { readonly today?: { readonly count?: unknown } } };
  };
  const items = limitUpItems(data);
  const rows: Array<Record<string, unknown>> = [];
  for (const item of items) {
    const row = limitUpItemOf(item);
    if (row.price === undefined || row.changePct === undefined) continue;
    rows.push({ ...row });
  }
  const rawCount = payload.stats?.limitUp?.today?.count;
  const count = typeof rawCount === 'number' && Number.isFinite(rawCount) ? rawCount : rows.length;
  return { count, rows };
}
