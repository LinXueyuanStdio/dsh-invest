/**
 * spot / perp 三个模拟盘执行器共享的**纯函数**：标的拼法、价格取用与精度取整。
 * 订单生命週期（挂单/条件单/撮合）在 `binance-paper-orders.ts`。
 *
 * 账户数学、手续费、保证金、资金费**不共享**：spot 是 quote cash + 多头，
 * perp 是 wallet + 有符号持仓 + 保证金，两者的费用模型也不同。共享这些纯函数
 * 只是为了「同一根 bar 的穿越规则、同一个 tick/step 取整」不各写一份而漂移。
 *
 * @module dsh-invest-provider-binance/host/binance-paper-shared
 */

import type { OrderIntent, PaperInstrument } from 'dsh-invest';

/** 内部 `BTCUSDT` → 界面/台账的 `BTC/USDT`；与线上快照同一写法。 */
export function paperInstrumentIdOf(symbol: string): string {
  for (const quote of ['USDT', 'USDC', 'BUSD', 'USD']) {
    if (symbol.length > quote.length && symbol.endsWith(quote)) {
      return `${symbol.slice(0, symbol.length - quote.length)}/${quote}`;
    }
  }
  return symbol;
}

/** 从 `intent` 取名义成交价；市价用参考价，限价用限价。 */
export function paperPriceOf(intent: OrderIntent): number {
  return intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
}

/** 按 tick 取整；没有精度约束时原样返回。 */
export function paperRoundPrice(price: number, instrument: PaperInstrument | undefined): number {
  const tick = instrument?.tickSize;
  if (tick === undefined || !Number.isFinite(tick) || tick <= 0) return price;
  return Number((Math.round(price / tick) * tick).toFixed(12));
}

/** 按 step 向下取整：宁可少买，不能报一个交易所会拒的数量。 */
export function paperFloorQty(qty: number, instrument: PaperInstrument | undefined): number {
  const step = instrument?.stepSize;
  if (step === undefined || !Number.isFinite(step) || step <= 0) return qty;
  return Number((Math.floor(qty / step + 1e-9) * step).toFixed(12));
}

/**
 * 把数量/价格收敛到 instrument 的约束；太低时返回 `order-too-small`。
 *
 * 这一步对 spot 与 perp 是同一套（交易所过滤器本来就同形），但费用与保证金
 * 仍在各自执行器里算。
 */
export function paperSizeOrder(
  instrument: PaperInstrument | undefined,
  qty: number,
  price: number,
): { readonly qty: number; readonly price: number } | { readonly error: string } {
  const roundedPrice = paperRoundPrice(price, instrument);
  const roundedQty = paperFloorQty(qty, instrument);
  if (!Number.isFinite(roundedQty) || roundedQty <= 0) return { error: 'order-too-small' };
  if (instrument?.minQty !== undefined && roundedQty < instrument.minQty) return { error: 'order-too-small' };
  if (instrument?.minNotional !== undefined && roundedQty * roundedPrice < instrument.minNotional) return { error: 'order-too-small' };
  return { qty: roundedQty, price: roundedPrice };
}
