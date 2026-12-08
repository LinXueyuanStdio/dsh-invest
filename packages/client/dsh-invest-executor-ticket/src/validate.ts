import { ashareQuantityRuleOf, type OrderSide, type OrderType, type TicketModel, type TimeInForce } from './model.ts';

export interface TicketInput {
  readonly instrument: string;
  readonly side: OrderSide;
  readonly type: OrderType;
  readonly qty: string;
  readonly price?: string;
  readonly referencePrice?: string;
  readonly triggerPrice?: string;
  readonly trailingPercent?: string;
  readonly timeInForce?: TimeInForce;
  readonly postOnly?: boolean;
  readonly takeProfit?: string;
  readonly stopLoss?: string;
  readonly reduceOnly?: boolean;
  /** 这一笔使用的杠杆；provider 的 order.place 会转到 OrderIntent.leverage。 */
  readonly leverage?: number;
}

export type TicketErrorCode =
  | 'missing-instrument' | 'unsupported-type' | 'bad-qty' | 'lot-size'
  | 'missing-price' | 'bad-price' | 'price-limit'
  | 'missing-trigger' | 'bad-trigger' | 'bad-trailing'
  | 'unsupported-tif' | 'post-only-not-supported' | 'post-only-requires-limit'
  | 'bad-tp-sl' | 'tp-sl-not-supported';

export type TicketValidation = { readonly ok: true } | { readonly ok: false; readonly code: TicketErrorCode };

const LIMIT_LIKE: ReadonlySet<OrderType> = new Set(['limit', 'stop-limit', 'take-profit-limit']);
const CONDITIONAL: ReadonlySet<OrderType> = new Set(['stop-limit', 'stop-market', 'take-profit-limit', 'take-profit-market']);

function decimal(text: string | undefined): number | null {
  if (text === undefined || !/^\d+(\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function legalQuantity(model: TicketModel, value: number, instrument: string): boolean {
  if (model.quantityUnit === 'coin' || model.quantityUnit === 'quote') return true;
  if (!Number.isInteger(value)) return false;
  if (model.quantityUnit === 'lot') {
    // A 股/港股以「手」计数；不足一手或整手倍数都允许，150 手是明显越过合法手数边界的输入。
    return value < model.lotSize || value % model.lotSize === 0;
  }
  const rule = ashareQuantityRuleOf(model, instrument);
  if (rule !== undefined) {
    return value >= rule.minQty && (value - rule.minQty) % rule.stepSize === 0;
  }
  return value % model.lotSize === 0;
}

export function validateTicket(model: TicketModel, input: TicketInput): TicketValidation {
  if (input.instrument === '') return { ok: false, code: 'missing-instrument' };
  if (!model.orderTypes.includes(input.type)) return { ok: false, code: 'unsupported-type' };
  const qty = decimal(input.qty);
  if (qty === null || qty <= 0) return { ok: false, code: 'bad-qty' };
  if (!legalQuantity(model, qty, input.instrument)) return { ok: false, code: 'lot-size' };

  if (LIMIT_LIKE.has(input.type)) {
    if (input.price === undefined || input.price === '') return { ok: false, code: 'missing-price' };
    const price = decimal(input.price);
    if (price === null || price <= 0) return { ok: false, code: 'bad-price' };
    if (model.priceLimit !== undefined) {
      const up = decimal(model.priceLimit.up);
      const down = decimal(model.priceLimit.down);
      if (up !== null && down !== null && (price > up || price < down)) return { ok: false, code: 'price-limit' };
    }
  }

  if (CONDITIONAL.has(input.type)) {
    if (input.triggerPrice === undefined || input.triggerPrice === '') return { ok: false, code: 'missing-trigger' };
    const trigger = decimal(input.triggerPrice);
    if (trigger === null || trigger <= 0) return { ok: false, code: 'bad-trigger' };
  }

  if (input.type === 'trailing-stop') {
    const percent = decimal(input.trailingPercent);
    if (percent === null || percent <= 0 || percent > 20) return { ok: false, code: 'bad-trailing' };
  } else if (input.trailingPercent !== undefined && input.trailingPercent !== '') {
    return { ok: false, code: 'bad-trailing' };
  }

  if (input.timeInForce !== undefined) {
    if (!LIMIT_LIKE.has(input.type)) return { ok: false, code: 'unsupported-tif' };
    if (!model.timeInForces.includes(input.timeInForce)) return { ok: false, code: 'unsupported-tif' };
  }
  if (input.postOnly === true) {
    if (!model.postOnly) return { ok: false, code: 'post-only-not-supported' };
    if (input.type !== 'limit') return { ok: false, code: 'post-only-requires-limit' };
  }

  const triggers = [input.takeProfit, input.stopLoss].filter((value): value is string => value !== undefined && value !== '');
  if (triggers.length > 0 && !model.supportsTpSl) return { ok: false, code: 'tp-sl-not-supported' };
  for (const trigger of triggers) {
    const value = decimal(trigger);
    if (value === null || value <= 0) return { ok: false, code: 'bad-tp-sl' };
  }
  return { ok: true };
}

export function orderValueOf(input: TicketInput): string | null {
  const qty = decimal(input.qty);
  const price = decimal(input.price);
  if (qty === null || price === null) return null;
  return String(qty * price);
}
