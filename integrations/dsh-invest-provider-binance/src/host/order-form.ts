/**
 * Binance 六个执行器共用的下单表单构造。
 *
 * 过滤器来自各自 market 的 exchangeInfo；拿不到时按「规格未知」处理，让提交与
 * 交易所兜底，而不是编一套默认精度。
 *
 * @module dsh-invest-provider-binance/host/order-form
 */

import type { OrderForm, OrderFormEntry, OrderFormField } from 'dsh-invest';
import type { SymbolFilters } from './binance-rest.ts';

const LIMIT_LIKE = new Set(['limit', 'stop-limit', 'take-profit-limit']);
const MARKET_LIKE = new Set(['market', 'stop-market', 'take-profit-market', 'trailing-stop']);
const KNOWN_TYPES = new Set([
  'limit', 'market', 'stop-limit', 'stop-market', 'take-profit-limit', 'take-profit-market', 'trailing-stop',
]);

export interface BinanceOrderFormInput {
  readonly marketType: string;
  readonly settleCurrency: string;
  readonly filters: SymbolFilters;
  readonly entryTypes: readonly string[];
  readonly timeInForces: readonly ('GTC' | 'IOC' | 'FOK')[];
  readonly postOnly: boolean;
  readonly reduceOnly: boolean;
  readonly leverageMax?: number;
}

function numberText(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function fieldsFor(type: string, input: BinanceOrderFormInput): OrderFormField[] {
  const tif: OrderFormField[] = type !== 'limit' && type !== 'stop-limit' && type !== 'take-profit-limit'
    ? []
    : input.timeInForces.length > 1 ? ['timeInForce'] : [];
  const postOnly: OrderFormField[] = type === 'limit' && input.postOnly ? ['postOnly'] : [];
  const reduceOnly: OrderFormField[] = input.reduceOnly ? ['reduceOnly'] : [];
  const leverage: OrderFormField[] = input.leverageMax === undefined ? [] : ['leverage'];
  switch (type) {
    case 'limit':
      return ['price', ...tif, ...postOnly, ...reduceOnly, ...leverage];
    case 'market':
      return [...reduceOnly, ...leverage];
    case 'stop-limit':
    case 'take-profit-limit':
      return ['price', 'triggerPrice', ...tif, ...reduceOnly, ...leverage];
    case 'stop-market':
    case 'take-profit-market':
      return ['triggerPrice', ...reduceOnly, ...leverage];
    case 'trailing-stop':
      return ['trailingPercent', ...reduceOnly, ...leverage];
    default:
      return [];
  }
}

/**
 * 用 market 过滤器与执行器的下单类型表造表单。
 */
export function binanceOrderFormOf(input: BinanceOrderFormInput): OrderForm {
  const entries: OrderFormEntry[] = [];
  for (const type of input.entryTypes) {
    if (!KNOWN_TYPES.has(type)) continue;
    entries.push({
      type,
      fields: fieldsFor(type, input),
      ...(MARKET_LIKE.has(type) ? { reference: 'last' as const } : {}),
      ...(LIMIT_LIKE.has(type) && input.timeInForces.length > 1 ? { timeInForces: input.timeInForces } : {}),
    });
  }
  const tickSize = numberText(input.filters.tickSize);
  const stepSize = numberText(input.filters.stepSize) ?? numberText(input.filters.marketStepSize);
  const minQty = input.filters.minQty ?? input.filters.marketMinQty ?? 0;
  const perp = input.marketType !== 'spot';
  return {
    currency: input.settleCurrency,
    entries,
    quantity: {
      unit: 'coin',
      minQty,
      step: stepSize ?? 0,
      ...(input.filters.minNotional === undefined ? {} : { minNotional: input.filters.minNotional }),
    },
    price: {
      ...(tickSize === undefined ? {} : { tick: tickSize }),
    },
    ...(perp && input.leverageMax !== undefined ? {
      leverage: { min: 1, max: input.leverageMax, step: 1 },
    } : {}),
    feeds: perp ? ['book', 'ticker', 'markPrice', 'fundingRate'] : ['book', 'ticker'],
  };
}
