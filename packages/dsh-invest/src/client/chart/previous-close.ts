/**
 * 分时用的「上一场收盘」：1d history 里最后一根「当地日期早于当前场」的收盘。
 *
 * 客户端纯读取，不缓存；调用方（host provider / 分时动作）自己决定缓存粒度。
 *
 * @module dsh-invest/client/chart/previous-close
 */

import { localDateOf } from '../../shared/invest/intraday.ts';
import { sessionAt } from '../../shared/venue-session.ts';
import type { VenueClock } from '../../shared/venue-clock.ts';
import { withSessionHeader } from '../session.ts';

const ROUTE = '/dsh-invest';

/** 上一个交易日的收盘；拿不到时 undefined。 */
export async function readPreviousCloseOf(
  venue: string,
  ticker: string,
  clock: VenueClock | undefined,
  options: { readonly market?: string; readonly type?: string; readonly now?: number; readonly signal?: AbortSignal } = {},
): Promise<number | undefined> {
  if (clock === undefined) return undefined;
  const session = sessionAt(clock, options.now ?? Date.now());
  if (session === undefined) return undefined;
  const params = new URLSearchParams({ venue, ticker, timeframe: '1d', limit: '3' });
  if (options.market !== undefined && options.market !== '') params.set('market', options.market);
  if (options.type !== undefined && options.type !== '') params.set('type', options.type);
  const response = await fetch(`${ROUTE}/router/history?${params.toString()}`, {
    headers: withSessionHeader(),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  if (!response.ok) return undefined;
  const body = await response.json().catch(() => undefined) as { ok?: unknown; data?: { bars?: unknown } } | undefined;
  if (body?.ok !== true || !Array.isArray(body.data?.bars)) return undefined;
  let previous: number | undefined;
  for (const row of body.data.bars as { time?: unknown; close?: unknown }[]) {
    if (typeof row.time !== 'number' || typeof row.close !== 'number') continue;
    if (localDateOf(row.time, clock.timezone) < session.date) previous = row.close;
  }
  return previous;
}
