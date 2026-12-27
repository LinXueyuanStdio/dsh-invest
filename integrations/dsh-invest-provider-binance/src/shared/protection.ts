import type { OrderIntent } from 'dsh-invest';

export type Protection = NonNullable<OrderIntent['protection']>;
export type TriggerSource = NonNullable<Protection['triggerSource']>;
type Side = 'buy' | 'sell';

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function source(value: unknown): value is TriggerSource {
  return value === 'last' || value === 'mark';
}

/** 在用户确认时锁定对手一档。买单向下、卖单向上取整，避免越过用户接受的边界。 */
export function slippageLimit(side: Side, slip: NonNullable<Protection['slippage']>, tick?: number): number | undefined {
  if (!slip || !positive(slip.reference) || !positive(slip.value)) return undefined;
  if (slip.unit !== 'percent' && slip.unit !== 'amount') return undefined;
  if (slip.unit === 'percent' && (slip.value >= 100 || !Number.isInteger(slip.value * 10))) return undefined;
  if (slip.unit === 'amount' && tick && !Number.isInteger(Number((slip.value / tick).toPrecision(14)))) return undefined;
  const distance = slip.unit === 'percent' ? slip.reference * slip.value / 100 : slip.value;
  const raw = slip.reference + (side === 'buy' ? distance : -distance);
  const steps = tick ? Number((raw / tick).toPrecision(15)) : raw;
  const value = tick ? (side === 'buy' ? Math.floor(steps) : Math.ceil(steps)) * tick : raw;
  return positive(value) ? Number(value.toPrecision(15)) : undefined;
}

/** 校验也用于恢复持久化的委托，不能把未知字段静默降级为裸单。 */
export function validProtection(value: Protection): boolean {
  if (!value || typeof value !== 'object' || !Object.keys(value).length ||
    Object.keys(value).some(key => !['takeProfit', 'stopLoss', 'slippage', 'triggerSource'].includes(key))) return false;
  if (value.triggerSource !== undefined && !source(value.triggerSource)) return false;
  for (const leg of [value.takeProfit, value.stopLoss]) {
    if (leg !== undefined && (!leg || !positive(leg.price) || !source(leg.source))) return false;
  }
  return value.slippage === undefined || slippageLimit('buy', value.slippage) !== undefined;
}

export function protectionError(
  settings: Protection | undefined, side: Side, price: number, tick?: number, maxRate?: number, mark?: number,
): string | undefined {
  if (settings === undefined) return undefined;
  if (!validProtection(settings)) return 'invalid-protection';
  const slip = settings.slippage;
  if (slip) {
    const limit = slippageLimit(side, slip, tick);
    if (!limit || price !== limit) return 'invalid-slippage';
    if (maxRate && (slip.unit === 'percent'
      ? slip.value > Number((maxRate * 100).toPrecision(14))
      : !positive(mark) || slip.value > Number((mark * maxRate).toPrecision(14)))) return 'invalid-slippage';
  }
  for (const leg of [settings.takeProfit, settings.stopLoss]) {
    if (leg && tick && !Number.isInteger(Number((leg.price / tick).toPrecision(14)))) return 'invalid-protection-tick';
  }
  const direction = side === 'buy' ? 1 : -1;
  if (settings.takeProfit && !(direction * (settings.takeProfit.price - price) > 0)) return 'invalid-take-profit';
  if (settings.stopLoss && !(direction * (settings.stopLoss.price - (slip?.reference ?? price)) < 0)) return 'invalid-stop-loss';
  return undefined;
}

export function checkOrderProtection(intent: OrderIntent, tick?: number, maxRate?: number, mark?: number): string | undefined {
  const settings = intent.protection;
  if (settings === undefined) return undefined;
  if (!validProtection(settings)) return 'invalid-protection';
  const conditional = intent.stopPrice !== undefined || intent.trailingStop !== undefined;
  if (conditional !== (settings.triggerSource !== undefined)) return 'invalid-trigger-source';
  if ((settings.takeProfit || settings.stopLoss) && (conditional || intent.reduceOnly || intent.orderClass)) return 'invalid-protection';
  if (settings.slippage && (conditional || intent.type !== 'limit' || intent.timeInForce !== 'IOC' || intent.postOnly)) return 'invalid-slippage';
  return protectionError(settings, intent.side, intent.type === 'limit' ? intent.limitPrice : intent.referencePrice, tick, maxRate, mark);
}
