/**
 * 会话 header 里的标的串 → 结构化身份。
 *
 * `ComposedAccount.instruments` 是持久化/外部输入：用户或 agent 可能写裸 ticker、
 * `venue:ticker`，也可能写行情面的 `market:ticker`。这里只解析这一次，之后
 * 订阅与 watch 键都读结构字段。
 *
 * @module dsh-invest/host/trading/session-instrument
 */

import { marketOfKey, parseInstrumentRef } from '../../shared/invest/identity.ts';

/** 一个会话标的：venue 由账户决定，ticker 是源侧写法。 */
export interface SessionInstrument {
  readonly venue: string;
  readonly ticker: string;
  readonly market?: string;
}

/**
 * 解析一条会话标的。
 * @param raw - header 里的 instrument 串。
 * @param venue - 账户的执行器 venue。
 * @returns 结构化标的；空串时 undefined。
 */
export function sessionInstrumentOf(raw: string, venue: string): SessionInstrument | undefined {
  const text = raw.trim();
  if (text === '') return undefined;
  const parsed = parseInstrumentRef(text);
  if (parsed === undefined) return { venue, ticker: text };
  /*
   * 行情面把市场写在 ticker 最前面（`linear-usdt:BTCUSDT`），这种串的第一段是
   * 市场键而不是 venue；账户的 venue 才是订阅归属。
   */
  if (marketOfKey(parsed.venue) !== undefined) {
    return { venue, market: parsed.venue, ticker: parsed.ticker };
  }
  return {
    venue,
    ticker: parsed.ticker,
    ...(parsed.market === undefined ? {} : { market: parsed.market }),
  };
}

/**
 * 结构化标的 → header 里的标的串。header 的 venue 在账户上，串里只保存市场轴与
 * 源侧 ticker；这是 {@link sessionInstrumentOf} 的逆操作，别在别处另拼一套。
 * @param instrument - 结构化标的。
 * @returns `TICKER` 或 `MARKET:TICKER`。
 */
export function sessionInstrumentTextOf(instrument: SessionInstrument): string {
  return instrument.market === undefined ? instrument.ticker : `${instrument.market}:${instrument.ticker}`;
}
