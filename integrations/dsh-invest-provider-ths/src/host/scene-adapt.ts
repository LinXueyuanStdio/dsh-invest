/**
 * 把同花顺涨停揭秘映射成行情页「涨停池」场景的载荷。
 *
 * 同花顺的连板是 `2天2板` 这样的**原文**（场景契约允许字符串），封板时间叫
 * `firstSealAt`（场景叫 `time`），另有封单额与板型是东财没有的。
 *
 * @module dsh-invest-provider-ths/host/scene-adapt
 */

import { malformed, object, type Row } from './api-client.ts';

export type LimitUpItem = Row & { ticker: string; name: string };

/** 多个场景共用同一份涨停池。保留空池与可用行，整池无法识别时允许核心切源。 */
export function limitUpItems(data: unknown) {
  if (!object(data) || !Array.isArray(data.items)) malformed();
  const valid: LimitUpItem[] = [];
  for (const row of data.items) {
    if (!object(row)) continue;
    const ticker = text(row.ticker);
    const name = text(row.name);
    if (ticker && /^\d{6}$/u.test(ticker) && name) valid.push({ ...row, ticker, name });
  }
  if (data.items.length && !valid.length) malformed();
  return valid;
}

/** 取数值；认不出当缺失。 */
function num(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 取字符串；空串当缺失。 */
function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/**
 * `ths:limit-up` → `market:a-share-limit-up`。
 * @param data - dataset 载荷（`{date, items:[{ticker,name,...}]}`）。
 * @returns 场景载荷。
 */
export function toLimitUpScene(data: unknown): {
  date?: string;
  count?: number;
  rows: Array<Record<string, unknown>>;
} {
  const payload = (data ?? {}) as { date?: unknown; stats?: { limitUp?: { today?: { count?: unknown } } } };
  const rows = limitUpItems(data);
  const out: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    const { ticker, name } = row;
    const price = num(row['price']);
    const changePct = num(row['changePct']);
    const streak = row['streak'];
    const time = text(row['firstSealAt']) ?? text(row['time']);
    const lastSeal = text(row['lastSealAt']);
    const reason = text(row['reason']);
    const boardType = text(row['boardType']);
    const sealAmount = num(row['sealAmount']);
    out.push({
      ticker,
      name,
      ...(price === undefined ? {} : { price }),
      ...(changePct === undefined ? {} : { changePct }),
      ...(typeof streak === 'number' || typeof streak === 'string' ? { streak } : {}),
      ...(time === undefined ? {} : { time }),
      ...(lastSeal && time && lastSeal > time ? { lastSeal } : {}),
      ...(reason === undefined ? {} : { reason }),
      ...(boardType === undefined ? {} : { boardType }),
      ...(sealAmount === undefined ? {} : { sealAmount }),
    });
  }
  const date = text(payload.date);
  const count = num(payload.stats?.limitUp?.today?.count);
  return { ...(count === undefined ? {} : { count }), ...(date === undefined ? {} : { date }), rows: out };
}
