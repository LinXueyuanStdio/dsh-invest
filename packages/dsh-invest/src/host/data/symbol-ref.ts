import { codedError } from '../../shared/actions.ts';
import { venueId } from '../../shared/invest/identity.ts';
import { requiredText } from '../actions/inputs.ts';

/** 同源同代码可能跨市场，模型应直接传递搜索结果里的完整身份。 */
export const SYMBOL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['venue', 'market', 'ticker'],
  description: '取自 data.search_symbol 的 rows[].symbol',
  properties: {
    venue: { type: 'string', maxLength: 32, description: '数据源或交易所 id，如 tencent、binance、ccxt.okx' },
    market: { type: 'string', maxLength: 64, description: '规范市场键，如 stock、etf、spot、linear-usdt' },
    ticker: { type: 'string', maxLength: 128, description: '源侧代码原文，如 600519、BTCUSDT、BTC/USDT:USDT' },
  },
} as const;

export interface SymbolRef {
  readonly venue: string;
  readonly market: string;
  readonly ticker: string;
}

export function symbolOf(value: unknown): SymbolRef {
  const { properties } = SYMBOL_SCHEMA;
  const venue = requiredText(value, 'venue', properties.venue.maxLength);
  try {
    venueId(venue);
  } catch {
    throw codedError('bad-args', 'symbol.venue 不合法，请使用 data.search_symbol 返回的 venue');
  }
  return {
    venue,
    market: requiredText(value, 'market', properties.market.maxLength),
    ticker: requiredText(value, 'ticker', properties.ticker.maxLength),
  };
}
