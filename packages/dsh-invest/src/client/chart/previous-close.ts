/**
 * 分时用的「上一场收盘」：用交易日历在 1d history 中定位。
 *
 * 缓存按市场隔离，只写入上一场已收盘的值。
 *
 * @module dsh-invest/client/chart/previous-close
 */

import { dailyBarForDate, previousSessionDateOf } from '../../shared/invest/intraday.ts';
import type { VenueClock } from '../../shared/venue-clock.ts';
import { withSessionHeader } from '../session.ts';
import { barsHistory } from '../history/bars-store.ts';
import { historyKeyOf } from '../history/types.ts';

const ROUTE = '/dsh-invest';

/** 上一个交易日的收盘；拿不到时 undefined。 */
export async function readPreviousCloseOf(
  venue: string,
  ticker: string,
  clock: VenueClock | undefined,
  options: { readonly market?: string; readonly type?: string; readonly now?: number; readonly signal?: AbortSignal } = {},
): Promise<number | undefined> {
  if (clock === undefined) return undefined;
  const now = options.now ?? Date.now();
  const date = previousSessionDateOf(clock, now);
  if (date === undefined) return undefined;
  // 独立会话轴：这里的行只有 close，混进实际的日线会污染 open/high/low。
  const identity = { venue, ticker, market: options.market, timeframe: 'D', session: 'previous-close' };
  const key = historyKeyOf(identity);
  if (key !== undefined) {
    const store = barsHistory();
    const record = store.record(key) ?? await store.read(key);
    const cached = dailyBarForDate(record?.bars ?? [], clock.timezone, date);
    if (cached) return cached.close;
  }
  const params = new URLSearchParams({ venue, ticker, timeframe: '1d', limit: '3' });
  if (options.market !== undefined && options.market !== '') params.set('market', options.market);
  if (options.type !== undefined && options.type !== '') params.set('type', options.type);
  // 昨收只用于涨跌幅和对称刻度，日线慢或断网不能拖住已经返回的分钟线。
  const timeout = AbortSignal.timeout(1500);
  const response = await fetch(`${ROUTE}/router/history?${params.toString()}`, {
    headers: withSessionHeader(),
    signal: options.signal === undefined ? timeout : AbortSignal.any([options.signal, timeout]),
  }).catch(() => undefined);
  if (!response?.ok) return undefined;
  const body = await response.json().catch(() => undefined) as { ok?: unknown; data?: { bars?: unknown } } | undefined;
  if (body?.ok !== true || !Array.isArray(body.data?.bars)) return undefined;
  const rows = (body.data.bars as { time?: unknown; close?: unknown }[]).flatMap((row) => (
    row != null && typeof row.time === 'number' && typeof row.close === 'number'
      ? [{ time: row.time, open: row.close, high: row.close, low: row.close, close: row.close, volume: 0 }]
      : []
  ));
  const previous = dailyBarForDate(rows, clock.timezone, date);
  if (!previous) return undefined;
  // 已由交易日历确定收盘。不能用开盘时间 + 24 小时判断短交易场。
  await barsHistory().merge(identity, [previous], { closedOnly: false, coveredFrom: previous.time });
  return previous.close;
}
