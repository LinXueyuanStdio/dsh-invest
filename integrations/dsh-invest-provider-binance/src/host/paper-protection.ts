import type { OrderIntent, PaperInstrument } from 'dsh-invest';
import { checkOrderProtection } from '../shared/protection.ts';
import { protectiveOrders } from './protective-orders.ts';
import type { BinancePaperPublic } from './binance-paper-public.ts';
import {
  paperCloseOrder, paperOpenOrders, paperOrderOf, paperRestingOrder,
  type PaperOrderBook, type PaperOrderState,
} from './binance-paper-orders.ts';

export function paperProtection(publicData?: BinancePaperPublic) {
  async function protectionIssue(intent: OrderIntent, instrument: PaperInstrument | undefined, ticker: string) {
    const boundMark = intent.protection?.slippage?.unit === 'amount' && instrument?.maxSlippageRate
      ? await publicData?.markPrice(ticker).catch(() => undefined) : undefined;
    return checkOrderProtection(intent, instrument?.tickSize, instrument?.maxSlippageRate, boundMark);
  }

  async function triggerMark(order: PaperOrderState) {
    if (order.protection?.triggerSource !== 'mark' || order.triggeredAt !== undefined) return undefined;
    // 无标记价样本时保持等待，不用最新成交价冒充标记价。
    return publicData?.markPrice(order.symbol).catch(() => undefined);
  }

  function attached(book: PaperOrderBook, order: PaperOrderState) {
    if (!order.protection?.stopLoss && !order.protection?.takeProfit) return {};
    return { legs: paperOpenOrders(book).filter(leg => leg.parentId === order.clientOrderId).map(paperRestingOrder) };
  }

  /** 只为增量成交挂保护。仓位归零或反手后，旧方向所有剩余保护单失效。 */
  function protectFill(book: PaperOrderBook, order: PaperOrderState, qty: number, price: number, at: number,
    held: number, remaining: number) {
    if (order.siblingId) {
      const sibling = book.orders[order.siblingId];
      if (sibling && sibling.siblingId === order.clientOrderId) paperCloseOrder(book, sibling, 'canceled');
    }
    if (held && (Math.sign(remaining) !== Math.sign(held))) {
      for (const leg of paperOpenOrders(book)) {
        if (leg.parentId && leg.symbol === order.symbol) paperCloseOrder(book, leg, 'canceled');
      }
    }
    if (order.protection?.stopLoss || order.protection?.takeProfit) {
      for (const { order: child, source, sibling } of protectiveOrders(order, order.protection, order.filledQty, qty, at)) {
        const leg = paperOrderOf({
          ...child, stopPrice: child.price, stopKind: child.entryType === 'stop-market' ? 'stop' : 'take-profit',
          executorSessionId: order.executorSessionId, referencePrice: price, basis: 'protective',
          protection: { triggerSource: source },
        }, { price: child.price, triggerPrice: child.price, qty, at, barAt: order.barAt });
        book.orders[child.clientOrderId] = {
          ...leg, parentId: order.clientOrderId,
          ...(sibling === undefined ? {} : { siblingId: sibling }),
        };
      }
    }
    return attached(book, order);
  }

  return { protectionIssue, triggerMark, attached, protectFill };
}
