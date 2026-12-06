/**
 * HTTP 查询里的标的入参：这里解析一次，Router 与目录只收结构字段。
 *
 * @module dsh-invest/host/invest/http-input
 */

import { parseInstrumentRef } from '../../shared/invest/identity.ts';

/** 查询里的一个标的。 */
export interface InstrumentQuery {
  readonly venue: string;
  readonly ticker: string;
  readonly market?: string;
}

/**
 * 读 `venue/ticker/market`，缺省再看旧的 `instrument` 串。
 * @param params - 查询参数。
 * @returns 结构化标的；缺少 venue 或 ticker 时 undefined。
 */
export function instrumentQueryOf(params: URLSearchParams): InstrumentQuery | undefined {
  const venue = (params.get('venue') ?? '').trim();
  const ticker = (params.get('ticker') ?? '').trim();
  const market = (params.get('market') ?? '').trim();
  if (venue !== '' && ticker !== '') {
    return { venue, ticker, ...(market === '' ? {} : { market }) };
  }
  const parsed = parseInstrumentRef((params.get('instrument') ?? '').trim());
  if (parsed === undefined) return undefined;
  return {
    venue: parsed.venue,
    ticker: parsed.ticker,
    ...(parsed.market === undefined ? {} : { market: parsed.market }),
  };
}
